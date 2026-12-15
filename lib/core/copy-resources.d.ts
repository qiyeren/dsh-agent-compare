import { type RunRecord } from './types.ts';
export interface CopyResource {
    readonly label: string;
    readonly path: string;
    readonly bytes: number;
    readonly files: number;
    readonly links: number;
    readonly stopsPreview: boolean;
    readonly reason?: string;
    readonly estimated?: boolean;
    readonly orphaned?: boolean;
}
export interface CopyScanLimits {
    readonly entries?: number;
    readonly deadlineMs?: number;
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
    readonly sourceMissing?: string;
}
export interface CopyCleanupScope {
    readonly copiesRoot?: string;
}
export declare function sourceMissing(repoRoot: string): Promise<boolean>;
export declare function attestOrphanedCopy(repoRoot: string, copiesRoot: string, label: string, dir: string): Promise<void>;
export declare function planCopyCleanup(record: RunRecord, signal?: AbortSignal, limits?: CopyScanLimits, scope?: CopyCleanupScope): Promise<CopyCleanupPlan>;
