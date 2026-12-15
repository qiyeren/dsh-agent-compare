import { type Trace } from '../core/trace.ts';
interface Event {
    readonly type: string;
    readonly time?: number;
    readonly data?: any;
}
export declare const RETRY_STEP = "model-retry";
export declare function toolTarget(args: Record<string, unknown> | undefined): string;
export declare function traceOf(events: readonly Event[], startedAt?: number): Trace;
export {};
