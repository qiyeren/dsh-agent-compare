import type { Strategy } from './types.ts';
export type StyleId = 'conservative' | 'bold' | 'minimal' | 'polished' | 'vibrant' | 'friendly' | 'rigorous' | 'lean' | 'balanced';
export type StyleGroup = 'approach' | 'look' | 'focus' | 'neutral';
export interface StyleDefinition {
    readonly id: StyleId;
    readonly title: string;
    readonly group: StyleGroup;
    readonly project: string;
    readonly fresh: string;
}
export declare const STYLES: readonly StyleDefinition[];
export declare const STYLE_IDS: readonly StyleId[];
export declare const MAX_CUSTOM_STYLE = 120;
export declare const CUSTOM = "custom";
export interface StyleChoice {
    readonly id: StyleId | typeof CUSTOM;
    readonly note?: string;
}
export declare const DEFAULT_STYLES: Readonly<Record<2 | 3 | 4 | 5 | 6, readonly StyleId[]>>;
export declare function defaultStyleChoices(count: number): StyleChoice[];
export declare function parseStyleChoice(value: unknown): StyleChoice;
export declare function strategyFor(choice: StyleChoice): Strategy;
export declare function freshInstruction(strategy: Strategy): string;
export declare function isStyleId(value: unknown): value is StyleId;
