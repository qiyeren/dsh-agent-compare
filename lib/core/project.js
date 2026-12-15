import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { open, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { changedPaths, readBlob, treeBlobs } from './git.js';
import { parseAcceptanceConfig, parseBrowserCheck } from './acceptance-config.js';
export const LOCKFILES = ['pnpm-lock.yaml', 'yarn.lock', 'package-lock.json'];
export async function inspectProject(dir) {
    const pkgPath = path.join(dir, 'package.json');
    if (!existsSync(pkgPath))
        return { kind: 'unsupported', packageManager: 'npm', scripts: {}, reason: '仓库根目录没有 package.json' };
    let pkg;
    try {
        pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
        if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg))
            throw new Error('根节点必须是对象');
        if (pkg.packageManager !== undefined && typeof pkg.packageManager !== 'string')
            throw new Error('packageManager 必须是文本');
        for (const key of ['scripts', 'dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
            const value = pkg[key];
            if (value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(entry => typeof entry !== 'string')))
                throw new Error(`${key} 必须是文本键值对象`);
        }
    }
    catch (error) {
        return { kind: 'unsupported', packageManager: 'npm', scripts: {}, reason: `package.json 无法解析：${error.message}` };
    }
    const scripts = pkg.scripts ?? {};
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const locks = LOCKFILES.filter(f => existsSync(path.join(dir, f)));
    const declaration = pkg.packageManager?.match(/^(npm|pnpm|yarn)@(\d+\.\d+\.\d+(?:-[\da-zA-Z.-]+)?)(?:\+[\da-zA-Z.-]+)?$/);
    if (pkg.packageManager !== undefined && !declaration)
        return { kind: 'unsupported', packageManager: 'npm', scripts, reason: 'packageManager 需要声明受支持的准确版本，例如 pnpm@12.16.1 或 yarn@4.18.1；目前支持 npm、pnpm 和 Yarn。' };
    if (!declaration && locks.length > 1)
        return { kind: 'unsupported', packageManager: 'npm', scripts, reason: '存在多个包管理器锁文件，请在 package.json 的 packageManager 中明确选择；不会自动猜测安装方式。' };
    const packageManager = declaration ? declaration[1] : locks[0] === 'pnpm-lock.yaml' ? 'pnpm' : locks[0] === 'yarn.lock' ? 'yarn' : 'npm';
    const expected = packageManager === 'pnpm' ? 'pnpm-lock.yaml' : packageManager === 'yarn' ? 'yarn.lock' : 'package-lock.json';
    const lock = locks.includes(expected) ? expected : undefined;
    const base = { packageManager, scripts, ...(lock === undefined ? {} : { lockfile: lock }), ...(declaration ? { packageManagerSpec: pkg.packageManager, packageManagerVersion: declaration[2] } : {}) };
    if (declaration && locks.length && !lock)
        return { kind: 'unsupported', ...base, reason: `packageManager 声明使用 ${packageManager}，但缺少对应的 ${expected}；请先统一项目的锁文件。` };
    let modernYarn;
    if (packageManager === 'yarn') {
        let modernLock = false;
        if (lock) {
            const handle = await open(path.join(dir, lock), 'r');
            try {
                const bytes = Buffer.alloc(8192);
                const read = await handle.read(bytes, 0, bytes.length, 0);
                modernLock = /^__metadata:\s*$/m.test(bytes.subarray(0, read.bytesRead).toString('utf8'));
            }
            finally {
                await handle.close();
            }
        }
        modernYarn = declaration ? Number(declaration[2].split('.')[0]) >= 2 : modernLock;
        if (lock && declaration && modernLock !== modernYarn)
            return { kind: 'unsupported', ...base, reason: 'Yarn 锁文件格式与 packageManager 声明不一致，请先使用该版本生成并提交对应锁文件。' };
    }
    if (deps.vite === undefined)
        return { kind: 'unsupported', ...base, ...(modernYarn === undefined ? {} : { modernYarn }), node: true, reason: '依赖里没有 vite' };
    let warning;
    if (modernYarn) {
        const config = await readFile(path.join(dir, '.yarnrc.yml'), 'utf8').catch(error => { if (error.code === 'ENOENT')
            return ''; throw error; });
        if (!/^nodeLinker:\s*(["']?)node-modules\1\s*(?:#.*)?$/m.test(config))
            warning = 'Yarn 现代版的完整验收覆盖 node-modules 模式；PnP 与 TypeScript 7 组合仍有限制。请先确认项目现有检查能够运行，失败检查不会被跳过。';
    }
    return { kind: 'vite', ...base, ...(modernYarn === undefined ? {} : { modernYarn }), ...(warning ? { warning } : {}) };
}
export function installArgv(info) {
    const frozen = info.lockfile !== undefined;
    switch (info.packageManager) {
        case 'pnpm':
            return { argv: ['pnpm', 'install', ...(frozen ? ['--frozen-lockfile'] : []), '--prefer-offline'], frozen };
        case 'yarn':
            return { argv: ['yarn', 'install', ...(info.modernYarn ? [frozen ? '--immutable' : '--no-immutable'] : frozen ? ['--frozen-lockfile'] : [])], frozen };
        case 'npm':
            return frozen
                ? { argv: ['npm', 'ci', '--prefer-offline', '--no-audit', '--no-fund'], frozen }
                : { argv: ['npm', 'install', '--prefer-offline', '--no-audit', '--no-fund'], frozen };
    }
}
export function scriptArgv(info, script) {
    return info.packageManager === 'npm' ? ['npm', 'run', script, '--silent'] : [info.packageManager, 'run', script];
}
export function managerVersionIssue(info, observed, platform = process.platform) {
    const prefix = `项目包管理器未就绪：${info.packageManager}`;
    if (!observed || !/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(observed))
        return `${prefix} 未报告可确认的版本；未请求模型。`;
    if (info.packageManagerVersion && observed.split('+')[0] !== info.packageManagerVersion)
        return `${prefix} 需要 ${info.packageManagerVersion}，当前为 ${observed}；未请求模型。`;
    if (info.packageManager === 'yarn' && info.modernYarn !== (Number(observed.split('.')[0]) >= 2))
        return `${prefix} 版本与锁文件格式不一致；未请求模型。`;
    if (platform === 'win32' && info.packageManager === 'pnpm' && Number(observed.split('.')[0]) >= 12)
        return `${prefix} ${observed} 的 Windows 存储锁需要写入候选目录之外，当前宿主沙箱不支持该路径；不会放宽写入边界，也不会自动更换项目版本；未请求模型。`;
    return undefined;
}
const VITE_BIN = path.join('node_modules', 'vite', 'bin', 'vite.js');
const PLACEHOLDER_TEST = /no test specified/i;
export function defaultChecks(info) {
    const commands = [];
    if (info.kind !== 'vite' && !info.node)
        return { commands, browser: { path: '/', failOnConsoleError: true } };
    for (const name of ['typecheck', 'lint', 'test']) {
        const body = info.scripts[name];
        if (body === undefined || PLACEHOLDER_TEST.test(body))
            continue;
        commands.push({ name, argv: scriptArgv(info, name), timeoutMs: name === 'test' ? 300_000 : 180_000 });
    }
    if (info.scripts.build !== undefined)
        commands.push({ name: 'build', argv: scriptArgv(info, 'build'), timeoutMs: 300_000 });
    else if (info.kind === 'vite')
        commands.push({ name: 'build', argv: info.modernYarn ? ['yarn', 'exec', 'vite', 'build'] : ['node', VITE_BIN, 'build'], timeoutMs: 300_000 });
    return { commands, browser: { path: '/', failOnConsoleError: true } };
}
export async function staticEntry(dir) {
    if (existsSync(path.join(dir, 'index.html')))
        return 'index.html';
    const pending = [''];
    let entry;
    while (pending.length) {
        const parent = pending.pop();
        const children = await readdir(path.join(dir, parent), { withFileTypes: true }).catch(() => undefined);
        if (!children)
            return undefined;
        if (!parent) {
            const top = children.map(child => child.name).filter(name => /\.html?$/i.test(name)).sort((a, b) => a.localeCompare(b))[0];
            if (top)
                return top;
        }
        for (const child of children) {
            if (child.isDirectory() && !child.name.startsWith('.') && child.name !== 'node_modules') {
                pending.push(path.posix.join(parent, child.name));
            }
            else if (child.isFile() && child.name === 'index.html') {
                if (entry)
                    return undefined;
                entry = path.posix.join(parent, child.name);
            }
        }
    }
    return entry;
}
export async function profileProject(dir) {
    const info = await inspectProject(dir);
    if (info.kind === 'vite')
        return { profile: 'vite', info };
    if (info.node) {
        const script = info.scripts.dev !== undefined ? 'dev' : info.scripts.start !== undefined ? 'start' : undefined;
        if (script)
            return { profile: 'node-web', info, script };
        const entry = await staticEntry(dir);
        return entry ? { profile: 'static', info, entry } : { profile: 'node', info };
    }
    const entry = await staticEntry(dir);
    const note = existsSync(path.join(dir, 'package.json')) ? info.reason : undefined;
    return { profile: entry ? 'static' : 'files', info, ...(entry ? { entry } : {}), ...(note ? { note } : {}) };
}
export const installsDependencies = (profile) => profile === 'vite' || profile === 'node-web' || profile === 'node';
export function projectRelative(projectPath, file) {
    if (!projectPath)
        return file;
    return file.startsWith(`${projectPath}/`) ? file.slice(projectPath.length + 1) : undefined;
}
const inProject = (projectPath, file) => projectPath ? `${projectPath}/${file}` : file;
export const ACCEPTANCE_FILE = '.agent-compare.json';
const CONFIG_PATTERNS = [
    /(^|\/)tsconfig[^/]*\.json$/,
    /(^|\/)(vite|vitest|playwright|jest|svelte|astro|rollup)\.config\.[cm]?[jt]sx?$/,
    /(^|\/)(eslint\.config\.[cm]?[jt]s|\.eslintrc(\.[a-z]+)?|\.prettierrc(\.[a-z]+)?|biome\.json)$/,
    /^\.(npmrc|nvmrc|node-version|yarnrc(\.yml)?)$/,
    /^pnpm-workspace\.yaml$/,
    /^\.yarn\/(releases|plugins|patches)\//,
    /^\.agent-compare\.json$/,
    /(^|\/)\.(gitignore|gitattributes|gitmodules)$/,
    /(^|\/)\.env(\.[^/]*)?$/,
    /^[^/]+\.[cm]?[jt]s$/,
    /(^|\/)(scripts|tools|config)\//,
    /(^|\/)(check|verify|validate|test|lint|setup)([.-][^/]*)?\.[cm]?[jt]s$/,
];
const TEST_PATTERNS = [/\.(test|spec)\.[cm]?[jt]sx?$/, /(^|\/)(__tests__|tests?|e2e)\//];
const isTest = (p) => TEST_PATTERNS.some((re) => re.test(p));
const isConfig = (p) => !isTest(p) && CONFIG_PATTERNS.some((re) => re.test(p));
export const isBound = (p) => isConfig(p) || isTest(p);
export async function buildAcceptance(repo, tree, info, override, windowsProcessCompat, projectPath) {
    let checks = override ?? defaultChecks(info);
    if (checks.browser !== undefined)
        checks = { ...checks, browser: parseBrowserCheck(checks.browser) };
    let source = 'defaults';
    let protectedFiles = [];
    const fileText = override === undefined ? await readBlob(repo, tree, inProject(projectPath, ACCEPTANCE_FILE)) : undefined;
    if (fileText !== undefined) {
        let parsed;
        try {
            parsed = parseAcceptanceConfig(JSON.parse(fileText), info.scripts);
        }
        catch (error) {
            throw new Error(`${ACCEPTANCE_FILE} 无法解析：${error.message}`);
        }
        const extra = (parsed.scripts ?? []).filter((s) => !checks.commands.some((c) => c.name === s));
        const commands = [...checks.commands.filter((c) => c.name !== 'build'), ...extra.map((s) => ({ name: s, argv: scriptArgv(info, s), timeoutMs: 300_000 })), ...checks.commands.filter((c) => c.name === 'build')];
        checks = { commands, browser: { ...checks.browser, ...parsed.browser } };
        source = 'repository';
        protectedFiles = parsed.protectedFiles ?? [];
    }
    const scripts = { ...info.scripts };
    const bound = await treeBlobs(repo, tree, p => {
        const relative = projectRelative(projectPath, p);
        return relative !== undefined && (isBound(relative) || protectedFiles.includes(relative));
    });
    for (const file of protectedFiles)
        if (!Object.hasOwn(bound, inProject(projectPath, file)))
            throw new Error(`${ACCEPTANCE_FILE} protectedFiles：基线中不存在 ${file}`);
    const runtime = { node: process.version, packageManager: info.packageManagerSpec ?? info.packageManager, platform: `${process.platform}-${process.arch}`, ...(info.modernYarn ? { yarnModern: true } : {}), ...(windowsProcessCompat === undefined ? {} : { windowsProcessCompat }) };
    const body = { checks, scripts, bound, runtime, ...(info.lockfile === undefined ? {} : { lockfile: info.lockfile }) };
    return {
        ...body,
        source,
        sha256: createHash('sha256').update(JSON.stringify(body)).digest('hex'),
    };
}
export async function acceptanceChanges(repo, acceptance, baseTree, candTree, projectPath) {
    const changed = await changedPaths(repo, baseTree, candTree);
    const protects = acceptance.checks.commands.length > 0;
    const touched = changed.filter((p) => {
        if (Object.hasOwn(acceptance.bound, p))
            return true;
        const relative = projectRelative(projectPath, p);
        return protects && relative !== undefined && isConfig(relative);
    });
    let dependencyChange = changed.some((p) => LOCKFILES.includes(projectRelative(projectPath, p) ?? ''));
    const manifest = inProject(projectPath, 'package.json');
    if (changed.includes(manifest)) {
        const before = parsePkg(await readBlob(repo, baseTree, manifest));
        const after = parsePkg(await readBlob(repo, candTree, manifest));
        if (!protects) {
            for (const k of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
                if (JSON.stringify(before[k] ?? {}) !== JSON.stringify(after[k] ?? {}))
                    dependencyChange = true;
            }
            return { touched, dependencyChange };
        }
        for (const name of new Set([...Object.keys(before.scripts ?? {}), ...Object.keys(after.scripts ?? {})]))
            if (after.scripts?.[name] !== before.scripts?.[name])
                touched.push(`package.json scripts.${name}`);
        for (const key of ['type', 'packageManager', 'engines', 'imports', 'exports', 'eslintConfig', 'jest', 'browserslist']) {
            if (JSON.stringify(before[key]) !== JSON.stringify(after[key]))
                touched.push(`package.json ${key}`);
        }
        for (const k of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
            if (JSON.stringify(before[k] ?? {}) !== JSON.stringify(after[k] ?? {}))
                dependencyChange = true;
        }
    }
    return { touched, dependencyChange };
}
function parsePkg(text) {
    try {
        return text === undefined ? {} : JSON.parse(text);
    }
    catch {
        return {};
    }
}
