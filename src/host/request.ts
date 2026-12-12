import type { IncomingMessage } from 'node:http'

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message) }
}

/** Bounded object payloads; malformed input must not expose its contents. */
export async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  // Keep the socket open long enough to return 413 when the limit is reached.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    size += bytes.length
    if (size > 256 * 1024) { req.resume(); throw new HttpError(413, 'body too large') }
    chunks.push(bytes)
  }
  if (size === 0) return {}
  let parsed: unknown
  try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch (error) {
    if (error instanceof SyntaxError) throw new HttpError(400, '请求格式无效：需要有效的 JSON 对象')
    throw error
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new HttpError(400, 'body must be a JSON object')
  return parsed as Record<string, unknown>
}

export interface RouteConnection {
  requestRejection?(request: IncomingMessage): unknown
  admit?(request: IncomingMessage): unknown
}

export interface RoutePeer {
  readonly signal: AbortSignal
}

function peerRejection(peer: RoutePeer | undefined): 401 | 503 | undefined {
  const signal = peer?.signal
  if (typeof signal?.aborted !== 'boolean') return 503
  return signal.aborted ? 401 : undefined
}

/** Check DSH admission before reading an action. */
export async function routeRejection(request: IncomingMessage, connection: RouteConnection | undefined, peer?: RoutePeer): Promise<401 | 403 | 503 | undefined> {
  try {
    if (typeof connection?.requestRejection === 'function') {
      const rejection = await connection.requestRejection(request)
      // Preserve the legacy handler's response. The host admission check still owns the decision.
      return rejection === undefined ? undefined : 403
    }
    // Newer WebServer handlers receive the peer admitted by auth: 'required'.
    if (peer !== undefined) return peerRejection(peer)
    if (typeof connection?.admit !== 'function') return 503
    const result = await connection.admit(request)
    if (result === null || typeof result !== 'object') return 503
    if ('rejection' in result) {
      return result.rejection === 401 || result.rejection === 403 ? result.rejection : 503
    }
    return peerRejection((result as { peer?: RoutePeer }).peer)
  } catch {
    return 503
  }
}
