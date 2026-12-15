export declare const MANAGED_NODE_VERSION = "24.23.0";
export declare const NODE_SOURCES: readonly ["https://npmmirror.com/mirrors/node/v24.23.0", "https://nodejs.org/dist/v24.23.0"];
export interface ManagedNodeRuntime {
    readonly root: string;
    readonly node: string;
    readonly npm: string;
    readonly bin: string;
    readonly corepack: string;
    readonly version: string;
}
export interface NodeAsset {
    readonly filename: string;
    readonly rootName: string;
    readonly windows: boolean;
    readonly sha256: string;
}
export interface DownloadProgress {
    readonly received: number;
    readonly total?: number;
}
export declare function nodeAsset(platform?: NodeJS.Platform, arch?: NodeJS.Architecture, musl?: boolean): NodeAsset | undefined;
export declare function supportedNodeVersion(version: string): boolean;
export declare function currentNodeAsset(): NodeAsset | undefined;
export declare function managedNodeDirectory(home: string): string;
export interface NodeInstallDeps {
    readonly asset?: NodeAsset;
    readonly download?: (asset: NodeAsset, options: {
        signal?: AbortSignal;
        onProgress: (progress: DownloadProgress) => void;
    }) => Promise<Uint8Array>;
    readonly extract?: (archive: string, into: string, asset: NodeAsset, signal?: AbortSignal) => Promise<void>;
    readonly nodeVersion?: (node: string, signal?: AbortSignal) => Promise<string | undefined>;
}
export declare function managedNodeForCommands(home: string, deps?: NodeInstallDeps): Promise<ManagedNodeRuntime | undefined>;
export declare function downloadVerified(asset: NodeAsset, options?: {
    sources?: readonly string[];
    fetch?: typeof fetch;
    signal?: AbortSignal;
    onProgress?: (progress: DownloadProgress) => void;
}): Promise<Uint8Array>;
export declare function nodeInstallProgress(): DownloadProgress | undefined;
export declare function installNodeRuntime(home: string, signal?: AbortSignal, deps?: NodeInstallDeps): Promise<ManagedNodeRuntime>;
export interface RuntimeInstallPlan {
    readonly version: string;
    readonly path: string;
}
export declare function runtimeAdvice(input: {
    packageManager: string;
    commandFound: boolean;
    runtime?: ManagedNodeRuntime;
    install?: RuntimeInstallPlan;
}): {
    supported: boolean;
    runtimeInstall?: RuntimeInstallPlan;
    runtimeVersion?: string;
    reason?: string;
};
