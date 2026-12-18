import { randomUUID } from 'node:crypto'
import { cp, lstat, mkdir, open, readFile, readdir, rename, rm, unlink } from 'node:fs/promises'
import path from 'node:path'
import { RunStore } from './run-store.ts'
import { isRunId } from './record-validation.ts'
import type { RunRecord } from './types.ts'

/** Durable commit marker written after every generated directory is in place. */
export const COPY_MIGRATION_FILE = '.agentcompare-migration-v1.json'
const STAGING = '.agentcompare-migrating'
const GENERATED = ['w', 'd', 'ws'] as const
type Generated = typeof GENERATED[number]
const OWNER_FILE = 'agent-compare-owner.json'

interface Journal {
  readonly version: 1
  readonly from: string
  readonly to: string
  readonly createdAt: number
}

function samePath(a: string, b: string): boolean {
  const left = path.resolve(a), right = path.resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

function inside(root: string, value: string): boolean {
  const relative = path.relative(root, value)
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)
}

function generatedPath(root: string, value: unknown): string | undefined {
  if (typeof value !== 'string' || !path.isAbsolute(value) || !inside(root, value)) return undefined
  const relative = path.relative(root, value)
  return (GENERATED as readonly string[]).includes(relative.split(path.sep)[0] ?? '') ? relative : undefined
}

/** Only typed, generated locations are rewritten; task text, messages and user paths stay untouched. */
export function remapRunRecord(record: RunRecord, from: string, to: string): RunRecord {
  let changed = false
  const move = (value: string | undefined): string | undefined => {
    const relative = generatedPath(from, value)
    if (!relative) return value
    changed = true
    return path.join(to, relative)
  }
  const next = structuredClone(record)
  for (const candidate of next.candidates) {
    const dir = move(candidate.dir)
    if (dir !== undefined) candidate.dir = dir
    if (candidate.preview) {
      const cwd = move(candidate.preview.cwd)
      if (cwd !== undefined) (candidate.preview as { cwd: string }).cwd = cwd
    }
  }
  const repoRoot = move(next.baseline.repoRoot)
  if (repoRoot !== undefined) (next.baseline as { repoRoot: string }).repoRoot = repoRoot
  const rehearsal = next.adoption?.rehearsal
  if (rehearsal) {
    const dir = move(rehearsal.dir)
    if (dir !== undefined) rehearsal.dir = dir
  }
  return changed ? next : record
}

async function removeGenerated(target: string): Promise<void> {
  const info = await lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  if (!info) return
  if (info.isSymbolicLink()) await unlink(target)
  else await rm(target, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
}

async function renameRetry(from: string, to: string): Promise<void> {
  for (let i = 0; ; i++) {
    try { await rename(from, to); return }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (i >= 8 || !['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw error
      await new Promise(resolve => setTimeout(resolve, 50 * (i + 1)))
    }
  }
}

async function writeAtomic(file: string, content: string, mode = 0o600): Promise<void> {
  const temp = `${file}.${randomUUID()}.tmp`
  const handle = await open(temp, 'wx', mode)
  try {
    try { await handle.writeFile(content, 'utf8'); await handle.sync() } finally { await handle.close() }
    await renameRetry(temp, file)
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
}

async function journalAt(to: string): Promise<Journal | undefined> {
  const file = path.join(to, COPY_MIGRATION_FILE)
  try {
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink() || info.size > 4096) throw new Error('副本迁移标记不是可识别的文件')
    const value = JSON.parse(await readFile(file, 'utf8')) as Partial<Journal>
    if (value.version !== 1 || typeof value.from !== 'string' || typeof value.to !== 'string'
      || !path.isAbsolute(value.from) || !path.isAbsolute(value.to)
      || !samePath(value.to, to) || samePath(value.from, to)) throw new Error('副本迁移标记与目标目录不一致')
    return { version: 1, from: path.resolve(value.from), to: path.resolve(to), createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0 }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    if (error instanceof SyntaxError) throw new Error('副本迁移标记无法解析')
    throw error
  }
}

export async function hasCommittedCopyMigration(to: string): Promise<boolean> {
  return await journalAt(to) !== undefined
}

async function copyAndCommit(from: string, to: string): Promise<void> {
  // No commit marker yet: the old active root is still authoritative. Remove
  // only our own generated locations left by an interrupted copy attempt.
  for (const name of GENERATED) await removeGenerated(path.join(to, name))
  await removeGenerated(path.join(to, STAGING))
  const staging = path.join(to, STAGING)
  await mkdir(staging, { mode: 0o700 })
  try {
    const copied: Generated[] = []
    for (const name of GENERATED) {
      const source = path.join(from, name), target = path.join(staging, name)
      const info = await lstat(source).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined
        throw error
      })
      if (!info) continue
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`旧副本目录 ${name} 不是普通目录，未迁移`)
      await cp(source, target, { recursive: true, verbatimSymlinks: true, errorOnExist: true, force: false })
      const result = await lstat(target)
      if (!result.isDirectory() || result.isSymbolicLink()) throw new Error(`副本目录 ${name} 复制不完整，未迁移`)
      copied.push(name)
    }
    // Both sides are inside the destination volume, so each rename is atomic.
    for (const name of copied) await renameRetry(path.join(staging, name), path.join(to, name))
    await rm(staging, { recursive: true, force: true })
    const journal: Journal = { version: 1, from: path.resolve(from), to: path.resolve(to), createdAt: Date.now() }
    await writeAtomic(path.join(to, COPY_MIGRATION_FILE), JSON.stringify(journal) + '\n')
  } catch (error) {
    await removeGenerated(staging).catch(() => {})
    for (const name of GENERATED) await removeGenerated(path.join(to, name)).catch(() => {})
    throw error
  }
}

async function remapRecords(home: string, from: string, to: string): Promise<void> {
  const store = new RunStore(home, to)
  for (const record of await store.list()) {
    const next = remapRunRecord(record, from, to)
    if (next !== record) await store.save(next)
  }
}

interface GitRepair {
  readonly file: string
  readonly current: string
  readonly desired: string
  readonly mode: number
}

async function regularText(file: string, max = 16 * 1024): Promise<{ text: string; mode: number }> {
  const info = await lstat(file)
  if (!info.isFile() || info.isSymbolicLink() || info.size > max) throw new Error(`${path.basename(file)} 不是可核对的普通文件`)
  return { text: await readFile(file, 'utf8'), mode: info.mode & 0o777 }
}

/**
 * Git worktree administration lives in each source repository; moving its
 * checkout only changes the admin's gitdir backlink and the checkout pointer.
 * Plan every repair first so a validation error changes nothing.
 */
async function planGitRepairs(from: string, to: string): Promise<GitRepair[]> {
  const worktrees = path.join(to, 'w'), oldWorktrees = path.join(from, 'w')
  const poolInfo = await lstat(worktrees).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined
    throw error
  })
  if (!poolInfo) return []
  if (!poolInfo.isDirectory() || poolInfo.isSymbolicLink()) throw new Error('迁移后的副本根目录结构异常')
  const repairs: GitRepair[] = []
  const seen = new Set<string>()
  for (const run of await readdir(worktrees, { withFileTypes: true })) {
    if (!run.isDirectory() || run.isSymbolicLink() || !isRunId(run.name)) continue
    const runDir = path.join(worktrees, run.name)
    const children = await readdir(runDir, { withFileTypes: true })
    for (const child of children) {
      if (!child.isDirectory() || child.isSymbolicLink()) continue
      const newDir = path.join(runDir, child.name), oldDir = path.join(oldWorktrees, run.name, child.name)
      const pointerFile = path.join(newDir, '.git')
      const marker = await lstat(pointerFile).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return undefined
        throw error
      })
      if (!marker) continue
      if (!marker.isFile() || marker.isSymbolicLink()) throw new Error('副本的 Git 指针不是普通文件，未迁移')
      const pointer = /^gitdir: ([^\r\n]+)\r?\n?$/.exec((await regularText(pointerFile)).text)?.[1]
      if (!pointer) throw new Error('副本缺少有效的 Git 目录指针，未迁移')
      // The repository under ws moved with the run. An absolute pointer still
      // names the old volume, so relocate it into the new root before opening
      // the admin directory; resolving it against newDir would follow the old
      // path and edit (or miss) the source repository instead.
      const relocatedAdmin = generatedPath(from, pointer)
      const expectedAdmin = path.join(to, 'ws', run.name, '.git', 'worktrees', child.name)
      const admin = relocatedAdmin ? path.join(to, relocatedAdmin) : path.resolve(newDir, pointer)
      // Only this run's own worktree admin is a valid repair target, including
      // when resuming after the old root has already been cleaned up.
      if (!samePath(admin, expectedAdmin)) throw new Error('副本的 Git 管理目录不在迁移后的仓库内，未迁移')
      const adminInfo = await lstat(admin).catch(() => undefined)
      if (!adminInfo?.isDirectory() || adminInfo.isSymbolicLink()) throw new Error('找不到迁移后的副本 Git 管理目录，未迁移')
      let mark: { runId?: unknown; label?: unknown; token?: unknown }
      try {
        mark = JSON.parse((await regularText(path.join(admin, OWNER_FILE), 4096)).text)
      } catch { throw new Error('迁移后的副本 Git 管理目录缺少所有权标记，未迁移') }
      // Only an admin carrying this exact run, label and token is ours.
      if (mark.runId !== run.name || mark.label !== child.name || typeof mark.token !== 'string' || !/^[0-9a-f]{24}$/.test(mark.token)) {
        throw new Error('找不到带匹配所有权标记的副本 Git 管理目录，未迁移')
      }
      const adminKey = process.platform === 'win32' ? admin.toLowerCase() : admin
      if (seen.has(adminKey)) throw new Error('多个副本指向同一个 Git 管理目录，未迁移')
      seen.add(adminKey)
      const backlink = path.join(admin, 'gitdir')
      const back = await regularText(backlink)
      const currentBack = back.text.trim(), oldBack = path.join(oldDir, '.git'), newBack = path.join(newDir, '.git')
      if (!samePath(path.resolve(admin, currentBack), oldBack) && !samePath(path.resolve(admin, currentBack), newBack)) {
        throw new Error('副本的 Git 管理回链与迁移路径不符，未迁移')
      }
      const git = await regularText(pointerFile)
      repairs.push(
        { file: pointerFile, current: git.text, desired: `gitdir: ${admin.replace(/\\/g, '/')}\n`, mode: git.mode },
        { file: backlink, current: back.text, desired: `${newBack.replace(/\\/g, '/')}\n`, mode: back.mode },
      )
    }
  }
  return repairs
}

async function repairWorktreeBacklinks(from: string, to: string): Promise<void> {
  const repairs = await planGitRepairs(from, to)
  const undo: GitRepair[] = []
  try {
    for (const repair of repairs) {
      if (repair.current === repair.desired) continue
      await writeAtomic(repair.file, repair.desired, repair.mode)
      undo.push(repair)
    }
  } catch (error) {
    for (const repair of undo.reverse()) await writeAtomic(repair.file, repair.current, repair.mode).catch(() => {})
    throw error
  }
}

async function cleanupOldRoot(from: string, to: string): Promise<void> {
  for (const name of GENERATED) await removeGenerated(path.join(from, name))
  await unlink(path.join(to, COPY_MIGRATION_FILE))
}

export interface CopyMigrationOptions {
  readonly from: string
  readonly to: string
  readonly home: string
  /** Publish the settings switch only after records and Git backlinks point to the new root. */
  readonly activate: () => Promise<void>
}

/**
 * Copy all generated directories to the new root, publish a commit journal,
 * remap records and Git worktree metadata, then activate the switch. Cleanup
 * is retried on a later startup if it cannot finish now.
 */
export async function migrateCopyRoot(opts: CopyMigrationOptions): Promise<string | undefined> {
  const { from, to, home } = opts
  if (samePath(from, to)) throw new Error('副本源目录和目标目录相同')
  let journal = await journalAt(to)
  if (!journal) {
    await copyAndCommit(from, to)
    journal = await journalAt(to)
  }
  if (!journal || !samePath(journal.from, from)) throw new Error('副本迁移来源与已提交的记录不一致')
  await repairWorktreeBacklinks(from, to)
  await remapRecords(home, from, to)
  await opts.activate()
  try { await cleanupOldRoot(from, to); return undefined }
  catch (error) { return `旧副本目录暂未清理：${(error as Error).message}` }
}

/** Finish a committed migration whose settings update or old-root cleanup was interrupted. */
export async function resumeCopyMigration(home: string, to: string): Promise<string | undefined> {
  const journal = await journalAt(to)
  if (!journal) return undefined
  const { from } = journal
  await repairWorktreeBacklinks(from, to)
  await remapRecords(home, from, to)
  try { await cleanupOldRoot(from, to); return undefined }
  catch (error) { return `旧副本目录暂未清理：${(error as Error).message}` }
}
