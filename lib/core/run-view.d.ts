import type { Acceptance, AgentRoute, Candidate, CandidateLabel, CandidateStage, CheckResult, PreviewInfo, RunRecord, Strategy, Usage, Verdict } from './types.ts';
export declare function canSalvage(r: RunRecord, c: Candidate): boolean;
export declare function synthesisUnavailable(r: RunRecord): string | undefined;
export declare function canRetryVerification(r: RunRecord, c: Candidate): boolean;
export declare function favoured(cands: readonly Candidate[]): RunRecord['checksFavoured'];
export declare function identitiesShown(r: Pick<RunRecord, 'state' | 'revealedAt' | 'blind'>): boolean;
export declare const WROTE_OUTSIDE = "\u5728\u81EA\u5DF1\u7684\u526F\u672C\u4E4B\u5916\u5199\u4E86\u6587\u4EF6";
export declare const WRITTEN_INTO = "\u53E6\u4E00\u7248\u5728\u8FD9\u4E00\u7248\u7684\u526F\u672C\u91CC\u5199\u4E86\u6587\u4EF6\uFF0C\u7ED3\u679C\u53EF\u80FD\u4E0D\u662F\u8FD9\u4E00\u7248\u81EA\u5DF1\u7684";
export declare function verdictOf(c: Candidate, acceptance: Acceptance, siblings?: readonly Candidate[]): Verdict;
export interface PublicCandidate {
    readonly label: CandidateLabel;
    readonly stage: CandidateStage;
    readonly previewUrl?: string;
    readonly previewKind?: PreviewInfo['kind'];
    readonly result?: 'answer' | 'files';
    readonly previewNote?: string;
    readonly answer?: string;
    readonly reply?: string;
    readonly resultFiles?: string[];
    readonly checks?: Candidate['checks'];
    readonly execution?: Candidate['execution'];
    readonly patchStats?: Candidate['patchStats'];
    readonly touchedFiles?: string[];
    readonly timings: Candidate['timings'];
    readonly error?: Candidate['error'];
    readonly verdict?: Verdict;
    readonly usage?: Usage;
    readonly install?: Candidate['install'];
    readonly verificationHistory?: Candidate['verificationHistory'];
    readonly canRetryVerification: boolean;
    readonly commandMissing?: true;
    readonly hasScreenshot: boolean;
    readonly hasMobileScreenshot: boolean;
    readonly generation?: Candidate['generation'];
    readonly progress?: Candidate['progress'];
    readonly tokenStatus?: 'near' | 'reached' | 'unknown';
    readonly failureRetention?: 'unchanged' | 'sealed' | 'stop-unconfirmed';
    readonly salvageable: boolean;
    readonly canReopenPreview: boolean;
    readonly strategy?: Strategy;
    readonly route?: AgentRoute;
    readonly actualRoute?: AgentRoute;
    readonly summary?: string;
}
export type PublicRun = Omit<RunRecord, 'candidates' | 'baseline' | 'acceptance' | 'adoption'> & {
    candidates: PublicCandidate[];
    canSynthesize: boolean;
    baseline: {
        dirty: boolean;
        headCommit?: string;
        repoRoot: string;
        projectPath?: string;
    };
    acceptance: {
        source: Acceptance['source'];
        checks: string[];
        steps: number;
        sha256: string;
        frozenInstall: boolean;
    };
    adoption?: Omit<NonNullable<RunRecord['adoption']>, 'rehearsal' | 'preAdoptCommit' | 'expectedTree' | 'headBefore' | 'stagedBefore' | 'fileTransfer' | 'transferReturn' | 'retainedTransfers' | 'exportDigests' | 'retainedExports'> & {
        rehearsed?: boolean;
        rehearsalChecks?: CheckResult[];
        retainedDirectory?: string;
        retainedDirectories?: string[];
    };
};
export declare function publicView(r: RunRecord): PublicRun;
