// @ts-nocheck
// Recovered from the previously built, tested module after delegated draft overwrote the source.
export interface WorkbenchCheck {
    name: string;
    outcome: string;
    durationMs?: number;
    reason?: string;
    steps?: ReadonlyArray<{
        label?: string;
        ok: boolean;
        detail?: string;
    }>;
}
export interface WorkbenchCandidate {
    label: string;
    stage?: string;
    checks?: ReadonlyArray<WorkbenchCheck>;
    touchedFiles?: ReadonlyArray<string>;
    resultFiles?: ReadonlyArray<string>;
    hasScreenshot?: boolean;
    screenshot?: string;
    answer?: string;
    reply?: string;
    summary?: string;
    route?: {
        provider?: string;
        model?: string;
    };
    actualRoute?: {
        provider?: string;
        model?: string;
    };
    usage?: {
        kind: string;
        totalTokens?: number;
        reason?: string;
    };
    error?: {
        message?: string;
    };
    timings?: Record<string, {
        startedAt?: number;
        endedAt?: number;
    }>;
}
export interface WorkbenchRun {
    runId?: string;
    task: string;
    createdAt?: number;
    updatedAt?: number;
    state?: string;
    mode?: string;
    candidates: ReadonlyArray<WorkbenchCandidate>;
    choice?: {
        pick: string;
    };
    adoption?: {
        state: string;
        label?: string;
    };
    budget?: {
        generationMs?: number;
        tokenBudget?: number;
    };
    acceptance?: unknown;
    follows?: string;
}
export interface EvidenceMatrix {
    checks: string[];
    rows: Array<{
        label: string;
        cells: Array<{
            name: string;
            outcome: 'passed' | 'failed' | 'timeout' | 'unknown';
            steps?: {
                passed: number;
                total: number;
            };
            durationMs?: number;
            reason?: string;
        }>;
        hasScreenshot: boolean;
    }>;
}
export interface DifferenceMap {
    groups: Array<{
        labels: string[];
        basis: string;
    }>;
    sharedFiles: string[];
    differingFiles: Array<{
        path: string;
        labels: string[];
    }>;
    agreements: Array<{
        name: string;
        outcome: string;
    }>;
    disagreements: Array<{
        name: string;
        values: Array<{
            label: string;
            outcome: string;
        }>;
    }>;
}
export interface SelectionLedger {
    sample: {
        runs: number;
        decided: number;
        adopted: number;
        unknownUsage: number;
    };
    confidence: 'low' | 'medium' | 'high';
    totals: {
        reportedTokens: number;
        durationMs: number;
        workerFailures: number;
        adoptions: number;
        rework: number;
    };
    byRoute: Array<{
        route: string;
        offered: number;
        choices: number;
        adoptions: number;
        failures: number;
        tokens: number;
    }>;
    definitions: Record<string, string>;
}
export interface ComparisonRecipe {
    version: 1;
    id: string;
    name: string;
    createdAt: number;
    task: string;
    mode: 'same-model' | 'cross-model';
    versions: number;
    generationMs: number;
    tokenBudget?: number;
    routes: Array<{
        provider?: string;
        model?: string;
    }>;
    acceptanceChecks?: string[];
    follows?: string;
}
export interface SharePack {
    schema: 'agent-compare.share-pack/v1';
    exportedAt: number;
    task: string;
    candidates: Array<{
        id: string;
        answer: string;
        reply: string;
        files: string[];
        checks: Array<{
            name: string;
            outcome: string;
            steps?: {
                passed: number;
                total: number;
            };
            reason?: string;
        }>;
        hasScreenshot: boolean;
    }>;
    evidence: EvidenceMatrix;
    differences: DifferenceMap;
}
import { createHash } from 'node:crypto';
const canonical = (outcome) => outcome === 'passed' || outcome === 'failed' || outcome === 'timeout' ? outcome : 'unknown';
function acceptanceNames(run) {
    const raw = run.acceptance;
    const checks = raw?.checks;
    if (Array.isArray(checks))
        return checks.map((item) => typeof item === 'string' ? item : item?.name).filter((item) => typeof item === 'string' && item.length > 0);
    if (checks !== null && checks !== undefined && typeof checks === 'object') {
        const commands = Array.isArray(checks.commands) ? checks.commands : [];
        const names = commands.map((command) => command?.name).filter((item) => typeof item === 'string' && item.length > 0);
        return checks.browser ? [...names, 'browser'] : names;
    }
    return [];
}
export function buildEvidence(run) {
    const names = [];
    for (const name of acceptanceNames(run))
        if (!names.includes(name))
            names.push(name);
    for (const candidate of run.candidates)
        for (const check of candidate.checks ?? [])
            if (!names.includes(check.name))
                names.push(check.name);
    return {
        checks: names,
        rows: run.candidates.map(candidate => ({
            label: candidate.label,
            hasScreenshot: candidate.hasScreenshot === true || candidate.screenshot !== undefined,
            cells: names.map(name => {
                const check = candidate.checks?.find(item => item.name === name);
                if (!check)
                    return { name, outcome: 'unknown' };
                const outcome = canonical(check.outcome);
                const total = check.steps?.length ?? 0;
                return { name, outcome, ...(total > 0 ? { steps: { passed: check.steps.filter(step => step.ok === true).length, total } } : {}), ...(typeof check.durationMs === 'number' && Number.isFinite(check.durationMs) ? { durationMs: check.durationMs } : {}), ...(check.reason ? { reason: check.reason.slice(0, 300) } : {}) };
            }),
        })),
    };
}
export function buildDifferenceMap(run) {
    const comparable = run.candidates.filter(candidate => candidate.label !== 'S' && (candidate.stage === undefined || candidate.stage === 'ready') && Array.isArray(candidate.touchedFiles));
    const filesOf = new Map(comparable.map(candidate => [candidate.label, new Set(candidate.touchedFiles ?? [])]));
    const parent = new Map(comparable.map(candidate => [candidate.label, candidate.label]));
    const find = (label) => { let current = label; while (parent.get(current) !== current)
        current = parent.get(current); return current; };
    for (let i = 0; i < comparable.length; i++)
        for (let j = i + 1; j < comparable.length; j++) {
            const a = filesOf.get(comparable[i].label), b = filesOf.get(comparable[j].label);
            const union = new Set([...a, ...b]).size;
            if (union === 0)
                continue;
            const intersection = [...a].filter(file => b.has(file)).length;
            if (intersection / union >= 0.6) {
                const ra = find(comparable[i].label), rb = find(comparable[j].label);
                if (ra !== rb)
                    parent.set(rb, ra);
            }
        }
    const grouped = new Map();
    for (const candidate of comparable) {
        const root = find(candidate.label);
        grouped.set(root, [...(grouped.get(root) ?? []), candidate.label]);
    }
    const groups = [...grouped.values()].sort((a, b) => b.length - a.length || a[0].localeCompare(b[0])).map(labels => ({ labels, basis: labels.length > 1 ? 'shared-files:jaccard>=0.60' : 'independent' }));
    const sharedFiles = comparable.length < 2 ? [] : [...filesOf.get(comparable[0].label)].filter(file => comparable.every(candidate => filesOf.get(candidate.label).has(file))).sort();
    const allFiles = [...new Set(comparable.flatMap(candidate => [...(filesOf.get(candidate.label) ?? [])]))].sort();
    const differingFiles = allFiles.filter(file => !sharedFiles.includes(file)).map(file => ({ path: file, labels: comparable.filter(candidate => filesOf.get(candidate.label).has(file)).map(candidate => candidate.label) }));
    const evidence = buildEvidence(run);
    const originals = evidence.rows.filter(row => row.label !== 'S');
    const agreements = [], disagreements = [];
    if (originals.length > 1)
        for (const name of evidence.checks) {
            const values = originals.map(row => ({ label: row.label, outcome: row.cells.find(cell => cell.name === name)?.outcome ?? 'unknown' }));
            if (values.some(value => value.outcome === 'unknown'))
                continue;
            if (values.every(value => value.outcome === values[0].outcome))
                agreements.push({ name, outcome: values[0].outcome });
            else
                disagreements.push({ name, values });
        }
    return { groups, sharedFiles, differingFiles, agreements, disagreements };
}
const observedSpan = (run) => {
    if (typeof run.createdAt === 'number' && typeof run.updatedAt === 'number' && run.updatedAt >= run.createdAt)
        return run.updatedAt - run.createdAt;
    let total = 0;
    for (const candidate of run.candidates)
        for (const timing of Object.values(candidate.timings ?? {}))
            if (typeof timing.startedAt === 'number' && typeof timing.endedAt === 'number' && timing.endedAt >= timing.startedAt)
                total += timing.endedAt - timing.startedAt;
    return total;
};
export function buildLedger(runs) {
    const totals = { reportedTokens: 0, durationMs: 0, workerFailures: 0, adoptions: 0, rework: 0 };
    const unknownUsage = runs.reduce((count, run) => count + run.candidates.filter(candidate => candidate.usage?.kind !== 'reported').length, 0);
    const decided = runs.filter(run => run.choice && run.choice.pick !== 'none').length;
    const byRoute = new Map();
    for (const run of runs) {
        totals.durationMs += observedSpan(run);
        const adoption = run.adoption;
        const failed = adoption !== undefined && ['reverted', 'rolled-back', 'needs-attention', 'needs-recovery', 'blocked'].includes(adoption.state);
        if (adoption?.state === 'adopted')
            totals.adoptions++;
        if (failed)
            totals.rework++;
        for (const candidate of run.candidates) {
            if (candidate.label === 'S')
                continue;
            const route = candidate.actualRoute ?? candidate.route;
            const key = route?.model ? `${route.provider ?? '默认'}/${route.model}` : '未记录路由';
            const row = byRoute.get(key) ?? { route: key, offered: 0, choices: 0, adoptions: 0, failures: 0, tokens: 0 };
            row.offered++;
            if (run.choice?.pick === candidate.label)
                row.choices++;
            if (adoption?.state === 'adopted' && adoption.label === candidate.label)
                row.adoptions++;
            if (candidate.error !== undefined || candidate.stage === 'failed') {
                row.failures++;
                totals.workerFailures++;
            }
            if (candidate.usage?.kind === 'reported' && typeof candidate.usage.totalTokens === 'number' && Number.isFinite(candidate.usage.totalTokens)) {
                const tokens = Math.max(0, candidate.usage.totalTokens);
                row.tokens += tokens;
                totals.reportedTokens += tokens;
            }
            byRoute.set(key, row);
        }
    }
    const adopted = runs.filter(run => run.adoption?.state === 'adopted').length;
    const confidence = decided < 8 || adopted < 3 ? 'low' : decided < 30 ? 'medium' : 'high';
    return { sample: { runs: runs.length, decided, adopted, unknownUsage }, confidence, totals, byRoute: [...byRoute.values()].sort((a, b) => a.route.localeCompare(b.route)), definitions: { reportedTokens: '仅聚合上游报告了 totalTokens 的版本；未知用量不估算。', durationMs: '记录更新与创建时间之差，跨恢复间隔也会计入；无时间时累加阶段观测时长。', workerFailures: '带错误或阶段为 failed 的原版候选数量。', rework: '存在采用记录但状态为撤销、回滚、需处理或受阻的比较轮数。', confidence: '低：已选<8 或已采用<3；中：已选<30；高：已选≥30。无论样本量均不主张因果。' } };
}
export function recipeFromRun(run, name, createdAt) {
    const originals = run.candidates.filter(candidate => candidate.label !== 'S');
    const mode = run.mode === 'cross-model' ? 'cross-model' : 'same-model';
    const allRoutes = originals.map(candidate => candidate.route ?? candidate.actualRoute).filter((route) => route !== undefined);
    const routes = mode === 'cross-model' ? allRoutes : allRoutes.slice(0, 1);
    const checks = acceptanceNames(run);
    const budget = run.budget ?? {};
    return { version: 1, id: typeof run.runId === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(run.runId) ? run.runId : 'recipe', name: name.trim().slice(0, 80) || '比较配方', createdAt, task: run.task, mode, versions: Math.max(2, originals.length), generationMs: typeof budget.generationMs === 'number' && budget.generationMs >= 300_000 && budget.generationMs <= 7_200_000 ? budget.generationMs : 1_800_000, ...(typeof budget.tokenBudget === 'number' && Number.isSafeInteger(budget.tokenBudget) && budget.tokenBudget > 0 ? { tokenBudget: budget.tokenBudget } : {}), routes, ...(checks.length ? { acceptanceChecks: checks } : {}), ...(run.follows ? { follows: run.follows } : {}) };
}
const PATH_REPLACEMENT = '[本地路径]';
const CREDENTIAL_REPLACEMENT = '[已脱敏]';
const LOCAL_PREVIEW_REPLACEMENT = '[本地预览已移除]';
export function sanitizeShareText(text) {
    return text
        .replace(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+)(?::\d+)?[^\s"'<>，。；：、\)]*/gi, LOCAL_PREVIEW_REPLACEMENT)
        .replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, `$1${CREDENTIAL_REPLACEMENT}@`)
        .replace(/\bAuthorization\s*[:=]\s*(?:Bearer|Basic)\s+[^\s"'<>,;]+/gi, `Authorization: ${CREDENTIAL_REPLACEMENT}`)
        .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{6,}=*/g, `Bearer ${CREDENTIAL_REPLACEMENT}`)
        .replace(/\b(?:sk|rk|pk)-(?:proj-)?[A-Za-z0-9_-]{8,}/g, CREDENTIAL_REPLACEMENT)
        .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{8,}/g, CREDENTIAL_REPLACEMENT)
        .replace(/\bgithub_pat_[A-Za-z0-9_]{8,}/g, CREDENTIAL_REPLACEMENT)
        .replace(/\bAIza[0-9A-Za-z_-]{12,}/g, CREDENTIAL_REPLACEMENT)
        .replace(/\bxox[baprs]-[A-Za-z0-9-]{8,}/g, CREDENTIAL_REPLACEMENT)
        .replace(/(?:\b(?:set\s+)?(?:export\s+)?)([A-Za-z_]*(?:API[_-]?KEY|ACCESS[_-]?TOKEN|SECRET|PASSWORD|TOKEN)[A-Za-z_]*)\s*[:=]\s*[^\s"'&,;]+/gi, (_match, key) => `${key}=${CREDENTIAL_REPLACEMENT}`)
        .replace(/\b((?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|secret|password|token))\b(\s*[:=]\s*)(["']?)[^\s"'&,;]+/gi, (_match, key, separator) => `${key}${separator}${CREDENTIAL_REPLACEMENT}`)
        .replace(/file:\/\/[^\s"'<>，。；：、\)]+/gi, LOCAL_PREVIEW_REPLACEMENT)
        .replace(/(?<![A-Za-z0-9_])[A-Za-z]:[\\/][^\s"'<>|，。；：、]+/g, PATH_REPLACEMENT)
        .replace(/(?<![\w:])\/(?:Users|home|root|tmp|var|etc|private|opt|mnt|Volumes|srv|workspace|workspaces)\/[^\s"'<>|，。；：、]+/g, PATH_REPLACEMENT)
        .replaceAll(PATH_REPLACEMENT + '\\', PATH_REPLACEMENT);
}
function sanitizeFilename(value) { return sanitizeShareText(value).replace(/\\/g, '/').replace(/^\/+/, '') || '未命名文件'; }
export function createSharePack(run, options) {
    const names = new Map(run.candidates.map((candidate, index) => [candidate.label, `方案${index + 1}`]));
    const pageName = (label) => names.get(label) ?? '方案（已隐藏）';
    const packCandidates = run.candidates.map(candidate => ({
        id: pageName(candidate.label),
        answer: sanitizeShareText(candidate.answer ?? (candidate.reply === undefined ? candidate.summary ?? '' : '')),
        reply: sanitizeShareText(candidate.reply ?? ''),
        files: [...new Set([...(candidate.touchedFiles ?? []), ...(candidate.resultFiles ?? [])])].map(sanitizeFilename),
        checks: (candidate.checks ?? []).map(check => { const outcome = canonical(check.outcome); const total = check.steps?.length ?? 0; return { name: sanitizeShareText(check.name), outcome, ...(total > 0 ? { steps: { passed: check.steps.filter(step => step.ok === true).length, total } } : {}), ...(check.reason ? { reason: sanitizeShareText(check.reason).slice(0, 300) } : {}) }; }),
        hasScreenshot: candidate.hasScreenshot === true || candidate.screenshot !== undefined,
    }));
    const evidence = buildEvidence(run);
    const differences = buildDifferenceMap(run);
    return {
        schema: 'agent-compare.share-pack/v1', exportedAt: options.exportedAt, task: sanitizeShareText(run.task), candidates: packCandidates,
        evidence: { checks: evidence.checks.map(sanitizeShareText), rows: evidence.rows.map(row => ({ ...row, label: pageName(row.label), cells: row.cells.map(cell => ({ ...cell, name: sanitizeShareText(cell.name), ...(cell.reason ? { reason: sanitizeShareText(cell.reason) } : {}) })) })) },
        differences: {
            groups: differences.groups.map(group => ({ basis: group.basis, labels: group.labels.map(pageName) })),
            sharedFiles: differences.sharedFiles.map(sanitizeFilename),
            differingFiles: differences.differingFiles.map(item => ({ path: sanitizeFilename(item.path), labels: item.labels.map(pageName) })),
            agreements: differences.agreements.map(item => ({ ...item, name: sanitizeShareText(item.name) })),
            disagreements: differences.disagreements.map(item => ({ name: sanitizeShareText(item.name), values: item.values.map(value => ({ label: pageName(value.label), outcome: value.outcome })) })),
        },
    };
}
export function escapeShareHtml(value) {
    return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
const outcomeLabel = (value) => ({ passed: '通过', failed: '失败', timeout: '超时', unknown: '未知（跳过）' })[value] ?? '未知';
export function renderSharePackHtml(pack) {
    const label = (value) => escapeShareHtml(outcomeLabel(value));
    const cards = pack.candidates.map(candidate => [
        '<article class="card">', `<h2>${escapeShareHtml(candidate.id)}</h2>`,
        candidate.answer ? `<section><h3>回答</h3><pre>${escapeShareHtml(candidate.answer)}</pre></section>` : '',
        candidate.reply ? `<section><h3>回复</h3><pre>${escapeShareHtml(candidate.reply)}</pre></section>` : '',
        `<section><h3>改动文件（已脱敏的相对名）</h3>${candidate.files.length ? `<ul>${candidate.files.map(file => `<li><code>${escapeShareHtml(file)}</code></li>`).join('')}</ul>` : '<p class="muted">没有列出文件。</p>'}</section>`,
        `<section><h3>验收证据</h3>${candidate.checks.length ? `<table><thead><tr><th>检查</th><th>结果</th><th>步骤</th><th>说明</th></tr></thead><tbody>${candidate.checks.map(check => `<tr><td>${escapeShareHtml(check.name)}</td><td>${label(check.outcome)}</td><td>${check.steps ? `${check.steps.passed}/${check.steps.total}` : '—'}</td><td>${escapeShareHtml(check.reason ?? '')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">没有验收检查记录（未知）。</p>'}</section>`,
        `<p class="muted">截图：${candidate.hasScreenshot ? '原本有截图，未嵌入分享包' : '无截图'}</p>`,
        '</article>',
    ].join('')).join('');
    const matrixHead = pack.evidence.checks.map(name => `<th>${escapeShareHtml(name)}</th>`).join('');
    const matrixRows = pack.evidence.rows.map(row => [
        `<tr><th>${escapeShareHtml(row.label)}</th>`,
        row.cells.map(cell => `<td>${label(cell.outcome)}${cell.steps ? ` · ${cell.steps.passed}/${cell.steps.total}` : ''}</td>`).join(''),
        '</tr>',
    ].join('')).join('');
    const pairRows = [];
    for (let i = 0; i < pack.candidates.length; i++)
        for (let j = i + 1; j < pack.candidates.length; j++) {
            const left = escapeShareHtml(pack.candidates[i].id), right = escapeShareHtml(pack.candidates[j].id);
            const name = `pair-${i}-${j}`;
            const options = [['left', `${left} 更好`], ['right', `${right} 更好`], ['tie', '持平 / 不确定']];
            pairRows.push(`<tr><th>${left} 对 ${right}</th>${options.map(([value, text]) => `<td><label><input type="radio" name="${name}" value="${value}"> ${text}</label></td>`).join('')}</tr>`);
        }
    const fileGroups = pack.differences.groups.map(group => `<li>${group.labels.map(escapeShareHtml).join(' + ')} <small>${group.labels.length > 1 ? '共享文件集合接近' : '独立实现'}</small></li>`).join('');
    const shared = pack.differences.sharedFiles.map(file => `<li><code>${escapeShareHtml(file)}</code></li>`).join('');
    const diff = pack.differences.differingFiles.map(item => `<li><code>${escapeShareHtml(item.path)}</code> — ${item.labels.map(escapeShareHtml).join('、')}</li>`).join('');
    const agreements = pack.differences.agreements.map(item => `<li>${escapeShareHtml(item.name)}：${label(item.outcome)}</li>`).join('');
    const disagreements = pack.differences.disagreements.map(item => `<li>${escapeShareHtml(item.name)}：${item.values.map(value => `${escapeShareHtml(value.label)} ${label(value.outcome)}`).join(' / ')}</li>`).join('');
    const key = 'agent-compare-review:' + String(pack.exportedAt) + ':' + createHash('sha256').update(pack.task).digest('hex').slice(0, 8);
    const runtime = [
        '(() => {',
        `const key=${JSON.stringify(key)};`,
        'const form=document.getElementById("review"), status=document.getElementById("review-status");',
        'function read(){const pairs={};for(const input of form.querySelectorAll("input[type=radio]:checked")){pairs[input.name]=input.value}return {schema:"agent-compare.share-review/v1",packExportedAt:PLACEHOLDER,pairs,comment:document.getElementById("comment").value,updatedAt:new Date().toISOString()}}',
        'function collect(){const e=read();status.textContent="本机已保存 "+Object.keys(e.pairs).length+" 组两两评价。";return e}',
        'function restore(){try{const e=JSON.parse(localStorage.getItem(key)||"null");if(!e||e.schema!=="agent-compare.share-review/v1")return;for(const [name,value] of Object.entries(e.pairs||{})){for(const input of form.querySelectorAll("input[type=radio]"))if(input.name===name&&input.value===value)input.checked=true}if(typeof e.comment==="string")document.getElementById("comment").value=e.comment}catch{}}',
        'form.addEventListener("change",()=>{localStorage.setItem(key,JSON.stringify(collect()))});',
        'document.getElementById("comment").addEventListener("input",()=>{localStorage.setItem(key,JSON.stringify(collect()))});',
        'document.getElementById("export").addEventListener("click",()=>{const blob=new Blob([JSON.stringify(collect(),null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="blind-review.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)});restore();',
        '})();',
    ].join('\n').replace('PLACEHOLDER', String(Number(pack.exportedAt)));
    const css = 'body{font:15px/1.65 system-ui,sans-serif;max-width:1040px;margin:0 auto;padding:24px;color:#20242c;background:#f6f7f9}h1{font-size:24px}h2{font-size:18px;margin:0 0 8px}h3{font-size:14px;margin:12px 0 4px}.muted,small{color:#667085;font-size:12px}.card,section.panel{background:#fff;border:1px solid #dce0e7;border-radius:12px;padding:16px;margin:14px 0}.card pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.6 ui-monospace,monospace;margin:0;max-height:360px;overflow:auto}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #e1e4ea;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f7f8fa}.matrix{display:block;overflow-x:auto;white-space:nowrap}.pair td label{white-space:nowrap}textarea{width:100%;min-height:90px;box-sizing:border-box;font:inherit}button{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid #2563eb;background:#2563eb;color:#fff;cursor:pointer}ul{padding-left:20px}code{overflow-wrap:anywhere}.actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap}@media(max-width:600px){body{padding:12px}.card,section.panel{padding:12px}.pair td,.pair th{padding:5px}}';
    const head = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src \'none\'; img-src \'none\'; base-uri \'none\'; form-action \'none\'"><title>AgentCompare 匿名盲评包</title><style>' + css + '</style></head><body>';
    const intro = '<h1>AgentCompare · 匿名离线盲评包</h1><p class="muted">导出时间：' + escapeShareHtml(new Date(pack.exportedAt).toISOString()) + '。此文件不联网、不加载外部资源；评价只保存在当前浏览器的本机存储。分享前请人工检查业务敏感文本。</p>';
    const task = '<section class="panel"><h2>任务</h2><p>' + escapeShareHtml(pack.task) + '</p><p class="muted">候选已重新编号，文件差异仅用脱敏后的相对名与共享文件集合表示，截图为布尔标记不嵌入。</p></section>';
    const results = '<section class="panel"><h2>候选结果</h2>' + cards + '</section>';
    const matrix = '<section class="panel"><h2>证据矩阵</h2><p class="muted">通过、失败、未知分开记录；跳过与缺失记为未知，不参与模型投票。</p><div style="overflow-x:auto"><table class="matrix"><thead><tr><th>匿名方案</th>' + matrixHead + '</tr></thead><tbody>' + matrixRows + '</tbody></table></div></section>';
    const diffSection = '<section class="panel"><h2>差异地图</h2><h3>相似版本簇</h3><ul>' + (fileGroups || '<li>没有可比较的文件集合。</li>') + '</ul><h3>共同触及的文件</h3><ul>' + (shared || '<li>没有全体共同文件。</li>') + '</ul><h3>部分版本触及的文件</h3><ul>' + (diff || '<li>没有文件差异。</li>') + '</ul><h3>检查共识</h3><ul>' + (agreements || '<li>暂无全体一致的检查。</li>') + '</ul><h3>检查分歧</h3><ul>' + (disagreements || '<li>没有可确认的检查分歧。</li>') + '</ul></section>';
    const review = '<section class="panel"><h2>离线两两评价</h2><p class="muted">每一对单独选择；可以留下理由，也可以导出评价 JSON 回传。这里只记录你的偏好，不替你做采用决定。</p><form id="review"><div style="overflow-x:auto"><table class="pair"><thead><tr><th>比较对</th><th>偏好</th><th>偏好</th><th>持平</th></tr></thead><tbody>' + (pairRows.join('') || '<tr><td colspan="4">只有一个方案，无法两两评价。</td></tr>') + '</tbody></table></div><h3>备注与理由</h3><textarea id="comment" maxlength="4000" placeholder="哪条证据打动了你？哪些结果仍不确定？"></textarea><div class="actions" style="margin-top:12px"><button type="button" id="export">导出我的评价 JSON</button><span id="review-status" class="muted">尚未记录评价。</span></div></form></section>';
    return head + intro + task + results + matrix + diffSection + review + '<script>' + runtime + '</script></body></html>';
}
