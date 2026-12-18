import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { COPY_MIGRATION_FILE, hasCommittedCopyMigration, migrateCopyRoot, remapRunRecord } from '../src/core/copy-migrate.ts'
import { addOwnedWorktree, git, ownedCopyTree, ownedWorktreeAdmin } from '../src/core/git.ts'
import { RunStore } from '../src/core/run-store.ts'
import { CopyRootSettings } from '../src/host/copy-settings.ts'
import { fixtureRecord } from './record-fixture.ts'
import { tmp } from './fixture.ts'

const OWNER_A = 'a'.repeat(24), OWNER_B = 'b'.repeat(24)
const RUN_ID = '0a1b2c3d'

async function sourceRepo(repo: string): Promise<{ repo: string; head: string }> {
  await git(repo, ['init', '-q', '-b', 'main'])
  await git(repo, ['config', 'user.name', 'Fixture'])
  await git(repo, ['config', 'user.email', 'fixture@example.invalid'])
  await writeFile(path.join(repo, 'page.txt'), 'original\n')
  await git(repo, ['add', '.'])
  await git(repo, ['commit', '-qm', 'Initial page'])
  return { repo, head: (await git(repo, ['rev-parse', 'HEAD'])).trim() }
}

async function populate(home: string, from: string, seed = true) {
  if (seed) {
    const seeded = new CopyRootSettings(home, from)
    expect(await seeded.startup(home)).toEqual({ root: path.resolve(from), fallback: false })
  }
  // Real comparisons keep the main repository under ws/<runId>, beside d and
  // w. Git worktree administration therefore moves together with that repo.
  const repo = path.join(from, 'ws', RUN_ID)
  await mkdir(repo, { recursive: true })
  const { head } = await sourceRepo(repo)
  const record = fixtureRecord(RUN_ID)
  record.task = `Migration stays independent from ${from}`
  const store = new RunStore(home, from)
  const owners = new Map<string, { runId: string; label: string; token: string }>()
  for (const candidate of record.candidates) {
    const label = candidate.label
    const token = label === 'A' ? OWNER_A : OWNER_B
    const dir = path.join(from, 'w', RUN_ID, label)
    candidate.dir = dir
    candidate.ownerToken = token
    candidate.patchFile = path.join(home, 'a', RUN_ID, `${label}.patch`)
    await mkdir(path.dirname(candidate.patchFile), { recursive: true })
    await writeFile(candidate.patchFile, `patch ${label}\n`)
    const owner = { runId: RUN_ID, label, token }
    owners.set(label, owner)
    await addOwnedWorktree(repo, dir, head, owner)
    await writeFile(path.join(dir, 'page.txt'), `candidate ${label}\n`)
  }
  await mkdir(path.join(from, 'd', RUN_ID, 'node_modules', 'cached-package'), { recursive: true })
  await writeFile(path.join(from, 'd', RUN_ID, 'node_modules', 'cached-package', 'index.js'), 'module.exports = 42\n')
  await mkdir(path.join(from, 'ws', RUN_ID), { recursive: true })
  await writeFile(path.join(from, 'ws', RUN_ID, 'private.txt'), 'workspace state\n')
  await store.save(record)
  return { repo, head, owners, before: (await store.load(RUN_ID))! }
}

async function switchPending(home: string, seeded: string, target: string): Promise<void> {
  const first = new CopyRootSettings(home, seeded)
  await first.startup(home)
  const saved = await first.save({ revision: first.describe().revision, root: target }, new AbortController().signal)
  expect(saved).toMatchObject({ root: path.resolve(seeded), configuredRoot: target ? path.resolve(target) : path.resolve(home), restartRequired: true })
}

describe('automatic generated-copy migration', () => {
  it('moves copies, dependency caches and private workspaces, rewrites records and repairs Git links without touching artifacts', async () => {
    const home = await tmp('ac-migrate-home'), from = await tmp('ac-migrate-from'), to = await tmp('ac-migrate-to')
    const { repo, owners, before } = await populate(home, from)
    await switchPending(home, from, to)

    const settings = new CopyRootSettings(home, from)
    const started = await settings.startup(home)
    expect(started).toEqual({ root: path.resolve(to), fallback: false })
    expect(settings.describe()).toMatchObject({ root: path.resolve(to), configuredRoot: path.resolve(to), fallback: false, restartRequired: false })
    expect(await settings.ownedRoots()).toEqual(expect.arrayContaining([path.resolve(home), path.resolve(from), path.resolve(to)]))

    for (const name of ['w', 'd', 'ws']) expect(existsSync(path.join(from, name))).toBe(false)
    expect(existsSync(path.join(to, COPY_MIGRATION_FILE))).toBe(false)
    expect(await readFile(path.join(to, 'd', RUN_ID, 'node_modules', 'cached-package', 'index.js'), 'utf8')).toBe('module.exports = 42\n')
    expect(await readFile(path.join(to, 'ws', RUN_ID, 'private.txt'), 'utf8')).toBe('workspace state\n')

    const migrated = (await new RunStore(home, to).load(RUN_ID))!
    expect(migrated.rev).toBe(before.rev + 1)
    expect(migrated.task).toBe(before.task)
    const migratedRepo = path.join(to, 'ws', RUN_ID)
    for (const [index, candidate] of migrated.candidates.entries()) {
      const original = before.candidates[index]!
      const owner = owners.get(candidate.label)!
      expect(candidate.dir).toBe(path.join(to, 'w', RUN_ID, candidate.label))
      expect(await readFile(path.join(candidate.dir!, 'page.txt'), 'utf8')).toBe(`candidate ${candidate.label}\n`)
      expect(candidate.patchFile).toBe(original.patchFile)
      expect(existsSync(candidate.patchFile!)).toBe(true)
      await ownedWorktreeAdmin(migratedRepo, candidate.dir!, owner)
      expect(await ownedCopyTree(candidate.dir!, { repo: migratedRepo, owner })).toMatch(/^[0-9a-f]{40}$/)
      expect((await git(candidate.dir!, ['status', '--porcelain'])).trim()).toMatch(/^M\s+page\.txt$/)
    }

    // Another full lifetime finds no pending transaction and leaves the record alone.
    const again = new CopyRootSettings(home, from)
    expect(await again.startup(home)).toEqual({ root: path.resolve(to), fallback: false })
    expect((await new RunStore(home, to).load(RUN_ID))!.rev).toBe(migrated.rev)
  })

  it('resumes after the durable commit marker without copying or remapping twice', async () => {
    const home = await tmp('ac-migrate-resume-home'), from = await tmp('ac-migrate-resume-from'), to = await tmp('ac-migrate-resume-to')
    const { before } = await populate(home, from)
    await switchPending(home, from, to)

    await expect(migrateCopyRoot({ from, to, home, activate: async () => { throw new Error('simulated switch interruption') } })).rejects.toThrow('simulated switch interruption')
    expect(await hasCommittedCopyMigration(to)).toBe(true)
    expect(existsSync(path.join(from, 'w'))).toBe(true)
    const committed = (await new RunStore(home, to).load(RUN_ID))!
    expect(committed.rev).toBe(before.rev + 1)
    expect(committed.candidates.every(candidate => candidate.dir!.startsWith(to))).toBe(true)
    // Simulate losing the old volume before the resumed cleanup ran. Repair
    // must locate the new admin from the already-committed copy alone.
    for (const name of ['w', 'd', 'ws']) await rm(path.join(from, name), { recursive: true, force: true })

    const settings = new CopyRootSettings(home, from)
    expect(await settings.startup(home)).toEqual({ root: path.resolve(to), fallback: false })
    expect(settings.describe()).toMatchObject({ restartRequired: false, fallback: false })
    expect(await hasCommittedCopyMigration(to)).toBe(false)
    expect(existsSync(path.join(from, 'w'))).toBe(false)
    expect((await new RunStore(home, to).load(RUN_ID))!.rev).toBe(committed.rev)
  })

  it('keeps the old root usable after a pre-commit failure and moves everything on the next startup', async () => {
    const home = await tmp('ac-migrate-retry-home'), from = await tmp('ac-migrate-retry-from'), to = await tmp('ac-migrate-retry-to')
    const { repo, owners, before } = await populate(home, from)
    await switchPending(home, from, to)
    // A malformed generated entry makes the copy fail before any commit marker exists.
    await rename(path.join(from, 'd'), path.join(from, 'd.complete'))
    await writeFile(path.join(from, 'd'), 'blocked\n')

    const failed = new CopyRootSettings(home, from)
    const fallback = await failed.startup(home)
    expect(fallback).toMatchObject({ root: path.resolve(from), fallback: false })
    expect(fallback.migrationWarning).toContain('副本自动迁移未完成')
    expect(failed.describe()).toMatchObject({ root: path.resolve(from), configuredRoot: path.resolve(to), restartRequired: true })
    expect(await hasCommittedCopyMigration(to)).toBe(false)
    expect(existsSync(path.join(to, 'w'))).toBe(false)
    expect(existsSync(path.join(to, '.agentcompare-migrating'))).toBe(false)
    expect((await new RunStore(home, from).load(RUN_ID))!.rev).toBe(before.rev)
    for (const candidate of before.candidates) await ownedWorktreeAdmin(repo, candidate.dir!, owners.get(candidate.label)!)

    await rm(path.join(from, 'd'))
    await rename(path.join(from, 'd.complete'), path.join(from, 'd'))
    const retried = new CopyRootSettings(home, from)
    expect(await retried.startup(home)).toEqual({ root: path.resolve(to), fallback: false })
    expect(await readFile(path.join(to, 'd', RUN_ID, 'node_modules', 'cached-package', 'index.js'), 'utf8')).toBe('module.exports = 42\n')
    expect((await new RunStore(home, to).load(RUN_ID))!.rev).toBe(before.rev + 1)
  })

  it('also migrates a custom root back into the default metadata root', async () => {
    const home = await tmp('ac-migrate-default-home'), custom = await tmp('ac-migrate-default-custom')
    await populate(home, custom)
    await switchPending(home, custom, '')
    const settings = new CopyRootSettings(home, custom)
    expect(await settings.startup(home)).toEqual({ root: path.resolve(home), fallback: false })
    expect(settings.describe()).toMatchObject({ root: path.resolve(home), configuredRoot: path.resolve(home), restartRequired: false })
    expect(existsSync(path.join(custom, 'w'))).toBe(false)
    expect((await new RunStore(home, home).load(RUN_ID))!.candidates[0]!.dir).toBe(path.join(home, 'w', RUN_ID, 'A'))
    expect(await readFile(path.join(home, 'ws', RUN_ID, 'private.txt'), 'utf8')).toBe('workspace state\n')
  })

  it('adopts data left in the default root by an earlier release that switched roots without migration', async () => {
    const home = await tmp('ac-migrate-legacy-home'), to = await tmp('ac-migrate-legacy-to')
    // The previous release already persisted and activated the custom target,
    // but its old settings schema has no pending migration field.
    const previous = new CopyRootSettings(home, to)
    expect(await previous.startup(home)).toEqual({ root: path.resolve(to), fallback: false })
    const { before } = await populate(home, home, false)

    const upgraded = new CopyRootSettings(home, to)
    expect(await upgraded.startup(home)).toEqual({ root: path.resolve(to), fallback: false })
    expect(upgraded.describe()).toMatchObject({ root: path.resolve(to), configuredRoot: path.resolve(to), restartRequired: false })
    expect(await hasCommittedCopyMigration(to)).toBe(false)
    expect(existsSync(path.join(home, 'w'))).toBe(false)
    expect(existsSync(path.join(home, 'd'))).toBe(false)
    expect(existsSync(path.join(home, 'ws'))).toBe(false)
    const moved = (await new RunStore(home, to).load(RUN_ID))!
    expect(moved.rev).toBe(before.rev + 1)
    for (const [index, candidate] of moved.candidates.entries()) {
      expect(candidate.dir).toBe(path.join(to, 'w', RUN_ID, before.candidates[index]!.label))
      expect(await readFile(path.join(candidate.dir!, 'page.txt'), 'utf8')).toBe(`candidate ${before.candidates[index]!.label}\n`)
    }
  })

  it('never overwrites data already written to a previously activated target', async () => {
    const home = await tmp('ac-migrate-legacy-conflict-home'), to = await tmp('ac-migrate-legacy-conflict-to')
    const previous = new CopyRootSettings(home, to)
    expect(await previous.startup(home)).toEqual({ root: path.resolve(to), fallback: false })
    await populate(home, home, false)
    await mkdir(path.join(to, 'w'), { recursive: true })
    await writeFile(path.join(to, 'w', 'newer-copy.txt'), 'keep target\n')

    const upgraded = new CopyRootSettings(home, to)
    expect(await upgraded.startup(home)).toEqual({ root: path.resolve(to), fallback: false })
    expect(await readFile(path.join(to, 'w', 'newer-copy.txt'), 'utf8')).toBe('keep target\n')
    expect(existsSync(path.join(home, 'w', RUN_ID))).toBe(true)
    const stored = JSON.parse(await readFile(path.join(home, 'copy-settings-v1.json'), 'utf8'))
    expect(stored.pending).toBeUndefined()
  })

  it('remaps only typed generated paths and leaves the original record untouched', () => {
    const from = path.join(path.sep, 'old-root'), to = path.join(path.sep, 'new-root')
    const record = fixtureRecord(RUN_ID)
    for (const candidate of record.candidates) {
      candidate.dir = path.join(from, 'w', RUN_ID, candidate.label)
      candidate.preview = { cwd: path.join(from, 'ws', RUN_ID) } as never
      candidate.patchFile = path.join(from, 'a', RUN_ID, `${candidate.label}.patch`)
    }
    record.adoption = { rehearsal: { dir: path.join(from, 'w', RUN_ID, 'rehearsal'), reused: false, tree: 'f'.repeat(40) } } as never
    record.baseline.repoRoot = path.join(from, 'ws', RUN_ID)
    record.task = `${from}/w/readme stays text`
    const snapshot = structuredClone(record), next = remapRunRecord(record, from, to)
    expect(record).toEqual(snapshot)
    expect(next.candidates[0]).toMatchObject({ dir: path.join(to, 'w', RUN_ID, 'A'), preview: { cwd: path.join(to, 'ws', RUN_ID) }, patchFile: record.candidates[0]!.patchFile })
    expect(next.adoption?.rehearsal?.dir).toBe(path.join(to, 'w', RUN_ID, 'rehearsal'))
    expect(next.baseline.repoRoot).toBe(path.join(to, 'ws', RUN_ID))
    expect(record.baseline.repoRoot).toBe(path.join(from, 'ws', RUN_ID))
    expect(next.task).toBe(record.task)
    expect(next.candidates[1]!.dir).toBe(path.join(to, 'w', RUN_ID, 'B'))
  })
})
