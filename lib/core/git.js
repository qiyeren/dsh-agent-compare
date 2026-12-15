import { copyFile, mkdir, mkdtemp, rm, writeFile, readFile, lstat, open, readdir } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { run, runOk } from './proc.js';
import { RunStore } from './run-store.js';
import { withGitObjectWriteRetry } from './git-object-write.js';
export const MAX_PATCH_CHARS = 32 * 1024 * 1024;
function gitEnvironment(env) {
    return { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key))), ...env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' };
}
export function git(cwd, args, env, input, limits) {
    return runOk(['git', ...args], {
        cwd,
        maxOutput: MAX_PATCH_CHARS,
        env: gitEnvironment(env),
        ...(input === undefined ? {} : { input }),
        ...limits,
    });
}
export async function checkoutTreeFiles(repo, tree, options) {
    const windows = process.platform === 'win32';
    const attributeRoot = windows ? await mkdtemp(path.join(tmpdir(), 'ac-attrs-')) : options.destination;
    const env = { GIT_INDEX_FILE: options.index, GIT_WORK_TREE: attributeRoot };
    if (windows)
        Object.assign(env, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.longpaths', GIT_CONFIG_VALUE_0: 'true' });
    const limits = { timeoutMs: options.timeoutMs };
    const write = async (files, destination) => {
        if (!files.length)
            return;
        const prefix = destination.split(path.sep).join('/') + '/';
        await git(repo, ['checkout-index', '--force', '--stdin', '-z', '--prefix=' + prefix], env, files.join('\0') + '\0', limits);
    };
    try {
        await git(repo, ['read-tree', tree], env, undefined, limits);
        await write(options.attributes, attributeRoot);
        await write(options.files, options.destination);
    }
    finally {
        if (windows)
            await rm(attributeRoot, { recursive: true, force: true });
    }
}
export async function gitTry(cwd, args) {
    const r = await run(['git', ...args], { cwd, env: gitEnvironment() });
    return r.code === 0 ? r.stdout : undefined;
}
export async function repoRoot(dir) {
    return path.resolve((await git(dir, ['rev-parse', '--show-toplevel'])).trim());
}
export async function headCommit(repo) {
    return (await gitTry(repo, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']))?.trim() || undefined;
}
const AUTHOR_ENV = {
    GIT_AUTHOR_NAME: 'agent-compare',
    GIT_AUTHOR_EMAIL: 'agent-compare@localhost',
    GIT_COMMITTER_NAME: 'agent-compare',
    GIT_COMMITTER_EMAIL: 'agent-compare@localhost',
};
export async function commitTree(repo, tree, parents, message) {
    const args = ['commit-tree', tree];
    for (const p of parents)
        if (p !== undefined)
            args.push('-p', p);
    return (await git(repo, args, AUTHOR_ENV, message)).trim();
}
export async function snapshotTree(repo, scratchDir, extraExcludes = []) {
    await mkdir(scratchDir, { recursive: true });
    const allocation = await mkdtemp(path.join(scratchDir, 'index-'));
    const tmpIndex = path.join(allocation, 'index');
    const env = { GIT_INDEX_FILE: tmpIndex };
    try {
        const realIndex = path.resolve(repo, (await git(repo, ['rev-parse', '--git-path', 'index'])).trim());
        if (existsSync(realIndex))
            await copyFile(realIndex, tmpIndex);
        else if (await headCommit(repo))
            await git(repo, ['read-tree', 'HEAD'], env);
        const pathspec = ['--', '.', ...extraExcludes];
        await withGitObjectWriteRetry(() => git(repo, ['add', '-A', ...pathspec], env));
        return (await withGitObjectWriteRetry(() => git(repo, ['write-tree'], env))).trim();
    }
    finally {
        await rm(allocation, { recursive: true, force: true });
    }
}
export async function treeOf(repo, rev) {
    return (await git(repo, ['rev-parse', `${rev}^{tree}`])).trim();
}
export async function pinRef(repo, ref, commit) {
    await git(repo, ['update-ref', ref, commit]);
}
export async function dropRefs(repo, prefix) {
    const out = await gitTry(repo, ['for-each-ref', '--format=%(refname)', prefix]);
    for (const ref of (out ?? '').split('\n').filter(Boolean))
        await gitTry(repo, ['update-ref', '-d', ref]);
}
const OWNER_FILE = 'agent-compare-owner.json';
export const YARN_RUNTIME_FILES = ['.pnp.cjs', '.pnp.loader.mjs', '.pnp.data.json'];
async function metadata(file) {
    const before = await lstat(file);
    if (!before.isFile() || before.isSymbolicLink() || before.size > 16 * 1024)
        throw new Error('invalid worktree metadata file');
    const handle = await open(file, 'r');
    try {
        const opened = await handle.stat();
        if (!opened.isFile() || opened.size > 16 * 1024 || before.dev !== opened.dev || before.ino !== opened.ino)
            throw new Error('worktree metadata changed while opening');
        const bytes = Buffer.alloc(16 * 1024 + 1);
        const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
        const after = await lstat(file), final = await handle.stat();
        if (bytesRead > 16 * 1024 || after.isSymbolicLink() || after.dev !== opened.dev || after.ino !== opened.ino || final.size !== opened.size || final.mtimeMs !== opened.mtimeMs || bytesRead !== opened.size)
            throw new Error('worktree metadata changed while reading');
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, bytesRead));
    }
    finally {
        await handle.close();
    }
}
const owns = (mark, owner) => mark?.runId === owner.runId && mark.label === owner.label && mark.token === owner.token;
export async function ownedWorktreeAdmin(repo, dir, owner) {
    if (samePath(repo, dir))
        throw new Error('owned copy is the main checkout');
    const directory = await lstat(dir);
    if (!directory.isDirectory() || directory.isSymbolicLink())
        throw new Error('owned copy directory is linked or missing');
    const common = path.resolve(repo, (await git(repo, ['rev-parse', '--git-common-dir'])).trim());
    const pool = path.join(common, 'worktrees'), poolStat = await lstat(pool);
    if (!poolStat.isDirectory() || poolStat.isSymbolicLink())
        throw new Error('worktree administration directory is linked or missing');
    const matches = [];
    for (const entry of await readdir(pool, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.isSymbolicLink())
            continue;
        const admin = path.join(pool, entry.name);
        let mark;
        try {
            mark = JSON.parse(await metadata(path.join(admin, OWNER_FILE)));
        }
        catch {
            continue;
        }
        if (owns(mark, owner))
            matches.push(admin);
    }
    if (matches.length !== 1)
        throw new Error('worktree owner mark missing, different or ambiguous');
    const admin = matches[0];
    if (!samePath(path.resolve(admin, (await metadata(path.join(admin, 'commondir'))).trim()), common))
        throw new Error('worktree common directory does not match');
    if (!samePath((await metadata(path.join(admin, 'gitdir'))).trim(), path.join(dir, '.git')))
        throw new Error('worktree administration backlink does not match');
    const pointer = /^gitdir: ([^\r\n]+)\r?\n?$/.exec(await metadata(path.join(dir, '.git')))?.[1];
    if (!pointer || !samePath(path.resolve(dir, pointer), admin))
        throw new Error('candidate Git pointer does not match its owned worktree');
    return admin;
}
export async function ownedGit(dir, copy, args, env, input) {
    const admin = await ownedWorktreeAdmin(copy.repo, dir, copy.owner);
    return git(dir, ['--git-dir', admin, '--work-tree', dir, '-c', 'core.fsmonitor=false', ...args], env, input);
}
export async function ownedCopyTree(dir, copy, referenceTree) {
    const runtime = copy.yarnModern ? YARN_RUNTIME_FILES.map(file => `:(exclude,top,literal)${file}`) : [];
    const stage = async (env) => {
        await withGitObjectWriteRetry(() => ownedGit(dir, copy, ['add', '-A', '--', '.', ...ALWAYS_EXCLUDED, ...runtime], env));
        return (await withGitObjectWriteRetry(() => ownedGit(dir, copy, ['write-tree'], env))).trim();
    };
    if (referenceTree === undefined)
        return stage();
    const admin = await ownedWorktreeAdmin(copy.repo, dir, copy.owner);
    const allocation = await mkdtemp(path.join(admin, 'agent-compare-index-'));
    const env = { GIT_INDEX_FILE: path.join(allocation, 'index') };
    try {
        await ownedGit(dir, copy, ['read-tree', referenceTree], env);
        return await stage(env);
    }
    finally {
        await rm(allocation, { recursive: true, force: true });
    }
}
export async function addOwnedWorktree(repo, dir, commit, owner) {
    return withWorktreeAdministration(repo, () => addOwnedWorktreeUnlocked(repo, dir, commit, owner));
}
async function addOwnedWorktreeUnlocked(repo, dir, commit, owner) {
    if (existsSync(dir))
        throw new Error(`refusing to create a copy over an existing path: ${dir}`);
    await mkdir(path.dirname(dir), { recursive: true });
    await git(repo, ['worktree', 'add', '--detach', dir, commit]);
    await writeFile(path.join(await worktreeAdminDir(dir), OWNER_FILE), JSON.stringify(owner));
}
async function worktreeAdminDir(dir) {
    return path.resolve(dir, (await git(dir, ['rev-parse', '--git-dir'])).trim());
}
export async function registeredWorktrees(repo) {
    const out = (await gitTry(repo, ['worktree', 'list', '--porcelain', '-z'])) ?? '';
    return out.split('\0').filter((l) => l.startsWith('worktree ')).map((l) => path.resolve(l.slice('worktree '.length)));
}
function canonicalPath(p) {
    let real = path.resolve(p);
    try {
        real = realpathSync.native(real);
    }
    catch { }
    return process.platform === 'win32' ? real.toLowerCase() : real;
}
const samePath = (a, b) => canonicalPath(a) === canonicalPath(b);
export async function removeOwnedWorktree(repo, dir, owner) {
    return withWorktreeAdministration(repo, () => removeOwnedWorktreeUnlocked(repo, dir, owner));
}
async function removeOwnedWorktreeUnlocked(repo, dir, owner) {
    if (!existsSync(dir)) {
        await gitTry(repo, ['worktree', 'prune']);
        return { removed: true };
    }
    if (samePath(dir, repo))
        return { removed: false, reason: 'is the main checkout' };
    const registered = await registeredWorktrees(repo);
    if (!registered.some((w) => samePath(w, dir)))
        return { removed: false, reason: 'not a registered worktree of the repository' };
    try {
        await ownedWorktreeAdmin(repo, dir, owner);
    }
    catch (error) {
        return { removed: false, reason: error.message };
    }
    await gitTry(repo, ['worktree', 'remove', '--force', '--force', dir]);
    if (existsSync(dir))
        await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    await gitTry(repo, ['worktree', 'prune']);
    return { removed: !existsSync(dir) };
}
async function withWorktreeAdministration(repo, operation) {
    const common = path.resolve(repo, (await git(repo, ['rev-parse', '--git-common-dir'])).trim());
    const locks = new RunStore(path.join(canonicalPath(common), 'agent-compare-administration'));
    return locks.withLock('worktrees', operation, { waitMs: 60_000, busyMessage: '这个仓库的工作区管理操作仍在进行，请稍后重试' });
}
export async function withRepositoryWrite(repo, operation, opts = {}) {
    const common = path.resolve(repo, (await git(repo, ['rev-parse', '--git-common-dir'])).trim());
    const locks = new RunStore(path.join(canonicalPath(common), 'agent-compare-administration'));
    return locks.withLock('adoption', operation, opts);
}
export async function overlayTree(repo, scratchDir, baseTree, source, nameStatus) {
    await mkdir(scratchDir, { recursive: true });
    const scratch = path.resolve(scratchDir);
    const allocation = await mkdtemp(path.join(scratch, 'overlay-'));
    const env = { GIT_INDEX_FILE: path.join(allocation, 'index') };
    try {
        await git(repo, ['read-tree', baseTree], env);
        const lines = [];
        const writes = nameStatus.filter((n) => n.status !== 'D').map((n) => n.path);
        if (writes.length > 0) {
            const listed = await git(repo, ['ls-tree', '-z', '--full-tree', source, '--', ...writes.map((p) => `:(literal)${p}`)]);
            for (const rec of listed.split('\0').filter(Boolean)) {
                const [meta, p] = [rec.slice(0, rec.indexOf('\t')), rec.slice(rec.indexOf('\t') + 1)];
                const [mode, , sha] = meta.split(' ');
                lines.push(`${mode} ${sha}\t${p}`);
            }
        }
        for (const n of nameStatus)
            if (n.status === 'D')
                lines.push(`0 ${'0'.repeat(40)}\t${n.path}`);
        if (lines.length > 0)
            await git(repo, ['update-index', '-z', '--index-info'], env, lines.join('\0') + '\0');
        return (await withGitObjectWriteRetry(() => git(repo, ['write-tree'], env))).trim();
    }
    finally {
        if (path.dirname(allocation) !== scratch)
            throw new Error('Private index escaped its scratch directory');
        await rm(allocation, { recursive: true, force: true });
    }
}
export async function stagedFingerprint(repo) {
    return createHash('sha256').update(await git(repo, ['ls-files', '-s', '-z'])).digest('hex');
}
export async function treeBlobs(repo, tree, keep) {
    const out = {};
    for (const rec of (await git(repo, ['ls-tree', '-r', '-z', '--full-tree', tree])).split('\0').filter(Boolean)) {
        const tab = rec.indexOf('\t');
        const p = rec.slice(tab + 1);
        if (keep(p))
            out[p] = rec.slice(0, tab).split(' ')[2];
    }
    return out;
}
export async function readBlob(repo, rev, file) {
    return gitTry(repo, ['show', `${rev}:${file}`]);
}
export const ALWAYS_EXCLUDED = [':(exclude,glob)**/node_modules/**', ':(exclude,glob)**/.vite/**', ':(exclude,glob).agents/worktrees/**'];
export const WORKTREE_POOL = path.join('.agents', 'worktrees');
export async function ensureWorktreePool(repo) {
    const pool = path.join(repo, WORKTREE_POOL);
    if (!existsSync(pool)) {
        await mkdir(pool, { recursive: true });
        await writeFile(path.join(pool, '.gitignore'), '*\n');
    }
    return pool;
}
export async function captureChange(worktree, base, message, copy) {
    const tree = await ownedCopyTree(worktree, copy, base);
    const commit = (await ownedGit(worktree, copy, ['commit-tree', tree, '-p', base], AUTHOR_ENV, message)).trim();
    const diff = ['diff', '--no-ext-diff', '--no-textconv'];
    const patch = await ownedGit(worktree, copy, [...diff, '--binary', '--full-index', '--no-color', base, commit]);
    const numstat = await ownedGit(worktree, copy, [...diff, '--numstat', '-z', '--no-renames', base, commit]);
    const nameStatusRaw = await ownedGit(worktree, copy, [...diff, '--name-status', '-z', '--no-renames', base, commit]);
    const stats = { files: 0, insertions: 0, deletions: 0, binary: 0 };
    for (const rec of numstat.split('\0').filter(Boolean)) {
        const [ins, del] = rec.split('\t');
        stats.files++;
        if (ins === '-')
            stats.binary++;
        else {
            stats.insertions += Number(ins);
            stats.deletions += Number(del);
        }
    }
    const parts = nameStatusRaw.split('\0');
    const nameStatus = [];
    for (let i = 0; i + 1 < parts.length; i += 2) {
        const status = parts[i];
        const p = parts[i + 1];
        if (status && p)
            nameStatus.push({ status, path: p });
    }
    const sha256 = createHash('sha256').update(patch).digest('hex');
    return { commit, tree, patch, sha256, stats, touched: nameStatus.map((n) => n.path), nameStatus };
}
export async function changedPaths(repo, fromTree, toTree, paths) {
    const args = ['diff', '--name-only', '-z', '--no-renames', fromTree, toTree];
    if (paths !== undefined) {
        if (paths.length === 0)
            return [];
        args.push('--', ...paths.map((p) => `:(literal)${p}`));
    }
    return (await git(repo, args)).split('\0').filter(Boolean);
}
export async function writePatch(file, patch) {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, patch, 'utf8');
    return createHash('sha256').update(patch).digest('hex');
}
export async function readPatchSha(file) {
    return createHash('sha256').update(await readFile(file, 'utf8')).digest('hex');
}
