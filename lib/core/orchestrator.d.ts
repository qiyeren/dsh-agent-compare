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
    /** Opaque value from StartInput.hostContext (DSH: the parent Agent). */
    readonly hostContext?: unknown;
    /** Called while the agent works, whenever its observed activity changes. */
    readonly onProgress?: (p: AgentProgress) => void;
}
export interface AgentProgress {
    readonly steps: number;
    readonly lastAction?: string;
    readonly tokens?: number;
    /** Its steps so far, when the host can read them. */
    readonly trace?: Trace;
}
export interface AgentRunResult {
    readonly stopReason: string;
    readonly summary?: string;
    readonly usage: Usage;
    readonly childId?: string;
    /** The route the agent actually ran with, when the host reports it. */
    readonly actualRoute?: AgentRoute;
    /** Every step it took, when the host can read them. */
    readonly trace?: Trace;
    /** What the model service reported when the turn ended in an error. */
    readonly failure?: string;
    /** Absolute paths its own completed file writes reached outside its working directory. */
    readonly outsideWrites?: readonly string[];
}
/** The one seam to the agent host. DSH implements it with its own sessions; tests script it. */
export interface AgentRunner {
    /**
     * `own-root`: the agent requests a host write boundary rooted in `cwd`,
     * subject to host platform limitations. `shared-root`: the agent can write wherever its
     * parent can, so copies must live inside the repository and escapes are only
     * detected afterwards.
     */
    readonly isolation: 'own-root' | 'shared-root';
    run(request: AgentRunRequest): Promise<AgentRunResult>;
}
export interface StartInput {
    readonly repo: string;
    readonly task: string;
    /** `same-model` (default): one route, a style per candidate. `cross-model`: a route per candidate, one shared style. */
    readonly mode?: 'same-model' | 'cross-model';
    /** Number of candidates, 2–4. Default: the number of strategies (same-model) or routes (cross-model), else 2. */
    readonly candidates?: number;
    /** same-model: one strategy per candidate. cross-model: the shared strategy is `strategies[0]` (default balanced). */
    readonly strategies?: readonly Strategy[];
    /** same-model: routes[0] for every candidate. cross-model: one distinct route per candidate (required). */
    readonly routes?: readonly AgentRoute[];
    /** `false`: an open comparison (identities shown, order kept). Default: blind. */
    readonly blind?: boolean;
    readonly checks?: ChecksSpec;
    readonly sessionId?: string;
    readonly follows?: string;
    readonly origin?: RunRecord['origin'];
    readonly generationMs?: number;
    readonly windowsProcessCompat?: WindowsProcessCompatMode;
    /** Main-conversation excerpt for both candidates; recorded with the run. */
    readonly conversationContext?: RunRecord['conversationContext'];
    /** Fixed assignment for tests; a blind comparison shuffles, an open one keeps the chosen order. */
    readonly assignment?: 'fixed' | 'shuffle';
    /** Handed to every AgentRunner call; never persisted. */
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
    /** Disable the headless-browser check (tests without a system browser). */
    readonly browserChecks?: boolean;
    /** Comparisons generating at the same time in this process. Default 1. */
    readonly maxActiveRuns?: number;
    /** Per-candidate generation budget. Default 30 minutes. */
    readonly generationMs?: number;
    /** Required for executable project commands; the host supplies its write boundary. */
    readonly prepareProjectProcess?: PrepareProjectProcess;
}
/**
 * The candidates a start asks for: how many, and the route and strategy of
 * each, in the order the user chose them.
 */
export declare function candidatePlan(input: Pick<StartInput, 'mode' | 'candidates' | 'strategies' | 'routes'>): {
    mode: 'same-model' | 'cross-model';
    routes: AgentRoute[];
    strategies: Strategy[];
};
/** A version's final words, kept whole up to the bound; a longer text is cut on a complete character and marked. */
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
    /** Admission replaces a settled live record. No action may retain the old record across this handoff. */
    private readonly synthesisAdmissions;
    private readonly adoptionControllers;
    private readonly lifetime;
    private closing;
    private disposal?;
    constructor(opts: ComparerOptions);
    /** Validate, snapshot the baseline, bind the acceptance, persist, then work in the background. */
    start(input: StartInput): Promise<RunRecord>;
    private startRun;
    private prepareStart;
    /** Append one S to this run, without replacing its originals, choice, previews or bound acceptance. */
    synthesize(runId: string, preference: string, hostContext?: unknown, route?: AgentRoute): Promise<RunRecord>;
    /** Resolve once every candidate has settled (ready, failed or cancelled). */
    wait(runId: string): Promise<RunRecord | undefined>;
    get(runId: string): Promise<RunRecord | undefined>;
    /** What a version did while it worked, as last recorded; undefined before its first step. */
    readTrace(runId: string, label: CandidateLabel): Promise<Trace | undefined>;
    /** Reconcile a current-protocol orphan when opened after its owner exits.
     * A foreign live owner and an unmarked older record remain untouched. */
    observe(runId: string): Promise<RunRecord | undefined>;
    /** Run `fn` after every earlier operation on the same run in this process. */
    private serial;
    private persist;
    private drive;
    /**
     * Start one frozen install of the baseline's npm dependencies in a private
     * directory of the run. It runs under the same process constraints as every
     * other project command, with its own directory as the write root.
     */
    private startWarmInstall;
    /**
     * Copy the warm install into a version's copy when its manifest files are
     * the baseline's. Returns how long that took, or undefined to install normally.
     */
    private useWarmInstall;
    private driveCandidate;
    /** Freeze what the copy holds, then run the full acceptance on it. Ends in `ready` or throws. */
    private sealAndVerify;
    /** Verify the original sealed candidate again without recapturing or generating code. */
    private verifyCandidate;
    /** Explicit environment retry: same sealed bytes, original acceptance and no generation calls. */
    retryVerification(runId: string, label: CandidateLabel): Promise<RunRecord>;
    private retryRunVerification;
    /**
     * Seal and verify what a candidate had written when it failed during
     * generation (stopped by the budget, an earlier version, or a host
     * restart). Its copy must still be the one this run created.
     */
    salvage(runId: string, label: CandidateLabel): Promise<RunRecord>;
    private salvageRun;
    /**
     * Verify the copy `dir`, whose files must equal `sealedTree`, and serve it.
     * Used for each candidate and for the adoption rehearsal.
     *
     * What runs follows the project in the copy (see `profileProject`): a Vite
     * project installs, runs the shared commands and serves its build; another
     * Node project installs and runs them, and serves its `dev`/`start` script;
     * an HTML page is served as files; anything else has no live page. A result
     * without a live page is judged by its files, or by the answer alone.
     */
    private verifyCopy;
    /** No installation: serve an HTML page as files when there is one, otherwise keep the files as the result. */
    private serveFiles;
    /** Install, run the shared commands, then serve: Vite's build, or the project's server script. */
    private verifyNodeCopy;
    /** Run the page acceptance on a live preview; the preview stops if anything after it fails. */
    private finishPreview;
    /**
     * Compare the user's checkout (copies excluded) with the baseline and record
     * every differing path. Called when each candidate finishes generating.
     */
    private noteOutsideChanges;
    /** Remove only previews we launched and have observed exit. The saved checks and copy remain usable. */
    private forgetExitedPreviews;
    private stopPreview;
    /** Stop one candidate or the whole run. Shows "stopping" until each candidate has actually settled. */
    cancel(runId: string, label?: CandidateLabel): Promise<RunRecord | undefined>;
    private cancelRun;
    /**
     * Record the blind choice and reveal at once. Any finished candidate can be
     * picked; adoption rules come later. After the reveal the user may change the
     * pick to another finished candidate while nothing is adopted: the first,
     * blind pick stays recorded as `initialPick`.
     */
    choose(runId: string, pick: CandidateLabel | 'none', note?: string): Promise<RunRecord>;
    /**
     * Say why the picked version won: fixed reasons and an optional short note.
     * It changes nothing else, may follow the adoption, and an empty answer
     * clears it. A pick changed later starts without reasons.
     */
    explainChoice(runId: string, reasons: readonly PickReason[], note?: string, expectedPick?: CandidateLabel): Promise<RunRecord>;
    /**
     * Serve a finished candidate again (its preview stopped with a host
     * restart, or was never started). Uses the copy's existing build output
     * when there is one; the copy must still be the one this run created.
     */
    reopenPreview(runId: string, label: CandidateLabel): Promise<RunRecord>;
    private reopenRunPreview;
    /**
     * One file of a candidate's sealed result: its text (first 64 KB), or only
     * its size when it is binary or larger than 4 MB. Deleted paths say so.
     */
    readResultFile(runId: string, label: CandidateLabel, file: string): Promise<{
        path: string;
        size: number;
        binary: boolean;
        deleted?: true;
        text?: string;
        truncated: boolean;
    }>;
    /** Report-only adoption check: overlap, eligibility and whether a rehearsal will run. Writes nothing. */
    adoptPreflight(runId: string, expectedPick?: CandidateLabel): Promise<{
        ok: boolean;
        eligible: boolean;
        reasons: string[];
        overlapping?: string[];
        targetChanged?: boolean;
        rehearsal?: boolean;
    }>;
    private preflightAdoption;
    /**
     * Land the chosen candidate.
     *
     * `worktree` (eligible candidates only): compute the tree the checkout will
     * have afterwards; when it differs from the checked candidate (the user
     * changed other files since), build and check it in a scratch copy first.
     * Only then persist a journal, write, and verify the checkout equals that
     * tree. HEAD, the index and commits are never touched.
     *
     * `branch`: create a branch with the candidate, switching nothing. Allowed
     * for any finished candidate, so an unverified one can still be inspected.
     */
    adopt(runId: string, mode?: 'worktree' | 'branch' | 'folder', expectedPick?: CandidateLabel): Promise<RunRecord>;
    /** Interrupt only this owner's rehearsal; file handoff must finish once writing begins. */
    cancelAdoption(runId: string): Promise<RunRecord>;
    private adoptRun;
    /** Build `tree` in a scratch copy and run the full acceptance on it. */
    private rehearse;
    /**
     * Save the picked version of a folder comparison into a new subfolder of
     * that folder. Existing files are never replaced: the subfolder is new, and
     * its name gets a number when the first choice already exists.
     */
    private exportPick;
    /**
     * Undo a worktree adoption. Refuses (and lists the paths) when any touched
     * file was edited after adoption, so nothing the user wrote is overwritten.
     * A folder save is undone the same way: only unchanged saved files go.
     */
    revert(runId: string): Promise<RunRecord>;
    private revertRun;
    /**
     * Resolve a run left in `recovery`. `restore` puts every touched path that
     * still holds our content back to its pre-adopt state (paths edited by
     * someone else are listed, not touched); `keep` accepts the files as they are.
     */
    recoverAdoption(runId: string, action: 'restore' | 'keep'): Promise<RunRecord>;
    private recoverRunAdoption;
    /**
     * Stop previews and delete the copies this run can prove it created. The
     * record, patches and screenshots stay. Paths whose ownership cannot be
     * proven are kept and listed in `leftovers`.
     */
    cleanup(runId: string): Promise<RunRecord | undefined>;
    /** Explicit, inspectable copy release; source records and undo refs remain. */
    copyCleanupPlan(runId: string, signal?: AbortSignal): Promise<CopyCleanupPlan>;
    releaseCopies(runId: string, token: string): Promise<RunRecord>;
    /**
     * Delete the copies of a run whose source repository is gone. Each copy is
     * attested again right before deletion; one that fails is kept and listed.
     */
    private releaseOrphanedCopies;
    private cleanupRun;
    /** Stop this run's previews and delete its owned copies; keep the record. */
    private releaseResources;
    /**
     * After a host restart: anything still marked in flight did not finish.
     * Previews are stopped only when the process is provably ours; an
     * interrupted write becomes `recovery`, never "done" or "failed".
     */
    recover(): Promise<string[]>;
    private recoverRuns;
    /** Whether a candidate's copy still holds exactly the files it started from. */
    private copyUnchanged;
    private recoverRecord;
    dispose(): Promise<void>;
    private finishDisposal;
    private assertOpen;
    private operation;
    private ensureOwnership;
    private withOwnership;
    private releaseOwnership;
    /** A snapshot for presentation; every action acquires ownership again. */
    control(r: RunRecord): Promise<{
        allowed: boolean;
        reason?: string;
        retryable?: boolean;
        canCancelAdoption?: boolean;
        adoptionCancellationRequested?: boolean;
    }>;
    private mustLoad;
    /** The live record, or a fresh read from disk (another process may have saved). */
    private fresh;
    private save;
    private mutate;
}
