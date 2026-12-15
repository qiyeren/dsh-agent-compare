import { HttpError } from './request.js';
export const CONVERSATION_ACTIONS = new Set(['synthesize', 'assemble', 'nextRound', 'choose', 'explain', 'preflight', 'adopt', 'revert', 'recover', 'cancel', 'cancelAdoption', 'cleanup', 'releaseCopies', 'salvage', 'retryVerification', 'reopenPreview']);
export async function dispatchComparisonAction(options, invoke) {
    if (CONVERSATION_ACTIONS.has(options.method))
        await authorizeComparisonAction(options.comparer, await options.caller(), options.runId(), options.confirmation, options.signal);
    return invoke();
}
export function assertComparisonActionRoutes(api) {
    for (const method of CONVERSATION_ACTIONS)
        if (!Object.hasOwn(api, method) || typeof api[method] !== 'function')
            throw new Error(`Comparison control route is missing: ${method}`);
}
export async function authorizeComparisonAction(comparer, caller, runId, confirmation, signal) {
    if (!caller?.session.id || caller.session.header?.origin === 'subagent')
        throw new HttpError(403, '请从主对话操作这次比较。');
    signal?.throwIfAborted();
    const record = await comparer.get(runId);
    signal?.throwIfAborted();
    if (!record)
        throw new HttpError(404, '没有这次比较');
    if ((!record.sessionId || record.sessionId !== caller.session.id) && confirmation !== true) {
        throw new HttpError(409, '这次比较不属于当前对话。请核对项目和运行编号，再确认操作。', 'other-session-confirmation');
    }
}
