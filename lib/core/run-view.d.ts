import type { Acceptance, AgentRoute, Candidate, CandidateLabel, CandidateStage, CheckResult, PreviewInfo, RunRecord, Strategy, Usage, Verdict } from './types.ts';
/** Shared by every sealing failure that found no change in the copy. */
export declare const NO_CHANGES = "\u6CA1\u6709\u6539\u52A8\u4EFB\u4F55\u6587\u4EF6";
/** Shared by action admission and the public affordance. Ownership and the live slot are checked at admission. */
export declare function synthesisUnavailable(r: RunRecord): string | undefined;
export declare function canRetryVerification(r: RunRecord, c: Candidate): boolean;
/** Which candidate the checks favour: eligibility first, then passes minus failures; a shared best score is a tie. */
export declare function favoured(cands: readonly Candidate[]): RunRecord['checksFavoured'];
/** Whether identities are visible: after the pick, or from the start of an open comparison. */
export declare function identitiesShown(r: Pick<RunRecord, 'state' | 'revealedAt' | 'blind'>): boolean;
/** A version wrote outside its own copy, or another version wrote into this one: the result is not its own. */
export declare const WROTE_OUTSIDE = "\u5728\u81EA\u5DF1\u7684\u526F\u672C\u4E4B\u5916\u5199\u4E86\u6587\u4EF6";
export declare const WRITTEN_INTO = "\u53E6\u4E00\u7248\u5728\u8FD9\u4E00\u7248\u7684\u526F\u672C\u91CC\u5199\u4E86\u6587\u4EF6\uFF0C\u7ED3\u679C\u53EF\u80FD\u4E0D\u662F\u8FD9\u4E00\u7248\u81EA\u5DF1\u7684";
/** Decide adoption eligibility from recorded facts only; siblings tell whether another version wrote into this copy. */
export declare function verdictOf(c: Candidate, acceptance: Acceptance, siblings?: readonly Candidate[]): Verdict;
export interface PublicCandidate {
    readonly label: CandidateLabel;
    readonly stage: CandidateStage;
    readonly previewUrl?: string;
    readonly previewKind?: PreviewInfo['kind'];
    /** A result without a live page: an answer, or written files. */
    readonly result?: 'answer' | 'files';
    readonly previewNote?: string;
    /** The reply of an `answer` result. It is the result itself, so it is shown before the reveal. */
    readonly answer?: string;
    /** The version's final reply beside a page or files. Before a blind pick, words naming its style are masked. */
    readonly reply?: string;
    /** Paths a `files` result wrote; they are what the user judges, so they are listed before the reveal. */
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
    /** The failure was a project command that could not be found, so installing a runtime may let a retry pass. */
    readonly commandMissing?: true;
    readonly hasScreenshot: boolean;
    readonly hasMobileScreenshot: boolean;
    readonly generation?: Candidate['generation'];
    readonly progress?: Candidate['progress'];
    /** Failed while generating, and its copy is still there: what it wrote can still be verified. */
    readonly salvageable: boolean;
    /** Finished, not being served, and its copy still exists: the preview can be started again. */
    readonly canReopenPreview: boolean;
    /** Present only after the reveal. */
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
/**
 * The view the UI and the model see. Before the reveal it carries nothing
 * that names the strategy or model. Each version's reply is part of what is
 * judged, so it is shown, with words that name its style masked.
 */
export declare function publicView(r: RunRecord): PublicRun;
