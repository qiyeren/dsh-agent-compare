import type { ModelItem, Setup } from './model.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function optionalText(value: unknown): boolean {
  return value === undefined || typeof value === 'string'
}

function stringList(value: unknown): boolean {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

export function setupResponse(value: unknown): Setup {
  const setup = value as Setup | undefined
  if (!isRecord(setup) || !isRecord(setup.current) ||
    !optionalText(setup.current.provider) || !optionalText(setup.current.model) ||
    !optionalText(setup.dshVersion) || !Number.isFinite(setup.generationMinutes)) {
    throw new Error("宿主返回的模型与项目信息不完整。")
  }
  const { capabilities, project } = setup
  if (capabilities !== undefined && (!isRecord(capabilities) || typeof capabilities.ok !== 'boolean' ||
    !stringList(capabilities.missing) || !stringList(capabilities.warnings))) {
    throw new Error("宿主返回的模型与项目信息不完整。")
  }
  if (project !== undefined && (!isRecord(project) || typeof project.path !== 'string' ||
    typeof project.supported !== 'boolean' || !optionalText(project.reason) ||
    !optionalText(project.warning) || !optionalText(project.packageNote) ||
    (project.runtimeInstall !== undefined && (!isRecord(project.runtimeInstall) || typeof project.runtimeInstall.version !== 'string' || typeof project.runtimeInstall.path !== 'string')) || !optionalText(project.runtimeVersion))) {
    throw new Error("宿主返回的模型与项目信息不完整。")
  }
  return setup
}

export function modelListResponse(value: unknown): ModelItem[] {
  if (!isRecord(value) || !Array.isArray(value.models)) throw new Error("宿主返回的模型列表不完整。")
  return value.models.map((model: unknown) => {
    if (!isRecord(model) || typeof model.provider !== 'string' || !model.provider.trim() ||
      typeof model.id !== 'string' || !model.id.trim()) throw new Error("宿主返回的模型列表不完整。")
    return {
      provider: model.provider,
      id: model.id,
      providerName: typeof model.providerName === 'string' && model.providerName.trim() ? model.providerName : model.provider,
      name: typeof model.name === 'string' && model.name.trim() ? model.name : model.id,
    }
  })
}
