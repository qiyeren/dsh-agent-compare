import { vi, afterEach, describe, expect, it } from 'vitest'
import os from 'node:os'
import path from 'node:path'
import { RunStore } from '../src/core/index.ts'
import { storeHome } from '../src/host/index.ts'

// The panel shows the root the store actually uses. These checks pin the
// documented order: profile `home`, then AGENT_COMPARE_HOME, then the default.
const original = process.env.AGENT_COMPARE_HOME
afterEach(() => {
  if (original === undefined) delete process.env.AGENT_COMPARE_HOME
  else process.env.AGENT_COMPARE_HOME = original
})

describe('the copy root the panel reports', () => {
  it('prefers the configured home over the environment and the default', () => {
    const configured = path.join(os.tmpdir(), 'compare-configured')
    process.env.AGENT_COMPARE_HOME = path.join(os.tmpdir(), 'compare-from-env')
    expect(storeHome({ home: configured })).toBe(configured)
    expect(storeHome({})).toBe(process.env.AGENT_COMPARE_HOME)
    delete process.env.AGENT_COMPARE_HOME
    expect(storeHome({})).toBe(path.join(os.homedir(), '.dsh', 'agent-compare'))
  })

  it('resolves the reported home the same way the store does', () => {
    const configured = path.join(os.tmpdir(), 'compare-root')
    const store = new RunStore(storeHome({ home: configured }))
    expect(store.home).toBe(path.resolve(configured))
    // Copies live under the reported root, not under a default that ignores it.
    expect(store.copies('0badf00d')).toBe(path.join(store.home, 'w', '0badf00d'))
  })
})

import { mkdtemp, mkdir, realpath, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { HomeSettings } from '../src/host/home-settings.ts'

describe('copy location preference', () => {
  async function fixture() {
    const root = await mkdtemp(path.join(await realpath(os.tmpdir()), 'ac-home-'))
    const [base, project, next] = ['base', 'project', 'new location'].map(p => path.join(root, p)) as [string, string, string]
    await Promise.all([base, project, next].map(p => mkdir(p)))
    return { root, base, project, next, locations: new HomeSettings(base, false), signal: new AbortController().signal }
  }
  it('defers activation, keeps previous history and lets a known directory be selected again', async () => {
    const { root, base, project, next, locations, signal } = await fixture()
    try {
      const active = await locations.startup()
      expect(active.home).toBe(base)
      const saved = await locations.save(next, '', project, signal)
      expect(active.home).toBe(base)
      expect((await new HomeSettings(base, false).startup()).home).toBe(next)
      await writeFile(path.join(next, 'keep'), 'original')
      await expect(locations.save('', '', project, signal)).rejects.toThrow(/变化/)
      const reset = await locations.save('', saved.revision, project, signal)
      expect((await locations.startup()).home).toBe(base)
      await locations.save(next, reset.revision, project, signal)
      expect((await locations.startup()).home).toBe(next)
      expect(await readFile(path.join(next, 'keep'), 'utf8')).toBe('original')
      await rename(next, next + '-offline')
      expect(await locations.startup()).toEqual({ home: base, fallback: true })
      await mkdir(next)
      expect((await locations.startup()).fallback).toBe(true)
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  it('keeps recovery on the active root even when work starts after saving a new location', async () => {
    const { root, base, project, next, locations, signal } = await fixture()
    const list = vi.spyOn(RunStore.prototype, 'list')
    try {
      for (const run of [
        { state: 'running', candidates: [] }, { state: 'adopting', candidates: [] },
        { state: 'recovery', candidates: [] }, { state: 'judging', candidates: [{ stage: 'ready', preview: {} }] },
        { state: 'revealed', candidates: [{ stage: 'failed', stopUnconfirmed: true }] },
        { state: 'adopted', candidates: [], adoption: { state: 'reverting' } },
      ]) {
        list.mockResolvedValue([run] as unknown as Awaited<ReturnType<RunStore['list']>>)
        await expect(locations.save(next, '', project, signal, base)).rejects.toThrow(/恢复/)
      }
      list.mockResolvedValue([])
      await locations.save(next, '', project, signal, base)
      list.mockResolvedValueOnce([{ state: 'recovery', candidates: [] }] as unknown as Awaited<ReturnType<RunStore['list']>>)
      expect(await locations.startup()).toEqual({home:base, fallback:false, deferred:true})
      expect((await locations.startup()).home).toBe(next)
    } finally { list.mockRestore(); await rm(root, {recursive:true, force:true}) }
  })
  it('refuses ambiguous, linked, protected, occupied or stale targets without editing any files there', async () => {
    const { root, base, project, next, locations, signal } = await fixture()
    try {
      const link = path.join(root, 'link')
      await symlink(next, link, process.platform === 'win32' ? 'junction' : 'dir')
      await mkdir(path.join(project, 'child'))
      const nested = path.join(root, 'other', 'empty')
      await mkdir(nested, { recursive: true })
      await writeFile(path.join(root, 'other', '.git'), 'gitdir: elsewhere')
      await expect(locations.save(nested, '', project, signal)).rejects.toThrow(/独立目录/)
      await writeFile(path.join(next, 'existing'), 'original')
      for (const target of [null, false, 2, '..', 'relative', '//other/volume', ' ', root, project, os.homedir(), path.parse(next).root,
        path.join(project,'child'), path.join(root,'missing'), link, next, next + '/..', next + '\0']) {
        await expect(locations.save(target, '', project, signal)).rejects.toThrow()
      }
      expect(await readFile(path.join(next, 'existing'), 'utf8')).toBe('original')
      await expect(locations.save('', '', project, AbortSignal.abort())).rejects.toThrow()
      expect((await locations.get()).revision).toBe('')
      const managed = new HomeSettings(base, true)
      await expect(managed.save('', '', project, signal)).rejects.toThrow(/配置/)
      expect((await managed.get()).fixed).toBe(true)
      await writeFile(path.join(base, 'location-v1.json'), 'invalid')
      expect((await locations.startup()).fallback).toBe(true)
      expect(await locations.get()).toMatchObject({fixed:true, unreadable:path.join(base,'location-v1.json')})
      await expect(locations.save('', '', project, signal)).rejects.toThrow()
      expect(await readFile(path.join(base, 'location-v1.json'), 'utf8')).toBe('invalid')
    } finally { await rm(root, { recursive: true, force: true }) }
  })
})
