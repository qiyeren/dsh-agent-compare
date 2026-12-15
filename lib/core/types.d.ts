export declare const RUN_SCHEMA = "agent-compare.run/v2";
export declare const RUN_COORDINATION = "sqlite-run/v1";
export declare const LEGACY_SCHEMAS: readonly string[];
export declare const ORIGINAL_CANDIDATE_LABELS: readonly ['A', 'B', 'C', 'D', 'E', 'F'];
export declare const CANDIDATE_LABELS: readonly ["A", "B", "C", "D", "E", "F", "S"];
export declare const MAX_SYNTHESIS_PREFERENCE = 500;
export type CandidateLabel = typeof CANDIDATE_LABELS[number];
export declare const MIN_CANDIDATES = 2;
export declare const MAX_CANDIDATES: 6;
export declare function validTokenBudget(value: unknown): value is number;
export type CandidateStage = 'queued' | 'preparing' | 'generating' | 'sealing' | 'installing' | 'verifying' | 'previewing' | 'ready' | 'failed' | 'stopping' | 'cancelled' | 'interrupted';
export type RunState = 'running' | 'judging' | 'revealed' | 'adopting' | 'adopted' | 'recovery' | 'abandoned' | 'interrupted';
export interface Strategy {
    readonly id: string;
    readonly title: string;
    readonly instruction: string;
}
export interface AgentRoute {
    readonly provider?: string;
    readonly model?: string;
    readonly reasoningEffort?: string;
}
export type Usage = {
    readonly kind: 'reported';
    readonly inputTokens?: number;
    readonly outputTokens?: number;
    readonly cacheReadTokens?: number;
    readonly cacheWriteTokens?: number;
    readonly totalTokens?: number;
} | {
    readonly kind: 'unknown';
    readonly reason: string;
};
export interface CheckCommand {
    readonly name: string;
    readonly argv: readonly string[];
    readonly timeoutMs?: number;
}
export type BrowserStep = {
    readonly fill: string;
    readonly text: string;
    readonly label?: string;
} | {
    readonly click: string;
    readonly label?: string;
} | {
    readonly press: string;
    readonly key: string;
    readonly label?: string;
} | {
    readonly expectVisible: string;
    readonly label?: string;
} | {
    readonly expectCount: string;
    readonly min?: number;
    readonly max?: number;
    readonly label?: string;
} | {
    readonly expectText: string;
    readonly label?: string;
} | {
    readonly viewport: {
        readonly width: number;
        readonly height: number;
    };
    readonly label?: string;
};
export interface BrowserCheck {
    readonly path?: string;
    readonly expectText?: string;
    readonly expectSelector?: string;
    readonly failOnConsoleError?: boolean;
    readonly steps?: readonly BrowserStep[];
    readonly mobileShot?: boolean;
}
export interface ChecksSpec {
    readonly commands: readonly CheckCommand[];
    readonly browser?: BrowserCheck;
}
export interface Acceptance {
    readonly checks: ChecksSpec;
    readonly scripts: Readonly<Record<string, string>>;
    readonly bound: Readonly<Record<string, string>>;
    readonly lockfile?: string;
    readonly runtime: {
        readonly node: string;
        readonly packageManager: string;
        readonly platform: string;
        readonly yarnModern?: boolean;
        readonly windowsProcessCompat?: 'auto' | 'off';
    };
    readonly source: 'defaults' | 'repository';
    readonly sha256: string;
}
export type CheckOutcome = 'passed' | 'failed' | 'skipped' | 'timeout';
export interface CheckResult {
    readonly name: string;
    readonly outcome: CheckOutcome;
    readonly durationMs: number;
    readonly tail: string;
    readonly reason?: string;
    readonly steps?: ReadonlyArray<{
        readonly label: string;
        readonly ok: boolean;
        readonly detail?: string;
    }>;
}
export interface StageError {
    readonly stage: CandidateStage;
    readonly message: string;
}
export interface InstallFailure {
    readonly kind: 'network' | 'authentication' | 'filesystem' | 'runtime' | 'lockfile' | 'timeout' | 'cancelled' | 'unknown';
    readonly summary: string;
    readonly hint: string;
    readonly code?: string;
    readonly diagnostic?: string;
}
export interface VerificationAttempt {
    readonly recordedAt: number;
    readonly durationMs?: number;
    readonly install?: NonNullable<Candidate['install']>;
    readonly checks?: CheckResult[];
    readonly error?: StageError;
}
export interface VerificationRuntime {
    readonly hostNode: string;
    readonly platform: string;
    readonly packageManager: string;
    readonly packageManagerVersion?: string;
    readonly windowsProcessCompat?: import('./windows-compat.ts').WindowsCompatEvidence;
}
export interface PreviewInfo {
    readonly url: string;
    readonly port: number;
    readonly pid: number;
    readonly kind: 'build' | 'dev' | 'static' | 'script';
    readonly cwd: string;
    readonly launcher?: 'yarn';
    readonly inProcess?: true;
}
export interface Verdict {
    readonly eligible: boolean;
    readonly reasons: string[];
    readonly warnings: string[];
}
export interface Candidate {
    readonly label: CandidateLabel;
    readonly strategy: Strategy;
    readonly route: AgentRoute;
    actualRoute?: AgentRoute;
    stage: CandidateStage;
    generation?: {
        ended: 'completed' | 'budget' | 'token-budget' | 'agent-stopped';
        stopReason?: string;
    };
    progress?: {
        steps: number;
        lastAction?: string;
        lastActivityAt: number;
        tokens?: number;
        incompleteUsage?: true;
    };
    dir?: string;
    ownerToken?: string;
    childId?: string;
    stopReason?: string;
    outsideWrites?: string[];
    summary?: string;
    usage?: Usage;
    patchFile?: string;
    patchSha256?: string;
    patchStats?: {
        files: number;
        insertions: number;
        deletions: number;
        binary: number;
    };
    touchedFiles?: string[];
    candidateCommit?: string;
    candidateTree?: string;
    acceptanceTouched?: string[];
    dependencyChange?: boolean;
    install?: {
        argv: string[];
        frozen: boolean;
        durationMs: number;
        outcome?: 'passed' | 'failed' | 'timeout' | 'cancelled';
        failure?: InstallFailure;
        runtime?: VerificationRuntime;
        prewarmed?: boolean;
    };
    verificationHistory?: VerificationAttempt[];
    execution?: {
        enforcement: 'full' | 'partial' | 'unknown';
    };
    checks?: CheckResult[];
    checkedTree?: string;
    drift?: string[];
    preview?: PreviewInfo;
    result?: 'answer' | 'files';
    previewNote?: string;
    screenshot?: string;
    mobileScreenshot?: string;
    verdict?: Verdict;
    timings: Partial<Record<CandidateStage, {
        startedAt: number;
        endedAt?: number;
    }>>;
    error?: StageError;
    stopUnconfirmed?: boolean;
}
export interface Baseline {
    readonly repoRoot: string;
    readonly headCommit: string | undefined;
    readonly snapshotCommit: string;
    readonly snapshotTree: string;
    readonly dirty: boolean;
    readonly projectPath?: string;
}
export interface FolderTarget {
    readonly kind: 'folder';
    readonly folder?: string;
}
export declare const PICK_REASONS: readonly ['layout', 'look', 'interaction', 'wording', 'complete', 'robust', 'simple', 'fast'];
export type PickReason = typeof PICK_REASONS[number];
export declare const MAX_PICK_NOTE = 120;
export interface Choice {
    readonly pick: CandidateLabel | 'none';
    readonly at: number;
    readonly note?: string;
    readonly initialPick?: CandidateLabel | 'none';
    readonly reasons?: readonly PickReason[];
}
export type AdoptionState = 'rehearsing' | 'blocked' | 'writing' | 'reverting' | 'adopted' | 'needs-attention' | 'rolled-back' | 'needs-recovery' | 'reverted';
export interface Adoption {
    readonly label: CandidateLabel;
    readonly mode: 'worktree' | 'branch' | 'folder';
    exportPath?: string;
    exportDigests?: Record<string, string>;
    retainedExports?: string[];
    state: AdoptionState;
    readonly startedAt: number;
    endedAt?: number;
    preAdoptCommit?: string;
    expectedTree?: string;
    headBefore?: string;
    stagedBefore?: string;
    rehearsal?: {
        reused: boolean;
        tree: string;
        checks?: CheckResult[];
        dir?: string;
        ownerToken?: string;
        stopUnconfirmed?: boolean;
    };
    writtenPaths?: string[];
    fileTransfer?: {
        readonly id: string;
        readonly token: string;
    };
    transferDirection?: 'apply' | 'undo';
    transferReturn?: 'adopted' | 'recovery';
    retainedTransfers?: Array<{
        readonly id: string;
        readonly token: string;
    }>;
    branch?: string;
    message?: string;
    attention?: string[];
}
export interface ConversationContextRecord {
    readonly mode: 'recent' | 'selected';
    readonly messages: number;
    readonly chars: number;
    readonly truncated: boolean;
    readonly sha256: string;
    readonly text: string;
}
export interface RunRecord {
    readonly schema: typeof RUN_SCHEMA;
    coordination?: typeof RUN_COORDINATION;
    readonly producer: {
        readonly name: 'dsh-agent-compare';
        readonly version: string;
    };
    readonly runId: string;
    readonly createdAt: number;
    readonly task: string;
    readonly sessionId?: string;
    readonly follows?: string;
    readonly origin?: {
        readonly kind: 'command' | 'tool' | 'panel';
        readonly id?: string;
    };
    readonly conversationContext?: ConversationContextRecord;
    readonly target?: FolderTarget;
    readonly baseline: Baseline;
    readonly acceptance: Acceptance;
    readonly mode: 'same-model' | 'cross-model';
    readonly blind?: false;
    readonly isolation: 'own-root' | 'shared-root';
    readonly budget: {
        readonly generationMs: number;
        readonly tokenBudget?: number;
    };
    state: RunState;
    candidates: Candidate[];
    choice?: Choice;
    revealedAt?: number;
    checksFavoured?: CandidateLabel | 'tie' | 'none';
    adoption?: Adoption;
    outsideChanges?: string[];
    leftovers?: string[];
    copiesReleasedAt?: number;
    rev: number;
    updatedAt: number;
}
