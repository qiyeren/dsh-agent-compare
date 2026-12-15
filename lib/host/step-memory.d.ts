import type { RunRecord } from '../core/types.ts';
export interface MemorySession {
    readonly id: string;
    readonly seq: number;
    snapshotEvents(from: number): readonly {
        readonly type: string;
        readonly data?: unknown;
    }[];
}
export interface PendingNote {
    readonly runId: string;
    readonly milestone: string;
    readonly text: string;
}
export declare class StepMemory {
    private readonly deps;
    private readonly scans;
    constructor(deps: {
        records(sessionId: string): Promise<readonly RunRecord[]>;
        createMessage(): Promise<((message: unknown) => unknown) | undefined>;
    });
    pending(session: MemorySession, order?: 'oldest' | 'recent'): Promise<PendingNote[]>;
    messages(session: MemorySession): Promise<unknown[]>;
    delivered(session: MemorySession, record: RunRecord): boolean | undefined;
    private scan;
}
export interface StepPayload<A> {
    readonly agent?: A;
    readonly step?: number;
    readonly signal?: AbortSignal;
}
export type StepDecision = {
    readonly kind: 'reject';
} | {
    readonly kind: 'enter';
    readonly messages: readonly unknown[];
};
export declare function withComparisonNotes<A extends {
    readonly session?: MemorySession;
}>(payload: StepPayload<A> | undefined, next: () => Promise<StepDecision>, deps: {
    memory: Pick<StepMemory, 'messages'>;
    delegated(agent: A): boolean;
    warn(message: string): void;
}): Promise<StepDecision>;
export declare const SESSION_MARK_TEXT = "[agent-compare:session-open]";
export declare function isSessionMark(message: unknown): boolean;
export declare function needsSessionMark(events: readonly {
    readonly type: string;
}[]): boolean;
