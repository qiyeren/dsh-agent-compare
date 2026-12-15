import React, { useState, useSyncExternalStore } from 'react'
import { currentLocale, interfaceLanguages, languageNames, languagePreference, localeSnapshot, setLanguagePreference, subscribeLocale, t, translatedDiagnostic, type LocalePreference } from './i18n.js'

import { localizeResponseProblem } from './api-response.js'

export function LanguageControl({ compact = false }: { compact?: boolean }): React.ReactElement {
  useSyncExternalStore(subscribeLocale, localeSnapshot, localeSnapshot)
  return <label className={`ac-language${compact ? ' compact' : ''}`} title={t('语言设置只影响界面，不修改应用或记录。')}>
    <span className={compact ? 'ac-sr' : ''}>{t('界面语言')}</span>
    <select aria-label={t('界面语言')} value={languagePreference()} onChange={event => setLanguagePreference(event.target.value as LocalePreference)}>
      <option value="auto">{t(compact ? '自动' : '跟随系统')}</option>
      {interfaceLanguages.map(locale => <option key={locale} value={locale} lang={locale} dir={locale === 'ar' ? 'rtl' : 'ltr'} title={languageNames[locale]}>{compact && locale === 'pt-BR' ? 'Português' : languageNames[locale]}</option>)}
    </select>
  </label>
}

/** A known first line followed by the service's own words, which are shown as written. */
const SERVICE_SAID = /^([^\n]+)\n模型服务返回：([\s\S]+)$/
/** Backend facts with a number or a reason in them; the interface has a template for each. */
const FACT_PATTERNS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^超出生成时间预算（(\d+) 分钟）时还没有改动任何文件。$/, '超出生成时间预算（{0} 分钟）时还没有改动任何文件。'],
  [/^Agent 没有正常结束（([^）]+)），也没有改动任何文件。$/, 'Agent 没有正常结束（{0}），也没有改动任何文件。'],
]
function factText(text: string): string | undefined {
  for (const [pattern, template] of FACT_PATTERNS) {
    const m = pattern.exec(text)
    if (m) return t(template, { 0: m[1]! })
  }
  return undefined
}

export function Diagnostic({ text }: { text?: string }): React.ReactElement | null {
  const [expanded, setExpanded] = useState(false)
  if (!text) return null
  const said = SERVICE_SAID.exec(text)
  const lead = said ? translatedDiagnostic(said[1]!) : undefined
  if (said && lead !== undefined) return <span>{lead}{t(' 模型服务返回：')}<code className="ac-service-said">{said[2]}</code></span>
  const translated = localizeResponseProblem(text) ?? factText(text) ?? translatedDiagnostic(text)
  if (translated !== undefined) return <span>{translated}</span>
  return <span className="ac-diagnostic" lang={currentLocale()}>
    <span>{t('查看原始诊断以了解详情。')}</span>{' '}
    <button type="button" className="ac-text-btn" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{t('原始诊断')}</button>
    <span className="ac-original-diagnostic" hidden={!expanded} lang="zh-CN" dir="auto">{text}</span>
  </span>
}
