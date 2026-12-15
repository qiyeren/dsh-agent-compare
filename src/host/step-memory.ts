import type { RunRecord } from '../core/types.ts'
import { memoryNote, milestoneOf } from './conversation.ts'

/**
 * Conversation memory delivered inside the owning conversation's own steps.
 *
 * DSH admits durable context through the `agent/pre-step` waterfall: messages
 * returned there enter the request and the session log together. Queuing with
 * `agent.inject` from outside could miss a request whose batch was already
 * claimed, was discarded on cancellation, and needed the conversation to be
 * attached. Here every step of the owning conversation checks which current
 * comparison facts its log does not contain yet and adds them to that step.
 */
export interface MemorySession {
  readonly id: string
  readonly seq: number
  snapshotEvents(from: number): readonly { readonly type: string; readonly data?: unknown }[]
}

export interface PendingNote { readonly runId: string; readonly milestone: string; readonly text: string }

interface Scan { seq: number; readonly keys: Set<string> }

const NOTES_PER_STEP = 5

export class StepMemory {
  private readonly scans = new WeakMap<MemorySession, Scan>()

  constructor(private readonly deps: {
    /** Records owned by the conversation. */
    records(sessionId: string): Promise<readonly RunRecord[]>
    createMessage(): Promise<((message: unknown) => unknown) | undefined>
  }) {}

  /** Deliver older facts first. A candidate context instead requests the most recent pending facts. */
  async pending(session: MemorySession, order: 'oldest' | 'recent' = 'oldest'): Promise<PendingNote[]> {
    const records = (await this.deps.records(session.id)).filter(record => record.sessionId === session.id)
    if (records.length === 0) return []
    const keys = this.scan(session)
    const notes: PendingNote[] = []
    records.sort((a, b) => a.updatedAt - b.updatedAt || a.runId.localeCompare(b.runId))
    if (order === 'recent') records.reverse()
    for (const record of records) {
      const milestone = milestoneOf(record)
      if (!milestone || keys.has(`${record.runId}:${milestone}`)) continue
      const text = memoryNote(record)
      if (!text) continue
      notes.push({ runId: record.runId, milestone, text })
      if (notes.length === NOTES_PER_STEP) break
    }
    return order === 'recent' ? notes.reverse() : notes
  }

  /** Model-facing messages for the pending notes, or none when the host cannot build messages. */
  async messages(session: MemorySession): Promise<unknown[]> {
    const notes = await this.pending(session)
    if (notes.length === 0) return []
    const create = await this.deps.createMessage()
    if (!create) return []
    return notes.map(note => create({ content: [{ type: 'text', text: note.text }], source: { kind: 'agent-compare', runId: note.runId, milestone: note.milestone } }))
  }

  /** Whether the conversation's log already holds the record's current fact. */
  delivered(session: MemorySession, record: RunRecord): boolean | undefined {
    const milestone = milestoneOf(record)
    if (!milestone || !memoryNote(record)) return undefined
    return this.scan(session).has(`${record.runId}:${milestone}`)
  }

  /** Read only the log entries appended since the previous scan of this session. */
  private scan(session: MemorySession): Set<string> {
    // Reopening a log can give a new session object the same id and length.
    let state = this.scans.get(session)
    if (!state || session.seq < state.seq) { state = { seq: 0, keys: new Set() }; this.scans.set(session, state) }
    if (session.seq !== state.seq) {
      // Overlap the last scanned position: re-reading it is harmless for a set,
      // and no entry is skipped whether the host's `seq` counts entries or names the last one.
      for (const event of session.snapshotEvents(Math.max(0, state.seq - 1))) {
        if (event.type !== 'user/message') continue
        const source = agentCompareSource(event.data)
        if (source) state.keys.add(`${source.runId}:${source.milestone}`)
      }
      state.seq = session.seq
    }
    return state.keys
  }
}

export interface StepPayload<A> { readonly agent?: A; readonly step?: number; readonly signal?: AbortSignal }
export type StepDecision = { readonly kind: 'reject' } | { readonly kind: 'enter'; readonly messages: readonly unknown[] }

/**
 * The `agent/pre-step` waterfall: pending comparison facts go ahead of the
 * step's own messages, so the user's message stays the latest input. Only an
 * admitted step of a top-level conversation is changed; an unexpected payload
 * or a failure leaves the step exactly as the host decided.
 */
export async function withComparisonNotes<A extends { readonly session?: MemorySession }>(
  payload: StepPayload<A> | undefined,
  next: () => Promise<StepDecision>,
  deps: { memory: Pick<StepMemory, 'messages'>; delegated(agent: A): boolean; warn(message: string): void },
): Promise<StepDecision> {
  const decision = withoutMark(await next())
  try {
    const agent = payload?.agent
    if (decision?.kind !== 'enter' || !Array.isArray(decision.messages) || payload?.signal?.aborted || !agent?.session || deps.delegated(agent)) return decision
    const notes = await deps.memory.messages(agent.session)
    if (notes.length === 0 || payload?.signal?.aborted) return decision
    return { ...decision, messages: [...notes, ...decision.messages] }
  } catch (error) {
    // Memory is supplementary: a failure must never block the user's own request.
    deps.warn(`agent-compare: comparison notes unavailable for this step: ${(error as Error).message}`)
    return decision
  }
}

function agentCompareSource(value: unknown, depth = 0): { runId: string; milestone: string } | undefined {
  if (!value || typeof value !== 'object' || depth > 3) return undefined
  const object = value as Record<string, unknown>
  const source = object.source as Record<string, unknown> | undefined
  if (source?.kind === 'agent-compare' && typeof source.runId === 'string' && typeof source.milestone === 'string') return { runId: source.runId, milestone: source.milestone }
  for (const key of ['message', 'data', 'entry']) {
    const found = agentCompareSource(object[key], depth + 1)
    if (found) return found
  }
  return undefined
}

/** Marker message the /ab command queues in a blank conversation; the pre-step rejects it so DSH records an empty turn of its own. */
export const SESSION_MARK_TEXT = '[agent-compare:session-open]'
export function isSessionMark(message: unknown): boolean {
  return agentCompareSource(message)?.milestone === 'session-open'
}

/** A step whose only input is the marker is rejected; a marker queued beside real input is dropped and that input proceeds. */
function withoutMark(decision: StepDecision): StepDecision {
  if (decision?.kind !== 'enter' || !Array.isArray(decision.messages) || !decision.messages.some(isSessionMark)) return decision
  const rest = decision.messages.filter((m) => !isSessionMark(m))
  const onlyHostContext = rest.every(message => {
    const kind = (message as { source?: { kind?: unknown } } | null)?.source?.kind
    return kind === 'runtime-context' || kind === 'skill-catalog' || kind === 'time-context'
  })
  return onlyHostContext ? { kind: 'reject' } : { ...decision, messages: rest }
}

/** A conversation whose log holds no turn yet is still blank to DSH, even after a command ran in it. */
export function needsSessionMark(events: readonly { readonly type: string }[]): boolean {
  return !events.some((event) => event.type === 'turn/start')
}
