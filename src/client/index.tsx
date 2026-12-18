import { LocationControl } from './location.js'
/**
 * Comparison controls and two live candidates belong in the conversation.
 * The settings page opens history and guidance. Labels stay A/B until a choice.
 *
 * HTTP goes through the page base (`document.baseURI`): in the desktop shell
 * the page is `dsh-app://app/` and the shell forwards plugin paths to the Host
 * same-origin; a root-absolute or Host-origin URL would break there.
 *
 * Colours, radii and shadows come from DSH's own `--dsw-*` tokens (with
 * fallbacks for other hosts), so the sheet follows the active theme.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { CSS } from './styles.js'
import { readApiResponse } from './api-response.js'
import { modelListResponse, setupResponse } from './setup-response.js'
import type { Route, Setup, Cand, Run, CopyPlan, ListResult, ModelItem } from './model.js'
import { PIPELINE, STAGE_TEXT, ERROR_STAGE, STATE_TEXT, ACTIVE, LIVE_POLL, REVEALED, fmt, elapsed, busyStage, routeText, when, StagePill, Track, Checks, Verdict } from './candidate-evidence.js'
import { t, currentLocale, localeSnapshot, subscribeLocale } from './i18n.js'
import { LanguageControl, Diagnostic } from './language.js'
import { runIdFromToolResult } from './tool-result.js'
import { clientCapabilities } from './capabilities.js'
import { WindowsProcessControl, WindowsProcessEvidence } from './windows-compat.js'
import { ConversationContextControl, selectedDigests, type ContextMode, type SelectedMessage } from './conversation-context.js'
import { CopyButton, FilesView, ProjectDirectory, ProjectNotes, ResultView } from './results.js'
import { TokenBudget, TokenNotice, UsageEstimate } from './token-budget.js'
import { BlindControl, MAX_VERSIONS, MIN_VERSIONS, revealedStyleName, Segmented, StyleSwatch, StyleCombos, StyleHabit, StylePicker, StyleSlots, stylesFor, VersionsControl, type StyleChoice } from './style-picker.js'
import { LABELS, MAX_PICK_NOTE, PICK_REASONS, type Label, type PickReason, type StyleStat } from './model.js'
import { Ambient, attachFx, burst, RunRing } from './fx.js'
import { runningTool, LiveSteps, ReplyBlock, StepsPanel, StepsToggle, useTrace, Whale, WhaleFace } from './agent-view.js'
import { STYLE_CATALOG } from './style-catalog.js'
import { Banner, ChangeSummary, DiffViewer, FailureMark, ReviewPaths } from './review.js'
import { StaleBackendNotice } from './version.js'
import { canRequestSynthesis, SynthesisControl } from './synthesis.js'
import { DecisionWorkbench } from './workbench.js'
export const name = 'agent-compare-client'
export const inject = ['slots', 'remote', 'remote.commands']
interface SlotsLike {
  inject(name: string, cb: () => () => void): () => void
  register(spec: Record<string, unknown>, component: React.ComponentType<any>): () => void
  scope?(name: 'session'): { current?: { getSnapshot?(): unknown; subscribe?(listener: () => void): (() => void) | { dispose(): void } } } | undefined
}
interface ClientCtx { slots: SlotsLike; effect?(fn: () => () => void): void }
async function call<T>(method: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const url = new URL(`agent-compare/api/${method}`, document.baseURI.replace(/[?#].*$/, '').replace(/[^/]*$/, ''))
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), ...(signal ? { signal } : {}) })
  return readApiResponse<T>(res)
}
// ---- tiny shared store: which session's sheet is open, optionally on one run ----
type Tab = 'history' | 'guide'
interface OpenSheet { sessionId: string; runId?: string; tab?: Tab; trigger?: HTMLElement }
const reloadSheetKey = Symbol.for('dsh-agent-compare.sheet-reload')
type ReloadSheet = { view: Omit<OpenSheet, 'trigger'>; expires: number }
type SheetDocument = Document & { [reloadSheetKey]?: ReloadSheet }
const reloadWindowMs = 5_000
let openSession: OpenSheet | undefined
let focusComposerOnClose: string | undefined
const listeners = new Set<() => void>()
function setOpen(sessionId: string | undefined, runId?: string, tab?: Tab, trigger?: HTMLElement): void {
  openSession = sessionId === undefined ? undefined : { sessionId, ...(runId ? { runId } : {}), ...(tab ? { tab } : {}), ...(trigger ? { trigger } : {}) }
  for (const l of listeners) l()
}
function useOpen(): typeof openSession {
  return useSyncExternalStore(useCallback(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, []), () => openSession, () => undefined)
}
function rememberSheetForReload(): void {
  if (!openSession || typeof document === 'undefined') return
  const owner = document as SheetDocument
  const { sessionId, runId, tab } = openSession
  // DSH can replace this module within the same page. Hand over the view
  // briefly, without retaining an old element or restoring pending actions.
  const saved: ReloadSheet = {
    view: { sessionId, ...(runId ? { runId } : {}), ...(tab ? { tab } : {}) },
    expires: performance.now() + reloadWindowMs,
  }
  owner[reloadSheetKey] = saved
  setTimeout(() => { if (owner[reloadSheetKey] === saved) delete owner[reloadSheetKey] }, reloadWindowMs)
}
function takeSheetAfterReload(): OpenSheet | undefined {
  if (typeof document === 'undefined') return undefined
  const owner = document as SheetDocument
  const saved = owner[reloadSheetKey]
  delete owner[reloadSheetKey]
  return saved && saved.expires >= performance.now() ? saved.view : undefined
}
// ---- the session's composer, reached through DSH's conversation service ----
interface InputShell {
  readonly projection?: { readonly clipboardText?: string }
  readonly state?: { getSnapshot(): { draft: string; draftRev: number; phase: string; claim?: { name: string; token: string }; attachmentIds?: readonly unknown[] }; subscribe?(fn: () => void): () => void }
  beginCommand?(claim: { name: string; token: string; hint: string; submit(args: string): Promise<{ kind: string; text?: string }> }, span: { start: number; end: number; draftRev: number }): boolean
  focus?(): void
}
interface SessionScope { get?(name: string): unknown; bail?(scope: SessionScope, event: string, request: unknown): unknown }
interface RemoteCommands { execute(sessionId: string, line: string, attachments: readonly unknown[]): Promise<{ ok: boolean; error?: { message?: string }; value?: { result: { kind: 'success' | 'error'; text?: string } } }> }
let clientCtx: { get?(name: string): unknown; remote?: { commands?: RemoteCommands }; events?: { dispatch(mode: 'emit', args: unknown[]): Iterable<(...args: unknown[]) => unknown> } } | undefined
let clientSlots: SlotsLike | undefined
let closeHostSettings: (() => void) | undefined
// The settings page belongs to the whole app. Follow the host's live session
// scope when it is available, and fall back to the last composer we rendered.
let rememberedSession: string | undefined
const activeSessionListeners = new Set<() => void>()
function sessionIdFrom(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined
  const binding = value as { key?: unknown; props?: { sessionId?: unknown } }
  if (typeof binding.key === 'string' && binding.key) return binding.key
  if (typeof binding.props?.sessionId === 'string' && binding.props.sessionId) return binding.props.sessionId
  return undefined
}
function rememberSession(sessionId: string | undefined): void {
  if (!sessionId || sessionId === rememberedSession) return
  rememberedSession = sessionId
  for (const listener of activeSessionListeners) listener()
}
function sessionObservable() {
  try { return clientSlots?.scope?.('session')?.current } catch { return undefined }
}
function activeSessionId(): string | undefined {
  let live: string | undefined
  try { live = sessionIdFrom(sessionObservable()?.getSnapshot?.()) } catch { /* fall through */ }
  if (!live) {
    try {
      const service = clientCtx?.get?.('uiSession') as { adapter?: { current?: { getSnapshot?(): unknown } } } | undefined
      live = sessionIdFrom(service?.adapter?.current?.getSnapshot?.())
    } catch { /* an older host keeps the composer fallback */ }
  }
  return live ?? rememberedSession
}
function subscribeActiveSession(listener: () => void): () => void {
  activeSessionListeners.add(listener)
  let unsubscribe: (() => void) | undefined
  try {
    const off = sessionObservable()?.subscribe?.(listener)
    if (typeof off === 'function') unsubscribe = off
    else if (off && typeof off.dispose === 'function') unsubscribe = () => off.dispose()
  } catch { /* the fallback notifies when a composer reports its session */ }
  return () => { activeSessionListeners.delete(listener); unsubscribe?.() }
}
function useActiveSessionId(): string | undefined {
  return useSyncExternalStore(subscribeActiveSession, activeSessionId, () => undefined)
}
function sessionScope(sessionId: string): SessionScope | undefined {
  try {
    const sessions = clientCtx?.get?.('sessions') as { scope?(id: string): SessionScope | undefined } | undefined
    return typeof sessions?.scope === 'function' ? sessions.scope(sessionId) : undefined
  } catch { return undefined }
}
function inputShell(sessionId: string): InputShell | undefined {
  try {
    const actx = sessionScope(sessionId)
    const conversation = actx?.get?.('conversation') as { input?: { for?(scope: unknown): InputShell } } | undefined
    return conversation?.input?.for?.(actx)
  } catch {
    return undefined
  }
}
function inputSnapshot(sessionId: string): ReturnType<NonNullable<InputShell['state']>['getSnapshot']> | undefined {
  try { return inputShell(sessionId)?.state?.getSnapshot?.() } catch { return undefined }
}
function clientSupport(sessionId: string) {
  return clientCapabilities(inputShell(sessionId), sessionScope(sessionId), clientCtx?.remote?.commands)
}
function clientSupportMessage(sessionId: string): string | undefined {
  const support = clientSupport(sessionId)
  return support.ok ? undefined : t("当前 DSH 输入接口不兼容：") + support.missing.join('、') + t("。请升级或回退至已验证的 DSH 版本；草稿和比较记录保留。")
}
function returnToComposer(sessionId: string): void {
  // The dialog belongs to the app overlay, so leaving it from settings must
  // also dismiss the host settings surface before focusing the conversation.
  closeHostSettings?.()
  if (openSession) { focusComposerOnClose = sessionId; setOpen(undefined) }
  else inputShell(sessionId)?.focus?.()
}
interface AbPreferences { enabled: boolean; mode: 'same-model' | 'cross-model'; generationMinutes: number; tokenBudget?: number; models: Route[]; versions?: number; styles?: StyleChoice[]; crossStyle?: StyleChoice; blind?: boolean; exampleKind?: 'quick' | 'full'; windowsProcessCompat?: 'auto' | 'off'; contextMode?: ContextMode; contextTurns?: number; dismissedRunId?: string }
const versionsOf = (p: AbPreferences): number => Math.min(MAX_VERSIONS, Math.max(MIN_VERSIONS, p.versions ?? MIN_VERSIONS))
/** Saved settings with a new number of versions: styles and model slots follow. */
function withVersions(p: AbPreferences, versions: number): AbPreferences {
  const models = Array.from({ length: Math.max(MIN_VERSIONS, versions, p.models.length) }, (_, i) => p.models[i] ?? {}).slice(0, MAX_VERSIONS)
  return { ...p, versions, styles: stylesFor(versions, p.styles), models }
}
/** Selected messages stay in this conversation's composer memory until submission. */
interface AbMode { preferences: AbPreferences; version: number; loaded: boolean; loading: boolean; collapsed: boolean; saving: number; runId?: string; refreshVersion?: number; dismissedRunId?: string; pendingDismissedRunId?: string; pendingDismissedChanges?: Partial<AbPreferences>; autoCollapsedRunId?: string; contextSelection: SelectedMessage[]; error?: string; saveError?: string; submitError?: string; pending: Promise<void>; listeners: Set<() => void> }
const modes = new Map<string, AbMode>()
const registeredShells = new WeakSet<InputShell>()
function modeFor(sessionId: string): AbMode {
  let mode = modes.get(sessionId)
  if (!mode) { mode = { preferences: { enabled: false, mode: 'same-model', generationMinutes: 30, models: [{}, {}] }, version: 0, loaded: false, loading: false, collapsed: startWithSettingsFolded(), saving: 0, contextSelection: [], pending: Promise.resolve(), listeners: new Set() }; modes.set(sessionId, mode) }
  return mode
}
function publishMode(mode: AbMode): void { mode.version++; for (const update of mode.listeners) update() }
function savedPreferences(value: unknown): AbPreferences {
  const preferences = value as AbPreferences | undefined
  const isStyle = (choice?: StyleChoice): boolean =>
    typeof choice?.id === 'string' && (choice.note === undefined || typeof choice.note === 'string')
  if (!preferences || typeof preferences.enabled !== 'boolean' ||
    (preferences.mode !== 'same-model' && preferences.mode !== 'cross-model') ||
    !Number.isFinite(preferences.generationMinutes) || preferences.generationMinutes < 5 || preferences.generationMinutes > 120 ||
    (preferences.tokenBudget !== undefined && (!Number.isSafeInteger(preferences.tokenBudget) || preferences.tokenBudget < 1 || preferences.tokenBudget > Math.floor(Number.MAX_SAFE_INTEGER / MAX_VERSIONS))) ||
    !Array.isArray(preferences.models) || preferences.models.length < MIN_VERSIONS ||
    preferences.models.length > MAX_VERSIONS || preferences.models.some(route => !route || typeof route !== 'object' || Array.isArray(route)) ||
    (preferences.versions !== undefined && (!Number.isSafeInteger(preferences.versions) || preferences.versions < MIN_VERSIONS || preferences.versions > MAX_VERSIONS)) ||
    (preferences.styles !== undefined && (!Array.isArray(preferences.styles) || !preferences.styles.every(isStyle))) ||
    (preferences.crossStyle !== undefined && !isStyle(preferences.crossStyle)) ||
    (preferences.dismissedRunId !== undefined && !/^[a-f0-9]{8}$/.test(preferences.dismissedRunId))) {
    throw new Error("保存的比较设置无法读取。")
  }
  return preferences
}
async function loadMode(sessionId: string): Promise<void> {
  const mode = modeFor(sessionId)
  if (mode.loading) return
  mode.loading = true; delete mode.error; publishMode(mode)
  try {
    mode.preferences = savedPreferences(await call('preferences', { sessionId }))
    mode.loaded = true
    if (!mode.pendingDismissedRunId) mode.dismissedRunId = mode.preferences.dismissedRunId
    // A close clicked while settings were still loading must still survive a reload.
    const dismissedRunId = mode.pendingDismissedRunId
    if (dismissedRunId) {
      const changes = mode.pendingDismissedChanges ?? {}
      delete mode.pendingDismissedRunId
      delete mode.pendingDismissedChanges
      saveMode(sessionId, { ...mode.preferences, ...changes, dismissedRunId })
    }
  } catch (e) { mode.error = (e as Error).message }
  finally { mode.loading = false; publishMode(mode) }
}
function saveMode(sessionId: string, next: AbPreferences): void {
  const mode = modeFor(sessionId)
  if (!mode.loaded) return
  mode.preferences = next
  mode.saving++
  delete mode.error
  delete mode.saveError
  const pending: Promise<void> = mode.pending.catch(() => {}).then(async () => {
    try {
      await call('preferences', { sessionId, value: next })
    } catch (error) {
      if (mode.pending === pending) mode.saveError = t("设置未保存：{0}", { 0: (error as Error).message })
      throw error
    } finally {
      mode.saving--
      publishMode(mode)
    }
  })
  mode.pending = pending
  publishMode(mode)
  void pending.catch(() => {})
}
/** Dismiss this run's resident bar for the conversation and persist that choice in the conversation's settings. */
function dismissRun(sessionId: string, runId: string, changes: Partial<AbPreferences> = {}): void {
  const mode = modeFor(sessionId)
  mode.dismissedRunId = runId
  if (mode.loaded) { saveMode(sessionId, { ...mode.preferences, ...changes, dismissedRunId: runId }); return }
  mode.pendingDismissedRunId = runId
  mode.pendingDismissedChanges = changes
  publishMode(mode)
}
function useAbMode(sessionId: string | undefined): AbMode {
  const mode = modeFor(sessionId ?? '')
  const subscribe = useCallback((update: () => void) => {
    mode.listeners.add(update)
    const state = sessionId ? inputShell(sessionId)?.state : undefined
    const unsubscribe = typeof state?.subscribe === 'function' ? state.subscribe(update) : undefined
    return () => { mode.listeners.delete(update); unsubscribe?.() }
  }, [mode, sessionId])
  const snapshot = useCallback(() => {
    const state = sessionId ? inputSnapshot(sessionId) : undefined
    return JSON.stringify([mode.version, state?.draftRev, state?.phase, state?.claim?.name])
  }, [mode, sessionId])
  // Separate host slots use separate React roots. Recheck after subscribing so
  // a settings read between render and subscription cannot leave one root stale.
  useSyncExternalStore(subscribe, snapshot, snapshot)
  useEffect(() => { if (sessionId && !mode.loaded && !mode.loading) void loadMode(sessionId) }, [mode, sessionId])
  return mode
}
async function startComparison(sessionId: string, task: string, example = false): Promise<{ kind: 'success' | 'error'; text?: string }> {
  const mode = modeFor(sessionId)
  const preferences = mode.preferences
  if (!mode.loaded) return { kind: 'error', text: t("比较设置尚未读取，请稍后重试") }
  await mode.pending
  const support = clientSupport(sessionId)
  if (!support.canExecute || (!example && !support.ok)) return { kind: 'error', text: clientSupportMessage(sessionId) ?? t("会话命令执行接口不可用，请检查 DSH 版本。") }
  const setup = setupResponse(await call('setup', { sessionId }))
  if (setup.capabilities?.ok === false) return { kind: 'error', text: t("当前 DSH ") + (setup.dshVersion ?? t("（版本未知）")) + t(" 缺少比较所需接口：") + setup.capabilities.missing.join('、') + t("。请升级或回退至已验证的版本；草稿保留。") }
  if (preferences.tokenBudget !== undefined && setup.tokenBudgetSupported !== true) return { kind: 'error', text: t('当前宿主不支持用量控制，请关闭每版 token 阈值后重试。') }
  if (!example && setup.project?.runtimeInstall) return { kind: 'error', text: t("还差一步：请先在设置区点「一键安装运行环境」。草稿会保留。") }
  if (!example && setup.project?.supported === false) return { kind: 'error', text: t("当前项目不受支持：") + (setup.project.reason ?? t("这个项目暂时无法比较。")) + t(" 草稿保留，也可以试跑内置示例。") }
  const remote = clientCtx?.remote?.commands
  if (!remote) throw new Error(t("会话命令执行器不可用，请重新打开对话"))
  const contextIds = !example && (preferences.contextMode ?? 'recent') === 'selected' ? { contextIds: mode.contextSelection.map(entry => entry.id), contextDigests: selectedDigests(mode.contextSelection) } : {}
  const result = await remote.execute(sessionId, `/ab @ui ${JSON.stringify({ version: 1, task, example, preferences, ...contextIds })}`, [])
  if (!result.ok) throw new Error(result.error?.message ?? t("比较未能进入会话"))
  if (!result.value) throw new Error(t("比较命令未注册，请检查插件是否已加载"))
  const outcome = result.value.result
  const args = ['command/executed', sessionId, 'ab', outcome]
  // Match the host's local acknowledgment; it is separate from durable command events.
  try {
    if (typeof clientCtx?.events?.dispatch === 'function') for (const listener of clientCtx.events.dispatch('emit', args)) {
      try {
        const returned = listener(sessionId, 'ab', outcome)
        if (returned && typeof (returned as Promise<unknown>).then === 'function') void Promise.resolve(returned).catch(() => {})
      } catch { /* A notification observer cannot change command admission. */ }
    }
  } catch { /* An unavailable notification seam cannot undo an admitted command. */ }
  if (outcome.kind === 'success') {
    mode.runId = /运行 ([0-9a-f]{8})/.exec(outcome.text ?? '')?.[1]
    mode.collapsed = true; publishMode(mode)
    return { kind: 'success' }
  }
  return outcome
}
/**
 * Start a comparison from the composer. A new conversation has no transcript
 * to hold the command's error card, and DSH keeps the draft without saying
 * why, so a refusal is also shown beside the settings until dismissed.
 */
async function executeComparison(sessionId: string, task: string, example = false, announce = false): Promise<{ kind: 'success' | 'error'; text?: string }> {
  const mode = modeFor(sessionId)
  if (mode.submitError !== undefined) { delete mode.submitError; publishMode(mode) }
  // Callers with their own error display (the example button, the guide, a rerun) do not announce.
  if (!announce) return startComparison(sessionId, task, example)
  let outcome: { kind: 'success' | 'error'; text?: string }
  try { outcome = await startComparison(sessionId, task, example) }
  catch (error) { mode.submitError = (error as Error).message || t("比较未能进入会话"); publishMode(mode); throw error }
  if (outcome.kind === 'error') { mode.submitError = outcome.text || t("比较未能进入会话"); publishMode(mode) }
  return outcome
}
function enterMode(sessionId: string): boolean {
  const shell = inputShell(sessionId), state = inputSnapshot(sessionId)
  if (typeof shell?.beginCommand !== 'function' || !state || !['plain', 'claimed'].includes(state.phase) || (state.claim && state.claim.name !== 'ab')) return false
  const applied = shell.beginCommand({ name: 'ab', token: '/ab ', hint: t("只需写需求；模型与时长在上方选择"), submit: (task) => executeComparison(sessionId, task, false, true) }, { start: 0, end: state.claim?.name === 'ab' ? 1 : 0, draftRev: state.draftRev })
  if (!applied) return false
  // DSH can reuse the first space of a pre-existing draft as its command separator.
  // Give the chip its own space without replacing any text, references or attachments.
  if (!state.claim && state.draft.startsWith(' ')) {
    const claimed = shell.state?.getSnapshot()
    if (claimed?.claim?.name === 'ab' && claimed.draft === '/ab' + state.draft) {
      const scope = sessionScope(sessionId)
      const span = { start: 1, end: 1, draftRev: claimed.draftRev }
      if (scope?.bail?.(scope, 'slash/input-insert-text', { span, text: ' ' }) !== true) {
        scope?.bail?.(scope, 'slash/input-consume-token', { guard: { kind: 'span', span: { ...span, start: 0 } } })
        return false
      }
    }
  }
  registeredShells.add(shell)
  return true
}
function leaveMode(sessionId: string): boolean {
  const scope = sessionScope(sessionId), state = inputSnapshot(sessionId)
  if (!state || !['plain', 'claimed'].includes(state.phase)) return false
  if (state.claim?.name !== 'ab') return true
  // In detect coordinates the chip is one unit. Consume its separator only when present.
  const end = state.claim.token === '/ab ' && state.draft.startsWith('/ab ') ? 2 : 1
  return scope?.bail?.(scope, 'slash/input-consume-token', { guard: { kind: 'span', span: { start: 0, end, draftRev: state.draftRev } } }) === true
}
/** Re-render every second while `on`, for live elapsed times. */
function useTick(on: boolean): void {
  const [, set] = useState(0)
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => { if (!document.hidden) set(n => n + 1) }, 1000)
    return () => clearInterval(t)
  }, [on])
}
// ---- copy ----
// ---- styles (scoped by the .ac- prefix) ----
function interfaceDirection() {
  const lang = currentLocale()
  return { lang, dir: lang === 'ar' ? 'rtl' : 'ltr' }
}

function Styles(): React.ReactElement {
  // The effects follow the root this style sheet sits in.
  const sheet = useRef<HTMLStyleElement>(null)
  useEffect(() => {
    const root = sheet.current?.parentElement?.closest('.ac-root')
    return root instanceof HTMLElement ? attachFx(root) : undefined
  }, [])
  return <style ref={sheet}>{CSS}</style>
}
const IconClose = (): React.ReactElement => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
)
const IconExternal = (): React.ReactElement => (
  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M9 3h4v4M13 3L7.5 8.5M12 9.5V12a1 1 0 01-1 1H4a1 1 0 01-1-1V5a1 1 0 011-1h2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
)
function Screenshots({ runId, c, busy, act, device }: { runId: string; c: Cand; busy: boolean; act: Act; device: PreviewDevice }): React.ReactElement {
  const mobile = device === 'phone', key = `${runId}/${c.label}/${mobile ? 'phone' : 'desktop'}`
  const available = mobile ? c.hasMobileScreenshot : c.hasScreenshot
  const description = t("候选 {0} {1}验收截图", { 0: c.label, 1: mobile ? t("手机") : t("桌面") })
  const [image, setImage] = useState<{ key: string; loading: boolean; url?: string; error?: string }>({ key, loading: !!available })
  const [retry, setRetry] = useState(0)
  const [original, setOriginal] = useState<{ key: string; value: boolean }>({ key, value: false })
  const natural = original.key === key && original.value
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    setImage({ key, loading: !!available })
    if (available) call<{ dataUrl: string }>('shot', { runId, label: c.label, ...(mobile ? { mobile: true } : {}) }, controller.signal).then(r => {
      if (active) setImage({ key, loading: false, url: r.dataUrl })
    }, (error: Error) => { if (active) setImage({ key, loading: false, error: error.message }) })
    return () => { active = false; controller.abort() }
  }, [key, runId, c.label, mobile, available, retry])
  const current = image.key === key ? image : { key, loading: !!available }
  const reopen = c.canReopenPreview
    ? <button className="ac-btn primary sm" disabled={busy} onClick={() => act('reopenPreview', { label: c.label })}>{t("重新打开预览")}</button>
    : null
  return (
    <div className="ac-shotwrap">
      <div className="ac-shotbar ac-shottools"><span>{mobile ? t("手机验收截图 · 静态记录") : t("桌面验收截图 · 静态记录")}</span>{reopen}{current.url && <button className="ac-text-btn" aria-pressed={natural} onClick={() => setOriginal({ key, value: !natural })}>{natural ? t("适应宽度") : t("原始尺寸")}</button>}</div>
      {current.loading ? <div className="ac-empty" role="status">{t("正在读取")}{description}…</div>
        : current.error ? <div className="ac-empty" role="alert">{t("截图读取失败：")}{current.error}<button className="ac-btn sm" onClick={() => setRetry(n => n + 1)}>{t("重试读取截图")}</button></div>
        : current.url ? <div className={`ac-shot${natural ? ' natural' : ''}`} tabIndex={0} role="region" aria-label={description}>
          <img className={mobile ? 'm' : ''} src={current.url} alt={description} onError={() => setImage({ key, loading: false, error: t("图片无法显示，请重试读取。") })} />
        </div> : <div className="ac-empty">{t("此记录没有")}{mobile ? t("手机") : t("桌面")}{t("验收截图。")}</div>}
    </div>
  )
}
/** What the agent is doing right now, so a slow run reads as slow rather than stuck. */
type PreviewDevice = 'adaptive' | 'desktop' | 'phone'
function LivePreview({ run, c, revealed, device, compact, dense = false }: { run: Run; c: Cand; revealed: boolean; device: PreviewDevice; compact: boolean; dense?: boolean }): React.ReactElement {
  const holder = useRef<HTMLDivElement>(null)
  const [showSource, setShowSource] = useState(false)
  const hasSource = revealed && !!c.touchedFiles?.length
  const sourceOpen = hasSource && showSource
  let address = ''
  try {
    const url = new URL(c.previewUrl ?? '')
    if (url.protocol === 'http:' || url.protocol === 'https:') address = url.host
  } catch { /* The preview may not have an address yet. */ }
  const [width, setWidth] = useState(0)
  // Three or more versions side by side get shorter adaptive pages, so every one stays in view.
  const size = device === 'adaptive' ? { width: Math.max(240, width - 24), height: compact ? (dense ? 300 : 320) : (dense ? 300 : 480) } : device === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 }
  useLayoutEffect(() => {
    const el = holder.current
    if (!el) return
    const measure = (): void => { if (el.clientWidth > 0) setWidth(el.clientWidth) }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const scale = width === 0 ? 1 : Math.min(1, Math.max(1, width - 24) / size.width)
  return <div ref={holder} className="ac-preview-stage">
    <div className="ac-browser-bar">
      <span className="ac-browser-lights" aria-hidden="true"><i/><i/><i/></span>
      <span dir="auto">{address || t("页面预览")}</span>
      {hasSource && <button type="button" aria-pressed={sourceOpen} onClick={() => setShowSource(!sourceOpen)}>{sourceOpen ? t("实时页面") : t("源码")}</button>}
    </div>
    {sourceOpen && <FilesView key={run.runId + c.label} run={run} c={c} call={call} source/>}
    <div className="ac-preview-surface" hidden={sourceOpen} style={{ width: size.width * scale, height: size.height * scale }}>
    <iframe className="ac-frame" title={t("候选 {0} 的运行页面", { 0: c.label })} src={c.previewUrl} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads" style={{ width: size.width, height: size.height, transform: `scale(${scale})` }} />
  </div></div>
}
function PatchReview({ runId, label, stats }: { runId: string; label: Label; stats: NonNullable<Cand['patchStats']> }): React.ReactElement {
  const [patch, setPatch] = useState<{ text: string; sha256?: string; truncated: boolean }>()
  const [error, setError] = useState<string>()
  const read = (): void => { setError(undefined); call<NonNullable<typeof patch>>('patch', { runId, label }).then(setPatch, (e: Error) => setError(e.message)) }
  return <details className="ac-details ac-patch" onToggle={(e) => { if (e.currentTarget.open && !patch) read() }}><summary>{t("查看 ")}{label}{t(" 的代码改动")}</summary>
    {error ? <div role="alert"><Diagnostic text={error} /> <button className="ac-text-btn" onClick={read}>{t("重试")}</button></div> : !patch ? <p className="ac-meta">{t("正在读取补丁…")}</p> : <>
      <div className="ac-meta">SHA-256 {patch.sha256 ?? t("未知")}{patch.truncated ? t(" · 补丁较大，当前仅显示前 400,000 个字符，请另存分支进行完整审查。") : ''}</div>
      <ChangeSummary stats={stats}/>
      {patch.text ? <DiffViewer text={patch.text} label={label}/> : <p>{t("没有文本改动")}</p>}
    </>}
  </details>
}
/** A candidate set aside while narrowing down: one line, restorable. Nothing in the record changes. */
function ExcludedCard({ c, onRestore }: { c: Cand; onRestore(): void }): React.ReactElement {
  return <section className="ac-card ac-card-excluded" data-label={c.label} aria-label={t("候选 {0}（已排除）", { 0: c.label })}>
    <div className="ac-row"><span className="ac-label">{c.label}</span><span className="ac-meta">{t("已排除，暂不比较")}</span><span className="ac-spacer" /><button type="button" className="ac-text-btn" onClick={onRestore}>{t("恢复 {0}", { 0: c.label })}</button></div>
  </section>
}
function CandidateCard({ run, c, revealed, picked, busy, act, device, compact, hidden, onExclude, dense = false }: { run: Run; c: Cand; revealed: boolean; picked: boolean; busy: boolean; act: Act; device: PreviewDevice; compact: boolean; hidden?: boolean; onExclude?: () => void; dense?: boolean }): React.ReactElement {
  const usage = !revealed ? undefined : c.usage?.kind !== 'reported' ? t("用量未知") : [
    c.usage.totalTokens === undefined ? t("总用量未知") : `${c.usage.totalTokens.toLocaleString(currentLocale())} tokens`,
    ...([['inputTokens', t("未缓存输入")], ['outputTokens', t("输出")], ['cacheReadTokens', t("缓存读取")], ['cacheWriteTokens', t("缓存写入")]] as const)
      .flatMap(([key, label]) => c.usage?.kind === 'reported' && c.usage[key] !== undefined ? [`${label} ${c.usage[key].toLocaleString(currentLocale())}`] : []),
  ].join(' · ')
  const live = c.previewUrl !== undefined && !['failed', 'cancelled', 'interrupted'].includes(c.stage)
  const step = busyStage(c.stage) && c.stage !== 'stopping' ? PIPELINE.findIndex((p) => p.stage === c.stage) + 1 : 0
  const [stepsOpen, setStepsOpen] = useState(false)
  const trace = useTrace(run, c, call, stepsOpen)
  const stepsId = `ac-steps-${run.runId}-${c.label}`
  // An answer is its own result; any other reply sits beside the page or files.
  const reply = c.result === 'answer' ? undefined : c.reply ?? (revealed ? c.summary : undefined)
  const action = runningTool(trace)
  const waitingText = c.stage === 'cancelled' ? t("已停止") : c.stage === 'stopping' ? t("正在停止并回收资源…")
    : step > 0 ? t("第 {0}/{1} 步 · {2}", { 0: step, 1: PIPELINE.length, 2: t(STAGE_TEXT[c.stage]) }) + (['installing', 'verifying', 'previewing'].includes(c.stage) && run.target === undefined ? t(" · 页面马上就好") : '')
    : t(STAGE_TEXT[c.stage])
  const model = revealed ? routeText(c.actualRoute ?? c.route) : ''
  // The moment of the pick and the reveal: light sweeps the cards, the pick bursts. Only on the change, never on reload.
  const card = useRef<HTMLElement>(null)
  const [unmask, setUnmask] = useState(false)
  const seen = useRef({ picked, revealed })
  useEffect(() => {
    const before = seen.current
    seen.current = { picked, revealed }
    const element = card.current
    if (!element) return
    if (picked && !before.picked) burst(element.querySelector('.ac-label') ?? element)
    if (revealed && !before.revealed) {
      if (run.blind !== false && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) setUnmask(true)
      element.classList.add('ac-revealing')
      const timer = setTimeout(() => { element.classList.remove('ac-revealing'); setUnmask(false) }, 650)
      return () => { clearTimeout(timer); element.classList.remove('ac-revealing') }
    }
    return undefined
  }, [picked, revealed, run.blind])
  return (
    <section ref={card} tabIndex={-1} className={`ac-card${picked ? ' picked' : revealed && run.choice?.pick && run.choice.pick !== 'none' ? ' ac-alternative' : ''}`} data-label={c.label} aria-label={t("候选 {0}", { 0: c.label })} hidden={hidden}>
      <div className="ac-card-head">
        <div className="ac-row">
          <span className="ac-label">{c.label}
            {(picked || ['ready', 'failed', 'interrupted'].includes(c.stage)) &&
              <WhaleFace stage={c.stage} picked={picked} eligible={c.verdict?.eligible}/>}
          </span>
          <StagePill c={c} />
          {c.label === 'S' && <span className="ac-pill" title={t("综合版另行生成，不替代原版。")}>{t("综合版")}</span>}
          {picked && <span className="ac-pill brand ac-picked ac-seal">{t("你的选择")}</span>}
          {c.previewKind === 'dev' && live && run.acceptance.checks.includes('build') && <span className="ac-pill warn" title={t("构建没有通过，这是开发模式，只供观察")}>{t("开发模式")}</span>}
          {c.stage === 'ready' && c.result === 'answer' && <span className="ac-pill">{t("回答")}</span>}
          {c.stage === 'ready' && c.result === 'files' && <span className="ac-pill">{t("文件")}</span>}
          <span className="ac-meta ac-elapsed">{c.verificationHistory?.length ? t("本次验收 ") : ''}{fmt(elapsed(c))}</span>
          {run.state === 'running' && busyStage(c.stage) && c.stage !== 'stopping' && <button className="ac-btn sm" disabled={busy} onClick={() => act('cancel', { label: c.label })}>{t("停止这一版")}</button>}
          {onExclude && <button type="button" className="ac-text-btn ac-exclude" disabled={busy} onClick={onExclude} title={t("先把这一版放到一边，剩下的版本重新排布；随时可以恢复")}>{t("排除")}</button>}
          {live && <a className="ac-icon-btn ac-preview-open" href={c.previewUrl} target="_blank" rel="noreferrer" title={t("在浏览器标签页中打开 {0}；Cookie 与存储上下文可能和嵌入预览不同", { 0: c.previewUrl })} aria-label={t("在浏览器中打开 {0}", { 0: c.label })}><IconExternal /></a>}
          {revealed && c.strategy && <span className="ac-strategy" data-unmask={unmask}>{revealedStyleName(c.strategy)}{model ? ` · ${model}` : ''}</span>}
        </div>
        <TokenNotice candidate={c} />
        {busyStage(c.stage) && <Track c={c} />}
        {!!c.checks?.length && <details className="ac-check-summary"><summary>{t("检查 {0}/{1} 通过", {0:c.checks.filter(k => k.outcome==='passed').length,1:c.checks.length})}</summary><Checks checks={c.checks}/></details>}
        {c.stage === 'generating' && !stepsOpen && <LiveSteps trace={trace} onOpen={() => setStepsOpen(true)} />}
      </div>
      <div className="ac-steps-bar">
        <StepsToggle trace={trace} open={stepsOpen} onToggle={() => setStepsOpen(v => !v)} busy={c.stage === 'generating'} id={stepsId} steps={c.progress?.steps ?? 0} started={c.stage !== 'queued' && c.stage !== 'preparing'} />
        {c.stage === 'generating' && c.progress && Date.now() - c.progress.lastActivityAt > 90_000 && <span className="ac-meta ac-slow">{fmt(Date.now() - c.progress.lastActivityAt)}{t(" 没有新动作（在等模型或工具）")}</span>}
        {c.install?.prewarmed && <span className="ac-meta" title={t("依赖与基线相同，复用了比较开始时按锁文件预装的依赖")}>{t("依赖已预装")}</span>}
      </div>
      {stepsOpen && <StepsPanel trace={trace} id={stepsId} busy={c.stage === 'generating'} />}
      {reply && <ReplyBlock text={reply} label={c.label} />}
      {live ? (
        <div className="ac-browser">
          {c.stage === 'previewing' && <div className="ac-page-note" role="status"><span className="ac-spin" />{t("页面已可操作，验收还在进行")}</div>}
          <LivePreview run={run} c={c} revealed={revealed} device={device} compact={compact} dense={dense} />
        </div>
      ) : c.error || c.canRetryVerification ? (
        <div className={`ac-fail${c.stage === 'interrupted' ? ' interrupted' : ''}`}>
          {c.install?.failure && <FailureMark kind={c.install.failure.kind}/>}
          <b>{t(c.install?.failure?.summary) ?? (c.error ? (stage => c.stage === 'interrupted' ? `${stage}${t("时中断")}` : c.stage === 'cancelled' ? t("{0}已停止", { 0: stage }) : t("{0}失败", { 0: stage }))(t(ERROR_STAGE[c.error.stage]) ?? t(STAGE_TEXT[c.error.stage]) ?? c.error.stage) : t("验收已停止"))}</b>
          {c.install?.failure ? <p><Diagnostic text={c.install.failure.hint} />{c.install.failure.code ? `（${c.install.failure.code}）` : ''}</p> : <Diagnostic text={revealed ? c.error?.message.split('\n')[0] : c.error?.message} />}
          {c.failureRetention === 'stop-unconfirmed' ? <p className="ac-retention">{t("有任务进程尚未确认退出，请先处理进程状态。")}</p>
            : (c.stage === 'failed' || c.stage === 'interrupted') && !c.canRetryVerification && !c.salvageable
              && c.error?.stage !== 'preparing' && c.failureRetention !== 'unchanged' && <p className="ac-retention">
                {run.copiesReleasedAt ? t("副本已释放，无法重新打开。") : c.failureRetention === 'sealed' ? t("已封存文件改动。清理前请先核对副本。") : t("尚未确认是否保留了文件。清理前请先检查副本。")}
              </p>}
          {revealed && c.error?.message && c.error.message !== c.install?.failure?.summary && <details className="ac-details ac-original"><summary>{t("原始错误")}</summary><pre className="ac-error-detail" tabIndex={0}>{c.error.message}</pre></details>}
          {c.canRetryVerification && <div className="ac-salvage"><span>{c.commandMissing ? t("缺少运行环境时，先在设置区一键安装，再重新验收；不重新生成。") : t("保留已封存代码与共同验收，不重新生成。")}</span><button className="ac-btn primary sm" disabled={busy} onClick={() => act('retryVerification', { label: c.label })}>{t("重新验收 ")}{c.label}</button></div>}
          {revealed && c.install?.failure?.diagnostic && <details className="ac-details"><summary>{t("查看安装日志")}</summary><pre className="ac-install-log" tabIndex={0}>{c.install.failure.diagnostic}</pre></details>}
          {c.salvageable && (
            <div className="ac-salvage">
              <span>{t("副本仍在。可以检查是否有改动，再对改动进行完整验收。")}</span>
              <button className="ac-btn primary sm" disabled={busy} onClick={() => act('salvage', { label: c.label })}>{t("验收已写的改动")}</button>
            </div>
          )}
        </div>
      ) : c.stage === 'ready' && c.result ? (
        <ResultView run={run} c={c} call={call} />
      ) : c.stage === 'ready' ? (
        <Screenshots runId={run.runId} c={c} busy={busy} act={act} device={device} />
      ) : (
        <div className={`ac-empty${reply ? ' compact' : ''}`}>
          <Whale stage={c.stage} waiting={!!c.timings.verifying && c.stage==='verifying' && Date.now()-c.timings.verifying.startedAt>60_000} level={(step + (c.stage === 'generating' ? Math.min(trace?.steps ?? c.progress?.steps ?? 0, 30) / 30 * 0.9 : 0)) / PIPELINE.length} steps={trace?.steps ?? c.progress?.steps ?? 0} caption={waitingText} action={action} />
        </div>
      )}
      <div className="ac-card-evidence">
        <details className="ac-details ac-evidence"><summary>{revealed ? t("检查依据与用量") : t("检查依据 · 盲选中")}{c.verdict ? c.verdict.eligible ? c.result !== undefined && !c.checks?.length ? t(" · 没有可运行的检查") : t(" · 已通过配置检查") : t(" · 存在采用阻碍") : ''}</summary><Verdict c={c} />
        {!revealed && <div className="ac-meta">{t("风格、模型、用量、改动规模和安装日志在选择后显示。")}</div>}
        {c.execution && <div className="ac-meta">{t("项目命令：")}{c.execution.enforcement === 'full' ? t("宿主报告完整文件写入约束") : c.execution.enforcement === 'partial' ? t("宿主报告部分文件写入约束") : t("约束完整性未知")}{t("。不包含文件读取与网络隔离。")}</div>}
        {c.install?.runtime && <div className="ac-meta">{t("验收宿主 Node ")}{c.install.runtime.hostNode} · {c.install.runtime.platform} · {c.install.runtime.packageManager} {c.install.runtime.packageManagerVersion ?? t("版本未记录")}</div>}
        {revealed && <WindowsProcessEvidence value={c.install?.runtime?.windowsProcessCompat} failed={c.stage === 'failed'} />}
        {revealed && <div className="ac-meta">{t("阶段耗时：")}{(['preparing', 'generating', 'installing', 'verifying', 'previewing'] as const).map(stage => { const timing = c.timings[stage]; return `${t(STAGE_TEXT[stage])} ${timing?.endedAt === undefined ? t("未完整记录") : fmt(Math.max(0, timing.endedAt - timing.startedAt))}` }).join(' · ')}{t("。各阶段包含相应宿主开销，不等于纯模型等待。")}</div>}
        {revealed && (c.patchStats || usage) && (
          <div className="ac-meta">
            {c.patchStats ? t("{0} 个文件 · +{1} −{2}{3}", { 0: c.patchStats.files, 1: c.patchStats.insertions, 2: c.patchStats.deletions, 3: c.patchStats.binary ? t(" · {0} 个二进制", { 0: c.patchStats.binary }) : '' }) : ''}
            {c.patchStats && usage ? ' · ' : ''}{usage}
          </div>
        )}
        </details>
        {!!c.verificationHistory?.length && <details className="ac-details"><summary>{t("先前验收记录 · ")}{c.verificationHistory.length}{t(" 次")}</summary><ol>{c.verificationHistory.map((attempt, index) => <li key={index}><b>{attempt.install?.failure?.summary ?? attempt.error?.message.split('\n')[0] ?? t("先前验收未完成")}</b><div className="ac-meta">{t("重试前归档于 ")}{when(attempt.recordedAt)} · {attempt.durationMs === undefined ? t("耗时未知") : fmt(attempt.durationMs)}{attempt.install?.failure?.code ? ` · ${attempt.install.failure.code}` : ''}</div><Checks checks={attempt.checks} /></li>)}</ol></details>}
        {revealed && c.patchStats && c.result !== 'answer' && <PatchReview key={run.runId+c.label} runId={run.runId} label={c.label} stats={c.patchStats}/>}
      </div>
    </section>
  )
}
function ExampleTimingEvidence(): React.ReactElement {
  return <details className="ac-details"><summary>{t("基础示例实测：首个预览中位 41 秒（指定配置 3 轮）")}</summary><p className="ac-meta">{t("2026-11-05，Windows · DSH 0.2.1-rc.5 · Node 26.13.0 · DeepSeek Flash，基础搜索与清空任务。首个预览 39–60 秒，两版验收中位 112.5 秒；6/6 候选通过，3 次测试采用与撤销成功。每版报告约 12.3–123.5 万 token，含缓存，不能直接换算费用。宿主已启动，缓存未重置；这不是其他配置的耗时承诺。")}<a href="https://github.com/lijiaqi-AI-Product-Manager/dsh-agent-compare/blob/main/docs/first-use.md" target="_blank" rel="noreferrer">{t("查看源码、样本和测量条件")}</a></p></details>
}
/** Session-scoped controls above the resident conversation composer. */
function ComposerSettings({ sessionId, session, onExpand }: { sessionId: string; session?: unknown; onExpand: () => void }): React.ReactElement | null {
  const mode = useAbMode(sessionId), p = mode.preferences
  const [advanced, setAdvanced] = useState(false)
  const advancedId = React.useId()
  const [models, setModels] = useState<ModelItem[]>([])
  const [modelError, setModelError] = useState<string>()
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [setup, setSetup] = useState<Setup>()
  const [setupError, setSetupError] = useState<string>()
  const [setupRetry, setSetupRetry] = useState(0)
  const [error, setError] = useState<string>()
  const state = inputSnapshot(sessionId)
  const enabled = p.enabled || state?.claim?.name === 'ab'
  const modelRequest = useRef<AbortController | undefined>(undefined)
  const loadModels = useCallback(async () => {
    modelRequest.current?.abort()
    const request = new AbortController()
    modelRequest.current = request
    setLoading(true)
    setModelError(undefined)
    try {
      const models = modelListResponse(await call('models', { sessionId }, request.signal))
      if (!request.signal.aborted) setModels(models)
    } catch (error) {
      if (!request.signal.aborted) setModelError((error as Error).message)
    } finally {
      if (modelRequest.current === request) {
        modelRequest.current = undefined
        setLoading(false)
      }
    }
  }, [sessionId])
  useEffect(() => {
    if (!enabled) return
    // A completed newer read supersedes older reads; slow polling must still make progress.
    let active = true, request = 0, applied = 0
    const refresh = (): void => {
      if (document.visibilityState === 'hidden') return
      const version = ++request
      call('setup', { sessionId }).then(setupResponse).then(value => { if (active && version >= applied) { applied = version; setSetup(value); setSetupError(undefined) } }, (error: Error) => { if (active && version >= applied) { applied = version; setSetup(undefined); setSetupError(error.message) } })
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    const timer = mode.collapsed ? undefined : setInterval(refresh, 10000)
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [enabled, mode.collapsed, session, sessionId, setupRetry])
  useEffect(() => {
    if (!enabled || p.mode !== 'cross-model') return
    void loadModels()
    return () => {
      modelRequest.current?.abort()
      modelRequest.current = undefined
    }
  }, [enabled, p.mode, loadModels])
  useEffect(() => {
    if (!p.enabled || !mode.loaded || !state || !clientSupport(sessionId).ok || !['plain', 'claimed'].includes(state.phase)) return
    if (!state.claim || (state.claim.name === 'ab' && !registeredShells.has(inputShell(sessionId)!))) {
      if (!enterMode(sessionId)) setError(clientSupportMessage(sessionId) ?? t("当前输入框暂时无法进入比较模式，请稍后重试。草稿未改动。"))
    }
  }, [p.enabled, mode.loaded, state?.phase, state?.draftRev, sessionId])
  const close = (): void => {
    if (!leaveMode(sessionId)) { setError(t("当前消息正在提交，请等它结束后退出比较模式")); return }
    saveMode(sessionId, { ...p, enabled: false }); inputShell(sessionId)?.focus?.()
  }
  const example = async (): Promise<void> => {
    setBusy(true); setError(undefined)
    try { const result = await executeComparison(sessionId, '', true); if (result.kind === 'error') setError(result.text ?? t("示例未能开始")) }
    catch (e) { setError((e as Error).message) }
    finally { setBusy(false) }
  }
  const toggleSettings = (): void => {
    mode.collapsed = !mode.collapsed
    if (!mode.collapsed) onExpand()
    publishMode(mode)
  }
  const versions = versionsOf(p)
  const slots = Array.from({ length: versions }, (_, i) => p.models[i] ?? {})
  const validPair = slots.every(m => m.provider && m.model) && new Set(slots.map(m => `${m.provider}/${m.model}`)).size === slots.length
  const styles = p.styles?.length === versions ? p.styles : stylesFor(versions, p.styles)
  const blind = p.blind !== false
  if (!mode.loaded) {
    if (!mode.error) return null
    return <section {...interfaceDirection()} className="ac-root ac-composer-settings" aria-label={t("A|B 比较设置")}><Styles />
      <div className="ac-feedback" role="alert"><Diagnostic text={mode.error} /><button className="ac-text-btn" onClick={() => { void loadMode(sessionId) }}>{t("重新读取设置")}</button></div>
    </section>
  }
  if (!enabled && !mode.error && !mode.saveError) return null
  return <section {...interfaceDirection()} className="ac-root ac-composer-settings" aria-label={t("A|B 比较设置")}><Styles />
    <div className="ac-settings-head"><span className="ac-logo">A|B</span><div><b>{p.mode === "same-model" && versions === 2 && blind && p.generationMinutes === 30 && !p.tokenBudget && !p.styles?.some(choice=>choice.note) && styles[0]?.id === "conservative" && styles[1]?.id === "bold" && (p.contextMode ?? "recent") === "recent" && (p.contextTurns ?? 3) === 3 ? t("推荐设置") : t("自定义设置")}</b><span>{t("{0} · {1} 版 · {2} · 每版 {3} 分钟", { 0: p.mode === 'same-model' ? t("同一模型 · 不同风格") : t("不同模型 · 同一风格"), 1: versions, 2: blind ? t("盲选") : t("公开对比"), 3: p.generationMinutes })}</span></div><button className="ac-text-btn" onClick={toggleSettings} aria-expanded={!mode.collapsed}>{mode.collapsed ? t("展开设置") : t("收起")}</button><button className="ac-icon-btn" onClick={close} disabled={busy} aria-label={t("退出 A|B 模式")}><IconClose /></button></div>
    <UsageEstimate draft={state?.draft ?? ''} versions={versions} limit={p.tokenBudget} />
    {setup?.capabilities?.ok === false && <div className="ac-feedback" role="alert">{t("当前 DSH ")}{setup.dshVersion ?? t("（版本未知）")}{t(" 缺少比较所需接口：")}{setup.capabilities.missing.join('、')}{t("。请升级或回退至已验证版本；比较记录和草稿保留。")}</div>}
    {setup?.capabilities?.warnings.includes('sessionController.resolveAgent') && <div className="ac-feedback" role="status">{t("当前 DSH 缺少会话恢复接口：sessionController.resolveAgent。已打开的对话仍可使用；历史对话请先在 DSH 中重新打开。")}</div>}
    {/* One text run: inline pieces must not become separate flex columns. */}
    {setup?.project?.supported === false && !setup.project.runtimeInstall && <div className="ac-feedback" role="status"><span>{t("当前项目不受支持：")}<Diagnostic text={setup.project.reason ?? t("这个项目暂时无法比较。")} />{t(" 草稿保留，可试跑内置示例。")}</span></div>}
    {setup?.project?.supported && setup.project.warning && <div className="ac-feedback" role="status"><Diagnostic text={setup.project.warning} /></div>}
    {(setup?.project?.supported || setup?.project?.runtimeInstall) && !mode.collapsed && <ProjectNotes project={setup.project} sessionId={sessionId} call={call} disabled={busy} onChanged={() => setSetupRetry(value => value + 1)} />}
    {!mode.collapsed && <>
    <div className="ac-settings-row ac-essentials">
      <Segmented label={t("比较方式")} value={p.mode} onChange={value => saveMode(sessionId, { ...p, mode: value })} options={[{ value: 'same-model', text: t("同一模型 · 不同风格") }, { value: 'cross-model', text: t("不同模型 · 同一风格") }]} />
      <VersionsControl value={versions} disabled={busy || !mode.loaded} onChange={n => saveMode(sessionId, withVersions(p, n))} />
      <BlindControl blind={blind} disabled={busy || !mode.loaded} onChange={value => saveMode(sessionId, { ...p, blind: value })} />
    </div>
    {p.mode === 'cross-model' && <div className="ac-models" role="group" aria-label={t("各版模型")}>{slots.map((slot, i) => <label key={i}><span className="ac-style-badge" aria-hidden="true">{blind ? i + 1 : LABELS[i]}</span><select aria-label={t("第 {0} 个模型", { 0: i + 1 })} disabled={loading || busy} value={slot.model ? `${slot.provider}/${slot.model}` : ''} onChange={e => { const item = models.find(m => `${m.provider}/${m.id}` === e.target.value); const next = slots.map((value, at) => at === i ? (item ? { provider: item.provider, model: item.id } : {}) : value); saveMode(sessionId, { ...p, versions, models: next }) }}><option value="">{t("选择已配置的模型")}</option>{models.map(m => <option key={`${m.provider}/${m.id}`} value={`${m.provider}/${m.id}`} disabled={slots.some((other, at) => at !== i && other.provider === m.provider && other.model === m.id)}>{m.name} · {m.providerName}</option>)}</select></label>)}
      {loading ? <span className="ac-meta" role="status">{t("正在读取模型…")}</span> : modelError ? <span className="ac-meta" role="alert"><Diagnostic text={modelError} /> <button className="ac-text-btn" onClick={() => { void loadModels() }}>{t("重试模型列表")}</button></span> : models.length < versions ? <span className="ac-meta">{t("当前可读取的模型不足 {0} 个，可减少版本数，或使用同一模型的不同风格。", { 0: versions })}</span> : null}</div>}
    <div className="ac-meta ac-settings-facts">
      {p.mode === 'same-model' && <span>{t("当前模型：")}{routeText(setup?.current) || (setup ? t("请先在输入框右下角选择模型") : setupError ? t("暂时读不到模型") : t("正在读取…"))}</span>}
      {setup?.project?.path ? <ProjectDirectory path={setup.project.path} /> : null}
      {versions > 2 && <span className="ac-usage-hint">{t("生成 {0} 个候选。实际用量取决于任务和模型。", { 0: versions })}</span>}
      <StyleHabit load={() => call<{ comparisons: number; styles: StyleStat[] }>('styleStats', { sessionId })} />
    </div>
    <ConversationContextControl key={sessionId} sessionId={sessionId} mode={p.contextMode ?? 'recent'} turns={p.contextTurns ?? 3} selected={mode.contextSelection} disabled={busy || !mode.loaded} call={call}
      onMode={contextMode => saveMode(sessionId, { ...p, contextMode })} onTurns={contextTurns => saveMode(sessionId, { ...p, contextTurns })}
      onSelected={entries => { mode.contextSelection = entries; publishMode(mode) }} />
    <button type="button" data-fold="all" className="ac-text-btn ac-more-settings" title={t("风格、时长和内置示例")} aria-controls={advancedId} aria-expanded={advanced} onClick={() => setAdvanced(value => !value)}>{advanced ? t("收起更多设置") : t("更多设置")}<span aria-hidden="true">{advanced ? '▴' : '▾'}</span></button>
    <div id={advancedId} className="ac-advanced-settings" data-open={advanced} data-project-blocked={setup?.project?.supported === false}>
      <div className="ac-settings-row">
        <GenerationBudget minutes={p.generationMinutes} onChange={generationMinutes => saveMode(sessionId, { ...p, generationMinutes })}/>
        <TokenBudget limit={p.tokenBudget} supported={setup?.tokenBudgetSupported === true} disabled={busy || !mode.loaded} onChange={tokenBudget => saveMode(sessionId, { ...p, tokenBudget })}/>
      </div>
      {p.mode === 'cross-model' ? (
        <StylePicker index={0} shared open={!blind} choice={p.crossStyle ?? { id: 'balanced' }} disabled={busy || !mode.loaded} onChange={crossStyle => saveMode(sessionId, { ...p, crossStyle })} />
      ) : <>
        <StyleSlots styles={styles} blind={blind} disabled={busy || !mode.loaded} onChange={next => saveMode(sessionId, { ...p, versions, styles: next })} />
        <StyleCombos styles={styles} disabled={busy || !mode.loaded} onPick={next => saveMode(sessionId, { ...withVersions(p, next.length), versions: next.length, styles: next })} />
      </>}
      <div className="ac-settings-row ac-example-row">
        <label className="ac-budget">{t("示例 ")}<select aria-label={t("内置示例范围")} disabled={busy || !mode.loaded} value={p.exampleKind ?? 'quick'} onChange={e => saveMode(sessionId, { ...p, exampleKind: e.target.value as 'quick' | 'full' })}><option value="quick">{t("基础 · 搜索与清空")}</option><option value="full">{t("完整 · 组合筛选与手机适配")}</option></select></label>
        <button className="ac-btn sm" disabled={busy || !mode.loaded || setup?.capabilities?.ok === false || !clientSupport(sessionId).canExecute || (p.mode === 'cross-model' ? !validPair : !setup?.current.model)} onClick={() => { void example() }}>{busy ? t("正在创建示例…") : t("试跑内置示例")}</button>
      </div>
      {setup?.projectProcess?.platform === 'win32' && setup.projectProcess.windowsCompatControl && <WindowsProcessControl mode={p.windowsProcessCompat} disabled={busy || !mode.loaded} onChange={windowsProcessCompat => saveMode(sessionId, { ...p, windowsProcessCompat })} />}
      <LocationControl key={sessionId} sessionId={sessionId} call={call}/>
      <div className="ac-settings-foot"><span>{t("到时验收已写的改动 · 各版分别消耗用量 · 示例也使用真实模型，生成耗时随模型与环境变化 · ")}{mode.saving ? t("正在保存设置…") : mode.saveError ? t("等待重试保存") : mode.loaded ? t("设置已保存在此对话") : null}</span>{(p.exampleKind ?? 'quick') === 'quick' && <ExampleTimingEvidence />}</div>
    </div>
    </>}
    {setupError && !mode.collapsed && <div className="ac-feedback" role="alert"><span>{t("无法读取当前模型与项目：")}<Diagnostic text={setupError} /></span><button className="ac-text-btn" onClick={() => { setSetupError(undefined); setSetupRetry(value => value + 1) }}>{t("重新读取模型与项目")}</button></div>}
    {mode.submitError && <div className="ac-feedback ac-submit-error" role="alert">
      <span><b>{t("A|B 比较没有开始")}</b>{t("：")}<Diagnostic text={mode.submitError} /></span>
      <button className="ac-text-btn" onClick={() => { delete mode.submitError; publishMode(mode) }}>{t("知道了")}</button>
    </div>}
    {(mode.saveError || error || mode.error) && <div className="ac-feedback" role="alert">
      <Diagnostic text={mode.saveError ?? error ?? mode.error} />
      {mode.saveError
        ? <button className="ac-text-btn" onClick={() => { setError(undefined); saveMode(sessionId, mode.preferences) }}>{t("重试保存")}</button>
        : <button className="ac-text-btn" onClick={() => { setError(undefined); void loadMode(sessionId) }}>{t("重新读取设置")}</button>}
    </div>}
  </section>
}

function startWithSettingsFolded(): boolean {
  return globalThis.matchMedia?.('(max-height: 440px)').matches === true
}

function phoneComposer(): boolean {
  return globalThis.matchMedia?.('(max-width: 600px), (max-height: 740px)').matches === true
}

/** Keep blank-session and background-tool results outside the host's folded tool turns. */
function ComposerDock({ sessionId, session }: { sessionId: string; session?: { blank?: boolean } }): React.ReactElement {
  useEffect(() => { rememberSession(sessionId) }, [sessionId])
  // The host may reuse a slot component across sessions; its local state must not follow it.
  return <ComposerDockState key={sessionId} sessionId={sessionId} {...(session ? { session } : {})} />
}
function ComposerDockState({ sessionId, session }: { sessionId: string; session?: { blank?: boolean } }): React.ReactElement {
  const mode = useAbMode(sessionId)
  const capabilityError = clientSupportMessage(sessionId)
  const [latest, setLatest] = useState<Run>()
  const [collapsed, setCollapsed] = useState(false)
  const [error, setError] = useState<string>()
  const blank = session?.blank === true
  const running = latest !== undefined && ACTIVE.has(latest.state)
  useEffect(() => {
    let active = true, request = 0, applied = 0
    const refresh = (): void => {
      if (document.visibilityState === 'hidden') return
      const version = ++request
      const latestRequest = blank && mode.runId ? call<Run>('get', { runId: mode.runId }) : call<Run | null>('latest', { sessionId })
      latestRequest.then(value => { if (active && version >= applied) { applied = version; setLatest(value ?? undefined); setError(undefined) } }, (e: Error) => { if (active && version >= applied) { applied = version; setError(e.message) } })
    }
    refresh()
    // While a comparison runs, look more often so its end shows promptly.
    document.addEventListener('visibilitychange', refresh)
    const timer = setInterval(refresh, running ? 2000 : 5000)
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [blank, sessionId, mode.runId, mode.refreshVersion, running])
  useEffect(() => {
    // An open comparison needs the space above the composer; fold the settings once per comparison.
    if (!latest || !ACTIVE.has(latest.state) || mode.autoCollapsedRunId === latest.runId) return
    mode.autoCollapsedRunId = latest.runId
    if (!mode.collapsed) { mode.collapsed = true; publishMode(mode) }
  }, [latest?.runId, latest?.state, mode])
  const resident = latest?.origin?.kind === 'tool' && latest.state !== 'abandoned' && mode.dismissedRunId !== latest.runId
  const runId = blank ? mode.runId ?? latest?.runId : resident ? latest?.runId : undefined
  useEffect(() => {
    // A restored, settled result should leave the resident editor available on phones.
    const editing = mode.preferences.enabled && !mode.collapsed && phoneComposer()
    setCollapsed(!!runId && (editing || (!blank && latest?.state === 'adopted' && latest.adoption?.state === 'adopted')))
  }, [runId])
  const expandResult = (): void => {
    if (phoneComposer() && mode.preferences.enabled && !mode.collapsed) {
      mode.collapsed = true
      publishMode(mode)
    }
    setCollapsed(false)
  }
  const closeResult = (): void => {
    if (!runId) return
    dismissRun(sessionId, runId)
    setCollapsed(true)
  }
  return <>
    {(runId || mode.preferences.enabled) && <div {...interfaceDirection()} className="ac-root ac-notice-root"><Styles /><StaleBackendNotice call={call} /></div>}
    {capabilityError && <div {...interfaceDirection()} className="ac-root"><Styles /><div className="ac-feedback ac-prerequisite" role="alert"><span><Diagnostic text={capabilityError} /></span><div className="ac-prerequisite-actions"><button className="ac-text-btn" onClick={() => { void loadMode(sessionId) }}>{t("重新检查接口")}</button><button className="ac-text-btn" onClick={() => setOpen(sessionId)}>{t("比较记录")}</button></div></div></div>}
    {runId && <section {...interfaceDirection()} className="ac-root ac-conversation-run" aria-label={t("本对话的 A|B 结果")}><Styles /><RunRing />
      {collapsed && <div className="ac-conversation-run-head"><b>{t("本次比较")}</b><span className="ac-meta">{runId}</span><span className="ac-spacer" /><button className="ac-text-btn" onClick={() => setOpen(sessionId)}>{t("记录与教程")}</button><button className="ac-text-btn" onClick={expandResult}>{t("展开结果")}</button><button className="ac-icon-btn ac-conversation-run-close" onClick={closeResult} aria-label={t("关闭本次比较")} title={t("关闭本次比较")}><IconClose /></button></div>}
      <div className="ac-conversation-run-scroll" hidden={collapsed}><RunView key={runId} runId={runId} sessionId={sessionId} compact {...(latest?.runId === runId ? { initial: latest } : {})} onExpand={() => setOpen(sessionId, runId)} onCollapse={() => setCollapsed(true)} /></div>
    </section>}
    {error && (blank || mode.preferences.enabled || mode.refreshVersion) ? <div {...interfaceDirection()} className="ac-root"><div className="ac-feedback" role="alert"><span>{t("读取比较记录失败：")}<Diagnostic text={error} /></span></div></div> : null}
    <ComposerSettings sessionId={sessionId} session={session} onExpand={() => { if (phoneComposer()) setCollapsed(true) }} />
  </>
}
function StarNudge(): React.ReactElement | null {
  const key = 'agent-compare.star-nudge'
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(key) === '1' } catch { return false } })
  if (hidden) return null
  const hide = (): void => { try { localStorage.setItem(key, '1') } catch { /* ignore */ } setHidden(true) }
  return (
    <span>{t("觉得有用？")}<a className="ac-link" href="https://github.com/lijiaqi-AI-Product-Manager/dsh-agent-compare" target="_blank" rel="noreferrer" onClick={hide}>{t("给项目点个 Star")}</a>
      <button className="ac-icon-btn" style={{ width: 22, height: 22, verticalAlign: 'middle' }} onClick={hide} aria-label={t("不再显示")}><IconClose /></button>
    </span>
  )
}
type Act = (method: string, extra?: Record<string, unknown>) => void
const BUDGET_OPTIONS = [5, 15, 30, 60, 90, 120]
/** The same limit again, or the next longer one when generation ran out of time. */
function GenerationBudget({ minutes, onChange }: { minutes: number; onChange(value:number):void }): React.ReactElement {
  const values = BUDGET_OPTIONS.includes(minutes) ? BUDGET_OPTIONS : [...BUDGET_OPTIONS, minutes].sort((a,b) => a-b)
  const text = t("{0} 分钟", { 0:minutes })
  return <label className="ac-budget ac-budget-slider"><span>{t("每版上限 ")}</span><input type="range" min={0} max={values.length-1} step={1}
    aria-label={t("每版生成上限")} aria-valuetext={text} value={values.indexOf(minutes)} onChange={e => onChange(values[Number(e.currentTarget.value)]!)}/>
    <output>{text}</output></label>
}

function suggestedMinutes(run: Run): number {
  const base = Math.min(120, Math.max(5, Math.round((run.budget?.generationMs ?? 30 * 60_000) / 60_000)))
  if (!run.candidates.some(c => c.generation?.ended === 'budget')) return base
  return BUDGET_OPTIONS.find(minutes => minutes > base) ?? 120
}
/** Start the same requirement again from the conversation that owns this comparison. */
function RerunControl({ run, sessionId, busy, act }: { run: Run; sessionId?: string; busy: boolean; act: Act }): React.ReactElement | null {
  const [minutes, setMinutes] = useState(() => suggestedMinutes(run))
  if (!sessionId || run.sessionId !== sessionId) return null
  return <span className="ac-rerun">
    <label className="ac-budget">{t("每版上限 ")}<select aria-label={t("重新比较的每版生成上限")} value={minutes} disabled={busy} onChange={e => setMinutes(Number(e.target.value))}>{[...new Set([...BUDGET_OPTIONS, minutes])].sort((a, b) => a - b).map(m => <option key={m} value={m}>{m}{t(" 分钟")}</option>)}</select></label>
    <button className="ac-btn" disabled={busy} onClick={() => act('rerun', { minutes })} title={t("用同一条需求在本对话里重新比较；这次的结果和记录继续保留。")}>{t("再比较一次")}</button>
  </span>
}
function ActionBar({ run, sessionId, busy, pending, act, onDone, onContinue, excluded = new Set() }: { run: Run; sessionId?: string; busy: boolean; pending?: string | undefined; act: Act; onDone?: () => void; onContinue?: () => void; excluded?: ReadonlySet<Label> }): React.ReactElement | null {
  if (run.control?.allowed === false) return <div className="ac-bar" role="status" aria-label={t("比较操作权限")}><span className="ac-bar-text"><strong>{t("当前仅可查看。")}</strong><Diagnostic text={run.control.reason} /></span></div>
  const pick = run.choice?.pick
  const picked = run.candidates.find((c) => c.label === pick)
  const retrying = run.candidates.filter(c => c.verificationHistory?.length && busyStage(c.stage))
  const activeS = run.candidates.find(c => c.label === 'S' && (c.stage === 'queued' || busyStage(c.stage)))
  const total = Math.max(...(retrying.length ? retrying : activeS ? [activeS] : run.candidates).map(elapsed))
  const ready = run.candidates.filter((c) => c.stage === 'ready').length
  switch (run.state) {
    case 'running':
      return (
        <div className="ac-bar running">
          <span className="ac-bar-text">{retrying.length ? t("正在重新验收 {0} · 本次已用 ", { 0: retrying.map(c => c.label).join('、') }) : activeS ? t("综合版 S · 已用 ") : t("{0} 个版本并行进行中 · 已用 ", { 0: run.candidates.length })}<strong>{fmt(total)}</strong>{ready ? t(" · {0} 个已可体验", { 0: ready }) : ''}</span>
          <button className="ac-btn danger" disabled={busy} onClick={() => act('cancel', activeS ? { label: 'S' } : {})}>{retrying.length ? t("停止验收") : activeS ? t("停止综合版 S") : t("全部停止")}</button>
        </div>
      )
    case 'judging':
      if (ready === 0) {
        const salvageable = run.candidates.some((c) => c.salvageable || c.canRetryVerification)
        return (
          <div className="ac-bar">
            <span className="ac-bar-text"><strong>{t("没有可体验的结果。")}</strong>{salvageable ? t("可以在卡片里查看原因并检查副本，或结束这次比较。") : t("可以结束这次比较，调整描述或时间上限后再来。")}</span>
            <button className="ac-btn" disabled={busy} onClick={() => act('choose', { pick: 'none' })}>{t("都不采用并揭晓")}</button>
            <RerunControl run={run} sessionId={sessionId} busy={busy} act={act} />
          </div>
        )
      }
      {
        const n = run.candidates.length, open = run.blind === false
        const choosable = run.candidates.filter(c => c.stage === 'ready' && !excluded.has(c.label))
        const readyLabels = run.candidates.filter(c => c.stage === 'ready').map(c => c.label)
        const results = run.candidates.every(c => c.result !== undefined)
        // Open comparisons have nothing to reveal; blind ones reveal on the pick.
        const tail = open ? t("，选出你更满意的那一版") : t("，选出你更满意的那一版；选完立即揭晓")
        const text = ready === n
          ? <><strong>{results ? (n === 2 ? t("比较两版的结果") : t("比较 {0} 版的结果", { 0: n })) : (n === 2 ? t("两边都试一下") : t("每一版都试一下"))}</strong>{tail}{excluded.size ? t("（已排除 {0}）", { 0: [...excluded].sort().join('、') }) : ''}</>
          : ready === 1 ? <><strong>{t("仅 ")}{readyLabels[0]}{t(" 已可体验。")}</strong>{open ? t("先操作这一版，再决定是否选择。") : t("先操作这一版，再决定是否选择；选完立即揭晓。")}</>
          : <><strong>{t("{0} 已可体验。", { 0: readyLabels.join('、') })}</strong>{open ? t("先操作这些版本，再决定选哪一版。") : t("先操作这些版本，再决定选哪一版；选完立即揭晓。")}</>
        return (
          <div className="ac-bar">
            <span className="ac-bar-text">{text}</span>
            <div className="ac-pick-options">
              {choosable.map(c => <button key={c.label} className="ac-btn primary ac-pick-option" data-label={c.label} disabled={busy} onClick={() => act('choose', { pick:c.label })}>{t("选 ")}{c.label}</button>)}
              <button className="ac-btn ac-pick-none" disabled={busy} onClick={() => act('choose', { pick:'none' })}>{t("都不满意")}</button>
            </div>
          </div>
        )
      }
    case 'revealed': {
      const eligible = picked?.verdict?.eligible === true
      // Nothing adopted yet: the user may switch to the other finished version after seeing both revealed.
      const alternatives = run.adoption === undefined ? run.candidates.filter(c => c.stage === 'ready' && c.label !== pick) : []
      const alternativeEligible = alternatives.some(c => c.verdict?.eligible === true)
      const folder = run.target !== undefined
      const answer = picked?.result === 'answer'
      const text = pick === 'none' || picked === undefined ? alternatives.length ? t("这次都没选。揭晓后仍可改选一版，或用同一需求再比较一次。") : t("这次都没选。可以换个描述再来一次。")
        : answer ? <><strong>{t("你选了 {0} 的回答。", { 0: pick })}</strong>{t("接着在主对话里提问就会用上它，没有需要保存的文件。")}</>
        : folder && run.adoption?.state === 'reverted' && run.adoption.mode === 'folder' && run.adoption.retainedDirectories?.length
          // An undone save moves the files aside instead of deleting them; say where.
          ? <span>{t("已撤销保存。撤下的文件移到了 {0}，确认不需要后可以删除这个文件夹；也可以重新保存。", { 0: run.adoption.retainedDirectories.at(-1)!.split(/[\\/]/).filter(Boolean).at(-1)! })}</span>
        : folder ? run.target?.folder ? <span title={run.target.folder}>{t("选中的文件还没有保存。保存时会在 {0} 里新建一个文件夹，不改动原有文件。", { 0: `「${run.target.folder.split(/[\\/]/).filter(Boolean).at(-1) ?? run.target.folder}」` })}</span> : t("这条对话没有目录；选中的文件可以在卡片里查看。")
        : eligible ? t("先核对目标与改动，必要时在副本中预演；确认后才写入。") : alternativeEligible ? t("这一版没有通过共同验收，不能写入工作区。可以改选通过验收的另一版，或另存为分支查看。") : t("这一版没有通过共同验收，不能写入工作区，可以另存为分支查看。")
      return (
        <div className="ac-bar">
          <span className="ac-bar-text">{text}</span>
          {picked !== undefined && !run.choice?.reasons?.length && !run.choice?.note && <WhyLink pick={picked.label} />}
          {alternatives.map(c => <button key={c.label} className={`ac-btn${!eligible && c.verdict?.eligible ? ' primary' : ''}`} disabled={busy} onClick={() => act('choose', { pick: c.label })} title={run.blind === false ? t("改选不会删除最初的选择记录。") : t("揭晓后改选；最初的盲选结果仍保留在记录中。")}>{t("改选 {0}", { 0: c.label })}</button>)}
          {(pick === 'none' || picked === undefined || (!eligible && !folder && !answer)) && <RerunControl run={run} sessionId={sessionId} busy={busy} act={act} />}
          {!answer && <button className="ac-btn" disabled={busy} onClick={() => act('reviewCopyCleanup')}>{t("整理工作副本")}</button>}
          {answer && picked?.answer && <CopyButton className="ac-btn" text={picked.answer} label={t("复制回答")} title={t("复制选中回答的原文")} />}
          {answer && onContinue && <button className="ac-btn primary" disabled={busy} onClick={onContinue} title={t("退出比较模式，在原输入框中继续。比较记录仍然保留。")}>{t("继续主对话")}</button>}
          {picked !== undefined && !folder && !answer && <button className="ac-btn" disabled={busy} onClick={() => act(pick === 'S' ? 'reviewExport' : 'adopt', { mode: 'branch', expectedPick: picked.label })} title={t("只新建分支（含一个提交），不切换、不改当前文件")}>{t("另存为分支")}</button>}
          {picked !== undefined && !folder && !answer && eligible && <button className="ac-btn primary" disabled={busy} onClick={() => act('reviewAdoption', { expectedPick: picked.label })}>{t("审查并采用 ")}{pick}</button>}
          {picked !== undefined && folder && !answer && run.target?.folder && <button className="ac-btn primary" disabled={busy} onClick={() => act(pick === 'S' ? 'reviewExport' : 'adopt', { mode: 'folder', expectedPick: picked.label })} title={t("新建一个文件夹保存选中的文件；不会覆盖或改动已有文件，之后可以撤销")}>{t("保存到当前目录")}</button>}
        </div>
      )
    }
    case 'adopting':
      return (
        <div className="ac-bar"><span className="ac-bar-text"><span className="ac-spin" style={{ display: 'inline-block', marginRight: 8 }} />{run.adoption?.state === 'reverting' ? t("正在恢复文件并核对，原始内容继续保留…") : run.adoption?.state === 'writing' ? t("正在保留原始内容、写入并核对…") : run.control?.adoptionCancellationRequested ? t("正在停止预演并确认进程退出；候选成果继续保留…") : t("正在你当前项目的副本里预演并验收…")}</span>{run.adoption?.state === 'rehearsing' && run.control?.canCancelAdoption && <button className="ac-btn danger" disabled={pending === 'cancelAdoption' || pending === 'confirmation' || run.control.adoptionCancellationRequested} onClick={() => act('cancelAdoption')}>{t("停止采用预演")}</button>}</div>
      )
    case 'recovery':
      return (
        <div className="ac-bar">
          <span className="ac-bar-text">{run.adoption?.transferDirection === 'undo' ? t("上次恢复操作没有完整结束。可以回退到该操作开始前，或保留现在的文件。") : t("采用没有完整结束。可以恢复保留的原始内容，或保留现在的文件。")}{['zh-CN', 'ja'].includes(currentLocale()) ? '' : ' '}{t("遇到新编辑会停下并保留双方内容。")}</span>
          <button className="ac-btn" disabled={busy} onClick={() => act('recover', { action: 'keep' })}>{t("保留当前文件")}</button>
          <button className="ac-btn primary" disabled={busy} onClick={() => act('recover', { action: 'restore' })}>{run.adoption?.transferDirection === 'undo' ? t("回退未完成操作") : t("恢复到采用前")}</button>
        </div>
      )
    case 'adopted':
      return (
        <div className="ac-bar" {...(busy && pending ? { role: 'status', 'aria-label': t("采用操作状态") } : {})}>
          <span className="ac-bar-text">{busy && pending ? <><span className="ac-spin" style={{ display: 'inline-block', marginRight: 8 }} />{pending === 'adopt' ? t("改动已写入，正在整理记录、预览与副本；完成后可撤销或继续。") : pending === 'revert' ? t("正在撤销采用并核对项目，请稍候…") : t("正在处理这次比较，请稍候…")}</>
            : run.adoption?.mode === 'folder' ? <><strong>{t("已保存到新文件夹")}</strong><code className="ac-path-chip" title={run.adoption.exportPath}>{run.adoption.exportPath}</code><StarNudge /></>
            : run.adoption?.mode === 'branch' && run.adoption.branch ? <><strong>{t("已另存为分支")}</strong><code className="ac-path-chip" title={run.adoption.branch}>{run.adoption.branch}</code>{t("没有切换分支，当前文件没有改动。")}{' '}<StarNudge /></>
            : <>{t("采用记录已保存。")}{' '}<span className="ac-project-path">{t("目标：")}{run.baseline.repoRoot ?? t("本次比较的仓库")}</span> <StarNudge /></>}</span>
          {run.adoption?.mode === 'branch' && run.adoption.branch && <CopyButton className="ac-btn" text={run.adoption.branch} label={t("复制分支名")} title={t("复制新分支的名称")} />}
          {run.adoption?.mode === 'worktree' && <button className="ac-btn" disabled={busy} onClick={() => act('revert')}>{t("撤销采用")}</button>}
          {run.adoption?.mode === 'folder' && run.adoption.exportPath && <CopyButton className="ac-btn" text={run.adoption.exportPath} label={t("复制路径")} title={t("复制保存的文件夹路径")} />}
          {run.adoption?.mode === 'folder' && <button className="ac-btn" disabled={busy} onClick={() => act('revert')} title={t("只删除保存后没有改过的文件；改过的文件会保留")}>{t("撤销保存")}</button>}
          {onContinue && <button data-ac-continue className="ac-btn primary" disabled={busy} onClick={onContinue} title={t("退出比较模式，在原输入框中继续。比较记录仍然保留。")}>{t("继续主对话")}</button>}
          {onDone && <button className="ac-btn" disabled={busy} onClick={onDone}>{t("完成")}</button>}
        </div>
      )
    default:
      return (
        <div className="ac-bar">
          <span className="ac-bar-text">{run.state === 'interrupted' ? t("宿主停止时比较中断。请先查看各版状态，再决定是否重试。") : t("这次比较已结束。")}</span>
          {run.state === 'interrupted' && <button className="ac-btn" disabled={busy} onClick={() => act('choose', { pick: 'none' })}>{t("不采用本次结果，查看保留内容")}</button>}
          {(run.state === 'abandoned' || run.state === 'interrupted') && <RerunControl run={run} sessionId={sessionId} busy={busy} act={act} />}
        </div>
      )
  }
}
/** From the bar to the reasons below the results, so the results stay first. */
function WhyLink({ pick }: { pick: Label }): React.ReactElement {
  return <button type="button" className="ac-text-btn ac-why-link" onClick={event => {
    const why = event.currentTarget.closest('dialog, .ac-root')?.querySelector<HTMLElement>('.ac-why')
    why?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
    why?.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }}>{t("为什么选 {0}？", { 0: pick })}</button>
}
/** After a pick, queue the user's reasons alongside the result for their conversation. */
function PickReasons({ run, busy, act, settledSaves }: { run: Run; busy: boolean; act: Act; settledSaves: number }): React.ReactElement | null {
  const pick = run.choice?.pick
  const order = PICK_REASONS.map(reason => reason.id)
  const canonical = (list: readonly PickReason[]): PickReason[] => order.filter(id => list.includes(id))
  const saved = canonical(run.choice?.reasons ?? [])
  const savedNote = run.choice?.note ?? ''
  const clean = (text: string): string => text.replace(/\s+/g, ' ').trim()
  // Taps answer at once; quick taps are saved together once nothing else is running.
  const [wanted, setWanted] = useState<{ reasons: PickReason[]; note: string }>()
  const [draft, setDraft] = useState(savedNote)
  const field = useRef<HTMLInputElement>(null)
  const tried = useRef('')
  useEffect(() => { if (document.activeElement !== field.current) setDraft(savedNote) }, [savedNote])
  const shown = wanted ?? { reasons: saved, note: savedNote }
  const key = (value: { reasons: readonly PickReason[]; note: string }): string => `${value.reasons.join(',')}|${value.note}`
  useEffect(() => {
    if (!wanted) return
    if (key(wanted) === key({ reasons: saved, note: savedNote })) { setWanted(undefined); tried.current = ''; return }
    if (busy) return
    // A fast reply may settle inside one render, without a visible busy transition.
    // Roll back the attempted edit after settlement so the user can try it again.
    if (tried.current === key(wanted)) {
      tried.current = ''
      setWanted(undefined)
      return
    }
    const timer = setTimeout(() => { tried.current = key(wanted); act('explain', { pick, reasons: wanted.reasons, note: wanted.note }) }, 450)
    return () => clearTimeout(timer)
  }, [wanted, busy, saved.join(','), savedNote, settledSaves])
  if (!pick || pick === 'none') return null
  const toggle = (id: PickReason): void => setWanted({ reasons: canonical(shown.reasons.includes(id) ? shown.reasons.filter(reason => reason !== id) : [...shown.reasons, id]), note: shown.note })
  const commit = (): void => { const note = clean(draft); if (note !== shown.note) setWanted({ reasons: shown.reasons, note }) }
  const said = saved.length > 0 || savedNote !== ''
  return <section className={`ac-why${said ? ' said' : ''}`} aria-label={t("为什么选 {0}", { 0: pick })}>
    <span className="ac-why-q">{t("为什么选 {0}？", { 0: pick })}</span>
    <div className="ac-why-chips" role="group" aria-label={t("选择理由")}>
      {PICK_REASONS.map(reason => { const on = shown.reasons.includes(reason.id); return <button key={reason.id} type="button" className={`ac-chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => toggle(reason.id)}>{on && <svg className="ac-reason-check" viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3 3 7-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}{t(reason.name)}</button> })}
      <input ref={field} className="ac-why-note" type="text" maxLength={MAX_PICK_NOTE} value={draft} aria-label={t("补充一句理由")} placeholder={t("补一句，例如：按钮更好找")}
        onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit() } }} />
      <small className="ac-char-count">{draft.length}/{MAX_PICK_NOTE}</small>
    </div>
    <span className="ac-meta" role="status">{said ? t("已记下。选择理由会随结果写入主对话，供后续修改参考。") : t("可选：选几个理由，主对话接着修改时会保留这些优点。")}</span>
  </section>
}
function copySize(bytes: number): string { return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB` }
function CopySpace({ run, sessionId, blocked, publish, requestKey = 0, onReleaseBusy }: { run: Run; sessionId?: string; blocked: boolean; publish(next: Run): void; requestKey?: number; onReleaseBusy(value: boolean): void }): React.ReactElement {
  const section = useRef<HTMLElement>(null)
  const [plan, setPlan] = useState<CopyPlan>()
  const [root, setRoot] = useState<string>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<'read' | 'release'>()
  const [otherConfirmed, setOtherConfirmed] = useState(false)
  const request = useRef(0)
  const abort = useRef<AbortController | undefined>(undefined)
  useEffect(() => { setPlan(undefined); setError(undefined); setBusy(undefined); setOtherConfirmed(false); request.current++; return () => { request.current++; abort.current?.abort() } }, [run.runId])
  // The resolved root is read-only here: it says where copies really go, so a
  // configured `home` can be checked without opening the panel's plan.
  useEffect(() => {
    const controller = new AbortController()
    void call<{ home?: unknown }>('home', {}, controller.signal)
      .then(value => { if (!controller.signal.aborted && typeof value?.home === 'string') setRoot(value.home) })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  const inspect = async (): Promise<void> => {
    const id = ++request.current, controller = new AbortController()
    abort.current?.abort(); abort.current = controller
    setBusy('read'); setError(undefined); setPlan(undefined); setOtherConfirmed(false)
    try { const value = await call<CopyPlan>('copyCleanupPlan', { runId: run.runId, sessionId }, controller.signal); if (id === request.current) setPlan(value) }
    catch (err) { if (!controller.signal.aborted && id === request.current) setError((err as Error).message) }
    finally { if (id === request.current) setBusy(undefined) }
  }
  useEffect(() => {
    if (requestKey <= 0) return
    void inspect()
    section.current?.focus({ preventScroll: true })
    section.current?.scrollIntoView({ block: 'start' })
  }, [requestKey])
  useLayoutEffect(() => {
    const target = section.current
    if (requestKey > 0 && plan && target === document.activeElement) {
      target?.scrollIntoView({ block: 'start' })
    }
  }, [requestKey, plan])
  const release = async (): Promise<void> => {
    if (!plan?.allowed || (plan.otherSession && !otherConfirmed) || busy || blocked) return
    const id = ++request.current
    setBusy('release'); onReleaseBusy(true); setError(undefined)
    try { const value = await call<Run>('releaseCopies', { runId: run.runId, sessionId, token: plan.token, confirmOtherSession: otherConfirmed }); if (id === request.current) { publish(value); setPlan(undefined) } }
    catch (err) { if (id === request.current) { setError((err as Error).message); setPlan(undefined) } }
    finally { if (id === request.current) { setBusy(undefined); onReleaseBusy(false) } }
  }
  const stale = !!plan && run.rev !== undefined && plan.rev !== run.rev
  return <section ref={section} tabIndex={-1} className="ac-copy-space" aria-label={t("副本空间")}>
    <div className="ac-row" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}><div><b>{t("副本空间")}</b><div className="ac-note">{run.copiesReleasedAt ? t("副本已释放；运行记录、源码补丁、截图与撤销原件继续保留。") : t("查看空间与清单后再决定是否释放；没有自动过期删除。")}</div></div><button className="ac-btn" disabled={blocked || !!busy || !sessionId} onClick={() => { void inspect() }}>{busy === 'read' ? t("正在核对空间…") : t("查看副本空间")}</button></div>
    {root && <div className="ac-note" role="note"><span>{t("副本根目录：")}</span><code className="ac-project-path">{root}</code> <CopyButton text={root} label={t("复制根目录路径")} /></div>}
    {error && <p className="ac-feedback" role="alert"><Diagnostic text={error} /></p>}
    {plan && <div className="ac-copy-plan">
      <p><strong>{t("本次清单：")}{plan.resources.some(resource => resource.estimated) ? '≥ ' : ''}{copySize(plan.bytes)}</strong>{t("（文件逻辑大小；不跟随链接，硬链接的实际释放量可能更少）")}{plan.resources.some(resource => resource.estimated) ? t("依赖与缓存目录较大，已在时限内估算，实际释放量更多；它们会随副本一起删除。") : ''}</p>
      {plan.sourceMissing
        ? <p className="ac-feedback" role="note">{t("原项目已不在记录的位置：{0}。这些副本不能再采用，只能释放；释放会删除整个副本目录，包括其中没有封存的修改。运行记录、源码补丁和截图继续保留。", { 0: plan.sourceMissing })}</p>
        : <p>{t("确认后停止清单内的预览，删除对应副本及依赖。运行记录、封存源码与 Git 引用、截图、示例原仓库、候选会话及撤销原件保留；不修改当前项目。释放后不能重开这些副本的预览，仍可查看截图、审查采用或撤销已有采用。")}</p>}
      {plan.retained && <details><summary>{t("单独保留的资源")}</summary><p>{t("记录了 ")}{plan.retained.sealedPatches}{t(" 份封存补丁、")}{plan.retained.childSessions}{t(" 个候选会话，以及 ")}{plan.retained.gitRefs === undefined ? t("数量暂不可确认的") : plan.retained.gitRefs + t(" 个")}{t(" Git 引用。会话、原仓库和采用恢复目录均不在删除清单中；占用空间不计入上面的可释放量。")}</p><code>{plan.retained.sourceRepository}</code></details>}
      {plan.resources.length > 0 && <ul>{plan.resources.map(resource => <li key={resource.label}><b>{t("副本 ")}{resource.label} · {resource.estimated ? '≥ ' : ''}{copySize(resource.bytes)}</b> · {resource.files}{t(" 个文件")}{resource.links ? t(" · {0} 个链接未跟随", { 0: resource.links }) : ''}{resource.stopsPreview ? t(" · 将停止预览") : ''}<details><summary>{t("目录位置")}</summary><code>{resource.path}</code></details>{resource.reason && <p><Diagnostic text={resource.reason} /></p>}</li>)}</ul>}
      {plan.reasons.map(reason => <p className="ac-feedback" key={reason}><Diagnostic text={reason} /></p>)}
      {stale && <p className="ac-feedback" role="alert">{t("比较已变化，请重新查看清单后再确认。")}</p>}
      {plan.otherSession && <label className="ac-row"><input type="checkbox" checked={otherConfirmed} onChange={event => setOtherConfirmed(event.target.checked)} />{t("这是其他对话的比较，确认释放该比较的副本。")}</label>}
      <div className="ac-row"><button className="ac-btn" disabled={!!busy} onClick={() => setPlan(undefined)}>{t("保留副本")}</button><button className="ac-btn primary" disabled={blocked || !!busy || !plan.allowed || stale || (!!plan.otherSession && !otherConfirmed)} onClick={() => { void release() }}>{busy === 'release' ? t("正在停止预览并释放…") : t("确认释放 {0} 副本", { 0: `${plan.resources.some(resource => resource.estimated) ? '≥ ' : ''}${copySize(plan.bytes)}` })}</button></div>
    </div>}
  </section>
}
/** How this comparison is tied to the main conversation: what went in, and whether the result came back. */
function ConversationLink({ run }: { run: Run }): React.ReactElement | null {
  const context = run.conversationContext, memory = run.conversationMemory
  if (!context && !memory) return null
  return <div className="ac-link-strip">
    {context ? <details className="ac-link-item"><summary><span className="ac-link-dot in" aria-hidden="true" />{t("各版都带入了主对话的 {0} 条内容，约 {1} 字", { 0: context.messages, 1: context.chars.toLocaleString() })}{context.truncated ? t("（已截取）") : ''}</summary><pre className="ac-context-text" tabIndex={0}>{context.text}</pre></details>
      : <span className="ac-link-item"><span className="ac-link-dot" aria-hidden="true" />{t("各版只看到了需求本身")}</span>}
    {memory && <span className={`ac-link-item${memory === 'synced' ? ' ok' : ''}`} role="status"><span className={`ac-link-dot ${memory === 'synced' ? 'ok' : 'wait'}`} aria-hidden="true" />{memory === 'synced' ? t("结果已写入主对话记忆") : t("结果已排队，将随主对话分批写入记忆")}</span>}
  </div>
}
function adoptionLabel(adoption: NonNullable<Run['adoption']>): string {
  return {
    rehearsing: t("预演中"),
    blocked: t("未写入"),
    writing: t("写入中"),
    reverting: t("恢复中"),
    adopted: adoption.mode === 'branch' ? t("已建分支") : adoption.mode === 'folder' ? t("已保存") : t("已采用"),
    'needs-attention': t("已采用 · 请查看"),
    'rolled-back': t("已恢复"),
    'needs-recovery': t("需要处理"),
    reverted: t("已撤销"),
  }[adoption.state] ?? adoption.state
}
function Banners({ run, recordOnly = false }: { run: Run; recordOnly?: boolean }): React.ReactElement | null {
  const pick = run.choice?.pick
  const fav = run.checksFavoured
  const revealed = REVEALED.has(run.state) || run.choice !== undefined
  const pickedStyle = run.candidates.find((c) => c.label === pick)?.strategy
  const pickedTitle = pickedStyle && revealedStyleName(pickedStyle)
  const wide = ['zh-CN', 'ja'].includes(currentLocale())
  const suffix = !pickedTitle ? '' : wide ? `（${pickedTitle}）` : ` (${pickedTitle})`
  const a = run.adoption
  const bad = a && ['blocked', 'rolled-back', 'needs-recovery'].includes(a.state)
  const originalCount = run.candidates.filter(c => c.label !== 'S').length
  const comparison = revealed && pick !== undefined ? <>
    <div className="ac-decision-result">{run.blind === false ? t("公开对比，") : ''}{t("{0} 版，", { 0: originalCount })}{run.mode === 'same-model' ? t("同一模型、不同风格。") : t("不同模型、同一风格。")}{originalCount !== run.candidates.length && t("另有综合版 S。")}{t("你选了 ")}<strong>{pick === 'none' ? t("都不满意") : `${pick}${suffix}`}</strong>{run.choice?.initialPick !== undefined && <>{run.blind === false ? t("（最初选了 {0}）", { 0: run.choice.initialPick === 'none' ? t("都不满意") : run.choice.initialPick }) : t("（揭晓后改选；盲选时选了 {0}）", { 0: run.choice.initialPick === 'none' ? t("都不满意") : run.choice.initialPick })}</>}{fav !== undefined && <>{t("；程序验收倾向 ")}<strong>{fav === 'tie' ? t("持平") : fav === 'none' ? t("无") : fav}</strong></>}
      {pick !== 'none' && fav !== undefined && fav !== 'tie' && fav !== 'none' && fav !== pick ? t("。你的选择和验收结论不同。") : wide ? '。' : '.'}</div>
    <div className="disclaimer">{t("单次任务的结果不代表模型或策略的整体优劣。")}</div>
  </> : null
  if (recordOnly) return comparison ? <details className="ac-banner"><summary>{t("已选 ")}{pick === 'none' ? t("都不满意") : pick}{t(" · 查看比较与选择记录")}</summary>{comparison}</details> : null
  const adoptionTitle = a ? adoptionLabel(a) : ''
  const adoptionDetails = a ? <>
    <div style={{ color: 'var(--ac-fg2)' }}><Diagnostic text={a.message} /></div>
    {a.rehearsalChecks && <Checks checks={a.rehearsalChecks} />}
    {a.attention && a.attention.length > 0 && <code>{a.attention.slice(0, 12).join('、')}</code>}
    {(a.retainedDirectory || a.retainedDirectories?.length) ? <details><summary>{t("查看保留内容的位置")}</summary><p>{t("原始文件与交接记录保存在下面的目录中，不随预览清理。发生冲突时，请先核对当前文件和保留内容，再决定如何合并。")}</p>{[a.retainedDirectory, ...a.retainedDirectories ?? []].filter(Boolean).map(directory => <div className="ac-project-path" key={directory}><code>{directory}</code></div>)}</details> : null}
  </> : null
  return (
    <>
      {run.outsideChanges && run.outsideChanges.length > 0 && (
        <Banner tone="warn" className="warn" role="alert">
          <div><strong>{t("生成期间，你的项目里这些文件和开始时不一样了")}</strong>：<code>{run.outsideChanges.slice(0, 8).join('、')}{run.outsideChanges.length > 8 ? t(" 等 {0} 个", { 0: run.outsideChanges.length }) : ''}</code></div>
          <div className="disclaimer">{t("这些变化的来源尚未核实。采用前会检查是否与候选改动重叠；请先查看这些文件。")}</div>
        </Banner>
      )}
      {a && (a.state === 'adopted' || a.state === 'reverted' ? <details className="ac-banner ac-adoption-record"><summary><span className={`ac-pill ${a.state === 'adopted' ? 'ok' : ''}`}>{adoptionTitle}</span>{' '}{t("采用与恢复记录")}</summary>{adoptionDetails}</details> : (
        <Banner tone={bad?'error':a.state==='needs-attention'?'warn':'info'} className={bad?'err':a.state==='needs-attention'?'warn':''}>
          <div><span className={`ac-pill ${bad ? 'err' : a.state === 'needs-attention' ? 'warn' : ''}`}>{adoptionTitle}</span></div>
          {adoptionDetails}
        </Banner>
      ))}
    </>
  )
}
/**
 * One comparison, live: candidate cards, banners and the action bar. Used
 * both inside the conversation (compact) and in the large window.
 */
function RunView({ runId, sessionId, initial, compact, onDone, onExpand, onCollapse }: { runId: string; sessionId?: string; initial?: Run; compact?: boolean; onDone?: () => void; onExpand?: () => void; onCollapse?: () => void }): React.ReactElement {
  const [run, setRun] = useState<Run | undefined>(initial)
  const adoptionDock = useRef<HTMLDivElement>(null)
  const ownAdoption = useRef<string | undefined>(undefined)
  const celebrated = useRef<string | undefined>(undefined)
  const [err, setErr] = useState<string>()
  const [readErr, setReadErr] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<string>()
  const [settledExplanations, setSettledExplanations] = useState(0)
  const [copyBusy, setCopyBusy] = useState(false)
  const [cancelBusy, setCancelBusy] = useState(false)
  const cancellation = useRef({ version: 0, pending: false })
  const [copyRequest, setCopyRequest] = useState<{ runId: string; id: number }>()
  const [confirmation, setConfirmation] = useState<{ method: string; extra: Record<string, unknown> }>()
  const confirmationBox = useRef<HTMLDivElement>(null)
  const activeId = useRef(runId)
  activeId.current = runId
  const mounted = useRef(true)
  const reads = useRef<{ version: number; pending: boolean; controller?: AbortController }>({ version: 0, pending: false })
  const action = useRef({ version: 0, pending: false })
  const [device, setDevice] = useState<PreviewDevice>('adaptive')
  const [layout, setLayout] = useState<'side' | Label>('side')
  const [alignPages, setAlignPages] = useState(false)
  const [viewsOpen, setViewsOpen] = useState(false)
  const viewControlsId = React.useId()
  // Narrowing down is a view of this card only; the record keeps every candidate.
  const [excluded, setExcluded] = useState<ReadonlySet<Label>>(new Set())
  const grid = useRef<HTMLDivElement>(null)
  const shortcutTarget = useRef<Label | undefined>(undefined)
  useLayoutEffect(() => {
    // Hiding the previous card drops focus to the document. Keep subsequent
    // digits (including 0 to return) available within this comparison only.
    const label = shortcutTarget.current
    shortcutTarget.current = undefined
    if (label && layout === label) grid.current?.querySelector<HTMLElement>(':scope > .ac-card[data-label="' + label + '"]:not([hidden])')?.focus()
  }, [layout])
  const beforeLayout = useRef(new Map<string,DOMRect>())
  function measureCards(): void {
    beforeLayout.current.clear()
    if (!grid.current || document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    for (const el of grid.current.querySelectorAll<HTMLElement>(':scope > [data-label]')) {
      if (!el.hidden) beforeLayout.current.set(el.dataset.label!, el.getBoundingClientRect())
    }
  }
  React.useLayoutEffect(() => {
    if (!beforeLayout.current.size || !grid.current) return
    for (const el of grid.current.querySelectorAll<HTMLElement>(':scope > [data-label]')) {
      const before = beforeLayout.current.get(el.dataset.label!)
      if (!before || el.hidden) continue
      const after = el.getBoundingClientRect()
      const x = before.left-after.left, y = before.top-after.top
      if (x || y) el.animate?.([{transform:`translate(${x}px,${y}px)`},{transform:'none'}],{duration:240,easing:'ease-out'})
    }
    beforeLayout.current.clear()
  }, [excluded])
  useEffect(() => { setExcluded(new Set()); setLayout('side'); setAlignPages(false) }, [runId])
  const [contentMode, setContentMode] = useState<'both' | 'pages' | 'replies'>('both')
  useEffect(() => { setContentMode('both') }, [runId])
  type Preflight = { ok: boolean; reasons: string[]; overlapping?: string[]; rehearsal?: boolean; protectedWorktreeApply?: boolean }
  type Review = Preflight & { pick: Label; mode: 'worktree' | 'folder' | 'branch'; target: string | undefined }
  const [review, setPreflight] = useState<Review>()
  const reviewTarget = review?.mode === 'folder' ? run?.target?.folder : run?.baseline.repoRoot
  const preflight = review && run?.state === 'revealed' && review.pick === run.choice?.pick && review.target === reviewTarget ? review : undefined
  useEffect(() => { setPreflight(undefined) }, [run?.choice?.pick, run?.state, run?.target?.folder, run?.baseline.repoRoot])
  const publish = useCallback((next: Run, expectedId: string): void => {
    if (!mounted.current || activeId.current !== expectedId || next.runId !== expectedId) return
    setRun(previous => previous?.runId === next.runId && typeof previous.rev === 'number' && typeof next.rev === 'number'
      && Number.isSafeInteger(previous.rev) && Number.isSafeInteger(next.rev) && previous.rev > next.rev ? previous : next)
  }, [])
  const refresh = useCallback(async (force = false) => {
    // Polls share an outstanding read; an explicit action refresh supersedes that read.
    if (!force && reads.current.pending && !reads.current.controller?.signal.aborted) return
    const version = ++reads.current.version, controller = new AbortController()
    reads.current.controller?.abort()
    reads.current.controller = controller
    reads.current.pending = true
    const current = (): boolean => mounted.current && activeId.current === runId && version === reads.current.version && !controller.signal.aborted
    try {
      const next = await call<Run>('get', { runId }, controller.signal)
      if (!current()) return
      if (!next || next.runId !== runId) throw new Error(t("收到的记录与当前比较不一致，请刷新后重试"))
      publish(next, runId); setReadErr(undefined)
    } catch (error) { if (current()) setReadErr((error as Error).message) }
    finally { if (version === reads.current.version) reads.current.pending = false }
  }, [runId, publish])
  useEffect(() => {
    if (!confirmation) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    confirmationBox.current?.focus()
    return () => { if (previous?.isConnected) previous.focus() }
  }, [confirmation])
  useEffect(() => {
    mounted.current = true
    action.current.version++; action.current.pending = false
    cancellation.current.version++; cancellation.current.pending = false; setCancelBusy(false)
    setBusy(false); setCopyBusy(false); setCopyRequest(undefined); setConfirmation(undefined); setPending(undefined); setErr(undefined); setReadErr(undefined); setPreflight(undefined)
    setRun(previous => previous?.runId === runId ? previous : initial?.runId === runId ? initial : undefined)
    void refresh(true)
    return () => { mounted.current = false; reads.current.version++; reads.current.controller?.abort(); action.current.version++ }
    // Seed a selected record once per identity; subsequent reads are authoritative.
  }, [runId, refresh])
  const live = run !== undefined && (busy || run.control?.retryable === true || LIVE_POLL.has(run.state) || run.candidates.some((c) => busyStage(c.stage)))
  useEffect(() => {
    // Live runs refresh quickly; settled ones slowly, so a card in the chat follows actions taken elsewhere.
    const visible = (): void => { if (!document.hidden) void refresh() }
    const timer = setInterval(visible, live ? 1500 : 6000)
    document.addEventListener('visibilitychange', visible)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', visible) }
  }, [live, refresh])
  useTick(run?.state === 'running')
  const failure = (error: Error, method: string, extra: Record<string, unknown>): void => {
    if ((error as Error & { code?: string }).code === 'other-session-confirmation') { setConfirmation({ method, extra }); setErr(undefined) }
    else setErr(error.message)
  }
  const act: Act = (method, extra = {}) => {
    if (confirmation && extra.confirmOtherSession !== true) return
    if (method === 'cancelAdoption') {
      if (!run || run.runId !== runId || !run.control?.canCancelAdoption || run.control.allowed === false || cancellation.current.pending) return
      const version = ++cancellation.current.version, targetId = runId
      cancellation.current.pending = true; setCancelBusy(true); setErr(undefined)
      const current = (): boolean => mounted.current && activeId.current === targetId && cancellation.current.version === version
      call<Run>('cancelAdoption', { runId, sessionId, ...extra }).then(next => { if (current()) publish(next, targetId) }, error => { if (current()) failure(error as Error, method, extra) })
        .finally(() => { if (current()) { cancellation.current.pending = false; setCancelBusy(false); void refresh(true) } })
      return
    }
    if (!run || run.runId !== runId || action.current.pending || copyBusy) return
    if (run?.control?.allowed === false) { setErr(run.control.reason ?? t("当前仅可查看这次比较")); return }
    if (method === 'synthesize' && !canRequestSynthesis(run, sessionId)) return
    const expectedPick = run.choice?.pick
    if (['reviewAdoption', 'reviewExport', 'adopt'].includes(method) &&
      (run.state !== 'revealed' || !expectedPick || expectedPick === 'none' || extra.expectedPick !== expectedPick)) {
      setPreflight(undefined); setErr(t("选择已变化，请重新核对要写入的候选。")); return
    }
    if (method === 'reviewExport' && expectedPick === 'S' && (extra.mode === 'folder' || extra.mode === 'branch')) {
      const target = extra.mode === 'folder' ? run.target?.folder : run.baseline.repoRoot
      setPreflight({ pick: expectedPick, mode: extra.mode, target, ok: !!target, reasons: target ? [] : [t("记录中未提供项目路径")] }); return
    }
    if (method === 'cleanup' || method === 'reviewCopyCleanup') {
      if (!REVEALED.has(run.state) && run.choice === undefined) { setErr(t("请先结束选择，再查看副本清单；尚未删除任何内容。")); return }
      setCopyRequest(previous => ({ runId, id: (previous?.id ?? 0) + 1 }))
      return
    }
    const version = ++action.current.version, targetId = runId
    action.current.pending = true
    reads.current.version++; reads.current.controller?.abort()
    const current = (): boolean => mounted.current && activeId.current === targetId && action.current.version === version
    const failed = (error: Error): void => { if (current()) failure(error, method, extra) }
    const finished = (): void => {
      if (!current()) return
      action.current.pending = false
      setBusy(false)
      setPending(undefined)
      if (method === 'explain') setSettledExplanations(count => count + 1)
      void refresh(true)
    }
    setBusy(true)
    setPending(method)
    if (method==='adopt') ownAdoption.current=runId
    setErr(undefined)
    if (method === 'reviewAdoption' && expectedPick && expectedPick !== 'none') {
      call<Preflight>('preflight', { runId, sessionId, ...extra }).then(value => {
        if (!current()) return
        setPreflight({ ...value, ...(value.protectedWorktreeApply === true ? {} : { ok: false, reasons: [t("插件服务尚未启用文件交接保护。请重启 DSH 后重新审查；也可以先另存为分支。")] }),
          pick: expectedPick, mode: 'worktree', target: run.baseline.repoRoot })
      }, failed).finally(finished)
      return
    }
    if (method === 'rerun') {
      // A new comparison through the composer command, so its card appears in this conversation.
      const owner = sessionId, source = run
      void (async () => {
        if (!owner || source.sessionId !== owner) throw new Error(t("只能在发起这次比较的对话里重新比较。"))
        const mode = modeFor(owner)
        if (!mode.loaded) await loadMode(owner)
        if (!mode.loaded) throw new Error(mode.error ?? t("比较设置尚未读取，请稍后重试"))
        const minutes = typeof extra.minutes === 'number' && BUDGET_OPTIONS.includes(extra.minutes) ? extra.minutes : mode.preferences.generationMinutes
        if (minutes !== mode.preferences.generationMinutes) saveMode(owner, { ...mode.preferences, generationMinutes: minutes })
        // An example repeat uses the example task that matches the repository it creates.
        const result = await executeComparison(owner, source.example === true ? '' : source.task, source.example === true)
        if (result.kind === 'error') throw new Error(result.text ?? t("重新比较未能开始"))
        if (openSession?.sessionId === owner) setOpen(undefined)
      })().catch(failed).finally(finished)
      return
    }
    // Saying why a version won leaves an open adoption review as it is.
    if (method !== 'explain') setPreflight(undefined)
    call<Run | null>(method, { runId, sessionId, ...extra })
      .then((r) => { if (current() && r && typeof r === 'object' && 'runId' in r) publish(r, targetId) }, failed)
      .finally(finished)
  }
  useEffect(() => {
    const dock=adoptionDock.current
    if (!dock || busy || run?.state!=='adopted' || ownAdoption.current!==runId || celebrated.current===runId) return
    celebrated.current=runId
    ownAdoption.current=undefined
    const next=dock.querySelector<HTMLButtonElement>('[data-ac-continue]')
    if (next && !document.hidden && (!document.activeElement || document.activeElement===document.body || dock.contains(document.activeElement))) next.focus({preventScroll:true})
    if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const effect=document.createElement('span')
    effect.className='ac-adoption-splash'; effect.setAttribute('aria-hidden','true')
    const check=document.createElement('b'); check.textContent='✓'; effect.append(check)
    for(let i=0;i<3;i++) {
      const ring=document.createElement('i');ring.className='ac-success-ring';ring.style.animationDelay=(i*70)+'ms';effect.append(ring)
    }
    for(let i=0;i<16;i++){
      const dot=document.createElement('i');dot.className='ac-confetti'
      const angle=(Math.PI*2*i)/16
      dot.style.setProperty('--ac-x',Math.round(Math.cos(angle)*(32+(i%3)*8))+'px')
      dot.style.setProperty('--ac-y',Math.round(Math.sin(angle)*(20+(i%3)*6))+'px')
      effect.append(dot)
    }
    dock.append(effect)
    const timer=setTimeout(()=>effect.remove(),900)
    return ()=>{clearTimeout(timer);effect.remove()}
  },[busy,run?.state,runId])
  const hasRun = run?.runId === runId
  useLayoutEffect(() => {
    const dock = adoptionDock.current
    const scroller = dock?.closest<HTMLElement>(compact ? '.ac-conversation-run-scroll' : '.ac-body')
    if (!dock || !scroller) return
    // Keep content brought into view below the sticky bar, even when its labels wrap.
    const updateScrollPadding = (): void => {
      const inset = Number.parseFloat(getComputedStyle(dock).top) || 0
      scroller.style.setProperty('--ac-dock-scroll-padding', `${Math.ceil(dock.offsetHeight + inset) + 8}px`)
    }
    updateScrollPadding()
    const observer = new ResizeObserver(updateScrollPadding)
    observer.observe(dock, { box: 'border-box' })
    return () => {
      observer.disconnect()
      scroller.style.removeProperty('--ac-dock-scroll-padding')
    }
  }, [hasRun, compact])
  if (run === undefined || run.runId !== runId) return <div className={compact ? 'ac-inline-note' : 'ac-empty'}>{err ?? readErr ?? t("正在读取这次比较…")}</div>
  const operationBlocked = busy || copyBusy || run.control?.allowed === false
  const blocked = operationBlocked || confirmation !== undefined
  const confirmationLabel = confirmation?.method === 'choose'
    ? confirmation.extra.pick === 'none' ? t("都不采用并揭晓") : t("选择 {0} 并揭晓", { 0: run.candidates.find(c => c.label === confirmation.extra.pick)?.label ?? '' })
    : confirmation?.method === 'adopt' ? confirmation.extra.mode === 'branch' ? t("另存 {0} 为分支", { 0: String(confirmation.extra.expectedPick ?? '') }) : t("采用候选 {0}", { 0: String(confirmation.extra.expectedPick ?? '') }) : undefined
  // An open comparison shows every identity from the start.
  const revealed = REVEALED.has(run.state) || run.revealedAt !== undefined || run.choice !== undefined || run.blind === false
  const judging = run.state === 'judging'
  const shown = run.candidates.filter(c => !excluded.has(c.label))
  const visibleCards = judging ? shown : run.candidates
  const splitContent = visibleCards.length > 0 && visibleCards.every(c => c.previewUrl && c.stage === 'ready' && c.result !== 'answer' && (c.reply || (revealed && c.summary)))
  const content = splitContent ? contentMode : 'both'
  const canAlignPages = content !== 'replies' && layout === 'side' && visibleCards.length >= 2 && visibleCards.every(c => c.previewUrl && !['failed', 'cancelled', 'interrupted'].includes(c.stage))
  // Narrowing down is offered while choosing among three or more; at least two stay in view.
  const canExclude = judging && run.candidates.length > 2 && shown.length > 2
  const exclude = (label: Label): void => { measureCards(); setExcluded(previous => new Set([...previous, label])); if (layout === label) setLayout('side') }
  const restore = (label: Label): void => { measureCards(); setExcluded(previous => { const next = new Set(previous); next.delete(label); return next }) }
  const keyboard = (event: React.KeyboardEvent): void => {
    // Digits focus a version, 0 shows them all; typing in a field is never taken over.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented || event.nativeEvent.isComposing || !/^\d$/.test(event.key)) return
    const target = event.target as HTMLElement
    if (target.isContentEditable || target.closest('input, textarea, select, [role="textbox"]')) return
    const index = Number(event.key)
    if (index === 0) { setLayout('side'); event.preventDefault(); return }
    const candidate = run.candidates[index - 1]
    if (candidate && (!judging || !excluded.has(candidate.label))) {
      // The previously focused control may be in the card we are about to hide.
      if (layout !== candidate.label && target.closest('.ac-card')?.getAttribute('data-label') !== candidate.label) shortcutTarget.current = candidate.label
      setLayout(candidate.label)
      event.preventDefault()
    }
  }
  const continueConversation = sessionId ? (): void => {
    if (!leaveMode(sessionId)) { setErr(t("消息正在提交，请等它结束后继续对话。")); return }
    const mode = modeFor(sessionId)
    dismissRun(sessionId, runId, { enabled: false })
    returnToComposer(sessionId)
  } : undefined
  const previewHosts = run.candidates.filter(c => c.previewUrl).map(c => { try { return new URL(c.previewUrl!).hostname } catch { return '' } })
  const savedOnly = run.candidates.some(c => !c.previewUrl && (c.hasScreenshot || c.hasMobileScreenshot))
  // A version that ended without a result (stopped or failed) will never show a page either.
  const ended = (c: Cand): boolean => !c.result && ['failed', 'cancelled', 'interrupted'].includes(c.stage)
  const contentOnly = previewHosts.length === 0 && !savedOnly && run.candidates.some(c => c.result === 'answer' || c.result === 'files') && run.candidates.every(c => c.result === 'answer' || c.result === 'files' || ended(c))
  const previewHint = previewHosts.length === run.candidates.length && previewHosts.length > 0
    ? device === 'adaptive' ? t("直接在对话中操作真实页面") : t("相同视口 · 按可用宽度缩放")
    : previewHosts.length > 0
      ? savedOnly ? t("实时预览与验收截图 · 查看各候选状态") : t("部分候选可交互 · 查看各候选状态")
      : savedOnly ? t("验收截图 · 静态记录，不可交互") : contentOnly ? t("按内容比较 · 没有实时页面") : t("预览尚不可用 · 查看各候选状态")
  const independentHosts = previewHosts.length > 0 && previewHosts.every(host => /^ac-[0-9a-f]{32}\.localhost$/.test(host)) && new Set(previewHosts).size === previewHosts.length
  const body = (
    <>
      {(err || readErr) && <div className="ac-error" role="alert" style={{ marginTop: 12 }}><Diagnostic text={err ?? readErr} /></div>}
      {confirmation && <div ref={confirmationBox} tabIndex={-1} className="ac-review" role="region" aria-label={t("跨对话操作确认")} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setConfirmation(undefined) } }}><div><b>{t("这次比较来自另一个对话")}</b><p>{t("请确认要操作的项目：")}{comparisonLocation(run) ?? (run.target ? t("未选择文件夹") : t("记录中未提供项目路径"))}</p><p>{t("运行编号：")}<code>{runId}</code>{t(" · 将执行：")}{confirmationLabel ?? ({ choose: t("选择并揭晓"), reviewAdoption: t("审查采用"), adopt: t("采用候选"), revert: t("撤销采用"), recover: t("恢复文件"), cancel: t("停止比较"), cancelAdoption: t("停止采用预演"), salvage: t("验收已有改动"), retryVerification: t("重新验收"), reopenPreview: t("重新打开预览") } as Record<string, string>)[confirmation.method] ?? t("更新这次比较")}</p><p>{t("确认仅适用于这一次操作，仍会重新核验项目、候选与归属。")}</p></div><div className="ac-row"><button className="ac-btn" onClick={() => setConfirmation(undefined)}>{t("取消操作")}</button><button className="ac-btn primary" disabled={cancelBusy || (confirmation.method === 'cancelAdoption' ? run.control?.allowed === false : operationBlocked)} onClick={() => { const next = confirmation; setConfirmation(undefined); act(next.method, { ...next.extra, confirmOtherSession: true }) }}>{t("确认本次操作")}</button></div></div>}
      <div ref={adoptionDock} className="ac-action-dock">{run.state === 'running' && !compact && <RunRing />}<ActionBar run={run} {...(sessionId ? { sessionId } : {})} busy={busy || copyBusy || !!confirmation} pending={confirmation ? 'confirmation' : cancelBusy ? 'cancelAdoption' : pending} act={act} excluded={judging ? excluded : new Set()} {...(onDone ? { onDone } : {})} {...(continueConversation ? { onContinue: continueConversation } : {})} /></div>
      <SynthesisControl key={`synthesis:${runId}`} run={run} sessionId={sessionId} busy={blocked} pending={pending === 'synthesize'}
        submit={preference => act('synthesize', preference ? { preference } : {})} view={() => {
          if (excluded.has('S')) restore('S')
          if (layout === 'S') grid.current?.querySelector<HTMLElement>('.ac-card[data-label="S"]')?.focus()
          else { shortcutTarget.current = 'S'; setLayout('S') }
        }} />
      <DecisionWorkbench key={`workbench:${runId}`} run={run} {...(sessionId ? { sessionId, onOpenRun: (nextRunId: string) => setOpen(sessionId, nextRunId) } : {})} onRefresh={() => { void refresh(true) }} />
      {!!run.leftovers?.length && <section className="ac-banner warn" role="status" aria-label={t("资源清理状态")}><div><b>{run.state === 'adopted' ? t("采用已完成，仍有资源等待清理") : t("仍有资源等待清理")}</b><p>{t("可以重试清理。清理只处理本次比较拥有的资源。")}</p><ul>{run.leftovers.map((detail, index) => <li key={index}>{detail}</li>)}</ul><button className="ac-btn" disabled={blocked} onClick={() => act('cleanup')}>{t("重试清理")}</button></div></section>}
      {preflight && preflight.mode !== 'worktree' && <section className="ac-review" aria-label={t("保存综合版前确认")}><div>
        <b>{preflight.mode === 'folder' ? t("保存综合版 S 到新文件夹？") : t("将综合版 S 另存为分支？")}</b>
        <p className="ac-project-path">{t("目标：")}{preflight.target ?? t("记录中未提供项目路径")}</p>
        <p>{preflight.mode === 'folder' ? t("在上述目录中新建文件夹，不覆盖已有文件。") : t("在上述仓库新建分支（含一个提交），不切换、不改当前文件。")}</p>
      </div><div className="ac-row"><button className="ac-btn" onClick={() => setPreflight(undefined)}>{t("取消操作")}</button>
        <button className="ac-btn primary" disabled={blocked || !preflight.ok} onClick={() => act('adopt', { mode: preflight.mode, expectedPick: preflight.pick })}>{t("确认保存综合版 S")}</button></div></section>}
      {preflight?.mode === 'worktree' && <section className="ac-review" aria-label={t("采用前审查")} role="region"><div><b>{preflight.ok ? t("目标核验通过，请确认采用") : t("当前无法采用")}</b><p className="ac-project-path">{t("目标：")}{run.baseline.repoRoot ?? t("本次比较的项目")}</p><p>{preflight.ok ? preflight.rehearsal ? t("项目有新改动，将先合并到临时副本中重新验收。") : t("将写入选中版本；不自动提交，保留暂存状态。") : preflight.reasons.join('；')}</p>{preflight.ok && <ReviewPaths candidate={run.candidates.find(c=>c.label===run.choice?.pick)}/>}
          {preflight.ok && <p>{t("先保留原始文件，再交接候选。交接时出现新编辑会停止并保留双方内容；请等操作完成后再继续编辑涉及的文件。")}</p>}{preflight.overlapping?.length ? <code>{preflight.overlapping.join('、')}</code> : null}</div><div className="ac-row"><button className="ac-btn" onClick={() => setPreflight(undefined)}>{t("返回审查")}</button><button className="ac-btn primary" disabled={blocked || !preflight.ok} onClick={() => act('adopt', { mode: 'worktree', expectedPick: preflight.pick })}>{t("确认采用 ")}{preflight.pick}</button></div></section>}
      <Banners run={run} />
      <div className="ac-compare-tools"><button type="button" className="ac-view-trigger" aria-expanded={viewsOpen} aria-controls={viewControlsId}
        onClick={() => setViewsOpen(value => !value)}>{t("视图")} <span aria-hidden="true">⌄</span></button>
        <div className="ac-view-controls" id={viewControlsId} data-open={viewsOpen} onKeyDown={keyboard}><div className="ac-seg" role="group" aria-label={t("比较布局")} title={t("在卡片里按 1–{0} 专注某一版，按 0 回到全部", { 0: run.candidates.length })}>{(['side', ...run.candidates.filter(c => !excluded.has(c.label) || !judging).map(c => c.label)] as const).map((v) => { const text = v === 'side' ? (run.candidates.length > 2 ? t("全部并排") : t("并排比较")) : t("专注 {0}", { 0: v }); const shortcut = v === 'side' ? '0' : String(run.candidates.findIndex(c => c.label === v) + 1); return <button key={v} type="button" className={layout === v ? 'on' : ''} aria-pressed={layout === v} aria-keyshortcuts={shortcut} data-text={text} data-shortcut={shortcut} onClick={() => setLayout(v)}>{text}</button> })}</div>{splitContent && <div className="ac-seg ac-switch-content" role="group" aria-label={t("结果内容")}>{([["both",t("回答与网页")],["pages",t("只看网页")],["replies",t("只看回复")]] as const).map(([value,label]) => <button key={value} type="button" aria-pressed={value === content} className={value === content ? "on" : ""} onClick={() => setContentMode(value)}>{label}</button>)}</div>}{!contentOnly && content !== "replies" && <div className="ac-seg" role="group" aria-label={t("预览尺寸")}>{([['adaptive', t("适应窗口")], ['desktop', t("桌面 1280")], ['phone', t("手机 390")]] as const).map(([value, text]) => <button key={value} className={device === value ? 'on' : ''} aria-pressed={device === value} data-text={text} onClick={() => setDevice(value)}>{text}</button>)}</div>}{canAlignPages && <div className="ac-seg ac-align-pages"><button type="button" aria-pressed={alignPages} className={alignPages ? 'on' : ''} onClick={() => setAlignPages(value => !value)}>{t("对齐网页")}</button></div>}</div><span className="ac-meta">{content === "replies" ? t("只看回复") : previewHint}</span></div>
      {previewHosts.length > 0 && <details className="ac-preview-limits"><summary>{t("预览环境与限制")}</summary><p>{independentHosts ? t("候选使用独立本地地址，避免同名 Cookie 相互影响。") : t("这条旧记录的预览没有独立本地域名，两个端口的 Cookie 可能相互影响；建议使用当前版本重新开始比较。")}{t("嵌入页面仍受浏览器的 Cookie 与存储策略限制；登录、外部后端和共享数据库暂不在支持范围内。重新启动预览会更换浏览器地址，页面内临时数据不保留；比较记录和验收截图仍保留。外部标签页可能使用不同的存储上下文。")}</p></details>}
      <div ref={grid} className={`ac-grid count-${layout === 'side' ? (judging ? shown.length : run.candidates.length) : 1}${layout !== 'side' ? ' focus' : ''}`} data-state={run.state} data-content={content} data-scroll={layout === "side" && visibleCards.length > 1 && (contentOnly || content === "replies" || (content === "both" && !canAlignPages && visibleCards.some(c => c.result === "answer" || c.result === "files" || c.reply)))} data-align-pages={canAlignPages && alignPages} onKeyDown={keyboard}>
        {run.candidates.map((c) => judging && excluded.has(c.label)
          ? (layout === 'side' ? <ExcludedCard key={c.label} c={c} onRestore={() => restore(c.label)} /> : null)
          : <CandidateCard key={c.label} run={run} c={c} revealed={revealed} picked={revealed && run.choice?.pick === c.label} busy={blocked} act={act} device={device} compact={compact === true} hidden={layout !== 'side' && layout !== c.label} dense={layout === 'side' && (judging ? shown.length : run.candidates.length) > 2} {...(canExclude ? { onExclude: () => exclude(c.label) } : {})} />)}
      </div>
      {run.choice !== undefined && run.choice.pick !== 'none' && run.control?.allowed !== false && run.state !== 'recovery' && <PickReasons key={`${runId}:${run.choice.pick}`} run={run} busy={blocked} act={act} settledSaves={settledExplanations} />}
      {/* Secondary facts follow the applications: what went in from the main conversation and whether the result came back. */}
      <ConversationLink run={run} />
      <Banners run={run} recordOnly />
      {revealed && <CopySpace key={runId} run={run} sessionId={sessionId} blocked={busy || !!confirmation || run.control?.allowed === false} requestKey={copyRequest?.runId === runId ? copyRequest.id : 0} publish={next => publish(next, runId)} onReleaseBusy={value => { if (activeId.current === runId) setCopyBusy(value) }} />}
    </>
  )
  if (!compact) return body
  return (
    <div {...interfaceDirection()} className="ac-root ac-inline" data-state={run.state} role="group" aria-label={t("A|B 比较 {0}", { 0: run.runId })}>
      <Styles />
      {run.state === 'running' && <RunRing />}
      <div className="ac-inline-head">
        <span className="ac-logo">A|B</span>
        <span className="ac-task" title={run.task}>{run.task}</span>
        <span className={`ac-pill ${run.state === 'adopted' ? 'ok' : ACTIVE.has(run.state) ? 'brand' : ''}`}>{t(STATE_TEXT[run.state]) ?? run.state}</span>
        {onExpand && <button className="ac-btn sm" onClick={onExpand}>{t("大窗口查看")}</button>}
        {onCollapse && <button className="ac-text-btn" onClick={onCollapse}>{t("收起结果")}</button>}
      </div>
      {body}
    </div>
  )
}
const runIdIn = (text: string | undefined): string | undefined => /运行 ([0-9a-f]{8})/.exec(text ?? '')?.[1] ?? /"runId"\s*:\s*"([0-9a-f]{8})"/.exec(text ?? '')?.[1]
/** The `/ab` command row in the conversation: the comparison it started, live. */
function CommandView({ node, sessionId }: { node: { name?: string; args?: string | null; outcome: { kind: string; text?: string } | null }; sessionId?: string }): React.ReactElement {
  const runId = runIdIn(node.outcome?.text)
  let task = node.args?.trim() ?? ''
  if (task.startsWith('@ui ')) { try { task = (JSON.parse(task.slice(4)) as { task?: string }).task ?? t("示例任务") } catch { task = '' } }
  if (node.outcome === null) return <div {...interfaceDirection()} className="ac-root ac-inline"><Styles /><div className="ac-inline-note"><span className="ac-spin" style={{ display: 'inline-block', marginRight: 8 }} />{t("正在准备 A|B 比较：")}{task.slice(0, 400)}</div></div>
  if (node.outcome.kind !== 'success' || runId === undefined) {
    return <div {...interfaceDirection()} className="ac-root ac-inline"><Styles /><div className="ac-fail" style={{ height: 'auto' }}><b>{t("A|B 比较没有开始")}</b><Diagnostic text={node.outcome.text ?? ''} /></div></div>
  }
  return <RunView runId={runId} compact {...(sessionId ? { sessionId, onExpand: () => setOpen(sessionId, runId) } : {})} />
}
/** The model's `agent_compare_start` tool call in the conversation: the same live card. */
function ToolView(props: { sessionId?: string; callId?: string; phase?: string; block?: unknown }): React.ReactElement {
  const fromResult = runIdFromToolResult(props.block, props.phase)
  const key = JSON.stringify([props.sessionId, props.callId])
  const [binding, setBinding] = useState<{ key: string; runId: string }>()
  useEffect(() => {
    if (fromResult !== undefined || !props.sessionId || !props.callId || props.phase === 'result') return
    let active = true
    const refresh = (): void => {
      if (document.visibilityState === 'hidden') return
      call<ListResult>('list', { sessionId: props.sessionId }).then(list => {
        const run = list.runs.find(record => record.origin?.kind === 'tool' && record.origin.id === props.callId)
        if (active && run) setBinding({ key, runId: run.runId })
      }, () => {})
    }
    refresh()
    const timer = setInterval(refresh, 5000)
    return () => { active = false; clearInterval(timer) }
  }, [fromResult, props.sessionId, props.callId, props.phase, key])
  const found = fromResult ?? (binding?.key === key ? binding.runId : undefined)
  useEffect(() => {
    if (!found || !props.sessionId) return
    const mode = modeFor(props.sessionId)
    mode.refreshVersion = (mode.refreshVersion ?? 0) + 1
    publishMode(mode)
  }, [found, props.sessionId])
  if (found === undefined) return <div {...interfaceDirection()} className="ac-root ac-inline"><Styles /><div className="ac-inline-note">{props.phase === 'result' ? t("A|B 比较未取得运行编号，请查看此工具的返回结果。") : <><span className="ac-spin" style={{ display: 'inline-block', marginRight: 8 }} />{t("正在准备 A|B 比较…")}</>}</div></div>
  const sid = props.sessionId
  if (!sid) return <RunView key={found} runId={found} compact />
  return <div {...interfaceDirection()} className="ac-root ac-inline ac-tool-summary" role="group" aria-label={t("A|B 工具记录 {0}", { 0: found })}><Styles /><div className="ac-inline-note">{t("本次比较 · ")}{found}{t("。进度、预览和采用记录持续保留。")}<button className="ac-text-btn" onClick={() => setOpen(sid, found)}>{t("查看本次比较")}</button></div></div>
}
/** The composer owns comparison mode; history never replaces its entry point. */
function AbModeButton({ sessionId }: { sessionId: string }): React.ReactElement {
  useEffect(() => { rememberSession(sessionId) }, [sessionId])
  const mode = useAbMode(sessionId)
  const state = inputSnapshot(sessionId)
  const enabled = mode.preferences.enabled || state?.claim?.name === 'ab'
  const capabilityError = clientSupportMessage(sessionId)
  const toggle = (): void => {
    if (!mode.loaded) { void loadMode(sessionId); return }
    const applied = enabled ? leaveMode(sessionId) : enterMode(sessionId)
    if (!applied) { mode.error = clientSupportMessage(sessionId) ?? t("输入框正在提交或已有其他命令模式，请等它结束后再切换。"); publishMode(mode); return }
    mode.collapsed = startWithSettingsFolded()
    saveMode(sessionId, { ...mode.preferences, enabled: !enabled }); inputShell(sessionId)?.focus?.()
  }
  return <><Styles /><button className={`ac-mode-btn${enabled ? ' on' : ''}`} onClick={toggle} disabled={!mode.loaded || mode.loading || !!capabilityError} aria-pressed={enabled} title={capabilityError ?? (enabled ? t("A|B 对比模式已开启，点此退出") : t("开启 A|B 对比模式，在主对话里同时运行 2–6 版"))} aria-label={t("A|B 对比模式")}><span aria-hidden="true" className="ac-mode-letters"><b>A</b>|<b>B</b></span></button></>
}
function comparisonLocation(run: Run): string | undefined {
  return run.target?.kind === 'folder' ? run.target.folder : run.baseline.repoRoot
}

function History({ sessionId, data, open, busy, failed, scope, query, onScope, onSearch, onPage, onlyUnavailable, problemSupported, onUnavailable }: {
  sessionId?:string; data?: ListResult; open: (r: Run) => void; busy: boolean; failed?: string
  scope: 'all' | 'session'; query: string; onScope: (scope: 'all' | 'session') => void; onSearch: (query: string) => void; onPage: (offset: number) => void
  onlyUnavailable: boolean; problemSupported: boolean; onUnavailable: (only: boolean) => void
}): React.ReactElement {
  const [draft, setDraft] = useState(query)
  const region = useRef<HTMLElement | null>(null)
  useEffect(() => setDraft(query), [query])
  const dates = new Intl.DateTimeFormat(currentLocale(), { year: 'numeric', month: 'short', day: 'numeric' })
  const dateLabel = (time: number): string => time > 0 ? dates.format(time) : t("时间未知")
  const meta = data?.history, outdated = data !== undefined && meta?.version !== 1
  const recordCount = meta?.total === 1 ? t("1 条") : meta ? String(meta.total) + t(" 条") : ''
  const comparisonNoun = meta?.total === 1 ? t("次比较", { count: 1 }) : t("次比较")
  const rows = [...(data?.runs ?? []), ...(data?.legacy ?? [])].sort((a, b) => b.createdAt - a.createdAt || (a.runId === b.runId ? 0 : a.runId < b.runId ? 1 : -1))
  return (
    <section ref={region} className="ac-history" aria-label={t("比较记录列表")} aria-busy={busy} tabIndex={-1}>
      {meta && <div className="ac-history-totals"><span><b>{meta.total}</b>{comparisonNoun}</span>{!!meta.unavailable && <span><b>{meta.unavailable}</b>{t("需处理")}</span>}</div>}
      <div className="ac-history-controls">
        <label>{t("记录范围")}<select aria-label={t("记录范围")} value={sessionId ? scope : 'all'} disabled={outdated} onChange={event => onScope(event.target.value as 'all' | 'session')}><option value="all">{t("全部对话")}</option>{sessionId && <option value="session">{t("当前对话")}</option>}</select></label>
        <form className="ac-history-search" role="search" onSubmit={event => { event.preventDefault(); onSearch(draft) }}>
          <label>{t("查找记录")}<input type="search" aria-label={t("搜索比较记录")} placeholder={t("需求、项目或运行编号")} maxLength={200} value={draft} disabled={outdated} onChange={event => setDraft(event.target.value)} /></label>
          <button className="ac-btn" type="submit" disabled={outdated}>{t("搜索")}</button>
          {(query || draft) && <button className="ac-text-btn" type="button" disabled={outdated} onClick={() => { setDraft(''); onSearch('') }}>{t("清空搜索")}</button>}
        </form>
      </div>
      {problemSupported && <label className="ac-history-issue-filter"><input type="checkbox" role="switch" checked={onlyUnavailable} onChange={event => onUnavailable(event.target.checked)} />{t("只看需处理")}</label>}
      <div className="ac-history-status" role="status">{busy ? <><span className="ac-spin" />{t("正在读取记录…")}</> : failed ? t("记录读取失败，原始文件仍保留。") : meta ? t("{0} · {1}{2}", { 0: scope === 'all' ? t("全部对话") : t("当前对话"), 1: recordCount, 2: meta.query ? t(" · 搜索“{0}”", { 0: meta.query }) : '' }) : t("已读取当前服务端提供的记录")}</div>
      {outdated && <div className="ac-feedback" role="alert">{t("服务端尚未更新。请重启 DSH 后使用全部对话、搜索与翻页；以下仍是旧服务端返回的记录。")}</div>}
      {!!meta?.unavailable && <div className="ac-feedback" role="alert">{t("有 ")}{meta.unavailable}{t(" 条记录无法安全载入。这些记录保持只读，原始文件已保留；可打开“只看需处理”查看原因。")}</div>}
      {busy && !rows.length && <div className="ac-history-skeleton" aria-hidden="true">{Array.from({length:6},(_,i)=><i key={i}/>)}</div>}
      {!busy && !failed && rows.length === 0 && <div className="ac-empty">{!query && !onlyUnavailable && scope==='all' && <span className="ac-sleeping"><WhaleFace stage="cancelled"/></span>}{query ? t("没有匹配的记录。换个关键词，或清空搜索查看已有比较。") : onlyUnavailable ? t("没有需处理的记录。取消筛选可以查看其它比较。") : scope === 'session' ? t("当前对话还没有比较。切换到“全部对话”可以查看以前的结果。") : t("还没有比较记录。点输入框左下角的 A|B，在主对话里开始第一次真实比较。")}{!query && !onlyUnavailable && sessionId && <button type="button" className="ac-btn" onClick={()=>returnToComposer(sessionId)}>{t("去输入框试一次")}</button>}</div>}
      {rows.map((r,i) => {
        const date=dateLabel(r.createdAt)
        const root = 'legacy' in r ? undefined : comparisonLocation(r)
        const subfolder = !('legacy' in r) && !r.target && r.baseline.projectPath
        const separator = root?.includes('\\') ? '\\' : '/'
        const location = root && subfolder ? root.replace(/[\\/]$/, '') + separator + subfolder.split('/').join(separator) : root
        const adoption = 'legacy' in r ? undefined : r.adoption
        const pillTone = adoption?.state === 'needs-recovery' || adoption?.state === 'needs-attention' ? 'warn' :
          r.state === 'adopted' ? 'ok' : ACTIVE.has(r.state) ? 'brand' : ''
        return <React.Fragment key={r.runId}>
          {(!i || dateLabel(rows[i-1]!.createdAt)!==date) && <h3 className="ac-history-day">{date}</h3>}
          {'legacy' in r ? (
        <div key={r.runId} className={`ac-hrow legacy${r.unavailable ? ' ac-hrow-unavailable' : ''}`} title={r.unavailable ? t("无法安全载入，原始记录保留") : t("旧版本记录只读，原始文件保留")}>
          <span className="ac-pill">{r.unavailable ? t("需处理") : t("旧版")}</span>
          <span className="ac-hrow-copy"><span className="t">{r.task}</span><span className="ac-meta">{r.runId}{t(" · 只读")}</span>{r.reason && <span className="ac-history-problem"><Diagnostic text={r.reason} /></span>}</span>
          <span className="ac-meta">{r.createdAt > 0 ? when(r.createdAt) : t("时间未知")}</span>
        </div>
      ) : (
        <button key={r.runId} className="ac-hrow" onClick={() => open(r)}>
          <span className="ac-history-dots" data-none={r.choice?.pick==='none'} aria-hidden="true">{r.candidates?.map(c=><i key={c.label} data-label={c.label} data-picked={r.choice?.pick===c.label}/>)}</span>
          <span className={`ac-pill ${pillTone}`}>{adoption ? adoptionLabel(adoption) : t(STATE_TEXT[r.state]) ?? r.state}</span>
          <span className="ac-hrow-copy"><span className="t" title={r.task}>{r.task}</span><span className="ac-meta" title={location}>{location?.split(/[\\/]/).filter(Boolean).at(-1) ?? (r.target ? t("未选择文件夹") : t("项目未知"))} · {r.runId}{r.copiesOrphaned ? <span className="ac-hrow-orphan">{t(" · 原项目已不在，可释放副本")}</span> : null}{r.choice?.reasons?.length ? <span className="ac-hrow-why">{t(" · 因为")}{PICK_REASONS.filter(reason => r.choice!.reasons!.includes(reason.id)).slice(0, 3).map(reason => t(reason.name)).join(t("、"))}</span> : null}</span></span>
          <span className="ac-meta">{r.choice?.pick && r.choice.pick !== 'none' ? t("选了 {0} · ", { 0: r.choice.pick }) : ''}{when(r.createdAt)}</span>
        </button>
      )}</React.Fragment>})}
      {meta && meta.total > 0 && <nav className="ac-history-pages" aria-label={t("记录翻页")}><span>{meta.offset + 1}–{Math.min(meta.offset + meta.limit, meta.total)} / {recordCount}</span><div className="ac-row"><button className="ac-btn" disabled={busy || meta.offset === 0} onClick={() => { region.current?.focus(); region.current?.scrollIntoView({ block: 'start' }); onPage(Math.max(0, meta.offset - meta.limit)) }}>{t("上一页")}</button><button className="ac-btn" disabled={busy || !meta.hasNext} onClick={() => { region.current?.focus(); region.current?.scrollIntoView({ block: 'start' }); onPage(meta.offset + meta.limit) }}>{t("下一页")}</button></div></nav>}
    </section>
  )
}
function Guide({ sessionId }: { sessionId?: string }): React.ReactElement {
  const mode = useAbMode(sessionId)
  const visibleSession = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    visibleSession.current = sessionId
    return () => { visibleSession.current = undefined }
  }, [sessionId])
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const example = async (): Promise<void> => {
    if (!sessionId) return
    setBusy(true); setError(undefined)
    try {
      const result = await executeComparison(sessionId, '', true)
      if (visibleSession.current !== sessionId) return
      if (result.kind === 'success') setOpen(undefined)
      else setError(result.text ?? t("示例未能开始"))
    } catch (e) {
      if (visibleSession.current === sessionId) setError((e as Error).message)
    } finally {
      if (visibleSession.current === sessionId) setBusy(false)
    }
  }
  const openComposer = async (): Promise<void> => {
    if (!sessionId) return
    if (!mode.loaded) {
      await loadMode(sessionId)
      if (visibleSession.current !== sessionId) return
      if (!mode.loaded) {
        setError(mode.error ?? t("比较设置尚未读取，请稍后重试"))
        return
      }
    }
    const unavailable = clientSupportMessage(sessionId)
    if (unavailable || !enterMode(sessionId)) {
      setError(unavailable ?? t("输入框正在提交或已有其他命令模式，请等它结束后再切换。"))
      return
    }
    mode.collapsed = false
    saveMode(sessionId, { ...mode.preferences, enabled: true })
    returnToComposer(sessionId)
  }
  return <div className="ac-guide">
    <div><span className="ac-eyebrow">{t("从比较到交付")}</span><h2 className="ac-h1">{t("体验真实结果，做出开发决策。")}</h2><p className="ac-lead">{t("适合存在多种可行方案的界面、布局与交互任务。已有明确答案的小修复通常用一个 Agent 更直接。")}</p></div>
    <ol className="ac-guide-steps">
      <li><span className="ac-guide-mini" aria-hidden="true"><span className="ac-logo">A|B</span><StyleSwatch id="conservative"/><StyleSwatch id="bold"/></span><b>{t("在主对话里开启 A|B")}</b><p>{t("选择比较方式和版本数，在原输入框写需求。更多设置里可以调整风格和每版时长。")}</p></li>
      <li><span className="ac-guide-mini" aria-hidden="true"><WhaleFace stage="generating"/><WhaleFace stage="verifying"/></span><b>{t("各版并行运行")}</b><p>{t("展开过程查看每版最近的动作。生成和验收分别记录，已配置的检查会显示结果。")}</p></li>
      <li><span className="ac-guide-mini" aria-hidden="true"><span className="ac-guide-letter" data-label="A">A</span><span className="ac-guide-letter" data-label="B">B</span></span><b>{t("体验并选择")}</b><p>{t("阅读回答、打开文件或试用页面，再选你愿意继续的一版。盲选会在选择后揭晓。")}</p></li>
      <li><span className="ac-guide-mini" aria-hidden="true"><span className="ac-guide-diff">+ −</span><WhaleFace stage="ready" eligible/></span><b>{t("审查并继续")}</b><p>{t("回答可以接回主对话。写入项目之前，先核对文件改动、目标和预演结果，再单独确认。")}</p></li>
    </ol>
    <section className="ac-guide-tasks"><h3>{t("适合什么任务")}</h3><div>{[[t("回答"),t("比较几种解释或文案。")],[t("文件"),t("检查交付文件与源码。")],[t("网页"),t("并排操作候选页面。")]].map(([name,text])=><article key={name}><b>{name}</b><p>{text}</p></article>)}</div></section>
    <details className="ac-details ac-guide-styles"><summary>{t("浏览八种风格")}</summary><div>{STYLE_CATALOG.map(style=><span key={style.id}><StyleSwatch id={style.id}/>{t(style.name)}</span>)}</div></details>
    <details className="ac-details ac-guide-faq"><summary>{t("盲选会隐藏哪些信息？")}</summary><p>{t("风格、模型、用量、改动规模和安装日志在选择后显示。")}</p></details>
    <div className="ac-case"><div><b>{t("试跑真实的示例商店")}</b><span>{t("新建独立仓库，不修改当前项目。基础示例实现搜索与清空；完整示例再加入组合筛选和手机适配。使用当前比较与时长设置，各版分别消耗用量；任务、结果和选择保留在主对话。")}</span><label className="ac-budget">{t("示例范围 ")}<select aria-label={t("内置示例范围")} disabled={!sessionId || busy || !mode.loaded} value={mode.preferences.exampleKind ?? 'quick'} onChange={e => { if (sessionId) saveMode(sessionId, { ...mode.preferences, exampleKind: e.target.value as 'quick' | 'full' }) }}><option value="quick">{t("基础 · 搜索与清空")}</option><option value="full">{t("完整 · 组合筛选与手机适配")}</option></select></label></div><button className="ac-btn primary" disabled={!sessionId || busy || !mode.loaded} onClick={() => { void example() }}>{busy ? t("正在创建…") : t("试跑内置示例")}</button></div>
    {!sessionId && <div className="ac-feedback" role="status">{t("当前没有打开的对话。打开或新建一个对话后，就可以试跑示例或回到输入框开启比较。")}</div>}
    {error && <div className="ac-feedback" role="alert"><Diagnostic text={error} /></div>}
    {(mode.preferences.exampleKind ?? 'quick') === 'quick' && <ExampleTimingEvidence />}
    <button type="button" className="ac-btn" disabled={!sessionId || busy || mode.loading} onClick={() => { void openComposer() }}>{t("回到输入框，开启 A|B")}</button><div className="ac-note">{t("可以在普通文件夹中比较回答和文件。网页预览取决于项目类型，请在预览中试用你关心的交互。")}</div>
  </div>
}
/** History, guidance, and expanded inspection share the same persisted records. */
function Sheet({ sessionId, runId, tab, trigger }: { sessionId: string; runId?: string; tab?: Tab; trigger?: HTMLElement }): React.ReactElement {
  const view = runId ? 'history' : tab ?? 'history'
  const selected = runId
  const [list, setList] = useState<ListResult>()
  const [err, setErr] = useState<string>()
  const [historyScope, setHistoryScope] = useState<'all' | 'session'>('all')
  const [historyQuery, setHistoryQuery] = useState('')
  const [historyOffset, setHistoryOffset] = useState(0)
  const [historyBusy, setHistoryBusy] = useState(true)
  const [onlyUnavailable, setOnlyUnavailable] = useState(false)
  const [problemSupported, setProblemSupported] = useState(false)
  const historyRequest = useRef(0)
  const historyAbort = useRef<AbortController | undefined>(undefined)
  const sheet = useRef<HTMLDialogElement>(null)
  const backdropPointer = useRef(false)
  const refreshList = useCallback(async (signal?: AbortSignal) => {
    const request = ++historyRequest.current
    historyAbort.current?.abort()
    const controller = new AbortController()
    historyAbort.current = controller
    const active = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
    setHistoryBusy(true); setErr(undefined); setList(undefined)
    try {
      const data = await call<ListResult>('list', { ...(sessionId ? { sessionId } : {}), scope: historyScope, search: historyQuery, offset: historyOffset, onlyUnavailable }, active)
      if (!active.aborted && request === historyRequest.current) { setList(data); setProblemSupported(typeof data.history?.onlyUnavailable === 'boolean') }
    } catch (e) { if (!active.aborted && request === historyRequest.current) setErr((e as Error).message) }
    finally { if (!active.aborted && request === historyRequest.current) setHistoryBusy(false) }
  }, [sessionId, historyScope, historyQuery, historyOffset, onlyUnavailable])
  useEffect(() => { const controller = new AbortController(); void refreshList(controller.signal); return () => controller.abort() }, [refreshList])
  useEffect(() => () => { historyAbort.current?.abort() }, [])
  useLayoutEffect(() => {
    // Safari does not necessarily focus a button when it is clicked.
    const previous = trigger ?? document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const element = sheet.current
    if (!element) return
    if (typeof element.showModal === 'function' && !element.open) {
      try { element.showModal() }
      catch { setErr(t("比较窗口暂时无法进入前景层。请关闭其他弹窗后重新打开。")) }
    }
    const siblings: Array<{ el: HTMLElement; inert: boolean }> = []
    let node: HTMLElement = element.parentElement!
    while (node.parentElement) {
      for (const sibling of Array.from(node.parentElement.children)) {
        if (sibling !== node && sibling instanceof HTMLElement) { siblings.push({ el: sibling, inert: sibling.inert }); sibling.inert = true }
      }
      node = node.parentElement
      if (node === document.body) break
    }
    element.focus()
    const focusables = (): HTMLElement[] => Array.from(element.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),textarea:not(:disabled),select:not(:disabled),summary,iframe,[tabindex="0"]')).filter((el) => el.getClientRects().length > 0 && !el.closest('[hidden]'))
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); setOpen(undefined) }
      if (e.key === 'Tab') {
        const items = focusables(), first = items[0], last = items.at(-1)
        if (!first) { e.preventDefault(); element.focus() }
        else if (e.shiftKey && (document.activeElement === first || document.activeElement === element)) { e.preventDefault(); last?.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    const onFocus = (e: FocusEvent): void => { if (e.target instanceof Node && !element.contains(e.target)) element.focus() }
    document.addEventListener('keydown', onKey)
    document.addEventListener('focusin', onFocus)
    return () => {
      document.removeEventListener('keydown', onKey); document.removeEventListener('focusin', onFocus)
      for (const item of siblings) item.el.inert = item.inert
      document.body.style.overflow = previousOverflow
      if (element.open) element.close()
      const composer = focusComposerOnClose
      focusComposerOnClose = undefined
      if (composer) inputShell(composer)?.focus?.()
      else if (previous?.isConnected && previous !== document.body && previous !== document.documentElement) previous.focus()
      else (document.querySelector<HTMLElement>('[data-ac-settings-history]') ?? document.querySelector<HTMLElement>('.ac-mode-btn:not(:disabled)'))?.focus()
    }
  }, [])
  const current = list?.runs.find((r) => r.runId === selected)
  const navigate = (next: Tab): void => {
    setOpen(sessionId, undefined, next, trigger)
    if (next === 'history') void refreshList()
  }
  return (
    <div {...interfaceDirection()} className="ac-root">
      <Styles /><div className="ac-mask" onClick={() => setOpen(undefined)} />
      <dialog ref={sheet} className="ac-sheet" role="dialog" aria-modal="true" aria-label="AgentCompare" tabIndex={-1}
        onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(undefined) } }}
        onCancel={event => { event.preventDefault(); setOpen(undefined) }}
        onPointerDown={event => {
          const r = event.currentTarget.getBoundingClientRect()
          backdropPointer.current = event.target === event.currentTarget && (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
        }}
        onClick={event => {
          const r = event.currentTarget.getBoundingClientRect()
          const outside = event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom
          if (backdropPointer.current && event.target === event.currentTarget && outside) setOpen(undefined)
          backdropPointer.current = false
        }}>
        <Ambient busy={current?.state === 'running'} />
        <header className="ac-head"><span className="ac-logo">A|B</span><span className="ac-title">AgentCompare</span><span className="ac-header-caption">{t("跑过再选")}</span><span className="ac-spacer" /><LanguageControl compact />
          <nav className="ac-tabs" aria-label={t("比较工作区")}>{(['history', 'guide'] as const).map((item) => { const text = { history: t("历史记录"), guide: t("使用教程") }[item]; return <button key={item} className={`ac-tab${view === item && !selected ? ' on' : ''}`} aria-current={view === item && !selected ? 'page' : undefined} data-text={text} onClick={() => navigate(item)}>{text}</button> })}</nav>
          <button className="ac-icon-btn" onClick={() => setOpen(undefined)} aria-label={t("关闭（Esc）")} title={t("关闭（Esc）")}><IconClose /></button>
        </header>
        <StaleBackendNotice call={call} />
        {err && <div className="ac-error" role="alert"><Diagnostic text={err} /><button className="ac-text-btn" onClick={() => { void refreshList() }}>{t("重试")}</button></div>}
        <div className="ac-body">{selected ? <>
          <div className="ac-run-heading"><button className="ac-text-btn" onClick={() => navigate('history')}>{t("← 比较记录")}</button><span className="ac-task" title={current?.task}>{current?.task ?? t("比较结果")}</span><span className="ac-meta">{selected}</span></div>
          <RunView key={selected} runId={selected} {...(sessionId || current?.sessionId ? { sessionId: sessionId || current?.sessionId } : {})} {...(current ? { initial: current } : {})} onDone={() => navigate('history')} />
        </> : view === 'guide' ? <Guide {...(sessionId ? { sessionId } : {})} /> : <History {...(sessionId ? { sessionId } : {})} data={list} open={r => setOpen(sessionId || r.sessionId || '', r.runId, undefined, trigger)} busy={historyBusy} failed={err} scope={sessionId ? historyScope : 'all'} query={historyQuery} onScope={scope => { setHistoryScope(scope); setHistoryOffset(0) }} onSearch={query => { const trimmed = query.trim(); if (trimmed === historyQuery && historyOffset === 0) void refreshList(); else { setHistoryQuery(trimmed); setHistoryOffset(0) } }} onPage={setHistoryOffset} onlyUnavailable={onlyUnavailable} problemSupported={problemSupported} onUnavailable={only => { setOnlyUnavailable(only); setHistoryOffset(0) }} />}</div>
      </dialog>
    </div>
  )
}
const SettingsChevron = (): React.ReactElement => (
  <svg className="ac-settings-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
)
/** Low-frequency AgentCompare controls belong in settings, not the conversation tab row. */
function AgentCompareSettings({ close }: { close?: () => void }): React.ReactElement {
  const sessionId = useActiveSessionId()
  useEffect(() => {
    if (!close) return
    closeHostSettings = close
    return () => { if (closeHostSettings === close) closeHostSettings = undefined }
  }, [close])
  return (
    <div {...interfaceDirection()} className="ac-root ac-settings-page">
      <Styles />
      <header className="ac-settings-lead">
        <span className="ac-eyebrow">AgentCompare</span>
        <h2>{t("跑过再选")}</h2>
        <p>{t("体验真实结果，做出开发决策。")}</p>
      </header>
      <section className="ac-settings-group" aria-label={t("偏好设置")}>
        <h3 className="ac-settings-group-title">{t("偏好设置")}</h3>
        <div className="ac-settings-card">
          <div className="ac-settings-item">
            <div className="ac-settings-copy"><b>{t("界面语言")}</b><p>{t("语言设置只影响界面，不修改应用或记录。")}</p></div>
            <LanguageControl />
          </div>
        </div>
      </section>
      <section className="ac-settings-group" aria-label={t("记录与帮助")}>
        <h3 className="ac-settings-group-title">{t("记录与帮助")}</h3>
        <div className="ac-settings-card">
          <button type="button" className="ac-settings-link" data-ac-settings-history="true" aria-label={t("打开 AgentCompare 比较记录")} aria-haspopup="dialog" onClick={event => setOpen(sessionId ?? '', undefined, undefined, event.currentTarget)}>
            <span className="ac-settings-copy"><b>{t("比较记录")}</b><small>{t("查看以前的比较，重新打开结果、选择与采用记录。")}</small></span>
            <SettingsChevron />
          </button>
          <div className="ac-settings-divider" role="presentation" />
          <button type="button" className="ac-settings-link" data-ac-settings-guide="true" aria-label={t("打开 AgentCompare 使用教程")} aria-haspopup="dialog" onClick={event => setOpen(sessionId ?? '', undefined, 'guide', event.currentTarget)}>
            <span className="ac-settings-copy"><b>{t("使用教程")}</b><small>{t("了解怎样开启比较、体验各版并决定是否采用。")}</small></span>
            <SettingsChevron />
          </button>
        </div>
      </section>
    </div>
  )
}
function Overlay(): React.ReactElement | null {
  const open = useOpen()
  return open === undefined ? null : <Sheet key={open.sessionId} sessionId={open.sessionId} {...(open.runId ? { runId: open.runId } : {})} {...(open.tab ? { tab: open.tab } : {})} {...(open.trigger ? { trigger: open.trigger } : {})} />
}
/**
 * DSH 0.2.1 treats any client entry that fails to activate as a fatal web
 * boot (the desktop app then disables every third-party plugin). So nothing
 * here may throw: a slot that cannot be registered only loses that surface.
 */
function localized(Component: React.ComponentType<any>): React.ComponentType<any> {
  return function LocalizedRoot(props: any): React.ReactElement {
    useSyncExternalStore(subscribeLocale, localeSnapshot, localeSnapshot)
    return <Component {...props} />
  }
}
export function apply(ctx: ClientCtx): void {
  openSession = takeSheetAfterReload()
  clientCtx = ctx as unknown as typeof clientCtx
  clientSlots = ctx.slots
  const disposers: Array<() => void> = []
  const safely = (label: string, fn: () => () => void): void => {
    try {
      disposers.push(fn())
    } catch (error) {
      console.warn(`[dsh-agent-compare] ${label} unavailable:`, error)
    }
  }
  const withSession = (sessionId: string): { sessionId: string } => ({ sessionId })
  safely('settings section', () => ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section', id: 'agent-compare', order: 18, label: 'AgentCompare', registrant: 'dsh-agent-compare', inject: () => ({}),
  }, localized(AgentCompareSettings))))
  safely('composer A|B button', () => ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left', id: 'agent-compare', order: 50, registrant: 'dsh-agent-compare', inject: withSession,
  }, localized(AbModeButton))))
  safely('composer settings', () => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
    name: 'conversation.input.dock', id: 'agent-compare-settings', order: 10, registrant: 'dsh-agent-compare', inject: withSession,
  }, localized(ComposerDock))))
  safely('/ab command view', () => ctx.slots.inject('conversation.chat.commandview', () => ctx.slots.register({
    name: 'conversation.chat.commandview', key: 'ab', registrant: 'dsh-agent-compare', inject: withSession,
  }, localized(CommandView))))
  safely('tool view', () => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
    name: 'tool.call.toolview', key: 'agent_compare_start', registrant: 'dsh-agent-compare', inject: withSession,
  }, localized(ToolView))))
  safely('overlay', () => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'agent-compare', order: 30, registrant: 'dsh-agent-compare', inject: () => ({}),
  }, localized(Overlay))))
  try {
    ctx.effect?.(() => () => {
      rememberSheetForReload()
      for (const d of disposers.reverse()) d()
    })
  } catch (error) {
    console.warn('[dsh-agent-compare] cleanup hook unavailable:', error)
  }
}
