import type { Candidate, CheckResult, StageError, VerificationAttempt } from './types.ts'
import { EMPTY_HOST_STOP, EMPTY_TOKEN_STOP, MODEL_FAILURE } from './text.ts'

function checksOf(checks: CheckResult[] | undefined): CheckResult[] | undefined {
  return checks?.map(({ tail: _tail, reason, steps, ...facts }) => ({
    ...facts, tail: '',
    ...(reason === undefined ? {} : { reason: facts.outcome === 'skipped' ? '检查未运行；详细说明在揭晓后显示' : facts.outcome === 'passed' ? '检查已完成；详细日志在揭晓后显示' : '检查未通过；详细日志在揭晓后显示' }),
    ...(steps ? { steps: steps.map(({ label, ok }) => ({ label, ok })) } : {}),
  }))
}

function installOf(install: Candidate['install']): Candidate['install'] {
  if (!install) return undefined
  const safe = { ...install }
  if (install.failure) { const { diagnostic: _diagnostic, ...failure } = install.failure; safe.failure = failure }
  if (install.runtime) { const { windowsProcessCompat: _compatibility, ...runtime } = install.runtime; safe.runtime = runtime }
  return safe
}

/** Only a result from the copy inspection proves that no files changed.
 * Ignore provider prose, candidate explanations and any quoted diagnostics. */
export function noChangeMessage(error: StageError | undefined): string | undefined {
  if (!error) return undefined
  const first = error.message.split('\n', 1)[0]!
  if (error.stage === 'generating') {
    if (first === EMPTY_TOKEN_STOP || first === EMPTY_HOST_STOP) return first
    if (first === MODEL_FAILURE) return MODEL_FAILURE + '服务的原始返回在揭晓后显示。'
  }
  if (error.stage === 'sealing') {
    if (/^(?:Agent |超出生成时间预算（\d+ 分钟）时还)没有改动任何文件。$/u.test(first)) return first
    if (/^Agent 没有正常结束（.*），也没有改动任何文件。$/u.test(first)) return '没有可封存的文件改动。可缩小任务后再试。'
  }
  return undefined
}

function errorOf(error: StageError | undefined): StageError | undefined {
  if (!error) return undefined
  if (error.stage === 'preparing' && /^项目包管理器未就绪：(npm|pnpm|yarn) /.test(error.message)) return { stage: error.stage, message: error.message.split('\n')[0]! }
  // A diagnostic may contain a model, file path, user code or provider response.
  // Map recognised symptoms to fixed messages; never echo any source fragments.
  const message = error.message.split('\nAgent 的说明：')[0] ?? ''
  const unchanged = noChangeMessage(error)
  if (unchanged) return { stage: error.stage, message: unchanged }
  const symptoms: Array<[RegExp, string]> = [
    [/\b(?:ENOSPC|EDQUOT)\b|no space left on device/i, '磁盘空间不足。请先释放空间，再检查副本。'],
    [/\b(?:EPERM|EACCES|EBUSY)\b|permission denied/i, '无法读写文件。请检查目录权限或文件占用。'],
    [/\bENAMETOOLONG\b|filename too long/i, '文件路径过长。请使用较短的副本根目录。'],
    [/\bETIMEDOUT\b|timed out|超时/i, '等待超时。请检查任务范围或调整时限。'],
  ]
  const reason = symptoms.find(([pattern]) => pattern.test(message))
  if (reason) return { stage: error.stage, message: reason[1] }
  if (error.stage === 'sealing') return { stage: error.stage, message: '封存未完成。请先保留副本，核对改动后再清理。' }
  const labels: Record<string, string> = { preparing: '副本准备', generating: '生成', sealing: '改动封存', installing: '依赖安装', verifying: '检查与构建', previewing: '页面启动与验收' }
  return { stage: error.stage, message: `${labels[error.stage] ?? '当前步骤'}未能完成；阶段与检查结果已保留，详细说明在揭晓后显示。` }
}

/** Evidence safe for an active blind comparison; the durable record stays intact. */
export function blindEvidence(candidate: Candidate): Pick<Candidate, 'install' | 'checks' | 'error' | 'verificationHistory' | 'progress' | 'generation' | 'verdict'> {
  const { progress, generation, verdict } = candidate
  return {
    ...(candidate.install ? { install: installOf(candidate.install) } : {}),
    ...(candidate.checks ? { checks: checksOf(candidate.checks) } : {}),
    ...(candidate.error ? { error: errorOf(candidate.error) } : {}),
    ...(candidate.verificationHistory ? { verificationHistory: candidate.verificationHistory.map((attempt): VerificationAttempt => ({
      recordedAt: attempt.recordedAt,
      ...(attempt.durationMs === undefined ? {} : { durationMs: attempt.durationMs }),
      ...(attempt.install ? { install: installOf(attempt.install) } : {}),
      ...(attempt.checks ? { checks: checksOf(attempt.checks) } : {}),
      ...(attempt.error ? { error: errorOf(attempt.error) } : {}),
    })) } : {}),
    ...(progress ? { progress: { steps: progress.steps, lastActivityAt: progress.lastActivityAt, ...(progress.lastAction ? { lastAction: '正在处理项目' } : {}) } } : {}),
    ...(generation ? { generation: { ended: generation.ended } } : {}),
    ...(verdict ? { verdict: {
      eligible: verdict.eligible,
      reasons: verdict.reasons.map(reason => reason.startsWith('改动了验收相关文件：') ? '改动了验收相关文件；详细路径在揭晓后显示' : reason.startsWith('验收过程中副本多出了未封存的改动：') ? '验收过程中副本多出了未封存的改动；详细路径在揭晓后显示' : reason),
      warnings: verdict.warnings.map(warning => warning.startsWith('Agent 没有正常结束') ? 'Agent 没有正常结束；以上结论针对已写的文件' : warning.startsWith('页面加载检查没有运行') ? '页面加载检查没有运行；详细说明在揭晓后显示' : warning),
    } } : {}),
  }
}
