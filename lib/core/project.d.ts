import type { Acceptance, ChecksSpec } from './types.ts';
export type PackageManager = 'npm' | 'pnpm' | 'yarn';
export interface ProjectInfo {
    readonly kind: 'vite' | 'unsupported';
    readonly packageManager: PackageManager;
    readonly packageManagerSpec?: string;
    readonly packageManagerVersion?: string;
    readonly modernYarn?: boolean;
    readonly lockfile?: string;
    readonly scripts: Record<string, string>;
    readonly reason?: string;
    readonly warning?: string;
    readonly node?: boolean;
}
export declare const LOCKFILES: readonly ['pnpm-lock.yaml', 'yarn.lock', 'package-lock.json'];
export declare function inspectProject(dir: string): Promise<ProjectInfo>;
export declare function installArgv(info: ProjectInfo): {
    argv: string[];
    frozen: boolean;
};
export declare function scriptArgv(info: ProjectInfo, script: string): string[];
export declare function managerVersionIssue(info: ProjectInfo, observed: string | undefined, platform?: NodeJS.Platform): string | undefined;
export declare function defaultChecks(info: ProjectInfo): ChecksSpec;
export type ProjectProfile = 'vite' | 'node-web' | 'node' | 'static' | 'files';
export interface ProfiledProject {
    readonly profile: ProjectProfile;
    readonly info: ProjectInfo;
    readonly script?: 'dev' | 'start';
    readonly entry?: string;
    readonly note?: string;
}
export declare function staticEntry(dir: string): Promise<string | undefined>;
export declare function profileProject(dir: string): Promise<ProfiledProject>;
export declare const installsDependencies: (profile: ProjectProfile) => boolean;
export declare function projectRelative(projectPath: string | undefined, file: string): string | undefined;
export declare const ACCEPTANCE_FILE = ".agent-compare.json";
export declare const isBound: (p: string) => boolean;
export declare function buildAcceptance(repo: string, tree: string, info: ProjectInfo, override?: ChecksSpec, windowsProcessCompat?: 'auto' | 'off', projectPath?: string): Promise<Acceptance>;
export declare function acceptanceChanges(repo: string, acceptance: Acceptance, baseTree: string, candTree: string, projectPath?: string): Promise<{
    touched: string[];
    dependencyChange: boolean;
}>;
