import React from 'react'
import { currentLocale, t } from './i18n.js'
import type { Cand } from './model.js'

const LEVELS = [5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2000000]
const format = (n: number): string => n.toLocaleString(currentLocale())

/** A transparent draft-only heuristic. Never used to admit or stop a request. */
export function estimateTaskTokens(draft: string): number {
  let units = 0
  for (const character of draft.replace(/^\s*\/ab(?:\s+|$)/, '').trim()) units += character.charCodeAt(0) < 128 ? 1 : 4
  return Math.ceil(units / 4)
}

export function UsageEstimate({ draft, versions, limit }: { draft: string; versions: number; limit?: number }): React.ReactElement | null {
  const tokens = React.useMemo(() => estimateTaskTokens(draft), [draft])
  if (!tokens && !limit) return null
  return <details className="ac-budget-summary ac-meta">
    <summary>{[
      tokens ? t('需求约 {0} tokens/版 · 合计约 {1}', { 0: format(tokens), 1: format(tokens * versions) }) : '',
      limit ? t('每版 {0} tokens · 共 {1} 版', { 0: format(limit), 1: versions }) : '',
    ].filter(Boolean).join(' · ')}</summary>
    {tokens ? <p>{t('仅估算需求文本，约每 4 个 ASCII 字符或 1 个其他字符计 1 token。上下文、工具调用和输出另计，实际总量与费用未知。')}</p> : null}
    {limit ? <p>{t('每版独立计量，累计用量含缓存。达到阈值后请求停止，可能超出。总量缺失时无法自动停止。')}</p> : null}
  </details>
}

export function TokenBudget({ limit, supported, disabled, onChange }: { limit?: number; supported: boolean; disabled: boolean; onChange(value?: number): void }): React.ReactElement {
  const values = limit && !LEVELS.includes(limit) ? [...LEVELS, limit].sort((a, b) => a - b) : LEVELS
  return <>
    <label className="ac-budget"><span>{t('每版 token 阈值')}</span>
      <select aria-label={t('每版 token 阈值')} value={limit ?? ''} disabled={disabled || (!supported && !limit)}
        onChange={e => onChange(e.target.value ? Number(e.target.value) : undefined)}>
        <option value="">{t('不设阈值')}</option>
        {values.map(n => <option key={n} value={n} disabled={!supported}>{format(n)}</option>)}
      </select>
    </label>
    {!!limit && <span className="ac-meta" role="status">{supported
      ? t('每版独立计量，累计用量含缓存。达到阈值后请求停止，可能超出。总量缺失时无法自动停止。')
      : t('当前宿主不支持用量控制，请关闭每版 token 阈值后重试。')}</span>}
  </>
}

export function TokenNotice({ candidate }: { candidate: Cand }): React.ReactElement | null {
  const message = candidate.generation?.ended === 'token-budget' ? t('已达每版 token 阈值，已请求停止。')
    : candidate.tokenStatus === 'near' ? t('已用至少 80% 的每版 token 阈值。')
    : candidate.tokenStatus === 'reached' ? t('最终用量达到或超过 token 阈值。')
    : candidate.tokenStatus === 'unknown' ? candidate.stage === 'generating' ? t('缺少完整用量，无法按 token 自动停止。') : t('已报告的用量不完整。')
    : undefined
  return message ? <div className="ac-budget-alert ac-meta" role="status">{message}</div> : null
}
