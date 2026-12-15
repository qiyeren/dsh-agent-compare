export const RUN_SCHEMA = 'agent-compare.run/v2';
export const RUN_COORDINATION = 'sqlite-run/v1';
export const LEGACY_SCHEMAS = ['agent-compare.run/v1'];
export const ORIGINAL_CANDIDATE_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const CANDIDATE_LABELS = [...ORIGINAL_CANDIDATE_LABELS, 'S'];
export const MAX_SYNTHESIS_PREFERENCE = 500;
export const MIN_CANDIDATES = 2;
export const MAX_CANDIDATES = ORIGINAL_CANDIDATE_LABELS.length;
export function validTokenBudget(value) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= Math.floor(Number.MAX_SAFE_INTEGER / MAX_CANDIDATES);
}
export const PICK_REASONS = ['layout', 'look', 'interaction', 'wording', 'complete', 'robust', 'simple', 'fast'];
export const MAX_PICK_NOTE = 120;
