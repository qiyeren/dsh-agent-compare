import { describe, expect, it } from 'vitest'
import { mkdtemp } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { publicView } from '../src/core/run-view.ts'
import { fixtureRecord } from './record-fixture.ts'
import { EMPTY_HOST_STOP, EMPTY_TOKEN_STOP, MODEL_FAILURE } from '../src/core/text.ts'

describe('salvage offers', () => {
  it.each([
    [EMPTY_TOKEN_STOP, EMPTY_TOKEN_STOP],
    [EMPTY_HOST_STOP, EMPTY_HOST_STOP],
    [MODEL_FAILURE + '\n模型服务返回：ETIMEDOUT identity-canary', MODEL_FAILURE + '服务的原始返回在揭晓后显示。'],
  ])('keeps a known empty result out of salvage despite an existing copy: %s', (message, safe) => {
    const r = fixtureRecord(), c = r.candidates[0]!
    c.stage = message === EMPTY_HOST_STOP ? 'interrupted' : 'failed'
    c.dir = process.cwd()
    c.error = { stage: 'generating', message }
    const projected = publicView(r).candidates[0]!
    expect(projected).toMatchObject({ salvageable: false, failureRetention: 'unchanged', error: { message: safe } })
    expect(projected.error?.message).not.toContain('identity-canary')
    r.revealedAt = 100
    expect(publicView(r).candidates[0]).toMatchObject({ salvageable: false, failureRetention: 'unchanged', error: { message } })
  })
  it('requires a stopped process, an owner and an unreleased copy before offering salvage', () => {
    const r = fixtureRecord(), c = r.candidates[0]!
    c.stage = 'failed'; c.dir = process.cwd()
    c.error = { stage: 'sealing', message: 'ENOSPC\nAgent 的说明：没有改动任何文件' }
    delete c.candidateCommit
    const read = () => publicView(r).candidates[0]!
    expect(read()).toMatchObject({ salvageable: true, error: { message: expect.stringContaining('磁盘空间') } })
    expect(read().failureRetention).toBeUndefined()
    c.stopUnconfirmed = true
    expect(read()).toMatchObject({ salvageable: false, failureRetention: 'stop-unconfirmed' })
    delete c.stopUnconfirmed
    r.copiesReleasedAt = 100
    expect(read().salvageable).toBe(false)
    delete r.copiesReleasedAt
    delete c.ownerToken
    expect(read().salvageable).toBe(false)
  })
  it('reports sealed file changes separately from the availability of a verification retry', () => {
    const r = fixtureRecord(), c = r.candidates[0]!
    c.stage = 'failed'; c.dir = process.cwd()
    c.error = { stage: 'installing', message: 'failed to install' }
    r.revealedAt = 100; r.state = 'revealed'
    expect(publicView(r).candidates[0]).toMatchObject({ failureRetention: 'sealed', canRetryVerification: false, salvageable: false })
    delete c.patchSha256
    expect(publicView(r).candidates[0]?.failureRetention).toBeUndefined()
  })
  it('offers to verify written work only when the copy may hold some', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'ac-salvage-'))
    const record = fixtureRecord()
    const fail = (message: string, stage: 'generating' | 'sealing') => ({ ...record.candidates[0]!, dir, stage: 'failed' as const, error: { stage, message } })
    record.candidates = [fail('Agent 没有改动任何文件。', 'sealing'), fail('超出生成时间预算（30 分钟），已停止这个候选', 'generating')]
    const view = publicView(record)
    expect(view.candidates.map(c => c.salvageable)).toEqual([false, true])
    record.candidates = [fail('超出生成时间预算（30 分钟）时还没有改动任何文件。', 'sealing'), fail('副本内容与封存的版本不一致', 'sealing')]
    expect(publicView(record).candidates.map(c => c.salvageable)).toEqual([false, true])
    // A model service that kept failing wrote nothing; there is nothing to verify.
    record.candidates = [fail(`${MODEL_FAILURE}\n模型服务返回：SERVER · 500`, 'generating'), fail('超出生成时间预算（30 分钟），已停止这个候选', 'generating')]
    expect(publicView(record).candidates.map(c => c.salvageable)).toEqual([false, true])
  })
})
