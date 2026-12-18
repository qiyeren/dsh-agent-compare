import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, mkdir, opendir, rmdir, rm } from 'node:fs/promises'
import { tryFileLease } from '../core/file-lock.ts'
import type { CopyCleanupPlan } from '../core/copy-resources.ts'
import type { RunStore } from '../core/run-store.ts'
import type { RunRecord } from '../core/types.ts'
import type { CopyRootSettings } from './copy-settings.ts'

const DAY = 86_400_000
const MAX_ITEMS = 500
const RUN_ID = /^[a-f0-9]{8}$/
const TOKEN = /^[0-9a-f]{64}$/

export interface RetentionItem {
  readonly runId: string
  readonly task: string
  readonly state: string
  readonly ageDays: number
  readonly bytes: number
  readonly copyBytes: number
  readonly cacheBytes: number
  readonly labels: string[]
  readonly token: string
}
export interface RetentionDeferred {
  readonly runId: string
  readonly task: string
  readonly state: string
  readonly ageDays: number
  readonly reason: string
}
export interface RetentionScan {
  readonly version: 1
  readonly id: string
  readonly scannedAt: number
  readonly retentionDays: number
  readonly items: RetentionItem[]
  readonly deferred: RetentionDeferred[]
  readonly bytes: number
}
export interface RetentionOutcome {
  readonly runId: string
  readonly ok: boolean
  readonly bytes: number
  readonly error?: string
}
export interface RetentionCleanup {
  readonly cleaned: Omit<RetentionOutcome, 'error'>[]
  readonly failed: Array<Required<Pick<RetentionOutcome, 'runId' | 'error'>>>
  readonly scan: RetentionScan | null
}

interface Extra {
  readonly path: string
  readonly kind: 'cache' | 'workspace'
  readonly bytes: number
  readonly identity: string
}
interface Prepared {
  readonly record: RunRecord
  readonly plan?: CopyCleanupPlan
  readonly extras: Extra[]
  readonly public: RetentionItem
}
interface PreparedScan {
  readonly public: RetentionScan
  readonly prepared: Prepared[]
}
export interface RetentionComparison {
  copyCleanupPlan(runId: string, signal?: AbortSignal): Promise<CopyCleanupPlan>
  releaseCopies(runId: string, token: string): Promise<RunRecord>
}
/** Whether no operation, preview or unresolved recovery can still be using this run's generated directories. */
function quiescent(record: RunRecord): boolean {
  if (['running', 'adopting', 'recovery'].includes(record.state)) return false
  if (record.adoption && (['rehearsing', 'writing', 'reverting', 'needs-recovery'].includes(record.adoption.state)
    || record.adoption.rehearsal?.stopUnconfirmed)) return false
  return !record.candidates.some(c => c.stopUnconfirmed || c.preview || !['ready', 'interrupted', 'cancelled', 'failed'].includes(c.stage))
}
function safeTask(task: string): string {
  return task.replace(/\s+/g, ' ').trim().slice(0, 100)
}
function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

async function directoryIdentity(dir: string): Promise<{ bytes: number; identity: string } | undefined> {
  let info
  try { info = await lstat(dir, { bigint: true }) } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return undefined
    throw error
  }
  if (!info.isDirectory() || info.isSymbolicLink()) return undefined
  const identity = [info.dev, info.ino, info.birthtimeNs, info.mtimeNs].join('-')
  let bytes = 0
  const deadline = Date.now() + 300
  const pending = [dir]
  while (pending.length && Date.now() <= deadline) {
    const current = pending.pop()!
    let handle
    try { handle = await opendir(current) } catch { continue }
    try {
      for await (const entry of handle) {
        if (Date.now() > deadline) break
        try {
          const child = await lstat(path.join(current, entry.name), { bigint: true })
          if (child.isSymbolicLink()) continue
          if (child.isDirectory()) pending.push(path.join(current, entry.name))
          else if (child.isFile()) bytes += Number(child.size)
        } catch { /* A cache may disappear while it is being sized. */ }
      }
    } finally { /* for-await closes the directory on break; the finally also covers errors. */ }
  }
  return { bytes, identity }
}

/**
 * Reminders and explicit cleanup for generated data older than the saved
 * retention period. Scanning never deletes. Cleanup re-plans under a lease,
 * binds every action to a fresh content token, and leaves records, patches,
 * screenshots and undo references untouched.
 */
export class CopyRetention {
  private last: RetentionScan | null = null

  constructor(
    private readonly store: RunStore,
    private readonly settings: CopyRootSettings,
    private readonly comparison: RetentionComparison,
    private readonly now: () => number = Date.now,
  ) {}

  lastScan(): RetentionScan | null { return this.last }

  private async locked<T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
    await mkdir(path.join(this.store.locksDir), { recursive: true })
    const lease = await tryFileLease(path.join(this.store.locksDir, 'retention.sqlite'))
    if (!lease) throw new Error('存储清理正在执行，请稍后重试。')
    try {
      signal?.throwIfAborted()
      return await work()
    } finally { lease.release() }
  }

  private async extras(record: RunRecord, roots: readonly string[], deadline: number): Promise<Extra[]> {
    const extras: Extra[] = []
    for (const root of roots) {
      for (const [dirName, kind] of [['d', 'cache'], ['ws', 'workspace']] as const) {
        const dir = path.join(root, dirName, record.runId)
        if (Date.now() > deadline) continue
        try {
          const located = await directoryIdentity(dir)
          if (located && located.bytes > 0) extras.push({ path: dir, kind, bytes: located.bytes, identity: located.identity })
        } catch { /* Unreadable data stays untouched and is not offered for cleanup. */ }
      }
    }
    return extras
  }

  private async prepare(signal?: AbortSignal): Promise<PreparedScan> {
    const days = this.settings.retentionDays()
    const now = this.now()
    const roots = await this.settings.ownedRoots()
    const records = await this.store.list()
    const prepared: Prepared[] = []
    const deferred: RetentionDeferred[] = []
    const seen = new Set<string>()
    for (const record of records) {
      signal?.throwIfAborted()
      if (!RUN_ID.test(record.runId) || seen.has(record.runId)) continue
      seen.add(record.runId)
      const ageMs = now - record.updatedAt
      if (!Number.isFinite(ageMs) || ageMs < days * DAY) continue
      const ageDays = Math.floor(ageMs / DAY)
      const released = record.copiesReleasedAt !== undefined
      let plan: CopyCleanupPlan | undefined
      try {
        if (!released) {
          plan = await this.comparison.copyCleanupPlan(record.runId, signal)
          if (!plan.allowed) {
            deferred.push({ runId: record.runId, task: safeTask(record.task), state: record.state, ageDays, reason: (plan.reasons.join('；') || '当前不可操作这次比较').slice(0, 180) })
            continue
          }
        } else if (!quiescent(record)) continue
        const deadline = Date.now() + 1000
        let extras: Extra[] = []
        if (released || plan?.resources.length) extras = await this.extras(record, roots, deadline)
        const copyBytes = plan?.resources.length ? plan.bytes : 0
        const cacheBytes = extras.reduce((sum, item) => sum + item.bytes, 0)
        if (copyBytes === 0 && extras.length === 0) continue
        const copyToken = plan?.resources.length ? plan.token : ''
        const token = digest({
          version: 1, runId: record.runId, rev: record.rev, state: record.state,
          copiesReleasedAt: record.copiesReleasedAt ?? null, copyToken,
          extras: extras.map(item => ({ path: item.path, identity: item.identity, kind: item.kind, bytes: item.bytes })),
        })
        const item: RetentionItem = {
          runId: record.runId, task: safeTask(record.task), state: record.state, ageDays,
          bytes: copyBytes + cacheBytes, copyBytes, cacheBytes,
          labels: [...new Set((plan?.resources ?? []).map(resource => resource.label).filter(label => Boolean(label)))],
          token,
        }
        prepared.push({ record, ...(plan?.resources.length ? { plan } : {}), extras, public: item })
      } catch (error) {
        if (signal?.aborted) throw error
        deferred.push({ runId: record.runId, task: safeTask(record.task), state: record.state, ageDays, reason: `暂时无法检查：${(error as Error).message}`.slice(0, 180) })
      }
    }
    prepared.sort((a, b) => b.public.bytes - a.public.bytes || b.public.ageDays - a.public.ageDays)
    const shown = prepared.slice(0, MAX_ITEMS)
    const publicScan: RetentionScan = {
      version: 1, id: randomUUID(), scannedAt: now, retentionDays: days,
      items: shown.map(item => item.public), deferred,
      bytes: shown.reduce((sum, item) => sum + item.public.bytes, 0),
    }
    return { public: publicScan, prepared: shown }
  }

  /** Read-only scan. Never opens or releases working copies. */
  async scan(signal?: AbortSignal): Promise<RetentionScan> {
    return this.locked(signal, async () => {
      const result = await this.prepare(signal)
      this.last = result.public
      return this.last
    })
  }

  /** Delete only the exact expired items the user reviewed. If anything changed, delete nothing. */
  async cleanup(requested: unknown, signal?: AbortSignal): Promise<RetentionCleanup> {
    if (!Array.isArray(requested) || requested.length === 0 || requested.length > MAX_ITEMS) throw new Error('请先扫描并选择要清理的到期项目。')
    const wanted = new Map<string, string>()
    for (const raw of requested) {
      const item = raw as { runId?: unknown; token?: unknown }
      if (typeof item?.runId !== 'string' || !RUN_ID.test(item.runId) || typeof item.token !== 'string'
        || !TOKEN.test(item.token) || wanted.has(item.runId)) throw new Error('清理清单无效，请重新扫描。')
      wanted.set(item.runId, item.token)
    }
    return this.locked(signal, async () => {
      const current = await this.prepare(signal)
      const byId = new Map(current.prepared.map(item => [item.record.runId, item]))
      const cleaned: Omit<RetentionOutcome, 'error'>[] = []
      const failed: Array<Required<Pick<RetentionOutcome, 'runId' | 'error'>>> = []
      for (const [runId, token] of wanted) {
        signal?.throwIfAborted()
        const item = byId.get(runId)
        if (!item || item.public.token !== token) {
          failed.push({ runId, error: '清单或副本已变化，尚未删除这一项。请重新扫描后确认。' })
          continue
        }
        try {
          if (item.plan?.resources.length) {
            const record = await this.comparison.releaseCopies(runId, item.plan.token)
            if (!record.copiesReleasedAt || record.leftovers?.length) throw new Error(record.leftovers?.length ? `部分副本未能释放（${record.leftovers.length} 项），已保留记录。` : '副本尚未完全释放。')
          }
          for (const extra of item.extras) {
            const located = await directoryIdentity(extra.path)
            if (!located) continue
            if (located.identity !== extra.identity) throw new Error('缓存目录在确认后发生变化，已跳过删除。')
            await rm(extra.path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
            if (existsSync(extra.path) && await directoryIdentity(extra.path)) throw new Error('缓存目录删除未完成。')
          }
          // Only remove the generated copies container when it is empty; unknown files are never swept.
          for (const root of await this.settings.ownedRoots()) {
            await rmdir(path.join(root, 'w', runId)).catch(() => {})
          }
          cleaned.push({ runId, ok: true, bytes: item.public.bytes })
        } catch (error) {
          if (signal?.aborted) throw error
          failed.push({ runId, error: (error as Error).message })
        }
      }
      try {
        const after = await this.prepare(signal)
        this.last = after.public
        return { cleaned, failed, scan: after.public }
      } catch {
        return { cleaned, failed, scan: null }
      }
    })
  }
}
