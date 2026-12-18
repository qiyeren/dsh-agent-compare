import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, lstat, readFile, readdir, realpath, rename, writeFile, unlink } from 'node:fs/promises';
import { RunStore } from '../core/run-store.js';
import { tryFileLease } from '../core/file-lock.js';
const invalid = '请输入已存在的本地空目录的绝对路径。';
const unsafe = '请选择独立目录，避开项目、个人主目录、磁盘根目录和链接。';
const unavailable = '目录不可用，请检查路径和写入权限。';
const changed = '目录设置已变化，请重新打开设置。';
const inUse = '请先结束运行和预览，并处理未完成的恢复，再切换副本目录。';
export async function pending(home) {
    return (await new RunStore(home).list()).some(r => ['running', 'adopting', 'recovery'].includes(r.state) ||
        (r.adoption && ['rehearsing', 'writing', 'reverting', 'needs-recovery'].includes(r.adoption.state)) ||
        r.adoption?.rehearsal?.stopUnconfirmed ||
        r.candidates.some(c => c.stopUnconfirmed || c.preview || !['ready', 'interrupted', 'cancelled', 'failed'].includes(c.stage)));
}
function contains(a, b) {
    const relative = path.relative(a, b);
    return !relative || !(relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative));
}
async function directoryIdentity(dir, base, workspace) {
    if (!dir || dir.length > 1024 || /[\x00-\x1F]/.test(dir) || !path.isAbsolute(dir) || /^(?:[\\/]{2})/.test(dir)
        || (process.platform === 'win32' && (!/^[a-z]:[\\/]/i.test(dir) || /[:<>"|?*]/.test(dir.slice(2))))
        || dir.split(/[\\/]/).some(segment => segment === '..' || segment === '.'))
        throw new Error(invalid);
    const target = path.resolve(dir);
    if (path.parse(target).root === target || contains(target, os.homedir()) || contains(base, target) || contains(target, base))
        throw new Error(unsafe);
    if (workspace) {
        const project = await realpath(workspace);
        if (contains(project, target) || contains(target, project))
            throw new Error(unsafe);
    }
    const info = await lstat(target, { bigint: true });
    if (!info.isDirectory() || !info.ino || info.isSymbolicLink() || path.relative(target, await realpath(target)))
        throw new Error(unsafe);
    for (let dir = target;; dir = path.dirname(dir)) {
        const marker = await lstat(path.join(dir, '.git')).catch(error => {
            if (error.code === 'ENOENT')
                return undefined;
            throw error;
        });
        if (marker)
            throw new Error(unsafe);
        if (path.dirname(dir) === dir)
            break;
    }
    await access(target, constants.W_OK | constants.R_OK | constants.X_OK);
    return [info.dev, info.ino, info.birthtimeNs].join('-');
}
export class HomeSettings {
    base;
    fixed;
    file;
    constructor(base, fixed) {
        this.base = base;
        this.fixed = fixed;
        this.file = path.join(base, 'location-v1.json');
    }
    async read() {
        const initial = { revision: '', next: '', known: [] };
        if (this.fixed)
            return initial;
        try {
            const info = await lstat(this.file);
            if (!info.isFile() || info.size > 128 * 1024 || info.isSymbolicLink())
                throw new Error(unavailable);
            const data = JSON.parse(await readFile(this.file, 'utf8'));
            if (typeof data?.revision !== 'string' || typeof data.next !== 'string' || !Array.isArray(data.known)
                || !data.known.every(item => typeof item?.dir === 'string' && typeof item.identity === 'string'))
                throw new Error(unavailable);
            return data;
        }
        catch (error) {
            if (error.code === 'ENOENT')
                return initial;
            throw new Error(unavailable);
        }
    }
    async startup() {
        try {
            const data = await this.read();
            if (data.previous && data.previous !== (data.next || this.base)) {
                const old = data.previous;
                const entry = data.known.find(item => item.dir === old);
                if (old === this.base || entry && entry.identity === await directoryIdentity(old, this.base).catch(() => undefined)) {
                    if (await pending(old))
                        return { home: old, fallback: false, deferred: true };
                }
            }
            if (!data.next)
                return { home: this.base, fallback: false };
            const saved = data.known.find(item => item.dir === data.next);
            if (saved && saved.identity === await directoryIdentity(saved.dir, this.base))
                return { home: saved.dir, fallback: false };
        }
        catch { }
        return { home: this.base, fallback: true };
    }
    async get() {
        try {
            const { revision, next } = await this.read();
            return { revision, next: next || this.base, fixed: this.fixed };
        }
        catch {
            return { revision: '', next: this.base, fixed: true, unreadable: this.file };
        }
    }
    async save(value, revision, workspace, signal, activeHome = this.base) {
        if (this.fixed)
            throw new Error('目录由配置或环境变量指定。');
        if (typeof value !== 'string' || value.trim() !== value || !workspace)
            throw new Error(invalid);
        signal.throwIfAborted();
        const lease = await tryFileLease(path.join(this.base, 'locks', 'location.sqlite'));
        if (!lease)
            throw new Error(changed);
        try {
            const data = await this.read();
            if (data.revision !== revision)
                throw new Error(changed);
            if ((value || this.base) !== activeHome && await pending(activeHome))
                throw new Error(inUse);
            data.previous = activeHome;
            if (value && value !== this.base) {
                const identity = await directoryIdentity(value, this.base, workspace);
                const dir = path.resolve(value);
                if (!data.known.some(item => item.dir === dir && item.identity === identity)) {
                    if ((await readdir(dir)).length)
                        throw new Error(invalid);
                    data.known = data.known.filter(item => item.dir !== dir);
                    data.known.push({ dir, identity });
                }
                data.next = dir;
            }
            else
                data.next = '';
            data.revision = randomUUID();
            const bytes = JSON.stringify(data);
            if (Buffer.byteLength(bytes) > 128 * 1024)
                throw new Error(unavailable);
            const temp = this.file + '.' + data.revision;
            await writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
            try {
                signal.throwIfAborted();
                await rename(temp, this.file);
            }
            catch (error) {
                await unlink(temp).catch(() => { });
                throw error;
            }
            return await this.get();
        }
        catch (error) {
            if (error instanceof Error && [changed, invalid, unsafe, inUse].includes(error.message))
                throw error;
            signal.throwIfAborted();
            throw new Error(unavailable);
        }
        finally {
            lease.release();
        }
    }
}
