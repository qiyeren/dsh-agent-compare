import type { IncomingMessage } from 'node:http';
export declare class HttpError extends Error {
    readonly status: number;
    readonly code?: string | undefined;
    constructor(status: number, message: string, code?: string | undefined);
}
export declare function readBody(req: IncomingMessage): Promise<Record<string, unknown>>;
export interface RouteConnection {
    requestRejection?(request: IncomingMessage): unknown;
    admit?(request: IncomingMessage): unknown;
}
export interface RoutePeer {
    readonly signal: AbortSignal;
}
export declare function routeRejection(request: IncomingMessage, connection: RouteConnection | undefined, peer?: RoutePeer): Promise<401 | 403 | 503 | undefined>;
