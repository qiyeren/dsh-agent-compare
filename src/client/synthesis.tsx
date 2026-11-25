import React, { useId, useLayoutEffect, useRef, useState } from 'react'
import { t } from './i18n.js'
import type { Run } from './model.js'

const MAX_PREFERENCE = 500

/** Never infer usable files from a preview URL, a verdict or a screenshot. */
export function canRequestSynthesis(run: Run, sessionId: string | undefined): boolean {
  return !!sessionId && run.sessionId === sessionId && run.canSynthesize === true
    && run.candidates.filter(c => c.label !== 'S' && c.stage === 'ready').length >= 2
    && run.control?.allowed !== false && (run.state === 'judging' || run.state === 'revealed')
    && !run.adoption && !run.candidates.some(c => c.label === 'S')
}

/** An explicit, single model request; neither opening this panel nor generating S makes a pick. */
export function SynthesisControl({ run, sessionId, busy, pending, submit, view }: {
  run: Run; sessionId: string | undefined; busy: boolean; pending: boolean; submit(preference?: string): void; view(): void
}): React.ReactElement | null {
  const [expanded, setExpanded] = useState(false)
  const [draft, setDraft] = useState('')
  const panel = useId(), hint = useId(), unavailable = useId()
  const sent = useRef(false), status = useRef<HTMLParagraphElement>(null)
  const synthesis = run.candidates.find(c => c.label === 'S')
  useLayoutEffect(() => {
    if (synthesis && sent.current) {
      // The submit button disappeared. Do not steal focus if the user moved on.
      if (!document.activeElement || document.activeElement === document.body) status.current?.focus({ preventScroll: true })
      sent.current = false
    }
  }, [!!synthesis])
  if (synthesis) {
    if (run.adoption) return null
    const text = synthesis.stage === 'ready' ? t("综合版 S 已就绪，可与原版比较。")
      : ['failed', 'cancelled', 'interrupted'].includes(synthesis.stage) ? t("综合版 S 未完成。原版结果和已有选择仍保留。")
      : t("正在生成或验收综合版 S。原版结果和已有选择仍保留。")
    return <div className="ac-synthesis"><p ref={status} tabIndex={-1} role="status">{text}</p>
      {synthesis.stage === 'ready' && <button type="button" className="ac-btn sm" onClick={view}>{t("查看综合版 S")}</button>}</div>
  }
  // A missing capability means an older host, not a usable endpoint. A foreign conversation cannot spend here.
  if (run.canSynthesize === undefined || !sessionId || run.sessionId !== sessionId || run.control?.allowed === false
    || run.adoption || (run.state !== 'judging' && run.state !== 'revealed')) return null
  const available = canRequestSynthesis(run, sessionId)
  const reason = run.candidates.filter(c => c.stage === 'ready').length < 2 ? t("需要至少两份可用于综合的原版结果。") : t("本轮暂不能综合，请检查原版结果和副本状态。")
  return <div className="ac-synthesis">
    <button type="button" className="ac-btn sm" aria-expanded={expanded} aria-controls={panel}
      disabled={busy || !available} aria-describedby={!available ? unavailable : undefined}
      onClick={() => setExpanded(value => !value)}>{t("综合原版优点")}</button>
    {!available && <span className="ac-meta" id={unavailable}>{reason}</span>}
    <div id={panel} className="ac-synthesis-panel" hidden={!expanded}>
      <p id={hint}>{t("由本对话的当前模型参考原版结果，另生成候选 S，会增加模型用量。不会改选或采用任何版本；写入项目前仍需单独确认。")}{' '}{t("每轮只能综合一次，即使失败也可以继续选用原版。")}</p>
      <label><span>{t("综合偏好（可选，最多 500 字）")}</span>
        <textarea rows={2} maxLength={MAX_PREFERENCE} value={draft} disabled={busy || !available}
          placeholder={t("例如：保留 A 的布局，采用 B 的筛选方式。")}
          onChange={e => setDraft(e.currentTarget.value.slice(0, MAX_PREFERENCE))} />
      </label>
      <div className="ac-row"><button type="button" className="ac-btn" disabled={busy || !available} aria-describedby={hint}
        onClick={() => { if (busy || !available) return; sent.current = true; submit(draft.trim() || undefined) }}>
        {pending ? t("正在提交综合请求…") : t("生成综合版 S")}
      </button><span className="ac-meta">{draft.length}/{MAX_PREFERENCE}</span></div>
    </div>
  </div>
}
