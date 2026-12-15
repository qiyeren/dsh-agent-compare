import { describe, expect, it, vi } from 'vitest'
import { needsSessionMark, SESSION_MARK_TEXT, StepMemory, withComparisonNotes } from '../src/host/step-memory.ts'
import { fixtureRecord } from './record-fixture.ts'

describe('step memory reads', () => {
  it('reads no log for conversations without comparisons and scans only new log entries', async () => {
    const events: Array<{ type: string; data: unknown }> = []
    const snapshot = vi.fn((from: number) => events.slice(from))
    const session = { id: 's1', get seq() { return events.length }, snapshotEvents: snapshot }
    const record = fixtureRecord(); record.sessionId = 's1'; record.state = 'judging'
    const records = vi.fn(async (sessionId: string) => sessionId === 's1' ? [record] : [])
    const memory = new StepMemory({ records, createMessage: async () => message => message })

    expect(await memory.messages({ id: 'idle', seq: 0, snapshotEvents: snapshot })).toHaveLength(0)
    expect(snapshot).not.toHaveBeenCalled()

    const notes = await memory.messages(session)
    expect(notes).toHaveLength(1)
    for (const message of notes) events.push({ type: 'user/message', data: { message } })
    for (let i = 0; i < 50; i++) events.push({ type: 'assistant/message', data: {} })
    expect(await memory.messages(session)).toHaveLength(0)
    expect(snapshot.mock.calls.map(call => call[0])).toEqual([0])
    events.push({ type: 'assistant/message', data: {} })
    expect(await memory.messages(session)).toHaveLength(0)
    expect(snapshot.mock.calls.map(call => call[0])).toEqual([0, 50])
  })

  it('finds a note at the scan boundary when the snapshot excludes its start position', async () => {
    // A host whose snapshot returns positions after `from` must not lose the entry at `from`.
    const events: Array<{ type: string; data: unknown }> = [{ type: 'assistant/message', data: {} }]
    const session = { id: 's1', get seq() { return events.length }, snapshotEvents: (from: number) => events.slice(from + 1) }
    const record = fixtureRecord(); record.sessionId = 's1'; record.state = 'judging'
    const memory = new StepMemory({ records: async () => [record], createMessage: async () => message => message })
    expect(memory.delivered(session, record)).toBe(false)
    const notes = await memory.messages(session)
    // The note lands exactly at the previous scan's end position.
    events.push(...notes.map(message => ({ type: 'user/message', data: { message } })))
    expect(memory.delivered(session, record)).toBe(true)
    expect(await memory.messages(session)).toHaveLength(0)
  })

  it('puts notes ahead of an admitted step and otherwise leaves the host decision untouched', async () => {
    const session = { id: 's1', seq: 0, snapshotEvents: () => [] }
    const memory = { messages: vi.fn(async () => ['note']) }
    const warn = vi.fn()
    const deps = { memory, delegated: (agent: { delegated?: boolean }) => agent.delegated === true, warn }
    const enter = { kind: 'enter' as const, messages: ['user message'] }
    expect(await withComparisonNotes({ agent: { session }, signal: new AbortController().signal }, async () => enter, deps)).toEqual({ kind: 'enter', messages: ['note', 'user message'] })
    // Rejected, delegated, aborted and malformed steps are returned as the host decided.
    const reject = { kind: 'reject' as const }
    expect(await withComparisonNotes({ agent: { session } }, async () => reject, deps)).toBe(reject)
    expect(await withComparisonNotes({ agent: { session, delegated: true } }, async () => enter, deps)).toBe(enter)
    const aborted = new AbortController(); aborted.abort()
    expect(await withComparisonNotes({ agent: { session }, signal: aborted.signal }, async () => enter, deps)).toBe(enter)
    expect(await withComparisonNotes(undefined, async () => enter, deps)).toBe(enter)
    expect(await withComparisonNotes({ agent: {} }, async () => enter, deps)).toBe(enter)
    const odd = { kind: 'enter', messages: undefined } as never
    expect(await withComparisonNotes({ agent: { session } }, async () => odd, deps)).toBe(odd)
    expect(memory.messages).toHaveBeenCalledTimes(1)
    // A failure to read records never blocks the user's request.
    memory.messages.mockRejectedValueOnce(new Error('disk unavailable'))
    expect(await withComparisonNotes({ agent: { session } }, async () => enter, deps)).toBe(enter)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('disk unavailable'))
  })

  it('rescans from the start when the session log is replaced', async () => {
    let events: Array<{ type: string; data: unknown }> = []
    const session = { id: 's1', get seq() { return events.length }, snapshotEvents: (from: number) => events.slice(from) }
    const record = fixtureRecord(); record.sessionId = 's1'; record.state = 'judging'
    const memory = new StepMemory({ records: async () => [record], createMessage: async () => message => message })
    const notes = await memory.messages(session)
    events = [...notes.map(message => ({ type: 'user/message', data: { message } })), { type: 'assistant/message', data: {} }]
    expect(await memory.messages(session)).toHaveLength(0)
    // A cleared log no longer contains the note; it is delivered again.
    events = []
    expect(await memory.messages(session)).toHaveLength(1)
  })
})

describe('session marker in a blank conversation', () => {
  it('rejects a step whose only input is the marker and drops the marker beside real input', async () => {
    const session = { id: 's1', seq: 0, snapshotEvents: () => [] }
    const deps = { memory: { messages: vi.fn(async () => []) }, delegated: () => false, warn: vi.fn() }
    const payload = { agent: { session }, signal: new AbortController().signal }
    const mark = { content: [{ type: 'text', text: SESSION_MARK_TEXT }], source: { kind: 'agent-compare', runId: 'run-1', milestone: 'session-open' } }
    const real = { content: [{ type: 'text', text: 'hello' }] }
    const runtime = { source: { kind: 'runtime-context' } }
    const skills = { source: { kind: 'skill-catalog' } }
    const step = (...messages: unknown[]) => withComparisonNotes(payload, async () => ({ kind: 'enter' as const, messages }), deps)
    expect(await step(mark, runtime, skills)).toEqual({ kind: 'reject' })
    expect(await step(runtime, mark, skills, real)).toEqual({ kind: 'enter', messages: [runtime, skills, real] })
    expect(await withComparisonNotes(payload, async () => ({ kind: 'enter' as const, messages: [mark] }), deps)).toEqual({ kind: 'reject' })
    expect(await withComparisonNotes(payload, async () => ({ kind: 'enter' as const, messages: [mark, real] }), deps)).toEqual({ kind: 'enter', messages: [real] })
    expect(await withComparisonNotes(payload, async () => ({ kind: 'enter' as const, messages: [real] }), deps)).toEqual({ kind: 'enter', messages: [real] })
  })
})

describe('when a conversation needs the session marker', () => {
  it('asks for one while the log has no turn, including right after a command ran', () => {
    // Event order of a real blank conversation after /ab ran in it (DSH 0.2.2-rc.3).
    const afterCommand = ['permission/preset', 'sandbox/mode', 'approval/policy', 'command/run'].map((type) => ({ type }))
    expect(needsSessionMark([])).toBe(true)
    expect(needsSessionMark(afterCommand)).toBe(true)
  })

  it('does not ask once a turn has started', () => {
    expect(needsSessionMark([{ type: 'turn/start' }, { type: 'turn/end' }])).toBe(false)
    expect(needsSessionMark([{ type: 'command/run' }, { type: 'turn/start' }])).toBe(false)
  })
})

describe('when a user types the marker text themselves', () => {
  it('does not treat a plain user message without the agent-compare source as a session marker', async () => {
    const userMessage = { content: [{ type: 'text', text: SESSION_MARK_TEXT }] }
    const markerMessage = {
      content: [{ type: 'text', text: SESSION_MARK_TEXT }],
      source: { kind: 'agent-compare', runId: 'run-1', milestone: 'session-open' },
    }
    const deps = { memory: { messages: () => [] } as any, delegated: () => false, warn: () => {} }
    expect(await withComparisonNotes({} as any, async () => ({ kind: 'enter' as const, messages: [userMessage] }), deps)).toEqual({
      kind: 'enter',
      messages: [userMessage],
    })
    expect(await withComparisonNotes({} as any, async () => ({ kind: 'enter' as const, messages: [markerMessage] }), deps)).toEqual({
      kind: 'reject',
    })
  })
})
