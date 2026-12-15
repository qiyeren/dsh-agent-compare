import type { ConversationContextRequest } from './preferences.ts';
export interface ContextSourceEvent {
    readonly type: string;
    readonly data?: any;
}
export type ContextRole = 'user' | 'assistant' | 'summary' | 'note';
export interface ContextEntry {
    readonly id: number;
    readonly role: ContextRole;
    readonly text: string;
}
export interface ConversationContext {
    readonly mode: 'recent' | 'selected';
    readonly messages: number;
    readonly chars: number;
    readonly truncated: boolean;
    readonly sha256: string;
    readonly text: string;
}
export declare const MESSAGE_CHARS = 2000;
export declare const CONTEXT_CHARS = 12000;
export declare function conversationEntries(events: readonly ContextSourceEvent[]): ContextEntry[];
export declare class ChangedContextSelectionError extends Error {
    constructor();
}
export declare function listedEntries(events: readonly ContextSourceEvent[]): Array<ContextEntry & {
    chars: number;
    digest: string;
}>;
export declare function buildConversationContext(events: readonly ContextSourceEvent[], request: ConversationContextRequest, pending?: readonly string[]): ConversationContext | undefined;
