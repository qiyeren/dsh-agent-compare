import { describe, expect, it } from 'vitest'
import { Script } from 'node:vm'
import { buildDifferenceMap, buildEvidence, buildLedger, createSharePack, recipeFromRun, renderSharePackHtml, sanitizeShareText, type WorkbenchRun } from '../src/core/decision-workbench.ts'

const candidate = (label: string, files: string[], outcome = 'passed', extra: Record<string, unknown> = {}) => ({ label, stage: 'ready', touchedFiles: files, route: { provider: 'deepseek', model: 'demo' }, checks: [{ name: 'unit', outcome, durationMs: 12 }, { name: 'browser', outcome: 'passed', durationMs: 20, steps: [{ label: 'open', ok: outcome === 'passed' }, { label: 'click', ok: true }] }], summary: 'done', ...extra })
const run = (overrides: Record<string, unknown> = {}): WorkbenchRun => ({ runId: '0a1b2c3d', task: '保留设置并改进对比度', createdAt: 100, updatedAt: 200, state: 'revealed', mode: 'same-model', choice: { pick: 'A' }, candidates: [candidate('A', ['src/a.ts', 'src/shared.ts']), candidate('B', ['src/a.ts', 'src/shared.ts'])], budget: { generationMs: 1800000, tokenBudget: 50000 }, acceptance: { checks: ['unit', 'browser'] }, ...overrides })

describe('acceptance evidence matrix', () => {
  it('covers every version with the same checks and never treats skipped or missing as passed', () => {
    const matrix = buildEvidence(run({ candidates: [candidate('A', []), candidate('B', [], 'skipped'), { label: 'C', stage: 'running', timings: {} }] }))
    expect(matrix.checks).toEqual(['unit', 'browser'])
    expect(matrix.rows.map(row => row.label)).toEqual(['A', 'B', 'C'])
    expect(matrix.rows[0]!.cells.find(cell => cell.name === 'browser')?.steps).toEqual({ passed: 2, total: 2 })
    expect(matrix.rows[1]!.cells.find(cell => cell.name === 'unit')?.outcome).toBe('unknown')
    expect(matrix.rows[2]!.cells.every(cell => cell.outcome === 'unknown')).toBe(true)
  })
})

describe('difference map', () => {
  it('groups versions with close file sets and separates overlapping from shared files', () => {
    const map = buildDifferenceMap(run({ candidates: [candidate('A', ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/e.ts']), candidate('B', ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts']), { ...candidate('C', ['docs/readme.md'], 'failed'), stage: 'failed' }] }))
    expect(map.groups).toContainEqual({ labels: ['A', 'B'], basis: 'shared-files:jaccard>=0.60' })
    expect(map.sharedFiles).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts'])
    expect(map.differingFiles).toContainEqual({ path: 'src/e.ts', labels: ['A'] })
  })
  it('distinguishes unanimous checks from real disagreements and ignores unknown-only rows', () => {
    const map = buildDifferenceMap(run({ acceptance: { checks: ['unit', 'browser', 'lint'] }, candidates: [{ ...candidate('A', ['x']), checks: [{ name: 'unit', outcome: 'passed' }, { name: 'browser', outcome: 'passed' }, { name: 'lint', outcome: 'skipped' }] }, { ...candidate('B', ['x']), checks: [{ name: 'unit', outcome: 'passed' }, { name: 'browser', outcome: 'failed' }] }] }))
    expect(map.agreements).toEqual([{ name: 'unit', outcome: 'passed' }])
    expect(map.disagreements).toEqual([{ name: 'browser', values: [{ label: 'A', outcome: 'passed' }, { label: 'B', outcome: 'failed' }] }])
  })
})

describe('local selection ledger', () => {
  it('marks small samples uncertain and only sums reported tokens', () => {
    const unknown = candidate('B', ['x'], 'passed', { usage: { kind: 'unknown', reason: 'none' } })
    const known = candidate('A', ['x'], 'passed', { usage: { kind: 'reported', totalTokens: 120 } })
    const ledger = buildLedger([run({ candidates: [known, unknown] }), run({ runId: '11111111', choice: { pick: 'A' }, adoption: { state: 'reverted', label: 'A' }, candidates: [candidate('A', ['x'], 'failed', { error: { message: 'failed' } }), candidate('B', ['y'])] }), run({ runId: '22222222', adoption: { state: 'reverted', label: 'A' } })])
    expect(ledger.sample).toEqual({ runs: 3, decided: 3, adopted: 0, unknownUsage: 5 })
    expect(ledger.confidence).toBe('low')
    expect(ledger.totals.reportedTokens).toBe(120)
    expect(ledger.totals.durationMs).toBe(300)
    expect(ledger.totals.workerFailures).toBe(1)
    expect(ledger.totals.rework).toBe(2)
    expect(ledger.byRoute.find(row => row.route === 'deepseek/demo')?.offered).toBe(6)
  })
})

describe('recipe from run', () => {
  it('stores reproducible settings without paths, session ids, credentials or outputs', () => {
    const recipe = recipeFromRun(run({ sessionId: 'secret-session', baseline: { repoRoot: 'C:/private/repo' }, candidates: [candidate('A', ['x'], 'passed', { summary: 'private answer', usage: { kind: 'reported', totalTokens: 9 } }), candidate('B', ['y'])] }), '我的配方', 42)
    expect(recipe).toEqual({ version: 1, id: '0a1b2c3d', name: '我的配方', createdAt: 42, task: '保留设置并改进对比度', mode: 'same-model', versions: 2, generationMs: 1800000, tokenBudget: 50000, routes: [{ provider: 'deepseek', model: 'demo' }], acceptanceChecks: ['unit', 'browser'] })
    expect(JSON.stringify(recipe)).not.toMatch(/private|secret|answer|repoRoot/)
  })
  it('also reads the native acceptance object shape when saving a recipe from a raw run', () => {
    const raw = { ...run(), acceptance: { checks: { commands: [{ name: 'npm test' }, { name: 'build' }], browser: { steps: [] } } } }
    expect(recipeFromRun(raw as never, '原生验收', 42).acceptanceChecks).toEqual(['npm test', 'build', 'browser'])
  })
})

describe('share pack privacy and offline review', () => {
  it('redacts local paths, private previews, bearer tokens and API keys', () => {
    const dirty = 'Use C:\\Users\\alice\\Project\\file.ts or /home/alice/private/app.ts; preview http://127.0.0.1:5173/app?token=abc and file:///C:/secret.txt; Authorization: Bearer token-value-123456; OPENAI_API_KEY=sk-abcdefgh12345 and password=hunter2'
    const clean = sanitizeShareText(dirty)
    expect(clean).not.toMatch(/alice|token-value|sk-abcdef|hunter2|127\.0\.0\.1|file:/i)
    expect(clean).toContain('[本地路径]')
    expect(clean).toContain('[已脱敏]')
    expect(clean).toContain('[本地预览已移除]')
    expect(sanitizeShareText('src/App.tsx and https://example.com/docs')).toBe('src/App.tsx and https://example.com/docs')
  })
  it('renumbers candidates and strips raw identity-bearing fields from the pack', () => {
    const dirty = run({ sessionId: 'session-secret', baseline: { repoRoot: 'D:/private/repo' }, task: 'Fix C:\\Users\\me\\secret-project please', candidates: [candidate('A', ['C:/private/repo/src/App.tsx'], 'passed', { summary: 'The Bold style at http://localhost:9999/x uses Bearer abcdef123456', reply: '<script>alert(1)</script>' }), candidate('B', ['src/B.tsx'], 'skipped', { summary: 'safe' })] })
    const pack = createSharePack(dirty, { exportedAt: 1234 })
    const json = JSON.stringify(pack)
    expect(pack.candidates.map(item => item.id)).toEqual(['方案1', '方案2'])
    expect(json).not.toContain('session-secret'); expect(json).not.toContain('private/repo'); expect(json).not.toContain('abcdef123456'); expect(json).not.toContain('localhost:9999'); expect(json).not.toContain('me/secret-project')
    expect(pack.candidates[0]!.reply).toContain('<script>')
    expect(renderSharePackHtml(pack)).not.toContain('<script>alert(1)</script>')
    expect(pack.candidates[1]!.checks.find(check => check.name === 'unit')?.outcome).toBe('unknown')
  })
  it('renders a self-contained escaped review page with local pairwise inputs and export', () => {
    const pack = createSharePack(run({ task: 'Review <b>this</b>', candidates: [candidate('A', ['src/a.ts'], 'passed', { reply: '<img src=x onerror=alert(1)>' }), candidate('B', ['src/b.ts'], 'failed', { reply: 'plain' })] }), { exportedAt: 1234 })
    const html = renderSharePackHtml(pack)
    expect(html).toContain('<!doctype html>')
    expect(html).not.toContain('<img src=x')
    expect(html).not.toContain('Review <b>this</b>')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).toContain('方案1 对 方案2')
    expect(html).toContain('localStorage.setItem')
    expect(html).toContain('blind-review.json')
    const script = html.match(/<script>([\s\S]*)<\/script>/)?.[1]
    expect(script).toContain('form.querySelectorAll("input[type=radio]")')
    expect(() => new Script(script!)).not.toThrow()
    expect(html).not.toMatch(/src=["']https?:|href=["']https?:|fetch\(|XMLHttpRequest/i)
  })
})
