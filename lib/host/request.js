export class HttpError extends Error {
    status;
    code;
    constructor(status, message, code) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
/** Bounded object payloads; malformed input must not expose its contents. */
export async function readBody(req) {
    const chunks = [];
    let size = 0;
    // Keep the socket open long enough to return 413 when the limit is reached.
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += bytes.length;
        if (size > 256 * 1024) {
            req.resume();
            throw new HttpError(413, 'body too large');
        }
        chunks.push(bytes);
    }
    if (size === 0)
        return {};
    let parsed;
    try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    }
    catch (error) {
        if (error instanceof SyntaxError)
            throw new HttpError(400, '请求格式无效：需要有效的 JSON 对象');
        throw error;
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed))
        throw new HttpError(400, 'body must be a JSON object');
    return parsed;
}
function peerRejection(peer) {
    const signal = peer?.signal;
    if (typeof signal?.aborted !== 'boolean')
        return 503;
    return signal.aborted ? 401 : undefined;
}
/** Check DSH admission before reading an action. */
export async function routeRejection(request, connection, peer) {
    try {
        if (typeof connection?.requestRejection === 'function') {
            const rejection = await connection.requestRejection(request);
            // Preserve the legacy handler's response. The host admission check still owns the decision.
            return rejection === undefined ? undefined : 403;
        }
        // Newer WebServer handlers receive the peer admitted by auth: 'required'.
        if (peer !== undefined)
            return peerRejection(peer);
        if (typeof connection?.admit !== 'function')
            return 503;
        const result = await connection.admit(request);
        if (result === null || typeof result !== 'object')
            return 503;
        if ('rejection' in result) {
            return result.rejection === 401 || result.rejection === 403 ? result.rejection : 503;
        }
        return peerRejection(result.peer);
    }
    catch {
        return 503;
    }
}
