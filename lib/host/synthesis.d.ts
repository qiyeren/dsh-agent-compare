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
/** Both entry points run exactly the same operation. Unlike adoption/history
 * review, sending source answers to a new model requires the original session. */
export declare function synthesizeForCaller<A extends MainCaller>(comparer: Pick<Comparer, 'get' | 'synthesize'>, caller: A | undefined, runId: unknown, preference: unknown, currentRoute: (agent: A) => AgentRoute, signal: AbortSignal): Promise<RunRecord>;
export {};
