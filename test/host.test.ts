/**
 * The DSH seam without a running DSH: a structural fake of `ctx.agents`
 * records exactly how a candidate session is created and driven.
 */
import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { IsolatedSessionRunner, finalText, insideDirectory, progressOf, stopReasonOf, turnFailure, usageFromEvents, writesOutside } from '../src/host/index.ts'

describe('example repository detection', () => {
  it('accepts the directory and its descendants only', () => {
    const parent = path.resolve('agent-compare-home', 'examples')
    expect(insideDirectory(parent, path.join(parent, 'shop-3'))).toBe(true)
    expect(insideDirectory(parent, parent)).toBe(true)
    expect(insideDirectory(parent, path.resolve('agent-compare-home', 'examples-other', 'shop-1'))).toBe(false)
    expect(insideDirectory(parent, path.resolve('projects', 'shop'))).toBe(false)
    expect(insideDirectory(parent, undefined)).toBe(false)
    if (process.platform === 'win32') expect(insideDirectory(parent, path.join(parent.toUpperCase(), 'shop-1'))).toBe(true)
  })
})

interface Ev { type: string; data?: any }

function fakeAgents(script: (child: FakeChild) => void) {
  const created: any[] = []
  const disposed: string[] = []
  class FakeChild {
    events: Ev[] = []
    inbox = { nextTurn: [] as unknown[], nextStep: [] as unknown[] }
    cancelled: unknown[] = []
    options = { provider: 'deepseek', model: 'deepseek-chat' }
    session: any
    constructor(readonly opts: any) {
      this.options = opts.agentOptions ?? this.options
      const events = this.events
      this.session = {
        id: opts.sessionId,
        header: { ...opts.meta },
        get seq() { return events.length },
        append: (type: string, data: unknown) => { events.push({ type, data }) },
        snapshotEvents: (from: number) => events.slice(from),
        requestHeader: () => events.some(e => e.type === 'assistant/message') ? { config: this.options } : undefined,
      }
    }
    followup(m: unknown) { this.events.push({ type: 'user/message', data: m }); script(this) }
    cancel(cause: unknown) { this.cancelled.push(cause); this.events.push({ type: 'turn/end', data: { reason: { kind: 'aborted' } } }) }
    whenIdle() { return Promise.resolve() }
  }
  const agents = {
    list: () => [],
    async create(opts: any) {
      const child = new FakeChild(opts)
      const childCtx = { get: (n: string) => (n === 'approval' ? {} : undefined), systemPrompt: { context: (s: unknown) => created.push({ context: s }), getContextOrder: () => 7 } }
      await opts.setup(childCtx, child)
      created.push(opts)
      return { agent: child, dispose: async () => { disposed.push(opts.sessionId) } }
    },
  }
  return { agents, created, disposed }
}

const parent = {
  session: { id: 'session-parent', header: { cwd: 'D:\\project', delegationDepth: 0 }, seq: 0, append() {}, snapshotEvents: () => [] },
  ctx: { get: () => undefined },
  options: { provider: 'deepseek', model: 'deepseek-chat' },
  followup() {}, cancel() {}, whenIdle: async () => {},
}

const completes = (child: { events: Ev[] }) => {
  child.events.push({ type: 'turn/start' })
  child.events.push({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'thinking' }] }, usage: { inputTokens: 100, outputTokens: 10, cacheReadTokens: 50, totalTokens: 160 } } })
  child.events.push({ type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'Done: added search.' }] }, usage: { inputTokens: 200, outputTokens: 20, totalTokens: 220 } } })
  child.events.push({ type: 'turn/end', data: { reason: { kind: 'completed' } } })
}

describe('isolated candidate session', () => {
  it('observes cumulative assistant counters while active and requests one child stop', async () => {
    const controller = new AbortController()
    const totals: Array<number | undefined> = []
    const { agents, disposed } = fakeAgents(child => {
      child.events.push({ type: 'turn/start' }, { type: 'assistant/message', data: { usage: { totalTokens: 120 } } }, { type: 'assistant/message', data: { usage: { totalTokens: 130 } } })
    })
    const runner = new IsolatedSessionRunner(agents, async () => (m: unknown) => m)
    const res = await runner.run({ label: 'F', cwd: '/copy', prompt: 'x', route: {}, signal: controller.signal, hostContext: parent,
      onUsage(total) { totals.push(total); if (total !== undefined && total >= 250) controller.abort() },
    })
    expect(totals).toEqual([250])
    expect(disposed).toHaveLength(1)
    expect(res).toMatchObject({ stopReason: 'aborted', usage: { kind: 'reported', totalTokens: 250 } })
  })

  it('can stop on settled retry usage before the next assistant message', async () => {
    const controller = new AbortController()
    const { agents } = fakeAgents(child => {
      child.events.push({ type: 'turn/start' }, { type: 'assistant/attempt', data: { stream: [
        { type: 'chunk', chunk: { type: 'usage', usage: { inputTokens: 80, cacheReadTokens: 10, cacheWriteTokens: 0, outputTokens: 10 } } },
      ] } })
      setTimeout(() => child.events.push({ type: 'turn/end', data: { reason: { kind: 'completed' } } }), 10)
    })
    const runner = new IsolatedSessionRunner(agents, async () => (m: unknown) => m)
    const result = await runner.run({ label: 'A', cwd: '/copy', prompt: 'x', route: {}, signal: controller.signal, hostContext: parent,
      onUsage(total) { if (total === 100) controller.abort() },
    })
    expect(result).toMatchObject({ stopReason: 'aborted', usage: { kind: 'reported', totalTokens: 100 } })
  })

  it('keeps incomplete counters unknown and never interrupts a finished turn', async () => {
    for (const finished of [false, true]) {
      const totals: Array<number | undefined> = []
      const { agents } = fakeAgents(child => {
        if (finished) { completes(child); return }
        child.events.push({ type: 'turn/start' }, { type: 'assistant/message', data: { usage: { outputTokens: 40 } } })
        setTimeout(() => child.events.push({ type: 'turn/end', data: { reason: { kind: 'completed' } } }), 10)
      })
      const runner = new IsolatedSessionRunner(agents, async () => (m: unknown) => m)
      const res = await runner.run({ label: 'E', cwd: '/copy', prompt: 'x', route: {}, signal: new AbortController().signal, hostContext: parent, onUsage(total) { totals.push(total) } })
      expect(totals).toEqual(finished ? [] : [undefined])
      expect(res.stopReason).toBe('completed')
    }
  })

  it('creates the session with the copy as its cwd and pins the sandbox and approval policy', async () => {
    const { agents, created, disposed } = fakeAgents(completes)
    const runner = new IsolatedSessionRunner(agents, async () => (m: unknown) => m)
    const res = await runner.run({ label: 'A', cwd: 'C:\\home\\w\\run\\A', prompt: 'do it', route: {}, signal: new AbortController().signal, hostContext: parent })
    const opts = created.find((c) => c.meta)
    expect(opts.meta).toMatchObject({ cwd: 'C:\\home\\w\\run\\A', parentSession: 'session-parent', origin: 'subagent', delegationDepth: 1 })
    expect(opts.parentAgent).toBe(parent)
    expect(opts.agentOptions).toEqual({ provider: 'deepseek', model: 'deepseek-chat' })
    expect(res).toMatchObject({ stopReason: 'completed', summary: 'Done: added search.', actualRoute: { provider: 'deepseek', model: 'deepseek-chat' } })
    expect(res.usage).toEqual({ kind: 'reported', inputTokens: 300, outputTokens: 30, totalTokens: 380 })
    expect(created.some((c) => c.context?.name === 'agent-compare:candidate')).toBe(true)
    expect(disposed).toEqual([opts.sessionId])
  })

  it('writes the policy events into the child log before it runs', async () => {
    let first: Ev[] = []
    const { agents } = fakeAgents((child) => { first = child.events.slice(0, 2); completes(child) })
    await new IsolatedSessionRunner(agents, async () => (m: unknown) => m).run({ label: 'B', cwd: '/copy', prompt: 'x', route: {}, signal: new AbortController().signal, hostContext: parent })
    expect(first).toEqual([
      { type: 'sandbox/mode', data: { mode: 'workspace-write', source: 'delegation' } },
      { type: 'approval/policy', data: { policy: 'never', source: 'delegation' } },
    ])
  })

  it('uses an explicit route for cross-model runs', async () => {
    const { agents, created } = fakeAgents(completes)
    await new IsolatedSessionRunner(agents, async () => (m: unknown) => m).run({ label: 'A', cwd: '/c', prompt: 'x', route: { provider: 'other', model: 'm2' }, signal: new AbortController().signal, hostContext: parent })
    expect(created.find((c) => c.meta).agentOptions).toEqual({ provider: 'other', model: 'm2' })
  })

  it('a stop that arrives before the first turn never lets the session run, and disposes it', async () => {
    const ctl = new AbortController()
    ctl.abort()
    let ran = false
    const { agents, disposed } = fakeAgents(() => { ran = true })
    await expect(new IsolatedSessionRunner(agents, async () => (m: unknown) => m).run({ label: 'A', cwd: '/c', prompt: 'x', route: {}, signal: ctl.signal, hostContext: parent })).rejects.toThrow(/cancelled/)
    expect(ran).toBe(false)
    expect(disposed).toHaveLength(1)
  })

  it('refuses without a parent conversation', async () => {
    const { agents } = fakeAgents(completes)
    await expect(new IsolatedSessionRunner(agents, async () => (m: unknown) => m).run({ label: 'A', cwd: '/c', prompt: 'x', route: {}, signal: new AbortController().signal })).rejects.toThrow(/没有父会话/)
  })
})

describe('session log readers', () => {
  it('summarises live progress: steps, latest tool call and tokens', () => {
    expect(progressOf([
      { type: 'step/start' },
      { type: 'tool/call', data: { name: 'read', arguments: '{"file_path":"C:\\\\copy\\\\src\\\\App.tsx"}' } },
      { type: 'assistant/message', data: { message: { content: [] }, usage: { totalTokens: 1200 } } },
      { type: 'step/start' },
      { type: 'tool/call', data: { name: 'pwsh', arguments: '{"command":"npm run   typecheck"}' } },
    ])).toEqual({ steps: 2, lastAction: 'pwsh npm run typecheck', tokens: 1200 })
    expect(progressOf([{ type: 'tool/call', data: { name: 'write', arguments: '{"file_path":"C:\\\\c' } }])).toEqual({ steps: 0, lastAction: 'write' })
  })

  it('reports unknown usage when the provider reported none', () => {
    expect(usageFromEvents([{ type: 'assistant/message', data: { message: { content: [] } } }])).toMatchObject({ kind: 'unknown' })
  })
  it('maps turn endings onto stop reasons', () => {
    expect(stopReasonOf([])).toBe('error')
    expect(stopReasonOf([{ type: 'turn/end', data: { reason: { kind: 'max-tokens' } } }])).toBe('max-tokens')
    expect(stopReasonOf([{ type: 'turn/end', data: { reason: { kind: 'blocked' } } }])).toBe('refusal')
    expect(stopReasonOf([{ type: 'turn/end', data: { reason: { kind: 'something-new' } } }])).toBe('error')
  })
  it('lists completed file writes that left the working directory', () => {
    const cwd = path.resolve('/runs/w/1234abcd/A')
    const call = (callId: string, name: string, args: unknown) => ({ type: 'tool/call', data: { callId, name, arguments: JSON.stringify(args) } })
    const result = (callId: string, isError = false) => ({ type: 'tool/result', data: { message: { toolCallId: callId, isError } } })
    const events = [
      call('1', 'write', { file_path: 'index.html' }), result('1'),
      call('2', 'write', { file_path: '../B/index.html' }), result('2'),
      call('3', 'edit', { file_path: path.resolve('/elsewhere/notes.md') }), result('3'),
      call('4', 'write', { file_path: '../escape.txt' }), result('4', true),
      call('5', 'read', { file_path: '../B/secret.txt' }), result('5'),
    ]
    expect(writesOutside(events, cwd)).toEqual([path.resolve(cwd, '../B/index.html'), path.resolve('/elsewhere/notes.md')])
  })

  it('accepts a write that reaches its own copy through a link', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'ac-own-link-')), copy = path.join(root, 'A'), link = path.join(root, 'alias')
    await mkdir(copy)
    await writeFile(path.join(copy, 'index.html'), '<h1>A</h1>')
    await symlink(copy, link, process.platform === 'win32' ? 'junction' : 'dir')
    const events = [{ type: 'tool/call', data: { callId: '1', name: 'write', arguments: JSON.stringify({ file_path: path.join(link, 'index.html') }) } }]
    expect(writesOutside(events, copy)).toEqual([])
  })

  it('keeps what the model service said when a turn ends in an error', () => {
    expect(turnFailure([{ type: 'turn/end', data: { reason: { kind: 'completed' } } }])).toBeUndefined()
    expect(turnFailure([{ type: 'turn/end', data: { reason: { kind: 'error', error: { message: '500: {"message":"upstream\n failure"}', code: 'SERVER' } } } }])).toBe('SERVER · 500: {"message":"upstream failure"}')
    expect(turnFailure([{ type: 'turn/end', data: { reason: { kind: 'error', failure: { message: 'x'.repeat(500) } } } }])).toHaveLength(300)
    expect(turnFailure([{ type: 'turn/end', data: { reason: { kind: 'error' } } }])).toBeUndefined()
  })
  it('selects the last non-empty assistant message', () => {
    expect(finalText([
      { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: 'a' }] } } },
      { type: 'assistant/message', data: { message: { content: [] } } },
    ])).toBe('a')
  })
})
