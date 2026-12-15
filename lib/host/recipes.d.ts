import type { RunRecord } from '../core/types.ts';
import type { ComparisonRecipe } from '../core/decision-workbench.ts';
export declare class RecipeStore {
    readonly file: string;
    constructor(home: string);
    list(): Promise<ComparisonRecipe[]>;
    save(input: unknown): Promise<ComparisonRecipe>;
    remove(id: unknown): Promise<{
        removed: boolean;
    }>;
}
export declare function recipeForRun(recipe: ComparisonRecipe, current: {
    provider?: string;
    model?: string;
} | undefined): {
    blocked?: string;
    start: Record<string, unknown>;
};
export declare function redactErrorMessage(error: unknown): string;
export type { RunRecord };
