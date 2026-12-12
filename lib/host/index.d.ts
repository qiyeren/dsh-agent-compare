/**
 * DeepSeek Harness Host half of AgentCompare.
 *
 * - Each candidate runs in its own DSH session created with `ctx.agents.create`
 *   whose session `cwd` is the candidate's private copy. DSH's sandbox takes a
 *   session's requested write boundary from that `cwd` ("own-root"); its
 *   actual enforcement includes the host's platform limitations. When the host has no
 *   agent factory, the `ctx.subagents` child path is used instead
 *   ("shared-root": copies inside the repository, escapes detected afterwards).
 * - Model-facing tools: `agent_compare_start`, `agent_compare_status`.
 * - Client API: POST /agent-compare/api/<method>, fenced like every first-party route.
 *
 * Interfaces are checked against the shipped 0.2.1-rc.5 sources; anything this
 * file cannot obtain is reported as unknown rather than guessed.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type AgentRoute, type AgentRunner, type AgentRunRequest, type AgentRunResult, type RunRecord, type Usage } from '../core/index.ts';
import { type RouteConnection, type RoutePeer } from './request.ts';
export declare const name = "agent-compare";
export declare const version: string;
export declare const inject: string[];
export interface Config {
    /** `own-root` (default) or the experimental `shared-root` subagent path. */
    isolation?: 'own-root' | 'shared-root';
    /** Subagent provider for `shared-root`. */
    provider?: string;
    /** Per-candidate generation budget in minutes. */
    generationMinutes?: number;
    /** Comparisons generating at the same time. */
    maxActiveRuns?: number;
    /** Where run records, patches and copies live. */
    home?: string;
}
interface SessionEvent {
    readonly type: string;
    readonly data?: any;
}
interface SessionLike {
    readonly id: string;
    readonly header: {
        readonly cwd?: string;
        readonly origin?: string;
        readonly delegationDepth?: number;
    };
    readonly seq: number;
    append(type: string, data: unknown): void;
    snapshotEvents(from: number): readonly SessionEvent[];
    requestHeader?(): {
        config?: AgentRoute;
        adapterDefaults?: {
            reasoningEffort?: boolean;
        };
    } | undefined;
}
interface AgentLike {
    readonly id?: string;
    readonly session: SessionLike;
    readonly ctx: {
        get(name: string): unknown;
    };
    readonly options?: {
        readonly provider?: string;
        readonly model?: string;
        readonly reasoningEffort?: string;
    };
    readonly inbox?: {
        readonly nextTurn: readonly unknown[];
        readonly nextStep: readonly unknown[];
    };
    followup(message: unknown): void;
    /** Model-facing context for the next step; does not wake the agent. */
    inject?(message: unknown): void;
    cancel(cause: unknown): void;
    whenIdle(): Promise<void>;
}
interface AgentHandle {
    readonly agent: AgentLike;
    dispose(): Promise<void>;
}
interface AgentsService {
    create(options: unknown): Promise<AgentHandle>;
    list(): AgentLike[];
}
interface WebCtx {
    webServer: {
        register(route: {
            kind: 'prefix' | 'exact';
            path: string;
            auth: 'required';
            handler: (req: IncomingMessage, res: ServerResponse, peer?: RoutePeer) => Promise<void> | void;
        }): () => void;
    };
    connection: RouteConnection;
    effect(fn: () => () => void | Promise<void>, label?: string): void;
}
interface HostCtx {
    on(name: string, listener: (...args: any[]) => unknown): () => void;
    tools: {
        register(def: unknown): () => void;
    };
    inject(names: string[], cb: (sub: WebCtx) => void): unknown;
    get(name: string): unknown;
    effect(fn: () => () => void | Promise<void>, label?: string): void;
    logger: {
        info(m: string): void;
        warn(m: string): void;
    };
}
/** Aggregate only complete provider-reported counters. Cache counters are disjoint input. */
export declare function usageFromEvents(events: readonly SessionEvent[]): Usage;
/** Last non-empty assistant message text, as DSH's own subagent result selects it. */
export declare function finalText(events: readonly SessionEvent[]): string;
/** Observed activity so far: model steps taken, the latest tool call, tokens reported. */
export declare function progressOf(events: readonly SessionEvent[]): {
    steps: number;
    lastAction?: string;
    tokens?: number;
};
/** Map the epoch's last turn ending onto the subagent stop-reason vocabulary. */
export declare function stopReasonOf(events: readonly SessionEvent[]): string;
/**
 * What the model service said when the epoch's last turn ended in an error,
 * after DSH's own retries: the provider's code and message, shortened.
 */
export declare function turnFailure(events: readonly SessionEvent[]): string | undefined;
/**
 * Files a version's own tool calls wrote outside its working directory. The
 * host is asked to confine writes to the copy, but a relative path such as
 * `../B/index.html` has been seen to reach a sibling copy, so every completed
 * write is checked against the directory the version was given.
 */
export declare function writesOutside(events: readonly SessionEvent[], cwd: string): string[];
/** The conversation's folder no longer exists; the settings strip says so instead of failing. */
export declare const FOLDER_MISSING = "\u627E\u4E0D\u5230\u8FD9\u4E2A\u5BF9\u8BDD\u7684\u6587\u4EF6\u5939\uFF0C\u5B83\u53EF\u80FD\u5DF2\u88AB\u79FB\u52A8\u6216\u5220\u9664\u3002\u8BF7\u5728 DSH \u4E2D\u6253\u5F00\u73B0\u6709\u6587\u4EF6\u5939\u91CC\u7684\u5BF9\u8BDD\u3002";
/** The /ab command was stopped before the comparison was admitted. */
export declare const COMMAND_STOPPED = "\u6BD4\u8F83\u5728\u5F00\u59CB\u524D\u505C\u6B62\u4E86\uFF1A\u8FD9\u6761\u547D\u4EE4\u88AB\u4E2D\u65AD\uFF08\u4F8B\u5982\u9875\u9762\u5173\u95ED\u3001\u5237\u65B0\u6216\u70B9\u4E86\u505C\u6B62\uFF09\uFF0C\u6CA1\u6709\u521B\u5EFA\u4EFB\u4F55\u526F\u672C\u3002\u8BF7\u91CD\u65B0\u53D1\u9001\u9700\u6C42\u3002";
/** How long a finished turn must stay finished, with nothing queued, before the candidate counts as done. */
export declare const SETTLE_MS = 800;
/** After a stop, how long to wait for the session to end its turn before sealing what it wrote. */
export declare const STOP_GRACE_MS = 15000;
/** How long a session may sit idle, with nothing queued, before a turn that never began counts as over. */
export declare const UNSTARTED_MS = 10000;
/**
 * Wait until the candidate's work is over. That is the moment its last turn
 * ends with nothing queued to start another, not the moment the whole session
 * goes idle: other plugins may keep a finished session busy for minutes (for
 * example writing memories), and the result does not depend on them. A stop
 * waits briefly for the turn to end, then returns so what was written can be
 * sealed even if the session never acknowledges the stop.
 */
export declare function settled(child: Pick<AgentLike, 'session' | 'inbox' | 'whenIdle'>, start: number, signal: AbortSignal, { poll, settleMs, graceMs, unstartedMs }?: {
    graceMs?: number | undefined;
    poll?: number | undefined;
    settleMs?: number | undefined;
    unstartedMs?: number | undefined;
}): Promise<void>;
/**
 * Runs one candidate in a fresh DSH session whose `cwd` is the candidate copy.
 * The session's sandbox mode is pinned to workspace-write and approvals to
 * `never`, the same policy DSH gives its own delegated children, but the write
 * root is the copy instead of the parent's project.
 */
export declare class IsolatedSessionRunner implements AgentRunner {
    private readonly agents;
    private readonly userMessage;
    readonly isolation: 'own-root';
    constructor(agents: AgentsService, userMessage?: () => Promise<(m: unknown) => unknown>);
    run(req: AgentRunRequest): Promise<AgentRunResult>;
}
export declare function brief(r: RunRecord): Record<string, unknown>;
export declare function apply(ctx: HostCtx, config?: Config): Promise<void>;
/** Whether `child` is `parent` or below it, compared the way the platform compares paths. */
export declare function insideDirectory(parent: string, child: string | undefined): boolean;
export {};
