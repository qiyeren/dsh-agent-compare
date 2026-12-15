import { type AgentRoute, type RunRecord } from '../core/index.ts';
export interface AbInput {
    readonly task: string;
    readonly example: boolean;
    readonly minutes?: number;
    readonly models?: readonly AgentRoute[];
    readonly versions?: number;
}
export declare function parseAbInput(raw: string): AbInput;
export declare const commandResultText: (runId: string) => string;
export declare const runIdInText: (text: string | undefined) => string | undefined;
export declare function milestoneOf(r: RunRecord): string | undefined;
export declare function memoryNote(r: RunRecord): string | undefined;
