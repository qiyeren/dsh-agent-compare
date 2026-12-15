import React, { useCallback, useEffect, useState } from 'react'
import type { Run } from './model.js'
import { readApiResponse } from './api-response.js'

async function wbCall<T>(method: string, body: Record<string, unknown>): Promise<T> {
  const url = new URL(`agent-compare/api/${method}`, document.baseURI.replace(/[?#].*$/, '').replace(/[^/]*$/, ''))
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return readApiResponse<T>(res)
}

interface Cell { name: string; outcome: string; steps?: { passed: number; total: number }; durationMs?: number; reason?: string }
interface WorkbenchData {
  evidence: { checks: string[]; rows: Array<{ label: string; cells: Cell[]; hasScreenshot?: boolean }> }
  differences: { groups: Array<{ labels: string[]; basis: string }>; sharedFiles: string[]; differingFiles: Array<{ path: string; labels: string[] }>; agreements: Array<{ name: string; outcome: string }>; disagreements: Array<{ name: string; values: Array<{ label: string; outcome: string }> }> }
  ledger: { sample: { runs: number; decided: number; adopted?: number; reviewable?: number; unknownUsage?: number }; confidence: string; totals: { reportedTokens: number; durationMs: number; workerFailures: number; adoptions: number; rework: number }; byRoute: Array<Record<string, unknown>>; definitions?: Record<string, string> }
  recipes: Array<{ id: string; name: string; task: string; createdAt: number; mode: string; versions: number; generationMs: number; tokenBudget?: number; routes: Array<{ provider?: string; model?: string }> }>
}

const OUTCOME: Record<string, string> = { passed: '通过', failed: '失败', timeout: '超时', skipped: '未知（跳过）', unknown: '未知' }
const CONFIDENCE: Record<string, string> = { low: '低（样本不足，仅作记录）', medium: '中（仅供参考）', high: '高（仍非因果结论）' }
const LABEL_PATTERN = /^[A-FS]$/

/** Local decision workbench inside a revealed run. It never selects, adopts or changes a route on the user's behalf. */
export function DecisionWorkbench({ run, sessionId, onOpenRun, onRefresh }: { run: Run; sessionId?: string; onOpenRun?: (runId: string) => void; onRefresh?: () => void }): React.ReactElement | null {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<WorkbenchData>()
  const [err, setErr] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const [recipeName, setRecipeName] = useState(run.task.trim().slice(0, 28))
  const [followup, setFollowup] = useState('')
  const [minutes, setMinutes] = useState(String(Math.round((run.budget?.generationMs ?? 1_800_000) / 60_000)))
  const [base, setBase] = useState<string>(() => run.candidates.find(candidate => candidate.label === 'A' && candidate.stage === 'ready')?.label ?? run.candidates.find(candidate => candidate.label !== 'S' && candidate.stage === 'ready')?.label ?? 'A')
  const [parts, setParts] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const revealed = run.choice !== undefined && run.choice.pick !== 'none'
  const load = useCallback(async (): Promise<void> => {
    try { setErr(undefined); setData(await wbCall<WorkbenchData>('workbench', { runId: run.runId, sessionId })) }
    catch (error) { setErr((error as Error).message) }
  }, [run.runId, run.rev, sessionId])
  useEffect(() => { if (open && revealed) void load() }, [open, revealed, load])
  if (!revealed) return null
  const originals = run.candidates.filter(candidate => LABEL_PATTERN.test(candidate.label) && candidate.label !== 'S' && candidate.stage === 'ready')
  const winner = run.choice?.pick
  const adoptedWinner = run.adoption?.state === 'adopted' && (run.adoption as { label?: string }).label === winner && run.adoption.mode === 'worktree'
  const retryable = run.candidates.filter(candidate => candidate.canRetryVerification).map(candidate => candidate.label)
  const runAction = async (key: string, action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(key); setErr(undefined); setNotice(undefined)
    try { await action() } finally { setBusy(undefined) }
  }
  const saveRecipe = (): Promise<void> => runAction('save', async () => {
    const saved = await wbCall<{ name: string }>('saveRecipe', { runId: run.runId, sessionId, name: recipeName })
    setNotice(`已保存本地配方「${saved.name}」。不含凭据、路径或候选产物。`); await load()
  })
  const rerun = (id: string): Promise<void> => runAction(`rerun:${id}`, async () => {
    const started = await wbCall<Run>('rerunRecipe', { id, sessionId })
    setNotice('新比较已启动，使用当前对话目录作为新基线。'); onRefresh?.(); onOpenRun?.(started.runId)
  })
  const removeRecipe = (id: string): Promise<void> => runAction(`remove:${id}`, async () => { await wbCall('deleteRecipe', { id }); await load() })
  const startNext = (): Promise<void> => runAction('next', async () => {
    const started = await wbCall<Run>('nextRound', { runId: run.runId, sessionId, followup, generationMinutes: Number(minutes) })
    setNotice('下一轮已启动；上一轮记录保持不变。'); onRefresh?.(); onOpenRun?.(started.runId)
  })
  const assemble = (): Promise<void> => runAction('assemble', async () => {
    const selected = Object.entries(parts).filter(([, value]) => value.trim() !== '').map(([label, value]) => ({ label, paths: value.split(/[,，\n]/).map(item => item.trim()).filter(Boolean) }))
    const result = await wbCall<Run>('assemble', { runId: run.runId, sessionId, base, parts: selected, notes })
    if (!result.candidates.some(candidate => candidate.label === 'S')) throw new Error('宿主未返回综合版 S，请查看比较错误')
    setNotice('已提交装配说明，正在生成综合版 S；仍需独立验收，不会自动采用。'); onRefresh?.(); await load()
  })
  const exportPack = (): Promise<void> => runAction('share', async () => {
    const exported = await wbCall<{ html: string; filename: string; pack: { candidates?: unknown[] } }>('sharePack', { runId: run.runId, sessionId })
    const href = URL.createObjectURL(new Blob([exported.html], { type: 'text/html;charset=utf-8' }))
    const anchor = document.createElement('a'); anchor.href = href; anchor.download = exported.filename; anchor.click()
    setTimeout(() => URL.revokeObjectURL(href), 1000)
    setNotice(`已导出匿名离线盲评包（${exported.pack.candidates?.length ?? 0} 个候选）。已移除本地路径、私网预览与常见凭据；未嵌入截图。`)
  })
  const replay = (): Promise<void> => runAction('replay', async () => {
    const failures: string[] = []
    for (const label of retryable) {
      try { await wbCall<Run>('retryVerification', { runId: run.runId, sessionId, label }) }
      catch (error) { failures.push(`${label}: ${(error as Error).message}`) }
    }
    onRefresh?.(); await load()
    if (failures.length) setErr(failures.join('；'))
  })
  const focusCandidate = (label: string): void => {
    const card = document.querySelector<HTMLElement>(`.ac-card[data-label="${label}"]`)
    if (card) { card.scrollIntoView({ block: 'nearest' }); card.focus({ preventScroll: true }) }
  }
  return (
    <section className="ac-wb">
      <style>{WB_CSS}</style>
      <button type="button" className="ac-btn ac-wb-toggle" aria-expanded={open} onClick={() => setOpen(value => !value)}>决策工作台 <span>{open ? '收起' : '证据 · 差异 · 配方 · 装配 · 盲评包'}</span></button>
      {open && <div className="ac-wb-body">
        {err && <div className="ac-wb-alert" role="alert">{err}</div>}
        {notice && <div className="ac-wb-note" role="status">{notice}</div>}
        {!data && !err && <p className="ac-wb-muted">正在读取已封存的证据与本地配方…</p>}
        {data && <>
          <section aria-label="验收证据矩阵">
            <h3>验收回放与证据矩阵</h3>
            <p className="ac-wb-muted">按冻结验收清单展示每一版的测试、步骤和截图证据。通过、失败、未知分开记录，不做模型投票；未知与跳过不当作通过。</p>
            <div className="ac-wb-scroll"><table className="ac-wb-table"><thead><tr><th>方案</th>{data.evidence.checks.map(name => <th key={name}>{name}</th>)}<th>截图</th></tr></thead><tbody>
              {data.evidence.rows.map(row => <tr key={row.label}><th scope="row"><button type="button" className="ac-wb-link" onClick={() => focusCandidate(row.label)}>{row.label}</button></th>
                {data.evidence.checks.map(name => { const cell = row.cells.find(item => item.name === name); const outcome = cell?.outcome ?? 'unknown'; return <td key={name} data-outcome={outcome}><span className={`ac-wb-outcome ${outcome}`}>{OUTCOME[outcome] ?? outcome}</span>{cell?.steps && cell.steps.total > 0 ? <small>{cell.steps.passed}/{cell.steps.total} 步</small> : null}{cell?.durationMs !== undefined ? <small>{Math.round(cell.durationMs)} ms</small> : null}{cell?.reason ? <small title={cell.reason}>{cell.reason}</small> : null}</td> })}
                <td>{row.hasScreenshot ? '有验收截图' : '无截图'}</td></tr>)}
            </tbody></table></div>
            <div className="ac-wb-row"><button type="button" className="ac-btn sm" disabled={!!busy || retryable.length === 0} onClick={() => void replay()}>{busy === 'replay' ? '重验中…' : retryable.length ? `重验可重试项（${retryable.join('、')}）` : '没有可重试的验收'}</button><span className="ac-wb-muted">只重放已失败、停止或中断且保留封存内容的版本；已完成版本沿用当时证据。</span></div>
          </section>
          <section aria-label="差异地图">
            <h3>差异地图</h3>
            <p className="ac-wb-muted">只按共享文件集合与同一检查结果聚类，展示可验证的共识和分歧；不替版本质量打分。</p>
            <div className="ac-wb-grid"><div><b>相似版本簇</b><ul>{data.differences.groups.map((group, index) => <li key={index}><span>{group.labels.join(' + ')}</span> <small>{group.labels.length > 1 ? '共享文件集合接近' : '独立实现'}</small></li>)}</ul></div>
              <div><b>共同触及的文件</b>{data.differences.sharedFiles.length ? <ul>{data.differences.sharedFiles.slice(0, 12).map(file => <li key={file}><code>{file}</code></li>)}</ul> : <p className="ac-wb-muted">没有所有方案共同触及的文件。</p>}<b>各自不同的文件</b>{data.differences.differingFiles.length ? <ul>{data.differences.differingFiles.slice(0, 12).map(item => <li key={item.path}><code>{item.path}</code> — {item.labels.join('、')}</li>)}</ul> : <p className="ac-wb-muted">文件集合没有部分覆盖的分歧。</p>}</div></div>
            <div className="ac-wb-grid"><div><b>检查共识</b>{data.differences.agreements.length ? <ul>{data.differences.agreements.map(item => <li key={item.name}>{item.name}：{OUTCOME[item.outcome] ?? item.outcome}</li>)}</ul> : <p className="ac-wb-muted">暂无全体一致的检查。</p>}</div>
              <div><b>真正分歧</b>{data.differences.disagreements.length ? <ul>{data.differences.disagreements.map(item => <li key={item.name}>{item.name}：{item.values.map(value => `${value.label} ${OUTCOME[value.outcome] ?? value.outcome}`).join(' / ')}</li>)}</ul> : <p className="ac-wb-muted">检查结果没有分歧。</p>}</div></div>
            <div className="ac-wb-chips">{originals.map(candidate => { const view = run.candidates.find(item => item.label === candidate.label); return <span key={candidate.label}><button type="button" className="ac-wb-link" onClick={() => focusCandidate(candidate.label)}>定位 {candidate.label} 证据</button>{view?.previewUrl && <a className="ac-wb-link" href={view.previewUrl} target="_blank" rel="noreferrer">打开 {candidate.label} 预览</a>}</span> })}</div>
          </section>
          <section aria-label="本地选型账本">
            <h3>本地选型账本 <small>样本置信：{CONFIDENCE[data.ledger.confidence] ?? data.ledger.confidence}</small></h3>
            <p className="ac-wb-muted">只汇总本机已揭晓比较的观测值，不自动调模型，也不从少量样本推断因果。</p>
            <div className="ac-wb-stats"><span><b>{data.ledger.sample.runs}</b> 轮记录</span><span><b>{data.ledger.sample.decided}</b> 轮已选</span><span><b>{data.ledger.totals.adoptions}</b> 次采用</span><span><b>{data.ledger.totals.workerFailures}</b> 次版本失败</span><span><b>{data.ledger.totals.rework}</b> 次返工迹象</span><span><b>{data.ledger.totals.reportedTokens.toLocaleString()}</b> 已报告 tokens</span><span><b>{data.ledger.sample.unknownUsage ?? 0}</b> 个用量未知版本</span></div>
            {data.ledger.byRoute?.length > 0 && <div className="ac-wb-scroll"><table className="ac-wb-table"><thead><tr><th>路由</th><th>版本</th><th>被选</th><th>采用</th><th>失败</th><th>已报告 tokens</th></tr></thead><tbody>{data.ledger.byRoute.map((row, index) => <tr key={index}><td>{String(row.route ?? row.model ?? row.key ?? '未记录')}</td><td>{String(row.offered ?? row.runs ?? '—')}</td><td>{String(row.choices ?? row.chosen ?? row.picked ?? '—')}</td><td>{String(row.adopted ?? row.adoptions ?? '—')}</td><td>{String(row.failures ?? row.workerFailures ?? '—')}</td><td>{typeof row.tokens === 'number' ? row.tokens.toLocaleString() : typeof row.reportedTokens === 'number' ? row.reportedTokens.toLocaleString() : '—'}</td></tr>)}</tbody></table></div>}
          </section>
          <section aria-label="擂台续赛">
            <h3>擂台续赛</h3>
            <p className="ac-wb-muted">每版仍可单独手动停止。下一轮需要你先把当前优胜版采用到工作区，再以它为共同起点比较增量；不会自动采用或淘汰任何版本。</p>
            {!adoptedWinner && <p className="ac-wb-hint">当前条件未满足：请先采用本轮选中的 {winner} 到工作区（文件夹或分支采用不适用于此入口）。</p>}
            <label>下一轮增量要求<textarea rows={2} value={followup} maxLength={4000} onChange={event => setFollowup(event.target.value)} placeholder="例如：保留现有结构，只把移动端导航改成两行并补充键盘可访问性" /></label>
            <div className="ac-wb-row"><label>每版生成上限 <select value={minutes} onChange={event => setMinutes(event.target.value)}><option value="10">10 分钟（原型）</option><option value="30">30 分钟（标准）</option><option value="60">60 分钟（完整）</option><option value="90">90 分钟（深度）</option></select></label><button type="button" className="ac-btn primary" disabled={!!busy || !adoptedWinner || followup.trim() === ''} onClick={() => void startNext()}>{busy === 'next' ? '正在启动…' : '开始下一轮擂台'}</button></div>
          </section>
          <section aria-label="综合装配台">
            <h3>综合装配台</h3>
            <p className="ac-wb-muted">选择底座，再为其他版本指定要移植的相对文件或模块。它把来源与冲突约束交给综合版 S 的独立生成与验收流水线；这是说明式装配，不会直接改写你的工作区，也不是 Git cherry-pick。</p>
            {run.candidates.some(candidate => candidate.label === 'S') ? <p className="ac-wb-hint">本次比较已有综合版 S；每轮只生成一次，后续修改请再开一轮或在工作区继续。</p> : <>
              <div className="ac-wb-row"><label>底座 <select value={base} onChange={event => setBase(event.target.value)}>{originals.map(candidate => <option key={candidate.label} value={candidate.label}>{candidate.label}{candidate.label === winner ? '（本轮选中）' : ''}</option>)}</select></label></div>
              {originals.filter(candidate => candidate.label !== base).map(candidate => <label key={`${base}:${candidate.label}`} className="ac-wb-part"><input type="checkbox" checked={Object.hasOwn(parts, candidate.label)} onChange={event => setParts(current => { const next = { ...current }; if (event.target.checked) next[candidate.label] = ''; else delete next[candidate.label]; return next })} />从 {candidate.label} 移植 <input type="text" aria-label={`从 ${candidate.label} 移植的文件`} disabled={!Object.hasOwn(parts, candidate.label)} value={parts[candidate.label] ?? ''} onChange={event => setParts(current => ({ ...current, [candidate.label]: event.target.value }))} placeholder="相对路径，逗号分隔；留空则由模型建议合适模块" /></label>)}
              <label>补充装配约束<input type="text" value={notes} maxLength={500} onChange={event => setNotes(event.target.value)} placeholder="可选：必须保留的接口、交互或冲突取舍" /></label>
              <button type="button" className="ac-btn primary" disabled={!!busy} onClick={() => void assemble()}>{busy === 'assemble' ? '正在提交装配…' : '生成综合版 S 并独立验收'}</button>
            </>}
          </section>
          <section aria-label="比较配方与选型账本">
            <h3>比较配方</h3>
            <p className="ac-wb-muted">只保存在本机的任务、模式、版本数、路由、预算与验收名称。重新运行会以当前对话目录作为基线，使用当前验收配置；同模型配方要求当前模型与保存时一致。</p>
            <div className="ac-wb-row"><input type="text" aria-label="配方名称" value={recipeName} maxLength={80} onChange={event => setRecipeName(event.target.value)} placeholder="配方名称" /><button type="button" className="ac-btn" disabled={!!busy || recipeName.trim() === ''} onClick={() => void saveRecipe()}>保存当前设置为配方</button></div>
            {data.recipes.length === 0 ? <p className="ac-wb-muted">还没有保存的比较配方。</p> : <ul className="ac-wb-recipes">{data.recipes.map(recipe => <li key={recipe.id}><div><b>{recipe.name}</b><p>{recipe.task}</p><small>{recipe.mode === 'cross-model' ? '多模型' : '同模型'} · {recipe.versions} 版 · 每版 {Math.round(recipe.generationMs / 60_000)} 分钟{recipe.tokenBudget ? ` · ${recipe.tokenBudget} tokens/版` : ''} · {recipe.routes.map(route => route.model ?? '默认').join(' / ')}</small></div><div className="ac-wb-row"><button type="button" className="ac-btn sm" disabled={!!busy} onClick={() => void rerun(recipe.id)}>{busy === `rerun:${recipe.id}` ? '启动中…' : '按配方重新比较'}</button><button type="button" className="ac-btn sm" disabled={!!busy} onClick={() => void removeRecipe(recipe.id)}>删除</button></div></li>)}</ul>}
          </section>
          <section aria-label="匿名盲评包">
            <h3>可分享的匿名盲评包</h3>
            <p className="ac-wb-muted">导出单个自包含 HTML，可离线打开并记录两两偏好。候选只以“方案 1、2…”出现；回答和步骤里的本地路径、私网预览及常见凭据会脱敏。截图不嵌入，文件差异先按脱敏后的文件集展示；分享前请仍人工检查业务敏感文本。</p>
            <button type="button" className="ac-btn primary" disabled={!!busy} onClick={() => void exportPack()}>{busy === 'share' ? '正在脱敏导出…' : '导出匿名盲评包（HTML）'}</button>
          </section>
        </>}
      </div>}
    </section>
  )
}

const WB_CSS = `
.ac-wb{margin:12px 0}.ac-wb-toggle{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.ac-wb-toggle span{font-size:11px;opacity:.68;font-weight:400}
.ac-wb-body{border:1px solid var(--dsw-border,#d9dce3);border-radius:14px;padding:14px 16px;margin-top:8px;background:var(--dsw-surface,#fff);color:var(--dsw-text,#20242c);font-size:13px;line-height:1.55}
.ac-wb-body section{padding:14px 0;border-top:1px solid var(--dsw-border,#e5e7ec)}.ac-wb-body section:first-of-type{border-top:0;padding-top:0}.ac-wb-body h3{margin:0 0 4px;font-size:14px;font-weight:650}.ac-wb-body h3 small{font-weight:400;font-size:11px;opacity:.72;margin-left:6px}
.ac-wb-muted{opacity:.72;font-size:12px;margin:4px 0 10px}.ac-wb-hint{padding:8px 10px;border-radius:8px;background:rgba(190,130,20,.12);font-size:12px}.ac-wb-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}.ac-wb-chips{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:8px}
.ac-wb-body input[type=text],.ac-wb-body textarea,.ac-wb-body select{font:inherit;border:1px solid var(--dsw-border,#cfd3dc);border-radius:8px;padding:6px 8px;background:var(--dsw-bg,#fff);color:inherit;max-width:100%}.ac-wb-row input[type=text]{min-width:190px;flex:1}.ac-wb-body textarea{display:block;width:100%;box-sizing:border-box;margin-top:4px;resize:vertical}.ac-wb-body label{display:block;margin:6px 0}.ac-wb-part input[type=text]{min-width:220px;flex:1;margin-left:8px}.ac-wb-part{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.ac-wb-scroll{overflow-x:auto;border:1px solid var(--dsw-border,#e0e3e9);border-radius:10px;margin:8px 0}.ac-wb-table{width:100%;border-collapse:collapse;font-size:12px}.ac-wb-table th,.ac-wb-table td{padding:8px 10px;text-align:left;vertical-align:top;border-bottom:1px solid var(--dsw-border,#eceef2);white-space:nowrap}.ac-wb-table thead th{font-weight:600;opacity:.75;background:rgba(127,127,127,.05)}.ac-wb-table tbody tr:last-child>*{border-bottom:0}.ac-wb-table td small{display:block;opacity:.65;font-size:11px;max-width:190px;overflow:hidden;text-overflow:ellipsis}
.ac-wb-outcome{display:inline-block;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(127,127,127,.12)}.ac-wb-outcome.passed{background:rgba(28,150,86,.15);color:#137546}.ac-wb-outcome.failed,.ac-wb-outcome.timeout{background:rgba(220,60,60,.14);color:#b22a2a}.ac-wb-outcome.unknown,.ac-wb-outcome.skipped{background:rgba(190,130,20,.17)}
.ac-wb-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin:8px 0}.ac-wb-grid b{font-size:12px}.ac-wb-grid ul,.ac-wb-body>div>section>ul{margin:4px 0;padding-left:18px}.ac-wb-grid li{margin:3px 0;overflow-wrap:anywhere}.ac-wb-grid small{opacity:.65}
.ac-wb-link{appearance:none;border:0;background:none;color:var(--dsw-primary,#2563eb);padding:0;margin-right:10px;font:inherit;cursor:pointer;text-decoration:underline;text-underline-offset:2px}.ac-wb-link:focus-visible,.ac-wb-toggle:focus-visible{outline:2px solid var(--dsw-primary,#2563eb);outline-offset:2px}
.ac-wb-stats{display:flex;flex-wrap:wrap;gap:8px}.ac-wb-stats span{padding:6px 10px;border:1px solid var(--dsw-border,#e0e3e9);border-radius:8px;font-size:12px}.ac-wb-recipes{list-style:none;padding:0;margin:8px 0}.ac-wb-recipes li{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;border:1px solid var(--dsw-border,#e0e3e9);border-radius:10px;padding:8px 10px;margin:6px 0}.ac-wb-recipes p{margin:2px 0;font-size:12px;overflow-wrap:anywhere}.ac-wb-recipes small{opacity:.7;font-size:11px}.ac-wb-alert{padding:8px 10px;border-radius:8px;background:rgba(220,60,60,.12);color:#a12525;margin-bottom:8px}.ac-wb-note{padding:8px 10px;border-radius:8px;background:rgba(28,150,86,.11);margin-bottom:8px}
@media(max-width:600px){.ac-wb-body{padding:12px}.ac-wb-row input[type=text]{min-width:0;flex-basis:100%}.ac-wb-part input[type=text]{min-width:0;flex-basis:100%;margin-left:0}}
`
