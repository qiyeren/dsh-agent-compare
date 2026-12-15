export declare const NPM_MANIFESTS: readonly ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', '.npmrc'];
export interface WarmPlan {
    readonly manifests: Readonly<Record<string, string | null>>;
}
export declare function manifestDigests(projectDir: string, tarballs?: readonly string[]): Promise<Record<string, string | null>>;
export declare function warmable(projectDir: string): Promise<{
    ok: true;
    tarballs: string[];
} | {
    ok: false;
    reason: string;
}>;
export declare function stageManifests(projectDir: string, warmDir: string, tarballs?: readonly string[]): Promise<WarmPlan>;
export declare function sameManifests(a: Readonly<Record<string, string | null>>, b: Readonly<Record<string, string | null>>): boolean;
export declare const COPY_CONCURRENCY = 32;
export declare function copyTree(from: string, to: string): Promise<number>;
export declare function removeTree(dir: string): Promise<void>;
