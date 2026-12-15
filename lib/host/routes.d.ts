import type { AgentRoute } from '../core/types.ts';
interface RouteAgent {
    ctx: {
        get(name: string): unknown;
    };
    session: {
        requestHeader?(): {
            config?: AgentRoute;
            adapterDefaults?: {
                reasoningEffort?: boolean;
            };
        } | undefined;
    };
    options?: AgentRoute;
}
export declare function selectedRoute(agent: RouteAgent): AgentRoute;
export declare function observedRoute(agent: Pick<RouteAgent, 'session'>): AgentRoute | undefined;
export {};
