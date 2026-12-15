import React, { useState } from 'react'
import { t } from './i18n.js'
import { Diagnostic } from './language.js'

interface Location { home: string; next: string; fixed: boolean; revision: string; fallback: boolean; deferred?: boolean; unreadable?: string }

export function LocationControl({ sessionId, call }: {
  sessionId: string
  call<T>(method: string, data: Record<string, unknown>): Promise<T>
}): React.ReactElement {
  const [settings, setSettings] = useState<Location>()
  const [text, setText] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const update = async (next?: string): Promise<void> => {
    if (busy) return
    setBusy(true); setError(undefined); setSaved(false)
    try {
      const value = await call<Location>('location', { sessionId, ...(next === undefined ? {} : { next, revision: settings?.revision }) })
      if (typeof value?.next !== 'string' || !value.home) throw new Error(t('目录不可用，请检查路径和写入权限。'))
      setSettings(value); setText(value.next); setSaved(next !== undefined)
    } catch (reason) { setError((reason as Error).message) }
    finally { setBusy(false) }
  }
  return <details className="ac-location ac-details" onToggle={event => { if (event.currentTarget.open) void update() }}>
    <summary>{t('副本目录设置')}</summary>
    {settings && <>
      <p>{t('当前使用 {0}。完全退出并重启 DSH 后生效。旧记录留在原目录，不自动迁移。', {0:settings.home})}</p>
      {settings.fallback && !saved && <p role="alert">{t('目录不可用，已回到默认目录。请核对磁盘和路径。')}</p>}
      {settings.deferred && !saved && <p role="alert">{t('请先结束运行和预览，并处理未完成的恢复，再切换副本目录。')}</p>}
      {settings.unreadable ? <p role="alert">{t('目录设置文件不可读。请退出 DSH，备份后检查以下文件，再重新启动。')} <code>{settings.unreadable}</code></p> : settings.fixed ? <p>{t('目录由配置或环境变量指定。')}</p> : <>
        <label>{t('下次启动使用的目录')}<input type="text" autoComplete="off" spellCheck={false} disabled={busy} value={text} onChange={e => { setText(e.target.value); setSaved(false); setError(undefined) }}/></label>
        <small>{t('请输入已存在的本地空目录的绝对路径。')}</small>
        <div className="ac-row">
          <button type="button" className="ac-btn sm primary" disabled={busy || !text.trim() || text === settings.next} onClick={() => { void update(text) }}>{t('保存目录')}</button>
          <button type="button" className="ac-text-btn" disabled={busy} onClick={() => { void update('') }}>{t('恢复默认目录')}</button>
        </div>
      </>}
    </>}
    {busy && !settings && <span role="status">{t('正在读取目录…')}</span>}
    {saved && <p role="status">{t('目录已保存，重启 DSH 后生效。')}</p>}
    {error && <div role="alert"><Diagnostic text={error}/></div>}
  </details>
}
