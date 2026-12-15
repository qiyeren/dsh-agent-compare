import { type PrepareProjectProcess } from './project-process.ts';
import type { BrowserCheck, CheckResult, ChecksSpec } from './types.ts';
export declare const CHECK_CONCURRENCY = 3;
export declare function runCommandChecks(dir: string, spec: ChecksSpec, signal?: AbortSignal, prepare?: PrepareProjectProcess): Promise<CheckResult[]>;
export declare function runBrowserCheck(url: string, check: BrowserCheck, screenshotFile: string): Promise<CheckResult & {
    screenshot?: string;
    mobileScreenshot?: string;
}>;
export declare function checksScore(results: readonly CheckResult[] | undefined): number | undefined;
