import path from 'node:path'
import { realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { which } from '../core/proc.ts'
import { COMMAND_MISSING, type PrepareProjectProcess, type ProjectProcessRequest } from '../core/project-process.ts'
import { inspectProject } from '../core/project.ts'
import type { WindowsProcessCompatMode } from '../core/windows-compat.ts'
import type { ManagedNodeRuntime } from './managed-node.ts'

/** Matches the current host's public process-confinement seam. */
export interface ProjectSandbox {
  confine(argv: readonly string[], policy: { mode: 'workspace-write'; workspaceRoot: string }, signal?: AbortSignal): Promise<{
    argv: string[]
    enforcement: 'full' | 'partial'
  }>
}

/** Public profileContext packageManager shape supplied by packaged hosts. */
export interface ManagedPnpm {
  readonly command: string
  readonly args: readonly string[]
  readonly env?: Readonly<Record<string, string>>
}

interface CommandResolution { readonly path?: string; readonly pnpm?: ManagedPnpm; readonly node?: string; readonly corepack?: string }

/** Resolve shell shims before confinement, but interpret them only inside it. */
export function projectCommandArgv(argv: readonly string[], cwd: string, platform = process.platform, resolution?: CommandResolution): string[] {
  const [command, ...args] = argv
  if (!command || argv.some(a => typeof a !== 'string' || a.includes('\0'))) throw new Error('项目命令参数无效')
  const file = command === 'node' ? (resolution?.node ?? process.execPath)
    : path.isAbsolute(command) ? command
    : /[\\/]/.test(command) ? path.resolve(cwd, command)
    : which(command, resolution?.path)
  if (!file && command === 'pnpm' && resolution?.pnpm) {
    const managed = resolution.pnpm
    if (!path.isAbsolute(managed.command) || !Array.isArray(managed.args) || managed.args.some(value => typeof value !== 'string' || value.includes('\0'))) throw new Error('宿主内置 pnpm 的入口格式不受支持')
    return projectCommandArgv([managed.command, ...managed.args, ...args], cwd, platform)
  }
  // The private runtime has no pnpm or Yarn of its own; Corepack provides the
  // version the project declares.
  if (!file && (command === 'pnpm' || command === 'yarn') && resolution?.corepack && resolution.node) return [resolution.node, path.join(resolution.corepack, `${command}.js`), ...args]
  if (!file) throw new Error(`${COMMAND_MISSING} ${command}`)
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(file)) {
    const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
    return [process.execPath, fileURLToPath(new URL(`../core/project-command-worker.${extension}`, import.meta.url)), file, ...args]
  }
  return [file, ...args]
}

/**
 * The canonical scrub is supplied by the host; no credential-bearing ambient
 * environment is copied back over it. Each copy owns its package caches.
 */
function runtimeResolution(runtime: ManagedNodeRuntime, systemPath: string | undefined): CommandResolution {
  // The system still comes first when looking a command up; only what it lacks comes from the private runtime.
  return { path: [systemPath, runtime.bin].filter((value): value is string => !!value).join(path.delimiter), node: runtime.node, corepack: runtime.corepack }
}

/**
 * The one rule for the private Node.js runtime: a project whose package
 * manager is found without it never sees it, and runs exactly as before it
 * was installed. Only a project whose package manager is missing uses it.
 */
export async function projectRuntime(packageManager: string, cwd: string, options: { pnpm?: ManagedPnpm; managedNode: () => Promise<ManagedNodeRuntime | undefined>; systemPath?: string; platform?: NodeJS.Platform }): Promise<{ found: boolean; runtime?: ManagedNodeRuntime }> {
  const platform = options.platform ?? process.platform
  try { projectCommandArgv([packageManager, '--version'], cwd, platform, { pnpm: options.pnpm }); return { found: true } } catch { /* missing on the system */ }
  const runtime = await options.managedNode()
  if (!runtime) return { found: false }
  try { projectCommandArgv([packageManager, '--version'], cwd, platform, { pnpm: options.pnpm, ...runtimeResolution(runtime, options.systemPath) }); return { found: true, runtime } }
  catch { return { found: false, runtime } }
}

/** The package manager a project command belongs to: the command itself, or the project's own for `node` and other commands. */
async function packageManagerFor(argv: readonly string[], cwd: string): Promise<string> {
  const command = path.basename(argv[0] ?? '').replace(/\.(cmd|exe)$/i, '').toLowerCase()
  if (command === 'npm' || command === 'npx') return 'npm'
  if (command === 'pnpm' || command === 'yarn') return command
  return (await inspectProject(cwd)).packageManager
}

export function createProjectProcess(
  sandbox: () => ProjectSandbox | undefined,
  baseEnvironment: () => Promise<NodeJS.ProcessEnv> = async () => {
    const service = await import('@deepseek-ai/dsh-subprocess' as string) as { scrubbedParentEnv?: () => NodeJS.ProcessEnv }
    if (typeof service.scrubbedParentEnv !== 'function') throw new Error('宿主缺少规范的子进程环境接口，请更新宿主')
    return service.scrubbedParentEnv()
  },
  windowsProcessModule?: string,
  bundledPnpm: () => ManagedPnpm | undefined = () => undefined,
  windowsProcessCompat: WindowsProcessCompatMode = 'auto',
  managedNode: () => Promise<ManagedNodeRuntime | undefined> = async () => undefined,
): PrepareProjectProcess {
  return async (request: ProjectProcessRequest) => {
    request.signal?.throwIfAborted()
    const provider = sandbox()
    if (typeof provider?.confine !== 'function') throw new Error('宿主没有可用的进程沙箱，请更新并启用进程沙箱；不会尝试无约束执行')
    const root = await realpath(request.cwd)
    const env = { ...await baseEnvironment() }
    const pathKey = Object.keys(env).find(key => key.toUpperCase() === 'PATH')
    const inheritedPath = pathKey ? env[pathKey] : undefined
    const bundled = bundledPnpm()
    const { runtime } = await projectRuntime(await packageManagerFor(request.argv, root), root, { pnpm: bundled, managedNode, systemPath: inheritedPath })
    let argv = projectCommandArgv(request.argv, root, process.platform, { pnpm: bundled, ...(runtime ? runtimeResolution(runtime, inheritedPath) : {}) })
    const pnpm = /^(pnpm|pnpm\.cmd|pnpm\.exe)$/i.test(path.basename(request.argv[0] ?? ''))
    if (pnpm && process.platform !== 'win32') {
      const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js'
      argv = [process.execPath, fileURLToPath(new URL(`../core/project-command-worker.${extension}`, import.meta.url)), ...argv]
    }
    const confined = await provider.confine(argv, { mode: 'workspace-write', workspaceRoot: root }, request.signal)
    if (confined.enforcement !== 'full' && confined.enforcement !== 'partial') throw new Error('宿主没有报告有效的文件写入约束，本轮项目命令已停止')
    if (runtime) {
      if (pathKey) delete env[pathKey]
      env.PATH = [runtime.bin, inheritedPath].filter((value): value is string => !!value).join(path.delimiter)
    }
    const mode = request.windowsProcessCompat ?? windowsProcessCompat
    if (mode !== 'auto' && mode !== 'off') throw new Error('Windows 进程兼容设置无效')
    // These activation switches belong to this invocation, not the ambient host.
    for (const key of Object.keys(env)) if (['AGENT_COMPARE_WINDOWS_PIPE_COMPAT', 'AGENT_COMPARE_WIN32_PROCESS_MODULE'].includes(key.toUpperCase())) delete env[key]
    const cache = path.join(root, '.vite', 'agent-compare-cache')
    const explicit: NodeJS.ProcessEnv = {
      ...request.env,
      npm_config_cache: path.join(cache, 'npm'),
      COREPACK_HOME: path.join(cache, 'corepack'),
      YARN_CACHE_FOLDER: path.join(cache, 'yarn'),
      YARN_GLOBAL_FOLDER: path.join(cache, 'yarn-global'),
      YARN_INSTALL_STATE_PATH: path.join(cache, 'yarn-install-state.gz'),
      YARN_PNP_UNPLUGGED_FOLDER: path.join(cache, 'yarn-unplugged'),
      // No one can answer Corepack's download question inside a comparison.
      ...(runtime ? { COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' } : {}),
    }
    for (const key of Object.keys(explicit)) if (['AGENT_COMPARE_WINDOWS_PIPE_COMPAT', 'AGENT_COMPARE_WIN32_PROCESS_MODULE'].includes(key.toUpperCase())) delete explicit[key]
    // npm rejects unknown environment configuration. Only pnpm receives its
    // store setting; each manager still keeps its own mutable cache.
    if (pnpm) {
      explicit.npm_config_store_dir = path.join(cache, 'pnpm')
      explicit.PNPM_HOME = path.join(cache, 'pnpm-home')
      if (process.platform !== 'win32') {
        explicit.XDG_RUNTIME_DIR = path.join(cache, 'pnpm-runtime')
        explicit.AGENT_COMPARE_PACKAGE_RUNTIME = '1'
      }
      // Preserve only this runtime switch from a host-owned invocation. Its
      // package-operation environment can contain unrelated credentials.
      if (!which('pnpm') && bundled?.env?.ELECTRON_RUN_AS_NODE === '1') explicit.ELECTRON_RUN_AS_NODE = '1'
    }
    if (process.platform === 'win32' && mode === 'auto') {
      // npm's foreground mode reuses inherited stdio for lifecycle scripts.
      // Confined Windows grandchildren cannot create the background pipes.
      // This changes output handling, not which scripts the project permits.
      if (/^npm(?:\.cmd|\.exe)?$/i.test(path.basename(request.argv[0] ?? ''))) explicit.npm_config_foreground_scripts = 'true'
      const extension = import.meta.url.endsWith('.ts') ? 'cts' : 'cjs'
      const preload = fileURLToPath(new URL(`../core/windows-vite-probe.${extension}`, import.meta.url)).replace(/\\/g, '/')
      const pipes = fileURLToPath(new URL(`../core/windows-project-pipes.${extension}`, import.meta.url)).replace(/\\/g, '/')
      explicit.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ''} --require "${preload}" --require "${pipes}"`.trim()
      explicit.AGENT_COMPARE_WINDOWS_PIPE_COMPAT = '1'
      if (windowsProcessModule) explicit.AGENT_COMPARE_WIN32_PROCESS_MODULE = windowsProcessModule
      else {
        try { explicit.AGENT_COMPARE_WIN32_PROCESS_MODULE = createRequire(import.meta.url).resolve('@deepseek-ai/dsh-win32-process') }
        catch { /* The compatibility layer reports a missing native host API only when needed. */ }
      }
    }
    // Windows environment names are case-insensitive. Remove an older spelling
    // before setting a deliberate override instead of passing duplicate keys.
    for (const [key, value] of Object.entries(explicit)) {
      for (const inherited of Object.keys(env)) if (inherited.toUpperCase() === key.toUpperCase()) delete env[inherited]
      if (value !== undefined) env[key] = value
    }
    return { argv: confined.argv, env, enforcement: confined.enforcement, windowsProcessCompat: { mode: process.platform === 'win32' ? mode : 'not-required', observedHooks: [] } }
  }
}
