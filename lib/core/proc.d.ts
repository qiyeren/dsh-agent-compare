import { type ChildProcess } from 'node:child_process';
export declare function diagnosticText(text: string, max?: number): string;
export declare class Tail {
    private readonly max;
    private buf;
    constructor(max?: number);
    push(chunk: string): void;
    toString(): string;
}
export declare class DiagnosticLog extends Tail {
    private readonly limit;
    private prefix;
    private total;
    constructor(limit?: number);
    push(chunk: string): void;
    toString(): string;
}
export interface RunResult {
    readonly code: number | null;
    readonly stdout: string;
    readonly stderr: string;
    readonly timedOut: boolean;
    readonly aborted: boolean;
    readonly truncated: boolean;
}
export interface RunOptions {
    readonly cwd: string;
    readonly env?: NodeJS.ProcessEnv;
    readonly input?: string;
    readonly timeoutMs?: number;
    readonly signal?: AbortSignal;
    readonly maxOutput?: number;
}
export declare class ProcessStopError extends Error {
    readonly pid: number | undefined;
    constructor(pid: number | undefined);
}
export declare function which(command: string, envPath?: string): string | undefined;
export interface SpawnSpec {
    readonly file: string;
    readonly args: readonly string[];
    readonly shell: boolean;
}
export declare function spawnSpec(argv: readonly string[]): SpawnSpec;
export declare function run(argv: readonly string[], opts: RunOptions): Promise<RunResult>;
export declare function runOk(argv: readonly string[], opts: RunOptions): Promise<string>;
export declare function killTree(pid: number | undefined): Promise<void>;
export declare function isAlive(pid: number): boolean;
export type ProcessObservation = {
    readonly state: 'gone';
} | {
    readonly state: 'observed';
    readonly commandLine: string;
} | {
    readonly state: 'unavailable';
    readonly reason: string;
};
export declare function observeProcess(pid: number, timeoutMs?: number): Promise<ProcessObservation>;
export declare function processCommandLine(pid: number): Promise<string | undefined>;
export declare function ownsProcess(pid: number, markers: readonly string[]): Promise<boolean>;
export declare function commandHasMarkers(line: string, markers: readonly string[], windows?: boolean): boolean;
export declare function waitGone(pid: number, timeoutMs?: number): Promise<boolean>;
export declare function startLongRunning(argv: readonly string[], opts: {
    cwd: string;
    env?: NodeJS.ProcessEnv;
}): ChildProcess;
