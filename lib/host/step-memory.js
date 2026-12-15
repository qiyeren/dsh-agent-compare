import { memoryNote, milestoneOf } from './conversation.js';
const NOTES_PER_STEP = 5;
export class StepMemory {
    deps;
    scans = new WeakMap();
    constructor(deps) {
        this.deps = deps;
    }
    async pending(session, order = 'oldest') {
        const records = (await this.deps.records(session.id)).filter(record => record.sessionId === session.id);
        if (records.length === 0)
            return [];
        const keys = this.scan(session);
        const notes = [];
        records.sort((a, b) => a.updatedAt - b.updatedAt || a.runId.localeCompare(b.runId));
        if (order === 'recent')
            records.reverse();
        for (const record of records) {
            const milestone = milestoneOf(record);
            if (!milestone || keys.has(`${record.runId}:${milestone}`))
                continue;
            const text = memoryNote(record);
            if (!text)
                continue;
            notes.push({ runId: record.runId, milestone, text });
            if (notes.length === NOTES_PER_STEP)
                break;
        }
        return order === 'recent' ? notes.reverse() : notes;
    }
    async messages(session) {
        const notes = await this.pending(session);
        if (notes.length === 0)
            return [];
        const create = await this.deps.createMessage();
        if (!create)
            return [];
        return notes.map(note => create({ content: [{ type: 'text', text: note.text }], source: { kind: 'agent-compare', runId: note.runId, milestone: note.milestone } }));
    }
    delivered(session, record) {
        const milestone = milestoneOf(record);
        if (!milestone || !memoryNote(record))
            return undefined;
        return this.scan(session).has(`${record.runId}:${milestone}`);
    }
    scan(session) {
        let state = this.scans.get(session);
        if (!state || session.seq < state.seq) {
            state = { seq: 0, keys: new Set() };
            this.scans.set(session, state);
        }
        if (session.seq !== state.seq) {
            for (const event of session.snapshotEvents(Math.max(0, state.seq - 1))) {
                if (event.type !== 'user/message')
                    continue;
                const source = agentCompareSource(event.data);
                if (source)
                    state.keys.add(`${source.runId}:${source.milestone}`);
            }
            state.seq = session.seq;
        }
        return state.keys;
    }
}
export async function withComparisonNotes(payload, next, deps) {
    const decision = withoutMark(await next());
    try {
        const agent = payload?.agent;
        if (decision?.kind !== 'enter' || !Array.isArray(decision.messages) || payload?.signal?.aborted || !agent?.session || deps.delegated(agent))
            return decision;
        const notes = await deps.memory.messages(agent.session);
        if (notes.length === 0 || payload?.signal?.aborted)
            return decision;
        return { ...decision, messages: [...notes, ...decision.messages] };
    }
    catch (error) {
        deps.warn(`agent-compare: comparison notes unavailable for this step: ${error.message}`);
        return decision;
    }
}
function agentCompareSource(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 3)
        return undefined;
    const object = value;
    const source = object.source;
    if (source?.kind === 'agent-compare' && typeof source.runId === 'string' && typeof source.milestone === 'string')
        return { runId: source.runId, milestone: source.milestone };
    for (const key of ['message', 'data', 'entry']) {
        const found = agentCompareSource(object[key], depth + 1);
        if (found)
            return found;
    }
    return undefined;
}
export const SESSION_MARK_TEXT = '[agent-compare:session-open]';
export function isSessionMark(message) {
    return agentCompareSource(message)?.milestone === 'session-open';
}
function withoutMark(decision) {
    if (decision?.kind !== 'enter' || !Array.isArray(decision.messages) || !decision.messages.some(isSessionMark))
        return decision;
    const rest = decision.messages.filter((m) => !isSessionMark(m));
    const onlyHostContext = rest.every(message => {
        const kind = message?.source?.kind;
        return kind === 'runtime-context' || kind === 'skill-catalog' || kind === 'time-context';
    });
    return onlyHostContext ? { kind: 'reject' } : { ...decision, messages: rest };
}
export function needsSessionMark(events) {
    return !events.some((event) => event.type === 'turn/start');
}
