import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { access, lstat, mkdir, readFile, readdir, realpath, rename, unlink, writeFile } from 'node:fs/promises'
import { tryFileLease } from '../core/file-lock.ts'
import { pending } from './home-settings.ts'

const FILE = 'copy-settings-v1.json'
const MARKER = '.agentcompare-copy-root.json'
export const DEFAULT_RETENTION_DAYS = 90
export const MAX_RETENTION_DAYS = 3650
/**
 * Optional default for generated copies. Deployments can set
 * AGENT_COMPARE_COPY_ROOT; otherwise the existing store directory is used.
 */
export const DEFAULT_COPY_ROOT = process.env.AGENT_COMPARE_COPY_ROOT?.trim() || undefined
const invalid = '请选择已存在的本地空目录的绝对路径。'
const unsafe = '请选择独立的本地目录，避开项目、记录目录、磁盘根目录和链接。'
const unavailable = '副本根目录不可用，请检查路径和写入权限。'
const changed = '副本设置已变化，请重新打开设置。'
const inUse = '请先结束运行和预览，并处理未完成的恢复，再切换副本根目录。'
const broken = '副本设置文件不可读。请退出 DSH，备份后检查这个文件，再重新启动。'

type Entry = { dir: string; identity: string }
interface Stored {
  version: 1
  revision: string
  next: string
  known: Entry[]
  retentionDays: number
}
export interface CopySettingsStatus {
  readonly root: string
  readonly configuredRoot: string
  readonly home: string
  readonly retentionDays: number
  readonly revision: string
  readonly restartRequired: boolean
  readonly fallback: boolean
  readonly unreadable?: string
}

function initial(defaultRoot?: string): Stored {
  return { version: 1, revision: '', next: defaultRoot ? path.resolve(defaultRoot) : '', known: [], retentionDays: DEFAULT_RETENTION_DAYS }
}
function samePath(a: string, b: string): boolean {
  const left = path.resolve(a), right = path.resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}
function contains(a: string, b: string): boolean {
  const relative = path.relative(a, b)
  return !relative || !(relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative))
}

/** The directory is local, exists, is not a link and can be inspected and written. */
async function localDirectory(value: unknown): Promise<string> {
  if (typeof value !== 'string' || value.trim() !== value || !value || value.length > 1024
    || /[\x00-\x1F]/.test(value) || !path.isAbsolute(value) || /^(?:[\\/]{2})/.test(value)
    || (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(value) || /[:<>"|?*]/.test(value.slice(2))))
    || value.split(/[\\/]/).some(segment => segment === '..' || segment === '.')) throw new Error(invalid)
  const target = path.resolve(value)
  if (path.parse(target).root === target) throw new Error(unsafe)
  const info = await lstat(target, { bigint: true }).catch(() => undefined)
  if (!info) throw new Error(invalid)
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(unsafe)
  if (!samePath(target, await realpath(target))) throw new Error(unsafe)
  await access(target, constants.W_OK | constants.R_OK | constants.X_OK)
  return target
}

async function identityOf(dir: string): Promise<string> {
  const target = await localDirectory(dir)
  const info = await lstat(target, { bigint: true })
  return [info.dev, info.ino, info.birthtimeNs].join('-')
}

async function markerState(dir: string): Promise<'valid' | 'missing' | 'bad'> {
  try {
    const file = path.join(dir, MARKER), info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink() || info.size > 1024) return 'bad'
    const parsed = JSON.parse(await readFile(file, 'utf8')) as { version?: unknown; plugin?: unknown }
    return parsed.version === 1 && parsed.plugin === 'dsh-agent-compare' ? 'valid' : 'bad'
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'bad'
  }
}

async function writeMarker(dir: string): Promise<void> {
  await writeFile(path.join(dir, MARKER), JSON.stringify({ version: 1, plugin: 'dsh-agent-compare' }) + '\n', { flag: 'wx', mode: 0o600 })
}

/**
 * Copy and cache storage settings. Metadata (records, patches, screenshots)
 * stays at the resolved DSH store home; only generated copies and caches
 * follow the optional copy root. Preferences live beside the original store,
 * never inside a selectable directory.
 */
export class CopyRootSettings {
  private readonly file: string
  private activeHome: string
  private activeRoot: string
  private data: Stored
  private unreadable: string | undefined
  private fallback = false

  constructor(private readonly base: string, private readonly defaultRoot?: string) {
    this.activeHome = path.resolve(base)
    this.activeRoot = this.activeHome
    this.file = path.join(base, FILE)
    this.data = initial(defaultRoot)
  }

  private async read(): Promise<Stored> {
    try {
      const info = await lstat(this.file)
      if (!info.isFile() || info.isSymbolicLink() || info.size > 128 * 1024) throw new Error(unavailable)
      const data = JSON.parse(await readFile(this.file, 'utf8')) as Partial<Stored>
      if (data?.version !== 1 || typeof data.revision !== 'string' || typeof data.next !== 'string'
        || !Array.isArray(data.known) || !data.known.every(item => typeof item?.dir === 'string' && typeof item.identity === 'string')
        || typeof data.retentionDays !== 'number' || !Number.isInteger(data.retentionDays)
        || data.retentionDays < 1 || data.retentionDays > MAX_RETENTION_DAYS) throw new Error(unavailable)
      return data as Stored
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return initial(this.defaultRoot)
      throw new Error(unavailable)
    }
  }

  private async safeTarget(value: string): Promise<string> {
    const target = await localDirectory(value)
    if (contains(target, os.homedir()) || contains(target, this.base) || contains(this.base, target)
      || contains(target, this.activeHome) || contains(this.activeHome, target)) throw new Error(unsafe)
    for (let dir = target; ; dir = path.dirname(dir)) {
      const marker = await lstat(path.join(dir, '.git')).catch(error => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
        throw error
      })
      if (marker) throw new Error(unsafe)
      if (path.dirname(dir) === dir) break
    }
    await access(target, constants.W_OK | constants.R_OK | constants.X_OK).catch(() => { throw new Error(unavailable) })
    return target
  }

  private async write(data: Stored, signal?: AbortSignal): Promise<void> {
    await mkdir(this.base, { recursive: true })
    const temp = `${this.file}.${randomUUID()}.tmp`
    await writeFile(temp, JSON.stringify(data), { flag: 'wx', mode: 0o600 })
    try {
      signal?.throwIfAborted()
      await rename(temp, this.file)
    } catch (error) {
      await unlink(temp).catch(() => {})
      throw error
    }
  }

  /** Resolve the copy root for this host lifetime. A missing destination keeps the full store usable. */
  async startup(activeHome: string): Promise<{ root: string; fallback: boolean }> {
    this.activeHome = path.resolve(activeHome)
    this.activeRoot = this.activeHome
    this.fallback = false
    this.unreadable = undefined
    try {
      this.data = await this.read()
    } catch {
      this.data = initial(this.defaultRoot)
      this.unreadable = this.file
      return { root: this.activeRoot, fallback: true }
    }
    if (!this.data.next) return { root: this.activeRoot, fallback: false }
    try {
      const target = await this.safeTarget(this.data.next)
      const known = this.data.known.find(item => samePath(item.dir, target))
      const identity = await identityOf(target)
      if (known) {
        if (known.identity !== identity || await markerState(target) !== 'valid') throw new Error(unavailable)
        this.activeRoot = target
        return { root: this.activeRoot, fallback: false }
      }
      // A deployment may seed the initial operator-selected root. Claim it once,
      // only while it is empty (or already carries our own marker).
      const marker = await markerState(target)
      if (marker === 'bad' || marker === 'missing' && (await readdir(target)).length) throw new Error(unavailable)
      if (marker === 'missing') await writeMarker(target)
      const next = { ...this.data, known: [...this.data.known, { dir: target, identity }], revision: randomUUID() }
      await this.write(next)
      this.data = next
      this.activeRoot = target
      return { root: this.activeRoot, fallback: false }
    } catch {
      this.activeRoot = this.activeHome
      this.fallback = true
      return { root: this.activeRoot, fallback: true }
    }
  }

  retentionDays(): number { return this.data.retentionDays }

  describe(): CopySettingsStatus {
    const configuredRoot = this.data.next ? path.resolve(this.data.next) : this.activeHome
    return {
      root: this.activeRoot,
      configuredRoot,
      home: this.activeHome,
      retentionDays: this.data.retentionDays,
      revision: this.data.revision,
      restartRequired: !this.fallback && !!this.data.next && !samePath(this.data.next, this.activeRoot),
      fallback: this.fallback,
      ...(this.unreadable ? { unreadable: this.unreadable } : {}),
    }
  }

  /** Explicit change: the next host lifetime switches roots. Existing copies and caches are not moved. */
  async save(input: { root?: unknown; retentionDays?: unknown; revision?: unknown }, signal: AbortSignal): Promise<CopySettingsStatus> {
    if (this.unreadable) throw new Error(broken)
    if (typeof input.revision !== 'string') throw new Error(changed)
    await mkdir(path.join(this.base, 'locks'), { recursive: true })
    const lease = await tryFileLease(path.join(this.base, 'locks', 'copy-settings.sqlite'))
    if (!lease) throw new Error(changed)
    let claimedMarker: string | undefined
    try {
      const before = await this.read()
      if (before.revision !== input.revision) throw new Error(changed)
      const next = structuredClone(before)
      if (input.retentionDays !== undefined) {
        if (typeof input.retentionDays !== 'number' || !Number.isInteger(input.retentionDays)
          || input.retentionDays < 1 || input.retentionDays > MAX_RETENTION_DAYS) throw new Error('保留天数必须是 1 到 3650 之间的整数。')
        next.retentionDays = input.retentionDays
      }
      if (input.root !== undefined) {
        if (typeof input.root !== 'string') throw new Error(invalid)
        let target = ''
        if (input.root !== '') {
          const resolved = await this.safeTarget(input.root)
          if (!samePath(resolved, this.activeHome)) target = resolved
        }
        const previous = next.next || this.activeHome
        if (!samePath(target || this.activeHome, previous) && await pending(this.activeHome)) throw new Error(inUse)
        if (target) {
          const known = next.known.find(item => samePath(item.dir, target))
          const identity = await identityOf(target)
          if (known) {
            if (known.identity !== identity || await markerState(target) !== 'valid') throw new Error(unavailable)
          } else {
            const marker = await markerState(target)
            if (marker === 'bad' || marker === 'missing' && (await readdir(target)).length) throw new Error(invalid)
            if (marker === 'missing') { await writeMarker(target); claimedMarker = target }
            next.known = next.known.filter(item => !samePath(item.dir, target)).concat({ dir: target, identity })
          }
        }
        next.next = target
      }
      next.revision = randomUUID()
      signal.throwIfAborted()
      await this.write(next, signal)
      this.data = next
      return this.describe()
    } catch (error) {
      if (claimedMarker) await unlink(path.join(claimedMarker, MARKER)).catch(() => {})
      if (error instanceof Error && [invalid, unsafe, unavailable, changed, inUse].includes(error.message)) throw error
      if (error instanceof Error && error.message.startsWith('保留天数')) throw error
      if (signal.aborted) throw error
      throw new Error(unavailable)
    } finally { lease.release() }
  }

  /** Roots this installation has owned and still recognizes. Never includes an arbitrary or replaced path. */
  async ownedRoots(): Promise<string[]> {
    const roots = [this.activeRoot, this.activeHome]
    for (const entry of this.data.known) {
      try {
        if (await identityOf(entry.dir) === entry.identity && await markerState(entry.dir) === 'valid') roots.push(path.resolve(entry.dir))
      } catch { /* unavailable or replaced: do not touch it */ }
    }
    const seen = new Set<string>()
    return roots.filter(root => {
      const key = process.platform === 'win32' ? path.resolve(root).toLowerCase() : path.resolve(root)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
}
