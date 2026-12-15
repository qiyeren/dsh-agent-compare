import { existsSync } from 'node:fs'
import path from 'node:path'
import { blindEvidence, noChangeMessage } from './blind-view.ts'
import { checksScore } from './checks.ts'
import { fileTransferDirectory } from './file-transfer.ts'
import { COMMAND_MISSING } from './project-process.ts'
import { maskStyle, synthesisTextMask } from './trace.ts'
import { RUN_COORDINATION } from './types.ts'
import type { Acceptance, AgentRoute, Candidate, CandidateLabel, CandidateStage, CheckResult, PreviewInfo, RunRecord, Strategy, Usage, Verdict } from './types.ts'

const REVEALED_STATES = new Set(['revealed', 'adopting', 'adopted', 'recovery'])

/** An inspectable copy is not proof of edits. Sealing checks its ownership again. */
export function canSalvage(r: RunRecord, c: Candidate): boolean {
  return (r.state === 'judging' || r.state === 'interrupted') && r.copiesReleasedAt === undefined
    && (c.stage === 'failed' || c.stage === 'interrupted') && !c.stopUnconfirmed
    && (c.error?.stage === 'generating' || c.error?.stage === 'sealing') && !noChangeMessage(c.error)
    && !!c.ownerToken && !!c.dir && existsSync(c.dir)
}

function failureRetention(c: Candidate): PublicCandidate['failureRetention'] {
  if (c.stopUnconfirmed) return 'stop-unconfirmed'
  if (c.stage !== 'failed' && c.stage !== 'interrupted') return undefined
  if (noChangeMessage(c.error)) return 'unchanged'
  if (c.candidateCommit && c.candidateTree && c.patchSha256 && c.patchFile && c.touchedFiles?.length) return 'sealed'
  return undefined
}

/** Shared by action admission and the public affordance. Ownership and the live slot are checked at admission. */
export function synthesisUnavailable(r: RunRecord): string | undefined {
  if (r.candidates.some(c => c.label === 'S')) return '本轮比较已有综合版，不能重复生成'
  if (r.state !== 'judging' && r.state !== 'revealed') return `现在不能生成综合版（${r.state}）`
  if ((r.state === 'revealed') !== Boolean(r.choice) || (r.state === 'judging' && r.revealedAt !== undefined)) return '选择与揭晓状态不一致，不能生成综合版'
  if (r.adoption || r.coordination !== RUN_COORDINATION || r.copiesReleasedAt !== undefined || r.leftovers?.length) return '已有采用记录、副本已释放或资源归属待处理，不能生成综合版'
  if (r.candidates.some(c => c.stopUnconfirmed || !['ready', 'failed', 'cancelled', 'interrupted'].includes(c.stage))) return '请等所有原方案停止或完成后再生成综合版'
  const sources = r.candidates.filter(c => c.stage === 'ready')
  if (sources.length < 2 || sources.some(c => !c.candidateCommit || !c.candidateTree)) return '至少需要两份已完成的原方案，且每份都必须有封存内容'
  return undefined
}

export function canRetryVerification(r: RunRecord, c: Candidate): boolean {
  return (r.state === 'judging' || r.state === 'interrupted') && ['failed', 'interrupted', 'cancelled'].includes(c.stage)
    && c.install?.failure?.kind !== 'lockfile'
    && c.stopUnconfirmed !== true
    && (c.error === undefined || ['installing', 'verifying', 'previewing'].includes(c.error.stage))
    && c.dir !== undefined && existsSync(c.dir) && c.ownerToken !== undefined
    && c.candidateCommit !== undefined && c.candidateTree !== undefined && c.patchFile !== undefined && c.patchSha256 !== undefined
    && (c.verificationHistory?.length ?? 0) < 100
}

/** Which candidate the checks favour: eligibility first, then passes minus failures; a shared best score is a tie. */
export function favoured(cands: readonly Candidate[]): RunRecord['checksFavoured'] {
  const scored = cands.flatMap(c => c.stage === 'ready' ? [{ label: c.label, score: (c.verdict?.eligible ? 1000 : 0) + (checksScore(c.checks) ?? 0) }] : [])
  if (scored.length === 0) return 'none'
  const best = Math.max(...scored.map(item => item.score))
  const top = scored.filter(item => item.score === best)
  return top.length === 1 ? top[0]!.label : 'tie'
}

/** Whether identities are visible: after the pick, or from the start of an open comparison. */
export function identitiesShown(r: Pick<RunRecord, 'state' | 'revealedAt' | 'blind'>): boolean {
  return r.blind === false || REVEALED_STATES.has(r.state) || r.revealedAt !== undefined
}

/** Whether `target` is `dir` or inside it, compared the way the platform compares paths. */
function insideCopy(dir: string, target: string): boolean {
  const fold = (value: string): string => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value)
  const relative = path.relative(fold(dir), fold(target))
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

/** A version wrote outside its own copy, or another version wrote into this one: the result is not its own. */
export const WROTE_OUTSIDE = '在自己的副本之外写了文件'
export const WRITTEN_INTO = '另一版在这一版的副本里写了文件，结果可能不是这一版自己的'

/** Decide adoption eligibility from recorded facts only; siblings tell whether another version wrote into this copy. */
export function verdictOf(c: Candidate, acceptance: Acceptance, siblings: readonly Candidate[] = []): Verdict {
  const reasons: string[] = []
  const warnings: string[] = []
  if (c.outsideWrites?.length) {
    reasons.push(WROTE_OUTSIDE)
    warnings.push(`副本之外的写入：${c.outsideWrites.slice(0, 5).join('、')}${c.outsideWrites.length > 5 ? ` 等 ${c.outsideWrites.length} 个` : ''}`)
  }
  const into = c.dir === undefined ? [] : siblings.filter(other => other !== c).flatMap(other => (other.outsideWrites ?? []).filter(target => insideCopy(c.dir!, target)))
  if (into.length) {
    reasons.push(WRITTEN_INTO)
    warnings.push(`被另一版写入的文件：${into.slice(0, 5).map(target => path.relative(c.dir!, target).replace(/\\/g, '/')).join('、')}`)
  }
  if (c.install?.runtime && (c.install.runtime.hostNode !== acceptance.runtime.node || c.install.runtime.platform !== acceptance.runtime.platform)) warnings.push('验收宿主环境与基线记录不同；请在检查依据中核对版本，不能据此视为完全相同的运行条件')
  // No installation and no project command means no project process to constrain.
  const ranProjectProcesses = c.execution !== undefined || c.install !== undefined || (c.checks ?? []).some(k => k.name !== 'browser')
  if (c.execution?.enforcement === 'partial') warnings.push('宿主报告部分文件写入约束，不能视为完整安全沙箱；文件读取和网络也不在此边界内')
  else if (ranProjectProcesses && c.execution?.enforcement !== 'full') warnings.push('没有完整的项目进程约束记录，不能据此认定执行已隔离')
  const NAMES: Record<string, string> = { typecheck: '类型检查', lint: 'Lint', test: '测试', build: '构建', browser: '页面验收' }
  for (const k of c.checks ?? []) {
    if (k.outcome === 'failed' || k.outcome === 'timeout') reasons.push(`${NAMES[k.name] ?? k.name}${k.outcome === 'timeout' ? '超时' : '未通过'}`)
  }
  const browser = c.checks?.find((k) => k.name === 'browser')
  const scripted = acceptance.checks.browser?.steps?.length || acceptance.checks.browser?.expectSelector || acceptance.checks.browser?.expectText
  // An answer changed nothing, so there is no page of its own to accept. Files
  // with nothing to serve have no page to load either; only a scripted page acceptance expects one of them.
  const pageExpected = c.result === undefined || (c.result === 'files' && !!scripted)
  if (acceptance.checks.browser !== undefined && pageExpected && (browser === undefined || browser.outcome === 'skipped')) {
    if (scripted) reasons.push('页面验收没有运行')
    else warnings.push(`页面加载检查没有运行${browser?.reason ? `（${browser.reason}）` : ''}`)
  }
  // Without a shared build there is no failed build behind a dev server.
  if (c.preview?.kind === 'dev' && acceptance.checks.commands.some(k => k.name === 'build')) reasons.push('构建未通过，只能以开发模式预览')
  if (c.previewNote) warnings.push(c.previewNote)
  if ((c.acceptanceTouched ?? []).length > 0) reasons.push(`改动了验收相关文件：${c.acceptanceTouched!.slice(0, 5).join('、')}`)
  if ((c.drift ?? []).length > 0) reasons.push(`验收过程中副本出现未封存的改动：${c.drift!.slice(0, 5).join('、')}。如为生成的构建产物，请先将输出目录加入 .gitignore，再开始新的比较；已跟踪的源码仍会检查。`)
  if (c.checkedTree === undefined || c.checkedTree !== c.candidateTree) reasons.push('验收的内容不是封存的版本')
  if (c.generation?.ended === 'token-budget') warnings.push('已达每版 token 阈值，仅验收停止时已写的内容。')
  if (c.generation?.ended === 'budget') warnings.push('生成被时间预算截断，Agent 没有说完成；以上结论针对截断时已写的文件')
  if (c.generation?.ended === 'agent-stopped') warnings.push(`Agent 没有正常结束（${c.generation.stopReason ?? '未知'}）；以上结论针对它已写的文件`)
  if (c.dependencyChange) warnings.push('改动了依赖（已按锁文件安装）')
  if (c.install && !c.install.frozen) warnings.push('项目没有锁文件，依赖版本可能与你本地不同')
  return { eligible: c.stage !== 'failed' && reasons.length === 0, reasons, warnings }
}

export interface PublicCandidate {
  readonly label: CandidateLabel
  readonly stage: CandidateStage
  readonly previewUrl?: string
  readonly previewKind?: PreviewInfo['kind']
  /** A result without a live page: an answer, or written files. */
  readonly result?: 'answer' | 'files'
  readonly previewNote?: string
  /** The reply of an `answer` result. It is the result itself, so it is shown before the reveal. */
  readonly answer?: string
  /** The version's final reply beside a page or files. Before a blind pick, words naming its style are masked. */
  readonly reply?: string
  /** Paths a `files` result wrote; they are what the user judges, so they are listed before the reveal. */
  readonly resultFiles?: string[]
  readonly checks?: Candidate['checks']
  readonly execution?: Candidate['execution']
  readonly patchStats?: Candidate['patchStats']
  readonly touchedFiles?: string[]
  readonly timings: Candidate['timings']
  readonly error?: Candidate['error']
  readonly verdict?: Verdict
  readonly usage?: Usage
  readonly install?: Candidate['install']
  readonly verificationHistory?: Candidate['verificationHistory']
  readonly canRetryVerification: boolean
  /** The failure was a project command that could not be found, so installing a runtime may let a retry pass. */
  readonly commandMissing?: true
  readonly hasScreenshot: boolean
  readonly hasMobileScreenshot: boolean
  readonly generation?: Candidate['generation']
  readonly progress?: Candidate['progress']
  readonly tokenStatus?: 'near' | 'reached' | 'unknown'
  readonly failureRetention?: 'unchanged' | 'sealed' | 'stop-unconfirmed'
  /** The original copy can be inspected and any edits verified. */
  readonly salvageable: boolean
  /** Finished, not being served, and its copy still exists: the preview can be started again. */
  readonly canReopenPreview: boolean
  /** Present only after the reveal. */
  readonly strategy?: Strategy
  readonly route?: AgentRoute
  readonly actualRoute?: AgentRoute
  readonly summary?: string
}

/** Blind mode may indicate a threshold crossing, never the model's token count. */
function tokenStatusOf(candidate: Candidate, limit: number | undefined): PublicCandidate['tokenStatus'] {
  if (limit === undefined) return
  if (candidate.generation?.ended === 'token-budget') return 'reached'
  const running = candidate.stage === 'generating'
  const total = running ? candidate.progress?.tokens : candidate.usage?.kind === 'reported' ? candidate.usage.totalTokens : undefined
  if (total === undefined) return candidate.progress?.incompleteUsage || candidate.usage !== undefined ? 'unknown' : undefined
  if (total >= limit) return 'reached'
  if (running && total >= limit * 0.8) return 'near'
}

export type PublicRun = Omit<RunRecord, 'candidates' | 'baseline' | 'acceptance' | 'adoption'> & {
  candidates: PublicCandidate[]
  canSynthesize: boolean
  baseline: { dirty: boolean; headCommit?: string; repoRoot: string; projectPath?: string }
  acceptance: { source: Acceptance['source']; checks: string[]; steps: number; sha256: string; frozenInstall: boolean }
  adoption?: Omit<NonNullable<RunRecord['adoption']>, 'rehearsal' | 'preAdoptCommit' | 'expectedTree' | 'headBefore' | 'stagedBefore' | 'fileTransfer' | 'transferReturn' | 'retainedTransfers' | 'exportDigests' | 'retainedExports'> & { rehearsed?: boolean; rehearsalChecks?: CheckResult[]; retainedDirectory?: string; retainedDirectories?: string[] }
}

/**
 * The view the UI and the model see. Before the reveal it carries nothing
 * that names the strategy or model. Each version's reply is part of what is
 * judged, so it is shown, with words that name its style masked.
 */
export function publicView(r: RunRecord): PublicRun {
  // An open comparison shows identities from the start; a blind one after the pick.
  const revealed = identitiesShown(r)
  const { candidates, baseline, acceptance, adoption, ...rest } = r
  const a = adoption
  return {
    ...rest,
    canSynthesize: synthesisUnavailable(r) === undefined,
    baseline: { dirty: baseline.dirty, repoRoot: baseline.repoRoot, ...(baseline.headCommit === undefined ? {} : { headCommit: baseline.headCommit.slice(0, 12) }), ...(baseline.projectPath ? { projectPath: baseline.projectPath } : {}) },
    acceptance: {
      source: acceptance.source,
      checks: [...acceptance.checks.commands.map((c) => c.name), ...(acceptance.checks.browser ? ['browser'] : [])],
      steps: acceptance.checks.browser?.steps?.length ?? 0,
      sha256: acceptance.sha256.slice(0, 12),
      frozenInstall: acceptance.lockfile !== undefined,
    },
    ...(a === undefined ? {} : {
      adoption: {
        label: a.label, mode: a.mode, state: a.state, startedAt: a.startedAt,
        ...(a.endedAt === undefined ? {} : { endedAt: a.endedAt }),
        ...(a.branch === undefined ? {} : { branch: a.branch }),
        ...(a.exportPath === undefined ? {} : { exportPath: a.exportPath }),
        ...(a.message === undefined ? {} : { message: a.message }),
        ...(a.attention === undefined ? {} : { attention: a.attention }),
        ...(a.writtenPaths === undefined ? {} : { writtenPaths: a.writtenPaths }),
        ...(a.transferDirection === undefined ? {} : { transferDirection: a.transferDirection }),
        ...(a.fileTransfer === undefined ? {} : { retainedDirectory: fileTransferDirectory(baseline.repoRoot, a.fileTransfer) }),
        ...(a.retainedTransfers?.length || a.retainedExports?.length ? { retainedDirectories: [...(a.retainedTransfers ?? []).map(ref => fileTransferDirectory(baseline.repoRoot, ref)), ...(a.retainedExports ?? []).filter(existsSync)] } : {}),
        ...(a.rehearsal === undefined ? {} : { rehearsed: !a.rehearsal.reused, ...(a.rehearsal.checks ? { rehearsalChecks: a.rehearsal.checks } : {}) }),
      },
    }),
    candidates: candidates.map((candidate) => {
      const tokenStatus = tokenStatusOf(candidate, r.budget?.tokenBudget)
      const retention = failureRetention(candidate)
      const c = revealed ? candidate : { ...candidate, ...blindEvidence(candidate) }
      const shownText = !revealed && candidate.label === 'S' ? synthesisTextMask(candidates) : (text: string): string => revealed ? text : maskStyle(text, candidate.strategy)
      return {
      label: c.label,
      stage: c.stage,
      timings: c.timings,
      hasScreenshot: c.screenshot !== undefined,
      hasMobileScreenshot: c.mobileScreenshot !== undefined,
      ...(retention ? { failureRetention: retention } : {}),
      salvageable: canSalvage(r, candidate),
      canReopenPreview: c.stage === 'ready' && c.preview === undefined && c.result === undefined && c.dir !== undefined && existsSync(c.dir),
      ...(candidate.result === undefined || c.stage !== 'ready' ? {} : { result: candidate.result }),
      ...(candidate.previewNote === undefined ? {} : { previewNote: candidate.previewNote }),
      ...(candidate.result === 'answer' && c.stage === 'ready' && candidate.summary ? { answer: shownText(candidate.summary) } : {}),
      // The reply is part of the result: shown as soon as generation ends, beside whatever was built.
      ...(candidate.result !== 'answer' && candidate.summary && c.stage !== 'generating' && c.stage !== 'queued' && c.stage !== 'preparing' ? { reply: shownText(candidate.summary) } : {}),
      ...(candidate.result === 'files' && c.stage === 'ready' && candidate.touchedFiles ? { resultFiles: candidate.touchedFiles.slice(0, 500) } : {}),
      canRetryVerification: canRetryVerification(r, c),
      ...(c.error?.message.includes(COMMAND_MISSING) ? { commandMissing: true as const } : {}),
      ...(c.install === undefined ? {} : { install: c.install }),
      ...(c.verificationHistory === undefined ? {} : { verificationHistory: c.verificationHistory }),
      ...(c.generation === undefined ? {} : { generation: c.generation }),
      ...(tokenStatus === undefined ? {} : { tokenStatus }),
      ...(c.progress === undefined || c.stage !== 'generating' ? {} : { progress: c.progress }),
      ...(c.preview === undefined ? {} : { previewUrl: c.preview.url, previewKind: c.preview.kind }),
      ...(c.checks === undefined ? {} : { checks: c.checks }),
      ...(c.execution === undefined ? {} : { execution: c.execution }),
      ...(!revealed || c.patchStats === undefined ? {} : { patchStats: c.patchStats }),
      ...(!revealed || c.touchedFiles === undefined ? {} : { touchedFiles: c.touchedFiles }),
      ...(c.error === undefined ? {} : { error: c.error }),
      ...(c.verdict === undefined ? {} : { verdict: c.verdict }),
      ...(!revealed || c.usage === undefined ? {} : { usage: c.usage }),
      ...(revealed ? { strategy: c.strategy, route: c.route, ...(c.actualRoute ? { actualRoute: c.actualRoute } : {}), ...(c.summary === undefined ? {} : { summary: c.summary }) } : {}),
      }
    }),
  }
}
