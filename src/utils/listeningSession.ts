import { stripTashkeel } from './arabic';

/**
 * Normalize Arabic item text into a stable comparison key so the same word/sentence
 * isn't repeated across filters or views once mastered (>80%) in a session.
 */
export function normalizeListeningSessionKey(textAr: string): string {
  return stripTashkeel(textAr)
    .replace(/[«»"'()[\]{}.,،؛:؟!\-—]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface DiversePickOptions<T extends { id: string }> {
  pool: T[];
  getText: (item: T) => string;
  masteredKeys: Set<string>;
  practicedKeys: Set<string>;
  retryScores: Record<string, number>;
  excludeIds?: Set<string>;
}

export interface DiversePickResult<T> {
  item: T | null;
  allMastered: boolean;
  eligibleCount: number;
  unpracticedCount: number;
  retryCount: number;
  masteredInPoolCount: number;
}

export function isItemInKeySet<T extends { id: string }>(
  item: T,
  getText: (item: T) => string,
  keySet: Set<string>
): boolean {
  if (keySet.has(item.id)) return true;
  const norm = normalizeListeningSessionKey(getText(item));
  return norm.length > 0 && keySet.has(norm);
}

export function getItemRetryScore<T extends { id: string }>(
  item: T,
  getText: (item: T) => string,
  retryScores: Record<string, number>
): number | undefined {
  if (typeof retryScores[item.id] === 'number') {
    return retryScores[item.id];
  }
  const norm = normalizeListeningSessionKey(getText(item));
  if (norm && typeof retryScores[norm] === 'number') {
    return retryScores[norm];
  }
  return undefined;
}

function pickRandomElement<T>(items: T[]): T | null {
  if (items.length === 0) return null;
  const idx = Math.floor(Math.random() * items.length);
  return items[idx] ?? items[0];
}

/**
 * Picks a diverse next item from `pool`:
 * 1. Strictly excludes all mastered items (>80%).
 * 2. Avoids repeating already-practiced items in the session while unpracticed items remain.
 * 3. Once all remaining unmastered items have been seen, prioritizes items with <=80% scores
 *    (picking from the lower-scoring subset with randomness so repetition stays focused yet varied).
 */
export function pickDiverseSessionItem<T extends { id: string }>({
  pool,
  getText,
  masteredKeys,
  practicedKeys,
  retryScores,
  excludeIds,
}: DiversePickOptions<T>): DiversePickResult<T> {
  const eligible = pool.filter((item) => !isItemInKeySet(item, getText, masteredKeys));
  const masteredInPoolCount = pool.length - eligible.length;

  if (eligible.length === 0) {
    return {
      item: null,
      allMastered: true,
      eligibleCount: 0,
      unpracticedCount: 0,
      retryCount: 0,
      masteredInPoolCount,
    };
  }

  const unpracticedAll = eligible.filter(
    (item) => !isItemInKeySet(item, getText, practicedKeys)
  );
  const retryAll = eligible.filter(
    (item) => typeof getItemRetryScore(item, getText, retryScores) === 'number'
  );

  let candidates = eligible;
  if (eligible.length > 1 && excludeIds && excludeIds.size > 0) {
    const filtered = eligible.filter((item) => !excludeIds.has(item.id));
    if (filtered.length > 0) {
      candidates = filtered;
    }
  }

  // Tier 1: Fresh unpracticed items in this session
  const unpracticed = candidates.filter(
    (item) => !isItemInKeySet(item, getText, practicedKeys)
  );
  if (unpracticed.length > 0) {
    return {
      item: pickRandomElement(unpracticed),
      allMastered: false,
      eligibleCount: eligible.length,
      unpracticedCount: unpracticedAll.length,
      retryCount: retryAll.length,
      masteredInPoolCount,
    };
  }

  // Tier 2: Items attempted with <= 80% needing focused retry (bias toward lowest scores)
  const retryCandidates = candidates
    .map((item) => ({
      item,
      score: getItemRetryScore(item, getText, retryScores),
    }))
    .filter((entry): entry is { item: T; score: number } => typeof entry.score === 'number');

  if (retryCandidates.length > 0) {
    retryCandidates.sort((a, b) => a.score - b.score);
    const focusSliceSize = Math.max(1, Math.ceil(retryCandidates.length / 2));
    const focusPool = retryCandidates.slice(0, focusSliceSize).map((e) => e.item);
    return {
      item: pickRandomElement(focusPool),
      allMastered: false,
      eligibleCount: eligible.length,
      unpracticedCount: 0,
      retryCount: retryAll.length,
      masteredInPoolCount,
    };
  }

  // Tier 3: Other unmastered candidates (e.g. skipped earlier without evaluation)
  return {
    item: pickRandomElement(candidates),
    allMastered: false,
    eligibleCount: eligible.length,
    unpracticedCount: 0,
    retryCount: 0,
    masteredInPoolCount,
  };
}
