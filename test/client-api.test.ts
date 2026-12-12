import { afterEach, describe, expect, it } from 'vitest'
import { localizeResponseProblem, readApiResponse } from '../src/client/api-response.ts'
import { setLanguagePreference } from '../src/client/i18n.ts'

afterEach(() => setLanguagePreference('auto'))

describe('comparison API responses', () => {
  it('returns success values and supports existing empty successes', async () => {
    await expect(readApiResponse(Response.json({ ok: true, value: { pluginVersion: '3.4.1' } }))).resolves.toEqual({ pluginVersion: '3.4.1' })
    await expect(readApiResponse(Response.json({ ok: true }))).resolves.toBeUndefined()
  })

  it('keeps structured errors and their recovery codes', async () => {
    await expect(readApiResponse(Response.json({ ok: false, error: 'Choose again', code: 'context_changed' }, { status: 409 })))
      .rejects.toMatchObject({ message: 'Choose again', status: 409, code: 'context_changed' })
  })

  it('tells English users how to recover from an empty authentication reply', async () => {
    setLanguagePreference('en')
    await expect(readApiResponse(new Response(null, { status: 401 })))
      .rejects.toMatchObject({ message: expect.stringMatching(/Reopen the current DSH conversation.*HTTP 401/), status: 401 })
  })

  it('shows localized service feedback without displaying the proxy response', async () => {
    setLanguagePreference('zh-CN')
    await expect(readApiResponse(new Response('<h1>Proxy maintenance</h1>', { status: 503 })))
      .rejects.toMatchObject({ message: '比较服务暂时不可用（HTTP 503）。请稍后重试。', status: 503 })
  })

  it('uses the translated message for a structured DSH route-admission failure', async () => {
    setLanguagePreference('en')
    const denied = Response.json({ ok: false, error: 'forbidden', code: 'comparison_auth_required' }, { status: 403 })
    await expect(readApiResponse(denied)).rejects.toMatchObject({
      message: expect.stringMatching(/cannot access the comparison service.*HTTP 403/), status: 403, code: 'comparison_auth_required',
    })
  })

  it('rejects a missing result envelope and an unsuccessful HTTP response', async () => {
    setLanguagePreference('en')
    await expect(readApiResponse(Response.json(['unexpected'])))
      .rejects.toMatchObject({ message: expect.stringContaining('unreadable response'), status: 200 })
    await expect(readApiResponse(Response.json({ ok: true, value: 'old data' }, { status: 502 })))
      .rejects.toMatchObject({ message: expect.stringContaining('temporarily unavailable'), status: 502 })
  })

  it('translates an existing error when the user changes the interface language', async () => {
    const original = '比较服务暂时不可用（HTTP 503）。请稍后重试。'
    setLanguagePreference('en')
    const english = localizeResponseProblem(original)
    expect(english).toBe('The comparison service is temporarily unavailable (HTTP 503). Try again shortly.')
    setLanguagePreference('zh-CN')
    expect(localizeResponseProblem(english!)).toBe(original)
    expect(localizeResponseProblem('Upstream diagnostics (HTTP 503)')).toBeUndefined()
  })

  it('keeps cancellation observable during a pending body read', async () => {
    const abort = new DOMException('Request aborted', 'AbortError')
    const body = new ReadableStream({ start: controller => controller.error(abort) })
    await expect(readApiResponse(new Response(body))).rejects.toBe(abort)
  })
})
