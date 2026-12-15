import type { IncomingMessage, ServerResponse } from 'node:http';
import { type AgentRoute, type AgentRunner, type AgentRunRequest, type AgentRunResult, type RunRecord, type Usage } from '../core/index.ts';
import { type RouteConnection, type RoutePeer } from './request.ts';
export declare const name = "agent-compare";
export declare const version: string;
export declare const inject: string[];
export interface Config {
    isolation?: 'own-root' | 'shared-root';
    provider?: string;
    generationMinutes?: number;
    maxActiveRuns?: number;
    home?: string;
}
export declare function storeHome(config: {
    home?: string;
}): string;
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
export declare function usageFromEvents(events: readonly SessionEvent[]): Usage;
export declare function finalText(events: readonly SessionEvent[]): string;
export declare function progressOf(events: readonly SessionEvent[]): {
    steps: number;
    lastAction?: string;
    tokens?: number;
};
export declare function stopReasonOf(events: readonly SessionEvent[]): string;
export declare function turnFailure(events: readonly SessionEvent[]): string | undefined;
export declare function writesOutside(events: readonly SessionEvent[], cwd: string): string[];
export declare const FOLDER_MISSING = "\u627E\u4E0D\u5230\u8FD9\u4E2A\u5BF9\u8BDD\u7684\u6587\u4EF6\u5939\uFF0C\u5B83\u53EF\u80FD\u5DF2\u88AB\u79FB\u52A8\u6216\u5220\u9664\u3002\u8BF7\u5728 DSH \u4E2D\u6253\u5F00\u73B0\u6709\u6587\u4EF6\u5939\u91CC\u7684\u5BF9\u8BDD\u3002";
export declare const COMMAND_STOPPED = "\u6BD4\u8F83\u5728\u5F00\u59CB\u524D\u505C\u6B62\u4E86\uFF1A\u8FD9\u6761\u547D\u4EE4\u88AB\u4E2D\u65AD\uFF08\u4F8B\u5982\u9875\u9762\u5173\u95ED\u3001\u5237\u65B0\u6216\u70B9\u4E86\u505C\u6B62\uFF09\uFF0C\u6CA1\u6709\u521B\u5EFA\u4EFB\u4F55\u526F\u672C\u3002\u8BF7\u91CD\u65B0\u53D1\u9001\u9700\u6C42\u3002";
export declare const SETTLE_MS = 800;
export declare const STOP_GRACE_MS = 15000;
export declare const UNSTARTED_MS = 10000;
export declare function settled(child: Pick<AgentLike, 'session' | 'inbox' | 'whenIdle'>, start: number, signal: AbortSignal, { poll, settleMs, graceMs, unstartedMs }?: {
    graceMs?: number | undefined;
    poll?: number | undefined;
    settleMs?: number | undefined;
    unstartedMs?: number | undefined;
}, onUsage?: AgentRunRequest['onUsage']): Promise<void>;
export declare class IsolatedSessionRunner implements AgentRunner {
    private readonly agents;
    private readonly userMessage;
    readonly isolation: 'own-root';
    constructor(agents: AgentsService, userMessage?: () => Promise<(m: unknown) => unknown>);
    run(req: AgentRunRequest): Promise<AgentRunResult>;
}
export declare function brief(r: RunRecord): Record<string, unknown>;
export declare function apply(ctx: HostCtx, config?: Config): Promise<void>;
export declare function insideDirectory(parent: string, child: string | undefined): boolean;
export {};
