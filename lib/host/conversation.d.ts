import { type AgentRoute, type RunRecord } from '../core/index.ts';
export interface AbInput {
    readonly task: string;
    readonly example: boolean;
    readonly minutes?: number;
    /** 2–4 routes: a cross-model comparison. */
    readonly models?: readonly AgentRoute[];
    /** 2–4 versions with the saved styles. */
    readonly versions?: number;
}
/**
 * `/ab [--example] [--minutes N] [--versions N] [--models provider/model,provider/model[,…]] <task>`.
 * A standalone -- consumes one separating space or line break, then preserves the rest verbatim.
 * Existing trailing option groups are also accepted. Embedded examples stay in the prompt.
 */
export declare function parseAbInput(raw: string): AbInput;
/** The run id a `/ab` command result carries. */
export declare const commandResultText: (runId: string) => string;
export declare const runIdInText: (text: string | undefined) => string | undefined;
/** A stable key per fact worth telling the model; a new key means a new note. */
export declare function milestoneOf(r: RunRecord): string | undefined;
/** The model-facing note for the run's current milestone. */
export declare function memoryNote(r: RunRecord): string | undefined;
