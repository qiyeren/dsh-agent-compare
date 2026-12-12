/**
 * Results that have no live page, and what the settings strip says about the
 * conversation's directory.
 *
 * An answer is the version's reply itself, rendered from its Markdown; written
 * files are listed and can be opened one by one. Both are what the user
 * judges, so they are shown before the reveal. Directory notes explain how
 * this directory is compared, and a folder outside Git can be turned into a
 * repository on request.
 */
import React, { useEffect, useRef, useState } from 'react'
import { t } from './i18n.js'
import { Diagnostic } from './language.js'
import { parseMarkdown, type Block, type Inline } from './markdown.js'
import type { Cand, ProjectSetup, Run } from './model.js'

type Call = <T>(method: string, body: Record<string, unknown>, signal?: AbortSignal) => Promise<T>
interface FileContent { path: string; size: number; binary: boolean; deleted?: true; text?: string; truncated: boolean }

const bytes = (size: number): string => size < 1024 ? `${size} B` : size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`

/** Put `text` on the clipboard: the clipboard API where it is allowed, a selected text area otherwise. */
async function copyText(text: string, trigger: HTMLButtonElement): Promise<void> {
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return } } catch { /* fall back below */ }
  if (!trigger.isConnected) throw new Error('copy')
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'; area.style.opacity = '0'; area.style.pointerEvents = 'none'
  const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
  // A modal makes the rest of the document inert, including a textarea on the body.
  const container = trigger.closest('dialog[open]') ?? document.body
  container.appendChild(area)
  try {
    area.focus({ preventScroll: true })
    area.select()
    if (!document.execCommand('copy')) throw new Error('copy')
  } finally {
    area.remove()
    if (previous?.isConnected && document.activeElement !== previous) previous.focus({ preventScroll: true })
  }
}

/** A button that copies `text` and says so for a moment. */
export function CopyButton({ text, label, className = 'ac-text-btn', title }: { text: string; label: string; className?: string; title?: string }): React.ReactElement {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 1800)
    return () => clearTimeout(timer)
  }, [state])
  return <button type="button" className={`${className} ac-copy${state === 'copied' ? ' done' : ''}`} {...(title ? { title } : {})} onClick={event => { copyText(text, event.currentTarget).then(() => setState('copied'), () => setState('failed')) }}>
    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {state === 'copied' ? <path d="m2.5 8 3.2 3.3 7.5-7.2"/> : <><rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M3.5 10.5h-1v-8h8v1"/></>}
    </svg><span aria-live="polite">{state === 'copied' ? t("已复制") : state === 'failed' ? t("复制失败，请手动选择") : label}</span>
  </button>
}

function Spans({ spans }: { spans: readonly Inline[] }): React.ReactElement {
  return <>{spans.map((span, index) => {
    switch (span.kind) {
      case 'text': return <React.Fragment key={index}>{span.text}</React.Fragment>
      case 'break': return <br key={index} />
      case 'code': return <code key={index}>{span.text}</code>
      case 'strong': return <strong key={index}><Spans spans={span.children} /></strong>
      case 'em': return <em key={index}><Spans spans={span.children} /></em>
      case 'del': return <del key={index}><Spans spans={span.children} /></del>
      case 'link': return <a key={index} href={span.href} target="_blank" rel="noreferrer noopener" title={span.href}><Spans spans={span.children} /></a>
    }
  })}</>
}

function Blocks({ blocks }: { blocks: readonly Block[] }): React.ReactElement {
  return <>{blocks.map((block, index) => {
    switch (block.kind) {
      case 'heading': return React.createElement(`h${Math.min(6, block.level + 2)}`, { key: index }, <Spans spans={block.children} />)
      case 'paragraph': return <p key={index}><Spans spans={block.children} /></p>
      case 'rule': return <hr key={index} />
      case 'quote': return <blockquote key={index}><Blocks blocks={block.children} /></blockquote>
      case 'code': return <div key={index} className="ac-md-code">
        <div className="ac-md-code-head"><span>{block.lang || t("代码")}</span><CopyButton text={block.text} label={t("复制")} title={t("复制这段代码")} /></div>
        <pre tabIndex={0}><code>{block.text}</code></pre>
      </div>
      case 'list': return React.createElement(block.ordered ? 'ol' : 'ul', { key: index, ...(block.start !== undefined ? { start: block.start } : {}) },
        block.items.map((item, at) => <li key={at}><Blocks blocks={item} /></li>))
      case 'table': return <div key={index} className="ac-md-table" tabIndex={0}><table>
        <thead><tr>{block.head.map((cell, at) => <th key={at} style={block.align[at] ? { textAlign: block.align[at] } : undefined}><Spans spans={cell} /></th>)}</tr></thead>
        <tbody>{block.rows.map((row, at) => <tr key={at}>{row.map((cell, column) => <td key={column} style={block.align[column] ? { textAlign: block.align[column] } : undefined}><Spans spans={cell} /></td>)}</tr>)}</tbody>
      </table></div>
    }
  })}</>
}

/** An answer as the reader sees it in a chat: headings, lists, tables and code, never raw markup. */
export function Markdown({ text }: { text: string }): React.ReactElement {
  // Answers are at most a few thousand characters; reading them on each render is cheap.
  return <Blocks blocks={parseMarkdown(text)} />
}

export function ResultView({ run, c, call }: { run: Run; c: Cand; call: Call }): React.ReactElement {
  if (c.result === 'answer') {
    const answer = c.answer ?? c.summary
    return <div className="ac-result" role="region" aria-label={t("候选 {0} 的回答", { 0: c.label })}>
      <div className="ac-result-head"><b>{t("回答")}</b><span className="ac-meta">{t("这一版只给出回答，没有写文件")}</span>{answer && <CopyButton text={answer} label={t("复制回答")} title={t("复制这一版回答的原文")} />}</div>
      <div className="ac-answer ac-md" tabIndex={0}>{answer ? <Markdown text={answer} /> : t("（没有内容）")}</div>
    </div>
  }
  return <FilesView run={run} c={c} call={call} />
}

const isPage = (file: string | undefined): boolean => /\.html?$/i.test(file ?? '')

export function FilesView({ run, c, call, source = false }: { run: Run; c: Cand; call: Call; source?: boolean }): React.ReactElement {
  const files = source ? c.touchedFiles ?? [] : c.resultFiles ?? c.touchedFiles ?? []
  // A page opens first, shown as a page: an HTML file read as code is no way to judge it.
  const [selected, setOpen] = useState<string>()
  const open = selected && files.includes(selected) ? selected : files.find(file => /(^|[\\/])index\.html?$/i.test(file)) ?? files.find(isPage) ?? files[0]
  const [asCode, setAsCode] = useState(source)
  const selectedButton = useRef<HTMLButtonElement>(null)
  const [readAttempt, setReadAttempt] = useState(0)
  const key = JSON.stringify([run.runId, c.label, open, readAttempt])
  const [read, setRead] = useState<{ key: string; content?: FileContent; error?: string }>()
  const content = read?.key === key ? read.content : undefined
  const error = read?.key === key ? read.error : undefined
  useEffect(() => {
    if (open === undefined) return
    const controller = new AbortController()
    call<FileContent>('candidateFile', { runId: run.runId, label: c.label, path: open }, controller.signal)
      .then(value => { if (!controller.signal.aborted) setRead({ key, content: value }) },
        (failure: Error) => { if (!controller.signal.aborted) setRead({ key, error: failure.message }) })
    return () => controller.abort()
  }, [run.runId, c.label, open, key, call])
  return <div className="ac-result" role="region" aria-label={t("候选 {0} 写出的文件", { 0: c.label })}>
    <div className="ac-result-head"><b>{t("写出的文件")}</b><span className="ac-meta">{files.some(isPage) ? t("{0} 个文件 · 页面在这里直接显示", { 0: files.length }) : t("{0} 个文件 · 没有可以直接打开的页面", { 0: files.length })}</span>{content?.text !== undefined && !content.truncated && <CopyButton text={content.text} label={t("复制文件内容")} title={t("复制当前打开的文件")} />}</div>
    {c.previewNote && <p className="ac-meta"><Diagnostic text={c.previewNote} /></p>}
    <div className="ac-files">
      <ul className="ac-file-list" aria-label={t("文件列表")}>
        {files.map(file => {
          const extension = /\.([a-z\d]{1,9})$/i.exec(file)?.[1]?.toUpperCase()
          return <li key={file}>
            <button type="button" ref={open === file ? selectedButton : undefined} className={`ac-file${open === file ? ' on' : ''}`} aria-label={file} aria-pressed={open === file} onClick={() => setOpen(file)} title={file}>
              <svg aria-hidden="true" width="15" height="17" viewBox="0 0 16 18" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M3 1.5h6L13 6v10.5H3ZM9 1.5V6h4M5.5 10h5M5.5 13h4"/></svg>
              <span>{file}</span>{extension && <small aria-hidden="true">{extension}</small>}
            </button>
            <CopyButton text={file} className="ac-file-copy" label={t("复制文件路径：{0}", { 0: file })} title={t("复制文件路径：{0}", { 0: file })}/>
          </li>
        })}
      </ul>
      <div className="ac-file-view" aria-live="polite">
        {error ? <p className="ac-feedback" role="alert"><Diagnostic text={error} />{' '}<button type="button" className="ac-text-btn" onClick={() => { selectedButton.current?.focus(); setReadAttempt(attempt => attempt + 1) }}>{t("重新读取文件")}</button></p>
          : content === undefined ? <p className="ac-meta" role="status">{open ? t("正在读取文件…") : t("这一版没有写文件")}</p>
          : content.deleted ? <p className="ac-meta">{t("这一版删除了这个文件")}</p>
          : content.binary || content.text === undefined ? <p className="ac-meta">{t("二进制或过大的文件（{0}），不在这里显示", { 0: bytes(content.size) })}</p>
          : isPage(open) && !content.truncated ? <>
            <div className="ac-file-mode" role="group" aria-label={t("显示方式")}>
              <button type="button" className={asCode ? '' : 'on'} aria-pressed={!asCode} onClick={() => setAsCode(false)}>{t("页面")}</button>
              <button type="button" className={asCode ? 'on' : ''} aria-pressed={asCode} onClick={() => setAsCode(true)}>{t("源码")}</button>
            </div>
            {asCode
              ? <pre className="ac-file-text" tabIndex={0}>{content.text}</pre>
              // Sandboxed with an opaque origin: the page's scripts run but cannot reach this window.
              : <iframe className="ac-file-page" sandbox="allow-scripts allow-forms allow-modals" srcDoc={content.text} title={t("{0} 的页面", { 0: open ?? '' })} />}
          </>
          : <><pre className="ac-file-text" tabIndex={0}>{content.text}</pre>{content.truncated && <p className="ac-meta">{t("只显示前 64 KB，共 {0}", { 0: bytes(content.size) })}</p>}</>}
      </div>
    </div>
  </div>
}

/** Keep a deeply nested path out of the way until the complete address is needed. */
export function ProjectDirectory({ path }: { path: string }): React.ReactElement {
  if (path.length <= 56) return <span className="ac-settings-project" title={path}>{t("项目：")}<bdi>{path}</bdi></span>
  const name = path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
  return <details className="ac-settings-project ac-project-disclosure">
    <summary title={path}>{t("项目：")}<bdi>{name}</bdi></summary>
    <div><bdi>{path}</bdi><CopyButton text={path} label={t("复制完整路径")} /></div>
  </details>
}

/** How this conversation's directory is compared, as short informational lines. */
export function ProjectNotes({ project, sessionId, call, onChanged, disabled }: { project: ProjectSetup; sessionId: string; call: Call; onChanged: () => void; disabled: boolean }): React.ReactElement | null {
  const notes: string[] = []
  if (project.workspace === 'folder') {
    notes.push(project.path
      ? t("当前目录不是 Git 仓库：各版会在新的空白目录里完成，不会改动这里的文件；选定后可以保存到这里的新文件夹。")
      : t("这条对话没有目录：各版会在新的空白目录里完成，结果在卡片里查看。"))
  } else if (project.workspace === 'repository') {
    if (project.projectPath) notes.push(t("项目位于仓库的 {0}/ 目录；安装、检查和预览都在这里运行。", { 0: project.projectPath }))
    if (project.profile === 'node-web') notes.push(t("项目不是 Vite：各版完成后会运行它的 {0} 脚本来显示页面。", { 0: project.script ?? 'dev' }))
    else if (project.profile === 'node') notes.push(t("项目没有 dev 或 start 脚本：比较各版写出的改动和检查结果，没有实时页面。"))
    else if (project.profile === 'static') notes.push(t("静态网页：直接打开 HTML 页面，不安装依赖。"))
    else if (project.profile === 'files') notes.push(t("这个目录没有可运行的网页项目：比较各版的回答和写出的文件。"))
  }
  if (notes.length === 0 && !project.packageNote && !project.canEnableGit && !project.runtimeInstall && !project.runtimeVersion) return null
  return <div className="ac-project-notes" role="note">
    {notes.map(note => <p key={note} className="ac-info">{note}</p>)}
    {project.runtimeInstall && <ManagedNodeSetup install={project.runtimeInstall} sessionId={sessionId} call={call} onInstalled={onChanged} disabled={disabled} />}
    {project.runtimeVersion && <p className="ac-info">{t("使用插件自带的 Node.js {0}。", { 0: project.runtimeVersion })}</p>}
    {project.packageNote && <p className="ac-info">{t("package.json 暂时无法使用，这次不安装依赖：")}<Diagnostic text={project.packageNote} /></p>}
    {project.canEnableGit && <EnableGit sessionId={sessionId} folder={project.path} call={call} onEnabled={onChanged} disabled={disabled} />}
  </div>
}

/** One click installs the private Node.js runtime; the download shows its progress. */
function ManagedNodeSetup({ install: plan, sessionId, call, onInstalled, disabled }: { install: { version: string; path: string }; sessionId: string; call: Call; onInstalled: () => void; disabled: boolean }): React.ReactElement {
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'installing'; received?: number; total?: number } | { kind: 'error'; message: string }>({ kind: 'idle' })
  const installing = state.kind === 'installing'
  useEffect(() => {
    if (!installing) return
    const timer = setInterval(() => {
      call<{ received?: number; total?: number }>('nodeInstallProgress', { sessionId })
        .then(value => setState(current => current.kind === 'installing' ? { kind: 'installing', ...value } : current), () => undefined)
    }, 1000)
    return () => clearInterval(timer)
  }, [installing, call, sessionId])
  const install = (): void => {
    setState({ kind: 'installing' })
    call<{ version: string }>('installNode', { sessionId })
      .then(() => { setState({ kind: 'idle' }); onInstalled() }, (error: Error) => setState({ kind: 'error', message: error.message }))
  }
  const mb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(0)
  const label = state.kind !== 'installing' ? (state.kind === 'error' ? t("重试安装") : t("一键安装运行环境"))
    : state.received === undefined ? t("正在准备…")
    : state.total ? t("正在下载 {0} / {1} MB…", { 0: mb(state.received), 1: mb(state.total) }) : t("正在下载 {0} MB…", { 0: mb(state.received) })
  return <div className="ac-enable-git" role="group" aria-label={t("运行环境")}>
    <p>{t("这个项目缺少所需的包管理器。可以下载插件私有的 Node.js 运行环境；系统已有可用包管理器的项目照常使用系统环境。")}</p>
    <p className="ac-info">{t("将安装 Node.js {0} 到：", { 0: plan.version })}<code style={{ overflowWrap: 'anywhere' }}>{plan.path}</code></p>
    <button type="button" className="ac-btn primary sm" disabled={disabled || installing} onClick={install}>{label}</button>
    {state.kind === 'error' && <p className="ac-feedback" role="alert"><Diagnostic text={state.message} /></p>}
  </div>
}

/**
 * Turn the folder into a Git repository so both versions start from its
 * files. It is checked first, and nothing happens until the user confirms.
 */
function EnableGit({ sessionId, folder, call, onEnabled, disabled }: { sessionId: string; folder: string; call: Call; onEnabled: () => void; disabled: boolean }): React.ReactElement {
  const [state, setState] = useState<{ kind: 'idle' } | { kind: 'checking' } | { kind: 'confirm'; files: number; bytes: number } | { kind: 'enabling' } | { kind: 'refused'; reason: string } | { kind: 'error'; message: string }>({ kind: 'idle' })
  const check = (): void => {
    setState({ kind: 'checking' })
    call<{ ok: true; files: number; bytes: number } | { ok: false; reason: string }>('enableGit', { sessionId, check: true })
      .then(value => setState(value.ok ? { kind: 'confirm', files: value.files, bytes: value.bytes } : { kind: 'refused', reason: value.reason }), (error: Error) => setState({ kind: 'error', message: error.message }))
  }
  const enable = (): void => {
    setState({ kind: 'enabling' })
    call<ProjectSetup>('enableGit', { sessionId })
      .then(() => { setState({ kind: 'idle' }); onEnabled() }, (error: Error) => setState({ kind: 'error', message: error.message }))
  }
  if (state.kind === 'confirm') {
    return <div className="ac-enable-git confirm" role="group" aria-label={t("在此目录启用 Git")}>
      <p>{t("将在 {0} 中创建 Git 仓库（.git 文件夹），不提交、不改动现有文件。之后各版会从这里的 {1} 个文件（{2}）开始，选定的版本可以审查后写回这里。", { 0: folder, 1: state.files.toLocaleString(), 2: bytes(state.bytes) })}</p>
      <div className="ac-row"><button type="button" className="ac-btn" onClick={() => setState({ kind: 'idle' })}>{t("取消")}</button><button type="button" className="ac-btn primary" onClick={enable}>{t("确认启用 Git")}</button></div>
    </div>
  }
  return <div className="ac-enable-git">
    <span>{t("要修改这个目录里的现有文件？")}</span>
    <button type="button" className="ac-text-btn" disabled={disabled || state.kind === 'checking' || state.kind === 'enabling'} onClick={check}>{state.kind === 'checking' ? t("正在检查目录…") : state.kind === 'enabling' ? t("正在启用…") : t("在此目录启用 Git")}</button>
    {state.kind === 'refused' && <p className="ac-feedback" role="alert"><Diagnostic text={state.reason} /></p>}
    {state.kind === 'error' && <p className="ac-feedback" role="alert"><Diagnostic text={state.message} /></p>}
  </div>
}
