import { type AgentRoute, type RunRecord } from '../core/types.ts';
import type { Comparer } from '../core/orchestrator.ts';
type MainCaller = {
    session: {
        id: string;
        header?: {
            origin?: string;
            delegationDepth?: number;
        };
    };
};
export declare function synthesizeForCaller<A extends MainCaller>(comparer: Pick<Comparer, 'get' | 'synthesize'>, caller: A | undefined, runId: unknown, preference: unknown, currentRoute: (agent: A) => AgentRoute, signal: AbortSignal): Promise<RunRecord>;
export {};
