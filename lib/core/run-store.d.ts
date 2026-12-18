import { type RunRecord } from './types.ts';
import { type FileLease } from './file-lock.ts';
export { BusyError } from './file-lock.ts';
export declare function defaultHome(): string;
export declare function newRunId(): string;
export interface LegacySummary {
    readonly runId: string;
    readonly schema: string;
    readonly task: string;
    readonly createdAt: number;
    readonly state: string;
    readonly legacy: true;
    readonly unavailable?: true;
    readonly reason?: string;
}
export declare class RecordUnavailableError extends Error {
    constructor(runId: string, reason: string);
}
export declare class StaleRecordError extends Error {
    constructor(runId: string);
}
export declare function repoKey(repo: string): string;
export declare class RunStore {
    private readonly historyCache;
    private historyCacheBytes;
    readonly runsDir: string;
    readonly worktreesDir: string;
    readonly warmDepsDir: string;
    readonly workspacesDir: string;
    readonly artifactsDir: string;
    readonly locksDir: string;
    readonly examplesDir: string;
    readonly home: string;
    readonly copyRoot: string;
    constructor(home?: string, copyRoot?: string);
    file(runId: string): string;
    artifacts(runId: string): string;
    copies(runId: string): string;
    warmDeps(runId: string): string;
    workspace(runId: string): string;
    save(record: RunRecord): Promise<void>;
    private readEntry;
    load(runId: string): Promise<RunRecord | undefined>;
    loadLegacy(runId: string): Promise<LegacySummary | undefined>;
    list(): Promise<RunRecord[]>;
    listAll(): Promise<{
        current: RunRecord[];
        legacy: LegacySummary[];
    }>;
    private forgetHistory;
    private historyStamp;
    private historyEntry;
    withLock<T>(key: string, fn: () => Promise<T>, opts?: {
        waitMs?: number;
        busyMessage?: string;
    }): Promise<T>;
    acquireLock(key: string, opts?: {
        waitMs?: number;
        busyMessage?: string;
    }): Promise<FileLease>;
}
