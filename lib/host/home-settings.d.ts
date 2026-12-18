export declare function pending(home: string): Promise<boolean>;
export declare class HomeSettings {
    private readonly base;
    private readonly fixed;
    private readonly file;
    constructor(base: string, fixed: boolean);
    private read;
    startup(): Promise<{
        home: string;
        fallback: boolean;
        deferred?: boolean;
    }>;
    get(): Promise<{
        revision: string;
        next: string;
        fixed: boolean;
        unreadable?: undefined;
    } | {
        revision: string;
        next: string;
        fixed: boolean;
        unreadable: string;
    }>;
    save(value: unknown, revision: unknown, workspace: string, signal: AbortSignal, activeHome?: string): Promise<{
        revision: string;
        next: string;
        fixed: boolean;
        unreadable?: undefined;
    } | {
        revision: string;
        next: string;
        fixed: boolean;
        unreadable: string;
    }>;
}
