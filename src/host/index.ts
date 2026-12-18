import { HomeSettings } from './home-settings.ts'
import { CopyRootSettings, DEFAULT_COPY_ROOT } from './copy-settings.ts'
import { CopyRetention } from './copy-retention.ts'
/**
 * DeepSeek Harness Host half of AgentCompare.
 *
 * - Each candidate runs in its own DSH session created with `ctx.agents.create`
 *   whose session `cwd` is the candidate's private copy. DSH's sandbox takes a
 *   session's requested write boundary from that `cwd` ("own-root"); its
 *   actual enforcement includes the host's platform limitations. When the host has no
 *   agent factory, the `ctx.subagents` child path is used instead
 *   ("shared-root": copies inside the repository, escapes detected afterwards).
 * - Model-facing tools: `agent_compare_start`, `agent_compare_status`.
 * - Client API: POST /agent-compare/api/<method>, fenced like every first-party route.
 *
 * Interfaces are checked against the shipped 0.2.1-rc.5 sources; anything this
 * file cannot obtain is reported as unknown rather than guessed.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import manifest from '../../package.json' with { type: 'json' }
import {
  Comparer, ChoiceChangedError, publicView, RunStore, RecordUnavailableError, defaultHome, createExampleRepo, exampleTask, DEFAULT_GENERATION_MS, CANDIDATE_LABELS, MAX_CANDIDATES, MIN_CANDIDATES, PICK_REASONS,
  type PickReason, type AgentRoute, type AgentRunner, type AgentRunRequest, type AgentRunResult, type CandidateLabel, type RunRecord, type Usage,
} from '../core/index.ts'
import { identitiesShown } from '../core/run-view.ts'
import { sourceMissing } from '../core/copy-resources.ts'
import { EMPTY_TRACE, traceView } from '../core/trace.ts'
import { traceOf } from './trace.ts'
import { commandResultText, parseAbInput } from './conversation.ts'
import { profileProject, type ProjectProfile } from '../core/project.ts'
import { checkEnableGit, enableGit, resolveWorkspace } from '../core/workspace.ts'
import { comparisonPlan, contextRequestOf, defaultPreferences, parseContextSelection, parsePreferences, parseUiSubmission, PreferencesStore, type ComparisonPlan } from './preferences.ts'
import { buildConversationContext, ChangedContextSelectionError, CONTEXT_CHARS, listedEntries, MESSAGE_CHARS, type ConversationContext } from './conversation-context.ts'
import { StepMemory, withComparisonNotes, SESSION_MARK_TEXT, needsSessionMark, type StepDecision, type StepPayload } from './step-memory.ts'
import { historyPage, HistoryQueryError } from './history.ts'
import { observedRoute, selectedRoute } from './routes.ts'
import { createProjectProcess, projectRuntime, type ManagedPnpm, type ProjectSandbox } from './project-process.ts'
import { currentNodeAsset, installNodeRuntime, MANAGED_NODE_VERSION, managedNodeDirectory, managedNodeForCommands, nodeInstallProgress, runtimeAdvice, type RuntimeInstallPlan } from './managed-node.ts'
import { conversationResolver, SessionAccessError, type SessionController } from './session.ts'
import { readComparisonStatus } from './status.ts'
import { synthesizeForCaller } from './synthesis.ts'
import { RecipeStore, recipeForRun } from './recipes.ts'
import { buildEvidence, buildDifferenceMap, buildLedger, recipeFromRun, createSharePack, renderSharePackHtml } from '../core/decision-workbench.ts'
import { withCurrentComparisonState, type ComparisonAssembly } from './current-state.ts'
import { assertComparisonActionRoutes, dispatchComparisonAction } from './action-access.ts'
import { startToolComparison, type StartToolArgs } from './start-tool.ts'
import { hostCapabilities } from './capabilities.ts'
import { HttpError, readBody, routeRejection, type RouteConnection, type RoutePeer } from './request.ts'

export const name = 'agent-compare'
export const version = manifest.version
// webServer/connection are optional: headless and SDK profiles have no Web UI,
// and the tools must still work there.
export const inject = ['tools', 'agents']

export interface Config {
  /** `own-root` (default) or the experimental `shared-root` subagent path. */
  isolation?: 'own-root' | 'shared-root'
  /** Subagent provider for `shared-root`. */
  provider?: string
  /** Per-candidate generation budget in minutes. */
  generationMinutes?: number
  /** Comparisons generating at the same time. */
  maxActiveRuns?: number
  /** Where run records, patches and copies live. */
  home?: string
}

/**
 * Resolve the base location for settings and data. The profile's `home` wins, then the
 * `AGENT_COMPARE_HOME` environment variable, then the saved location if available
 * or `~/.dsh/agent-compare`. The panel shows the active value, so a configured
 * root can be compared with where the copies really are.
 */
export function storeHome(config: { home?: string }): string {
  return config.home ?? defaultHome()
}

const ROUTE = '/agent-compare/api'

// Minimal structural views of the host services this plugin touches.
interface SessionEvent { readonly type: string; readonly data?: any }
interface SessionLike {
  readonly id: string
  readonly header: { readonly cwd?: string; readonly origin?: string; readonly delegationDepth?: number }
  readonly seq: number
  append(type: string, data: unknown): void
  snapshotEvents(from: number): readonly SessionEvent[]
  requestHeader?(): { config?: AgentRoute; adapterDefaults?: { reasoningEffort?: boolean } } | undefined
}
interface AgentLike {
  readonly id?: string
  readonly session: SessionLike
  readonly ctx: { get(name: string): unknown }
  readonly options?: { readonly provider?: string; readonly model?: string; readonly reasoningEffort?: string }
  readonly inbox?: { readonly nextTurn: readonly unknown[]; readonly nextStep: readonly unknown[] }
  followup(message: unknown): void
  /** Model-facing context for the next step; does not wake the agent. */
  inject?(message: unknown): void
  cancel(cause: unknown): void
  whenIdle(): Promise<void>
}
interface AgentHandle { readonly agent: AgentLike; dispose(): Promise<void> }
interface AgentsService { create(options: unknown): Promise<AgentHandle>; list(): AgentLike[] }
interface ChildCtx {
  get(name: string): unknown
  systemPrompt?: { context(spec: { name: string; order?: number; text: string }): void; getContextOrder?(name: string): number }
}
interface PresetService { composedPreset?(ctx: unknown): unknown; composeFrom?(child: unknown, parent: unknown): void }
interface ToolExec { readonly callId?: string; readonly agent?: AgentLike; readonly signal: AbortSignal }
interface ContentBlock { readonly type: string; readonly text?: string }
interface Activation { readonly childId: string; readonly result: Promise<{ output: readonly ContentBlock[]; stopReason: string; diagnostic?: string }>; dispose(): Promise<void> }
interface WebCtx {
  webServer: { register(route: { kind: 'prefix' | 'exact'; path: string; auth: 'required'; handler: (req: IncomingMessage, res: ServerResponse, peer?: RoutePeer) => Promise<void> | void }): () => void }
  connection: RouteConnection
  effect(fn: () => () => void | Promise<void>, label?: string): void
}
interface HostCtx {
  on(name: string, listener: (...args: any[]) => unknown): () => void
  tools: { register(def: unknown): () => void }
  inject(names: string[], cb: (sub: WebCtx) => void): unknown
  get(name: string): unknown
  effect(fn: () => () => void | Promise<void>, label?: string): void
  logger: { info(m: string): void; warn(m: string): void }
}
interface WorkingDirectory { ensure(agent: AgentLike, signal: AbortSignal): Promise<string> }
interface LlmService { listProviders(): Array<{ id: string; name?: string }>; listModels(provider: string): Promise<Array<{ provider: string; id: string; name: string }>> }

const DELEGATION_TEXT = 'You are a delegated candidate agent for AgentCompare: your permission scope was fixed when you were started and cannot be widened from inside this session — operations that require approval are rejected automatically. Work only in your working directory under the host write policy. When the task needs access beyond that scope, do not retry the denied operation; state the limitation in your reply.'

/** A session started by AgentCompare (or any delegated child) must not start another comparison. */
/** Candidates and other delegated agents: they never receive or start the main conversation's comparisons. */
function isDelegated(agent: AgentLike): boolean {
  const header = agent.session.header as SessionLike['header'] | undefined
  return header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0
}

const isUsageEvent = (event: SessionEvent): boolean => event.type === 'assistant/message' || event.type === 'assistant/attempt'

/** One durable event per request attempt. The final stream sample is cumulative, not a delta. */
function attemptUsage(event: SessionEvent): unknown {
  if (event.type === 'assistant/message' && event.data?.usage != null) return event.data.usage
  const stream = event.data?.stream
  return Array.isArray(stream)
    ? stream.findLast(record => record?.type === 'chunk' && record.chunk?.type === 'usage')?.chunk?.usage
    : undefined
}

/** Aggregate only complete provider-reported counters. Cache counters are disjoint input. */
export function usageFromEvents(events: readonly SessionEvent[]): Usage {
  const attempts = events.filter(isUsageEvent)
  const valid = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
  const components = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'] as const
  const usages = attempts.map((e): Record<string, unknown> => {
    const raw = attemptUsage(e)
    const u = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
    const known = components.reduce((n, key) => n + (valid(u[key]) ? u[key] : 0), 0)
    // Reasoning is included in output. Never assume a missing cache bucket is zero.
    const complete = components.every(key => valid(u[key]))
    const consistent = components.every(key => u[key] === undefined || valid(u[key]))
      && (u.reasoningTokens === undefined || (valid(u.reasoningTokens) && valid(u.outputTokens) && u.reasoningTokens <= u.outputTokens))
    const total = u.totalTokens === undefined && complete ? known : u.totalTokens
    const totalTokens = consistent && valid(total) && (complete ? total === known : total >= known) ? total : undefined
    return { ...u, totalTokens }
  })
  const sum: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number; cacheWriteTokens?: number; totalTokens?: number } = {}
  for (const key of [...components, 'totalTokens'] as const) {
    const amounts = usages.map(u => u[key])
    if (!amounts.length || !amounts.every(valid)) continue
    const value = amounts.reduce((total, n) => total + n, 0)
    if (valid(value)) sum[key] = value
  }
  return Object.keys(sum).length ? { kind: 'reported', ...sum } : { kind: 'unknown', reason: 'the session reported no complete valid token counters' }
}

/** Last non-empty assistant message text, as DSH's own subagent result selects it. */
export function finalText(events: readonly SessionEvent[]): string {
  let last: readonly ContentBlock[] | undefined
  for (const e of events) {
    const content = e.type === 'assistant/message' ? (e.data?.message?.content as ContentBlock[] | undefined) : undefined
    if (content !== undefined && content.length > 0) last = content
  }
  return (last ?? []).filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim()
}

/** Observed activity so far: model steps taken, the latest tool call, tokens reported. */
export function progressOf(events: readonly SessionEvent[]): { steps: number; lastAction?: string; tokens?: number } {
  let steps = 0
  let lastAction: string | undefined
  for (const e of events) {
    if (e.type === 'step/start') steps++
    if (e.type === 'tool/call' && typeof e.data?.name === 'string') {
      let target = ''
      try {
        const args = typeof e.data.arguments === 'string' ? JSON.parse(e.data.arguments) : (e.data.arguments ?? {})
        const raw = args.file_path ?? args.path ?? args.pattern ?? args.command ?? ''
        target = String(raw).replace(/^.*[\\/](src[\\/])/, '$1').replace(/\s+/g, ' ').slice(0, 100)
      } catch { /* arguments still streaming or not JSON */ }
      lastAction = target ? `${e.data.name} ${target}` : e.data.name
    }
  }
  const usage = usageFromEvents(events)
  return { steps, ...(lastAction === undefined ? {} : { lastAction }), ...(usage.kind === 'reported' && usage.totalTokens !== undefined ? { tokens: usage.totalTokens } : {}) }
}

/** Map the epoch's last turn ending onto the subagent stop-reason vocabulary. */
export function stopReasonOf(events: readonly SessionEvent[]): string {
  const ends = events.filter((e) => e.type === 'turn/end')
  const kind = ends.at(-1)?.data?.reason?.kind as string | undefined
  if (ends.length === 0) return 'error'
  switch (kind) {
    case 'max-tokens': return 'max-tokens'
    case 'aborted':
    case 'interrupted': return 'aborted'
    case 'error': return 'error'
    case 'blocked': return 'refusal'
    case undefined:
    case 'completed': return 'completed'
    default: return 'error'
  }
}

/**
 * What the model service said when the epoch's last turn ended in an error,
 * after DSH's own retries: the provider's code and message, shortened.
 */
export function turnFailure(events: readonly SessionEvent[]): string | undefined {
  const reason = events.filter((e) => e.type === 'turn/end').at(-1)?.data?.reason
  if (reason?.kind !== 'error') return undefined
  const error = (reason.error ?? reason.failure) as { message?: unknown; code?: unknown } | undefined
  const message = typeof error?.message === 'string' ? error.message.replace(/\s+/g, ' ').trim() : ''
  const code = typeof error?.code === 'string' ? error.code : ''
  const text = [code, message].filter(Boolean).join(' · ')
  return text ? text.slice(0, 300) : undefined
}

/** The real path when it can be read (short names, junctions), otherwise the path as given. */
function realOrSelf(target: string): string {
  try { return realpathSync.native(target) } catch { return target }
}

/** Tools that write a file named by an argument. */
const FILE_WRITE_TOOLS = new Set(['write', 'edit', 'multi_edit', 'multiedit', 'apply_patch', 'notebook_edit'])

/**
 * Files a version's own tool calls wrote outside its working directory. The
 * host is asked to confine writes to the copy, but a relative path such as
 * `../B/index.html` has been seen to reach a sibling copy, so every completed
 * write is checked against the directory the version was given.
 */
export function writesOutside(events: readonly SessionEvent[], cwd: string): string[] {
  const calls = new Map<string, string>()
  const failed = new Set<string>()
  for (const e of events) {
    if (e.type === 'tool/call' && typeof e.data?.name === 'string' && FILE_WRITE_TOOLS.has(e.data.name.toLowerCase())) {
      let args: Record<string, unknown> | undefined
      try { args = typeof e.data.arguments === 'string' ? JSON.parse(e.data.arguments) : e.data.arguments } catch { continue }
      const raw = args?.file_path ?? args?.path ?? args?.notebook_path
      if (typeof raw !== 'string' || !raw.trim()) continue
      const target = path.resolve(cwd, raw)
      if (!insideDirectory(cwd, target) && !insideDirectory(realOrSelf(cwd), realOrSelf(target))) calls.set(String(e.data.callId ?? `call-${calls.size}`), target)
    } else if (e.type === 'tool/result') {
      const message = e.data?.message ?? {}
      if (message.isError === true) failed.add(String(message.toolCallId ?? message.source?.callId ?? ''))
    }
  }
  return [...new Set([...calls].filter(([id]) => !failed.has(id)).map(([, target]) => target))].slice(0, 50)
}

/** The conversation's folder no longer exists; the settings strip says so instead of failing. */
export const FOLDER_MISSING = '找不到这个对话的文件夹，它可能已被移动或删除。请在 DSH 中打开现有文件夹里的对话。'

/** The /ab command was stopped before the comparison was admitted. */
export const COMMAND_STOPPED = '比较在开始前停止了：这条命令被中断（例如页面关闭、刷新或点了停止），没有创建任何副本。请重新发送需求。'

/** How long a finished turn must stay finished, with nothing queued, before the candidate counts as done. */
export const SETTLE_MS = 800
/** After a stop, how long to wait for the session to end its turn before sealing what it wrote. */
export const STOP_GRACE_MS = 15_000
/** How long a session may sit idle, with nothing queued, before a turn that never began counts as over. */
export const UNSTARTED_MS = 10_000

/**
 * Wait until the candidate's work is over. That is the moment its last turn
 * ends with nothing queued to start another, not the moment the whole session
 * goes idle: other plugins may keep a finished session busy for minutes (for
 * example writing memories), and the result does not depend on them. A stop
 * waits briefly for the turn to end, then returns so what was written can be
 * sealed even if the session never acknowledges the stop.
 */
export async function settled(child: Pick<AgentLike, 'session' | 'inbox' | 'whenIdle'>, start: number, signal: AbortSignal, { poll = 200, settleMs = SETTLE_MS, graceMs = STOP_GRACE_MS, unstartedMs = UNSTARTED_MS } = {}, onUsage?: AgentRunRequest['onUsage']): Promise<void> {
  const pending = (): number => (child.inbox?.nextTurn.length ?? 0) + (child.inbox?.nextStep.length ?? 0)
  let begun = false
  let observed = 0
  const finished = (): boolean => {
    const events = child.session.snapshotEvents(start)
    let ended = -1, started = -1
    events.forEach((event, index) => { if (event.type === 'turn/end') ended = index; if (event.type === 'turn/start' || event.type === 'step/start') started = index })
    if (started >= 0 || ended >= 0) begun = true
    const done = ended >= 0 && ended > started && pending() === 0
    // Observe at the existing settlement poll without adding timers or stop requests after turn/end.
    if (onUsage && !done && !signal.aborted && events.length > observed) {
      const fresh = events.slice(observed)
      observed = events.length
      if (fresh.some(isUsageEvent)) {
        const usage = usageFromEvents(events)
        onUsage(usage.kind === 'reported' ? usage.totalTokens : undefined)
      }
    }
    return done
  }
  // Idleness is asked afresh every poll, so a session that was idle a moment ago
  // and has since picked up queued work never counts as idle.
  let idle = false, asked = 0
  const ask = (): void => {
    const mine = ++asked
    idle = false
    child.whenIdle().then(() => { if (mine === asked) idle = true }, () => { if (mine === asked) idle = true })
  }
  let stoppedAt: number | undefined
  let quietSince: number | undefined
  for (;;) {
    if (signal.aborted) stoppedAt ??= Date.now()
    if (finished()) {
      quietSince ??= Date.now()
      if (idle || stoppedAt !== undefined || Date.now() - quietSince >= settleMs) return
    } else if (idle && pending() === 0) {
      // Idle with nothing queued and no turn end: nothing more will happen (the turn broke off,
      // or never started; a turn about to start gets longer, since not every host reports its queue).
      quietSince ??= Date.now()
      if (Date.now() - quietSince >= (begun ? settleMs : unstartedMs)) return
    } else quietSince = undefined
    if (stoppedAt !== undefined && Date.now() - stoppedAt >= graceMs) return
    ask()
    await new Promise(resolve => setTimeout(resolve, poll))
  }
}

/**
 * Runs one candidate in a fresh DSH session whose `cwd` is the candidate copy.
 * The session's sandbox mode is pinned to workspace-write and approvals to
 * `never`, the same policy DSH gives its own delegated children, but the write
 * root is the copy instead of the parent's project.
 */
export class IsolatedSessionRunner implements AgentRunner {
  readonly isolation = 'own-root' as const
  constructor(
    private readonly agents: AgentsService,
    private readonly userMessage: () => Promise<(m: unknown) => unknown> = async () => ((await import('@deepseek-ai/dsh-llm' as string)) as { createUserMessage: (m: unknown) => unknown }).createUserMessage,
  ) {}

  async run(req: AgentRunRequest): Promise<AgentRunResult> {
    const parent = req.hostContext as AgentLike | undefined
    if (parent === undefined) throw new Error('没有父会话：请在对话中发起比较')
    const createUserMessage = await this.userMessage()
    const route = req.route.model !== undefined ? req.route : selectedRoute(parent)
    const agentOptions = route.provider !== undefined && route.model !== undefined
      ? { provider: route.provider, model: route.model, ...(route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }) }
      : undefined
    const presets = parent.ctx.get('agentPresets') as PresetService | undefined
    const agentPreset = presets?.composedPreset?.(parent.ctx)
    const handle = await this.agents.create({
      sessionId: randomUUID(),
      parentAgent: parent,
      meta: {
        cwd: req.cwd,
        parentSession: parent.session.id,
        isSeeded: false,
        origin: 'subagent',
        delegationDepth: (parent.session.header.delegationDepth ?? 0) + 1,
        ...(agentPreset === undefined ? {} : { agentPreset }),
      },
      ...(agentOptions === undefined ? {} : { agentOptions }),
      signal: req.signal,
      setup: (childCtx: ChildCtx, child: AgentLike) => {
        child.session.append('sandbox/mode', { mode: 'workspace-write', source: 'delegation' })
        if (childCtx.get('approval') !== undefined) child.session.append('approval/policy', { policy: 'never', source: 'delegation' })
        presets?.composeFrom?.(childCtx, parent.ctx)
        let order: number | undefined
        try { order = childCtx.systemPrompt?.getContextOrder?.('SUBAGENT_DELEGATION') } catch { order = undefined }
        childCtx.systemPrompt?.context({ name: 'agent-compare:candidate', ...(order === undefined ? {} : { order }), text: DELEGATION_TEXT })
      },
    })
    const child = handle.agent
    const start = child.session.seq
    const onAbort = (): void => { try { child.cancel({ kind: 'parent' }) } catch { /* already stopped */ } }
    req.signal.addEventListener('abort', onAbort, { once: true })
    try {
      // A stop that landed while the session was being created would otherwise never reach it.
      if (req.signal.aborted) throw new Error('cancelled before the candidate started')
      child.followup(createUserMessage({ content: [{ type: 'text', text: req.prompt }], source: { kind: 'user' } }))
      const startedAt = Date.now()
      // Report what the session is doing while it works: activity, and every step so far.
      let seen = -1
      const watch = req.onProgress === undefined ? undefined : setInterval(() => {
        const events = child.session.snapshotEvents(start)
        if (events.length === seen) return
        seen = events.length
        try { req.onProgress!({ ...progressOf(events), trace: traceOf(events, startedAt) }) } catch { /* progress is best effort */ }
      }, 1000)
      try {
        await settled(child, start, req.signal, {}, req.onUsage)
      } finally {
        if (watch !== undefined) clearInterval(watch)
      }
      const events = child.session.snapshotEvents(start)
      const summary = finalText(events)
      const actual = observedRoute(child)
      const failure = req.signal.aborted ? undefined : turnFailure(events)
      const outside = writesOutside(events, req.cwd)
      return {
        stopReason: req.signal.aborted ? 'aborted' : stopReasonOf(events),
        ...(failure === undefined ? {} : { failure }),
        ...(outside.length ? { outsideWrites: outside } : {}),
        childId: child.session.id,
        ...(summary === '' ? {} : { summary }),
        usage: usageFromEvents(events),
        trace: traceOf(events, startedAt),
        ...(actual?.model === undefined ? {} : { actualRoute: { ...(actual.provider === undefined ? {} : { provider: actual.provider }), model: actual.model, ...(actual.reasoningEffort === undefined ? {} : { reasoningEffort: actual.reasoningEffort }) } }),
      }
    } finally {
      req.signal.removeEventListener('abort', onAbort)
      await handle.dispose().catch(() => {})
    }
  }
}

/** Experimental fallback: a `ctx.subagents` child, whose write root is the parent's project. */
class SubagentRunner implements AgentRunner {
  readonly isolation = 'shared-root' as const
  constructor(private readonly subagents: { startActivation(spec: unknown): Promise<Activation> }, private readonly provider: string) {}

  async run(req: AgentRunRequest): Promise<AgentRunResult> {
    const parent = req.hostContext as AgentLike | undefined
    if (parent === undefined) throw new Error('没有父会话：请在对话中发起比较')
    const agentOptions = req.route.provider !== undefined && req.route.model !== undefined
      ? { provider: req.route.provider, model: req.route.model, ...(req.route.reasoningEffort === undefined ? {} : { reasoningEffort: req.route.reasoningEffort }) }
      : undefined
    const activation = await this.subagents.startActivation({
      provider: this.provider,
      label: `AgentCompare ${req.label}`,
      request: { prompt: [{ type: 'text', text: req.prompt }], parent, cwd: req.cwd, signal: req.signal, ...(agentOptions === undefined ? {} : { agentOptions }) },
      signal: req.signal,
      // We present the result ourselves; no completion notice is injected into the parent conversation.
      delivery: 'caller',
    })
    const onAbort = (): void => { void activation.dispose() }
    req.signal.addEventListener('abort', onAbort, { once: true })
    if (req.signal.aborted) onAbort()
    try {
      const result = await activation.result
      const summary = result.output.filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim()
      return {
        stopReason: result.stopReason,
        childId: activation.childId,
        ...(summary === '' ? (result.diagnostic === undefined ? {} : { summary: result.diagnostic }) : { summary }),
        usage: { kind: 'unknown', reason: 'the DSH subagent result does not report token usage' },
      }
    } finally {
      req.signal.removeEventListener('abort', onAbort)
    }
  }
}

export function brief(r: RunRecord): Record<string, unknown> {
  const v = publicView(r)
  const choice = v.choice?.pick
  const adoption = v.adoption === undefined
    ? undefined
    : { state: v.adoption.state, mode: v.adoption.mode, ...(v.adoption.message === undefined ? {} : { message: v.adoption.message }) }
  return {
    runId: v.runId,
    state: v.state,
    mode: v.mode,
    isolation: v.isolation,
    baselineDirty: v.baseline.dirty,
    canSynthesize: v.canSynthesize,
    acceptance: v.acceptance.checks,
    ...(v.checksFavoured === undefined ? {} : { checksFavoured: v.checksFavoured }),
    ...(choice === undefined ? {} : { choice }),
    ...(adoption === undefined ? {} : { adoption }),
    candidates: v.candidates.map((c) => {
      const previewUrl = c.previewUrl
      const checks = c.checks?.map((k) => `${k.name}:${k.outcome}`)
      const error = c.error?.message.split('\n')[0]
      return {
        label: c.label,
        stage: c.stage,
        ...(previewUrl === undefined ? {} : { previewUrl }),
        ...(checks === undefined ? {} : { checks }),
        ...(c.verdict?.eligible === undefined ? {} : { eligible: c.verdict.eligible }),
        ...(c.verdict?.reasons === undefined ? {} : { blockers: c.verdict.reasons }),
        ...(c.patchStats ? { files: c.patchStats.files } : {}),
        ...(error === undefined ? {} : { error }),
        ...(c.strategy === undefined ? {} : { strategy: c.strategy.title }),
      }
    }),
  }
}

export async function apply(ctx: HostCtx, config: Config = {}): Promise<void> {
  const { defineTool } = (await import('@deepseek-ai/dsh-tools' as string)) as { defineTool: (d: unknown) => unknown }
  const agents = ctx.get('agents') as AgentsService | undefined
  const subagents = ctx.get('subagents') as { startActivation(spec: unknown): Promise<Activation> } | undefined
  let runner: AgentRunner
  if (config.isolation !== 'shared-root' && typeof agents?.create === 'function') runner = new IsolatedSessionRunner(agents)
  else if (subagents !== undefined) {
    runner = new SubagentRunner(subagents, config.provider ?? 'spawn')
    if (config.isolation !== 'shared-root') ctx.logger.warn('agent-compare: no agent factory on this host; falling back to shared-root subagents (escapes are detected, not prevented)')
  } else throw new Error('agent-compare needs ctx.agents (or ctx.subagents) to run candidates')

  const environmentContract = import('@deepseek-ai/dsh-subprocess' as string).then(service => typeof service.scrubbedParentEnv === 'function', () => false)
  const runtimeVersion = import('@deepseek-ai/dsh-app-boot' as string).then(service => typeof service.getDshRuntimeVersion === 'function' ? service.getDshRuntimeVersion() as string : undefined).catch(() => undefined)
  const capabilities = async () => hostCapabilities({
    isolation: runner.isolation,
    agents,
    subagents,
    sandbox: ctx.get('sandbox') as ProjectSandbox | undefined,
    commands: ctx.get('commands') as { register?: unknown } | undefined,
    sessionController: ctx.get('sessionController') as SessionController<AgentLike> | undefined,
    scrubbedParentEnv: await environmentContract,
  })
  const locations = new HomeSettings(storeHome(config), config.home !== undefined || process.env.AGENT_COMPARE_HOME !== undefined)
  const location = await locations.startup()
  if (location.fallback) ctx.logger.warn('agent-compare: copy location unavailable, using default store')
  const store = new RunStore(location.home)
  const copySettings = new CopyRootSettings(location.home, DEFAULT_COPY_ROOT)
  const copyLocation = await copySettings.startup(location.home)
  if (copyLocation.fallback) ctx.logger.warn('agent-compare: custom copy root unavailable, using default store')
  if (copyLocation.migrationWarning) ctx.logger.warn(`agent-compare: ${copyLocation.migrationWarning}`)
  const copies = new RunStore(location.home, copyLocation.root)
  const recipes = new RecipeStore(store.home)
  ctx.effect(() => ctx.on('system-prompt/assemble', (_assembly: ComparisonAssembly, context: { agent?: AgentLike; scope?: unknown; signal?: AbortSignal }, next: () => Promise<ComparisonAssembly>) => withCurrentComparisonState(context, next, {
    latest: async sessionId => (await store.list()).filter(record => record.sessionId === sessionId).sort((a, b) => b.updatedAt - a.updatedAt || b.rev - a.rev)[0],
    warn: message => ctx.logger.warn(message),
  })), 'agent-compare: current state in scoped prompt assembly')
  const preferences = new PreferencesStore(copies, defaultPreferences(config.generationMinutes ?? 30))
  // Each milestone of a run becomes one model-facing note in its conversation,
  // so the conversation remembers what was compared, chosen and adopted. The
  // note enters the conversation's own next step (see StepMemory).
  const memory = new StepMemory({
    records: async sessionId => (await store.list()).filter(record => record.sessionId === sessionId),
    createMessage: async () => {
      try { return ((await import('@deepseek-ai/dsh-llm' as string)) as { createUserMessage: (m: unknown) => unknown }).createUserMessage } catch { return undefined }
    },
  })
  ctx.effect(() => ctx.on('agent/pre-step', (payload: StepPayload<AgentLike> | undefined, next: () => Promise<StepDecision>) => withComparisonNotes(payload, next, {
    memory, delegated: isDelegated, warn: message => ctx.logger.warn(message),
  })), 'agent-compare: comparison notes in conversation steps')
  const bundledPnpm = (): ManagedPnpm | undefined => (ctx.get('profileContext') as { packageManager?: ManagedPnpm } | undefined)?.packageManager
  const comparer = new Comparer({
    store: copies,
    runner,
    version,
    prepareProjectProcess: createProjectProcess(() => ctx.get('sandbox') as ProjectSandbox | undefined, undefined, undefined, bundledPnpm, 'auto', () => managedNodeForCommands(store.home)),
    generationMs: (config.generationMinutes ?? DEFAULT_GENERATION_MS / 60_000) * 60_000,
    maxActiveRuns: config.maxActiveRuns ?? 1,
    onRecoveryIssue: issue => ctx.logger.warn(`agent-compare: ${issue.runId}: ${issue.message}`),
  })
  // `example` lets the card offer a repeat that creates a fresh example repository instead of using the conversation's project.
  /**
   * `synced`: the log holds the current fact. The existing `next-message` wire value means queued.
   * A conversation that is not open has no log to read here, so its state is not claimed either way.
   */
  const memoryState = (record: RunRecord): 'synced' | 'next-message' | undefined => {
    if (!record.sessionId) return undefined
    const agent = agents?.list().find(candidate => candidate.session.id === record.sessionId)
    const delivered = agent ? memory.delivered(agent.session, record) : undefined
    return delivered === undefined ? undefined : delivered ? 'synced' : 'next-message'
  }
  /** Results the conversation's log does not hold yet; the next comparison should still know them. */
  const pendingNotes = async (session: SessionLike): Promise<string[]> => {
    try { return (await memory.pending(session, 'recent')).map(note => note.text) }
    catch (error) { ctx.logger.warn(`agent-compare: pending comparison notes unavailable: ${(error as Error).message}`); return [] }
  }
  const present = async (record: RunRecord): Promise<unknown> => {
    const conversationMemory = memoryState(record)
    return { ...publicView(record), example: insideDirectory(store.examplesDir, record.baseline.repoRoot), ...(conversationMemory ? { conversationMemory } : {}), control: await comparer.control(record) }
  }
  ctx.effect(() => () => comparer.dispose(), 'agent-compare: stop previews and candidates')
  const recovered = await comparer.recover()
  if (recovered.length > 0) ctx.logger.info(`agent-compare: settled ${recovered.length} unfinished run(s) after restart`)
  const retention = new CopyRetention(copies, copySettings, comparer)

  const repoFor = async (agent: AgentLike, signal: AbortSignal): Promise<string> => {
    const wd = (agent.ctx.get('workingDirectory') ?? ctx.get('workingDirectory')) as WorkingDirectory | undefined
    if (wd === undefined) throw new Error('workingDirectory 服务不可用，无法确定项目目录')
    return wd.ensure(agent, signal)
  }
  /** Freeze the parent's current route so a mid-run model switch cannot split the pair. */
  const currentRoute = (agent: AgentLike): AgentRoute => {
    return selectedRoute(agent)
  }
  const guard = (agent: AgentLike): void => {
    if (isDelegated(agent)) throw new HttpError(403, '候选或子 Agent 不能再发起比较')
  }

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'agent_compare_start',
    description:
      'Build two to six independent versions of one task (a UI, a page, files or an answer) in isolated copies, run and serve each, and run the same bound checks on each. ' +
      'Use it when the user asks to compare versions or styles, or wants to try several approaches before choosing; do not use it for bug fixes or refactors with a single right answer. ' +
      'Returns immediately after admission with a runId; generation, verification and previews continue in the conversation A|B card while the main conversation remains available. The saved number of versions, styles, blind or open comparison, models and time budget are reused unless explicitly overridden. The user then tries every version, picks one, and reviews adoption. Use agent_compare_status for progress; do not start another comparison to poll. In a blind comparison, never claim which style or model produced which version before the user has chosen.',
    parameters: {
      task: { type: 'string', required: true, description: 'The complete task, as the user stated it, plus every requirement and constraint. Every version receives exactly this text.' },
      time_limit_minutes: { type: 'number', description: 'Optional per-version generation budget, 5 to 120 minutes; defaults to the saved conversation setting.' },
      mode: { type: 'string', enum: ['same-model', 'cross-model'], description: 'Optional override; defaults to the saved comparison mode. Same-model gives each version a saved style; cross-model uses the saved model for each version.' },
      versions: { type: 'number', description: 'Optional number of versions, 2 to 6; defaults to the saved setting. More versions use more model usage.' },
    },
    output: {
      schema: { type: 'json' },
      render: (_args: unknown, value: unknown) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args: StartToolArgs, exec: ToolExec) {
      if (exec.agent === undefined) throw new Error('agent_compare_start must be called by an agent')
      if (isDelegated(exec.agent)) return { error: 'A delegated or candidate agent cannot start another comparison.' }
      return startToolComparison(args, { ...exec, agent: exec.agent }, {
        preferences: sessionId => preferences.load(sessionId), currentRoute, repoFor,
        start: input => comparer.start(input),
        // A tool call has no ticked messages; a saved manual selection falls back to the recent exchanges.
        conversationContext: async (agent, saved) => buildConversationContext(agent.session.snapshotEvents(0), contextRequestOf(saved), await pendingNotes(agent.session)),
      })
    },
  })), 'agent-compare: agent_compare_start tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'agent_compare_status',
    description: 'Report the state of an AgentCompare run (or the latest one for this main conversation): candidate stages, checks, adoption eligibility, the user\'s choice and adoption result. Reconcile interruption and owned previews when a previous host has exited. In a blind comparison, style and model names appear only after the user chose; an open comparison shows them throughout.',
    parameters: { run_id: { type: 'string', description: 'Run id; omit for the latest run of this conversation.' } },
    output: { schema: { type: 'json' }, render: (_a: unknown, v: unknown) => [{ type: 'text', text: JSON.stringify(v, null, 2) }] },
    async execute(args: { run_id?: string }, exec: ToolExec) {
      const status = await readComparisonStatus(comparer, exec.agent, args.run_id, exec.signal)
      return 'error' in status ? status : { ...brief(status.record), control: status.control }
    },
  })), 'agent-compare: agent_compare_status tool')

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'agent_compare_synthesize',
    description: 'Only when asked to combine the existing versions, generate a separate synthesis candidate in this conversation’s run. Optional preferences describe what to retain. This uses the current model and independent verification. It never chooses or adopts the result; use agent_compare_status to follow progress.',
    parameters: {
      run_id: { type: 'string', required: true, description: 'Run ID of the original comparison in this main conversation.' },
      preference: { type: 'string', description: 'Optional user preference (at most 500 characters), e.g. keep A’s layout and B’s keyboard behavior.' },
    },
    output: { schema: { type: 'json' }, render: (_a: unknown, v: unknown) => [{ type: 'text', text: JSON.stringify(v, null, 2) }] },
    async execute(args: { run_id: string; preference?: string }, exec: ToolExec) {
      return brief(await synthesizeForCaller(comparer, exec.agent, args.run_id, args.preference, currentRoute, exec.signal))
    },
  })), 'agent-compare: agent_compare_synthesize tool')

  // `/ab <task>`: start a comparison from the conversation itself. DSH logs the
  // command (`command/run`, `command/done`) in the session, and the chat renders
  // it through our `ab` command view: the live A/B card.
  interface CommandInvocation { readonly commandId: string; readonly agent: AgentLike; readonly rawInput: string; readonly signal: AbortSignal }
  type CommandResult = { kind: 'success' | 'error'; text: string }
  ctx.inject(['commands'], (sub) => {
    const commands = (sub as unknown as { commands: { register(def: unknown): () => void } }).commands
    sub.effect(() => commands.register({
      name: 'ab',
      description: 'A|B 对比：同一需求做 2–6 版，真跑、验收，盲选或公开对比，再采用到项目',
      input: { hint: '写下需求；模型、时长和示例在输入框上方选择' },
      handler: async ({ commandId, agent, rawInput, signal }: CommandInvocation): Promise<CommandResult> => {
        if (isDelegated(agent)) return { kind: 'error', text: '候选或子 Agent 不能再发起比较' }
        let input: ReturnType<typeof parseAbInput>
        let exampleKind: 'quick' | 'full' = 'quick'
        let windowsProcessCompat: 'auto' | 'off' = 'auto'
        let conversationContext: ConversationContext | undefined
        let plan: ComparisonPlan
        try {
          const ui = parseUiSubmission(rawInput)
          const saved = ui?.preferences ?? await preferences.load(agent.session.id)
          exampleKind = saved.exampleKind ?? 'quick'
          windowsProcessCompat = saved.windowsProcessCompat ?? 'auto'
          input = ui ? { task: ui.task, example: ui.example } : parseAbInput(rawInput)
          input = { ...input, minutes: input.minutes ?? saved.generationMinutes }
          if (input.models && input.models.some((m) => !m.provider || !m.model)) throw new Error('请为每个模型写出完整的服务与模型，例如 deepseek/deepseek-chat')
          plan = comparisonPlan(saved, currentRoute(agent), { ...(input.models ? { models: input.models } : {}), ...(input.versions ? { versions: input.versions } : {}) })
          // The built-in example is a separate repository; this conversation's history does not describe it.
          if (!input.example) conversationContext = buildConversationContext(agent.session.snapshotEvents(0), contextRequestOf(saved, ui?.contextIds, ui?.contextDigests), await pendingNotes(agent.session))
        } catch (error) { return { kind: 'error', text: (error as Error).message } }
        if (!input.example && input.task.trim() === '') return { kind: 'error', text: '请在输入框中写下要比较的需求，或点击「试跑示例」。' }
        try {
          const r = await comparer.start({
            repo: input.example ? await createExampleRepo(store.examplesDir, undefined, exampleKind) : await repoFor(agent, signal),
            task: input.task.trim() === '' ? exampleTask(exampleKind) : input.task,
            ...plan,
            hostContext: agent,
            sessionId: agent.session.id,
            origin: { kind: 'command', id: commandId },
            windowsProcessCompat,
            ...(conversationContext ? { conversationContext } : {}),
            ...(input.minutes === undefined ? {} : { generationMs: input.minutes * 60_000 }),
          })
          // A comparison started in a blank conversation runs as a command, so DSH never opens a turn and keeps
          // treating the conversation as blank: it drops out of the sidebar once the user navigates away.
          // Queue a marker message so DSH opens a turn of its own; the pre-step rejects it (see step-memory.ts).
          try {
            if (needsSessionMark(agent.session.snapshotEvents(0))) {
              const create = ((await import('@deepseek-ai/dsh-llm' as string)) as { createUserMessage: (m: unknown) => unknown }).createUserMessage
              agent.followup(create({ content: [{ type: 'text', text: SESSION_MARK_TEXT }], source: { kind: 'agent-compare', runId: r.runId, milestone: 'session-open' } }))
            }
          } catch { /* A marker failure must never affect the comparison itself. */ }
          return { kind: 'success', text: commandResultText(r.runId) }
        } catch (error) {
          // DSH stops a command when its page closes or the user stops it; the
          // platform's own abort message says nothing about what to do next.
          if ((error as Error).name === 'AbortError') return { kind: 'error', text: COMMAND_STOPPED }
          return { kind: 'error', text: (error as Error).message }
        }
      },
    }), 'agent-compare: /ab command')
  })

  type Handler = (body: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>
  const runIdOf = (b: Record<string, unknown>): string => {
    const id = b.runId
    if (typeof id !== 'string' || !/^[0-9a-f]{8}$/.test(id)) throw new HttpError(400, 'runId is required')
    return id
  }
  /**
   * What the settings strip says about this conversation's directory. Every
   * directory can be compared. `supported: false` remains only where a Node
   * project's own package manager cannot run: both versions would fail
   * before showing anything, so no model is asked.
   */
  const describeProject = async (cwd: string | undefined): Promise<ProjectDescription> => {
    // A conversation outlives its folder: a moved or deleted folder is a state
    // to explain, not a server error.
    if (cwd?.trim() && !existsSync(path.resolve(cwd))) return { path: path.resolve(cwd), supported: false, workspace: 'folder', reason: FOLDER_MISSING }
    const workspace = await resolveWorkspace(cwd)
    if (workspace.kind === 'folder') return { path: workspace.folder ?? '', supported: true, workspace: 'folder', canEnableGit: workspace.folder !== undefined }
    const dir = workspace.projectPath ? path.join(workspace.root, ...workspace.projectPath.split('/')) : workspace.root
    const profiled = await profileProject(dir)
    const info = profiled.info
    const base: ProjectDescription = {
      path: dir, supported: true, workspace: 'repository', profile: profiled.profile,
      ...(workspace.projectPath ? { projectPath: workspace.projectPath } : {}), ...(profiled.script ? { script: profiled.script } : {}),
      ...(profiled.note ? { packageNote: profiled.note } : {}), ...(info.warning ? { warning: info.warning } : {}),
    }
    if (!['vite', 'node-web', 'node'].includes(profiled.profile)) return base
    if (process.platform === 'win32' && info.packageManager === 'pnpm' && Number(info.packageManagerVersion?.split('.')[0]) >= 12) {
      return { ...base, supported: false, reason: '项目声明的 pnpm 12+ 在 Windows 上需要写入系统存储锁目录，当前宿主沙箱尚不支持；不会自动换版本或放宽权限。可试跑内置示例，需求草稿会保留。' }
    }
    const { found, runtime } = await projectRuntime(info.packageManager, dir, { pnpm: bundledPnpm(), managedNode: () => managedNodeForCommands(store.home), systemPath: process.env.PATH ?? process.env.Path })
    const install = currentNodeAsset() ? { version: MANAGED_NODE_VERSION, path: managedNodeDirectory(store.home) } : undefined
    return { ...base, ...runtimeAdvice({ packageManager: info.packageManager, commandFound: found, ...(runtime ? { runtime } : {}), ...(install ? { install } : {}) }) }
  }
  const label = (v: unknown): CandidateLabel | undefined => ((CANDIDATE_LABELS as readonly unknown[]).includes(v) ? v as CandidateLabel : undefined)
  const reviewedPick = (v: unknown): CandidateLabel | undefined => {
    if (v === undefined) return undefined // older clients can still review/adopt originals
    const pick = label(v)
    if (!pick) throw new HttpError(400, 'expectedPick must name the reviewed candidate')
    return pick
  }
  const resolveConversation = conversationResolver({ attached: () => agents?.list() ?? [], controller: () => ctx.get('sessionController') as SessionController<AgentLike> | undefined, guard })
  const agentFor = (b: Record<string, unknown>, signal: AbortSignal): Promise<AgentLike> => resolveConversation(b.sessionId, signal)
  const view = async (runId: string): Promise<unknown> => {
    const r = await comparer.observe(runId)
    if (r === undefined) throw new HttpError(404, 'unknown run')
    return present(r)
  }
  const routeOf = (v: unknown): AgentRoute | undefined => {
    if (v === null || typeof v !== 'object') return undefined
    const o = v as Record<string, unknown>
    return typeof o.model === 'string' && o.model !== '' ? { ...(typeof o.provider === 'string' ? { provider: o.provider } : {}), model: o.model } : undefined
  }
  const api: Record<string, Handler> = {
    // Lets the interface notice it was updated while DSH still runs an older backend.
    async version() { return { pluginVersion: version } },
    // The resolved root of records, patches and copies; the copy-space panel
    // shows it so a configured `home` can be checked against the real copies.
    async home() { return { home: store.home } },
    /** Copy/cache storage and retention settings. Records and screenshots stay at the original store. */
    async storageStatus() {
      return { settings: copySettings.describe(), lastScan: retention.lastScan() }
    },
    async storageSave(b, signal) {
      try {
        return { settings: await copySettings.save({ root: b.root, retentionDays: b.retentionDays, revision: b.revision }, signal) }
      } catch (error) {
        if (signal.aborted) throw error
        const message = (error as Error).message
        throw new HttpError(/变化|请先结束|正在执行/.test(message) ? 409 : 400, message)
      }
    },
    async storageScan(_b, signal) {
      try {
        return { settings: copySettings.describe(), scan: await retention.scan(signal) }
      } catch (error) {
        if (signal.aborted) throw error
        const message = (error as Error).message
        throw new HttpError(/正在执行/.test(message) ? 409 : 500, message)
      }
    },
    /** Explicitly confirmed deletion from a reviewed storage scan. */
    async storageCleanup(b, signal) {
      try {
        return await retention.cleanup(b.items, signal)
      } catch (error) {
        if (signal.aborted) throw error
        const message = (error as Error).message
        throw new HttpError(/变化|正在执行/.test(message) ? 409 : 400, message)
      }
    },
    async location(b, signal) {
      const agent = await agentFor(b, signal)
      signal.throwIfAborted()
      const settings = b.next === undefined ? await locations.get() : await locations.save(b.next, b.revision, agent.session.header.cwd || await repoFor(agent, signal), signal, store.home)
      return { ...settings, home: store.home, fallback: location.fallback, deferred: location.deferred }
    },
    async preferences(b, signal) {
      const agent = await agentFor(b, signal)
      return b.value === undefined ? preferences.load(agent.session.id) : preferences.save(agent.session.id, b.value)
    },
    async setup(b, signal) {
      const agent = await agentFor(b, signal)
      const project = await describeProject(agent.session.header.cwd)
      return { hostVersion: version, pluginVersion: version, dshVersion: await runtimeVersion, projectProcess: { platform: process.platform, windowsCompatControl: true }, features: { currentComparisonContext: 'scoped-assembly-v1' }, tokenBudgetSupported: runner.isolation === 'own-root', capabilities: await capabilities(), current: currentRoute(agent), project, generationMinutes: config.generationMinutes ?? DEFAULT_GENERATION_MS / 60_000 }
    },
    async installNode(b, signal) {
      await agentFor(b, signal)
      signal.throwIfAborted()
      try { return { version: (await installNodeRuntime(store.home, signal)).version } }
      catch (error) { if (signal.aborted) throw error; throw new HttpError(409, (error as Error).message) }
    },
    async nodeInstallProgress() {
      return nodeInstallProgress() ?? {}
    },
    async list(b) {
      const page = await historyPage(store, b)
      // Copies of a deleted source can never be adopted again; history points them out so they can be released.
      const orphaned = async (record: RunRecord): Promise<boolean> => !record.copiesReleasedAt && record.isolation === 'own-root' && existsSync(store.copies(record.runId)) && await sourceMissing(record.baseline.repoRoot).catch(() => false)
      return { ...page, runs: await Promise.all(page.runs.map(async record => ({ ...(await present(record) as object), ...(await orphaned(record) ? { copiesOrphaned: true } : {}) }))), isolation: runner.isolation }
    },
    /** Recent visible conversation entries the user can tick for both candidates. */
    async contextEntries(b, signal) {
      const agent = await agentFor(b, signal)
      return { entries: listedEntries(agent.session.snapshotEvents(0)), limits: { messageChars: MESSAGE_CHARS, totalChars: CONTEXT_CHARS } }
    },
    /** Exactly what a submission with these settings would give both candidates. */
    async contextPreview(b, signal) {
      const agent = await agentFor(b, signal)
      // The settings being edited may not be saved yet; the request states them explicitly.
      const stored = await preferences.load(agent.session.id)
      let saved: typeof stored
      try { saved = parsePreferences({ ...stored, ...(b.mode === undefined ? {} : { contextMode: b.mode }), ...(b.turns === undefined ? {} : { contextTurns: b.turns }) }) }
      catch (error) { throw new HttpError(400, (error as Error).message) }
      let selection: ReturnType<typeof parseContextSelection>
      try { selection = parseContextSelection(b.ids, b.digests) }
      catch (error) { throw new HttpError(400, (error as Error).message) }
      const notes = await pendingNotes(agent.session)
      try { return buildConversationContext(agent.session.snapshotEvents(0), contextRequestOf(saved, selection.contextIds, selection.contextDigests), notes) ?? null }
      catch (error) {
        if (error instanceof ChangedContextSelectionError) throw new HttpError(409, error.message)
        throw error
      }
    },
    async latest(b) {
      if (typeof b.sessionId !== 'string' || !b.sessionId.trim() || b.sessionId.length > 500) throw new HttpError(400, '会话编号无效')
      const record = (await store.list()).find(record => record.sessionId === b.sessionId)
      return record ? present(record) : null
    },
    async get(b) { return view(runIdOf(b)) },
    /**
     * Which styles this user tends to pick: for every finished, picked
     * same-model comparison, how often each style was offered and chosen.
     */
    async styleStats() {
      const stats = new Map<string, { id: string; title: string; picked: number; offered: number }>()
      let comparisons = 0
      for (const r of await store.list()) {
        const pick = r.choice?.pick
        if (pick === undefined || pick === 'none' || pick === 'S' || r.mode !== 'same-model') continue
        comparisons++
        for (const c of r.candidates) {
          if (c.label === 'S' || c.stage !== 'ready') continue
          const id = c.strategy.id === 'custom' ? 'custom' : c.strategy.id
          const entry = stats.get(id) ?? { id, title: id === 'custom' ? '自定义 · Custom' : c.strategy.title, picked: 0, offered: 0 }
          entry.offered++
          if (c.label === pick) entry.picked++
          stats.set(id, entry)
        }
      }
      return { comparisons, styles: [...stats.values()].sort((a, b) => b.picked - a.picked || b.picked / b.offered - a.picked / a.offered || a.id.localeCompare(b.id)) }
    },
    async models(b, signal) {
      const agent = await agentFor(b, signal)
      const controller = (agent.ctx.get('sessionController') ?? ctx.get('sessionController')) as { modelCatalog(): Promise<{ groups: Array<{ id: string; name: string; models: Array<{ id: string; name: string }> }>; failures: Array<{ name: string; message: string }> }> } | undefined
      if (controller) {
        const catalog = await controller.modelCatalog()
        if (!catalog.groups.length && catalog.failures.length) throw new HttpError(503, `模型列表读取失败：${catalog.failures.map(p => p.name).join('、')}；可以返回同一模型模式或稍后重试。`)
        return { current: currentRoute(agent), models: catalog.groups.flatMap(p => p.models.map(m => ({ provider: p.id, providerName: p.name, id: m.id, name: m.name }))) }
      }
      const llm = (agent.ctx.get('llm') ?? ctx.get('llm')) as LlmService | undefined
      const models: Array<{ provider: string; providerName: string; id: string; name: string }> = []
      for (const p of llm?.listProviders() ?? []) {
        const listed = await llm!.listModels(p.id)
        for (const m of listed) models.push({ provider: p.id, providerName: p.name ?? p.id, id: m.id, name: m.name })
      }
      return { current: currentRoute(agent), models }
    },
    async start(b, signal) {
      const agent = await agentFor(b, signal)
      const task = typeof b.task === 'string' ? b.task : ''
      const mode = b.mode === 'cross-model' ? 'cross-model' : 'same-model'
      const listed = Array.isArray(b.models) ? b.models.map(routeOf) : []
      if (mode === 'cross-model' && (listed.length < MIN_CANDIDATES || listed.length > MAX_CANDIDATES || listed.some(route => route === undefined))) throw new HttpError(400, '请为每一版选择一个模型')
      const versions = b.versions === undefined ? undefined : Number(b.versions)
      const follows = typeof b.follows === 'string' && /^[0-9a-f]{8}$/.test(b.follows) ? b.follows : undefined
      if (b.generationMinutes !== undefined && (typeof b.generationMinutes !== 'number' || !Number.isFinite(b.generationMinutes) || b.generationMinutes < 5 || b.generationMinutes > 120)) throw new HttpError(400, '每版生成上限需要在 5 到 120 分钟之间')
      const minutes = b.generationMinutes as number | undefined
      const tokenBudget = typeof b.tokenBudget === 'number' && Number.isSafeInteger(b.tokenBudget) && b.tokenBudget > 0 ? b.tokenBudget : undefined
      const saved = await preferences.load(agent.session.id)
      const windowsProcessCompat = b.windowsProcessCompat ?? saved.windowsProcessCompat ?? 'auto'
      if (windowsProcessCompat !== 'auto' && windowsProcessCompat !== 'off') throw new HttpError(400, 'Windows 进程兼容设置无效')
      if (b.exampleKind !== undefined && b.exampleKind !== 'quick' && b.exampleKind !== 'full') throw new HttpError(400, '示例类型无效')
      const exampleKind = b.exampleKind === 'full' ? 'full' : 'quick'
      let plan: ComparisonPlan
      try { plan = comparisonPlan(saved, currentRoute(agent), { mode, ...(mode === 'cross-model' ? { models: listed as AgentRoute[] } : {}), ...(versions === undefined ? {} : { versions }) }) }
      catch (error) { throw new HttpError(400, (error as Error).message) }
      const repo = b.example === true ? await createExampleRepo(store.examplesDir, undefined, exampleKind) : await repoFor(agent, signal)
      const r = await comparer.start({
        repo,
        task: b.example === true && task.trim() === '' ? exampleTask(exampleKind) : task,
        ...plan,
        hostContext: agent,
        sessionId: agent.session.id,
        ...(follows === undefined ? {} : { follows }),
        origin: { kind: 'panel' },
        windowsProcessCompat,
        ...(minutes === undefined ? {} : { generationMs: minutes * 60_000 }),
        ...(tokenBudget === undefined ? {} : { tokenBudget }),
      })
      return present(r)
    },
    async synthesize(b, signal) {
      return present(await synthesizeForCaller(comparer, await agentFor(b, signal), runIdOf(b), b.preference, currentRoute, signal))
    },
    async reopenPreview(b) {
      const l = label(b.label)
      if (l === undefined) throw new HttpError(400, `label must be one of ${CANDIDATE_LABELS.join(', ')}`)
      return present(await comparer.reopenPreview(runIdOf(b), l))
    },
    async salvage(b) {
      const l = label(b.label)
      if (l === undefined) throw new HttpError(400, `label must be one of ${CANDIDATE_LABELS.join(', ')}`)
      return present(await comparer.salvage(runIdOf(b), l))
    },
    async retryVerification(b) {
      const l = label(b.label)
      if (l === undefined) throw new HttpError(400, `label must be one of ${CANDIDATE_LABELS.join(', ')}`)
      return present(await comparer.retryVerification(runIdOf(b), l))
    },
    async choose(b) {
      const pick = b.pick === 'none' ? 'none' : label(b.pick)
      if (pick === undefined) throw new HttpError(400, 'pick must be a candidate label or none')
      return present(await comparer.choose(runIdOf(b), pick, typeof b.note === 'string' ? b.note.slice(0, 500) : undefined))
    },
    /** Why the pick won: known reasons and a short note. The next step of the conversation hears it. */
    async explain(b) {
      if (!(CANDIDATE_LABELS as readonly unknown[]).includes(b.pick)) throw new HttpError(400, 'pick must name the version being explained')
      const reasons = Array.isArray(b.reasons) ? b.reasons : []
      if (reasons.length > PICK_REASONS.length || reasons.some(reason => !(PICK_REASONS as readonly unknown[]).includes(reason))) throw new HttpError(400, 'reasons must be known pick reasons')
      if (b.note !== undefined && typeof b.note !== 'string') throw new HttpError(400, 'note must be text')
      return present(await comparer.explainChoice(runIdOf(b), reasons as PickReason[], typeof b.note === 'string' ? b.note : undefined, b.pick as CandidateLabel))
    },
    async preflight(b) { return { ...await comparer.adoptPreflight(runIdOf(b), reviewedPick(b.expectedPick)), protectedWorktreeApply: true } },
    async adopt(b) { return present(await comparer.adopt(runIdOf(b), b.mode === 'branch' ? 'branch' : b.mode === 'folder' ? 'folder' : 'worktree', reviewedPick(b.expectedPick))) },
    /**
     * Turn the conversation's folder into a Git repository so both versions
     * start from its files. `check: true` only reports whether it may.
     */
    async enableGit(b, signal) {
      const agent = await agentFor(b, signal)
      const cwd = agent.session.header.cwd
      if (!cwd) throw new HttpError(400, '这条对话没有目录')
      if (b.check === true) return checkEnableGit(cwd)
      try { await enableGit(cwd) }
      catch (error) { throw new HttpError(409, (error as Error).message) }
      return describeProject(cwd)
    },
    /** One file a version wrote. Before the reveal only results judged by their files can be read. */
    async candidateFile(b) {
      const r = await comparer.get(runIdOf(b))
      const c = r?.candidates.find((x) => x.label === label(b.label))
      if (r === undefined || c === undefined) throw new HttpError(404, '没有这个候选')
      if (!identitiesShown(r) && c.result !== 'files') throw new HttpError(403, '选择之后才能查看改动')
      if (typeof b.path !== 'string' || !(c.touchedFiles ?? []).includes(b.path)) throw new HttpError(404, '这一版没有写这个文件')
      return comparer.readResultFile(r.runId, c.label, b.path)
    },
    async cancelAdoption(b, signal) {
      const runId = runIdOf(b), record = await comparer.get(runId)
      if (!record) throw new HttpError(404, '没有这次比较')
      return present(await comparer.cancelAdoption(runId))
    },
    async revert(b) { return present(await comparer.revert(runIdOf(b))) },
    async recover(b) { return present(await comparer.recoverAdoption(runIdOf(b), b.action === 'keep' ? 'keep' : 'restore')) },
    async cancel(b) { const r = await comparer.cancel(runIdOf(b), label(b.label)); return r === undefined ? null : present(r) },
    async cleanup(b, signal) { return api.releaseCopies!(b, signal) },
    async copyCleanupPlan(b, signal) {
      const agent = await agentFor(b, signal)
      const runId = runIdOf(b), record = await comparer.get(runId)
      if (!record) throw new HttpError(404, '没有这次比较')
      return { ...await comparer.copyCleanupPlan(runId, signal), otherSession: !record.sessionId || record.sessionId !== agent.session.id }
    },
    async releaseCopies(b, signal) {
      const agent = await agentFor(b, signal)
      const runId = runIdOf(b), record = await comparer.get(runId)
      if (!record) throw new HttpError(404, '没有这次比较')
      if (record.sessionId && record.sessionId !== agent.session.id && b.confirmOtherSession !== true) throw new HttpError(409, '这次比较属于另一个对话，请明确确认后再释放副本。')
      if (typeof b.token !== 'string') throw new HttpError(400, '请先查看本次副本清单')
      return present(await comparer.releaseCopies(runId, b.token))
    },
    async shot(b) {
      const r = await comparer.get(runIdOf(b))
      const c = r?.candidates.find((x) => x.label === label(b.label))
      const file = b.mobile === true ? c?.mobileScreenshot : c?.screenshot
      if (file === undefined) throw new HttpError(404, 'no screenshot')
      return { dataUrl: `data:image/png;base64,${(await readFile(file)).toString('base64')}` }
    },
    /**
     * What a version did while it worked: thinking, tool calls and their
     * output. Before a blind pick, words that name its style are masked.
     * `summary: true` returns the counts and only the newest step, which says
     * what the version is doing while its steps are closed.
     */
    async trace(b) {
      const runId = runIdOf(b), r = await comparer.get(runId)
      const c = r?.candidates.find((x) => x.label === label(b.label))
      if (r === undefined || c === undefined) throw new HttpError(404, '没有这个候选')
      const stored = await comparer.readTrace(runId, c.label) ?? EMPTY_TRACE
      const blind = !identitiesShown(r)
      return traceView(stored, { blind, ...(c.strategy ? { strategy: c.strategy } : {}), ...(blind && c.label === 'S' ? { synthesisCandidates: r.candidates } : {}), summary: b.summary === true })
    },
    async patch(b) {
      const r = await comparer.get(runIdOf(b))
      const c = r?.candidates.find((x) => x.label === label(b.label))
      if (r === undefined || c?.patchFile === undefined) throw new HttpError(404, 'no patch')
      // An open comparison shows every change from the start; a blind one after the pick.
      if (!identitiesShown(r)) throw new HttpError(403, '选择之后才能查看改动')
      const text = await readFile(c.patchFile, 'utf8')
      return { sha256: c.patchSha256, truncated: text.length > 400_000, text: text.slice(0, 400_000) }
    },
    /** Local decision workbench: derived only from stored evidence after identities are revealed. */
    async workbench(b) {
      const record = await comparer.get(runIdOf(b))
      if (!record) throw new HttpError(404, '没有这次比较')
      if (!identitiesShown(record)) throw new HttpError(403, '选择之后才能查看差异地图、选型账本与分享包')
      const run = publicView(record) as any
      const all = (await store.listAll()).current.filter(identitiesShown).map(item => publicView(item) as any)
      return { evidence: buildEvidence(run), differences: buildDifferenceMap(run), ledger: buildLedger(all), recipes: await recipes.list(), generatedAt: Date.now() }
    },
    async saveRecipe(b) {
      const record = await comparer.get(runIdOf(b))
      if (!record) throw new HttpError(404, '没有这次比较')
      const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 80) : record.task.trim().slice(0, 28)
      const generated = recipeFromRun(record, name, Date.now())
      return recipes.save({ ...(generated as object), ...(typeof b.id === 'string' && /^[a-z0-9-]{1,80}$/.test(b.id) ? { id: b.id } : {}) })
    },
    async deleteRecipe(b) { return recipes.remove(b.id) },
    async rerunRecipe(b, signal) {
      const agent = await agentFor(b, signal)
      const recipe = (await recipes.list()).find(item => item.id === b.id)
      if (!recipe) throw new HttpError(404, '没有这个比较配方')
      const current = currentRoute(agent)
      const allowed = recipeForRun(recipe, current)
      if (allowed.blocked) throw new HttpError(409, allowed.blocked)
      const saved = await preferences.load(agent.session.id)
      const plan = comparisonPlan(saved, current, recipe.mode === 'cross-model' ? { mode: 'cross-model', models: recipe.routes as AgentRoute[], versions: recipe.versions } : { mode: 'same-model', versions: recipe.versions })
      const repo = await repoFor(agent, signal)
      const { tokenBudget: _savedBudget, ...recipePlan } = plan
      const started = await comparer.start({
        repo, task: recipe.task, ...recipePlan, ...(recipe.tokenBudget === undefined ? {} : { tokenBudget: recipe.tokenBudget }),
        hostContext: agent, sessionId: agent.session.id, origin: { kind: 'panel' }, generationMs: recipe.generationMs,
        windowsProcessCompat: saved.windowsProcessCompat ?? 'auto',
      })
      return present(started)
    },
    async nextRound(b, signal) {
      const agent = await agentFor(b, signal)
      const record = await comparer.get(runIdOf(b))
      if (!record || !identitiesShown(record)) throw new HttpError(409, '揭晓并采用当前优胜版后才能开始下一轮擂台')
      const winner = record.choice?.pick
      if (!winner || winner === 'none' || record.adoption?.state !== 'adopted' || record.adoption.label !== winner || record.adoption.mode !== 'worktree') throw new HttpError(409, '请先将当前优胜版采用到工作区，作为下一轮的共同起点；工作台不会替你自动采用或淘汰版本')
      if (record.baseline.repoRoot !== await repoFor(agent, signal)) throw new HttpError(409, '当前对话目录已变化，下一轮必须在原项目工作区继续')
      const followup = typeof b.followup === 'string' ? b.followup.trim() : ''
      if (!followup || followup.length > 4000) throw new HttpError(400, '请填写 1 到 4000 个字符的下一轮增量要求')
      const minutes = typeof b.generationMinutes === 'number' && Number.isFinite(b.generationMinutes) && b.generationMinutes >= 5 && b.generationMinutes <= 120 ? b.generationMinutes : record.budget.generationMs / 60_000
      const saved = await preferences.load(agent.session.id)
      const originals = record.candidates.filter(item => item.label !== 'S')
      const routes = originals.map(item => item.route)
      if (record.mode === 'cross-model' && routes.some(route => !route.model)) throw new HttpError(409, '原比较缺少完整路由，无法开始下一轮')
      const plan = comparisonPlan(saved, currentRoute(agent), record.mode === 'cross-model' ? { mode: 'cross-model', models: routes, versions: originals.length } : { mode: 'same-model', versions: originals.length })
      const { tokenBudget: _nextSavedBudget, ...nextPlan } = plan
      const started = await comparer.start({
        repo: record.baseline.repoRoot, task: record.task + '\n\n下一轮擂台增量要求（以已采用到工作区的上一轮优胜版为起点）：\n' + followup,
        ...nextPlan, hostContext: agent, sessionId: agent.session.id, follows: record.runId, origin: { kind: 'panel' }, generationMs: minutes * 60_000,
        ...(record.budget.tokenBudget === undefined ? {} : { tokenBudget: record.budget.tokenBudget }), windowsProcessCompat: saved.windowsProcessCompat ?? 'auto',
      })
      return present(started)
    },
    /** Prompt-assisted assembly using the existing independently verified S pipeline. */
    async assemble(b, signal) {
      const agent = await agentFor(b, signal)
      const runId = runIdOf(b), record = await comparer.get(runId)
      if (!record) throw new HttpError(404, '没有这次比较')
      const base = label(b.base)
      if (!base || base === 'S' || !record.candidates.some(item => item.label === base && item.stage === 'ready')) throw new HttpError(400, '请选择一份已完成的原方案作为底座')
      const parts = Array.isArray(b.parts) ? b.parts : []
      if (parts.length > 12) throw new HttpError(400, '一次最多指定 12 个移植来源')
      const wanted: string[] = []
      for (const part of parts) {
        if (part === null || typeof part !== 'object') throw new HttpError(400, '移植来源无效')
        const source = label((part as Record<string, unknown>).label)
        if (!source || source === 'S' || source === base || !record.candidates.some(item => item.label === source && item.stage === 'ready')) throw new HttpError(400, '移植来源必须是另一份已完成的原方案')
        const paths = Array.isArray((part as Record<string, unknown>).paths) ? ((part as Record<string, unknown>).paths as unknown[]) : []
        const clean = paths.map(item => {
          if (typeof item !== 'string' || !item.trim() || item.length > 300 || /(^|[/\\])[.][.]?([/\\]|$)/.test(item) || /^([A-Za-z]:|[/\\])/.test(item)) throw new HttpError(400, '移植文件必须是方案内的相对路径')
          return item.trim().replaceAll('\\', '/')
        }).slice(0, 20)
        wanted.push(source + '：' + (clean.length ? '仅移植 ' + clean.join('、') : '移植你认为合适的模块或交互') + '。')
      }
      const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 500) : ''
      const preference = '装配台请求：以方案 ' + base + ' 为底座，尽量保留底座的文件结构、模块边界与交互。' + (wanted.length ? '\n候选来源与其他候选隔离：\n' + wanted.join('\n') : '\n仅做保守整合，不引入未指明的改动。') + '\n这是说明式移植，不是直接 cherry-pick；每项来源应注明出处。遇到冲突、缺失或无法移植时明确说明并保留底座行为。' + (notes ? '\n补充要求：' + notes : '')
      return present(await synthesizeForCaller(comparer, agent, runId, preference, currentRoute, signal))
    },
    async sharePack(b) {
      const record = await comparer.get(runIdOf(b))
      if (!record) throw new HttpError(404, '没有这次比较')
      if (!identitiesShown(record)) throw new HttpError(403, '选择并揭晓后才能导出匿名盲评包，避免泄露风格与模型身份')
      const pack = createSharePack(publicView(record) as any, { exportedAt: Date.now() })
      return { pack, html: renderSharePackHtml(pack), filename: 'agent-compare-' + record.runId + '-blind-review.html' }
    },

  }

  assertComparisonActionRoutes(api)

  ctx.inject(['webServer', 'connection'], (web) => web.effect(() => web.webServer.register({
    kind: 'prefix',
    path: ROUTE,
    auth: 'required',
    handler: async (req, res, peer) => {
      const rejection = await routeRejection(req, web.connection, peer)
      if (rejection === 503) return json(res, 503, { ok: false, error: 'comparison route admission unavailable', code: 'comparison_route_unavailable' })
      if (rejection !== undefined) return json(res, rejection, { ok: false, error: 'forbidden', code: 'comparison_auth_required' })
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'method not allowed' })
      const method = new URL(req.url ?? '/', 'http://dsh.internal').pathname.slice(ROUTE.length + 1)
      const handler = Object.hasOwn(api, method) ? api[method] : undefined
      if (handler === undefined) return json(res, 404, { ok: false, error: `unknown method ${method}` })
      const ctl = new AbortController()
      res.once('close', () => { if (!res.writableEnded) ctl.abort() })
      try {
        const body = await readBody(req)
        const value = await dispatchComparisonAction({ method, comparer, caller: () => agentFor(body, ctl.signal), runId: () => runIdOf(body), confirmation: body.confirmOtherSession, signal: ctl.signal }, () => handler(body, ctl.signal))
        json(res, 200, { ok: true, value })
      } catch (error) {
        const status = error instanceof HttpError || error instanceof SessionAccessError ? error.status : error instanceof HistoryQueryError ? 400 : error instanceof RecordUnavailableError || error instanceof ChoiceChangedError || (error as Error).name === 'BusyError' ? 409 : 500
        json(res, status, { ok: false, error: (error as Error).message, ...(error instanceof HttpError && error.code ? { code: error.code } : {}) })
      }
    },
  }), 'agent-compare: /agent-compare/api routes'))
}

/** The settings strip's description of a conversation's directory (see `describeProject`). */
interface ProjectDescription {
  readonly path: string
  readonly supported: boolean
  readonly workspace: 'repository' | 'folder'
  readonly profile?: ProjectProfile
  readonly projectPath?: string
  readonly reason?: string
  readonly warning?: string
  /** `node-web`: the server script both versions are shown with. */
  readonly script?: 'dev' | 'start'
  /** Why the project's package.json cannot be used this time (no install). */
  readonly packageNote?: string
  /** A folder outside Git that may become a repository, so both versions start from its files. */
  readonly canEnableGit?: boolean
  /** The package manager is missing and the private Node.js install would provide it: what would be installed, and where. */
  readonly runtimeInstall?: RuntimeInstallPlan
  /** The private Node.js runtime that project commands use. */
  readonly runtimeVersion?: string
}

/** Whether `child` is `parent` or below it, compared the way the platform compares paths. */
export function insideDirectory(parent: string, child: string | undefined): boolean {
  if (!child) return false
  const fold = (value: string): string => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value)
  const relative = path.relative(fold(parent), fold(child))
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

function json(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}
