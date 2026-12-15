export type Workspace = {
    readonly kind: 'repository';
    readonly root: string;
    readonly projectPath: string;
} | {
    readonly kind: 'folder';
    readonly folder?: string;
};
export declare function resolveWorkspace(cwd: string | undefined): Promise<Workspace>;
export declare function createPrivateWorkspace(dir: string): Promise<string>;
export declare const ENABLE_GIT_LIMITS: {
    readonly files: 5000;
    readonly bytes: number;
};
export type EnableGitCheck = {
    readonly ok: true;
    readonly folder: string;
    readonly files: number;
    readonly bytes: number;
} | {
    readonly ok: false;
    readonly reason: string;
};
export declare function checkEnableGit(folder: string, opts?: {
    timeoutMs?: number;
    limits?: {
        files: number;
        bytes: number;
    };
}): Promise<EnableGitCheck>;
export declare function enableGit(folder: string): Promise<{
    root: string;
}>;
