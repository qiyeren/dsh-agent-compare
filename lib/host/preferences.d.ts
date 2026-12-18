import { RunStore } from '../core/run-store.ts';
import { type StyleChoice } from '../core/styles.ts';
import { type AgentRoute, type Strategy } from '../core/types.ts';
export interface AbPreferences {
    readonly enabled: boolean;
    readonly mode: 'same-model' | 'cross-model';
    readonly generationMinutes: number;
    readonly tokenBudget?: number;
    readonly exampleKind?: 'quick' | 'full';
    readonly windowsProcessCompat?: 'auto' | 'off';
    readonly models: readonly AgentRoute[];
    readonly versions?: number;
    readonly styles?: readonly StyleChoice[];
    readonly crossStyle?: StyleChoice;
    readonly blind?: boolean;
    readonly contextMode?: ConversationContextMode;
    readonly contextTurns?: number;
    readonly dismissedRunId?: string;
}
export type ConversationContextMode = 'none' | 'recent' | 'selected';
export declare const CONTEXT_TURNS: readonly [1, 3, 6, 10];
export declare const DEFAULT_CONTEXT_TURNS = 3;
export interface ConversationContextRequest {
    readonly mode: ConversationContextMode;
    readonly turns: number;
    readonly ids?: readonly number[];
    readonly digests?: readonly string[];
}
export declare function contextRequestOf(preferences: AbPreferences, ids?: readonly number[], digests?: readonly string[]): ConversationContextRequest;
export declare function parseContextSelection(ids: unknown, digests: unknown): {
    contextIds?: number[];
    contextDigests?: string[];
};
export declare function defaultPreferences(minutes?: number): AbPreferences;
export declare function parsePreferences(value: unknown): AbPreferences;
export interface ComparisonPlan {
    readonly mode: 'same-model' | 'cross-model';
    readonly candidates: number;
    readonly strategies: Strategy[];
    readonly tokenBudget?: number;
    readonly routes: AgentRoute[];
    readonly blind: boolean;
}
export declare function comparisonPlan(saved: AbPreferences, current: AgentRoute, override?: {
    mode?: 'same-model' | 'cross-model';
    models?: readonly AgentRoute[];
    versions?: number;
}): ComparisonPlan;
export declare class PreferencesStore {
    private readonly store;
    private readonly defaults;
    constructor(store: RunStore, defaults?: AbPreferences);
    private key;
    private file;
    load(sessionId: string): Promise<AbPreferences>;
    private read;
    save(sessionId: string, value: unknown): Promise<AbPreferences>;
}
export declare function parseUiSubmission(raw: string): {
    task: string;
    example: boolean;
    preferences: AbPreferences;
    contextIds?: number[];
    contextDigests?: string[];
} | undefined;
