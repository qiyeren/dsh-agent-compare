export interface WorkbenchCheck {
    name: string;
    outcome: string;
    durationMs?: number;
    reason?: string;
    steps?: ReadonlyArray<{
        label?: string;
        ok: boolean;
        detail?: string;
    }>;
}
export interface WorkbenchCandidate {
    label: string;
    stage?: string;
    checks?: ReadonlyArray<WorkbenchCheck>;
    touchedFiles?: ReadonlyArray<string>;
    resultFiles?: ReadonlyArray<string>;
    hasScreenshot?: boolean;
    screenshot?: string;
    answer?: string;
    reply?: string;
    summary?: string;
    route?: {
        provider?: string;
        model?: string;
    };
    actualRoute?: {
        provider?: string;
        model?: string;
    };
    usage?: {
        kind: string;
        totalTokens?: number;
        reason?: string;
    };
    error?: {
        message?: string;
    };
    timings?: Record<string, {
        startedAt?: number;
        endedAt?: number;
    }>;
}
export interface WorkbenchRun {
    runId?: string;
    task: string;
    createdAt?: number;
    updatedAt?: number;
    state?: string;
    mode?: string;
    candidates: ReadonlyArray<WorkbenchCandidate>;
    choice?: {
        pick: string;
    };
    adoption?: {
        state: string;
        label?: string;
    };
    budget?: {
        generationMs?: number;
        tokenBudget?: number;
    };
    acceptance?: unknown;
    follows?: string;
}
export interface EvidenceMatrix {
    checks: string[];
    rows: Array<{
        label: string;
        cells: Array<{
            name: string;
            outcome: 'passed' | 'failed' | 'timeout' | 'unknown';
            steps?: {
                passed: number;
                total: number;
            };
            durationMs?: number;
            reason?: string;
        }>;
        hasScreenshot: boolean;
    }>;
}
export interface DifferenceMap {
    groups: Array<{
        labels: string[];
        basis: string;
    }>;
    sharedFiles: string[];
    differingFiles: Array<{
        path: string;
        labels: string[];
    }>;
    agreements: Array<{
        name: string;
        outcome: string;
    }>;
    disagreements: Array<{
        name: string;
        values: Array<{
            label: string;
            outcome: string;
        }>;
    }>;
}
export interface SelectionLedger {
    sample: {
        runs: number;
        decided: number;
        adopted: number;
        unknownUsage: number;
    };
    confidence: 'low' | 'medium' | 'high';
    totals: {
        reportedTokens: number;
        durationMs: number;
        workerFailures: number;
        adoptions: number;
        rework: number;
    };
    byRoute: Array<{
        route: string;
        offered: number;
        choices: number;
        adoptions: number;
        failures: number;
        tokens: number;
    }>;
    definitions: Record<string, string>;
}
export interface ComparisonRecipe {
    version: 1;
    id: string;
    name: string;
    createdAt: number;
    task: string;
    mode: 'same-model' | 'cross-model';
    versions: number;
    generationMs: number;
    tokenBudget?: number;
    routes: Array<{
        provider?: string;
        model?: string;
    }>;
    acceptanceChecks?: string[];
    follows?: string;
}
export interface SharePack {
    schema: 'agent-compare.share-pack/v1';
    exportedAt: number;
    task: string;
    candidates: Array<{
        id: string;
        answer: string;
        reply: string;
        files: string[];
        checks: Array<{
            name: string;
            outcome: string;
            steps?: {
                passed: number;
                total: number;
            };
            reason?: string;
        }>;
        hasScreenshot: boolean;
    }>;
    evidence: EvidenceMatrix;
    differences: DifferenceMap;
}
export declare function buildEvidence(run: any): {
    checks: any[];
    rows: any;
};
export declare function buildDifferenceMap(run: any): {
    groups: {
        labels: any;
        basis: string;
    }[];
    sharedFiles: any[];
    differingFiles: {
        path: unknown;
        labels: any;
    }[];
    agreements: {
        name: any;
        outcome: any;
    }[];
    disagreements: {
        name: any;
        values: any;
    }[];
};
export declare function buildLedger(runs: any): {
    sample: {
        runs: any;
        decided: any;
        adopted: any;
        unknownUsage: any;
    };
    confidence: string;
    totals: {
        reportedTokens: number;
        durationMs: number;
        workerFailures: number;
        adoptions: number;
        rework: number;
    };
    byRoute: any[];
    definitions: {
        reportedTokens: string;
        durationMs: string;
        workerFailures: string;
        rework: string;
        confidence: string;
    };
};
export declare function recipeFromRun(run: any, name: any, createdAt: any): {
    version: number;
    id: any;
    name: any;
    createdAt: any;
    task: any;
    mode: string;
    versions: number;
    generationMs: any;
    tokenBudget?: any;
    routes: any;
    acceptanceChecks?: any;
    follows?: any;
};
export declare function sanitizeShareText(text: any): any;
export declare function createSharePack(run: any, options: any): {
    schema: string;
    exportedAt: any;
    task: any;
    candidates: any;
    evidence: {
        checks: any[];
        rows: any;
    };
    differences: {
        groups: {
            basis: string;
            labels: any;
        }[];
        sharedFiles: any[];
        differingFiles: {
            path: any;
            labels: any;
        }[];
        agreements: {
            outcome: any;
            name: any;
        }[];
        disagreements: {
            name: any;
            values: any;
        }[];
    };
};
export declare function escapeShareHtml(value: any): string;
export declare function renderSharePackHtml(pack: any): string;
