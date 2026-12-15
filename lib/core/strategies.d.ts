import type { Strategy } from './types.ts';
export declare const DEFAULT_STRATEGIES: readonly Strategy[];
export declare const BALANCED: Strategy;
export type PromptScope = {
    readonly kind: 'folder';
} | {
    readonly kind: 'repository';
    readonly projectPath?: string;
    readonly answers?: boolean;
};
export interface PromptComparison {
    readonly candidates: number;
    readonly blind: boolean;
    readonly synthesis?: boolean;
}
export declare function candidatePrompt(task: string, strategy: Strategy, isolation: 'own-root' | 'shared-root', conversationContext?: string, scope?: PromptScope, comparison?: PromptComparison): string;
