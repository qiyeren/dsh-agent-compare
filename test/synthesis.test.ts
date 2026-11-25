import { describe, expect, it } from 'vitest'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Comparer, publicView, type AgentRunRequest, type AgentRunner } from '../src/core/orchestrator.ts'
import { git } from '../src/core/git.ts'
import { fetchPreview } from '../src/core/preview-url.ts'
import { RunStore } from '../src/core/run-store.ts'
import { assertRunRecord } from '../src/core/record-validation.ts'
import type { CandidateLabel } from '../src/core/types.ts'
import { fixtureRecord } from './record-fixture.ts'
import { EMPTY_TRACE, traceView } from '../src/core/trace.ts'
import { prepareFixtureProcess, tmp } from './fixture.ts'

const completed = { stopReason: 'completed', usage: { kind: 'unknown' as const, reason: 'fixture' } }
const options = { version: 'test', browserChecks: false, prepareProjectProcess: prepareFixtureProcess }

describe('one optional synthesis of a finished comparison', () => {
  it('keeps all four originals, serves S from the original baseline, and leaves the choice to the user', async () => {
    const repo = await tmp('ac-synth-repo'), file = path.join(repo, 'index.html')
    await git(repo, ['init', '-q'])
    await writeFile(file, 'original dirty baseline')
    const calls: AgentRunRequest[] = [], host = {}, route = { model: 'synthesis-model' }
    const runner: AgentRunner = { isolation: 'own-root', async run(request) {
      calls.push(request)
      const original = await readFile(path.join(request.cwd, 'index.html'), 'utf8')
      await writeFile(path.join(request.cwd, 'index.html'), `${original} → ${request.label}`)
      return { ...completed, summary: `page ${request.label}` }
    } }
    const c = new Comparer({ ...options, runner, store: new RunStore(await tmp('ac-synth-home')) })
    try {
      const { runId } = await c.start({ repo, task: 'Design a page', mode: 'cross-model', routes: ['p1', 'p2', 'p3', 'p4'].map(model => ({ model })) })
      const original = structuredClone((await c.wait(runId))!)
      expect(publicView(original).canSynthesize).toBe(true)
      await writeFile(file, 'user update after comparison')
      const admitted = await c.synthesize(runId, 'keep the large heading', host, route)
      expect(admitted.state).toBe('running')
      expect(publicView(admitted).canSynthesize).toBe(false)
      const done = (await c.wait(runId))!
      expect(done.state).toBe('judging')
      expect(done.candidates.map(x => x.label)).toEqual(['A', 'B', 'C', 'D', 'S'])
      expect(done.candidates.slice(0, 4)).toEqual(original.candidates)
      expect(done.acceptance).toEqual(original.acceptance)
      expect(done.baseline).toEqual(original.baseline)
      expect(calls).toHaveLength(5)
      const req = calls.find(x => x.label === 'S')!
      expect(req.hostContext).toBe(host)
      expect(req.route).toEqual(route)
      expect(req.prompt).toContain('keep the large heading')
      expect(new Set(calls.map(x => x.cwd)).size).toBe(5)
      const s = done.candidates[4]!
      expect(s).toMatchObject({ stage: 'ready', preview: { kind: 'static' }, checkedTree: s.candidateTree })
      expect(await (await fetchPreview(s.preview!.url)).text()).toBe('original dirty baseline → S')
      expect(await (await fetchPreview(original.candidates[0]!.preview!.url)).text()).toBe('original dirty baseline → A')
      expect(await readFile(file, 'utf8')).toBe('user update after comparison')
      expect(done.choice).toBeUndefined()
      expect(done.adoption).toBeUndefined()
      expect(JSON.stringify(publicView(done))).not.toContain('synthesis-model')
      await expect(c.synthesize(runId, '')).rejects.toThrow()
      expect((await c.choose(runId, 'S')).choice?.pick).toBe('S')
      await expect(c.adopt(runId, 'branch')).rejects.toThrow(/选择/)
      await expect(c.adoptPreflight(runId, 'A')).rejects.toThrow(/选择/)
      await expect(c.adopt(runId, 'worktree', 'A')).rejects.toThrow(/选择/)
      expect((await c.get(runId))?.adoption).toBeUndefined()
      expect((await c.adopt(runId, 'branch', 'S')).adoption).toMatchObject({ label: 'S', mode: 'branch' })
      expect(await readFile(file, 'utf8')).toBe('user update after comparison')
    } finally { await c.dispose() }
  }, 180_000)

  it('preserves the revealed choice through cancellation and rejects duplicate and foreign admissions', async () => {
    const repo = await tmp('ac-synth-cancel'), store = new RunStore(await tmp('ac-synth-owners'))
    await git(repo, ['init', '-q'])
    let entered!: () => void
    const started = new Promise<void>(resolve => { entered = resolve })
    const runner: AgentRunner = { isolation: 'own-root', async run({ label, signal }) {
      if (label === 'S') {
        entered()
        signal.throwIfAborted()
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
      }
      return { ...completed, summary: `response ${label}` }
    } }
    const c = new Comparer({ ...options, runner, store }), peer = new Comparer({ ...options, runner, store: new RunStore(store.home) })
    try {
      const { runId } = await c.start({ repo, task: 'Give an answer' })
      await c.wait(runId)
      const before = structuredClone(await c.choose(runId, 'B'))
      await expect(peer.synthesize(runId, '')).rejects.toThrow(/宿主/)
      await expect(c.synthesize(runId, 'x'.repeat(501))).rejects.toThrow(/500/)
      expect((await store.load(runId))?.candidates).toHaveLength(2)
      const results = await Promise.allSettled([c.synthesize(runId, ''), c.synthesize(runId, '')])
      expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected'])
      await started
      await expect(c.choose(runId, 'A')).rejects.toThrow()
      await expect(c.start({ repo, task: 'other task' })).rejects.toThrow(/已有/)
      const warm = store.warmDeps(runId), marker = path.join(warm, 'active-install')
      await mkdir(warm, { recursive: true }); await writeFile(marker, 'in use')
      expect(await peer.recover()).toEqual([])
      expect(await readFile(marker, 'utf8')).toBe('in use')
      await expect(peer.cancel(runId, 'S')).rejects.toThrow(/宿主/)
      await c.cancel(runId, 'S')
      const after = (await c.wait(runId))!
      expect(after.state).toBe('revealed')
      expect(after.choice).toEqual(before.choice)
      expect(after.revealedAt).toBe(before.revealedAt)
      expect(after.candidates.slice(0, 2)).toEqual(before.candidates)
      expect(after.candidates[2]).toMatchObject({ label: 'S', stage: 'cancelled' })
      expect(after.adoption).toBeUndefined()
      await expect(c.synthesize(runId, '')).rejects.toThrow()
      expect((await c.choose(runId, 'A')).choice?.initialPick).toBe('B')
    } finally { await c.dispose(); await peer.dispose() }
  }, 120_000)

  it.each([false, true])('recovers interrupted S without restarting it; original selection present: %s', async picked => {
    const store = new RunStore(await tmp('ac-synth-orphan')), record = fixtureRecord()
    const originals = structuredClone(record.candidates)
    record.state = 'running'
    if (picked) { record.choice = { pick: 'A', at: 2 }; record.revealedAt = 2 }
    record.candidates.push({ label: 'S', stage: 'generating', route: {}, strategy: { id: 'synthesis', title: '综合方案', instruction: '' }, timings: {} })
    await store.save(record)
    const c = new Comparer({ ...options, store, runner: { isolation: 'own-root', async run() { throw new Error('unexpected regeneration') } } })
    try {
      expect(await c.recover()).toEqual([record.runId])
      const after = (await c.get(record.runId))!
      expect(after.state).toBe(picked ? 'revealed' : 'judging')
      expect(after.candidates.slice(0, 2)).toEqual(originals)
      expect(after.candidates[2]).toMatchObject({ label: 'S', stage: 'interrupted' })
      expect(after.choice).toEqual(record.choice)
      expect(after.adoption).toBeUndefined()
      await expect(c.synthesize(record.runId, '')).rejects.toThrow()
    } finally { await c.dispose() }
  })

  it('masks known route identities in blind S replies and trace without changing the stored results', () => {
    const r = fixtureRecord()
    const summary = 'MODEL-PREVIEW used fixture, plus o3.'
    const s = { ...r.candidates[0]!, label: 'S' as const, route: { provider: 'model', model: 'model-preview' }, actualRoute: { model: 'o3' }, summary }
    r.candidates.push(s)
    const trace = { ...EMPTY_TRACE, items: [{ kind: 'text' as const, at: 0, text: summary }] }
    const blind = publicView(r).candidates.at(-1)!
    expect(blind.reply).not.toMatch(/model|fixture|\bo3\b/i)
    expect(traceView(trace, { blind: true, synthesisCandidates: r.candidates }).items[0]!.text).toEqual(blind.reply)
    r.state = 'revealed'; r.choice = { pick: 'B', at: 1 }
    expect(publicView(r).candidates.at(-1)!.reply).toBe(summary)
    expect(traceView(trace, { blind: false, synthesisCandidates: r.candidates }).items[0]!.text).toBe(summary)
  })

  it('rejects unsafe admission and malformed label order without a generation call', async () => {
    const r = fixtureRecord()
    for (const labels of [['A', 'S'], ['S', 'A', 'B'], ['A', 'B', 'S', 'S'], ['A', 'B', 'S', 'D'], ['A', 'B', 'C', 'D', 'A']]) {
      const malformed = { ...r, candidates: labels.map(label => ({ ...r.candidates[0]!, label: label as CandidateLabel })) }
      expect(() => assertRunRecord(malformed, r.runId, true)).toThrow()
    }
    const store = new RunStore(await tmp('ac-synth-guards'))
    const c = new Comparer({ ...options, store, runner: { isolation: 'own-root', async run() { throw new Error('unexpected generation') } } })
    try {
      for (const [i, override] of [{ adoption: { label: 'A', mode: 'branch', state: 'blocked', startedAt: 2 } }, { copiesReleasedAt: 3 }, { leftovers: ['copy retained'] }, { state: 'abandoned' }, { state: 'recovery' }, { candidates: r.candidates.map(c => ({ ...c, stopUnconfirmed: true })) }, { candidates: r.candidates.map(c => ({ ...c, stage: 'failed' })) }].entries()) {
        const bad = Object.assign(fixtureRecord(String(i).padStart(8, '0')), override)
        await store.save(bad)
        expect(publicView(bad).canSynthesize).toBe(false)
        await expect(c.synthesize(bad.runId, '')).rejects.toThrow()
        expect((await store.load(bad.runId))?.rev).toBe(bad.rev)
      }
    } finally { await c.dispose() }
  })
})
