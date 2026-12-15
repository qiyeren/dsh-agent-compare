export declare const MAX_EXPORT_FILES = 5000;
export declare function exportFolderName(task: string, runId: string): string;
export declare function freeFolder(parent: string, base: string): string;
export interface ExportResult {
    readonly exportPath: string;
    readonly written: string[];
    readonly digests: Record<string, string>;
    readonly skipped: string[];
}
export declare function exportTree(repo: string, tree: string, scratchDir: string, target: string): Promise<ExportResult>;
export declare function exportUndoDirectory(exportPath: string): string;
export declare function removeExport(exportPath: string, digests: Readonly<Record<string, string>>, retainedDirectory: string): Promise<{
    removed: string[];
    changed: string[];
    folderRemoved: boolean;
}>;
