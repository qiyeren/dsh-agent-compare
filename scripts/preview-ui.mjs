// Visual harness for the client sheet, with no DSH and no model:
//   node scripts/preview-ui.mjs   then open http://127.0.0.1:4317/?state=judging
// It loads the real lib/client.js through a stand-in __ModuleLoader__ and
// answers agent-compare/api/* with fixed sample runs. Sample data only.
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { isIP } from 'node:net'
import { randomBytes } from 'node:crypto'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import { RunStore } from '../lib/core/run-store.js'
import { PreferencesStore } from '../lib/host/preferences.js'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packageVersion = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).version
const now = Date.now()
const t = (a, b) => ({ startedAt: now - a * 1000, ...(b === undefined ? {} : { endedAt: now - b * 1000 }) })
const done = { preparing: t(95, 94), generating: t(94, 40), sealing: t(40, 39), installing: t(39, 31), verifying: t(31, 26), previewing: t(26, 20), ready: t(20) }
const stepsAll = ['初始显示全部 8 个商品', '搜索 LAMP（不区分大小写）只剩 1 个', '搜索结果为 1 个', '点「清空」', '清空后恢复 8 个', '选分类 Desk', 'Desk 下有 2 个', 'Desk + 搜索 mat 组合生效', '组合结果为 1 个', '手机宽度', '手机上搜索框可见', '手机上分类按钮可见']
const steps = (missing) => stepsAll.map((label, i) => (missing && (i === 3 || i === 4) ? { label, ok: false, detail: i === 3 ? '找不到按钮' : '实际数量 1' } : { label, ok: true }))
const checks = (ok) => [
  { name: 'typecheck', outcome: 'passed', durationMs: 2100 },
  { name: 'build', outcome: 'passed', durationMs: 1800 },
  { name: 'browser', outcome: ok ? 'passed' : 'failed', durationMs: 6400, steps: steps(!ok), ...(ok ? {} : { reason: '验收步骤未通过：点「清空」（找不到按钮）' }) },
]
const acceptance = { source: 'repository', checks: ['typecheck', 'build', 'browser'], steps: 12, frozenInstall: true, sha256: 'abc' }
const base = { runId: '0a1b2c3d', rev: 1, conversationContext: { mode: 'recent', messages: 4, chars: 96, truncated: false, text: '[User]\n商品页想做得年轻一点，用紫色和青柠色。\n\n[Assistant]\n好的，我会把主色换成紫色。' }, task: '给商品列表加上搜索框和分类筛选，手机上也要好用。要求：搜索不区分大小写；分类可与搜索组合；有「清空」按钮；390px 手机可用。', mode: 'same-model', isolation: 'own-root', createdAt: now - 95000, baseline: { dirty: true, repoRoot: 'D:\\Projects\\demo-shop' }, acceptance }
const reported = { kind: 'reported', totalTokens: 48210 }
const networkFailure = { kind: 'network', summary: '包服务连接或证书检查失败', hint: '检查网络、registry、代理和证书；连接恢复后可重新验收原候选。无需因此修改锁文件。', code: 'ECONNRESET', diagnostic: 'npm error code ECONNRESET\nnpm error network connection reset' }
const previousVerification = { recordedAt: now - 40000, durationMs: 10000, install: { argv: ['npm', 'ci'], frozen: true, durationMs: 10000, outcome: 'failed', failure: networkFailure } }
const A = { label: 'A', stage: 'ready', install: { frozen: true, runtime: { hostNode: 'v26.13.0', platform: 'win32-x64', packageManager: 'npm', windowsProcessCompat: { mode: 'auto', observedHooks: ['esbuild-service'] } } }, execution: { enforcement: 'full' }, previewUrl: 'http://127.0.0.1:4318/a', previewKind: 'build', checks: checks(true), verdict: { eligible: true, reasons: [], warnings: [] }, patchStats: { files: 2, insertions: 48, deletions: 9, binary: 0 }, timings: done, usage: reported, hasScreenshot: false, reply: '在商品列表上方加了搜索框、分类按钮和「清空」：\n\n- 搜索不区分大小写，可以和分类组合\n- 手机上搜索框占满一行，清空按钮在右侧\n\n类型检查和构建都通过了。' }
const B = { label: 'B', stage: 'ready', execution: { enforcement: 'partial' }, previewUrl: 'http://127.0.0.1:4318/b', previewKind: 'build', checks: checks(false), verdict: { eligible: false, reasons: ['页面验收未通过'], warnings: ['改动了依赖（已按锁文件安装）'] }, patchStats: { files: 3, insertions: 121, deletions: 4, binary: 0 }, timings: done, usage: { kind: 'reported', totalTokens: 71533 }, hasScreenshot: false, reply: '重做了列表顶部：分类改成可以横向滑动的标签，搜索框在滚动时吸顶。页面验收里「清空」按钮的定位还需要调整。' }
// A folder outside Git: one version answered in Markdown, the other wrote files with no page.
const folderRun = { ...base, runId: '0f0f0f0f', task: '写一个统计单词数的小脚本', target: { kind: 'folder', folder: 'D:\\Notes' }, baseline: { dirty: true, repoRoot: 'C:\\Users\\me\\.dsh\\agent-compare\\ws\\0f0f0f0f' }, acceptance: { source: 'defaults', checks: ['browser'], steps: 0, frozenInstall: false, sha256: 'def' }, conversationContext: undefined }
const folderAnswer = { label: 'A', stage: 'ready', result: 'answer', answer: '## 用一行命令统计\n\n```bash\nwc -w notes.txt\n```\n\n它会输出**单词总数**。也可以分别统计：\n\n| 选项 | 统计内容 |\n|:---|:---|\n| `-w` | 单词 |\n| `-l` | 行数 |\n\n- 中文没有空格分隔，结果按空白切分\n- 多个文件会额外给出合计', timings: done, verdict: { eligible: true, reasons: [], warnings: [] }, checks: [], hasScreenshot: false }
const greetings = [
  ['A', '你好！有什么可以帮你的吗？'],
  ['B', '你好！今天想一起做点什么？\n\n可以是一个还没成形的想法、一段卡住的代码，或者只是聊聊这个项目接下来往哪走。'],
  ['C', '你好。'],
  ['D', '你好呀～ 👋 很高兴见到你！\n\n需要我帮你做点什么吗？写代码、改页面、出主意，都可以直接说～'],
].map(([label, answer]) => ({ label, stage: 'ready', result: 'answer', answer, timings: { preparing: t(9, 8), generating: t(8, 3), sealing: t(3, 2) }, generation: { ended: 'completed' }, verdict: { eligible: true, reasons: [], warnings: [] }, checks: [], hasScreenshot: false, usage: { kind: 'reported', totalTokens: 1280 } }))
const folderFiles = { label: 'B', stage: 'ready', result: 'files', resultFiles: ['README.md', 'count_words.py'], timings: done, verdict: { eligible: true, reasons: [], warnings: [] }, checks: [], hasScreenshot: false }
const strat = { A: { strategy: { id: 'conservative', title: '稳妥 · Conservative' }, actualRoute: { provider: 'deepseek', model: 'deepseek-chat' }, summary: '在现有列表上方加了搜索框、分类按钮和清空按钮，沿用原有样式；手机上筛选区换行。' }, B: { strategy: { id: 'bold', title: '大胆 · Bold' }, actualRoute: { provider: 'deepseek', model: 'deepseek-chat' }, summary: '重做了列表顶部：分类改为可横向滚动的标签，搜索框吸顶。' }, C: { strategy: { id: 'minimal', title: '极简 · Minimal' }, actualRoute: { provider: 'deepseek', model: 'deepseek-chat' }, summary: '只保留搜索框和一个清空链接，分类收进下拉框。' }, D: { strategy: { id: 'vibrant', title: '活力 · Vibrant' }, actualRoute: { provider: 'deepseek', model: 'deepseek-chat' }, summary: '用彩色分类标签和轻微的弹跳反馈，搜索框带动画占位。' } }
// Three and four candidates: C and D are live pages too.
const C = { ...A, label: 'C', previewUrl: 'http://127.0.0.1:4318/c', patchStats: { files: 2, insertions: 31, deletions: 12, binary: 0 }, usage: { kind: 'reported', totalTokens: 39120 } }
const D = { ...A, label: 'D', previewUrl: 'http://127.0.0.1:4318/d', patchStats: { files: 4, insertions: 160, deletions: 20, binary: 0 }, usage: { kind: 'reported', totalTokens: 80211 } }
const synthesisPage = { ...A, label: 'S', previewUrl: 'http://127.0.0.1:4318/s', reply: '单独生成的综合版。' }
// E and F are upstream v4 originals; S can be appended to either five- or six-original runs.
const E = { ...A, label: 'E', previewUrl: 'http://127.0.0.1:4318/e', reply: '第五份原版方案。' }
const F = { ...A, label: 'F', previewUrl: 'http://127.0.0.1:4318/f', reply: '第六份原版方案。' }
const history = [
  { ...base, runId: '11111111', state: 'adopted', choice: { pick: 'A', reasons: ['layout', 'simple'] }, candidates: [] },
  { ...base, runId: '22222222', state: 'abandoned', task: '把设置页改成分组卡片布局，并加上保存成功提示', choice: { pick: 'none' }, candidates: [], createdAt: now - 86400000 },
]
const legacy = [{ runId: '1c1fe140', task: '给商品列表加上搜索框和分类筛选，手机上也要好用', createdAt: now - 2 * 86400000, state: 'revealed', legacy: true }]
const reviewPatch = `diff --git a/src/search.ts b/src/search.ts
--- a/src/search.ts
+++ b/src/search.ts
@@ -1,3 +1,4 @@
 export function matches(name, query) {
-  return name.includes(query)
+  const term = query.trim().toLowerCase()
+  return name.toLowerCase().includes(term)
 }
diff --git a/src/Reset.tsx b/src/Reset.tsx
--- a/src/Reset.tsx
+++ b/src/Reset.tsx
@@ -1,3 +1,3 @@
 export function Reset({ clear }) {
-  return <button>Clear</button>
+  return <button onClick={clear}>Clear</button>
 }`
const states = {
  'faces-waiting': [{ ...base, state:'running', candidates:['queued','preparing','installing','verifying'].map((stage,i) => ({
    label:['A','B','C','D'][i], stage, timings:{ [stage]:t(stage==='verifying'?70:3) },
  })) }],
  'faces-stopped': [{ ...base, state:'judging', candidates:['failed','interrupted','cancelled','stopping'].map((stage,i) => ({
    label:['A','B','C','D'][i], stage, timings:{ [stage]:t(8) },
  })) }],
  start: [],
  history: [],
  blank: [],
  'blank-history': [{ ...base, state: 'judging', candidates: [A, B] }],
  guide: [],
  running: [{ ...base, state: 'running', candidates: [
    { label: 'A', stage: 'verifying', timings: { preparing: t(50, 49), generating: t(49, 12), sealing: t(12, 11), installing: t(11, 6), verifying: t(6) } },
    { label: 'B', stage: 'generating', timings: { preparing: t(50, 49), generating: t(49) }, progress: { steps: 5, lastAction: 'write src\\App.tsx', lastActivityAt: now - 150_000, tokens: 61240 } },
  ] }],
  inline: [{ ...base, state: 'judging', origin: { kind: 'command' }, checksFavoured: 'A', candidates: [A, B] }],
  // Four versions at work in the conversation's own card.
  'inline-running': [{ ...base, state: 'running', origin: { kind: 'command' }, task: '你好', candidates: ['A', 'B', 'C', 'D'].map((label, i) => ({ label, stage: 'generating', timings: { preparing: t(70, 69), generating: t(69) }, progress: { steps: 1 + i, lastAction: i % 2 ? 'read README.md' : undefined, lastActivityAt: now - 1500 } })) }],
  allfailed: [{ ...base, state: 'judging', checksFavoured: 'none', candidates: [
    { label: 'A', stage: 'failed', timings: { preparing: t(1890, 1889), generating: t(1889, 2) }, usage: { kind: 'reported', totalTokens: 233363 }, salvageable: false, generation: { ended: 'budget' }, error: { stage: 'sealing', message: '超出生成时间预算（30 分钟）时还没有改动任何文件。' } },
    { label: 'B', stage: 'failed', timings: { preparing: t(1910, 1909), generating: t(1909, 2) }, usage: { kind: 'reported', totalTokens: 257649 }, salvageable: true, error: { stage: 'generating', message: '超出生成时间预算（30 分钟），已停止这个候选' } },
  ] }],
  failed: [{ ...base, state: 'judging', checksFavoured: 'A', candidates: [A, { label: 'B', stage: 'failed', timings: { preparing: t(60, 59), generating: t(59, 20), sealing: t(20, 19), installing: t(19, 10) }, error: { stage: 'installing', message: '按锁文件 package-lock.json 冻结安装失败。改了依赖就必须同时更新锁文件，AgentCompare 不会换成非冻结安装。\nnpm ERR! `npm ci` can only install packages when your package.json and package-lock.json are in sync.' } }] }],
  'install-failure': [{ ...base, state: 'judging', candidates: [{ label: 'A', stage: 'failed', timings: { generating: t(70, 20), installing: t(20, 10) }, install: previousVerification.install, error: { stage: 'installing', message: networkFailure.summary }, canRetryVerification: true, usage: { kind: 'unknown', reason: 'not reported' } }, B] }],
  retrying: [{ ...base, state: 'running', candidates: [{ label: 'A', stage: 'installing', timings: { generating: t(86400, 86360), installing: t(5) }, verificationHistory: [previousVerification], usage: { kind: 'unknown', reason: 'not reported' } }, B] }],
  judging: [{ ...base, state: 'judging', checksFavoured: 'A', candidates: [A, B] }],
  foreign: [{ ...base, state: 'judging', control: { allowed: false, retryable: true, reason: '另一个宿主正在管理这次比较。此处可查看结果；需要选择、停止、采用或清理时，请回到原窗口，或等它关闭后重试。' }, candidates: [A, B] }],
  'old-owner': [{ ...base, state: 'running', control: { allowed: false, reason: '这条旧记录没有宿主归属凭据，当前仅可查看。请先关闭旧版本实例并保留原始记录。' }, candidates: [{ label: 'A', stage: 'generating', timings: { generating: t(60) } }, { ...B, previewUrl: undefined, canReopenPreview: true }] }],
  unverified: [{ ...base, state: 'judging', candidates: [{ ...A, checks: [{ name: 'build', outcome: 'passed', durationMs: 1000 }, { name: 'browser', outcome: 'skipped', durationMs: 0, reason: 'no browser' }], verdict: { eligible: true, reasons: [], warnings: ['页面检查未运行'] } }, B] }],
  revealed: [{ ...base, state: 'revealed', checksFavoured: 'A', choice: { pick: 'B' }, revealedAt: now, candidates: [{ ...A, ...strat.A, touchedFiles: ['src/App.tsx','src/styles.css'] }, { ...B, ...strat.B }] }],
  'review-example': [{ ...base, state: 'revealed', choice: { pick: 'A' }, revealedAt: now,
    candidates: [{ ...A, ...strat.A, patchStats: { files: 2, insertions: 3, deletions: 2, binary: 0 }, touchedFiles: ['src/search.ts', 'src/Reset.tsx'] }, { ...B, ...strat.B }] }],
  partial: [{ ...base, state: 'revealed', choice: { pick: 'A' }, revealedAt: now, candidates: [{ ...A, ...strat.A, usage: { kind: 'reported', inputTokens: 10, outputTokens: 2, cacheReadTokens: 100, cacheWriteTokens: 50 } }, { ...B, ...strat.B, usage: { kind: 'unknown', reason: 'provider omitted usage' } }] }],
  blocked: [{ ...base, state: 'revealed', checksFavoured: 'A', choice: { pick: 'A' }, revealedAt: now, adoption: { state: 'blocked', mode: 'worktree', rehearsed: true, message: '把这一版接到你当前的项目上预演后，验收没有通过：test 未通过。尚未写入任何文件。', rehearsalChecks: [{ name: 'typecheck', outcome: 'passed', durationMs: 1 }, { name: 'test', outcome: 'failed', durationMs: 1 }, { name: 'build', outcome: 'passed', durationMs: 1 }] }, candidates: [{ ...A, ...strat.A }, { ...B, ...strat.B }] }],
  adopted: [{ ...base, conversationMemory: 'synced', state: 'adopted', checksFavoured: 'A', choice: { pick: 'A' }, revealedAt: now, adoption: { state: 'adopted', mode: 'worktree', rehearsed: true, retainedDirectory: 'D:/Projects/demo-shop/.agent-compare-transfer-1234567890abcdef1234567890abcdef', message: '已写入 2 个文件，项目现在与预演通过的版本完全一致；未提交，index 和 HEAD 未改动' }, candidates: [{ ...A, ...strat.A, previewUrl: undefined }, { ...B, ...strat.B, previewUrl: undefined }] }],
  retained: [{ ...base, state: 'adopted', choice: { pick: 'A' }, revealedAt: now, adoption: { state: 'adopted', mode: 'worktree', message: '已采用；截图为验收时保存的静态记录' }, candidates: [A, B].map(c => ({ ...c, ...strat[c.label], previewUrl: undefined, hasScreenshot: true, hasMobileScreenshot: true })) }],
  'reverted-history': [{ ...base, state: 'revealed', checksFavoured: 'tie', choice: { pick: 'A' }, revealedAt: now, adoption: { state: 'reverted', mode: 'worktree', retainedDirectory: 'D:/Projects/demo-shop/.agent-compare-transfer-1234567890abcdef1234567890abcdef', message: '已撤销，原有文件已恢复；比较记录与候选成果继续保留。' }, candidates: [A, B].map(c => ({ ...c, ...strat[c.label], previewUrl: undefined, hasScreenshot: true, hasMobileScreenshot: true })) }],
  'mixed-preview': [{ ...base, state: 'revealed', choice: { pick: 'A' }, revealedAt: now, candidates: [{ ...A, ...strat.A }, { ...B, ...strat.B, previewUrl: undefined, hasScreenshot: true, hasMobileScreenshot: true, canReopenPreview: true }] }],
  'interrupted-peer': [{ ...base, state: 'judging', candidates: [A, { ...B, stage: 'interrupted', previewUrl: undefined, error: { stage: 'generating', message: '宿主在这一步进行时停止了' }, salvageable: true }] }],
  cleanup: [{ ...base, state: 'adopted', choice: { pick: 'A' }, revealedAt: now, adoption: { state: 'adopted', mode: 'worktree', message: '已采用' }, leftovers: ['候选 A 预览未停止：resource is busy'], candidates: [{ ...A, ...strat.A }, { ...B, ...strat.B }] }],
  recovery: [{ ...base, state: 'recovery', checksFavoured: 'A', choice: { pick: 'A' }, revealedAt: now, adoption: { state: 'needs-recovery', mode: 'worktree', message: '写入过程中宿主停止了。可以恢复到采用前，或保留当前文件。', attention: ['src/App.tsx'] }, candidates: [{ ...A, ...strat.A, previewUrl: undefined }, { ...B, ...strat.B, previewUrl: undefined }] }],
  // A folder outside Git: one version answered, the other wrote files with no page.
  four: [{ ...base, runId: '4a4a4a4a', state: 'judging', candidates: [A, B, C, D] }],
  synthesis: [{ ...base, state: 'judging', canSynthesize: true, candidates: [A, B, C, D] }],
  'synthesis-selected': [{ ...base, state: 'revealed', revealedAt: now, choice: { pick: 'A', reasons: ['layout'] }, canSynthesize: true, candidates: [A, B].map(c => ({ ...c, ...strat[c.label] })) }],
  'synthesis-unavailable': [{ ...base, state: 'judging', canSynthesize: false, candidates: [A, { ...B, stage: 'interrupted', previewUrl: undefined }] }],
  'synthesis-five': [{ ...base, state: 'judging', canSynthesize: false, candidates: [A, B, C, D, synthesisPage] }],
  'synthesis-six': [{ ...base, state: 'judging', canSynthesize: false, candidates: [A, B, C, D, E, synthesisPage] }],
  'synthesis-seven': [{ ...base, state: 'judging', canSynthesize: false, candidates: [A, B, C, D, E, F, synthesisPage] }],
  'folder-synthesis': [{ ...folderRun, state: 'revealed', choice: { pick: 'S' }, revealedAt: now, canSynthesize: false, candidates: [folderAnswer, folderFiles, { ...folderFiles, label: 'S' }] }],
  'four-open': [{ ...base, runId: '4b4b4b4b', blind: false, state: 'judging', candidates: [A, B, C, D].map(c => ({ ...c, ...strat[c.label] })) }],
  'three-revealed': [{ ...base, runId: '3c3c3c3c', state: 'revealed', checksFavoured: 'C', choice: { pick: 'C' }, revealedAt: now, candidates: [A, B, C].map(c => ({ ...c, ...strat[c.label] })) }],
  folder: [{ ...folderRun, state: 'judging', candidates: [folderAnswer, folderFiles] }],
  // One version still working while the others wrote a page whose preview could not start: each shows its reply.
  'folder-files-running': [{ ...folderRun, state: 'running', task: '做一个最简单的网页', candidates: [
    { label: 'A', stage: 'generating', timings: { preparing: t(130, 129), generating: t(129) }, progress: { steps: 3, lastAction: 'write index.html', lastActivityAt: now - 2000 } },
    ...['B', 'C', 'D'].map(label => ({ ...folderFiles, label, resultFiles: ['index.html'], previewNote: '页面服务没有启动：预览服务在响应前退出', reply: `做好了：只生成 **1 个文件**，没有依赖，双击 [index.html](<index.html>) 就能打开。（${label}）` })),
  ] }],
  'folder-answer': [{ ...folderRun, state: 'revealed', choice: { pick: 'A' }, revealedAt: now, candidates: [{ ...folderAnswer, ...strat.A }, { ...folderFiles, ...strat.B }] }],
  // A greeting sent inside a project that can be built: four replies, nothing built.
  reading: [{ ...base, runId: '9e9e9ef0', task: '分别解释每个步骤', conversationContext: undefined, state: 'judging', candidates: greetings.slice(0,2).map(c => ({...c, answer: Array.from({length:36}, (_, i) => (i+1) + '. ' + c.answer).join('\n\n')})) }],
  'project-answers': [{ ...base, runId: '9e9e9e9e', task: '你好', conversationContext: undefined, state: 'judging', candidates: greetings }],
  'project-answers-revealed': [{ ...base, runId: '9f9f9f9f', task: '你好', conversationContext: undefined, state: 'revealed', choice: { pick: 'D', reasons: ['wording'] }, revealedAt: now, candidates: greetings.map(c => ({ ...c, ...strat[c.label], summary: undefined })) }],
  // One version replied and the other changed the project.
  'project-mixed': [{ ...base, runId: '9d9d9d9d', task: '这个列表为什么没有搜索？能加一个吗', state: 'judging', checksFavoured: 'B', candidates: [{ ...greetings[0], answer: '列表目前只渲染全部商品，没有过滤状态。\n\n要加搜索，需要三处改动：\n\n1. 一个受控输入框保存关键词\n2. 渲染前按名称过滤\n3. 关键词为空时显示全部\n\n需要我直接改的话，再发一次并说明要改即可。' }, { ...A, label: 'B', previewUrl: 'http://127.0.0.1:4318/b' }] }],
  'folder-start': [],
  'undo-recovery': [{ ...base, state: 'recovery', choice: { pick: 'A' }, adoption: { state: 'needs-recovery', mode: 'worktree', transferDirection: 'undo', retainedDirectory: 'D:/Projects/demo-shop/.agent-compare-transfer-1234567890abcdef1234567890abcdef', message: '撤销过程中宿主停止了。可以回退未完成的撤销，或保留当前文件。' }, candidates: [{ ...A, ...strat.A, previewUrl: undefined }, { ...B, ...strat.B, previewUrl: undefined }] }],
}

const retainedHistory = state => state === 'history-many'
  ? Array.from({ length: 71 }, (_, i) => ({ ...base, runId: (0x30000000 + i).toString(16), sessionId: i % 2 ? 's2' : 's1', task: `归档任务 ${i}`, createdAt: now - i * 60000, state: 'judging', candidates: [A, B] }))
  : history.map((record, i) => ({ ...record, createdAt: record.createdAt - 60000, sessionId: state === 'blank' || state === 'blank-history' ? 's2' : i ? 's1' : 's2' }))
const page = (state, theme, error) => `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>AgentCompare client harness</title>
<style>body{margin:0;font:14px system-ui,'Microsoft YaHei',sans-serif;background:${theme === 'dark' ? '#111317' : '#f5f6f8'};color:${theme === 'dark' ? '#eceef2' : '#111'};height:100vh}
.titlebar{height:40px;display:flex;align-items:center;padding:0 18px;font-size:12px;color:#707784;border-bottom:1px solid #8883}
.header{display:flex;align-items:center;justify-content:space-between;padding:12px 20px;border-bottom:1px solid #8883}.harness-main{height:calc(100vh - 90px);overflow:auto;display:flex;flex-direction:column}.harness-chat{width:100%;max-width:1120px;margin:0 auto;flex:1;padding:16px 20px;box-sizing:border-box}.harness-composer{position:sticky;bottom:0;max-width:1080px;width:calc(100% - 32px);margin:0 auto;padding:8px 0 16px;background:${theme === 'dark' ? '#111317' : '#f5f6f8'}}
.harness-input{border:1px solid #8886;border-radius:12px;padding:12px;background:${theme === 'dark' ? '#1b1d22' : '#fff'}}.harness-input textarea{width:100%;box-sizing:border-box;resize:vertical;min-height:70px;background:transparent;color:inherit;border:0;font:inherit;line-height:1.7;outline-offset:3px}.harness-tools{display:flex;align-items:center;justify-content:space-between}.harness-send{background:#4056d9;color:white;border:0;padding:8px 18px;border-radius:8px;cursor:pointer}.harness-label{font-size:12px;color:${theme === 'dark' ? '#b4b9c3' : '#596475'}}
${theme === 'dark' ? ':root{--dsw-alias-bg-base:#1b1d22;--dsw-alias-bg-layer-1:#22252b;--dsw-alias-bg-layer-2:#2a2e35;--dsw-alias-label-primary:#eceef2;--dsw-alias-label-secondary:#b4b9c3;--dsw-alias-label-tertiary:#9ca3af;--dsw-alias-border-l2:rgba(255,255,255,.09);--dsw-alias-border-l3:rgba(255,255,255,.15);--dsw-alias-interactive-bg-hover:rgba(255,255,255,.06);--dsw-alias-bg-mask-1:rgba(0,0,0,.5)}' : ''}</style>
<script src="/vendor/react-runtime.js"></script></head><body>
<div class="titlebar">Client harness · sample data</div><header class="header"><b>Conversation</b><span id="btn"></span><span data-conversation-header-corner style="position:fixed;right:12px;top:5px;width:28px;height:28px"><button aria-label="宿主侧栏" style="width:28px;height:28px" onclick="window.__cornerClicks=(window.__cornerClicks??0)+1">☰</button></span></header><div id="hero-options"></div>
<style>#host-settings{position:fixed;z-index:900;left:50%;top:50%;transform:translate(-50%,-50%);width:min(824px,calc(100vw - 48px));height:min(800px,calc(100vh - 48px));overflow:auto;background:var(--dsw-alias-bg-base,#f7f8fa);color:var(--dsw-alias-label-primary,#111);border:1px solid var(--dsw-alias-settings-card-stroke,#8883);border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.22);box-sizing:border-box;padding:24px}#host-settings[hidden]{display:none}</style>
<main class="harness-main"><div id="chat" class="harness-chat"></div><div class="harness-composer"><div id="settings"></div><div class="harness-input"><label for="draft" class="harness-label">需求</label><textarea id="draft" aria-label="需求"></textarea><div class="harness-tools"><div id="mode"></div><button class="harness-send" id="send">发送</button></div><p id="notice" role="status"></p></div></div></main><div id="host-settings" aria-label="Settings preview" hidden><div id="ac-settings-host"></div></div><div id="overlay"></div>
<script>
window.__harnessErrors = [];
window.addEventListener('error', event => window.__harnessErrors.push(event.message));
window.addEventListener('unhandledrejection', event => window.__harnessErrors.push(String(event.reason?.message ?? event.reason)));
const runs = ${JSON.stringify((states[state] ?? []).map(record => ({ ...record, sessionId: 's1' })))};
const history = ${JSON.stringify(retainedHistory(state))}, legacy = ${JSON.stringify(state === 'history-damaged' ? [...legacy, { runId: '33333333', task: '读取中断的比较记录', createdAt: 0, state: 'unavailable', legacy: true, unavailable: true, reason: 'JSON 内容不完整或格式错误' }] : legacy)};
const templateRun = ${JSON.stringify({ ...base, state: 'judging', candidates: [A, B] })};
const models = [{ provider:'deepseek', providerName:'DeepSeek', id:'deepseek-chat', name:'DeepSeek V3' }, { provider:'deepseek', providerName:'DeepSeek', id:'deepseek-reasoner', name:'DeepSeek R1' }];
window.__requests = []; window.__commands = []; window.__edits = []; window.__commandAcks = [];
window.__getPlans = []; window.__runSnapshot = () => structuredClone(runs[0]); window.__insertRun = run => runs.unshift(run);
window.__sessionPlans = [];
window.__actionPlans = [];
window.__shotPlans = []; window.__shotFailedOnce = false;
const realFetch = window.fetch;
const contextEntries = [
  {id:3,role:'user',text:'商品页想做得年轻一点，用紫色和青柠色。',chars:18},
  {id:5,role:'assistant',text:'好的，我会把主色换成紫色，按钮用渐变，强调色用青柠。',chars:26},
  {id:8,role:'note',text:'[AgentCompare run 11111111] Candidate A is now in the target repository\\'s working tree, uncommitted.',chars:96},
  {id:11,role:'user',text:'搜索框要在手机上也好用，清空按钮放在右侧。',chars:21},
  {id:12,role:'assistant',text:'明白，手机上搜索框占满一行，清空按钮放在输入框右侧。',chars:25},
].map(entry => ({ ...entry, digest: entry.id.toString(16).padStart(64,'0') }));
window.__replaceContextEntry = (id, next) => Object.assign(contextEntries.find(entry => entry.id === id), next);
function contextPreview(body) {
  const mode = body.mode ?? 'recent';
  if (mode === 'none') return null;
  const chosen = mode === 'selected' ? contextEntries.filter(entry => (body.ids ?? []).includes(entry.id)) : contextEntries.slice(-Math.min(contextEntries.length, (body.turns ?? 3) * 2));
  if (!chosen.length) return null;
  const text = chosen.map(entry => '[' + entry.role + ']\\n' + entry.text).join('\\n\\n');
  return {mode,messages:chosen.length,chars:text.length,truncated:false,sha256:'b'.repeat(64),text};
}
function sampleTrace(run, label, summary) {
  const full = sampleFullTrace(run, label);
  return summary === true ? {...full, items: full.items.slice(-3)} : full;
}
function sampleFullTrace(run, label) {
  const c = run && run.candidates.find(x => x.label === label);
  if (!c || c.stage === 'queued' || c.stage === 'preparing') return {items:[],steps:0,tools:0,thinking:0,truncated:false,done:false,updatedAt:0};
  const live = c.stage === 'generating';
  const answer = c.result === 'answer';
  const items = answer ? [
    {kind:'thinking',at:400,ms:2200,text:'用户只是打了个招呼，不需要改动项目。按我的风格回一句话就好。'},
  ] : [
    {kind:'thinking',at:300,ms:3100,text:'先看看项目结构：商品列表在 src/App.tsx，样式在 src/styles.css。需求是搜索框、分类筛选和清空按钮，手机上也要好用。'},
    {kind:'tool',at:3400,ms:180,name:'glob',target:'src/**/*',input:'{ "pattern": "src/**/*" }',output:'src/App.tsx'+String.fromCharCode(10)+'src/main.tsx'+String.fromCharCode(10)+'src/products.ts'+String.fromCharCode(10)+'src/styles.css',status:'done'},
    {kind:'tool',at:3700,ms:90,name:'read',target:'src/App.tsx',input:'{ "file_path": "src/App.tsx" }',output:'export default function App() {'+String.fromCharCode(10)+'  return <ProductList items={products} />'+String.fromCharCode(10)+'}',status:'done'},
    {kind:'thinking',at:9800,ms:5600,text:'搜索要不区分大小写，可以先把关键词和商品名都转成小写再比较；分类和搜索要能组合，所以两个条件同时过滤。'},
    {kind:'tool',at:15500,ms:240,name:'edit',target:'src/App.tsx',input:'- <ProductList items={products} />'+String.fromCharCode(10)+'+ <SearchBar value={query} onChange={setQuery} />',output:'Edited src/App.tsx',status:'done'},
    {kind:'text',at:16000,text:'搜索和分类已经接上，接下来跑一次类型检查。'},
    {kind:'tool',at:16200,ms:live?undefined:8200,name:'pwsh',target:'npm run typecheck',input:'npm run typecheck',output:live?undefined:'> tsc --noEmit',status:live?'running':'done'},
  ];
  return {items,steps:live?6:answer?1:7,tools:items.filter(i=>i.kind==='tool').length,thinking:items.filter(i=>i.kind==='thinking').length,truncated:false,done:!live,updatedAt:Date.now(),masked:run.blind!==false&&!['revealed','adopting','adopted','recovery'].includes(run.state)};
}
function listHistory(body) {
  const scope = body.scope ?? (body.sessionId ? 'session' : 'all');
  const query = (body.search ?? '').trim();
  const folded = value => value.normalize('NFKC').toLowerCase();
  let rows = [...runs,...history,...legacy].filter(record => {
    if (scope !== 'all' && record.sessionId !== body.sessionId) return false;
    const root = (record.target ? record.target.folder : record.baseline?.repoRoot) ?? '';
    const directory = root.split(String.fromCharCode(92)).join('/');
    const project = !record.target && record.baseline?.projectPath ? [directory.replace(/\\/$/, ''), record.baseline.projectPath].join('/') : directory;
    return [record.task,record.runId].some(value => folded(value).includes(folded(query))) || folded(project).includes(folded(query).split(String.fromCharCode(92)).join('/'));
  }).sort((a,b) => b.createdAt-a.createdAt || b.runId.localeCompare(a.runId));
  const unavailable=rows.filter(record=>record.unavailable).length;
  if(body.onlyUnavailable)rows=rows.filter(record=>record.unavailable);
  const offset = Math.min(body.offset ?? 0,Math.floor(Math.max(0,rows.length-1)/30)*30), selected = rows.slice(offset,offset+30);
  return {runs:selected.filter(record=>!record.legacy),legacy:selected.filter(record=>record.legacy),isolation:'own-root',...${JSON.stringify(state === 'history-old')}?{}:{history:{version:1,scope,query,total:rows.length,offset,limit:30,hasNext:offset+30<rows.length,onlyUnavailable:body.onlyUnavailable===true,unavailable}}};
}
window.fetch = async (url, init) => {
  const m = String(url).match(/agent-compare\\/api\\/(\\w+)/);
  if (!m) return realFetch(url, init);
  const body = JSON.parse(init.body ?? '{}'); window.__requests.push({ method:m[1], body });
  const sessionPlan = window.__sessionPlans.findIndex(plan => plan.method === m[1] && plan.sessionId === body.sessionId);
  if (sessionPlan >= 0) {
    const plan = window.__sessionPlans.splice(sessionPlan, 1)[0];
    const snapshot = JSON.stringify(plan.error ? {ok:false,error:plan.error} : {ok:true,value:plan.value ?? (m[1] === 'list' ? listHistory(body) : m[1] === 'latest' ? listHistory(body).runs[0] ?? null : null)});
    if (plan.hold) await new Promise(resolve=>{window.__resumePlannedResponse=()=>{delete window.__resumePlannedResponse;resolve()}});
    if (plan.delayMs) await new Promise(resolve=>setTimeout(resolve,plan.delayMs));
    return new Response(snapshot,{status:plan.error?503:200,headers:{'content-type':'application/json'}});
  }
  if (m[1] === 'version') return new Response(JSON.stringify(${JSON.stringify(error)}==='old-backend'?{ok:false,error:'unknown method version'}:{ok:true,value:{pluginVersion:${JSON.stringify(error)}==='stale-backend'?'3.0.0':${JSON.stringify(error)}==='previous-backend'?'3.3.1':${JSON.stringify(packageVersion)}}}),{status:${JSON.stringify(error)}==='old-backend'?404:200,headers:{'content-type':'application/json'}});
  if (m[1] === ${JSON.stringify(error)}) return new Response(JSON.stringify({ok:false,error:'请求失败，请重试'}),{status:503});
  if (m[1] === 'setup' && ${JSON.stringify(error === 'setup-malformed')}) return Response.json({ok:true,value:{current:undefined}});
  if (m[1] === 'models' && ${JSON.stringify(error === 'models-malformed')}) return Response.json({ok:true,value:{models:[null]}});
  if (m[1] === 'setup' && ${JSON.stringify(error === 'setup-slow')}) await new Promise(resolve=>setTimeout(resolve,5000));
  if (m[1] === 'shot') {
    const plan = window.__shotPlans.shift() ?? {};
    if (${JSON.stringify(error)} === 'shot-once' && !window.__shotFailedOnce) {window.__shotFailedOnce=true;return new Response(JSON.stringify({ok:false,error:'截图请求暂不可用'}),{status:503})}
    const canvas=document.createElement('canvas');canvas.width=body.mobile?390:1280;canvas.height=body.mobile?844:900;
    const context=canvas.getContext('2d');context.fillStyle='#edf2fa';context.fillRect(0,0,canvas.width,canvas.height);context.fillStyle='#173b62';context.font='24px sans-serif';context.fillText('Sample screenshot '+body.label,20,48);context.strokeRect(1,1,canvas.width-2,canvas.height-2);
    const dataUrl=plan.broken?'data:image/png;base64,AA==':canvas.toDataURL('image/png');
    const delay=plan.delayMs??(${JSON.stringify(error)}==='shot-slow'&&!body.mobile?1200:0);if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
    return new Response(JSON.stringify({ok:true,value:{dataUrl}}),{headers:{'content-type':'application/json'}});
  }
  if (m[1] === 'preferences') {
    if (${JSON.stringify(error)} === 'preferences-missing-value' && body.value === undefined) return Response.json({ ok: true });
    if (${JSON.stringify(error)} === 'preferences-pending' && body.value === undefined) await new Promise(resolve => { window.__releasePreferences=resolve });
    return realFetch('/harness/preferences',init);
  }
  if (m[1] === 'contextPreview' && window.__holdContextPreview) await new Promise(resolve=>{window.__resumeContextPreview=()=>{window.__holdContextPreview=false;delete window.__resumeContextPreview;resolve()}});
  if (m[1] === 'list' && window.__holdHistorySearch && body.search === window.__holdHistorySearch) {
    await new Promise(resolve => { window.__resumeHistorySearch = resolve });
    window.__holdHistorySearch = null;
    window.__resumeHistorySearch = null;
  }
  if (m[1] === 'installNode') { window.__nodeStart = Date.now(); await new Promise(resolve => setTimeout(resolve, 2500)); window.__nodeInstalled = true; return Response.json({ ok: true, value: { version: '24.23.0' } }) }
  const runtimeMissing = ${JSON.stringify(error === 'runtime-missing')} && !window.__nodeInstalled;
  if (m[1].startsWith('storage')) {
    const mock = window.__storageMock ||= {
      rev: 1, scans: 0, lastScan: null,
      settings: { root: 'D:/AgentCompareData/copy-root', configuredRoot: 'D:/AgentCompareData/copy-root', home: 'C:/Users/demo/.dsh/agent-compare', retentionDays: 90, revision: 'storage-1', restartRequired: false, fallback: false },
      items: [
        { runId: 'aa11bb22', task: '导出报表布局', state: 'revealed', ageDays: 120, bytes: 5242880, copyBytes: 4194304, cacheBytes: 1048576, labels: ['A', 'B'], token: 'a'.repeat(64) },
        { runId: 'cc33dd44', task: '缓存回收', state: 'revealed', ageDays: 100, bytes: 2048, copyBytes: 0, cacheBytes: 2048, labels: [], token: 'b'.repeat(64) },
      ],
      deferred: [{ runId: 'ee55ff66', task: '仍在使用的比较', state: 'running', ageDays: 95, reason: '比较仍在运行' }],
    };
    const scan = () => ({ version: 1, id: 'storage-scan-' + (++mock.scans), scannedAt: Date.now(), retentionDays: mock.settings.retentionDays, items: mock.items, deferred: mock.deferred, bytes: mock.items.reduce((sum, item) => sum + item.bytes, 0) });
    if (m[1] === 'storageStatus') return Response.json({ ok: true, value: { settings: mock.settings, lastScan: mock.lastScan } });
    if (m[1] === 'storageScan') { mock.lastScan = scan(); return Response.json({ ok: true, value: { settings: mock.settings, scan: mock.lastScan } }); }
    if (m[1] === 'storageSave') {
      if (body.revision !== mock.settings.revision) return Response.json({ ok: false, error: '副本设置已变化，请重新打开设置。' }, { status: 409 });
      const settings = { ...mock.settings, revision: 'storage-' + (++mock.rev) };
      if (body.retentionDays !== undefined) settings.retentionDays = body.retentionDays;
      if (body.root !== undefined) { settings.configuredRoot = body.root; settings.restartRequired = body.root !== settings.root; }
      mock.settings = settings;
      return Response.json({ ok: true, value: { settings } });
    }
    if (m[1] === 'storageCleanup') {
      const cleaned = [], failed = [];
      for (const wanted of body.items ?? []) {
        const found = mock.items.find(item => item.runId === wanted.runId);
        if (!found || found.token !== wanted.token) { failed.push({ runId: wanted.runId, error: '清单或副本已变化，尚未删除这一项。请重新扫描后确认。' }); continue; }
        if (wanted.runId === 'cc33dd44') { failed.push({ runId: wanted.runId, error: '缓存目录在确认后发生变化，已跳过删除。' }); mock.items = mock.items.map(item => item.runId === wanted.runId ? { ...item, token: 'c'.repeat(64) } : item); continue; }
        mock.items = mock.items.filter(item => item.runId !== wanted.runId); cleaned.push({ runId: wanted.runId, ok: true, bytes: found.bytes });
      }
      mock.lastScan = scan();
      return Response.json({ ok: true, value: { cleaned, failed, scan: mock.lastScan } });
    }
  }
  let value = m[1] === 'latest' ? listHistory(body).runs[0] ?? null
    : m[1] === 'list' ? listHistory(body)
    : m[1] === 'candidateFile' ? {path:body.path,size:42,binary:false,text:'# '+body.path+'\\nprint(len(open("notes.txt").read().split()))\\n',truncated:false}
    : m[1] === 'enableGit' ? (body.check ? {ok:true,folder:'D:/Notes',files:12,bytes:34567} : (window.__gitEnabled=true, {path:'D:/Notes',supported:true,workspace:'repository',profile:'static'}))
    : m[1] === 'setup' && ${JSON.stringify(state.startsWith('folder'))} ? {projectProcess:{platform:'win32',windowsCompatControl:true},current:{provider:'deepseek',model:'deepseek-chat'},project:window.__gitEnabled?{path:'D:/Notes',supported:true,workspace:'repository',profile:'static'}:{path:'D:/Notes',supported:true,workspace:'folder',canEnableGit:true},dshVersion:'0.2.2-rc.1',capabilities:{ok:true,missing:[],warnings:[]},generationMinutes:30}
    : m[1] === 'setup' ? {tokenBudgetSupported:true,projectProcess:{platform:'win32',windowsCompatControl:true},current:{provider:'deepseek',model:'deepseek-chat'},project:{path:${JSON.stringify(error === 'long-project-path' ? 'D:/Design teams/Customer workspace/Mobile storefront/Seasonal publications/Product illustrations/Archived reviews/Autumn collection/Reusable components/Mobile search prototype/Spring catalog' : 'D:/Projects/demo-shop')},supported:${JSON.stringify(error !== 'unsupported')}&&!runtimeMissing,...(${JSON.stringify(error === 'runtime-missing')}?{profile:'vite',...(runtimeMissing?{runtimeInstall:{version:'24.23.0',path:'C:/Users/demo/.dsh/agent-compare/node/24.23.0'}}:{runtimeVersion:'24.23.0'})}:{}),reason:${JSON.stringify(error === 'unsupported' ? '当前项目不是 Vite 项目。' : undefined)},warning:${JSON.stringify(error === 'manager-warning' ? 'Yarn PnP 与 TypeScript 7 组合仍有限制，失败检查不会被跳过。' : undefined)}},dshVersion:'0.2.2-rc.1',capabilities:{ok:${JSON.stringify(error !== 'host-capabilities')},missing:${JSON.stringify(error === 'host-capabilities' ? ['sandbox.confine'] : [])},warnings:[]},generationMinutes:30}
    : m[1] === 'nodeInstallProgress' ? {received:Math.min(37837704,(Date.now()-(window.__nodeStart??Date.now()))*15000),total:37837704}
    : m[1] === 'models' ? {current:{provider:'deepseek',model:'deepseek-chat'},models}
    : m[1] === 'preflight' ? {ok:true,reasons:[],rehearsal:true,...(${JSON.stringify(error)}==='old-apply-host'?{}:{protectedWorktreeApply:true})}
    : m[1] === 'copyCleanupPlan' ? {version:1,runId:body.runId,rev:runs.find(r=>r.runId===body.runId)?.rev??0,state:'revealed',allowed:true,reasons:[],bytes:15728640,token:'a'.repeat(64),otherSession:${JSON.stringify(error==='other-session-cleanup')},resources:[{label:'A',path:'D:/Comparisons/0a1b2c3d/A',bytes:7340032,files:100,links:0,stopsPreview:true},{label:'B',path:'D:/Comparisons/0a1b2c3d/B',bytes:8388608,files:120,links:2,stopsPreview:true}]}
    : m[1] === 'patch' && ${JSON.stringify(state === 'review-example')} ? {text:${JSON.stringify(reviewPatch)},sha256:${JSON.stringify(createHash('sha256').update(reviewPatch).digest('hex'))},truncated:false}
    : m[1] === 'patch' ? {text:'diff --git a/src/App.tsx b/src/App.tsx\\n+<button>Clear</button>',sha256:'a'.repeat(64),truncated:false}
    : m[1] === 'trace' ? sampleTrace(runs.find(r=>r.runId===body.runId) ?? history.find(r=>r.runId===body.runId), body.label, body.summary)
    : m[1] === 'contextEntries' ? {entries:contextEntries,limits:{messageChars:2000,totalChars:12000}}
    : m[1] === 'contextPreview' ? contextPreview(body)
    : m[1] === 'styleStats' ? {comparisons:8,styles:[{id:'bold',title:'大胆 · Bold',picked:5,offered:8},{id:'minimal',title:'极简 · Minimal',picked:2,offered:4},{id:'conservative',title:'稳妥 · Conservative',picked:1,offered:8}]}
    : runs.find(r=>r.runId===body.runId) ?? history.find(r=>r.runId===body.runId) ?? runs[0] ?? null;
  const selected = runs.findIndex(r=>r.runId===body.runId);
  if (m[1] === 'synthesize' && selected >= 0 && !window.__actionPlans.find(plan=>plan.method==='synthesize')?.error) {
    const before=runs[selected], originals=before.candidates;
    runs[selected]={...before,rev:before.rev+1,state:'running',canSynthesize:false,candidates:[...originals,{label:'S',stage:'queued',timings:{}}]};value=runs[selected];
    window.__finishSynthesis=(stage='ready')=>{const live=runs[selected];runs[selected]={...live,rev:live.rev+1,state:before.state,candidates:[...originals,stage==='ready'?${JSON.stringify(synthesisPage)}:{label:'S',stage,timings:{},error:{stage:'generating',message:'综合未完成'}}]}};
  }
  if (m[1] === 'cancel' && body.label === 'S' && selected >= 0 && window.__finishSynthesis) {window.__finishSynthesis('cancelled');value=runs[selected];}
  if (m[1] === 'choose' && selected >= 0 && !window.__actionPlans.find(plan=>plan.method==='choose')?.error) { runs[selected] = {...runs[selected],rev:(runs[selected].rev??0)+1,state:'revealed',choice:{pick:body.pick},candidates:runs[selected].candidates.map(c=>({...c,...${JSON.stringify(strat)}[c.label]}))}; value=runs[selected]; }
  if (m[1] === 'adopt' && selected >= 0 && !window.__actionPlans.find(plan=>plan.method==='adopt')?.error) { const rehearsal=window.__actionPlans.find(plan=>plan.method==='adopt')?.rehearsal; runs[selected] = {...runs[selected],rev:(runs[selected].rev??0)+1,state:rehearsal?'adopting':'adopted',control:rehearsal?{allowed:true,canCancelAdoption:true,adoptionCancellationRequested:false}:runs[selected].control,adoption:{state:rehearsal?'rehearsing':'adopted',mode:body.mode,message:rehearsal?'正在预演':'已采用',...(body.mode==='folder'?{exportPath:'D:\\\\Notes\\\\写一个统计单词数的小脚本-0f0f0f0f',writtenPaths:['README.md','count_words.py']}:{})}}; value=runs[selected]; }
  if (m[1] === 'cancelAdoption' && selected >= 0 && !window.__actionPlans.find(plan=>plan.method==='cancelAdoption')?.error) {runs[selected]={...runs[selected],rev:(runs[selected].rev??0)+1,state:'revealed',control:{allowed:true},adoption:{state:'blocked',mode:'worktree',message:'已停止采用预演，候选成果仍保留。尚未写入任何文件。'}};value=runs[selected];}
  if (m[1] === 'retryVerification' && selected >= 0 && !window.__actionPlans.find(plan=>plan.method===m[1])?.error) {
    runs[selected]={...runs[selected],rev:(runs[selected].rev??0)+1,state:'judging',candidates:runs[selected].candidates.map(c=>c.label===body.label?{...c,...${JSON.stringify({ A, B })}[c.label],usage:c.usage,install:{argv:['npm','ci'],frozen:true,durationMs:1000,outcome:'passed'},error:undefined,canRetryVerification:false,verificationHistory:[...(c.verificationHistory??[]),{recordedAt:Date.now(),durationMs:10000,install:c.install,error:c.error}]}:c)};
    value=runs[selected];
  }
  if (m[1] === 'explain' && selected >= 0) { const {reasons:_r,note:_n,...pick}=runs[selected].choice??{}; runs[selected]={...runs[selected],rev:(runs[selected].rev??0)+1,choice:{...pick,...(body.reasons?.length?{reasons:body.reasons}:{}),...(body.note?{note:body.note}:{})}}; value=runs[selected]; }
  if (m[1] === 'cleanup' && selected >= 0) { runs[selected] = {...runs[selected],leftovers:undefined}; value=runs[selected]; }
  if (m[1] === 'releaseCopies' && selected >= 0 && !window.__actionPlans.find(plan=>plan.method===m[1])?.error) {runs[selected]={...runs[selected],rev:(runs[selected].rev??0)+1,copiesReleasedAt:Date.now(),leftovers:undefined,candidates:runs[selected].candidates.map(c=>({...c,previewUrl:undefined,hasScreenshot:true,canReopenPreview:false}))};value=runs[selected]}
  // Delayed snapshots intentionally ignore abort, exercising the client's own guards.
  const plan=m[1]==='get'?window.__getPlans.shift():undefined;
  const actionPlan=window.__actionPlans.findIndex(plan=>plan.method===m[1]);
  const pending=actionPlan>=0?window.__actionPlans.splice(actionPlan,1)[0]:undefined;
  const snapshot=JSON.stringify(pending?.error?{ok:false,error:pending.error,code:pending.code}:{ok:true,value:plan?.value??value});
  if(plan?.delayMs)await new Promise(resolve=>setTimeout(resolve,plan.delayMs));
  if(pending?.delayMs)await new Promise(resolve=>setTimeout(resolve,pending.delayMs));
  if(pending?.rehearsal)return new Response(JSON.stringify({ok:true,value:runs.find(r=>r.runId===body.runId)}),{headers:{'content-type':'application/json'}});
  return new Response(snapshot,{status:pending?.error?503:200,headers:{'content-type':'application/json'}});
};
window.__ModuleLoader__ = {load:({factory})=>{
  const require=id=>{if(id==='react')return React;throw new Error('unexpected require '+id)};
  const regs={};
  const subscribers=new Set(); let claim,leadingSeparator='';
  let input={draft:'',draftRev:0,phase:'plain',attachmentIds:[],occurrences:[{source:'file',ref:'src/App.tsx',clipboardText:'src/App.tsx'}]};
  const notify=()=>{for(const fn of subscribers)fn()};
  const draft=document.getElementById('draft');
  const shell={state:{getSnapshot:()=>input,subscribe:fn=>{subscribers.add(fn);return()=>subscribers.delete(fn)}},
    beginCommand:(next,span)=>{
      window.__edits.push({kind:'begin',span});if(span.draftRev!==input.draftRev)return false;
      const tail=leadingSeparator+draft.value,spelling=next.token.trimEnd(),separator=next.token.slice(spelling.length);
      if(!separator||!tail.startsWith(separator[0]))leadingSeparator=separator+leadingSeparator;
      claim=next;input={...input,claim:{name:next.name,token:next.token},draft:spelling+leadingSeparator+draft.value,phase:'claimed',draftRev:input.draftRev+1};notify();return true;
    },
    focus:()=>draft.focus(),
    setDraft:()=>{throw new Error('whole-draft replacement is forbidden in this harness')},
  };
  const scope={get:n=>n==='conversation'?{input:{for:()=>shell}}:undefined,bail:(_scope,event,request)=>{
    if(event==='slash/input-insert-text'&&claim&&request.span.draftRev===input.draftRev&&request.span.start===1&&request.span.end===1){
      if(window.__refuseSeparator)return false;
      leadingSeparator=request.text+leadingSeparator;
      input={...input,draft:claim.token.trimEnd()+leadingSeparator+draft.value,draftRev:input.draftRev+1};notify();return true;
    }
    if(event!=='slash/input-consume-token'||!claim||request.guard.span.draftRev!==input.draftRev)return false;
    const span=request.guard.span;window.__edits.push({kind:'consume',span});draft.value=(leadingSeparator+draft.value).slice(span.end-1);
    claim=undefined;leadingSeparator='';input={...input,claim:undefined,draft:draft.value,phase:'plain',draftRev:input.draftRev+1};notify();return true;
  }};
  window.__input=()=>input;
  draft.oninput=()=>{input={...input,draft:(claim?claim.token.trimEnd()+leadingSeparator:'')+draft.value,draftRev:input.draftRev+1};notify()};
  window.__toolTemplate = () => structuredClone(templateRun);
  window.__renderTool = props => { const item=regs['tool.call.toolview']; const element=document.createElement('div'); element.dataset.toolCall=props.callId??'no-id'; document.getElementById('chat').appendChild(element); ReactDOM.createRoot(element).render(React.createElement(item.C,{...item.spec.inject('s1'),...props})); };
  const renderCommand=(result,args='')=>{const cv=regs['conversation.chat.commandview'];const host=document.createElement('div');document.getElementById('chat').appendChild(host);ReactDOM.createRoot(host).render(React.createElement(cv.C,{...cv.spec.inject('s1'),node:{name:'ab',args,outcome:result}}))};
  const remote={commands:{execute:async(sid,line,attachments)=>{
    window.__commands.push({sessionId:sid,line,attachments});
    if(${JSON.stringify(error==='command')})return{ok:false,error:{message:'请求失败，请重试'}};
    const request=JSON.parse(line.slice('/ab @ui '.length));
    if(request.preferences.mode==='cross-model'&&request.preferences.models.some(m=>!m.model))return{ok:true,value:{result:{kind:'error',text:'请选择两个模型'}}};
    const run={...templateRun,runId:(0x10000000+window.__commands.length).toString(16),sessionId:sid,createdAt:Date.now(),task:request.task||'示例任务',origin:{kind:'command',id:'command-'+window.__commands.length}};runs.unshift(run);
    const result={kind:'success',text:'A|B 比较已开始 · 运行 '+run.runId};if(!${JSON.stringify(state==='blank'||state==='blank-history')})renderCommand(result,request.task);return{ok:true,value:{result}};
  }}};
  document.getElementById('send').onclick=async()=>{
    if(!claim){document.getElementById('notice').textContent='普通发送';return}
    input={...input,phase:'submitting'};notify();
    try{const text=input.draft.slice(claim.token.trimEnd().length);const args=text.startsWith(' ')?text.slice(1):text;
      const outcome=await claim.submit(args,scope,[]);if(outcome.kind==='success'){draft.value='';claim=undefined;leadingSeparator='';input={...input,draft:'',claim:undefined,phase:'plain',draftRev:input.draftRev+1}}else{input={...input,phase:'claimed'};document.getElementById('notice').textContent=outcome.text} }
    catch(error){input={...input,phase:'claimed'};document.getElementById('notice').textContent=error.message}notify();
  };
  if (${JSON.stringify(error)} === 'missing-begin') delete shell.beginCommand;
  if (${JSON.stringify(error)} === 'missing-subscribe') delete shell.state.subscribe;
  if (${JSON.stringify(error)} === 'missing-snapshot') delete shell.state.getSnapshot;
  if (${JSON.stringify(error)} === 'missing-bail') delete scope.bail;
  if (${JSON.stringify(error)} === 'missing-execute') delete remote.commands.execute;
  if (${JSON.stringify(error)} === 'missing-anchor') document.querySelector('[data-conversation-header-corner]')?.remove();
  const events = ${JSON.stringify(error)} === 'missing-notify' ? {} : {dispatch:()=>{if (${JSON.stringify(error)} === 'throwing-notify') throw new Error('notification unavailable');return [(sessionId,name,result)=>window.__commandAcks.push({sessionId,name,result})]}};
  let dispose=()=>{};
  const sessionSubscribers=new Set(); let activeSession='s1';
  const sessionCurrent={getSnapshot:()=>({key:activeSession}),subscribe:fn=>{sessionSubscribers.add(fn);return()=>sessionSubscribers.delete(fn)}};
  window.__setActiveSession=id=>{activeSession=id;for(const fn of sessionSubscribers)fn()};
  const activate=()=>factory(require).apply({
    get:n=>n==='sessions'?{scope:()=>scope}:undefined,remote,events,effect:start=>{dispose=start()},
    slots:{inject:(n,cb)=>cb(),register:(spec,C)=>{regs[spec.name]={spec,C};return()=>{delete regs[spec.name]}},scope:n=>n==='session'?{current:sessionCurrent}:undefined},
  });
  activate();
  const blank=${JSON.stringify(state==='blank'||state==='blank-history')};
  let settingsRoot;
  const mountSettings=()=>{
    const item=regs['settings.section'];
    const host=document.getElementById('ac-settings-host');
    settingsRoot=ReactDOM.createRoot(host);
    settingsRoot.render(React.createElement(item.C,{...item.spec.inject(),close:()=>{document.getElementById('host-settings').hidden=true}}));
  };
  mountSettings();
  window.__openSettings=async(sessionId)=>{if(sessionId)window.__setActiveSession(sessionId);document.getElementById('host-settings').hidden=false};
  window.__closeSettings=()=>{document.getElementById('host-settings').hidden=true};
  window.__settingsOpen=()=>!document.getElementById('host-settings').hidden;
  window.__registeredSlots=()=>Object.keys(regs);
  let overlayRoot;
  const mountOverlay=()=>{
    const overlay=regs['shell.overlay'];
    overlayRoot=ReactDOM.createRoot(document.getElementById('overlay'));
    overlayRoot.render(React.createElement(overlay.C,overlay.spec.inject()));
  };
  mountOverlay();
  const composerRoots={mode:ReactDOM.createRoot(document.getElementById('mode')),settings:ReactDOM.createRoot(document.getElementById('settings'))};
  window.__switchComposer=(sessionId,isBlank)=>{window.__setActiveSession(sessionId);for(const [slot,id]of [['conversation.input.left','mode'],['conversation.input.dock','settings']]){const item=regs[slot];composerRoots[id].render(React.createElement(item.C,{...item.spec.inject(sessionId),session:{blank:isBlank}}))}};
  window.__switchComposer('s1',blank);
  window.__reloadComparison=async(pauseMs=0)=>{
    dispose();
    overlayRoot.unmount();
    settingsRoot.unmount();
    delete regs['settings.section'];
    if(pauseMs)await new Promise(resolve=>setTimeout(resolve,pauseMs));
    activate();
    mountSettings();
    window.__switchComposer('s1',blank);
    mountOverlay();
  };
  if(${JSON.stringify(state==='inline' || state==='inline-running')}) renderCommand({kind:'success',text:'A|B 比较已开始 · 运行 0a1b2c3d'});
  else if(${JSON.stringify(!['start','closed','compose','blank','blank-history','folder-start'].includes(state))}) {
    const ready = selector => new Promise((resolve, reject) => {
      const find=()=>document.querySelector(selector);if(find())return resolve(find());
      const timer=setTimeout(()=>{observer.disconnect();reject(new Error('Harness element unavailable: '+selector))},10000);
      const observer=new MutationObserver(()=>{const element=find();if(element){clearTimeout(timer);observer.disconnect();resolve(element)}});
      observer.observe(document.body,{childList:true,subtree:true,attributes:true});
    });
    void (async()=>{
      await window.__openSettings();
      const button=await ready('[data-ac-settings-history]');button.focus();button.click();
      if(${JSON.stringify(state==='guide')}) {
        await ready('.ac-hrow');
        (await ready('.ac-tabs .ac-tab:last-of-type')).click();
      }
      else if(${JSON.stringify(!['history', 'history-many', 'history-old', 'history-damaged'].includes(state))}) (await ready('.ac-hrow')).click();
    })().catch(error=>window.__harnessErrors.push(error.message));
  }
}};
</script><script src="/lib/client.js"></script></body></html>`

// A complete and a deliberately incomplete shop for the same acceptance checklist.
function demo(label) {
  const products = [
    ['Studio Headphones', 'Audio', 'M11 36V27a21 21 0 0142 0v9 M12 30h9v20h-6q-5 0-5-7v-7q0-6 2-6 M52 30h-9v20h6q5 0 5-7v-7q0-6-2-6', 148],
    ['Pocket Speaker', 'Audio', 'M18 7h28q5 0 5 6v38q0 6-5 6H18q-5 0-5-6V13q0-6 5-6 M32 27a11 11 0 100 22a11 11 0 100-22 M24 16h16', 59],
    ['Monitor Stand', 'Desk', 'M6 39V25h52v14H48v-6H16v6Z M23 44h18 M25 18h14', 76],
    ['Desk Mat', 'Desk', 'M18 16h42L45 49H3Z M23 23h21 M20 29h12', 38],
    ['Backpack', 'Bags', 'M24 15V9q8-7 16 0v6 M11 53l3-29q2-11 18-11t18 11l3 29q-22 9-42 0 M20 49V35h24v14 M29 23h6', 98],
    ['Desk Lamp', 'Light', 'M14 55h34 M31 55L13 32l20-19 M26 19q17-25 29 1L36 34Z M44 32l4 6 M55 26l5 4', 65],
  ]
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
*{box-sizing:border-box}body{margin:0;padding:clamp(12px,4vw,26px);background:#fff;font:14px system-ui;color:#1d2433;--t:#5549ca;--p:#eceaff}
body.b{--t:#0f6451;--p:#dcf6e2;background:#f6f9f5}
h2{margin:0 0 13px;font-size:clamp(18px,4.5vw,24px);letter-spacing:-.04em;display:flex;align-items:center;gap:9px}
h2:before{content:'';width:.93em;height:.93em;border-radius:32% 68% 27% 73%;background:var(--t);transform:rotate(12deg)}
input{padding:10px 14px;border:1px solid #d4d7e0;border-radius:12px;width:100%;background:white;font:inherit;color:inherit}nav{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 16px}
button{padding:6px 12px;border-radius:20px;border:0;color:#323a4a;background:#eff0f5;font:600 13px system-ui;cursor:pointer}
button[aria-pressed=true],button:hover{color:white;background:var(--t)}button:last-child:not([aria-pressed]){color:var(--t);background:var(--p);margin-left:auto}
main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,144px),1fr));gap:12px}article{padding-bottom:5px;font-weight:650;line-height:1.6}main article[hidden]{display:none}small{display:block;font-weight:500;color:var(--t);font-size:13px}
figure{margin:0 0 6px;background:linear-gradient(145deg,#ffffff80,transparent),var(--p);height:115px;border-radius:16px;display:grid;place-items:center;color:var(--t)}
figure svg{width:68px;height:68px;filter:drop-shadow(0 5px 2px #2b293719)}
article:nth-child(3n+2) figure{background:#ffe6d5;color:#a34529}article:nth-child(3n) figure{background:#e4f3fa;color:#236ba0}
.b main{grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}
.b article{display:grid;grid-template-columns:84px 1fr;gap:0 12px;align-items:center;background:#fff;padding:8px;border-radius:12px}
.b figure{grid-row:span 2;height:80px;margin:0}.b svg{width:52px;height:52px}
.b header{position:sticky;top:0;background:#f6f9f5;z-index:1;padding:4px 0}.b nav{flex-wrap:nowrap;overflow:auto;margin-bottom:8px}
</style><title>Demo Shop · ${label}</title><body class="${label === 'B' ? 'b' : 'a'}">
<header><h2>Demo Shop · ${label}</h2><input type="search" placeholder="搜索商品" aria-label="搜索商品">
<nav>${['Audio','Desk','Bags','Light'].map(c => `<button aria-pressed="false">${c}</button>`).join('')}${label === 'A' ? '<button>清空</button>' : ''}</nav></header>
<main>${products.map(([name,group,shape,price]) => `<article data-group="${group}"><figure><svg viewBox="0 0 64 64" aria-hidden="true"><path d="${shape}" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="3.6" fill="currentColor" fill-opacity=".12"/></svg></figure><span>${name}</span><small>¥${price}</small></article>`).join('')}</main><p hidden role="status">没有匹配的商品</p>
<script>
const search=document.querySelector('input'), cards=[...document.querySelectorAll('article')], buttons=[...document.querySelectorAll('button')]
let current=''
function filter(){
  buttons.forEach(b=>{if(b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed',String(current===b.textContent))})
  cards.forEach(card=>card.hidden=!!((current&&card.dataset.group!==current)||!card.querySelector('span').textContent.toLowerCase().includes(search.value.trim().toLowerCase())))
  document.querySelector('p').hidden=cards.some(c=>!c.hidden)
}
search.addEventListener('input',filter)
buttons.forEach(b=>b.onclick=()=>{ if(!b.hasAttribute('aria-pressed')){current='';search.value=''}else current=current===b.textContent?'':b.textContent; filter() })
</script></body></html>`
}

const reactRuntime = (await build({
  stdin: { contents: "import * as React from 'react'; import { createRoot } from 'react-dom/client'; globalThis.React = React; globalThis.ReactDOM = { createRoot };", resolveDir: root },
  bundle: true, platform: 'browser', format: 'iife', write: false,
  define: { 'process.env.NODE_ENV': '"development"' },
})).outputFiles[0].text
export async function createUiHarness({ port = 4317, demoPort = 4318, previewHosts = process.env.AGENT_COMPARE_UI_PREVIEW_HOSTS?.split(',') } = {}) {
if (previewHosts) assert.ok(previewHosts.length === 2 && new Set(previewHosts).size === 2 && previewHosts.every(host => isIP(host) === 4 && host.startsWith('127.') && host !== '127.0.0.1'), 'Use two distinct preconfigured loopback addresses')
const preferencesHome = await mkdtemp(path.join(os.tmpdir(), 'agent-compare-ui-preferences-'))
const preferences = new PreferencesStore(new RunStore(preferencesHome))
const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x')
  try {
    if (u.pathname === '/harness/preferences') {
      let body = ''; for await (const chunk of req) body += chunk
      const input = JSON.parse(body)
      const value = input.value === undefined ? await preferences.load(input.sessionId) : await preferences.save(input.sessionId, input.value)
      res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ ok: true, value }))
    }
    if (u.pathname === '/') { res.setHeader('content-type', 'text/html; charset=utf-8'); return res.end(page(u.searchParams.get('state') ?? 'judging', u.searchParams.get('theme') ?? 'light', u.searchParams.get('error') ?? '')) }
    if (u.pathname === '/vendor/react-runtime.js') { res.setHeader('content-type', 'application/javascript; charset=utf-8'); return res.end(reactRuntime) }
    if (u.pathname === '/lib/client.js') { res.setHeader('content-type', 'application/javascript; charset=utf-8'); return res.end(await readFile(path.join(root, 'lib/client.js'))) }
    res.statusCode = 404
    res.end()
  } catch (e) { res.statusCode = 500; res.end(String(e)) }
})
const previewRequests = []
const demoServers = (previewHosts ?? ['127.0.0.1']).map(() => createServer((req, res) => {
  // Retain names only, never cookie values. Browser tests use their own canary.
  previewRequests.push({ host: req.headers.host, path: req.url, cookieNames: (req.headers.cookie ?? '').split(';').map(item => item.trim().split('=')[0]).filter(Boolean) })
  res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(demo((/^\/([a-fs])/.exec(req.url ?? '')?.[1] ?? 'a').toUpperCase()))
}))
const listen = (s, p, host = '127.0.0.1') => new Promise((resolve, reject) => { s.once('error', reject); s.listen(p, host, resolve) })
try { for (let i = 0; i < demoServers.length; i++) await listen(demoServers[i], demoPort, previewHosts?.[i]); await listen(server, port) }
catch (error) { await Promise.all(demoServers.map(s => new Promise(resolve => s.close(() => resolve())))); throw error }
const demoHosts = {
  ...Object.fromEntries(Array.from('ABCDEF', (label, i) => [label, previewHosts?.[i % 2] ?? `ac-${randomBytes(16).toString('hex')}.localhost`])),
  S: previewHosts?.[0] ?? `ac-${randomBytes(16).toString('hex')}.localhost`,
}
for (const list of Object.values(states)) for (const run of list) for (const candidate of run.candidates) {
  if (candidate.previewUrl) candidate.previewUrl = `http://${demoHosts[candidate.label]}:${demoServers[previewHosts && ('BDF'.includes(candidate.label)) ? 1 : 0].address().port}/${candidate.label.toLowerCase()}`
}
return { url: `http://127.0.0.1:${server.address().port}`, previewRequests, close: async () => { await Promise.all([server, ...demoServers].map(s => new Promise(r => { s.close(r); s.closeAllConnections() }))); if (path.dirname(preferencesHome) === path.resolve(os.tmpdir()) && path.basename(preferencesHome).startsWith('agent-compare-ui-preferences-')) await rm(preferencesHome, {recursive:true,force:true}) } }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const harness = await createUiHarness()
  console.log(`preview (sample data): ${harness.url}/?state=start|history|running|judging|failed|revealed|blocked|adopted|recovery&theme=light|dark`)
}
