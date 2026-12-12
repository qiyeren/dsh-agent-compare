import { afterAll, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { inspectProject, installArgv, isBound, managerVersionIssue } from '../src/core/project.ts'
import { createHash } from 'node:crypto'
import { tryFileLease } from '../src/core/file-lock.ts'
import { MANAGED_NODE_VERSION, downloadVerified, installNodeRuntime, managedNodeDirectory, managedNodeForCommands, nodeAsset, nodeInstallProgress, runtimeAdvice, supportedNodeVersion, type NodeAsset, type NodeInstallDeps } from '../src/host/managed-node.ts'
import { createProjectProcess, projectCommandArgv, projectRuntime } from '../src/host/project-process.ts'

const root = await mkdtemp(path.join(os.tmpdir(), 'ac-manager-'))
let serial = 0
afterAll(async () => { if (!path.relative(os.tmpdir(), root).startsWith('..')) await rm(root, { recursive: true, force: true }) })
async function project(manager?: unknown, locks: Record<string, string> = {}) {
  const dir = path.join(root, String(++serial)); await mkdir(dir)
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { vite: 'latest' }, ...(manager === undefined ? {} : { packageManager: manager }) }))
  for (const [file, content] of Object.entries(locks)) await writeFile(path.join(dir, file), content)
  return inspectProject(dir)
}


describe('private Node.js runtime', () => {
  const runtime = { root: path.join(root, 'node'), bin: path.join(root, 'node', 'bin'), node: path.join(root, 'node', 'bin', 'node'), npm: path.join(root, 'node', 'bin', 'npm'), corepack: path.join(root, 'node', 'corepack'), version: MANAGED_NODE_VERSION }

  it('selects release assets with the official checksum built in', () => {
    expect(MANAGED_NODE_VERSION).toBe('24.23.0')
    expect(nodeAsset('win32', 'x64')).toMatchObject({ filename: 'node-v24.23.0-win-x64.zip', windows: true, sha256: '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772' })
    expect(nodeAsset('darwin', 'arm64')?.filename).toBe('node-v24.23.0-darwin-arm64.tar.gz')
    expect(nodeAsset('linux', 'x64', true)?.filename).toBe('node-v24.23.0-linux-x64-musl.tar.gz')
    expect(nodeAsset('linux', 'arm64', true)).toBeUndefined()
    expect(nodeAsset('freebsd', 'x64')).toBeUndefined()
    expect(supportedNodeVersion('v24.23.0\n')).toBe(true)
    expect(supportedNodeVersion('v24.23.1')).toBe(false)
  })

  it('offers the install only when the package manager is missing and the install would help', () => {
    const install = { version: MANAGED_NODE_VERSION, path: managedNodeDirectory(root) }
    expect(install.path).toBe(path.join(path.resolve(root), 'node', '24.23.0'))
    expect(runtimeAdvice({ packageManager: 'npm', commandFound: true, install })).toEqual({ supported: true })
    expect(runtimeAdvice({ packageManager: 'npm', commandFound: true, runtime, install })).toEqual({ supported: true, runtimeVersion: '24.23.0' })
    expect(runtimeAdvice({ packageManager: 'yarn', commandFound: false, install })).toMatchObject({ supported: false, runtimeInstall: install })
    expect(runtimeAdvice({ packageManager: 'yarn', commandFound: false })).not.toHaveProperty('runtimeInstall')
    expect(runtimeAdvice({ packageManager: 'yarn', commandFound: false, runtime, install })).not.toHaveProperty('runtimeInstall')
  })

  it('falls back to the next source and accepts only the official checksum', async () => {
    const good = new TextEncoder().encode('archive')
    const asset = { filename: 'node.zip', rootName: 'node', windows: true, sha256: createHash('sha256').update(good).digest('hex') }
    const seen: string[] = []
    const progress: number[] = []
    const fetcher = (async (url: string) => {
      seen.push(url)
      if (url.startsWith('https://mirror.test')) return new Response('busy', { status: 503 })
      return new Response(good, { headers: { 'content-length': String(good.byteLength) } })
    }) as typeof fetch
    const bytes = await downloadVerified(asset, { sources: ['https://mirror.test/v', 'https://official.test/v'], fetch: fetcher, onProgress: value => progress.push(value.received) })
    expect(new TextDecoder().decode(bytes)).toBe('archive')
    expect(seen).toEqual(['https://mirror.test/v/node.zip', 'https://official.test/v/node.zip'])
    expect(progress.at(-1)).toBe(good.byteLength)

    const tampered = (async () => new Response('changed')) as unknown as typeof fetch
    await expect(downloadVerified(asset, { sources: ['https://mirror.test/v', 'https://official.test/v'], fetch: tampered })).rejects.toThrow(/mirror\.test.*校验码.*official\.test.*校验码/)
  })

  it('runs pnpm and Yarn through Corepack only when no other copy is found', () => {
    const resolution = { path: path.join(root, 'empty-path'), node: runtime.node, corepack: runtime.corepack }
    expect(projectCommandArgv(['yarn', 'install'], root, 'linux', resolution)).toEqual([runtime.node, path.join(runtime.corepack, 'yarn.js'), 'install'])
    expect(projectCommandArgv(['pnpm', '--version'], root, 'linux', resolution)).toEqual([runtime.node, path.join(runtime.corepack, 'pnpm.js'), '--version'])
    expect(() => projectCommandArgv(['yarn', 'install'], root, 'linux', { path: resolution.path })).toThrow(/没有找到项目命令 yarn/)
  })

  /** Runs `body` with only `dir` on the system PATH. */
  async function withSystemPath<T>(dir: string, body: () => Promise<T>): Promise<T> {
    const saved = process.env.PATH
    process.env.PATH = dir
    try { return await body() } finally { process.env.PATH = saved }
  }
  async function nodeProject(): Promise<{ project: string; systemBin: string; emptyBin: string }> {
    const base = path.join(root, `runtime-${++serial}`)
    const project = path.join(base, 'project'), systemBin = path.join(base, 'system-bin'), emptyBin = path.join(base, 'empty-bin')
    for (const dir of [project, systemBin, emptyBin]) await mkdir(dir, { recursive: true })
    await writeFile(path.join(project, 'package.json'), '{"name":"demo","private":true}')
    // Lookup only checks that the file exists; a project command never runs here.
    for (const name of ['npm', 'npm.cmd', 'npm.exe']) await writeFile(path.join(systemBin, name), '')
    return { project, systemBin, emptyBin }
  }
  const prepareWith = (managedNode: () => Promise<typeof runtime | undefined>, confined: string[][]) => createProjectProcess(
    () => ({ confine: async argv => { confined.push([...argv]); return { argv: [...argv], enforcement: 'partial' } } }),
    async () => ({ PATH: 'host-path' }), undefined, () => undefined, 'auto', managedNode,
  )

  it('leaves a project whose package manager the system has exactly as it was, even with the private runtime installed', async () => {
    const { project, systemBin } = await nodeProject()
    let asked = 0
    const confined: string[][] = []
    const prepare = prepareWith(async () => { asked++; return runtime }, confined)
    const result = await withSystemPath(systemBin, () => prepare({ argv: ['node', '--version'], cwd: project }))
    expect(asked).toBe(0)
    expect(confined[0]![0]).toBe(process.execPath)
    expect(result.env.PATH).toBe('host-path')
    expect(result.env).not.toHaveProperty('COREPACK_ENABLE_DOWNLOAD_PROMPT')
    await expect(withSystemPath(systemBin, () => projectRuntime('npm', project, { managedNode: async () => { asked++; return runtime } }))).resolves.toEqual({ found: true })
    expect(asked).toBe(0)
  })

  it('uses the private runtime only when the system lacks the package manager', async () => {
    const { project, emptyBin } = await nodeProject()
    const confined: string[][] = []
    const prepare = prepareWith(async () => runtime, confined)
    const result = await withSystemPath(emptyBin, () => prepare({ argv: ['node', '--version'], cwd: project }))
    expect(confined[0]![0]).toBe(runtime.node)
    expect(result.argv[0]).toBe(runtime.node)
    expect(result.env.PATH).toBe([runtime.bin, 'host-path'].join(path.delimiter))
    expect(result.env.COREPACK_ENABLE_DOWNLOAD_PROMPT).toBe('0')
    // Without the private runtime installed, the project command is still missing.
    await expect(withSystemPath(emptyBin, () => prepareWith(async () => undefined, [])({ argv: ['npm', 'install'], cwd: project }))).rejects.toThrow(/没有找到项目命令 npm/)
  })
})

describe('private Node.js install', () => {
  const asset: NodeAsset = { filename: 'node-test.tar.gz', rootName: 'node-test', windows: false, sha256: '0'.repeat(64) }
  /** Writes the files a real archive contains, the way the default extraction would. */
  const fakeExtract: NonNullable<NodeInstallDeps['extract']> = async (_archive, into) => {
    const runtimeRoot = path.join(into, asset.rootName)
    await mkdir(path.join(runtimeRoot, 'bin'), { recursive: true })
    await mkdir(path.join(runtimeRoot, 'lib', 'node_modules', 'corepack', 'dist'), { recursive: true })
    await writeFile(path.join(runtimeRoot, 'bin', 'node'), '')
    await writeFile(path.join(runtimeRoot, 'bin', 'npm'), '')
  }
  async function home(): Promise<string> { return mkdtemp(path.join(root, 'install-')) }
  async function leftovers(dir: string): Promise<string[]> {
    return (await readdir(managedNodeDirectory(dir))).filter(name => name.startsWith('.install-'))
  }
  async function lockIsFree(dir: string): Promise<boolean> {
    const lease = await tryFileLease(path.join(managedNodeDirectory(dir), '.install.lock'))
    lease?.release()
    return lease !== undefined
  }
  function deps(overrides: Partial<NodeInstallDeps> = {}): NodeInstallDeps & { downloads: () => number } {
    let downloads = 0
    return {
      asset,
      download: async (_asset, options) => { downloads++; options.onProgress({ received: 7, total: 7 }); expect(nodeInstallProgress()).toEqual({ received: 7, total: 7 }); return new TextEncoder().encode('archive') },
      extract: fakeExtract,
      nodeVersion: async () => `v${MANAGED_NODE_VERSION}\n`,
      ...overrides,
      downloads: () => downloads,
    }
  }

  it('removes the temporary folder, releases the lock and clears progress when extraction fails', async () => {
    const dir = await home()
    await expect(installNodeRuntime(dir, undefined, deps({ extract: async () => { throw new Error('Node.js 解压失败：broken archive') } }))).rejects.toThrow(/解压失败/)
    expect(await leftovers(dir)).toEqual([])
    expect(await lockIsFree(dir)).toBe(true)
    expect(nodeInstallProgress()).toBeUndefined()
    expect(path.join(managedNodeDirectory(dir), asset.rootName)).not.toSatisfy((file: string) => existsSync(file))
  })

  it('removes the temporary folder, releases the lock and clears progress when the version does not match', async () => {
    const dir = await home()
    await expect(installNodeRuntime(dir, undefined, deps({ nodeVersion: async () => 'v24.22.0\n' }))).rejects.toThrow(/版本与固定版本不一致/)
    expect(await leftovers(dir)).toEqual([])
    expect(await lockIsFree(dir)).toBe(true)
    expect(nodeInstallProgress()).toBeUndefined()
    expect(path.join(managedNodeDirectory(dir), asset.rootName)).not.toSatisfy((file: string) => existsSync(file))
  })

  it('installs once and does not download again when the runtime is already there', async () => {
    const dir = await home()
    const seams = deps()
    const first = await installNodeRuntime(dir, undefined, seams)
    expect(first).toMatchObject({ root: path.join(managedNodeDirectory(dir), asset.rootName), version: MANAGED_NODE_VERSION })
    expect(first.node).toSatisfy((file: string) => existsSync(file))
    expect(await leftovers(dir)).toEqual([])
    expect(await lockIsFree(dir)).toBe(true)
    expect(nodeInstallProgress()).toBeUndefined()
    const again = await installNodeRuntime(dir, undefined, seams)
    expect(again.root).toBe(first.root)
    expect(seams.downloads()).toBe(1)
  })

  it('offers a fresh install after the private runtime is removed while DSH is running', async () => {
    const dir = await home()
    const seams = deps()
    const installed = await installNodeRuntime(dir, undefined, seams)
    await rename(installed.root, path.join(dir, 'removed-runtime'))

    expect(await managedNodeForCommands(dir, seams)).toBeUndefined()
    expect((await installNodeRuntime(dir, undefined, seams)).node).toBe(installed.node)
    expect(existsSync(installed.node)).toBe(true)
    expect(seams.downloads()).toBe(2)
  })
})

describe('project package-manager selection', () => {
  it('requires the declared version and the correct Yarn generation', async () => {
    const modern = await project('yarn@4.18.1')
    expect(managerVersionIssue(modern, '4.18.1')).toBeUndefined()
    expect(managerVersionIssue(modern, '1.22.22')).toMatch(/未请求模型/)
    expect(managerVersionIssue(modern, undefined)).toMatch(/未报告/)
    expect(managerVersionIssue(await project(undefined, { 'yarn.lock': '__metadata:\n  version: 8\n' }), '1.22.22')).toMatch(/格式/)
  })
  it('reports the native Windows pnpm lock limitation without blocking Linux', async () => {
    const pnpm = await project('pnpm@12.16.1')
    expect(managerVersionIssue(pnpm, '12.16.1', 'win32')).toMatch(/存储锁.*不会放宽/)
    expect(managerVersionIssue(pnpm, '12.16.1', 'linux')).toBeUndefined()
  })
  it('uses an explicit supported declaration when several lockfiles remain', async () => {
    expect(await project('pnpm@12.16.1+sha512.abc123', { 'pnpm-lock.yaml': 'lockfileVersion: 9', 'package-lock.json': '{}' })).toMatchObject({ kind: 'vite', packageManager: 'pnpm', packageManagerVersion: '12.16.1', packageManagerSpec: 'pnpm@12.16.1+sha512.abc123', lockfile: 'pnpm-lock.yaml' })
  })
  it('rejects ambiguous locks and declared-manager conflicts', async () => {
    expect(await project(undefined, { 'pnpm-lock.yaml': '', 'yarn.lock': '' })).toMatchObject({ kind: 'unsupported', reason: expect.stringMatching(/多个/) })
    expect(await project('yarn@4.18.1', { 'package-lock.json': '{}' })).toMatchObject({ kind: 'unsupported', reason: expect.stringMatching(/yarn.lock/) })
  })
  it.each([null, 4, {}, 'bun@1.3.0', 'pnpm@latest', 'yarn@https://example.invalid/tool.js'])('does not silently reinterpret unsupported declaration %j', async manager => {
    expect(await project(manager)).toMatchObject({ kind: 'unsupported' })
  })
  it('distinguishes modern and classic Yarn locks without requiring a declaration', async () => {
    const modern = await project(undefined, { 'yarn.lock': '# Yarn lock\n__metadata:\n  version: 8\n' })
    const classic = await project(undefined, { 'yarn.lock': '# yarn lockfile v1\n' })
    expect(installArgv(modern)).toEqual({ argv: ['yarn', 'install', '--immutable'], frozen: true })
    expect(installArgv(classic)).toEqual({ argv: ['yarn', 'install', '--frozen-lockfile'], frozen: true })
  })
  it('warns about unverified modern dependency layouts before task submission', async () => {
    expect((await project('yarn@4.18.1', { 'yarn.lock': '__metadata:\n  version: 8\n' })).warning).toMatch(/PnP.*TypeScript 7/)
    expect((await project('yarn@4.18.1', { 'yarn.lock': '__metadata:\n  version: 8\n', '.yarnrc.yml': 'nodeLinker: node-modules\n' })).warning).toBeUndefined()
  })
  it('rejects a lock from another Yarn generation before installation', async () => {
    expect(await project('yarn@1.22.22', { 'yarn.lock': '__metadata:\n  version: 8\n' })).toMatchObject({ kind: 'unsupported', reason: expect.stringMatching(/格式/) })
    expect(await project('yarn@4.18.1', { 'yarn.lock': '# yarn lockfile v1\n' })).toMatchObject({ kind: 'unsupported' })
  })
  it('does not claim a lockless installation is frozen', async () => {
    const pnpm = installArgv(await project('pnpm@12.16.1')), yarn = installArgv(await project('yarn@4.18.1'))
    expect(pnpm.frozen).toBe(false); expect(pnpm.argv).not.toContain('--frozen-lockfile')
    expect(yarn.frozen).toBe(false); expect(yarn.argv).not.toContain('--immutable')
  })
  it.each(['pnpm-workspace.yaml', '.npmrc', '.yarnrc.yml', '.yarn/releases/yarn-4.cjs', '.yarn/plugins/custom.cjs', '.yarn/patches/library.patch'])('binds execution policy %s to the shared acceptance', file => {
    expect(isBound(file)).toBe(true)
  })
})
