import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { lstat, mkdir, opendir, rmdir, rm } from 'node:fs/promises';
import { tryFileLease } from '../core/file-lock.js';
const DAY = 86_400_000;
const MAX_ITEMS = 500;
const RUN_ID = /^[a-f0-9]{8}$/;
const TOKEN = /^[0-9a-f]{64}$/;
function quiescent(record) {
    if (['running', 'adopting', 'recovery'].includes(record.state))
        return false;
    if (record.adoption && (['rehearsing', 'writing', 'reverting', 'needs-recovery'].includes(record.adoption.state)
        || record.adoption.rehearsal?.stopUnconfirmed))
        return false;
    return !record.candidates.some(c => c.stopUnconfirmed || c.preview || !['ready', 'interrupted', 'cancelled', 'failed'].includes(c.stage));
}
function safeTask(task) {
    return task.replace(/\s+/g, ' ').trim().slice(0, 100);
}
function digest(value) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
async function directoryIdentity(dir) {
    let info;
    try {
        info = await lstat(dir, { bigint: true });
    }
    catch (error) {
        if (['ENOENT', 'ENOTDIR'].includes(error.code ?? ''))
            return undefined;
        throw error;
    }
    if (!info.isDirectory() || info.isSymbolicLink())
        return undefined;
    const identity = [info.dev, info.ino, info.birthtimeNs, info.mtimeNs].join('-');
    let bytes = 0;
    const deadline = Date.now() + 300;
    const pending = [dir];
    while (pending.length && Date.now() <= deadline) {
        const current = pending.pop();
        let handle;
        try {
            handle = await opendir(current);
        }
        catch {
            continue;
        }
        try {
            for await (const entry of handle) {
                if (Date.now() > deadline)
                    break;
                try {
                    const child = await lstat(path.join(current, entry.name), { bigint: true });
                    if (child.isSymbolicLink())
                        continue;
                    if (child.isDirectory())
                        pending.push(path.join(current, entry.name));
                    else if (child.isFile())
                        bytes += Number(child.size);
                }
                catch { }
            }
        }
        finally { }
    }
    return { bytes, identity };
}
export class CopyRetention {
    store;
    settings;
    comparison;
    now;
    last = null;
    constructor(store, settings, comparison, now = Date.now) {
        this.store = store;
        this.settings = settings;
        this.comparison = comparison;
        this.now = now;
    }
    lastScan() { return this.last; }
    async locked(signal, work) {
        await mkdir(path.join(this.store.locksDir), { recursive: true });
        const lease = await tryFileLease(path.join(this.store.locksDir, 'retention.sqlite'));
        if (!lease)
            throw new Error('存储清理正在执行，请稍后重试。');
        try {
            signal?.throwIfAborted();
            return await work();
        }
        finally {
            lease.release();
        }
    }
    async extras(record, roots, deadline) {
        const extras = [];
        for (const root of roots) {
            for (const [dirName, kind] of [['d', 'cache'], ['ws', 'workspace']]) {
                const dir = path.join(root, dirName, record.runId);
                if (Date.now() > deadline)
                    continue;
                try {
                    const located = await directoryIdentity(dir);
                    if (located && located.bytes > 0)
                        extras.push({ path: dir, kind, bytes: located.bytes, identity: located.identity });
                }
                catch { }
            }
        }
        return extras;
    }
    async prepare(signal) {
        const days = this.settings.retentionDays();
        const now = this.now();
        const roots = await this.settings.ownedRoots();
        const records = await this.store.list();
        const prepared = [];
        const deferred = [];
        const seen = new Set();
        for (const record of records) {
            signal?.throwIfAborted();
            if (!RUN_ID.test(record.runId) || seen.has(record.runId))
                continue;
            seen.add(record.runId);
            const ageMs = now - record.updatedAt;
            if (!Number.isFinite(ageMs) || ageMs < days * DAY)
                continue;
            const ageDays = Math.floor(ageMs / DAY);
            const released = record.copiesReleasedAt !== undefined;
            let plan;
            try {
                if (!released) {
                    plan = await this.comparison.copyCleanupPlan(record.runId, signal);
                    if (!plan.allowed) {
                        deferred.push({ runId: record.runId, task: safeTask(record.task), state: record.state, ageDays, reason: (plan.reasons.join('；') || '当前不可操作这次比较').slice(0, 180) });
                        continue;
                    }
                }
                else if (!quiescent(record))
                    continue;
                const deadline = Date.now() + 1000;
                let extras = [];
                if (released || plan?.resources.length)
                    extras = await this.extras(record, roots, deadline);
                const copyBytes = plan?.resources.length ? plan.bytes : 0;
                const cacheBytes = extras.reduce((sum, item) => sum + item.bytes, 0);
                if (copyBytes === 0 && extras.length === 0)
                    continue;
                const copyToken = plan?.resources.length ? plan.token : '';
                const token = digest({
                    version: 1, runId: record.runId, rev: record.rev, state: record.state,
                    copiesReleasedAt: record.copiesReleasedAt ?? null, copyToken,
                    extras: extras.map(item => ({ path: item.path, identity: item.identity, kind: item.kind, bytes: item.bytes })),
                });
                const item = {
                    runId: record.runId, task: safeTask(record.task), state: record.state, ageDays,
                    bytes: copyBytes + cacheBytes, copyBytes, cacheBytes,
                    labels: [...new Set((plan?.resources ?? []).map(resource => resource.label).filter(label => Boolean(label)))],
                    token,
                };
                prepared.push({ record, ...(plan?.resources.length ? { plan } : {}), extras, public: item });
            }
            catch (error) {
                if (signal?.aborted)
                    throw error;
                deferred.push({ runId: record.runId, task: safeTask(record.task), state: record.state, ageDays, reason: `暂时无法检查：${error.message}`.slice(0, 180) });
            }
        }
        prepared.sort((a, b) => b.public.bytes - a.public.bytes || b.public.ageDays - a.public.ageDays);
        const shown = prepared.slice(0, MAX_ITEMS);
        const publicScan = {
            version: 1, id: randomUUID(), scannedAt: now, retentionDays: days,
            items: shown.map(item => item.public), deferred,
            bytes: shown.reduce((sum, item) => sum + item.public.bytes, 0),
        };
        return { public: publicScan, prepared: shown };
    }
    async scan(signal) {
        return this.locked(signal, async () => {
            const result = await this.prepare(signal);
            this.last = result.public;
            return this.last;
        });
    }
    async cleanup(requested, signal) {
        if (!Array.isArray(requested) || requested.length === 0 || requested.length > MAX_ITEMS)
            throw new Error('请先扫描并选择要清理的到期项目。');
        const wanted = new Map();
        for (const raw of requested) {
            const item = raw;
            if (typeof item?.runId !== 'string' || !RUN_ID.test(item.runId) || typeof item.token !== 'string'
                || !TOKEN.test(item.token) || wanted.has(item.runId))
                throw new Error('清理清单无效，请重新扫描。');
            wanted.set(item.runId, item.token);
        }
        return this.locked(signal, async () => {
            const current = await this.prepare(signal);
            const byId = new Map(current.prepared.map(item => [item.record.runId, item]));
            const cleaned = [];
            const failed = [];
            for (const [runId, token] of wanted) {
                signal?.throwIfAborted();
                const item = byId.get(runId);
                if (!item || item.public.token !== token) {
                    failed.push({ runId, error: '清单或副本已变化，尚未删除这一项。请重新扫描后确认。' });
                    continue;
                }
                try {
                    if (item.plan?.resources.length) {
                        const record = await this.comparison.releaseCopies(runId, item.plan.token);
                        if (!record.copiesReleasedAt || record.leftovers?.length)
                            throw new Error(record.leftovers?.length ? `部分副本未能释放（${record.leftovers.length} 项），已保留记录。` : '副本尚未完全释放。');
                    }
                    for (const extra of item.extras) {
                        const located = await directoryIdentity(extra.path);
                        if (!located)
                            continue;
                        if (located.identity !== extra.identity)
                            throw new Error('缓存目录在确认后发生变化，已跳过删除。');
                        await rm(extra.path, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
                        if (existsSync(extra.path) && await directoryIdentity(extra.path))
                            throw new Error('缓存目录删除未完成。');
                    }
                    for (const root of await this.settings.ownedRoots()) {
                        await rmdir(path.join(root, 'w', runId)).catch(() => { });
                    }
                    cleaned.push({ runId, ok: true, bytes: item.public.bytes });
                }
                catch (error) {
                    if (signal?.aborted)
                        throw error;
                    failed.push({ runId, error: error.message });
                }
            }
            try {
                const after = await this.prepare(signal);
                this.last = after.public;
                return { cleaned, failed, scan: after.public };
            }
            catch {
                return { cleaned, failed, scan: null };
            }
        });
    }
}
