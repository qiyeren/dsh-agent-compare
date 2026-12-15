import { Tail } from './proc.ts';
import { type PrepareProjectProcess } from './project-process.ts';
import type { PreviewInfo } from './types.ts';
export declare function freePort(): Promise<number>;
export interface Preview {
    readonly url: string;
    readonly port: number;
    readonly pid: number;
    readonly log: Tail;
    readonly running: boolean;
    readonly launcher?: 'yarn';
    readonly inProcess?: true;
    stop(): Promise<void>;
}
export declare const PREVIEW_RUNNER: string;
export declare function isPreviewProcess(preview: PreviewInfo, commandLine: string, windows?: boolean): boolean;
export declare class PreviewError extends Error {
    readonly log: string;
    constructor(message: string, log: string);
}
export declare function startVitePreview(dir: string, opts?: {
    kind?: 'build' | 'dev';
    timeoutMs?: number;
    signal?: AbortSignal;
    prepareProjectProcess?: PrepareProjectProcess;
}): Promise<Preview>;
export declare function startStaticPreview(dir: string, entry: string, opts?: {
    timeoutMs?: number;
    signal?: AbortSignal;
}): Promise<Preview>;
export declare function startStaticHelperPreview(dir: string, entry: string, opts?: {
    timeoutMs?: number;
    signal?: AbortSignal;
}): Promise<Preview>;
export declare function staticFileFor(root: string, entry: string, pathname: string): string | undefined;
export declare function startScriptPreview(dir: string, command: readonly string[], opts?: {
    timeoutMs?: number;
    signal?: AbortSignal;
    prepareProjectProcess?: PrepareProjectProcess;
}): Promise<Preview>;
