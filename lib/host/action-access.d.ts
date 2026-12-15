import type { Comparer } from '../core/orchestrator.ts';
export declare const CONVERSATION_ACTIONS: ReadonlySet<string>;
type Caller = {
    session: {
        id: string;
        header?: {
            origin?: string;
        };
    };
} | undefined;
interface DispatchOptions {
    method: string;
    comparer: Pick<Comparer, 'get'>;
    caller(): Promise<Caller>;
    runId(): string;
    confirmation: unknown;
    signal?: AbortSignal;
}
export declare function dispatchComparisonAction<T>(options: DispatchOptions, invoke: () => Promise<T>): Promise<T>;
export declare function assertComparisonActionRoutes(api: Readonly<Record<string, unknown>>): void;
export declare function authorizeComparisonAction(comparer: Pick<Comparer, 'get'>, caller: {
    session: {
        id: string;
        header?: {
            origin?: string;
        };
    };
} | undefined, runId: string, confirmation: unknown, signal?: AbortSignal): Promise<void>;
export {};
