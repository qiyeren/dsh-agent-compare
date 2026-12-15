import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { RecipeStore, recipeForRun } from '../src/host/recipes.ts'

const temporary: string[] = []
afterEach(async () => { for (const dir of temporary.splice(0)) await rm(dir, { recursive: true, force: true }) })
async function store(): Promise<RecipeStore> { const dir = await mkdtemp(path.join(os.tmpdir(), 'ac-recipes-')); temporary.push(dir); return new RecipeStore(dir) }
const input = { task: '保留设置并改善对比度', mode: 'same-model', versions: 2, generationMs: 1_800_000, tokenBudget: 80000, routes: [{ provider: 'p', model: 'm' }], acceptanceChecks: ['unit', 'browser'], repoRoot: 'C:/private', sessionId: 'secret' }

describe('local comparison recipes', () => {
  it('saves, lists and deletes without persisting paths or session ids', async () => {
    const recipes = await store(); const saved = await recipes.save(input)
    expect(saved.id).toMatch(/^[a-f0-9]+$/)
    expect(saved.routes).toEqual([{ provider: 'p', model: 'm' }]); expect(saved.tokenBudget).toBe(80000)
    expect(await recipes.list()).toHaveLength(1)
    const raw = await readFile(recipes.file, 'utf8'); expect(raw).not.toContain('private'); expect(raw).not.toContain('secret')
    expect(await recipes.remove(saved.id)).toEqual({ removed: true }); expect(await recipes.list()).toEqual([])
  })
  it('updates by id and bounds invalid values', async () => {
    const recipes = await store(); const first = await recipes.save(input)
    const second = await recipes.save({ ...input, id: first.id, name: '更新后的配方' })
    expect(second.id).toBe(first.id); expect(second.createdAt).toBe(first.createdAt); expect(await recipes.list()).toHaveLength(1)
    await expect(recipes.save({ ...input, versions: 7 })).rejects.toThrow('版本数')
    await expect(recipes.save({ ...input, generationMs: 10 })).rejects.toThrow('生成上限')
  })
  it('refuses same-model rerun on a different current model and accepts the original', () => {
    const recipe = { version: 1 as const, id: 'abc', name: 'x', createdAt: 1, ...input }
    expect(recipeForRun(recipe, { provider: 'p', model: 'other' }).blocked).toBeTruthy()
    expect(recipeForRun(recipe, { provider: 'p', model: 'm' }).blocked).toBeUndefined()
  })
  it('requires a complete distinct route count for cross-model recipes', () => {
    const recipe = { version: 1 as const, id: 'abc', name: 'x', createdAt: 1, ...input, mode: 'cross-model' as const }
    expect(recipeForRun(recipe, undefined).blocked).toBeTruthy()
    const complete = { ...recipe, versions: 2, routes: [{ provider: 'p', model: 'a' }, { provider: 'p', model: 'b' }] }
    expect(recipeForRun(complete, undefined).blocked).toBeUndefined()
  })
})
