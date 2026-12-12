var __rewriteRelativeImportExtension = (this && this.__rewriteRelativeImportExtension) || function (path, preserveJsx) {
    if (typeof path === "string" && /^\.\.?\//.test(path)) {
        return path.replace(/\.(tsx)$|((?:\.d)?)((?:\.[^./]+?)?)\.([cm]?)ts$/i, function (m, tsx, d, ext, cm) {
            return tsx ? preserveJsx ? ".jsx" : ".js" : d && (!ext || !cm) ? m : (d + ext + "." + cm.toLowerCase() + "js");
        });
    }
    return path;
};
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import manifest from '../../package.json' with { type: 'json' };
import { Comparer, ChoiceChangedError, publicView, RunStore, RecordUnavailableError, defaultHome, createExampleRepo, exampleTask, DEFAULT_GENERATION_MS, CANDIDATE_LABELS, PICK_REASONS, } from '../core/index.js';
import { identitiesShown } from '../core/run-view.js';
import { sourceMissing } from '../core/copy-resources.js';
import { EMPTY_TRACE, traceView } from '../core/trace.js';
import { traceOf } from './trace.js';
import { commandResultText, parseAbInput } from './conversation.js';
import { profileProject } from '../core/project.js';
import { checkEnableGit, enableGit, resolveWorkspace } from '../core/workspace.js';
import { comparisonPlan, contextRequestOf, defaultPreferences, parseContextSelection, parsePreferences, parseUiSubmission, PreferencesStore } from './preferences.js';
import { buildConversationContext, ChangedContextSelectionError, CONTEXT_CHARS, listedEntries, MESSAGE_CHARS } from './conversation-context.js';
import { StepMemory, withComparisonNotes } from './step-memory.js';
import { historyPage, HistoryQueryError } from './history.js';
import { observedRoute, selectedRoute } from './routes.js';
import { createProjectProcess, projectRuntime } from './project-process.js';
import { currentNodeAsset, installNodeRuntime, MANAGED_NODE_VERSION, managedNodeDirectory, managedNodeForCommands, nodeInstallProgress, runtimeAdvice } from './managed-node.js';
import { conversationResolver, SessionAccessError } from './session.js';
import { readComparisonStatus } from './status.js';
import { synthesizeForCaller } from './synthesis.js';
import { withCurrentComparisonState } from './current-state.js';
import { assertComparisonActionRoutes, dispatchComparisonAction } from './action-access.js';
import { startToolComparison } from './start-tool.js';
import { hostCapabilities } from './capabilities.js';
import { HttpError, readBody, routeRejection } from './request.js';
export const name = 'agent-compare';
export const version = manifest.version;
// webServer/connection are optional: headless and SDK profiles have no Web UI,
// and the tools must still work there.
export const inject = ['tools', 'agents'];
const ROUTE = '/agent-compare/api';
const DELEGATION_TEXT = 'You are a delegated candidate agent for AgentCompare: your permission scope was fixed when you were started and cannot be widened from inside this session — operations that require approval are rejected automatically. Work only in your working directory under the host write policy. When the task needs access beyond that scope, do not retry the denied operation; state the limitation in your reply.';
/** A session started by AgentCompare (or any delegated child) must not start another comparison. */
/** Candidates and other delegated agents: they never receive or start the main conversation's comparisons. */
function isDelegated(agent) {
    const header = agent.session.header;
    return header?.origin === 'subagent' || (header?.delegationDepth ?? 0) > 0;
}
/** Aggregate only complete provider-reported counters. Cache counters are disjoint input. */
export function usageFromEvents(events) {
    const messages = events.filter(e => e.type === 'assistant/message');
    const valid = (n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
    const components = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens'];
    const usages = messages.map(e => {
        const raw = e.data?.usage;
        const u = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        const known = components.reduce((n, key) => n + (valid(u[key]) ? u[key] : 0), 0);
        // A provider may omit cache counters. Input + output cannot reconstruct its total.
        const totalTokens = valid(u.totalTokens) && Number.isSafeInteger(known) && u.totalTokens >= known ? u.totalTokens : undefined;
        return { ...u, totalTokens };
    });
    const sum = {};
    for (const key of [...components, 'totalTokens']) {
        if (!usages.length || !usages.every(u => valid(u[key])))
            continue;
        const value = usages.reduce((total, u) => total + u[key], 0);
        if (valid(value))
            sum[key] = value;
    }
    return Object.keys(sum).length ? { kind: 'reported', ...sum } : { kind: 'unknown', reason: 'the session reported no complete valid token counters' };
}
/** Last non-empty assistant message text, as DSH's own subagent result selects it. */
export function finalText(events) {
    let last;
    for (const e of events) {
        const content = e.type === 'assistant/message' ? e.data?.message?.content : undefined;
        if (content !== undefined && content.length > 0)
            last = content;
    }
    return (last ?? []).filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim();
}
/** Observed activity so far: model steps taken, the latest tool call, tokens reported. */
export function progressOf(events) {
    let steps = 0;
    let lastAction;
    for (const e of events) {
        if (e.type === 'step/start')
            steps++;
        if (e.type === 'tool/call' && typeof e.data?.name === 'string') {
            let target = '';
            try {
                const args = typeof e.data.arguments === 'string' ? JSON.parse(e.data.arguments) : (e.data.arguments ?? {});
                const raw = args.file_path ?? args.path ?? args.pattern ?? args.command ?? '';
                target = String(raw).replace(/^.*[\\/](src[\\/])/, '$1').replace(/\s+/g, ' ').slice(0, 100);
            }
            catch { /* arguments still streaming or not JSON */ }
            lastAction = target ? `${e.data.name} ${target}` : e.data.name;
        }
    }
    const usage = usageFromEvents(events);
    return { steps, ...(lastAction === undefined ? {} : { lastAction }), ...(usage.kind === 'reported' && usage.totalTokens !== undefined ? { tokens: usage.totalTokens } : {}) };
}
/** Map the epoch's last turn ending onto the subagent stop-reason vocabulary. */
export function stopReasonOf(events) {
    const ends = events.filter((e) => e.type === 'turn/end');
    const kind = ends.at(-1)?.data?.reason?.kind;
    if (ends.length === 0)
        return 'error';
    switch (kind) {
        case 'max-tokens': return 'max-tokens';
        case 'aborted':
        case 'interrupted': return 'aborted';
        case 'error': return 'error';
        case 'blocked': return 'refusal';
        case undefined:
        case 'completed': return 'completed';
        default: return 'error';
    }
}
/**
 * What the model service said when the epoch's last turn ended in an error,
 * after DSH's own retries: the provider's code and message, shortened.
 */
export function turnFailure(events) {
    const reason = events.filter((e) => e.type === 'turn/end').at(-1)?.data?.reason;
    if (reason?.kind !== 'error')
        return undefined;
    const error = (reason.error ?? reason.failure);
    const message = typeof error?.message === 'string' ? error.message.replace(/\s+/g, ' ').trim() : '';
    const code = typeof error?.code === 'string' ? error.code : '';
    const text = [code, message].filter(Boolean).join(' · ');
    return text ? text.slice(0, 300) : undefined;
}
/** The real path when it can be read (short names, junctions), otherwise the path as given. */
function realOrSelf(target) {
    try {
        return realpathSync.native(target);
    }
    catch {
        return target;
    }
}
/** Tools that write a file named by an argument. */
const FILE_WRITE_TOOLS = new Set(['write', 'edit', 'multi_edit', 'multiedit', 'apply_patch', 'notebook_edit']);
/**
 * Files a version's own tool calls wrote outside its working directory. The
 * host is asked to confine writes to the copy, but a relative path such as
 * `../B/index.html` has been seen to reach a sibling copy, so every completed
 * write is checked against the directory the version was given.
 */
export function writesOutside(events, cwd) {
    const calls = new Map();
    const failed = new Set();
    for (const e of events) {
        if (e.type === 'tool/call' && typeof e.data?.name === 'string' && FILE_WRITE_TOOLS.has(e.data.name.toLowerCase())) {
            let args;
            try {
                args = typeof e.data.arguments === 'string' ? JSON.parse(e.data.arguments) : e.data.arguments;
            }
            catch {
                continue;
            }
            const raw = args?.file_path ?? args?.path ?? args?.notebook_path;
            if (typeof raw !== 'string' || !raw.trim())
                continue;
            const target = path.resolve(cwd, raw);
            if (!insideDirectory(cwd, target) && !insideDirectory(realOrSelf(cwd), realOrSelf(target)))
                calls.set(String(e.data.callId ?? `call-${calls.size}`), target);
        }
        else if (e.type === 'tool/result') {
            const message = e.data?.message ?? {};
            if (message.isError === true)
                failed.add(String(message.toolCallId ?? message.source?.callId ?? ''));
        }
    }
    return [...new Set([...calls].filter(([id]) => !failed.has(id)).map(([, target]) => target))].slice(0, 50);
}
/** The conversation's folder no longer exists; the settings strip says so instead of failing. */
export const FOLDER_MISSING = '找不到这个对话的文件夹，它可能已被移动或删除。请在 DSH 中打开现有文件夹里的对话。';
/** The /ab command was stopped before the comparison was admitted. */
export const COMMAND_STOPPED = '比较在开始前停止了：这条命令被中断（例如页面关闭、刷新或点了停止），没有创建任何副本。请重新发送需求。';
/** How long a finished turn must stay finished, with nothing queued, before the candidate counts as done. */
export const SETTLE_MS = 800;
/** After a stop, how long to wait for the session to end its turn before sealing what it wrote. */
export const STOP_GRACE_MS = 15_000;
/** How long a session may sit idle, with nothing queued, before a turn that never began counts as over. */
export const UNSTARTED_MS = 10_000;
/**
 * Wait until the candidate's work is over. That is the moment its last turn
 * ends with nothing queued to start another, not the moment the whole session
 * goes idle: other plugins may keep a finished session busy for minutes (for
 * example writing memories), and the result does not depend on them. A stop
 * waits briefly for the turn to end, then returns so what was written can be
 * sealed even if the session never acknowledges the stop.
 */
export async function settled(child, start, signal, { poll = 200, settleMs = SETTLE_MS, graceMs = STOP_GRACE_MS, unstartedMs = UNSTARTED_MS } = {}) {
    const pending = () => (child.inbox?.nextTurn.length ?? 0) + (child.inbox?.nextStep.length ?? 0);
    let begun = false;
    const finished = () => {
        const events = child.session.snapshotEvents(start);
        let ended = -1, started = -1;
        events.forEach((event, index) => { if (event.type === 'turn/end')
            ended = index; if (event.type === 'turn/start' || event.type === 'step/start')
            started = index; });
        if (started >= 0 || ended >= 0)
            begun = true;
        return ended >= 0 && ended > started && pending() === 0;
    };
    // Idleness is asked afresh every poll, so a session that was idle a moment ago
    // and has since picked up queued work never counts as idle.
    let idle = false, asked = 0;
    const ask = () => {
        const mine = ++asked;
        idle = false;
        child.whenIdle().then(() => { if (mine === asked)
            idle = true; }, () => { if (mine === asked)
            idle = true; });
    };
    let stoppedAt;
    let quietSince;
    for (;;) {
        if (signal.aborted)
            stoppedAt ??= Date.now();
        if (finished()) {
            quietSince ??= Date.now();
            if (idle || stoppedAt !== undefined || Date.now() - quietSince >= settleMs)
                return;
        }
        else if (idle && pending() === 0) {
            // Idle with nothing queued and no turn end: nothing more will happen (the turn broke off,
            // or never started; a turn about to start gets longer, since not every host reports its queue).
            quietSince ??= Date.now();
            if (Date.now() - quietSince >= (begun ? settleMs : unstartedMs))
                return;
        }
        else
            quietSince = undefined;
        if (stoppedAt !== undefined && Date.now() - stoppedAt >= graceMs)
            return;
        ask();
        await new Promise(resolve => setTimeout(resolve, poll));
    }
}
/**
 * Runs one candidate in a fresh DSH session whose `cwd` is the candidate copy.
 * The session's sandbox mode is pinned to workspace-write and approvals to
 * `never`, the same policy DSH gives its own delegated children, but the write
 * root is the copy instead of the parent's project.
 */
export class IsolatedSessionRunner {
    agents;
    userMessage;
    isolation = 'own-root';
    constructor(agents, userMessage = async () => (await import(__rewriteRelativeImportExtension('@deepseek-ai/dsh-llm'))).createUserMessage) {
        this.agents = agents;
        this.userMessage = userMessage;
    }
    async run(req) {
        const parent = req.hostContext;
        if (parent === undefined)
            throw new Error('没有父会话：请在对话中发起比较');
        const createUserMessage = await this.userMessage();
        const route = req.route.model !== undefined ? req.route : selectedRoute(parent);
        const agentOptions = route.provider !== undefined && route.model !== undefined
            ? { provider: route.provider, model: route.model, ...(route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort }) }
            : undefined;
        const presets = parent.ctx.get('agentPresets');
        const agentPreset = presets?.composedPreset?.(parent.ctx);
        const handle = await this.agents.create({
            sessionId: randomUUID(),
            parentAgent: parent,
            meta: {
                cwd: req.cwd,
                parentSession: parent.session.id,
                isSeeded: false,
                origin: 'subagent',
                delegationDepth: (parent.session.header.delegationDepth ?? 0) + 1,
                ...(agentPreset === undefined ? {} : { agentPreset }),
            },
            ...(agentOptions === undefined ? {} : { agentOptions }),
            signal: req.signal,
            setup: (childCtx, child) => {
                child.session.append('sandbox/mode', { mode: 'workspace-write', source: 'delegation' });
                if (childCtx.get('approval') !== undefined)
                    child.session.append('approval/policy', { policy: 'never', source: 'delegation' });
                presets?.composeFrom?.(childCtx, parent.ctx);
                let order;
                try {
                    order = childCtx.systemPrompt?.getContextOrder?.('SUBAGENT_DELEGATION');
                }
                catch {
                    order = undefined;
                }
                childCtx.systemPrompt?.context({ name: 'agent-compare:candidate', ...(order === undefined ? {} : { order }), text: DELEGATION_TEXT });
            },
        });
        const child = handle.agent;
        const start = child.session.seq;
        const onAbort = () => { try {
            child.cancel({ kind: 'parent' });
        }
        catch { /* already stopped */ } };
        req.signal.addEventListener('abort', onAbort, { once: true });
        try {
            // A stop that landed while the session was being created would otherwise never reach it.
            if (req.signal.aborted)
                throw new Error('cancelled before the candidate started');
            child.followup(createUserMessage({ content: [{ type: 'text', text: req.prompt }], source: { kind: 'user' } }));
            const startedAt = Date.now();
            // Report what the session is doing while it works: activity, and every step so far.
            let seen = -1;
            const watch = req.onProgress === undefined ? undefined : setInterval(() => {
                const events = child.session.snapshotEvents(start);
                if (events.length === seen)
                    return;
                seen = events.length;
                try {
                    req.onProgress({ ...progressOf(events), trace: traceOf(events, startedAt) });
                }
                catch { /* progress is best effort */ }
            }, 1000);
            try {
                await settled(child, start, req.signal);
            }
            finally {
                if (watch !== undefined)
                    clearInterval(watch);
            }
            const events = child.session.snapshotEvents(start);
            const summary = finalText(events);
            const actual = observedRoute(child);
            const failure = req.signal.aborted ? undefined : turnFailure(events);
            const outside = writesOutside(events, req.cwd);
            return {
                stopReason: req.signal.aborted ? 'aborted' : stopReasonOf(events),
                ...(failure === undefined ? {} : { failure }),
                ...(outside.length ? { outsideWrites: outside } : {}),
                childId: child.session.id,
                ...(summary === '' ? {} : { summary }),
                usage: usageFromEvents(events),
                trace: traceOf(events, startedAt),
                ...(actual?.model === undefined ? {} : { actualRoute: { ...(actual.provider === undefined ? {} : { provider: actual.provider }), model: actual.model, ...(actual.reasoningEffort === undefined ? {} : { reasoningEffort: actual.reasoningEffort }) } }),
            };
        }
        finally {
            req.signal.removeEventListener('abort', onAbort);
            await handle.dispose().catch(() => { });
        }
    }
}
/** Experimental fallback: a `ctx.subagents` child, whose write root is the parent's project. */
class SubagentRunner {
    subagents;
    provider;
    isolation = 'shared-root';
    constructor(subagents, provider) {
        this.subagents = subagents;
        this.provider = provider;
    }
    async run(req) {
        const parent = req.hostContext;
        if (parent === undefined)
            throw new Error('没有父会话：请在对话中发起比较');
        const agentOptions = req.route.provider !== undefined && req.route.model !== undefined
            ? { provider: req.route.provider, model: req.route.model, ...(req.route.reasoningEffort === undefined ? {} : { reasoningEffort: req.route.reasoningEffort }) }
            : undefined;
        const activation = await this.subagents.startActivation({
            provider: this.provider,
            label: `AgentCompare ${req.label}`,
            request: { prompt: [{ type: 'text', text: req.prompt }], parent, cwd: req.cwd, signal: req.signal, ...(agentOptions === undefined ? {} : { agentOptions }) },
            signal: req.signal,
            // We present the result ourselves; no completion notice is injected into the parent conversation.
            delivery: 'caller',
        });
        const onAbort = () => { void activation.dispose(); };
        req.signal.addEventListener('abort', onAbort, { once: true });
        if (req.signal.aborted)
            onAbort();
        try {
            const result = await activation.result;
            const summary = result.output.filter((b) => b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('\n').trim();
            return {
                stopReason: result.stopReason,
                childId: activation.childId,
                ...(summary === '' ? (result.diagnostic === undefined ? {} : { summary: result.diagnostic }) : { summary }),
                usage: { kind: 'unknown', reason: 'the DSH subagent result does not report token usage' },
            };
        }
        finally {
            req.signal.removeEventListener('abort', onAbort);
        }
    }
}
export function brief(r) {
    const v = publicView(r);
    const choice = v.choice?.pick;
    const adoption = v.adoption === undefined
        ? undefined
        : { state: v.adoption.state, mode: v.adoption.mode, ...(v.adoption.message === undefined ? {} : { message: v.adoption.message }) };
    return {
        runId: v.runId,
        state: v.state,
        mode: v.mode,
        isolation: v.isolation,
        baselineDirty: v.baseline.dirty,
        canSynthesize: v.canSynthesize,
        acceptance: v.acceptance.checks,
        ...(v.checksFavoured === undefined ? {} : { checksFavoured: v.checksFavoured }),
        ...(choice === undefined ? {} : { choice }),
        ...(adoption === undefined ? {} : { adoption }),
        candidates: v.candidates.map((c) => {
            const previewUrl = c.previewUrl;
            const checks = c.checks?.map((k) => `${k.name}:${k.outcome}`);
            const error = c.error?.message.split('\n')[0];
            return {
                label: c.label,
                stage: c.stage,
                ...(previewUrl === undefined ? {} : { previewUrl }),
                ...(checks === undefined ? {} : { checks }),
                ...(c.verdict?.eligible === undefined ? {} : { eligible: c.verdict.eligible }),
                ...(c.verdict?.reasons === undefined ? {} : { blockers: c.verdict.reasons }),
                ...(c.patchStats ? { files: c.patchStats.files } : {}),
                ...(error === undefined ? {} : { error }),
                ...(c.strategy === undefined ? {} : { strategy: c.strategy.title }),
            };
        }),
    };
}
export async function apply(ctx, config = {}) {
    const { defineTool } = (await import(__rewriteRelativeImportExtension('@deepseek-ai/dsh-tools')));
    const agents = ctx.get('agents');
    const subagents = ctx.get('subagents');
    let runner;
    if (config.isolation !== 'shared-root' && typeof agents?.create === 'function')
        runner = new IsolatedSessionRunner(agents);
    else if (subagents !== undefined) {
        runner = new SubagentRunner(subagents, config.provider ?? 'spawn');
        if (config.isolation !== 'shared-root')
            ctx.logger.warn('agent-compare: no agent factory on this host; falling back to shared-root subagents (escapes are detected, not prevented)');
    }
    else
        throw new Error('agent-compare needs ctx.agents (or ctx.subagents) to run candidates');
    const environmentContract = import(__rewriteRelativeImportExtension('@deepseek-ai/dsh-subprocess')).then(service => typeof service.scrubbedParentEnv === 'function', () => false);
    const runtimeVersion = import(__rewriteRelativeImportExtension('@deepseek-ai/dsh-app-boot')).then(service => typeof service.getDshRuntimeVersion === 'function' ? service.getDshRuntimeVersion() : undefined).catch(() => undefined);
    const capabilities = async () => hostCapabilities({
        isolation: runner.isolation,
        agents,
        subagents,
        sandbox: ctx.get('sandbox'),
        commands: ctx.get('commands'),
        sessionController: ctx.get('sessionController'),
        scrubbedParentEnv: await environmentContract,
    });
    const store = new RunStore(config.home ?? defaultHome());
    ctx.effect(() => ctx.on('system-prompt/assemble', (_assembly, context, next) => withCurrentComparisonState(context, next, {
        latest: async (sessionId) => (await store.list()).filter(record => record.sessionId === sessionId).sort((a, b) => b.updatedAt - a.updatedAt || b.rev - a.rev)[0],
        warn: message => ctx.logger.warn(message),
    })), 'agent-compare: current state in scoped prompt assembly');
    const preferences = new PreferencesStore(store, defaultPreferences(config.generationMinutes ?? 30));
    // Each milestone of a run becomes one model-facing note in its conversation,
    // so the conversation remembers what was compared, chosen and adopted. The
    // note enters the conversation's own next step (see StepMemory).
    const memory = new StepMemory({
        records: async (sessionId) => (await store.list()).filter(record => record.sessionId === sessionId),
        createMessage: async () => {
            try {
                return (await import(__rewriteRelativeImportExtension('@deepseek-ai/dsh-llm'))).createUserMessage;
            }
            catch {
                return undefined;
            }
        },
    });
    ctx.effect(() => ctx.on('agent/pre-step', (payload, next) => withComparisonNotes(payload, next, {
        memory, delegated: isDelegated, warn: message => ctx.logger.warn(message),
    })), 'agent-compare: comparison notes in conversation steps');
    const bundledPnpm = () => ctx.get('profileContext')?.packageManager;
    const comparer = new Comparer({
        store,
        runner,
        version,
        prepareProjectProcess: createProjectProcess(() => ctx.get('sandbox'), undefined, undefined, bundledPnpm, 'auto', () => managedNodeForCommands(store.home)),
        generationMs: (config.generationMinutes ?? DEFAULT_GENERATION_MS / 60_000) * 60_000,
        maxActiveRuns: config.maxActiveRuns ?? 1,
        onRecoveryIssue: issue => ctx.logger.warn(`agent-compare: ${issue.runId}: ${issue.message}`),
    });
    // `example` lets the card offer a repeat that creates a fresh example repository instead of using the conversation's project.
    /**
     * `synced`: the log holds the current fact. The existing `next-message` wire value means queued.
     * A conversation that is not open has no log to read here, so its state is not claimed either way.
     */
    const memoryState = (record) => {
        if (!record.sessionId)
            return undefined;
        const agent = agents?.list().find(candidate => candidate.session.id === record.sessionId);
        const delivered = agent ? memory.delivered(agent.session, record) : undefined;
        return delivered === undefined ? undefined : delivered ? 'synced' : 'next-message';
    };
    /** Results the conversation's log does not hold yet; the next comparison should still know them. */
    const pendingNotes = async (session) => {
        try {
            return (await memory.pending(session, 'recent')).map(note => note.text);
        }
        catch (error) {
            ctx.logger.warn(`agent-compare: pending comparison notes unavailable: ${error.message}`);
            return [];
        }
    };
    const present = async (record) => {
        const conversationMemory = memoryState(record);
        return { ...publicView(record), example: insideDirectory(store.examplesDir, record.baseline.repoRoot), ...(conversationMemory ? { conversationMemory } : {}), control: await comparer.control(record) };
    };
    ctx.effect(() => () => comparer.dispose(), 'agent-compare: stop previews and candidates');
    const recovered = await comparer.recover();
    if (recovered.length > 0)
        ctx.logger.info(`agent-compare: settled ${recovered.length} unfinished run(s) after restart`);
    const repoFor = async (agent, signal) => {
        const wd = (agent.ctx.get('workingDirectory') ?? ctx.get('workingDirectory'));
        if (wd === undefined)
            throw new Error('workingDirectory 服务不可用，无法确定项目目录');
        return wd.ensure(agent, signal);
    };
    /** Freeze the parent's current route so a mid-run model switch cannot split the pair. */
    const currentRoute = (agent) => {
        return selectedRoute(agent);
    };
    const guard = (agent) => {
        if (isDelegated(agent))
            throw new HttpError(403, '候选或子 Agent 不能再发起比较');
    };
    ctx.effect(() => ctx.tools.register(defineTool({
        name: 'agent_compare_start',
        description: 'Build two to four independent versions of one task (a UI, a page, files or an answer) in isolated copies, run and serve each, and run the same bound checks on each. ' +
            'Use it when the user asks to compare versions or styles, or wants to try several approaches before choosing; do not use it for bug fixes or refactors with a single right answer. ' +
            'Returns immediately after admission with a runId; generation, verification and previews continue in the conversation A|B card while the main conversation remains available. The saved number of versions, styles, blind or open comparison, models and time budget are reused unless explicitly overridden. The user then tries every version, picks one, and reviews adoption. Use agent_compare_status for progress; do not start another comparison to poll. In a blind comparison, never claim which style or model produced which version before the user has chosen.',
        parameters: {
            task: { type: 'string', required: true, description: 'The complete task, as the user stated it, plus every requirement and constraint. Every version receives exactly this text.' },
            time_limit_minutes: { type: 'number', description: 'Optional per-version generation budget, 5 to 120 minutes; defaults to the saved conversation setting.' },
            mode: { type: 'string', enum: ['same-model', 'cross-model'], description: 'Optional override; defaults to the saved comparison mode. Same-model gives each version a saved style; cross-model uses the saved model for each version.' },
            versions: { type: 'number', description: 'Optional number of versions, 2 to 4; defaults to the saved setting. More versions use more model usage.' },
        },
        output: {
            schema: { type: 'json' },
            render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
        },
        async execute(args, exec) {
            if (exec.agent === undefined)
                throw new Error('agent_compare_start must be called by an agent');
            if (isDelegated(exec.agent))
                return { error: 'A delegated or candidate agent cannot start another comparison.' };
            return startToolComparison(args, { ...exec, agent: exec.agent }, {
                preferences: sessionId => preferences.load(sessionId), currentRoute, repoFor,
                start: input => comparer.start(input),
                // A tool call has no ticked messages; a saved manual selection falls back to the recent exchanges.
                conversationContext: async (agent, saved) => buildConversationContext(agent.session.snapshotEvents(0), contextRequestOf(saved), await pendingNotes(agent.session)),
            });
        },
    })), 'agent-compare: agent_compare_start tool');
    ctx.effect(() => ctx.tools.register(defineTool({
        name: 'agent_compare_status',
        description: 'Report the state of an AgentCompare run (or the latest one for this main conversation): candidate stages, checks, adoption eligibility, the user\'s choice and adoption result. Reconcile interruption and owned previews when a previous host has exited. In a blind comparison, style and model names appear only after the user chose; an open comparison shows them throughout.',
        parameters: { run_id: { type: 'string', description: 'Run id; omit for the latest run of this conversation.' } },
        output: { schema: { type: 'json' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v, null, 2) }] },
        async execute(args, exec) {
            const status = await readComparisonStatus(comparer, exec.agent, args.run_id, exec.signal);
            return 'error' in status ? status : { ...brief(status.record), control: status.control };
        },
    })), 'agent-compare: agent_compare_status tool');
    ctx.effect(() => ctx.tools.register(defineTool({
        name: 'agent_compare_synthesize',
        description: 'Only when asked to combine the existing versions, generate a separate synthesis candidate in this conversation’s run. Optional preferences describe what to retain. This uses the current model and independent verification. It never chooses or adopts the result; use agent_compare_status to follow progress.',
        parameters: {
            run_id: { type: 'string', required: true, description: 'Run ID of the original comparison in this main conversation.' },
            preference: { type: 'string', description: 'Optional user preference (at most 500 characters), e.g. keep A’s layout and B’s keyboard behavior.' },
        },
        output: { schema: { type: 'json' }, render: (_a, v) => [{ type: 'text', text: JSON.stringify(v, null, 2) }] },
        async execute(args, exec) {
            return brief(await synthesizeForCaller(comparer, exec.agent, args.run_id, args.preference, currentRoute, exec.signal));
        },
    })), 'agent-compare: agent_compare_synthesize tool');
    ctx.inject(['commands'], (sub) => {
        const commands = sub.commands;
        sub.effect(() => commands.register({
            name: 'ab',
            description: 'A|B 对比：同一需求做 2–4 版，真跑、验收，盲选或公开对比，再采用到项目',
            input: { hint: '写下需求；模型、时长和示例在输入框上方选择' },
            handler: async ({ commandId, agent, rawInput, signal }) => {
                if (isDelegated(agent))
                    return { kind: 'error', text: '候选或子 Agent 不能再发起比较' };
                let input;
                let exampleKind = 'quick';
                let windowsProcessCompat = 'auto';
                let conversationContext;
                let plan;
                try {
                    const ui = parseUiSubmission(rawInput);
                    const saved = ui?.preferences ?? await preferences.load(agent.session.id);
                    exampleKind = saved.exampleKind ?? 'quick';
                    windowsProcessCompat = saved.windowsProcessCompat ?? 'auto';
                    input = ui ? { task: ui.task, example: ui.example } : parseAbInput(rawInput);
                    input = { ...input, minutes: input.minutes ?? saved.generationMinutes };
                    if (input.models && input.models.some((m) => !m.provider || !m.model))
                        throw new Error('请为每个模型写出完整的服务与模型，例如 deepseek/deepseek-chat');
                    plan = comparisonPlan(saved, currentRoute(agent), { ...(input.models ? { models: input.models } : {}), ...(input.versions ? { versions: input.versions } : {}) });
                    // The built-in example is a separate repository; this conversation's history does not describe it.
                    if (!input.example)
                        conversationContext = buildConversationContext(agent.session.snapshotEvents(0), contextRequestOf(saved, ui?.contextIds, ui?.contextDigests), await pendingNotes(agent.session));
                }
                catch (error) {
                    return { kind: 'error', text: error.message };
                }
                if (!input.example && input.task.trim() === '')
                    return { kind: 'error', text: '请在输入框中写下要比较的需求，或点击「试跑示例」。' };
                try {
                    const r = await comparer.start({
                        repo: input.example ? await createExampleRepo(store.examplesDir, undefined, exampleKind) : await repoFor(agent, signal),
                        task: input.task.trim() === '' ? exampleTask(exampleKind) : input.task,
                        ...plan,
                        hostContext: agent,
                        sessionId: agent.session.id,
                        origin: { kind: 'command', id: commandId },
                        windowsProcessCompat,
                        ...(conversationContext ? { conversationContext } : {}),
                        ...(input.minutes === undefined ? {} : { generationMs: input.minutes * 60_000 }),
                    });
                    return { kind: 'success', text: commandResultText(r.runId) };
                }
                catch (error) {
                    // DSH stops a command when its page closes or the user stops it; the
                    // platform's own abort message says nothing about what to do next.
                    if (error.name === 'AbortError')
                        return { kind: 'error', text: COMMAND_STOPPED };
                    return { kind: 'error', text: error.message };
                }
            },
        }), 'agent-compare: /ab command');
    });
    const runIdOf = (b) => {
        const id = b.runId;
        if (typeof id !== 'string' || !/^[0-9a-f]{8}$/.test(id))
            throw new HttpError(400, 'runId is required');
        return id;
    };
    /**
     * What the settings strip says about this conversation's directory. Every
     * directory can be compared. `supported: false` remains only where a Node
     * project's own package manager cannot run: both versions would fail
     * before showing anything, so no model is asked.
     */
    const describeProject = async (cwd) => {
        // A conversation outlives its folder: a moved or deleted folder is a state
        // to explain, not a server error.
        if (cwd?.trim() && !existsSync(path.resolve(cwd)))
            return { path: path.resolve(cwd), supported: false, workspace: 'folder', reason: FOLDER_MISSING };
        const workspace = await resolveWorkspace(cwd);
        if (workspace.kind === 'folder')
            return { path: workspace.folder ?? '', supported: true, workspace: 'folder', canEnableGit: workspace.folder !== undefined };
        const dir = workspace.projectPath ? path.join(workspace.root, ...workspace.projectPath.split('/')) : workspace.root;
        const profiled = await profileProject(dir);
        const info = profiled.info;
        const base = {
            path: dir, supported: true, workspace: 'repository', profile: profiled.profile,
            ...(workspace.projectPath ? { projectPath: workspace.projectPath } : {}), ...(profiled.script ? { script: profiled.script } : {}),
            ...(profiled.note ? { packageNote: profiled.note } : {}), ...(info.warning ? { warning: info.warning } : {}),
        };
        if (!['vite', 'node-web', 'node'].includes(profiled.profile))
            return base;
        if (process.platform === 'win32' && info.packageManager === 'pnpm' && Number(info.packageManagerVersion?.split('.')[0]) >= 12) {
            return { ...base, supported: false, reason: '项目声明的 pnpm 12+ 在 Windows 上需要写入系统存储锁目录，当前宿主沙箱尚不支持；不会自动换版本或放宽权限。可试跑内置示例，需求草稿会保留。' };
        }
        const { found, runtime } = await projectRuntime(info.packageManager, dir, { pnpm: bundledPnpm(), managedNode: () => managedNodeForCommands(store.home), systemPath: process.env.PATH ?? process.env.Path });
        const install = currentNodeAsset() ? { version: MANAGED_NODE_VERSION, path: managedNodeDirectory(store.home) } : undefined;
        return { ...base, ...runtimeAdvice({ packageManager: info.packageManager, commandFound: found, ...(runtime ? { runtime } : {}), ...(install ? { install } : {}) }) };
    };
    const label = (v) => (CANDIDATE_LABELS.includes(v) ? v : undefined);
    const reviewedPick = (v) => {
        if (v === undefined)
            return undefined; // older clients can still review/adopt originals
        const pick = label(v);
        if (!pick)
            throw new HttpError(400, 'expectedPick must name the reviewed candidate');
        return pick;
    };
    const resolveConversation = conversationResolver({ attached: () => agents?.list() ?? [], controller: () => ctx.get('sessionController'), guard });
    const agentFor = (b, signal) => resolveConversation(b.sessionId, signal);
    const view = async (runId) => {
        const r = await comparer.observe(runId);
        if (r === undefined)
            throw new HttpError(404, 'unknown run');
        return present(r);
    };
    const routeOf = (v) => {
        if (v === null || typeof v !== 'object')
            return undefined;
        const o = v;
        return typeof o.model === 'string' && o.model !== '' ? { ...(typeof o.provider === 'string' ? { provider: o.provider } : {}), model: o.model } : undefined;
    };
    const api = {
        // Lets the interface notice it was updated while DSH still runs an older backend.
        async version() { return { pluginVersion: version }; },
        async preferences(b, signal) {
            const agent = await agentFor(b, signal);
            return b.value === undefined ? preferences.load(agent.session.id) : preferences.save(agent.session.id, b.value);
        },
        async setup(b, signal) {
            const agent = await agentFor(b, signal);
            const project = await describeProject(agent.session.header.cwd);
            return { hostVersion: version, pluginVersion: version, dshVersion: await runtimeVersion, projectProcess: { platform: process.platform, windowsCompatControl: true }, features: { currentComparisonContext: 'scoped-assembly-v1' }, capabilities: await capabilities(), current: currentRoute(agent), project, generationMinutes: config.generationMinutes ?? DEFAULT_GENERATION_MS / 60_000 };
        },
        async installNode(b, signal) {
            await agentFor(b, signal);
            signal.throwIfAborted();
            try {
                return { version: (await installNodeRuntime(store.home, signal)).version };
            }
            catch (error) {
                if (signal.aborted)
                    throw error;
                throw new HttpError(409, error.message);
            }
        },
        async nodeInstallProgress() {
            return nodeInstallProgress() ?? {};
        },
        async list(b) {
            const page = await historyPage(store, b);
            // Copies of a deleted source can never be adopted again; history points them out so they can be released.
            const orphaned = async (record) => !record.copiesReleasedAt && record.isolation === 'own-root' && existsSync(store.copies(record.runId)) && await sourceMissing(record.baseline.repoRoot).catch(() => false);
            return { ...page, runs: await Promise.all(page.runs.map(async (record) => ({ ...await present(record), ...(await orphaned(record) ? { copiesOrphaned: true } : {}) }))), isolation: runner.isolation };
        },
        /** Recent visible conversation entries the user can tick for both candidates. */
        async contextEntries(b, signal) {
            const agent = await agentFor(b, signal);
            return { entries: listedEntries(agent.session.snapshotEvents(0)), limits: { messageChars: MESSAGE_CHARS, totalChars: CONTEXT_CHARS } };
        },
        /** Exactly what a submission with these settings would give both candidates. */
        async contextPreview(b, signal) {
            const agent = await agentFor(b, signal);
            // The settings being edited may not be saved yet; the request states them explicitly.
            const stored = await preferences.load(agent.session.id);
            let saved;
            try {
                saved = parsePreferences({ ...stored, ...(b.mode === undefined ? {} : { contextMode: b.mode }), ...(b.turns === undefined ? {} : { contextTurns: b.turns }) });
            }
            catch (error) {
                throw new HttpError(400, error.message);
            }
            let selection;
            try {
                selection = parseContextSelection(b.ids, b.digests);
            }
            catch (error) {
                throw new HttpError(400, error.message);
            }
            const notes = await pendingNotes(agent.session);
            try {
                return buildConversationContext(agent.session.snapshotEvents(0), contextRequestOf(saved, selection.contextIds, selection.contextDigests), notes) ?? null;
            }
            catch (error) {
                if (error instanceof ChangedContextSelectionError)
                    throw new HttpError(409, error.message);
                throw error;
            }
        },
        async latest(b) {
            if (typeof b.sessionId !== 'string' || !b.sessionId.trim() || b.sessionId.length > 500)
                throw new HttpError(400, '会话编号无效');
            const record = (await store.list()).find(record => record.sessionId === b.sessionId);
            return record ? present(record) : null;
        },
        async get(b) { return view(runIdOf(b)); },
        /**
         * Which styles this user tends to pick: for every finished, picked
         * same-model comparison, how often each style was offered and chosen.
         */
        async styleStats() {
            const stats = new Map();
            let comparisons = 0;
            for (const r of await store.list()) {
                const pick = r.choice?.pick;
                if (pick === undefined || pick === 'none' || pick === 'S' || r.mode !== 'same-model')
                    continue;
                comparisons++;
                for (const c of r.candidates) {
                    if (c.label === 'S' || c.stage !== 'ready')
                        continue;
                    const id = c.strategy.id === 'custom' ? 'custom' : c.strategy.id;
                    const entry = stats.get(id) ?? { id, title: id === 'custom' ? '自定义 · Custom' : c.strategy.title, picked: 0, offered: 0 };
                    entry.offered++;
                    if (c.label === pick)
                        entry.picked++;
                    stats.set(id, entry);
                }
            }
            return { comparisons, styles: [...stats.values()].sort((a, b) => b.picked - a.picked || b.picked / b.offered - a.picked / a.offered || a.id.localeCompare(b.id)) };
        },
        async models(b, signal) {
            const agent = await agentFor(b, signal);
            const controller = (agent.ctx.get('sessionController') ?? ctx.get('sessionController'));
            if (controller) {
                const catalog = await controller.modelCatalog();
                if (!catalog.groups.length && catalog.failures.length)
                    throw new HttpError(503, `模型列表读取失败：${catalog.failures.map(p => p.name).join('、')}；可以返回同一模型模式或稍后重试。`);
                return { current: currentRoute(agent), models: catalog.groups.flatMap(p => p.models.map(m => ({ provider: p.id, providerName: p.name, id: m.id, name: m.name }))) };
            }
            const llm = (agent.ctx.get('llm') ?? ctx.get('llm'));
            const models = [];
            for (const p of llm?.listProviders() ?? []) {
                const listed = await llm.listModels(p.id);
                for (const m of listed)
                    models.push({ provider: p.id, providerName: p.name ?? p.id, id: m.id, name: m.name });
            }
            return { current: currentRoute(agent), models };
        },
        async start(b, signal) {
            const agent = await agentFor(b, signal);
            const task = typeof b.task === 'string' ? b.task : '';
            const mode = b.mode === 'cross-model' ? 'cross-model' : 'same-model';
            const listed = Array.isArray(b.models) ? b.models.map(routeOf) : [];
            if (mode === 'cross-model' && (listed.length < 2 || listed.length > 4 || listed.some(route => route === undefined)))
                throw new HttpError(400, '请为每一版选择一个模型');
            const versions = b.versions === undefined ? undefined : Number(b.versions);
            const follows = typeof b.follows === 'string' && /^[0-9a-f]{8}$/.test(b.follows) ? b.follows : undefined;
            if (b.generationMinutes !== undefined && (typeof b.generationMinutes !== 'number' || !Number.isFinite(b.generationMinutes) || b.generationMinutes < 5 || b.generationMinutes > 120))
                throw new HttpError(400, '每版生成上限需要在 5 到 120 分钟之间');
            const minutes = b.generationMinutes;
            const saved = await preferences.load(agent.session.id);
            const windowsProcessCompat = b.windowsProcessCompat ?? saved.windowsProcessCompat ?? 'auto';
            if (windowsProcessCompat !== 'auto' && windowsProcessCompat !== 'off')
                throw new HttpError(400, 'Windows 进程兼容设置无效');
            if (b.exampleKind !== undefined && b.exampleKind !== 'quick' && b.exampleKind !== 'full')
                throw new HttpError(400, '示例类型无效');
            const exampleKind = b.exampleKind === 'full' ? 'full' : 'quick';
            let plan;
            try {
                plan = comparisonPlan(saved, currentRoute(agent), { mode, ...(mode === 'cross-model' ? { models: listed } : {}), ...(versions === undefined ? {} : { versions }) });
            }
            catch (error) {
                throw new HttpError(400, error.message);
            }
            const repo = b.example === true ? await createExampleRepo(store.examplesDir, undefined, exampleKind) : await repoFor(agent, signal);
            const r = await comparer.start({
                repo,
                task: b.example === true && task.trim() === '' ? exampleTask(exampleKind) : task,
                ...plan,
                hostContext: agent,
                sessionId: agent.session.id,
                ...(follows === undefined ? {} : { follows }),
                origin: { kind: 'panel' },
                windowsProcessCompat,
                ...(minutes === undefined ? {} : { generationMs: minutes * 60_000 }),
            });
            return present(r);
        },
        async synthesize(b, signal) {
            return present(await synthesizeForCaller(comparer, await agentFor(b, signal), runIdOf(b), b.preference, currentRoute, signal));
        },
        async reopenPreview(b) {
            const l = label(b.label);
            if (l === undefined)
                throw new HttpError(400, 'label must be A, B, C, D or S');
            return present(await comparer.reopenPreview(runIdOf(b), l));
        },
        async salvage(b) {
            const l = label(b.label);
            if (l === undefined)
                throw new HttpError(400, 'label must be A, B, C, D or S');
            return present(await comparer.salvage(runIdOf(b), l));
        },
        async retryVerification(b) {
            const l = label(b.label);
            if (l === undefined)
                throw new HttpError(400, 'label must be A, B, C, D or S');
            return present(await comparer.retryVerification(runIdOf(b), l));
        },
        async choose(b) {
            const pick = b.pick === 'none' ? 'none' : label(b.pick);
            if (pick === undefined)
                throw new HttpError(400, 'pick must be a candidate label or none');
            return present(await comparer.choose(runIdOf(b), pick, typeof b.note === 'string' ? b.note.slice(0, 500) : undefined));
        },
        /** Why the pick won: known reasons and a short note. The next step of the conversation hears it. */
        async explain(b) {
            if (!CANDIDATE_LABELS.includes(b.pick))
                throw new HttpError(400, 'pick must name the version being explained');
            const reasons = Array.isArray(b.reasons) ? b.reasons : [];
            if (reasons.length > PICK_REASONS.length || reasons.some(reason => !PICK_REASONS.includes(reason)))
                throw new HttpError(400, 'reasons must be known pick reasons');
            if (b.note !== undefined && typeof b.note !== 'string')
                throw new HttpError(400, 'note must be text');
            return present(await comparer.explainChoice(runIdOf(b), reasons, typeof b.note === 'string' ? b.note : undefined, b.pick));
        },
        async preflight(b) { return { ...await comparer.adoptPreflight(runIdOf(b), reviewedPick(b.expectedPick)), protectedWorktreeApply: true }; },
        async adopt(b) { return present(await comparer.adopt(runIdOf(b), b.mode === 'branch' ? 'branch' : b.mode === 'folder' ? 'folder' : 'worktree', reviewedPick(b.expectedPick))); },
        /**
         * Turn the conversation's folder into a Git repository so both versions
         * start from its files. `check: true` only reports whether it may.
         */
        async enableGit(b, signal) {
            const agent = await agentFor(b, signal);
            const cwd = agent.session.header.cwd;
            if (!cwd)
                throw new HttpError(400, '这条对话没有目录');
            if (b.check === true)
                return checkEnableGit(cwd);
            try {
                await enableGit(cwd);
            }
            catch (error) {
                throw new HttpError(409, error.message);
            }
            return describeProject(cwd);
        },
        /** One file a version wrote. Before the reveal only results judged by their files can be read. */
        async candidateFile(b) {
            const r = await comparer.get(runIdOf(b));
            const c = r?.candidates.find((x) => x.label === label(b.label));
            if (r === undefined || c === undefined)
                throw new HttpError(404, '没有这个候选');
            if (!identitiesShown(r) && c.result !== 'files')
                throw new HttpError(403, '选择之后才能查看改动');
            if (typeof b.path !== 'string' || !(c.touchedFiles ?? []).includes(b.path))
                throw new HttpError(404, '这一版没有写这个文件');
            return comparer.readResultFile(r.runId, c.label, b.path);
        },
        async cancelAdoption(b, signal) {
            const runId = runIdOf(b), record = await comparer.get(runId);
            if (!record)
                throw new HttpError(404, '没有这次比较');
            return present(await comparer.cancelAdoption(runId));
        },
        async revert(b) { return present(await comparer.revert(runIdOf(b))); },
        async recover(b) { return present(await comparer.recoverAdoption(runIdOf(b), b.action === 'keep' ? 'keep' : 'restore')); },
        async cancel(b) { const r = await comparer.cancel(runIdOf(b), label(b.label)); return r === undefined ? null : present(r); },
        async cleanup(b, signal) { return api.releaseCopies(b, signal); },
        async copyCleanupPlan(b, signal) {
            const agent = await agentFor(b, signal);
            const runId = runIdOf(b), record = await comparer.get(runId);
            if (!record)
                throw new HttpError(404, '没有这次比较');
            return { ...await comparer.copyCleanupPlan(runId, signal), otherSession: !record.sessionId || record.sessionId !== agent.session.id };
        },
        async releaseCopies(b, signal) {
            const agent = await agentFor(b, signal);
            const runId = runIdOf(b), record = await comparer.get(runId);
            if (!record)
                throw new HttpError(404, '没有这次比较');
            if (record.sessionId && record.sessionId !== agent.session.id && b.confirmOtherSession !== true)
                throw new HttpError(409, '这次比较属于另一个对话，请明确确认后再释放副本。');
            if (typeof b.token !== 'string')
                throw new HttpError(400, '请先查看本次副本清单');
            return present(await comparer.releaseCopies(runId, b.token));
        },
        async shot(b) {
            const r = await comparer.get(runIdOf(b));
            const c = r?.candidates.find((x) => x.label === label(b.label));
            const file = b.mobile === true ? c?.mobileScreenshot : c?.screenshot;
            if (file === undefined)
                throw new HttpError(404, 'no screenshot');
            return { dataUrl: `data:image/png;base64,${(await readFile(file)).toString('base64')}` };
        },
        /**
         * What a version did while it worked: thinking, tool calls and their
         * output. Before a blind pick, words that name its style are masked.
         * `summary: true` returns the counts and only the newest step, which says
         * what the version is doing while its steps are closed.
         */
        async trace(b) {
            const runId = runIdOf(b), r = await comparer.get(runId);
            const c = r?.candidates.find((x) => x.label === label(b.label));
            if (r === undefined || c === undefined)
                throw new HttpError(404, '没有这个候选');
            const stored = await comparer.readTrace(runId, c.label) ?? EMPTY_TRACE;
            const blind = !identitiesShown(r);
            return traceView(stored, { blind, ...(c.strategy ? { strategy: c.strategy } : {}), ...(blind && c.label === 'S' ? { synthesisCandidates: r.candidates } : {}), summary: b.summary === true });
        },
        async patch(b) {
            const r = await comparer.get(runIdOf(b));
            const c = r?.candidates.find((x) => x.label === label(b.label));
            if (r === undefined || c?.patchFile === undefined)
                throw new HttpError(404, 'no patch');
            // An open comparison shows every change from the start; a blind one after the pick.
            if (!identitiesShown(r))
                throw new HttpError(403, '选择之后才能查看改动');
            const text = await readFile(c.patchFile, 'utf8');
            return { sha256: c.patchSha256, truncated: text.length > 400_000, text: text.slice(0, 400_000) };
        },
    };
    assertComparisonActionRoutes(api);
    ctx.inject(['webServer', 'connection'], (web) => web.effect(() => web.webServer.register({
        kind: 'prefix',
        path: ROUTE,
        auth: 'required',
        handler: async (req, res, peer) => {
            const rejection = await routeRejection(req, web.connection, peer);
            if (rejection === 503)
                return json(res, 503, { ok: false, error: 'comparison route admission unavailable', code: 'comparison_route_unavailable' });
            if (rejection !== undefined)
                return json(res, rejection, { ok: false, error: 'forbidden', code: 'comparison_auth_required' });
            if (req.method !== 'POST')
                return json(res, 405, { ok: false, error: 'method not allowed' });
            const method = new URL(req.url ?? '/', 'http://dsh.internal').pathname.slice(ROUTE.length + 1);
            const handler = Object.hasOwn(api, method) ? api[method] : undefined;
            if (handler === undefined)
                return json(res, 404, { ok: false, error: `unknown method ${method}` });
            const ctl = new AbortController();
            res.once('close', () => { if (!res.writableEnded)
                ctl.abort(); });
            try {
                const body = await readBody(req);
                const value = await dispatchComparisonAction({ method, comparer, caller: () => agentFor(body, ctl.signal), runId: () => runIdOf(body), confirmation: body.confirmOtherSession, signal: ctl.signal }, () => handler(body, ctl.signal));
                json(res, 200, { ok: true, value });
            }
            catch (error) {
                const status = error instanceof HttpError || error instanceof SessionAccessError ? error.status : error instanceof HistoryQueryError ? 400 : error instanceof RecordUnavailableError || error instanceof ChoiceChangedError || error.name === 'BusyError' ? 409 : 500;
                json(res, status, { ok: false, error: error.message, ...(error instanceof HttpError && error.code ? { code: error.code } : {}) });
            }
        },
    }), 'agent-compare: /agent-compare/api routes'));
}
/** Whether `child` is `parent` or below it, compared the way the platform compares paths. */
export function insideDirectory(parent, child) {
    if (!child)
        return false;
    const fold = (value) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
    const relative = path.relative(fold(parent), fold(child));
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
function json(res, status, body) {
    if (res.headersSent)
        return;
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
}
