import type { BrowserCheck } from './types.ts';
export interface AcceptanceConfig {
    readonly scripts?: string[];
    readonly protectedFiles?: string[];
    readonly browser?: BrowserCheck;
}
export declare function parseBrowserCheck(value: unknown): BrowserCheck;
export declare function parseAcceptanceConfig(value: unknown, availableScripts: Readonly<Record<string, string>>): AcceptanceConfig;
