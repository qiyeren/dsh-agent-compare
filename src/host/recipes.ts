import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import type { RunRecord } from '../core/types.ts'
import type { ComparisonRecipe } from '../core/decision-workbench.ts'

/** A bounded, local-only library of comparison settings. No paths, prompts' attachments, secrets or generated results are stored. */
export class RecipeStore {
  readonly file: string
  constructor(home: string) { this.file = path.join(home, 'recipes.json') }

  async list(): Promise<ComparisonRecipe[]> {
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8')) as unknown
      if (!Array.isArray(parsed)) return []
      return parsed.filter(isRecipe)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
  }

  async save(input: unknown): Promise<ComparisonRecipe> {
    if (input === null || typeof input !== 'object') throw new Error('配方内容无效')
    const raw = input as Record<string, unknown>
    if (typeof raw.task !== 'string' || !raw.task.trim() || raw.task.length > 20_000) throw new Error('配方任务需要在 1 到 20000 个字符之间')
    if (raw.mode !== 'same-model' && raw.mode !== 'cross-model') throw new Error('配方比较方式无效')
    if (!Number.isSafeInteger(raw.versions) || (raw.versions as number) < 2 || (raw.versions as number) > 6) throw new Error('配方版本数需要在 2 到 6 之间')
    if (typeof raw.generationMs !== 'number' || !Number.isFinite(raw.generationMs) || raw.generationMs < 300_000 || raw.generationMs > 7_200_000) throw new Error('配方生成上限无效')
    const routes = Array.isArray(raw.routes) ? raw.routes.slice(0, 6).map(item => {
      if (item === null || typeof item !== 'object') return {}
      const route = item as Record<string, unknown>
      return { ...(typeof route.provider === 'string' ? { provider: route.provider.slice(0, 200) } : {}), ...(typeof route.model === 'string' ? { model: route.model.slice(0, 200) } : {}) }
    }) : []
    const existing = await this.list()
    const now = Date.now()
    const id = /^[a-z0-9-]{1,80}$/.test(String(raw.id ?? '')) ? String(raw.id) : randomBytes(6).toString('hex')
    const previous = existing.find(item => item.id === id)
    const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : (typeof raw.task === 'string' ? raw.task.trim().slice(0, 28) : '比较配方')
    const recipe: ComparisonRecipe = {
      version: 1, id, name, createdAt: previous?.createdAt ?? now,
      task: raw.task.trim(), mode: raw.mode, versions: raw.versions as number,
      routes, generationMs: raw.generationMs,
      ...(typeof raw.tokenBudget === 'number' && Number.isSafeInteger(raw.tokenBudget) && raw.tokenBudget > 0 ? { tokenBudget: raw.tokenBudget } : {}),
      ...(Array.isArray(raw.acceptanceChecks) ? { acceptanceChecks: raw.acceptanceChecks.filter(item => typeof item === 'string').slice(0, 30).map(item => item.slice(0, 120)) } : {}),
      ...(typeof raw.follows === 'string' && /^[0-9a-f]{8}$/.test(raw.follows) ? { follows: raw.follows } : {}),
    }
    const next = [recipe, ...existing.filter(item => item.id !== id)].slice(0, 100)
    await mkdir(path.dirname(this.file), { recursive: true })
    const temporary = this.file + '.' + process.pid + '.tmp'
    await writeFile(temporary, JSON.stringify(next, null, 2), 'utf8')
    await rename(temporary, this.file)
    return recipe
  }

  async remove(id: unknown): Promise<{ removed: boolean }> {
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(id)) throw new Error('配方编号无效')
    const existing = await this.list()
    const next = existing.filter(item => item.id !== id)
    if (next.length === existing.length) return { removed: false }
    await mkdir(path.dirname(this.file), { recursive: true })
    const temporary = this.file + '.' + process.pid + '.tmp'
    await writeFile(temporary, JSON.stringify(next, null, 2), 'utf8')
    await rename(temporary, this.file)
    return { removed: true }
  }
}

function isRecipe(value: unknown): value is ComparisonRecipe {
  if (value === null || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return item.version === 1 && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.task === 'string' && (item.mode === 'same-model' || item.mode === 'cross-model') && typeof item.versions === 'number' && typeof item.generationMs === 'number' && Array.isArray(item.routes)
}

export function recipeForRun(recipe: ComparisonRecipe, current: { provider?: string; model?: string } | undefined): { blocked?: string; start: Record<string, unknown> } {
  const routes = recipe.mode === 'cross-model' ? recipe.routes : recipe.routes.slice(0, 1)
  if (recipe.mode === 'cross-model') {
    if (routes.length !== recipe.versions || routes.some(route => typeof route.model !== 'string' || route.model === '')) return { blocked: '配方缺少完整的跨模型路由，请重新保存配方', start: {} }
  } else {
    const wanted = routes[0]
    if (!wanted?.model || !current?.model || wanted.model !== current.model || (wanted.provider ?? '') !== (current.provider ?? '')) return { blocked: '同模型配方要求当前对话使用保存时的模型。请切回原模型，或重新保存当前模型配方。', start: {} }
  }
  return { start: { task: recipe.task, mode: recipe.mode, versions: recipe.versions, generationMinutes: recipe.generationMs / 60_000, ...(recipe.mode === 'cross-model' ? { models: routes } : {}), ...(recipe.tokenBudget === undefined ? {} : { tokenBudget: recipe.tokenBudget }) } }
}

export function redactErrorMessage(error: unknown): string {
  return String(error instanceof Error ? error.message : error).replace(/(?:[A-Za-z]:\\|\/Users\/|\/home\/)[^\s"']+/g, '[本地路径]').replace(/Bearer\s+\S+/gi, 'Bearer [已脱敏]')
}

export type { RunRecord }
