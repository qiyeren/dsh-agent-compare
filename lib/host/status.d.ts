import type { Comparer } from '../core/orchestrator.ts';
import type { RunRecord } from '../core/types.ts';
interface StatusCaller {
    readonly session: {
        readonly id: string;
        readonly header: {
            readonly origin?: string;
        };
    };
}
type StatusResult = {
    error: string;
} | {
    record: RunRecord;
    control: Awaited<ReturnType<Comparer['control']>>;
};
export declare function readComparisonStatus(comparer: Comparer, caller: StatusCaller | undefined, runId?: string, signal?: AbortSignal): Promise<StatusResult>;
export {};
