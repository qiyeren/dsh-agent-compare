import type { Baseline } from './types.ts';
import { type FileFingerprint, type FileTransferRef } from './file-transfer.ts';
export interface NameStatus {
    readonly status: string;
    readonly path: string;
}
export interface AdoptInput {
    readonly baseline: Baseline;
    readonly candidateCommit: string;
    readonly nameStatus: readonly NameStatus[];
    readonly scratchDir: string;
}
export interface TargetState {
    readonly tree: string;
    readonly head: string | undefined;
    readonly staged: string;
    readonly files?: Record<string, FileFingerprint>;
}
export declare function targetState(repo: string, scratchDir: string, paths?: readonly string[]): Promise<TargetState>;
export declare function targetChanges(repo: string, scratchDir: string, expected: TargetState): Promise<string[]>;
export type Preflight = {
    readonly ok: true;
    readonly targetChanged: boolean;
    readonly target: TargetState;
    readonly expectedTree: string;
} | {
    readonly ok: false;
    readonly reason: 'overlap';
    readonly overlapping: string[];
    readonly target: TargetState;
};
export declare function preflight(input: AdoptInput): Promise<Preflight>;
export declare function pinPreAdopt(repo: string, target: TargetState): Promise<string>;
export declare function writeCandidate(repo: string, candidateCommit: string, nameStatus: readonly NameStatus[], guard: {
    readonly expected: TargetState;
    readonly scratchDir: string;
    readonly transfer?: FileTransferRef;
    readonly beforeWrite?: (paths: readonly string[]) => Promise<void>;
}): Promise<string[]>;
export declare class CandidateWriteError extends Error {
    readonly changedLocations?: readonly string[] | undefined;
    readonly attemptedPaths: string[];
    constructor(message: string, attemptedPaths: readonly string[], changedLocations?: readonly string[] | undefined);
}
export interface WriteCheck {
    readonly mismatched: string[];
    readonly concurrent: string[];
    readonly headChanged: boolean;
    readonly stagedChanged: boolean;
}
export declare function checkWritten(repo: string, scratchDir: string, input: {
    expectedTree: string;
    candidateCommit: string;
    touched: readonly string[];
    before: TargetState;
}): Promise<WriteCheck>;
export declare function undoAdoption(repo: string, scratchDir: string, input: {
    preAdoptCommit: string;
    candidateCommit: string;
    touched: readonly string[];
    transfer?: FileTransferRef;
    legacyRestore?: FileTransferRef;
    beforeWrite?: (paths: readonly string[]) => Promise<void>;
}): Promise<{
    restored: string[];
    conflicts: string[];
}>;
export declare function adoptAsBranch(input: AdoptInput & {
    readonly branch: string;
    readonly note?: string;
}): Promise<{
    branch: string;
    commit: string;
}>;
export declare class AdoptError extends Error {
    readonly code: 'overlap' | 'verify' | 'exists' | 'integrity' | 'state' | 'ineligible';
    constructor(code: 'overlap' | 'verify' | 'exists' | 'integrity' | 'state' | 'ineligible', message: string);
}
