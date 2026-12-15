import { createHash } from 'node:crypto';
import { lstat, opendir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { git, ownedCopyTree, ownedWorktreeAdmin } from './git.js';
import { RUN_COORDINATION } from './types.js';
const DEPENDENCY_NAMES = new Set(['node_modules', '.vite']);
const DEPENDENCY_PATHS = new Set([path.join('.yarn', 'cache'), path.join('.yarn', 'unplugged')]);
function dependencyDirectory(relative) {
    return DEPENDENCY_NAMES.has(path.basename(relative)) || DEPENDENCY_PATHS.has(relative);
}
export async function sourceMissing(repoRoot) {
    for (const target of [repoRoot, path.join(repoRoot, '.git')]) {
        try {
            await lstat(target);
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return true;
            throw error;
        }
    }
    return false;
}
export async function attestOrphanedCopy(repoRoot, copiesRoot, label, dir) {
    if (normalizedPath(dir) !== normalizedPath(path.join(copiesRoot, label)))
        throw new Error('副本不在本次比较自己的副本目录中，保留文件。');
    const info = await lstat(dir);
    if (!info.isDirectory() || info.isSymbolicLink())
        throw new Error('副本目录是链接或不是普通目录，保留文件。');
    const marker = await lstat(path.join(dir, '.git')).catch(() => undefined);
    if (!marker?.isFile() || marker.size > 16 * 1024)
        throw new Error('副本没有可核对的 Git 指针，保留文件。');
    const pointer = /^gitdir: ([^\r\n]+)\r?\n?$/.exec(await readFile(path.join(dir, '.git'), 'utf8'))?.[1];
    if (!pointer)
        throw new Error('副本没有可核对的 Git 指针，保留文件。');
    const admin = normalizedPath(path.resolve(dir, pointer)), pool = normalizedPath(path.join(repoRoot, '.git', 'worktrees'));
    if (path.dirname(admin) !== pool)
        throw new Error('副本的 Git 指针不属于记录中的原项目，保留文件。');
    if (await lstat(admin).then(() => true, () => false))
        throw new Error('原项目的副本登记仍然存在，保留文件。');
}
function scanBudget(milliseconds) {
    let remaining = milliseconds;
    return async (inspect) => {
        const start = Date.now();
        try {
            return await inspect(start + remaining);
        }
        finally {
            remaining -= Math.max(0, Date.now() - start);
        }
    };
}
export async function planCopyCleanup(record, signal, limits = {}, scope = {}) {
    const reasons = [], resources = [], signatures = [];
    const active = new Set(['running', 'adopting', 'recovery']);
    if (record.coordination !== RUN_COORDINATION)
        reasons.push('旧记录没有当前版本的资源归属凭据，只能查看。');
    if (active.has(record.state) || record.candidates.some(candidate => !['ready', 'failed', 'cancelled', 'interrupted'].includes(candidate.stage)))
        reasons.push('比较、验收或恢复尚未结束，不能释放副本。');
    if (record.candidates.some(candidate => candidate.stopUnconfirmed) || record.adoption?.rehearsal?.stopUnconfirmed)
        reasons.push('有任务进程尚未确认退出，请先处理进程状态。');
    if (record.adoption && ['rehearsing', 'writing', 'reverting', 'needs-attention', 'needs-recovery'].includes(record.adoption.state))
        reasons.push('采用或恢复仍需要处理，不能释放副本。');
    if (record.revealedAt === undefined && record.state !== 'abandoned')
        reasons.push('请先完成选择或选择“都不满意”，再查看副本空间；盲选期间不展示各版的规模。');
    const missing = !reasons.length && scope.copiesRoot !== undefined && record.isolation === 'own-root' && await sourceMissing(record.baseline.repoRoot).catch(() => false);
    if (!reasons.length) {
        const targets = record.candidates.map(candidate => ({ label: candidate.label, dir: candidate.dir, token: candidate.ownerToken, tree: candidate.candidateTree, stopsPreview: !!candidate.preview, previewCwd: candidate.preview?.cwd }));
        const rehearsal = record.adoption?.rehearsal;
        if (rehearsal?.dir)
            targets.push({ label: 'R', dir: rehearsal.dir, token: rehearsal.ownerToken, tree: rehearsal.tree, stopsPreview: false, previewCwd: undefined });
        const scanSource = scanBudget(limits.deadlineMs ?? 20_000);
        const sizeDependencies = scanBudget(limits.dependencyDeadlineMs ?? 8_000);
        for (const target of targets) {
            signal?.throwIfAborted();
            if (!target.dir) {
                if (target.stopsPreview)
                    reasons.push(`副本 ${target.label}：预览缺少对应副本目录，不能确认本次释放范围。`);
                continue;
            }
            const resource = { label: target.label, path: target.dir, bytes: 0, files: 0, links: 0, stopsPreview: target.stopsPreview };
            try {
                const stat = await lstat(target.dir).catch(error => { if (error.code === 'ENOENT')
                    return undefined; throw error; });
                if (!stat) {
                    if (target.stopsPreview)
                        throw new Error('预览对应的副本目录不存在，请先处理预览状态。');
                    continue;
                }
                if (target.previewCwd && normalizedPath(target.previewCwd) !== normalizedPath(target.dir))
                    throw new Error('预览目录与副本不一致，不能确认本次释放范围。');
                if (missing)
                    await attestOrphanedCopy(record.baseline.repoRoot, scope.copiesRoot, target.label, target.dir);
                else {
                    if (!target.token || !target.tree)
                        throw new Error('没有完整的归属与封存依据，保留副本。');
                    const copy = { repo: record.baseline.repoRoot, owner: { runId: record.runId, label: target.label, token: target.token }, yarnModern: record.acceptance.runtime.yarnModern };
                    await ownedWorktreeAdmin(copy.repo, target.dir, copy.owner);
                    if (await ownedCopyTree(target.dir, copy, target.tree) !== target.tree)
                        throw new Error('副本有未封存的后续修改，保留文件；请先导出或保存这些改动。');
                }
                const dir = target.dir;
                const usage = await scanSource(deadline => measureDirectory(dir, { deadline, entries: limits.entries ?? 100_000 }, signal));
                const dependencies = limits.measureDependencies === false ? undefined
                    : await sizeDependencies(deadline => measureDependencies(usage.dependencies, { deadline, entries: limits.dependencyEntries ?? 400_000 }, signal));
                const counts = dependencies ? { bytes: usage.counts.bytes + dependencies.bytes, files: usage.counts.files + dependencies.files, links: usage.counts.links + dependencies.links } : usage.counts;
                resources.push({ ...resource, ...counts, ...(dependencies?.estimated ? { estimated: true } : {}), ...(missing ? { orphaned: true } : {}) });
                signatures.push(usage.fingerprint);
            }
            catch (error) {
                signal?.throwIfAborted();
                const reason = error.message;
                resources.push({ ...resource, reason });
                reasons.push(`副本 ${target.label}：${reason}`);
            }
        }
        if (!resources.length)
            reasons.push('没有可释放的工作副本；运行记录与撤销原件继续保留。');
    }
    let retained;
    if (!missing && (record.revealedAt !== undefined || record.state === 'abandoned')) {
        const refs = await git(record.baseline.repoRoot, ['for-each-ref', '--format=%(refname)', `refs/agent-compare/${record.runId}/`]).then(text => text.trim() ? text.trim().split('\n').length : 0).catch(() => undefined);
        retained = { ...(refs === undefined ? {} : { gitRefs: refs }), childSessions: record.candidates.filter(candidate => !!candidate.childId).length, sealedPatches: record.candidates.filter(candidate => !!candidate.patchFile).length, sourceRepository: record.baseline.repoRoot };
    }
    const base = { version: 1, runId: record.runId, rev: record.rev, state: record.state, allowed: reasons.length === 0, reasons, resources, bytes: resources.reduce((sum, resource) => sum + resource.bytes, 0), ...(retained ? { retained } : {}), ...(missing ? { sourceMissing: record.baseline.repoRoot } : {}) };
    const bound = { version: base.version, runId: base.runId, rev: base.rev, state: base.state, allowed: base.allowed, reasons, resources: resources.map(resource => ({ label: resource.label, path: resource.path, stopsPreview: resource.stopsPreview, reason: resource.reason, ...(resource.orphaned ? { orphaned: true } : {}) })), signatures };
    return { ...base, token: createHash('sha256').update(JSON.stringify(bound)).digest('hex') };
}
function normalizedPath(value) {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}
const LIMIT_MESSAGE = '空间扫描超过本次上限，尚未确认完整清单；未删除任何副本。';
async function measureDirectory(root, limits, signal) {
    const canonical = await realpath(root), counts = { bytes: 0, files: 0, links: 0 }, hash = createHash('sha256'), dependencies = [];
    let entries = 0;
    const pending = [root];
    while (pending.length) {
        signal?.throwIfAborted();
        if (Date.now() > limits.deadline || entries > limits.entries)
            throw new Error(LIMIT_MESSAGE);
        const directory = pending.pop(), before = await lstat(directory);
        if (!before.isDirectory() || before.isSymbolicLink())
            throw new Error('扫描期间目录被替换，保留副本。');
        const actual = await realpath(directory), relative = path.relative(canonical, actual);
        if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative))
            throw new Error('资源路径离开了副本，保留目录。');
        const names = [];
        const opened = await opendir(directory);
        for await (const entry of opened) {
            signal?.throwIfAborted();
            if (entries + names.length >= limits.entries || Date.now() > limits.deadline)
                throw new Error(LIMIT_MESSAGE);
            names.push(entry.name);
        }
        names.sort();
        for (const name of names) {
            if (++entries > limits.entries || Date.now() > limits.deadline)
                throw new Error(LIMIT_MESSAGE);
            const file = path.join(directory, name), stat = await lstat(file), inside = path.relative(root, file);
            if (stat.isDirectory() && !stat.isSymbolicLink() && dependencyDirectory(inside)) {
                hash.update(JSON.stringify([inside, stat.dev, stat.ino, 'dependency']));
                dependencies.push(file);
                continue;
            }
            hash.update(JSON.stringify([inside, stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.isSymbolicLink()]));
            if (stat.isSymbolicLink())
                counts.links++;
            else if (stat.isDirectory())
                pending.push(file);
            else if (stat.isFile()) {
                counts.files++;
                counts.bytes += stat.size;
            }
            else
                throw new Error('副本中有不支持的特殊文件，保留目录。');
        }
        const after = await lstat(directory);
        if (after.dev !== before.dev || after.ino !== before.ino || after.mtimeMs !== before.mtimeMs || after.isSymbolicLink())
            throw new Error('扫描期间副本发生变化，请刷新清单。');
    }
    return { counts, fingerprint: hash.digest('hex'), dependencies };
}
async function measureDependencies(roots, limits, signal) {
    const counts = { bytes: 0, files: 0, links: 0, estimated: false }, pending = [...roots];
    let entries = 0;
    while (pending.length) {
        signal?.throwIfAborted();
        if (Date.now() > limits.deadline || entries >= limits.entries) {
            counts.estimated = true;
            break;
        }
        const directory = pending.pop();
        try {
            for await (const entry of await opendir(directory)) {
                signal?.throwIfAborted();
                if (++entries >= limits.entries || Date.now() > limits.deadline) {
                    counts.estimated = true;
                    break;
                }
                if (entry.isSymbolicLink()) {
                    counts.links++;
                    continue;
                }
                const file = path.join(directory, entry.name);
                if (entry.isDirectory()) {
                    pending.push(file);
                    continue;
                }
                if (entry.isFile()) {
                    counts.files++;
                    counts.bytes += (await lstat(file)).size;
                }
            }
        }
        catch (error) {
            signal?.throwIfAborted();
            if (error.code !== 'ENOENT')
                counts.estimated = true;
        }
        if (counts.estimated)
            break;
    }
    return counts;
}
