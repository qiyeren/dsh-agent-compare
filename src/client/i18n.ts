import { messages } from './messages.js'

import { additionalLanguages, translations } from './locales.js'

export type Locale = 'zh-CN' | 'en' | typeof additionalLanguages[number]
export const languageNames: Readonly<Record<Locale, string>> = {
  'zh-CN': '中文', en: 'English', ja: '日本語', ko: '한국어', es: 'Español',
  'pt-BR': 'Português (BR)', fr: 'Français', de: 'Deutsch', tr: 'Türkçe', ru: 'Русский', ar: 'العربية',
}
export const interfaceLanguages = ['zh-CN', 'en', ...additionalLanguages] as const
const available = new Map<string, Locale>(interfaceLanguages.map(locale => [locale.slice(0, 2), locale]))
export function deviceLocale(languages: readonly string[]): Locale {
  for (const lang of languages) {
    const code = lang?.split(/[-_]/, 1)[0]?.toLowerCase()
    const matched = code && available.get(code)
    if (matched) return matched
  }
  return 'en'
}
export type LocalePreference = 'auto' | Locale
type Parameters = Readonly<Record<string, string | number | boolean | undefined>>
const KEY = 'agent-compare.interface-language.v1'
let preference: LocalePreference | undefined
const listeners = new Set<() => void>()
function valid(value: unknown): value is LocalePreference { return value === 'auto' || (typeof value === 'string' && Object.hasOwn(languageNames, value)) }
export function languagePreference(): LocalePreference {
  if (preference !== undefined) return preference
  try { const saved: unknown = typeof window === 'undefined' ? null : window.localStorage.getItem(KEY); preference = valid(saved) ? saved : 'auto' }
  catch { preference = 'auto' }
  return preference
}
export function currentLocale(): Locale {
  const selected = languagePreference()
  if (selected !== 'auto') return selected
  const languages = typeof navigator === 'undefined' ? ['zh-CN'] : navigator.languages?.length ? navigator.languages : [navigator.language]
  return deviceLocale(languages)
}
export function localeSnapshot(): string { return `${languagePreference()}/${currentLocale()}` }
const notify = (): void => { for (const listener of listeners) listener() }
function stored(event: StorageEvent): void {
  if (event.key !== KEY && event.key !== null) return
  preference = valid(event.newValue) ? event.newValue : 'auto'
  notify()
}
export function subscribeLocale(listener: () => void): () => void {
  if (listeners.size === 0 && typeof window !== 'undefined') { window.addEventListener('storage', stored); window.addEventListener('languagechange', notify) }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== 'undefined') { window.removeEventListener('storage', stored); window.removeEventListener('languagechange', notify) }
  }
}
export function setLanguagePreference(value: LocalePreference): void {
  if (!valid(value)) throw new Error('Unsupported interface language')
  preference = value
  try { if (typeof window !== 'undefined') window.localStorage.setItem(KEY, value) } catch { /* Keep the choice in memory when browser storage is unavailable. */ }
  notify()
}
// History displays the count and noun in separate elements. Keep the noun localized even for a single comparison.
const singleComparison: Readonly<Record<Locale, string>> = {
  'zh-CN': '次比较', en: 'comparison', ja: '件の比較', ko: '회 비교', es: 'comparación',
  'pt-BR': 'comparação', fr: 'comparaison', de: 'Vergleich', tr: 'karşılaştırma', ru: 'сравнение', ar: 'مقارنة',
}
const reverse = new Map(Object.entries(messages).map(([source, translated]) => [translated, source]))
const fill = (text: string, parameters?: Parameters): string => text.replace(/\{(\d+)\}/g, (original, key: string) => parameters?.[key] === undefined ? original : String(parameters[key]))
export function t(value: string, parameters?: Parameters): string
export function t(value: string | undefined, parameters?: Parameters): string | undefined
export function t(value: string | undefined, parameters?: Parameters): string | undefined {
  if (value === undefined) return undefined
  const trimmed = value.trim()
  const exact = Object.hasOwn(messages, value)
  const source = exact ? value : Object.hasOwn(messages, trimmed) ? trimmed : reverse.get(value) ?? reverse.get(trimmed)
  if (source === undefined) return fill(value, parameters)
  const locale = currentLocale()
  if (source === '次比较' && parameters?.count === 1) return singleComparison[locale]
  if (locale === 'zh-CN') return fill(exact || source === trimmed ? value : source, parameters)
  const translated = locale === 'en' ? messages[source]! : translations[source]?.[additionalLanguages.indexOf(locale)] ?? messages[source]!
  if (exact) return fill(translated, parameters)
  // Keep the caller's spacing, unless the translation already spaces that side.
  const leading = /^\s/.test(translated) ? '' : /^\s*/.exec(value)![0], trailing = /\s$/.test(translated) ? '' : /\s*$/.exec(value)![0]
  return fill(`${leading}${translated}${trailing}`, parameters)
}
/** Unknown diagnostics stay verbatim; the UI labels them as original evidence. */
export function translatedDiagnostic(value: string): string | undefined {
  const translated = t(value)
  if (currentLocale() === 'zh-CN' || translated !== value || !/[\u3400-\u9fff]/.test(value)) return translated
  return undefined
}
