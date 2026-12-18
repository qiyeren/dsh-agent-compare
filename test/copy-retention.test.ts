import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Comparer } from '../src/core/orchestrator.ts'
import { RunStore } from '../src/core/run-store.ts'
import { CopyRetention } from '../src/host/copy-retention.ts'
import { CopyRootSettings } from '../src/host/copy-settings.ts'
import { fixtureRepo, prepareFixtureProcess, tmp } from './fixture.ts'

describe('generated copy storage settings', () => {
  it('claims a configured empty root once, validates edits, switches on restart and falls back with one store', async () => {
    const base = await tmp('ac-settings-home'), first = await tmp('ac-settings-first'), second = await tmp('ac-settings-second')
    let settings = new CopyRootSettings(base, first)
    await settings.startup(base)
    let status = settings.describe()
    expect(status).toMatchObject({ root: path.resolve(first), configuredRoot: path.resolve(first), fallback: false, restartRequired: false, retentionDays: 90 })
    expect(existsSync(path.join(first, '.agentcompare-copy-root.json'))).toBe(true)

    const retention = await settings.save({ revision: status.revision, retentionDays: 30 }, new AbortController().signal)
    expect(retention.retentionDays).toBe(30)
    await expect(settings.save({ revision: retention.revision, retentionDays: 0 }, new AbortController().signal)).rejects.toThrow('保留天数')
    const switched = await settings.save({ revision: retention.revision, root: second, retentionDays: 14 }, new AbortController().signal)
    expect(switched).toMatchObject({ root: path.resolve(first), configuredRoot: path.resolve(second), restartRequired: true, retentionDays: 14 })

    const occupied = await tmp('ac-settings-occupied')
    await writeFile(path.join(occupied, 'keep.txt'), 'not ours')
    await expect(settings.save({ revision: switched.revision, root: occupied }, new AbortController().signal)).rejects.toThrow('请选择已存在的本地空目录')
    expect(existsSync(path.join(occupied, '.agentcompare-copy-root.json'))).toBe(false)

    settings = new CopyRootSettings(base, first)
    await settings.startup(base)
    status = settings.describe()
    expect(status).toMatchObject({ root: path.resolve(second), configuredRoot: path.resolve(second), restartRequired: false, retentionDays: 14 })
    expect(await settings.ownedRoots()).toEqual(expect.arrayContaining([path.resolve(base), path.resolve(first), path.resolve(second)]))

    await rm(second, { recursive: true, force: true })
    settings = new CopyRootSettings(base, first)
    await settings.startup(base)
    status = settings.describe()
    expect(status).toMatchObject({ root: path.resolve(base), configuredRoot: path.resolve(second), fallback: true, restartRequired: false, retentionDays: 14 })
    expect(await settings.ownedRoots()).toEqual(expect.arrayContaining([path.resolve(base), path.resolve(first)]))
  })

  it('uses a seeded default only when no copy settings exist', async () => {
    const base = await tmp('ac-settings-default-home'), seeded = await tmp('ac-settings-seeded')
    const settings = new CopyRootSettings(base, seeded)
    await settings.startup(base)
    expect(settings.describe()).toMatchObject({ root: path.resolve(seeded), configuredRoot: path.resolve(seeded), fallback: false })
    const reset = await settings.save({ revision: settings.describe().revision, root: '' }, new AbortController().signal)
    expect(reset).toMatchObject({ root: path.resolve(seeded), configuredRoot: path.resolve(base) })
    const restarted = new CopyRootSettings(base, seeded)
    await restarted.startup(base)
    expect(restarted.describe()).toMatchObject({ root: path.resolve(base), fallback: false })
  })
})

describe('expiring generated copies and caches', () => {
  it('only lists expired quiescent runs and deletes the exact reviewed copies and caches without touching records', async () => {
    const repo = await fixtureRepo(), base = await tmp('ac-retention-home'), custom = await tmp('ac-retention-root')
    const settings = new CopyRootSettings(base, custom)
    await settings.startup(base)
    const store = new RunStore(base, settings.describe().root)
    const comparer = new Comparer({ store, version: 'test', prepareProjectProcess: prepareFixtureProcess, browserChecks: false, runner: { isolation: 'own-root', async run(request) {
      await writeFile(path.join(request.cwd, 'index.html'), `<h1>Version ${request.label}</h1>\n`)
      return { stopReason: 'completed', usage: { kind: 'unknown', reason: 'fixture' } }
    } } })
    let day = Date.now()
    const retention = new CopyRetention(store, settings, comparer, () => day)
    const started = await comparer.start({ repo, task: 'Retain only generated output', assignment: 'fixed' })
    try {
      const done = (await comparer.wait(started.runId))!
      expect(done.candidates.map(candidate => path.dirname(candidate.dir!))).toEqual([store.copies(started.runId), store.copies(started.runId)])
      expect(path.dirname(path.dirname(path.dirname(done.candidates[0]!.dir!)))).toBe(path.resolve(custom))
      await comparer.choose(done.runId, 'B')
      const warm = path.join(store.warmDeps(started.runId), 'generated-cache'), scratch = path.join(store.workspace(started.runId), 'scratch')
      await mkdir(warm, { recursive: true }); await mkdir(scratch, { recursive: true })
      await writeFile(path.join(warm, 'cache.bin'), Buffer.alloc(2048, 1)); await writeFile(path.join(scratch, 'draft.txt'), 'generated workspace')

      day = Date.now()
      const fresh = await retention.scan()
      expect(fresh.items).toEqual([])
      day += 91 * 86_400_000
      const expired = await retention.scan()
      const item = expired.items.find(entry => entry.runId === started.runId)!
      expect(item).toMatchObject({ runId: started.runId, ageDays: 91, copyBytes: expect.any(Number), cacheBytes: expect.any(Number) })
      expect(item.copyBytes).toBeGreaterThan(0); expect(item.cacheBytes).toBeGreaterThan(0)
      expect(item.labels.sort()).toEqual(['A', 'B'])

      const stale = await retention.cleanup([{ runId: started.runId, token: '0'.repeat(64) }])
      expect(stale.cleaned).toEqual([]); expect(stale.failed[0]?.runId).toBe(started.runId)
      expect(done.candidates.every(candidate => existsSync(candidate.dir!))).toBe(true)

      // A new cache directory changes the reviewed identity, so cleanup refuses and keeps everything.
      await rm(warm, { recursive: true, force: true }); await mkdir(warm)
      await writeFile(path.join(warm, 'cache.bin'), Buffer.alloc(2048, 2))
      await writeFile(path.join(warm, 'new-entry.bin'), Buffer.alloc(16, 3))
      const moved = await retention.cleanup([{ runId: started.runId, token: item.token }])
      expect(moved.cleaned).toEqual([]); expect(moved.failed[0]?.error).toMatch(/清单或副本已变化/)
      expect(done.candidates.every(candidate => existsSync(candidate.dir!))).toBe(true)

      const reviewed = (await retention.scan()).items.find(entry => entry.runId === started.runId)!
      const cleaned = await retention.cleanup([{ runId: started.runId, token: reviewed.token }])
      expect(cleaned.failed).toEqual([])
      expect(cleaned.cleaned).toEqual([{ runId: started.runId, ok: true, bytes: reviewed.bytes }])
      expect(cleaned.scan?.items.find(entry => entry.runId === started.runId)).toBeUndefined()
      expect(done.candidates.every(candidate => !existsSync(candidate.dir!))).toBe(true)
      expect(existsSync(warm)).toBe(false); expect(existsSync(scratch)).toBe(false)
      const kept = (await store.load(started.runId))!
      expect(kept.copiesReleasedAt).toEqual(expect.any(Number))
      expect(kept.state).toBe('revealed')
      expect(kept.candidates.map(candidate => candidate.patch)).toEqual(done.candidates.map(candidate => candidate.patch))
    } finally { await comparer.dispose() }
  }, 240_000)
})
