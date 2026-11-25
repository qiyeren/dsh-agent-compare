import { MAX_SYNTHESIS_PREFERENCE } from '../core/types.js';
import { HttpError } from './request.js';
/** Both entry points run exactly the same operation. Unlike adoption/history
 * review, sending source answers to a new model requires the original session. */
export async function synthesizeForCaller(comparer, caller, runId, preference, currentRoute, signal) {
    if (!caller?.session.id || caller.session.header?.origin === 'subagent' || (caller.session.header?.delegationDepth ?? 0) > 0)
        throw new HttpError(403, '请从原主对话生成综合版。');
    if (typeof runId !== 'string' || !/^[a-f0-9]{8}$/.test(runId))
        throw new HttpError(400, 'runId is required');
    if (preference !== undefined && (typeof preference !== 'string' || preference.length > MAX_SYNTHESIS_PREFERENCE))
        throw new HttpError(400, `偏好必须是 ${MAX_SYNTHESIS_PREFERENCE} 字符以内的文本。`);
    signal.throwIfAborted();
    const record = await comparer.get(runId);
    signal.throwIfAborted();
    if (!record || record.sessionId !== caller.session.id)
        throw new HttpError(403, '请从原主对话生成综合版。');
    return comparer.synthesize(runId, (preference ?? '').trim(), caller, currentRoute(caller));
}
