import { type RunRecord } from './types.ts';
export interface CopyResource {
    readonly label: string;
    readonly path: string;
    readonly bytes: number;
    readonly files: number;
    readonly links: number;
    readonly stopsPreview: boolean;
    readonly reason?: string;
    /** Dependency and cache directories were sized within a time budget; the totals are a lower bound. */
    readonly estimated?: boolean;
    /** The source repository is gone; ownership was proven from the run's own copies folder instead. */
    readonly orphaned?: boolean;
}
export interface CopyScanLimits {
    /** Directory entries outside dependency and cache directories. */
    readonly entries?: number;
    readonly deadlineMs?: number;
    /** Size dependency and cache directories for display. Release skips it. */
    readonly measureDependencies?: boolean;
    readonly dependencyEntries?: number;
    readonly dependencyDeadlineMs?: number;
}
export interface CopyCleanupPlan {
    readonly version: 1;
    readonly runId: string;
    readonly rev: number;
    readonly state: string;
    readonly allowed: boolean;
    readonly reasons: string[];
    readonly resources: CopyResource[];
    readonly bytes: number;
    readonly token: string;
    readonly retained?: {
        readonly gitRefs?: number;
        readonly childSessions: number;
        readonly sealedPatches: number;
        readonly sourceRepository: string;
    };
    /** The recorded source repository no longer exists; its copies can only be released. */
    readonly sourceMissing?: string;
}
/** Where this run's own copies live; needed to release copies whose source repository is gone. */
export interface CopyCleanupScope {
    readonly copiesRoot?: string;
}
/** The recorded repository folder, or its `.git`, no longer exists. Other errors are not treated as missing. */
export declare function sourceMissing(repoRoot: string): Promise<boolean>;
/**
 * Prove, without the deleted repository, that `dir` is this run's copy: it is
 * exactly the run's copy folder for `label`, a plain directory, and a Git
 * worktree whose administration lived inside the recorded repository and is
 * gone with it. Anything else keeps the files.
 */
export declare function attestOrphanedCopy(repoRoot: string, copiesRoot: string, label: string, dir: string): Promise<void>;
/** Inspect only. Never follows dependency links or deletes user material. */
export declare function planCopyCleanup(record: RunRecord, signal?: AbortSignal, limits?: CopyScanLimits, scope?: CopyCleanupScope): Promise<CopyCleanupPlan>;
