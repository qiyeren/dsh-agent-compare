export { publicView, verdictOf, type PublicCandidate, type PublicRun } from './run-view.ts';
import { type CopyCleanupPlan } from './copy-resources.ts';
import { type PrepareProjectProcess } from './project-process.ts';
import { type WindowsProcessCompatMode } from './windows-compat.ts';
import { RunStore } from './run-store.ts';
import { type Trace } from './trace.ts';
import { type PickReason, type AgentRoute, type CandidateLabel, type ChecksSpec, type RunRecord, type Strategy, type Usage } from './types.ts';
export interface AgentRunRequest {
    readonly label: CandidateLabel;
    readonly cwd: string;
    readonly prompt: string;
    readonly route: AgentRoute;
    readonly signal: AbortSignal;
    readonly hostContext?: unknown;
    readonly onProgress?: (p: AgentProgress) => void;
    readonly onUsage?: (tokens: number | undefined) => void;
}
export interface AgentProgress {
    readonly steps: number;
    readonly lastAction?: string;
    readonly tokens?: number;
    readonly trace?: Trace;
}
export interface AgentRunResult {
    readonly stopReason: string;
    readonly summary?: string;
    readonly usage: Usage;
    readonly childId?: string;
    readonly actualRoute?: AgentRoute;
    readonly trace?: Trace;
    readonly failure?: string;
    readonly outsideWrites?: readonly string[];
}
export interface AgentRunner {
    readonly isolation: 'own-root' | 'shared-root';
    run(request: AgentRunRequest): Promise<AgentRunResult>;
}
export interface StartInput {
    readonly repo: string;
    readonly task: string;
    readonly mode?: 'same-model' | 'cross-model';
    readonly candidates?: number;
    readonly strategies?: readonly Strategy[];
    readonly routes?: readonly AgentRoute[];
    readonly blind?: boolean;
    readonly checks?: ChecksSpec;
    readonly sessionId?: string;
    readonly follows?: string;
    readonly origin?: RunRecord['origin'];
    readonly generationMs?: number;
    readonly tokenBudget?: number;
    readonly windowsProcessCompat?: WindowsProcessCompatMode;
    readonly conversationContext?: RunRecord['conversationContext'];
    readonly assignment?: 'fixed' | 'shuffle';
    readonly hostContext?: unknown;
}
export interface ComparerOptions {
    readonly store?: RunStore;
    readonly runner: AgentRunner;
    readonly version: string;
    readonly onUpdate?: (record: RunRecord) => void;
    readonly onRecoveryIssue?: (issue: {
        runId: string;
        message: string;
    }) => void;
    readonly previewTimeoutMs?: number;
    readonly browserChecks?: boolean;
    readonly maxActiveRuns?: number;
    readonly generationMs?: number;
    readonly prepareProjectProcess?: PrepareProjectProcess;
}
export declare function candidatePlan(input: Pick<StartInput, 'mode' | 'candidates' | 'strategies' | 'routes'>): {
    mode: 'same-model' | 'cross-model';
    routes: AgentRoute[];
    strategies: Strategy[];
};
export declare function boundSummary(text: string): string;
export declare const DEFAULT_GENERATION_MS: number;
export declare class ChoiceChangedError extends Error {
    constructor(message?: string);
}
export declare class Comparer {
    private readonly opts;
    readonly store: RunStore;
    private readonly live;
    private readonly queues;
    private readonly startReservations;
    private readonly operations;
    private readonly owners;
    private readonly ownerUses;
    private readonly synthesisAdmissions;
    private readonly adoptionControllers;
    private readonly lifetime;
    private closing;
    private disposal?;
    constructor(opts: ComparerOptions);
    start(input: StartInput): Promise<RunRecord>;
    private startRun;
    private prepareStart;
    synthesize(runId: string, preference: string, hostContext?: unknown, route?: AgentRoute): Promise<RunRecord>;
    wait(runId: string): Promise<RunRecord | undefined>;
    get(runId: string): Promise<RunRecord | undefined>;
    readTrace(runId: string, label: CandidateLabel): Promise<Trace | undefined>;
    observe(runId: string): Promise<RunRecord | undefined>;
    private serial;
    private persist;
    private drive;
    private startWarmInstall;
    private useWarmInstall;
    private driveCandidate;
    private sealAndVerify;
    private verifyCandidate;
    retryVerification(runId: string, label: CandidateLabel): Promise<RunRecord>;
    private retryRunVerification;
    salvage(runId: string, label: CandidateLabel): Promise<RunRecord>;
    private salvageRun;
    private verifyCopy;
    private serveFiles;
    private verifyNodeCopy;
    private finishPreview;
    private noteOutsideChanges;
    private forgetExitedPreviews;
    private stopPreview;
    cancel(runId: string, label?: CandidateLabel): Promise<RunRecord | undefined>;
    private cancelRun;
    choose(runId: string, pick: CandidateLabel | 'none', note?: string): Promise<RunRecord>;
    explainChoice(runId: string, reasons: readonly PickReason[], note?: string, expectedPick?: CandidateLabel): Promise<RunRecord>;
    reopenPreview(runId: string, label: CandidateLabel): Promise<RunRecord>;
    private reopenRunPreview;
    readResultFile(runId: string, label: CandidateLabel, file: string): Promise<{
        path: string;
        size: number;
        binary: boolean;
        deleted?: true;
        text?: string;
        truncated: boolean;
    }>;
    adoptPreflight(runId: string, expectedPick?: CandidateLabel): Promise<{
        ok: boolean;
        eligible: boolean;
        reasons: string[];
        overlapping?: string[];
        targetChanged?: boolean;
        rehearsal?: boolean;
    }>;
    private preflightAdoption;
    adopt(runId: string, mode?: 'worktree' | 'branch' | 'folder', expectedPick?: CandidateLabel): Promise<RunRecord>;
    cancelAdoption(runId: string): Promise<RunRecord>;
    private adoptRun;
    private rehearse;
    private exportPick;
    revert(runId: string): Promise<RunRecord>;
    private revertRun;
    recoverAdoption(runId: string, action: 'restore' | 'keep'): Promise<RunRecord>;
    private recoverRunAdoption;
    cleanup(runId: string): Promise<RunRecord | undefined>;
    copyCleanupPlan(runId: string, signal?: AbortSignal): Promise<CopyCleanupPlan>;
    releaseCopies(runId: string, token: string): Promise<RunRecord>;
    private releaseOrphanedCopies;
    private cleanupRun;
    private releaseResources;
    recover(): Promise<string[]>;
    private recoverRuns;
    private copyUnchanged;
    private recoverRecord;
    dispose(): Promise<void>;
    private finishDisposal;
    private assertOpen;
    private operation;
    private ensureOwnership;
    private withOwnership;
    private releaseOwnership;
    control(r: RunRecord): Promise<{
        allowed: boolean;
        reason?: string;
        retryable?: boolean;
        canCancelAdoption?: boolean;
        adoptionCancellationRequested?: boolean;
    }>;
    private mustLoad;
    private fresh;
    private save;
    private mutate;
}
