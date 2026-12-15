import { type RunOptions, type RunResult } from './proc.ts';
import type { WindowsCompatEvidence, WindowsProcessCompatMode } from './windows-compat.ts';
export declare const COMMAND_MISSING = "\u6CA1\u6709\u627E\u5230\u9879\u76EE\u547D\u4EE4";
export interface PreparedProjectProcess {
    readonly argv: readonly string[];
    readonly env: NodeJS.ProcessEnv;
    readonly enforcement?: 'full' | 'partial';
    readonly windowsProcessCompat?: WindowsCompatEvidence;
    readonly observeStderr?: (chunk: string) => void;
}
export interface ProjectProcessRequest {
    readonly argv: readonly string[];
    readonly cwd: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly signal?: AbortSignal;
    readonly windowsProcessCompat?: WindowsProcessCompatMode;
}
export type PrepareProjectProcess = (request: ProjectProcessRequest) => Promise<PreparedProjectProcess>;
export declare function prepareProjectProcess(request: ProjectProcessRequest, prepare?: PrepareProjectProcess): Promise<PreparedProjectProcess>;
export declare function runProjectProcess(argv: readonly string[], opts: RunOptions, prepare?: PrepareProjectProcess): Promise<RunResult>;
