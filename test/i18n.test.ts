import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFile, readdir } from 'node:fs/promises'
import { currentLocale, deviceLocale, interfaceLanguages, languagePreference, localeSnapshot, setLanguagePreference, subscribeLocale, t, translatedDiagnostic } from '../src/client/i18n.ts'
import { messages } from '../src/client/messages.ts'
import { additionalLanguages, translations } from '../src/client/locales.ts'

const KEY = 'agent-compare.interface-language.v1'
let storage: Map<string, string>, events: EventTarget
beforeEach(() => {
  storage = new Map(); events = new EventTarget()
  vi.stubGlobal('window', Object.assign(events, { localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => { storage.set(key, value) } } }))
  vi.stubGlobal('navigator', { languages: ['en-US'], language: 'en-US' })
  setLanguagePreference('auto')
})
afterEach(() => { vi.unstubAllGlobals() })

describe('interface language', () => {
  it('follows the preferred device language, with explicit choices taking precedence', () => {
    expect(currentLocale()).toBe('en')
    vi.stubGlobal('navigator', { languages: ['zh-Hant', 'en-US'] })
    expect(currentLocale()).toBe('zh-CN')
    setLanguagePreference('en'); expect(currentLocale()).toBe('en')
    expect(storage.get(KEY)).toBe('en')
    setLanguagePreference('auto'); expect(currentLocale()).toBe('zh-CN')
    expect(languagePreference()).toBe('auto')
  })
  it('matches regional settings in priority order and uses English when none match', () => {
    expect(deviceLocale(['it-IT', 'ko-KR', 'ja'])).toBe('ko')
    expect(deviceLocale(['ar-EG', 'en'])).toBe('ar')
    expect(deviceLocale(['ru_RU'])).toBe('ru')
    expect(deviceLocale(['PT_pt'])).toBe('pt-BR')
    expect(deviceLocale(['zh-Hant-TW'])).toBe('zh-CN')
    expect(deviceLocale(['en-GB', 'fr'])).toBe('en')
    expect(deviceLocale(['unrecognized'])).toBe('en')
    expect(deviceLocale([])).toBe('en')
    expect(() => setLanguagePreference('constructor' as 'auto')).toThrow('Unsupported interface language')
  })
  it.each(interfaceLanguages)('preserves typed values, unknown diagnostics and whitespace in %s', locale => {
    vi.stubGlobal('navigator', { languages: [locale] })
    expect(currentLocale()).toBe(locale)
    setLanguagePreference(locale)
    expect(languagePreference()).toBe(locale)
    expect(storage.get(KEY)).toBe(locale)
    const raw = '<strong>日本語 {1} C:\\Work\\src & español</strong>'
    const label = t('候选 {0}', { 0: raw })
    expect(label).toContain(raw)
    expect(t(' \n候选 {0}\t', { 0: raw })).toBe(' \n' + label + '\t')
    expect(translatedDiagnostic('ENOSPC: cannot write 中文')).toBe(locale === 'zh-CN' ? 'ENOSPC: cannot write 中文' : undefined)
    expect(t('自定义：{0}', { 0: 'Bold' })).toContain('Bold')
  })
  it('uses the singular comparison noun in the history counter', () => {
    for (const [index, locale] of interfaceLanguages.entries()) {
      setLanguagePreference(locale)
      expect(t('次比较', { count: 1 })).toBe(['次比较', 'comparison', '件の比較', '회 비교', 'comparación', 'comparação', 'comparaison', 'Vergleich', 'karşılaştırma', 'сравнение', 'مقارنة'][index])
      expect(t('次比较', { count: 2 })).toBe(t('次比较'))
    }
  })
  it('checks every localized message and placeholder against its source', () => {
    const variables = (s: string) => s.match(/\{\d+\}/g)?.sort() ?? []
    expect(Object.keys(translations).sort()).toEqual(Object.keys(messages).sort())
    for (const [key, row] of Object.entries(translations)) {
      expect(messages[key], key).toBeDefined()
      expect(row, key).toHaveLength(additionalLanguages.length)
      for (const [column, locale] of additionalLanguages.entries()) {
        const text = row[column]!
        setLanguagePreference(locale)
        expect(t(key), key).toBe(text)
        expect(text.length, key).toBeGreaterThan(0)
        expect(variables(text), key).toEqual(variables(key))
        expect(text, key).not.toMatch(/<unk>|__\w+__|7246\d/)
      }
    }
  })
  it('notifies for an explicit choice even when its effective language equals the device default', () => {
    const changed = vi.fn(), dispose = subscribeLocale(changed), first = localeSnapshot()
    setLanguagePreference('en')
    expect(localeSnapshot()).not.toBe(first); expect(changed).toHaveBeenCalledOnce()
    dispose(); setLanguagePreference('zh-CN'); expect(changed).toHaveBeenCalledOnce()
  })
  it('synchronizes storage changes across tabs and releases its subscriptions', () => {
    const changed = vi.fn(), dispose = subscribeLocale(changed)
    const event = Object.assign(new Event('storage'), { key: KEY, newValue: 'zh-CN' })
    events.dispatchEvent(event)
    expect(currentLocale()).toBe('zh-CN'); expect(changed).toHaveBeenCalledOnce()
    dispose(); events.dispatchEvent(Object.assign(new Event('storage'), { key: KEY, newValue: 'en' }))
    expect(changed).toHaveBeenCalledOnce()
  })
  it('keeps the in-memory selection if persistent browser storage is unavailable', () => {
    Object.defineProperty(window, 'localStorage', { get: () => { throw new Error('storage unavailable') }, configurable: true })
    expect(() => setLanguagePreference('en')).not.toThrow()
    expect(currentLocale()).toBe('en')
  })
  it('formats translated labels without interpreting parameter values or changing unknown content', () => {
    setLanguagePreference('en')
    expect(t('候选 {0}', { 0: 'A' })).toBe('Candidate A')
    expect(t('候选 {0}', { 0: '<img src=x onerror=alert(1)>' })).toBe('Candidate <img src=x onerror=alert(1)>')
    expect(t('user-provided content')).toBe('user-provided content')
    expect(t(undefined)).toBeUndefined()
    setLanguagePreference('zh-CN')
    expect(t('候选 {0}', { 0: 'B' })).toBe('候选 B')
    expect(t('Retry')).toBe('重试')
  })
  it('preserves unrecognized diagnostic evidence instead of inventing a translation', () => {
    setLanguagePreference('en')
    expect(translatedDiagnostic('磁盘提供程序返回了未识别错误 <raw>')).toBeUndefined()
    expect(translatedDiagnostic('包服务连接或证书检查失败')).toBe('Package registry connection or certificate check failed')
    expect(translatedDiagnostic('ENOSPC: disk full')).toBe('ENOSPC: disk full')
    setLanguagePreference('zh-CN')
    expect(translatedDiagnostic('磁盘提供程序返回了未识别错误 <raw>')).toBe('磁盘提供程序返回了未识别错误 <raw>')
  })
  it('translates exact copy including intentional surrounding whitespace', () => {
    setLanguagePreference('en')
    for (const [source, translated] of Object.entries(messages)) expect(t(source), source).toBe(translated)
    expect(t(' \n候选 {0}\t', { 0: 'A' })).toBe(' \nCandidate A\t')
    // A translation that already spaces a side keeps one space there.
    expect(t('选 ') + 'A').toBe('Choose A')
    expect(t(' 步通过')).toBe(' steps passed')
    expect(t('需求验收 ')).toBe('Acceptance: ')
    setLanguagePreference('zh-CN')
    expect(t('进程兼容方式 ')).toBe('进程兼容方式 ')
    expect(t(' · 观察到的触发：')).toBe(' · 观察到的触发：')
  })
  it('covers every explicit interface-copy call with an English entry', async () => {
    const directory = new URL('../src/client/', import.meta.url)
    for (const name of (await readdir(directory, { recursive: true })).filter(name => /\.tsx?$/.test(name))) {
      const source = await readFile(new URL('../src/client/' + name, import.meta.url), 'utf8')
      for (const match of source.matchAll(/\bt\(("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)) {
        const key: string = match[1]!.startsWith('"') ? JSON.parse(match[1]!) : match[1]!.slice(1, -1)
        expect(messages[key] ?? messages[key.trim()], `Missing English copy in ${name}: ${key}`).toBeDefined()
      }
    }
    for (const [key, value] of Object.entries(messages)) {
      expect(value, key).not.toMatch(/[\u3400-\u9fff]/)
      expect([...value.matchAll(/\{\d+\}/g)].map(x => x[0]).sort(), key).toEqual([...key.matchAll(/\{\d+\}/g)].map(x => x[0]).sort())
    }
  })
})
