import { type PrepareProjectProcess } from '../core/project-process.ts';
import type { WindowsProcessCompatMode } from '../core/windows-compat.ts';
import type { ManagedNodeRuntime } from './managed-node.ts';
export interface ProjectSandbox {
    confine(argv: readonly string[], policy: {
        mode: 'workspace-write';
        workspaceRoot: string;
    }, signal?: AbortSignal): Promise<{
        argv: string[];
        enforcement: 'full' | 'partial';
    }>;
}
export interface ManagedPnpm {
    readonly command: string;
    readonly args: readonly string[];
    readonly env?: Readonly<Record<string, string>>;
}
interface CommandResolution {
    readonly path?: string;
    readonly pnpm?: ManagedPnpm;
    readonly node?: string;
    readonly corepack?: string;
}
export declare function projectCommandArgv(argv: readonly string[], cwd: string, platform?: NodeJS.Platform, resolution?: CommandResolution): string[];
export declare function projectRuntime(packageManager: string, cwd: string, options: {
    pnpm?: ManagedPnpm;
    managedNode: () => Promise<ManagedNodeRuntime | undefined>;
    systemPath?: string;
    platform?: NodeJS.Platform;
}): Promise<{
    found: boolean;
    runtime?: ManagedNodeRuntime;
}>;
export declare function createProjectProcess(sandbox: () => ProjectSandbox | undefined, baseEnvironment?: () => Promise<NodeJS.ProcessEnv>, windowsProcessModule?: string, bundledPnpm?: () => ManagedPnpm | undefined, windowsProcessCompat?: WindowsProcessCompatMode, managedNode?: () => Promise<ManagedNodeRuntime | undefined>): PrepareProjectProcess;
export {};
