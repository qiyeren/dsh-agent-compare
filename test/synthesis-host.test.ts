import { describe, expect, it, vi } from 'vitest'
import { synthesizeForCaller } from '../src/host/synthesis.ts'
import { CONVERSATION_ACTIONS } from '../src/host/action-access.ts'
import { fixtureRecord } from './record-fixture.ts'

const signal = new AbortController().signal
const caller = (id = 'session-one', delegationDepth = 0) => ({ session: { id, header: { delegationDepth } } })
const route = () => ({ model: 'current-test-model' })
const record = fixtureRecord()
function service() { return { get: vi.fn(async () => record), synthesize: vi.fn(async () => record) } }
describe('synthesis admission for the tool and result card', () => {
  it('starts in the owning main conversation with optional preferences, never chooses or adopts', async () => {
    expect(CONVERSATION_ACTIONS.has('synthesize')).toBe(true)
    for (const preference of [undefined, '  keep the keyboard shortcut  ']) {
      const c = caller(), api = service()
      await synthesizeForCaller(api, c, record.runId, preference, route, signal)
      expect(api.synthesize).toHaveBeenCalledExactlyOnceWith(record.runId, preference?.trim() ?? '', c, route())
    }
  })
  it('rejects foreign, ambiguous and delegated callers even with a valid run ID', async () => {
    const api = service()
    for (const actor of [caller('other'), caller('session-one', 1), undefined]) {
      await expect(synthesizeForCaller(api, actor, record.runId, '', route, signal)).rejects.toMatchObject({ status: 403 })
    }
    expect(api.synthesize).not.toHaveBeenCalled()
  })
  it('rejects malformed parameters or cancelled admission before generation', async () => {
    const api = service()
    for (const pref of [false, {}, 'x'.repeat(501)]) await expect(synthesizeForCaller(api, caller(), record.runId, pref, route, signal)).rejects.toMatchObject({ status: 400 })
    await expect(synthesizeForCaller(api, caller(), '../other', '', route, signal)).rejects.toMatchObject({ status: 400 })
    await expect(synthesizeForCaller(api, caller(), record.runId, '', route, AbortSignal.abort())).rejects.toThrow()
    expect(api.synthesize).not.toHaveBeenCalled()
  })
})
