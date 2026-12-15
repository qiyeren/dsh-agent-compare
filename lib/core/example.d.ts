export declare const EXAMPLE_TASK: string;
export type ExampleKind = 'quick' | 'full';
export declare const QUICK_EXAMPLE_TASK: string;
export declare const exampleTask: (kind: ExampleKind) => string;
export declare function exampleTemplateDir(): string;
export declare function createExampleRepo(parent: string, template?: string, kind?: ExampleKind): Promise<string>;
