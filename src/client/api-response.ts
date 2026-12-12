import { t } from './i18n.js'
import { messages } from './messages.js'

interface ApiEnvelope {
  readonly ok?: unknown
  readonly value?: unknown
  readonly error?: unknown
  readonly code?: unknown
}

function responseProblem(status: number): keyof typeof messages {
  if (status === 401) return "打开当前 DSH 对话后重试，比较服务需要登录（HTTP {0}）。"
  if (status === 403) return "当前 DSH 对话无法访问比较服务（HTTP {0}）。请重新打开对话后重试。"
  if (status >= 500) return "比较服务暂时不可用（HTTP {0}）。请稍后重试。"
  return "比较服务返回了无法读取的响应（HTTP {0}）。请重试。"
}

export function localizeResponseProblem(message: string): string | undefined {
  const status = /[（(]HTTP (\d{1,3})[）)]/.exec(message)?.[1]
  if (status === undefined) return undefined
  const key = responseProblem(Number(status))
  if (message !== key.replace('{0}', status) && message !== messages[key]?.replace('{0}', status)) return undefined
  return t(key, { 0: status })
}

/** Host and proxy failures can be empty or use a different response format. */
export async function readApiResponse<T>(response: Response): Promise<T> {
  let decoded: unknown
  try {
    decoded = await response.json()
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
  }
  const body = decoded !== null && typeof decoded === 'object' && !Array.isArray(decoded) ? decoded as ApiEnvelope : undefined
  if (response.ok && body?.ok === true) return body.value as T

  const status = response.status
  const code = body?.ok === false && typeof body.code === 'string' ? body.code : undefined
  const admissionError = code === 'comparison_auth_required' || code === 'comparison_route_unavailable'
  const serverMessage = !admissionError && body?.ok === false && typeof body.error === 'string' && body.error.trim() ? body.error : undefined
  throw Object.assign(new Error(serverMessage ?? t(responseProblem(status), { 0: status })), { status, ...(code ? { code } : {}) })
}
