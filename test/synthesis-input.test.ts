import { expect, it } from 'vitest'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Comparer, type AgentRunner } from '../src/core/orchestrator.ts'
import { git } from '../src/core/git.ts'
import { RunStore } from '../src/core/run-store.ts'
import { prepareFixtureProcess, tmp } from './fixture.ts'

// The test runner consumes exactly what the model receives, not sibling paths or mutable files.
const evidence = (prompt: string): { label: string; reply: string; result: string; tree?: string }[] => JSON.parse(prompt.trimEnd().split('\n').at(-1)!)
const completed = { stopReason: 'completed', usage: { kind: 'unknown' as const, reason: 'fixture' } }
const options = { version: 'test', browserChecks: false, prepareProjectProcess: prepareFixtureProcess }

it('can read both immutable file results from inside S, even when the live originals have changed', async () => {
  const repo = await tmp('ac-source-repo'), name = 'guide.txt'
  await git(repo, ['init', '-q'])
  await writeFile(path.join(repo, name), 'baseline')
  const runner: AgentRunner = { isolation: 'own-root', async run({ label, cwd, prompt }) {
    const out = label !== 'S' ? `idea-${label}` : (await Promise.all(evidence(prompt).map(e => git(cwd, ['show', `${e.tree}:${name}`])))).join(' + ')
    await writeFile(path.join(cwd, name), out)
    return { ...completed, summary: `Result in ${cwd}` }
  } }
  const c = new Comparer({ ...options, runner, store: new RunStore(await tmp('ac-source-home')) })
  try {
    const { runId } = await c.start({ repo, task: 'Write a guide' })
    const originals = (await c.wait(runId))!.candidates
    const sourceRef = `refs/agent-compare/${runId}/A`
    // A missing pin must not silently drop a source or consume the one-shot slot.
    await git(repo, ['update-ref', '-d', sourceRef])
    await expect(c.synthesize(runId, '')).rejects.toThrow(/原方案 A/)
    expect((await c.get(runId))?.candidates.map(e => e.label)).toEqual(['A', 'B'])
    await git(repo, ['update-ref', sourceRef, originals[0]!.candidateCommit!])
    await writeFile(path.join(originals[0]!.dir!, name), 'later edit: not an approved reference')
    await c.synthesize(runId, '')
    const s = (await c.wait(runId))!.candidates.at(-1)!
    expect(s).toMatchObject({ label: 'S', stage: 'ready', result: 'files' })
    expect(await readFile(path.join(s.dir!, name), 'utf8')).toBe('idea-A + idea-B')
    expect(await readFile(path.join(repo, name), 'utf8')).toBe('baseline')
    expect(await readFile(path.join(originals[0]!.dir!, name), 'utf8')).toMatch(/later edit/)
  } finally { await c.dispose() }
}, 180_000)

it('supplies both original answers anonymously, supports blank preferences and leaves S as an unchosen reply', async () => {
  const repo = await tmp('ac-source-answers'); await git(repo, ['init', '-q'])
  let input = ''
  const runner: AgentRunner = { isolation: 'own-root', async run({ label, cwd, prompt }) {
    if (label !== 'S') return { ...completed, summary: `Tip ${label}. Referenced by fixture-model-one at ${cwd}` }
    input = prompt
    return { ...completed, summary: evidence(prompt).map(e => e.reply.split('.')[0]).join(' / ') }
  } }
  const c = new Comparer({ ...options, runner, store: new RunStore(await tmp('ac-source-home')) })
  try {
    const { runId } = await c.start({ repo, task: 'Suggest two improvements', mode: 'cross-model', routes: [{ model: 'fixture-model-one' }, { model: 'fixture-model-two' }] })
    const orig = (await c.wait(runId))!
    await c.synthesize(runId, '')
    const done = (await c.wait(runId))!
    expect(done.candidates.at(-1)).toMatchObject({ label: 'S', stage: 'ready', result: 'answer', summary: 'Tip A / Tip B', touchedFiles: [] })
    expect(input).toContain('a separate synthesis candidate')
    expect(input).not.toContain('handling the same task independently')
    expect(evidence(input).every(e => e.result === 'answer' && !e.tree)).toBe(true)
    for (const original of orig.candidates) { expect(input).not.toContain(original.dir); expect(input).not.toContain(original.route.model) }
    expect(done.choice).toBeUndefined(); expect(done.adoption).toBeUndefined()
  } finally { await c.dispose() }
}, 180_000)
