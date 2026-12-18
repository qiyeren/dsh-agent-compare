import type { CopyCleanupPlan } from '../core/copy-resources.ts';
import type { RunStore } from '../core/run-store.ts';
import type { RunRecord } from '../core/types.ts';
import type { CopyRootSettings } from './copy-settings.ts';
export interface RetentionItem {
    readonly runId: string;
    readonly task: string;
    readonly state: string;
    readonly ageDays: number;
    readonly bytes: number;
    readonly copyBytes: number;
    readonly cacheBytes: number;
    readonly labels: string[];
    readonly token: string;
}
export interface RetentionDeferred {
    readonly runId: string;
    readonly task: string;
    readonly state: string;
    readonly ageDays: number;
    readonly reason: string;
}
export interface RetentionScan {
    readonly version: 1;
    readonly id: string;
    readonly scannedAt: number;
    readonly retentionDays: number;
    readonly items: RetentionItem[];
    readonly deferred: RetentionDeferred[];
    readonly bytes: number;
}
export interface RetentionOutcome {
    readonly runId: string;
    readonly ok: boolean;
    readonly bytes: number;
    readonly error?: string;
}
export interface RetentionCleanup {
    readonly cleaned: Omit<RetentionOutcome, 'error'>[];
    readonly failed: Array<Required<Pick<RetentionOutcome, 'runId' | 'error'>>>;
    readonly scan: RetentionScan | null;
}
export interface RetentionComparison {
    copyCleanupPlan(runId: string, signal?: AbortSignal): Promise<CopyCleanupPlan>;
    releaseCopies(runId: string, token: string): Promise<RunRecord>;
}
export declare class CopyRetention {
    private readonly store;
    private readonly settings;
    private readonly comparison;
    private readonly now;
    private last;
    constructor(store: RunStore, settings: CopyRootSettings, comparison: RetentionComparison, now?: () => number);
    lastScan(): RetentionScan | null;
    private locked;
    private extras;
    private prepare;
    scan(signal?: AbortSignal): Promise<RetentionScan>;
    cleanup(requested: unknown, signal?: AbortSignal): Promise<RetentionCleanup>;
}
