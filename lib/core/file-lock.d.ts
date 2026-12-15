export declare class BusyError extends Error {
    constructor(what: string);
}
export interface FileLease {
    release(): void;
}
export declare function tryFileLease(file: string): Promise<FileLease | undefined>;
