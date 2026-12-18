import type { RunRecord } from './types.ts';
export declare const COPY_MIGRATION_FILE = ".agentcompare-migration-v1.json";
export declare function remapRunRecord(record: RunRecord, from: string, to: string): RunRecord;
export declare function hasCommittedCopyMigration(to: string): Promise<boolean>;
export interface CopyMigrationOptions {
    readonly from: string;
    readonly to: string;
    readonly home: string;
    readonly activate: () => Promise<void>;
}
export declare function migrateCopyRoot(opts: CopyMigrationOptions): Promise<string | undefined>;
export declare function resumeCopyMigration(home: string, to: string): Promise<string | undefined>;
