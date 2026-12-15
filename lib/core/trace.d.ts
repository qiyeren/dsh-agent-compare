import type { Candidate, Strategy } from './types.ts';
export type TraceItemKind = 'thinking' | 'text' | 'tool';
export interface TraceItem {
    readonly kind: TraceItemKind;
    readonly at: number;
    readonly ms?: number;
    readonly text?: string;
    readonly name?: string;
    readonly target?: string;
    readonly input?: string;
    readonly output?: string;
    readonly status?: 'running' | 'done' | 'error';
}
export interface Trace {
    readonly items: readonly TraceItem[];
    readonly steps: number;
    readonly tools: number;
    readonly thinking: number;
    readonly truncated: boolean;
    readonly omitted?: number;
    readonly done: boolean;
    readonly updatedAt: number;
}
export declare const TRACE_LIMITS: {
    readonly items: 320;
    readonly head: 40;
    readonly thinking: 6000;
    readonly text: 4000;
    readonly input: 1500;
    readonly output: 2000;
    readonly target: 140;
};
export declare function clip(text: string, max: number): {
    text: string;
    cut: boolean;
};
export declare function boundItems(items: TraceItem[]): {
    items: TraceItem[];
    cut: boolean;
    omitted: number;
};
export declare const EMPTY_TRACE: Trace;
export declare const MASK = "\u2592\u2592";
export declare function maskStyle(text: string, strategy?: Strategy): string;
export declare function synthesisTextMask(candidates: readonly Candidate[]): (text: string) => string;
export declare function maskTrace(trace: Trace, strategy?: Strategy, synthesisCandidates?: readonly Candidate[]): Trace;
export declare const SUMMARY_ITEMS = 3;
export declare function traceView(stored: Trace, options: {
    blind: boolean;
    strategy?: Strategy;
    summary?: boolean;
    synthesisCandidates?: readonly Candidate[];
}): Trace & {
    masked: boolean;
};
export declare function traceFile(artifacts: string, label: string): string;
export declare function writeTrace(file: string, trace: Trace): Promise<void>;
export declare function readTrace(file: string): Promise<Trace | undefined>;
