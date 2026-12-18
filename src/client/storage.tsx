import React, { useEffect, useRef, useState } from 'react'
import { t } from './i18n.js'
import { Diagnostic } from './language.js'

interface StorageSettings {
  root: string
  configuredRoot: string
  home: string
  retentionDays: number
  revision: string
  restartRequired: boolean
  fallback: boolean
  unreadable?: string
}
interface ScanItem {
  runId: string
  task: string
  state: string
  ageDays: number
  bytes: number
  copyBytes: number
  cacheBytes: number
  labels: string[]
  token: string
}
interface DeferredItem {
  runId: string
  task: string
  state: string
  ageDays: number
  reason: string
}
interface Scan {
  id: string
  scannedAt: number
  retentionDays: number
  items: ScanItem[]
  deferred: DeferredItem[]
  bytes: number
}
interface StatusResponse {
  settings: StorageSettings
  lastScan: Scan | null
}
interface CleanupResponse {
  cleaned: Array<{ runId: string; ok: true; bytes: number }>
  failed: Array<{ runId: string; error: string }>
  scan: Scan | null
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 1024) return `${Math.max(0, Math.round(Number.isFinite(n) ? n : 0))} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = n / 1024, unit = 0
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++ }
  return `${value >= 100 ? Math.round(value) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unit]}`
}

type Call = <T>(method: string, body: Record<string, unknown>) => Promise<T>

/** Compact card for the global DSH AgentCompare settings page. */
export function StorageSettings({ call }: { call: Call }): React.ReactElement {
  const [status, setStatus] = useState<StatusResponse>()
  const [scan, setScan] = useState<Scan | null>(null)
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [editing, setEditing] = useState(false)
  const [rootText, setRootText] = useState('')
  const [daysText, setDaysText] = useState('')
  const [saving, setSaving] = useState<'root' | 'days' | 'cleanup'>()
  const [scanning, setScanning] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [result, setResult] = useState<CleanupResponse>()
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const scanNow = async (): Promise<void> => {
    if (scanning) return
    setScanning(true); setConfirming(false); setError(undefined)
    try {
      const response = await call<{ settings: StorageSettings; scan: Scan }>('storageScan', {})
      if (!alive.current) return
      setStatus(previous => previous ? { settings: response.settings, lastScan: response.scan } : { settings: response.settings, lastScan: response.scan })
      setScan(response.scan); setResult(undefined)
    } catch (reason) {
      if (alive.current) setError((reason as Error).message)
    } finally { if (alive.current) setScanning(false) }
  }

  const loadStatus = async (): Promise<void> => {
    setError(undefined)
    try {
      const response = await call<StatusResponse>('storageStatus', {})
      if (!alive.current) return
      setStatus(response); setScan(response.lastScan); setDaysText(String(response.settings.retentionDays))
      if (!response.lastScan || Date.now() - response.lastScan.scannedAt > 10 * 60_000) void scanNow()
    } catch (reason) {
      if (alive.current) setError((reason as Error).message)
    }
  }
  useEffect(() => { void loadStatus() }, [])

  const saveRoot = async (): Promise<void> => {
    if (!status || saving) return
    const value = rootText.trim()
    if (!value) { setError(t('请输入副本根目录的绝对路径。')); return }
    setSaving('root'); setError(undefined); setNotice(undefined)
    try {
      const response = await call<{ settings: StorageSettings }>('storageSave', { root: value, revision: status.settings.revision })
      if (!alive.current) return
      setStatus(previous => ({ settings: response.settings, lastScan: previous?.lastScan ?? null }))
      setEditing(false)
      setNotice(response.settings.restartRequired
        ? t('副本根目录已保存为 {0}。完全退出并重启 DSH 后生效，并自动迁移现有副本和缓存。', { 0: response.settings.configuredRoot })
        : t('副本根目录已保存，当前正在使用这个目录。'))
    } catch (reason) { if (alive.current) setError((reason as Error).message) }
    finally { if (alive.current) setSaving(undefined) }
  }

  const saveDays = async (): Promise<void> => {
    if (!status || saving) return
    if (!/^\d+$/.test(daysText.trim()) || Number(daysText) < 1 || Number(daysText) > 3650) {
      setError(t('保留天数必须是 1 到 3650 之间的整数。')); return
    }
    setSaving('days'); setError(undefined); setNotice(undefined)
    try {
      const response = await call<{ settings: StorageSettings }>('storageSave', { retentionDays: Number(daysText), revision: status.settings.revision })
      if (!alive.current) return
      setStatus(previous => ({ settings: response.settings, lastScan: previous?.lastScan ?? null }))
      setDaysText(String(response.settings.retentionDays))
      setNotice(t('保留天数已保存为 {0} 天。到期只会提醒，不会自动删除。', { 0: response.settings.retentionDays }))
      void scanNow()
    } catch (reason) {
      if (alive.current) { setError((reason as Error).message); setDaysText(String(status.settings.retentionDays)) }
    } finally { if (alive.current) setSaving(undefined) }
  }

  const cleanup = async (): Promise<void> => {
    if (!scan || !scan.items.length || saving) return
    setSaving('cleanup'); setError(undefined); setNotice(undefined); setConfirming(false)
    try {
      const response = await call<CleanupResponse>('storageCleanup', { items: scan.items.map(item => ({ runId: item.runId, token: item.token })) })
      if (!alive.current) return
      setResult(response)
      if (response.scan) {
        setScan(response.scan)
        setStatus(previous => previous ? { settings: previous.settings, lastScan: response.scan } : previous)
      } else { void scanNow() }
    } catch (reason) { if (alive.current) setError((reason as Error).message) }
    finally { if (alive.current) setSaving(undefined) }
  }

  if (!status) {
    return <section className="ac-settings-group" aria-label={t('存储与清理')}>
      <h3 className="ac-settings-group-title">{t('存储与清理')}</h3>
      <div className="ac-settings-card ac-storage-card">
        {error ? <div className="ac-storage-blocking" role="alert"><Diagnostic text={error} /><button type="button" className="ac-btn sm" onClick={() => { void loadStatus() }}>{t('重新读取存储设置')}</button></div>
          : <p className="ac-storage-loading" role="status">{t('正在读取存储设置…')}</p>}
      </div>
    </section>
  }

  const { settings } = status
  const currentScan = scan ?? status.lastScan
  const resultBytes = result?.cleaned.reduce((sum, item) => sum + item.bytes, 0) ?? 0
  return <section className="ac-settings-group" aria-label={t('存储与清理')}>
    <h3 className="ac-settings-group-title">{t('存储与清理')}</h3>
    <div className="ac-settings-card ac-storage-card">
      {error && <div className="ac-storage-alert" role="alert"><Diagnostic text={error} /></div>}
      {notice && <p className="ac-storage-notice" role="status">{notice}</p>}
      {settings.unreadable && <p className="ac-storage-alert" role="alert">{t('副本设置文件不可读，已回到原目录。请备份后检查：')}<code>{settings.unreadable}</code></p>}
      {settings.fallback && !settings.unreadable && <p className="ac-storage-alert" role="alert">{t('已保存的副本根目录不可用，当前临时使用原目录。请检查磁盘和路径，或重新选择目录。')}</p>}
      <div className="ac-settings-item ac-storage-row">
        <div className="ac-settings-copy">
          <b>{t('副本根目录')}</b>
          <p><code className="ac-storage-path" title={settings.root}>{settings.root}</code></p>
          <small>{t('仅生成的副本、依赖缓存和私有工作目录使用这里；比较记录、补丁和截图仍留在原目录。')}</small>
        </div>
        <button type="button" className="ac-btn sm" disabled={!!saving || !!settings.unreadable} onClick={() => { setRootText(settings.configuredRoot); setEditing(value => !value); setError(undefined) }}>{editing ? t('取消') : t('修改')}</button>
      </div>
      {settings.restartRequired && <p className="ac-storage-restart" role="status">{t('新目录将在完全重启 DSH 后生效并自动迁移旧副本和缓存；当前仍使用 {0}。', { 0: settings.root })}</p>}
      {editing && !settings.unreadable && <div className="ac-storage-edit">
        <label htmlFor="ac-storage-root">{t('新的副本根目录')}</label>
        <input id="ac-storage-root" type="text" autoComplete="off" spellCheck={false} disabled={!!saving} value={rootText} onChange={event => { setRootText(event.target.value); setError(undefined) }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void saveRoot() } }} />
        <small>{t('请输入已存在的本地空目录的绝对路径。避开项目、原记录目录和链接；运行或预览进行中时不能切换。保存后需完全重启 DSH，重启时会自动迁移旧副本和缓存。')}</small>
        <div className="ac-storage-actions"><button type="button" className="ac-btn sm primary" disabled={!!saving || !rootText.trim()} onClick={() => { void saveRoot() }}>{saving === 'root' ? t('正在保存…') : t('保存目录')}</button><button type="button" className="ac-btn sm" disabled={!!saving} onClick={() => { setEditing(false); setError(undefined) }}>{t('取消')}</button></div>
      </div>}
      <div className="ac-settings-divider" role="presentation" />
      <div className="ac-settings-item ac-storage-row">
        <div className="ac-settings-copy">
          <b>{t('保留天数')}</b>
          <small>{t('超过这个天数未更新的副本和缓存会出现在到期提醒里；只提醒，不自动删除。')}</small>
        </div>
        <div className="ac-storage-actions">
          <label className="ac-storage-days" htmlFor="ac-storage-days"><span className="ac-sr">{t('副本过期天数')}</span><input id="ac-storage-days" aria-label={t('副本过期天数')} type="number" inputMode="numeric" min={1} max={3650} step={1} disabled={!!saving || !!settings.unreadable} value={daysText} onChange={event => { setDaysText(event.target.value); setError(undefined) }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void saveDays() } }} /><span>{t('天')}</span></label>
          <button type="button" className="ac-btn sm" disabled={!!saving || !!settings.unreadable || Number(daysText) === settings.retentionDays} onClick={() => { void saveDays() }}>{saving === 'days' ? t('正在保存…') : t('保存')}</button>
        </div>
      </div>
      <div className="ac-settings-divider" role="presentation" />
      <div className="ac-storage-retention" role="group" aria-label={t('到期清理')}>
        <div className="ac-storage-row ac-storage-summary">
          <div className="ac-settings-copy">
            <b>{t('到期副本与缓存')}</b>
            {scanning ? <p role="status">{t('正在扫描到期副本…')}</p>
              : currentScan ? <p role="status">{currentScan.items.length > 0
                ? t('发现 {0} 项到期，共约 {1}。确认前不会删除。', { 0: currentScan.items.length, 1: formatBytes(currentScan.bytes) })
                : t('没有到期的副本或缓存。')}</p>
              : <p>{t('尚未扫描。')}</p>}
            {currentScan && currentScan.deferred.length > 0 && <small>{t('另有 {0} 项到期比较暂不能清理，展开清单查看原因。', { 0: currentScan.deferred.length })}</small>}
          </div>
          <div className="ac-storage-actions">
            <button type="button" className="ac-btn sm" disabled={scanning || !!saving} onClick={() => { void scanNow() }}>{scanning ? t('正在扫描…') : t('重新扫描')}</button>
            <button type="button" className="ac-btn sm danger" disabled={scanning || !!saving || !currentScan?.items.length} onClick={() => { setError(undefined); setResult(undefined); setConfirming(true) }}>{t('清理…')}</button>
          </div>
        </div>
        {currentScan && (currentScan.items.length > 0 || currentScan.deferred.length > 0) && <details className="ac-storage-details">
          <summary>{t('查看清单')}</summary>
          <ul className="ac-storage-list">
            {currentScan.items.map(item => <li key={item.runId} data-run={item.runId}>
              <span><b>{item.task}</b><small>{t('{0} 天未更新 · 副本约 {1} · 缓存约 {2}', { 0: item.ageDays, 1: formatBytes(item.copyBytes), 2: formatBytes(item.cacheBytes) })}</small>{item.labels.length > 0 && <small>{item.labels.join(' · ')}</small>}</span>
              <span className="ac-storage-size">{formatBytes(item.bytes)}</span>
            </li>)}
            {currentScan.deferred.map(item => <li key={`deferred-${item.runId}`} data-deferred={item.runId}>
              <span><b>{item.task}</b><small>{t('{0} 天未更新 · 暂不能清理：{1}', { 0: item.ageDays, 1: item.reason })}</small></span>
            </li>)}
          </ul>
        </details>}
        {confirming && currentScan && currentScan.items.length > 0 && <div className="ac-storage-confirm" role="alertdialog" aria-label={t('确认清理到期副本')}>
          <b>{t('确认清理 {0} 项到期副本与缓存？', { 0: currentScan.items.length })}</b>
          <p>{t('共约 {0}。将删除生成的副本、私有工作目录和依赖缓存；比较记录、补丁与截图会保留。此操作不可撤销。', { 0: formatBytes(currentScan.bytes) })}</p>
          <div className="ac-storage-actions">
            <button type="button" className="ac-btn sm" disabled={saving === 'cleanup'} onClick={() => { setConfirming(false) }}>{t('取消')}</button>
            <button type="button" className="ac-btn sm danger" disabled={saving === 'cleanup'} onClick={() => { void cleanup() }}>{saving === 'cleanup' ? t('正在清理…') : t('确认清理')}</button>
          </div>
        </div>}
        {result && <div className="ac-storage-result" role="status">
          <p>{t('已清理 {0} 项，共约 {1}。', { 0: result.cleaned.length, 1: formatBytes(resultBytes) })}</p>
          {result.failed.length > 0 && <><p role="alert">{t('另有 {0} 项未清理：', { 0: result.failed.length })}</p><ul>{result.failed.map(item => <li key={item.runId}><Diagnostic text={item.error} /></li>)}</ul></>}
        </div>}
      </div>
    </div>
  </section>
}
