export declare const DEFAULT_RETENTION_DAYS = 90;
export declare const MAX_RETENTION_DAYS = 3650;
export declare const DEFAULT_COPY_ROOT: string | undefined;
export interface CopySettingsStatus {
    readonly root: string;
    readonly configuredRoot: string;
    readonly home: string;
    readonly retentionDays: number;
    readonly revision: string;
    readonly restartRequired: boolean;
    readonly fallback: boolean;
    readonly unreadable?: string;
}
export declare class CopyRootSettings {
    private readonly base;
    private readonly defaultRoot?;
    private readonly file;
    private activeHome;
    private activeRoot;
    private data;
    private unreadable;
    private fallback;
    constructor(base: string, defaultRoot?: string | undefined);
    private read;
    private safeTarget;
    private write;
    private trustedRoot;
    startup(activeHome: string): Promise<{
        root: string;
        fallback: boolean;
        migrationWarning?: string;
    }>;
    retentionDays(): number;
    describe(): CopySettingsStatus;
    save(input: {
        root?: unknown;
        retentionDays?: unknown;
        revision?: unknown;
    }, signal: AbortSignal): Promise<CopySettingsStatus>;
    ownedRoots(): Promise<string[]>;
}
