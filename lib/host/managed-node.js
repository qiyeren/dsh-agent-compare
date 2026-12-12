import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { run } from '../core/proc.js';
import { tryFileLease } from '../core/file-lock.js';
export const MANAGED_NODE_VERSION = '24.23.0';
/** Tried in order: a mirror that is fast in mainland China, then the official site. */
export const NODE_SOURCES = [`https://npmmirror.com/mirrors/node/v${MANAGED_NODE_VERSION}`, `https://nodejs.org/dist/v${MANAGED_NODE_VERSION}`];
const MAX_ARCHIVE_BYTES = 160 * 1024 * 1024;
/**
 * Official SHA-256 values from nodejs.org/dist/v24.23.0/SHASUMS256.txt. They
 * live in the code so an archive from any mirror is checked against the
 * official release, not against a list served next to it.
 */
const SHA256 = {
    'node-v24.23.0-win-x64.zip': '7f8cb5585b380e593928948c25f94dedea987f5f5a8d51fbbf3b2a1511cc8772',
    'node-v24.23.0-win-arm64.zip': 'aae1d7736df4a9ba8d29aa4e15690b067f3444d19c1988ffddc9edfa7e9fc348',
    'node-v24.23.0-darwin-x64.tar.gz': 'fea7684ed898b204119a840a8283e7062eb61c5a185c1965996d2ebfc36ef666',
    'node-v24.23.0-darwin-arm64.tar.gz': 'fceeebf57c1f4f18aa6aa92114e60e3a55fa8a31210fffac52a2886b24a957c6',
    'node-v24.23.0-linux-x64.tar.gz': '87245483164e626bcc267117435d5642609c53df37a26cc51d9545cc9956b49a',
    'node-v24.23.0-linux-arm64.tar.gz': 'bf65da170e4379961830989f2ae8e56cc537797ff836568da955ea66a267a7fd',
    'node-v24.23.0-linux-x64-musl.tar.gz': '28d0aaedbfc74d2ffb543d98d6fe1f012d1ffbe3fa42f96761a566c70f566f80',
};
export function nodeAsset(platform = process.platform, arch = process.arch, musl = false) {
    const platformName = platform === 'win32' ? 'win' : platform === 'darwin' ? 'darwin' : platform === 'linux' ? 'linux' : undefined;
    const archName = arch === 'x64' ? 'x64' : arch === 'arm64' ? 'arm64' : undefined;
    if (!platformName || !archName)
        return undefined;
    const windows = platformName === 'win';
    const rootName = `node-v${MANAGED_NODE_VERSION}-${platformName}-${archName}${platformName === 'linux' && musl ? '-musl' : ''}`;
    const filename = `${rootName}.${windows ? 'zip' : 'tar.gz'}`;
    const sha256 = SHA256[filename];
    return sha256 ? { filename, rootName, windows, sha256 } : undefined;
}
export function supportedNodeVersion(version) {
    return version.trim().replace(/^v/, '') === MANAGED_NODE_VERSION;
}
function runtimePaths(root, windows) {
    const bin = windows ? root : path.join(root, 'bin');
    const modules = windows ? path.join(root, 'node_modules') : path.join(root, 'lib', 'node_modules');
    return { root, bin, node: path.join(bin, windows ? 'node.exe' : 'node'), npm: path.join(bin, windows ? 'npm.cmd' : 'npm'), corepack: path.join(modules, 'corepack', 'dist'), version: MANAGED_NODE_VERSION };
}
function isLinuxMusl() {
    if (process.platform !== 'linux')
        return false;
    try {
        return !process.report.getReport().header?.glibcVersionRuntime;
    }
    catch {
        return false;
    }
}
export function currentNodeAsset() {
    return nodeAsset(process.platform, process.arch, isLinuxMusl());
}
// Reuse the version probe while the installed files are present. The user can
// remove the private runtime without restarting DSH.
const verified = new Map();
/** Where the private runtime of the pinned version lives, so the user can see it before installing. */
export function managedNodeDirectory(home) {
    return path.join(path.resolve(home), 'node', MANAGED_NODE_VERSION);
}
async function reportedNodeVersion(node, signal) {
    try {
        const check = await run([node, '--version'], { cwd: os.tmpdir(), signal, timeoutMs: 10_000, maxOutput: 2000 });
        return check.code === 0 ? check.stdout : undefined;
    }
    catch {
        return undefined;
    }
}
async function extractArchive(archive, into, asset, signal) {
    const extraction = await run(['tar', asset.windows ? '-xf' : '-xzf', archive, '-C', into], { cwd: into, signal, timeoutMs: 180_000, maxOutput: 4000 });
    if (extraction.code !== 0)
        throw new Error(`Node.js 解压失败：${(extraction.stderr || extraction.stdout).slice(-1200)}`);
}
/** The private runtime, when it is installed and answers with the pinned version. */
export async function managedNodeForCommands(home, deps = {}) {
    const asset = deps.asset ?? currentNodeAsset();
    if (!asset)
        return undefined;
    const paths = runtimePaths(path.join(managedNodeDirectory(home), asset.rootName), asset.windows);
    if (!existsSync(paths.node) || !existsSync(paths.npm) || !existsSync(paths.corepack)) {
        verified.delete(paths.root);
        return undefined;
    }
    const known = verified.get(paths.root);
    if (known)
        return known;
    const version = await (deps.nodeVersion ?? reportedNodeVersion)(paths.node);
    if (version === undefined || !supportedNodeVersion(version))
        return undefined;
    verified.set(paths.root, paths);
    return paths;
}
/** Download the archive from the first source that answers, accepting only the official SHA-256. */
export async function downloadVerified(asset, options = {}) {
    const failures = [];
    for (const source of options.sources ?? NODE_SOURCES) {
        options.signal?.throwIfAborted();
        const host = new URL(source).host;
        try {
            const response = await (options.fetch ?? fetch)(`${source}/${asset.filename}`, { signal: options.signal });
            if (!response.ok || !response.body)
                throw new Error(`HTTP ${response.status}`);
            const header = Number(response.headers.get('content-length'));
            const total = Number.isFinite(header) && header > 0 ? header : undefined;
            if (total !== undefined && total > MAX_ARCHIVE_BYTES)
                throw new Error('安装包大小超出允许范围');
            const hash = createHash('sha256');
            const chunks = [];
            let received = 0;
            const reader = response.body.getReader();
            for (let part = await reader.read(); !part.done; part = await reader.read()) {
                received += part.value.byteLength;
                if (received > MAX_ARCHIVE_BYTES) {
                    await reader.cancel().catch(() => undefined);
                    throw new Error('安装包大小超出允许范围');
                }
                hash.update(part.value);
                chunks.push(part.value);
                options.onProgress?.({ received, ...(total ? { total } : {}) });
            }
            if (hash.digest('hex') !== asset.sha256)
                throw new Error('文件与官方校验码不一致，已丢弃');
            return Buffer.concat(chunks);
        }
        catch (error) {
            if (options.signal?.aborted)
                throw error;
            failures.push(`${host}：${error.message}`);
        }
    }
    throw new Error(`Node.js 下载失败（${failures.join('；')}）。请检查网络后重试。`);
}
let progress;
/** Bytes received by the install in progress, for the settings button. */
export function nodeInstallProgress() { return progress; }
export async function installNodeRuntime(home, signal, deps = {}) {
    const asset = deps.asset ?? currentNodeAsset();
    if (!asset)
        throw new Error(`当前系统 ${process.platform}/${process.arch} 暂无可用的 Node.js ${MANAGED_NODE_VERSION} 官方安装包`);
    const installed = await managedNodeForCommands(home, deps);
    if (installed)
        return installed;
    const root = managedNodeDirectory(home);
    await mkdir(root, { recursive: true });
    const lease = await tryFileLease(path.join(root, '.install.lock'));
    if (!lease) {
        for (let attempt = 0; attempt < 240; attempt++) {
            signal?.throwIfAborted();
            await new Promise(resolve => setTimeout(resolve, 500));
            const available = await managedNodeForCommands(home, deps);
            if (available)
                return available;
        }
        throw new Error('另一个 Node.js 安装仍在进行；请稍后重新检查。');
    }
    const temporary = path.join(root, `.install-${process.pid}-${Date.now()}`);
    try {
        const concurrent = await managedNodeForCommands(home, deps);
        if (concurrent)
            return concurrent;
        progress = { received: 0 };
        const onProgress = (value) => { progress = value; };
        const bytes = await (deps.download ?? ((target, options) => downloadVerified(target, options)))(asset, { signal, onProgress });
        await mkdir(temporary, { recursive: true });
        const archive = path.join(temporary, asset.filename);
        await writeFile(archive, bytes, { flag: 'wx' });
        await (deps.extract ?? extractArchive)(archive, temporary, asset, signal);
        const staged = runtimePaths(path.join(temporary, asset.rootName), asset.windows);
        if (!existsSync(staged.node) || !existsSync(staged.npm) || !existsSync(staged.corepack))
            throw new Error('Node.js 安装包缺少 node、npm 或 corepack');
        const version = await (deps.nodeVersion ?? reportedNodeVersion)(staged.node, signal);
        if (version === undefined || !supportedNodeVersion(version))
            throw new Error('下载的 Node.js 版本与固定版本不一致');
        const finalRoot = path.join(root, asset.rootName);
        await rm(finalRoot, { recursive: true, force: true });
        await rename(staged.root, finalRoot);
        const runtime = await managedNodeForCommands(home, deps);
        if (!runtime)
            throw new Error('Node.js 已解压，但安装后检查没有通过');
        return runtime;
    }
    finally {
        progress = undefined;
        await rm(temporary, { recursive: true, force: true }).catch(() => undefined);
        await lease.release();
    }
}
/**
 * What the settings strip says about the runtime a Node project needs. A
 * project whose package manager already runs gets nothing extra; one that
 * lacks it is offered the private install only when that install would help.
 */
export function runtimeAdvice(input) {
    const version = input.runtime ? { runtimeVersion: input.runtime.version } : {};
    if (input.commandFound)
        return { supported: true, ...version };
    if (!input.runtime && input.install)
        return { supported: false, runtimeInstall: input.install, reason: `还差一步：这个项目需要 Node.js 和 ${input.packageManager}。点下方按钮即可一键安装。` };
    return { supported: false, ...version, reason: input.runtime ? `插件自带的 Node.js 已安装，但仍找不到项目需要的 ${input.packageManager}；需求草稿会保留。` : `未找到项目需要的 ${input.packageManager}，当前系统也没有可用的 Node.js 官方安装包。请在 DSH 所用环境中安装后重试；需求草稿会保留。` };
}
