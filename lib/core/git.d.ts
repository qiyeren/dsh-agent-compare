export declare const MAX_PATCH_CHARS: number;
export declare function git(cwd: string, args: readonly string[], env?: NodeJS.ProcessEnv, input?: string, limits?: {
    timeoutMs?: number;
    signal?: AbortSignal;
}): Promise<string>;
export declare function checkoutTreeFiles(repo: string, tree: string, options: {
    index: string;
    destination: string;
    files: readonly string[];
    attributes: readonly string[];
    timeoutMs: number;
}): Promise<void>;
export declare function gitTry(cwd: string, args: readonly string[]): Promise<string | undefined>;
export declare function repoRoot(dir: string): Promise<string>;
export declare function headCommit(repo: string): Promise<string | undefined>;
export declare function commitTree(repo: string, tree: string, parents: readonly (string | undefined)[], message: string): Promise<string>;
export declare function snapshotTree(repo: string, scratchDir: string, extraExcludes?: readonly string[]): Promise<string>;
export declare function treeOf(repo: string, rev: string): Promise<string>;
export declare function pinRef(repo: string, ref: string, commit: string): Promise<void>;
export declare function dropRefs(repo: string, prefix: string): Promise<void>;
export interface OwnerMark {
    readonly runId: string;
    readonly label: string;
    readonly token: string;
}
export interface OwnedCopy {
    readonly repo: string;
    readonly owner: OwnerMark;
    readonly yarnModern?: boolean;
}
export declare const YARN_RUNTIME_FILES: readonly ['.pnp.cjs', '.pnp.loader.mjs', '.pnp.data.json'];
export declare function ownedWorktreeAdmin(repo: string, dir: string, owner: OwnerMark): Promise<string>;
export declare function ownedGit(dir: string, copy: OwnedCopy, args: readonly string[], env?: NodeJS.ProcessEnv, input?: string): Promise<string>;
export declare function ownedCopyTree(dir: string, copy: OwnedCopy, referenceTree?: string): Promise<string>;
export declare function addOwnedWorktree(repo: string, dir: string, commit: string, owner: OwnerMark): Promise<void>;
export declare function registeredWorktrees(repo: string): Promise<string[]>;
export declare function removeOwnedWorktree(repo: string, dir: string, owner: OwnerMark): Promise<{
    removed: boolean;
    reason?: string;
}>;
export declare function withRepositoryWrite<T>(repo: string, operation: () => Promise<T>, opts?: {
    busyMessage?: string;
}): Promise<T>;
export declare function overlayTree(repo: string, scratchDir: string, baseTree: string, source: string, nameStatus: ReadonlyArray<{
    status: string;
    path: string;
}>): Promise<string>;
export declare function stagedFingerprint(repo: string): Promise<string>;
export declare function treeBlobs(repo: string, tree: string, keep: (p: string) => boolean): Promise<Record<string, string>>;
export declare function readBlob(repo: string, rev: string, file: string): Promise<string | undefined>;
export interface CapturedChange {
    readonly commit: string;
    readonly tree: string;
    readonly patch: string;
    readonly sha256: string;
    readonly stats: {
        files: number;
        insertions: number;
        deletions: number;
        binary: number;
    };
    readonly touched: string[];
    readonly nameStatus: Array<{
        status: string;
        path: string;
    }>;
}
export declare const ALWAYS_EXCLUDED: string[];
export declare const WORKTREE_POOL: string;
export declare function ensureWorktreePool(repo: string): Promise<string>;
export declare function captureChange(worktree: string, base: string, message: string, copy: OwnedCopy): Promise<CapturedChange>;
export declare function changedPaths(repo: string, fromTree: string, toTree: string, paths?: readonly string[]): Promise<string[]>;
export declare function writePatch(file: string, patch: string): Promise<string>;
export declare function readPatchSha(file: string): Promise<string>;
