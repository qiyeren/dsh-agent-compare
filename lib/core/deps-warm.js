import { createHash } from 'node:crypto';
import { constants, existsSync } from 'node:fs';
import { copyFile, lstat, mkdir, opendir, readFile, readdir, realpath, rm, stat, symlink } from 'node:fs/promises';
import path from 'node:path';
export const NPM_MANIFESTS = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', '.npmrc'];
const ROOT_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish'];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const TARBALL = /\.(?:tgz|tar\.gz|tar)$/i;
export async function manifestDigests(projectDir, tarballs = []) {
    const out = {};
    for (const file of [...NPM_MANIFESTS, ...tarballs]) {
        const full = path.join(projectDir, file);
        out[file] = existsSync(full) ? digest(await readFile(full)) : null;
    }
    return out;
}
async function localTarball(projectDir, resolved) {
    const spec = resolved.slice('file:'.length).replace(/\\/g, '/');
    if (!TARBALL.test(spec) || spec.startsWith('/') || /^[a-z]:/i.test(spec))
        return undefined;
    const relative = path.posix.normalize(spec);
    if (relative === '..' || relative.startsWith('../'))
        return undefined;
    try {
        const info = await lstat(path.join(projectDir, ...relative.split('/')));
        return info.isFile() ? relative : undefined;
    }
    catch {
        return undefined;
    }
}
export async function warmable(projectDir) {
    let pkg;
    let lock;
    try {
        pkg = JSON.parse(await readFile(path.join(projectDir, 'package.json'), 'utf8'));
        lock = JSON.parse(await readFile(path.join(projectDir, 'package-lock.json'), 'utf8'));
    }
    catch {
        return { ok: false, reason: 'no npm lockfile' };
    }
    if (typeof pkg.packageManager === 'string' && !pkg.packageManager.startsWith('npm@'))
        return { ok: false, reason: 'another package manager' };
    if (existsSync(path.join(projectDir, 'pnpm-lock.yaml')) || existsSync(path.join(projectDir, 'yarn.lock')))
        return { ok: false, reason: 'several lockfiles' };
    if (ROOT_SCRIPTS.some(name => typeof pkg.scripts?.[name] === 'string'))
        return { ok: false, reason: 'root install scripts' };
    const tarballs = new Set();
    for (const entry of Object.values(lock.packages ?? {})) {
        if (entry?.link === true)
            return { ok: false, reason: 'local packages' };
        if (typeof entry?.resolved !== 'string' || !entry.resolved.startsWith('file:'))
            continue;
        const tarball = await localTarball(projectDir, entry.resolved);
        if (tarball === undefined)
            return { ok: false, reason: 'local packages' };
        tarballs.add(tarball);
    }
    return { ok: true, tarballs: [...tarballs].sort() };
}
export async function stageManifests(projectDir, warmDir, tarballs = []) {
    await mkdir(warmDir, { recursive: true });
    for (const file of [...NPM_MANIFESTS, ...tarballs]) {
        const from = path.join(projectDir, file);
        if (!existsSync(from))
            continue;
        const to = path.join(warmDir, file);
        await mkdir(path.dirname(to), { recursive: true });
        await copyFile(from, to);
    }
    return { manifests: await manifestDigests(warmDir, tarballs) };
}
export function sameManifests(a, b) {
    const files = new Set([...NPM_MANIFESTS, ...Object.keys(a), ...Object.keys(b)]);
    return [...files].every(file => (a[file] ?? null) === (b[file] ?? null));
}
export const COPY_CONCURRENCY = 32;
export async function copyTree(from, to) {
    const plainDirectory = async (dir, role) => {
        const info = await lstat(dir);
        if (!info.isDirectory() || info.isSymbolicLink())
            throw new Error(`${role} must be a plain directory`);
    };
    const inside = (root, target) => {
        const relative = path.relative(root, target);
        return relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
    };
    await plainDirectory(from, 'Dependency source');
    const sourceRoot = await realpath(from);
    await mkdir(to, { recursive: true });
    await plainDirectory(to, 'Dependency destination');
    const targetRoot = await realpath(to);
    if (inside(sourceRoot, targetRoot) || inside(targetRoot, sourceRoot))
        throw new Error('Dependency source and destination must be separate directories');
    if ((await readdir(targetRoot)).length)
        throw new Error('Dependency destination must be empty');
    const files = [];
    const links = [];
    const walk = async (src, dest) => {
        await plainDirectory(src, 'Dependency source');
        await mkdir(dest, { recursive: true });
        await plainDirectory(dest, 'Dependency destination');
        for await (const entry of await opendir(src)) {
            const s = path.join(src, entry.name), d = path.join(dest, entry.name);
            if (entry.isDirectory())
                await walk(s, d);
            else if (entry.isSymbolicLink()) {
                const target = await realpath(s);
                if (!inside(sourceRoot, target))
                    throw new Error('Link resolves outside the dependency tree');
                links.push({ dest: d, target: path.join(targetRoot, path.relative(sourceRoot, target)), directory: (await stat(s)).isDirectory() });
            }
            else
                files.push([s, d]);
        }
    };
    await walk(sourceRoot, targetRoot);
    for (const link of links) {
        const kind = link.directory ? 'junction' : 'file';
        const target = process.platform === 'win32' && link.directory ? link.target : path.relative(path.dirname(link.dest), link.target) || '.';
        await symlink(target, link.dest, process.platform === 'win32' ? kind : undefined);
    }
    let next = 0, failed = false;
    const results = await Promise.allSettled(Array.from({ length: Math.min(COPY_CONCURRENCY, files.length) }, async () => {
        while (!failed && next < files.length) {
            const [s, d] = files[next++];
            try {
                await copyFile(s, d, constants.COPYFILE_FICLONE);
            }
            catch (error) {
                failed = true;
                throw error;
            }
        }
    }));
    const error = results.find(result => result.status === 'rejected');
    if (error?.status === 'rejected')
        throw error.reason;
    return files.length;
}
export async function removeTree(dir) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
