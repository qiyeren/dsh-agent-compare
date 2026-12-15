import { type RunResult } from './proc.ts';
import type { InstallFailure } from './types.ts';
export declare function installFailure(result: Pick<RunResult, 'stdout' | 'stderr' | 'timedOut' | 'aborted'>): InstallFailure;
