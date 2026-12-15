import React from 'react'
import { t, currentLocale } from './i18n.js'
import { Diagnostic } from './language.js'
import type { Stage, Cand, Check, Route } from './model.js'

export const PIPELINE: Array<{ stage: Stage; label: string }> = [
  { stage: 'preparing', label: '隔离副本' },
  { stage: 'generating', label: '处理请求' },
  { stage: 'sealing', label: '封存改动' },
  { stage: 'installing', label: '冻结安装' },
  { stage: 'verifying', label: '检查与构建' },
  { stage: 'previewing', label: '运行构建产物' },
]
export const STAGE_TEXT: Record<Stage, string> = {
  queued: '排队中', preparing: '准备隔离副本', generating: '正在处理', sealing: '封存改动', installing: '安装依赖',
  verifying: '检查与构建', previewing: '启动并验收页面', ready: '可以体验', failed: '失败', stopping: '正在停止', cancelled: '已停止', interrupted: '已中断',
}
export const CHECK_TEXT: Record<string, string> = { typecheck: '类型检查', lint: 'Lint', build: '构建', test: '测试', browser: '页面验收' }
export const ERROR_STAGE: Partial<Record<Stage, string>> = { preparing: '准备副本', generating: '处理请求', sealing: '封存改动', installing: '安装依赖', verifying: '检查与构建', previewing: '启动与验收页面' }
export const STATE_TEXT: Record<string, string> = {
  running: '进行中', judging: '待选择', revealed: '已揭晓', adopting: '采用中', adopted: '已采用', recovery: '需要处理', abandoned: '已结束', interrupted: '已中断',
}
export const ACTIVE = new Set(['running', 'judging', 'revealed', 'adopting', 'recovery'])
export const LIVE_POLL = new Set(['running', 'adopting'])
export const REVEALED = new Set(['revealed', 'adopting', 'adopted', 'recovery'])
export function fmt(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s >= 3600) return Math.floor(s / 3600) + 'h' + String(Math.floor(s / 60) % 60).padStart(2, '0') + 'm' + String(s % 60).padStart(2, '0') + 's'
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`
}
export function elapsed(c: Cand): number {
  if (c.verificationHistory?.length) return Object.entries(c.timings).filter(([stage]) => ['installing', 'verifying', 'previewing'].includes(stage))
    .reduce((sum, [, timing]) => sum + (timing ? Math.max(0, (timing.endedAt ?? (busyStage(c.stage) ? Date.now() : timing.startedAt)) - timing.startedAt) : 0), 0)
  const timings = Object.entries(c.timings).filter(([s]) => s !== 'ready')
  const starts = timings.map(([, t]) => t?.startedAt ?? Infinity)
  const ends = timings.map(([, t]) => t?.endedAt ?? (busyStage(c.stage) ? Date.now() : t?.startedAt ?? 0))
  const first = Math.min(...starts)
  return Number.isFinite(first) ? Math.max(...ends) - first : 0
}
export function busyStage(s: Stage): boolean {
  return !['ready', 'failed', 'cancelled', 'interrupted', 'queued'].includes(s)
}
export function routeText(r?: Route): string {
  return r?.model ? `${r.model}${r.provider ? ` · ${r.provider}` : ''}` : ''
}
export function when(ts: number): string {
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
export function StagePill({ c }: { c: Cand }): React.ReactElement {
  // An answer, or files with nothing to run, is judged by its content: there are no checks to miss.
  const judgedByContent = c.result !== undefined && !(c.checks?.length)
  const complete = judgedByContent || Boolean(c.checks?.length && c.checks.every(check => check.outcome === 'passed'))
  const kind = c.stage === 'ready' ? c.verdict?.eligible ? complete ? 'ok' : '' : c.verdict ? 'err' : '' : c.stage === 'failed' ? 'err' : c.stage === 'interrupted' ? 'warn' : busyStage(c.stage) ? 'brand' : ''
  const availability = c.previewUrl ? t("可预览") : c.hasScreenshot || c.hasMobileScreenshot ? t("截图记录") : c.result !== undefined ? t("已完成") : t("验收完成")
  const status = judgedByContent ? t("按内容比较") : c.verdict ? c.verdict.eligible ? complete ? t("检查通过") : t("部分检查未运行") : t("未通过检查") : t("检查状态未知")
  const title = c.stage === 'ready' ? `${availability} · ${status}` : t(STAGE_TEXT[c.stage])
  return (
    <span className={`ac-pill ${kind}`}>
      {busyStage(c.stage) ? <span className="ac-stage-dots" aria-hidden="true"><i/><i/><i/></span> : <span className="ac-dot" />}
      {title}
    </span>
  )
}
export function Track({ c }: { c: Cand }): React.ReactElement {
  const failedAt = c.stage === 'failed' || c.stage === 'interrupted' ? c.error?.stage : undefined
  const current = PIPELINE.findIndex((p) => p.stage === (failedAt ?? c.stage))
  const label = current < 0 ? t(STAGE_TEXT[c.stage]) : t("第 {0}/{1} 步 · {2}", { 0: current + 1, 1: PIPELINE.length, 2: t(STAGE_TEXT[c.stage]) })
  return (
    <div className="ac-track" role="img" aria-label={label}>
      {PIPELINE.map((p, i) => {
        const cls = c.stage === 'ready' || i < current ? 'done' : i === current ? (failedAt ? 'bad' : busyStage(c.stage) ? 'now' : '') : ''
        return <i key={p.stage} className={cls} title={t(p.label)} />
      })}
    </div>
  )
}
export function Checks({ checks }: { checks?: Check[] }): React.ReactElement | null {
  if (!checks?.length) return null
  const icon = { passed: '✓', failed: '✕', skipped: '–', timeout: '⏱' }
  return (
    <div className="ac-checks">
      {checks.map((k) => (
        <span key={k.name} className={`ac-check ${k.outcome}`} title={k.reason ?? `${fmt(k.durationMs)}`}>
          {icon[k.outcome]} {t(CHECK_TEXT[k.name]) ?? k.name}{k.outcome === 'skipped' ? t(" 未运行") : ''}
        </span>
      ))}
    </div>
  )
}
/**
 * Page acceptance steps arrive as the backend wrote them: a label from the
 * project's configuration (kept as written) or a generated Chinese description.
 * Generated descriptions and fixed details follow the interface language.
 */
const STEP_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^在 (.+) 输入「([\s\S]*)」$/, '在 {0} 输入「{1}」'],
  [/^点击 (.+)$/, '点击 {0}'],
  [/^在 (.+) 按 (.+)$/, '在 {0} 按 {1}'],
  [/^(.+) 可见$/, '{0} 可见'],
  [/^(.+) 数量 (\d+)–(\d+|∞)$/, '{0} 数量 {1}–{2}'],
  [/^页面包含「([\s\S]*)」$/, '页面包含「{0}」'],
  [/^视口 (\d+)×(\d+)$/, '视口 {0}×{1}'],
  [/^实际数量 (\d+)$/, '实际数量 {0}'],
]
export function stepText(text: string): string {
  for (const [pattern, template] of STEP_PATTERNS) {
    const m = pattern.exec(text)
    if (m) return t(template, Object.fromEntries(m.slice(1).map((value, i) => [String(i), value])))
  }
  return t(text)
}
export function Verdict({ c }: { c: Cand }): React.ReactElement | null {
  const v = c.verdict
  if (v === undefined) return null
  const steps = c.checks?.find((k) => k.name === 'browser')?.steps
  return (
    <>
      <div className={`ac-verdict ${v.eligible ? 'ok' : 'bad'}`}>
        {v.eligible ? t("✓ 已通过已配置的检查；采用前仍需审查与目标核验") : t("✕ 当前不能采用：{0}", { 0: v.reasons.map(message => t(message)).join('; ') })}
        {v.warnings.length > 0 && <small>{v.warnings.map((message, index) => <React.Fragment key={index}>{index > 0 && '; '}<Diagnostic text={message} /></React.Fragment>)}</small>}
      </div>
      {steps && steps.length > 0 && (
        <details className="ac-details">
          <summary>{t("需求验收 ")}{steps.filter((s) => s.ok).length}/{steps.length}{t(" 步通过")}</summary>
          <ul className="ac-steps-list">
            {steps.map((s, i) => <li key={i} className={s.ok ? 'ok' : 'bad'}>{s.ok ? '✓' : '✕'} {stepText(s.label)}{s.detail ? t('（{0}）', { 0: stepText(s.detail) }) : ''}</li>)}
          </ul>
        </details>
      )}
    </>
  )
}
