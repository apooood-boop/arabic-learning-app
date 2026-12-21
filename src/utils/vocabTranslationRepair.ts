import { enrichWordMeta, lookupFallbackWord, transliterateArabic } from '../data/fallbackLexicon';
import {
  AuthUser,
  ProficiencyLevel,
  SentencePair,
  VocabCard,
  WordAnalysis,
} from '../types/arabic';
import {
  applySmartPartialTashkeel,
  countArabicWords,
  formatMinimalArabicRoot,
  getCardPhraseMeta,
  inferArabicWordType,
  invalidateCachedArabicAudio,
  normalizeArabicWord,
  normalizeStandaloneArabicKey,
  normalizeStandaloneVocabWord,
  stripFinalIrabForSpeech,
  stripTashkeel,
} from './arabic';
import {
  analyzeArabicWordClient,
  analyzeArabicWordsBatchClient,
  type BatchAnalyzeWordRequestItem,
  isFakePlaceholderTranslation,
} from './geminiClient';
import { isSupabaseConfigured } from './supabaseClient';
import { upsertVocabCardsToCloudWithResult } from './supabaseSync';

export type VocabRepairField = 'translation' | 'examples' | 'root' | 'partOfSpeech';

export interface TranslationRepairRetryItem {
  cardId: string;
  word: string;
  reason: string;
}

export interface TranslationRepairFixedItem {
  cardId: string;
  word: string;
  englishMeaning: string;
  source: string;
  repairedFields?: VocabRepairField[];
}

export interface TranslationRepairProgress {
  total: number;
  completed: number;
  currentWord: string;
  fixedCount: number;
  retryCount: number;
  phase: 'translating' | 'waiting' | 'retrying' | 'syncing';
  waitSecondsRemaining?: number;
}

export interface TranslationRepairBreakdown {
  translations: number;
  examples: number;
  roots: number;
  partsOfSpeech: number;
  wordTypes?: number;
}

export interface TranslationRepairSummary {
  repairedAt: number;
  scannedCount: number;
  affectedCount: number;
  fixedCount: number;
  retryCount: number;
  geminiFailureReason?: string;
  fixedBreakdown?: TranslationRepairBreakdown;
  fixedWords: TranslationRepairFixedItem[];
  retryItems: TranslationRepairRetryItem[];
  supabaseAttempted: boolean;
  supabaseSynced: boolean;
  supabaseSyncedCount: number;
  supabaseError?: string;
}

const VALID_ARABIC_WORD_TYPES = new Set(['اسم', 'فعل', 'حرف', 'ظرف', 'صفة', 'ضمير']);
const GENERIC_POS_REGEX = /^(word|vocabulary|translation|meaning|unknown|n\/a|none|—|-)$/i;
const PLACEHOLDER_EXAMPLE_REGEX =
  /temporarily busy|مشغولة مؤقتًا|translation pending|pending translation|original sentence from your|from your beginner reading passage/i;

function extractMeaningText(
  value: { englishMeaning?: string; translation?: string } | null | undefined
): string {
  if (!value) return '';
  return value.englishMeaning?.trim() || value.translation?.trim() || '';
}

function isPhraseOrIdiomCard(
  card: Pick<
    VocabCard,
    'word' | 'wordWithTashkeel' | 'wordType' | 'partOfSpeech' | 'isPhrase' | 'phraseCategory'
  >
): boolean {
  if (card.isPhrase === true) return true;
  if (card.phraseCategory) return true;
  const pos = (card.partOfSpeech || '').trim().toLowerCase();
  if (/\b(phrase|idiom|collocation|expression|connector)\b/.test(pos)) return true;
  const arType = stripTashkeel((card.wordType || '').trim());
  if (/عبارة|تركيب|اصطلاح|ربط/.test(arType)) return true;
  return getCardPhraseMeta(card).isPhrase;
}

export function isCardMissingOrPlaceholderTranslation(
  card:
    | (Pick<VocabCard, 'englishMeaning'> &
        Partial<Pick<VocabCard, 'word' | 'wordWithTashkeel'> & { translation?: string }>)
    | null
    | undefined
): boolean {
  if (!card) return false;
  const meaning = extractMeaningText(card);
  if (!meaning) return true;
  if (isFakePlaceholderTranslation({ englishMeaning: meaning })) return true;

  if (
    /^translation pending/i.test(meaning) ||
    /tap translate or edit/i.test(meaning) ||
    /^pending translation/i.test(meaning) ||
    /^meaning unavailable/i.test(meaning) ||
    /^no translation/i.test(meaning) ||
    /^untranslated$/i.test(meaning) ||
    GENERIC_POS_REGEX.test(meaning) ||
    meaning === '...'
  ) {
    return true;
  }

  // Flag untranslated Arabic-only text or exact Arabic copy in englishMeaning
  const hasArabic = /[\u0600-\u06FF]/.test(meaning);
  const hasEnglishLetters = /[a-zA-Z]{2,}/.test(meaning);
  if (hasArabic && !hasEnglishLetters) {
    return true;
  }

  const arabicWord = stripTashkeel(card.wordWithTashkeel || card.word || '').trim();
  if (arabicWord && stripTashkeel(meaning) === arabicWord) {
    return true;
  }

  return false;
}

export function isExampleSentenceComplete(ex: Partial<SentencePair> | null | undefined): boolean {
  if (!ex) return false;
  const arabic = (ex.arabic || '').trim();
  const english = (ex.english || '').trim();
  if (!arabic || !english) return false;
  if (!/[\u0600-\u06FF]/.test(arabic)) return false;
  if (!/[a-zA-Z]{2,}/.test(english)) return false;
  if (PLACEHOLDER_EXAMPLE_REGEX.test(english) || PLACEHOLDER_EXAMPLE_REGEX.test(arabic)) {
    return false;
  }
  return true;
}

export function getVocabCardRepairIssues(card: VocabCard | null | undefined): VocabRepairField[] {
  if (!card) return [];
  const issues: VocabRepairField[] = [];

  if (isCardMissingOrPlaceholderTranslation(card)) {
    issues.push('translation');
  }

  const validExamples = Array.isArray(card.examples)
    ? card.examples.filter((ex) => isExampleSentenceComplete(ex))
    : [];
  if (validExamples.length === 0 || (!card.hasCustomEdits && validExamples.length < 2)) {
    issues.push('examples');
  }

  const isPhrase = isPhraseOrIdiomCard(card);
  const effectiveWordType = inferArabicWordType(card.wordType || card.partOfSpeech);
  const wordCount = countArabicWords(card.wordWithTashkeel || card.word || '');
  const expectsRoot =
    !isPhrase && effectiveWordType !== 'حرف' && effectiveWordType !== 'ضمير' && wordCount <= 1;
  if (expectsRoot && !formatMinimalArabicRoot(card.root)) {
    issues.push('root');
  }

  const rawWordType = stripTashkeel((card.wordType || '').trim());
  const rawPos = (card.partOfSpeech || '').trim();
  const hasValidWordType = Boolean(
    rawWordType &&
      (VALID_ARABIC_WORD_TYPES.has(rawWordType) ||
        (isPhrase && /عبارة|تركيب|اصطلاح|ربط/.test(rawWordType)))
  );
  const hasValidPos = Boolean(rawPos && !GENERIC_POS_REGEX.test(rawPos));
  if (!hasValidWordType || !hasValidPos) {
    // For phrases/idioms with a valid English category label (e.g. Phrase/Idiom), only flag if both are missing/invalid
    if (!(isPhrase && hasValidPos && !rawWordType)) {
      issues.push('partOfSpeech');
    }
  }

  return issues;
}

export function isCardNeedingRepair(card: VocabCard | null | undefined): boolean {
  return getVocabCardRepairIssues(card).length > 0;
}

export function filterCardsOwnedByUser(
  cards: VocabCard[],
  activeUser: AuthUser | null,
  allowedUserIds?: string[]
): VocabCard[] {
  if (!activeUser || activeUser.isGuest) return [];
  const validIds = new Set(
    [activeUser.id, ...(allowedUserIds || [])].filter(
      (id): id is string => Boolean(id && id !== 'guest-demo')
    )
  );
  return cards.filter((card) => !card.userId || validIds.has(card.userId));
}

const REPAIR_BATCH_SIZE = 5;
const REPAIR_CARD_DELAY_MS = 4500;
const REPAIR_QUOTA_RETRY_DELAY_MS = 18000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isQuotaExceededSignal(analysis?: WordAnalysis | null, err?: unknown): boolean {
  const extended = analysis as (WordAnalysis & { geminiError?: string }) | null | undefined;
  const haystack = [
    analysis?.notice || '',
    extended?.geminiError || '',
    err instanceof Error ? err.message : typeof err === 'string' ? err : '',
  ]
    .join(' ')
    .trim();
  return /\b429\b|RESOURCE_EXHAUSTED|quota|rate[- ]?limit|too many requests|free quota/i.test(
    haystack
  );
}

async function waitWithCountdown(
  totalMs: number,
  onTick: (remainingSeconds: number) => void
): Promise<void> {
  let remainingMs = Math.max(0, totalMs);
  while (remainingMs > 0) {
    onTick(Math.max(1, Math.ceil(remainingMs / 1000)));
    const stepMs = Math.min(1000, remainingMs);
    await delay(stepMs);
    remainingMs -= stepMs;
  }
}

function resolveTargetLevel(card: VocabCard): ProficiencyLevel {
  if (
    card.level === 'beginner' ||
    card.level === 'intermediate' ||
    card.level === 'advanced'
  ) {
    return card.level;
  }
  return 'intermediate';
}

function mergeRepairedExamples(
  existing: SentencePair[] | undefined,
  incoming: SentencePair[] | undefined
): SentencePair[] {
  const cleanExisting = Array.isArray(existing)
    ? existing.filter((ex) => isExampleSentenceComplete(ex))
    : [];
  const cleanIncoming = Array.isArray(incoming)
    ? incoming.filter((ex) => isExampleSentenceComplete(ex))
    : [];

  if (cleanIncoming.length === 0) {
    return cleanExisting.length > 0 ? cleanExisting : Array.isArray(existing) ? existing : [];
  }

  const seenArabic = new Set<string>();
  const merged: SentencePair[] = [];

  for (const ex of [...cleanExisting, ...cleanIncoming]) {
    const key = stripTashkeel(ex.arabic).replace(/\s+/g, ' ').trim();
    if (!key || seenArabic.has(key)) continue;
    seenArabic.add(key);
    merged.push({
      arabic: applySmartPartialTashkeel(ex.arabic.trim()),
      english: ex.english.trim(),
      contextLabel: ex.contextLabel?.trim(),
    });
    if (merged.length >= 2) break;
  }

  return merged.length > 0 ? merged : cleanIncoming.slice(0, 2);
}

export async function repairMissingCardTranslations(params: {
  activeUser: AuthUser | null;
  cards: VocabCard[];
  allowedUserIds?: string[];
  enforceUserOwnership?: boolean;
  analysisCache?: Record<string, WordAnalysis>;
  onCardsRepaired: (nextCards: VocabCard[]) => void;
  onAnalysisCacheRepaired?: (nextCache: Record<string, WordAnalysis>) => void;
  onProgress?: (progress: TranslationRepairProgress) => void;
}): Promise<{ nextCards: VocabCard[]; summary: TranslationRepairSummary }> {
  const safeCards = Array.isArray(params.cards) ? params.cards : [];

  if (params.enforceUserOwnership && (!params.activeUser || params.activeUser.isGuest)) {
    return {
      nextCards: safeCards,
      summary: {
        repairedAt: Date.now(),
        scannedCount: 0,
        affectedCount: 0,
        fixedCount: 0,
        retryCount: 0,
        fixedBreakdown: { translations: 0, examples: 0, roots: 0, partsOfSpeech: 0, wordTypes: 0 },
        fixedWords: [],
        retryItems: [],
        supabaseAttempted: false,
        supabaseSynced: false,
        supabaseSyncedCount: 0,
        supabaseError: 'Sign in with a personal account to repair and sync your flashcards.',
      },
    };
  }

  const scopedCards =
    params.activeUser && !params.activeUser.isGuest
      ? filterCardsOwnedByUser(safeCards, params.activeUser, params.allowedUserIds)
      : safeCards;

  const affectedEntries = scopedCards
    .map((card) => ({ card, issues: getVocabCardRepairIssues(card) }))
    .filter((entry) => entry.issues.length > 0);

  if (affectedEntries.length === 0) {
    const emptySummary: TranslationRepairSummary = {
      repairedAt: Date.now(),
      scannedCount: scopedCards.length,
      affectedCount: 0,
      fixedCount: 0,
      retryCount: 0,
      fixedBreakdown: { translations: 0, examples: 0, roots: 0, partsOfSpeech: 0, wordTypes: 0 },
      fixedWords: [],
      retryItems: [],
      supabaseAttempted: false,
      supabaseSynced: false,
      supabaseSyncedCount: 0,
    };
    return { nextCards: safeCards, summary: emptySummary };
  }

  const repairedById = new Map<string, VocabCard>();
  const fixedWords: TranslationRepairFixedItem[] = [];
  const retryItems: TranslationRepairRetryItem[] = [];
  const breakdown: TranslationRepairBreakdown = {
    translations: 0,
    examples: 0,
    roots: 0,
    partsOfSpeech: 0,
    wordTypes: 0,
  };

  const nextAnalysisCache: Record<string, WordAnalysis> = {};
  for (const [k, v] of Object.entries(params.analysisCache || {})) {
    if (!isFakePlaceholderTranslation(v)) {
      nextAnalysisCache[k] = v;
    }
  }
  let cacheTouched =
    Object.keys(nextAnalysisCache).length !==
    Object.keys(params.analysisCache || {}).length;

  let processedCount = 0;

  for (let batchStart = 0; batchStart < affectedEntries.length; batchStart += REPAIR_BATCH_SIZE) {
    const rawChunk = affectedEntries.slice(batchStart, batchStart + REPAIR_BATCH_SIZE);
    const chunk: Array<{
      card: VocabCard;
      issues: VocabRepairField[];
      displayWord: string;
      contextSentence: string;
      targetLevel: ProficiencyLevel;
    }> = [];

    for (const entry of rawChunk) {
      const displayWord = (entry.card.wordWithTashkeel || entry.card.word || '').trim();
      if (!displayWord) {
        retryItems.push({
          cardId: entry.card.id,
          word: '(empty)',
          reason: 'Card has no Arabic word text.',
        });
        processedCount += 1;
        continue;
      }
      const contextSentence =
        entry.card.examples?.find((ex) => ex?.arabic?.trim())?.arabic?.trim() || displayWord;
      chunk.push({
        card: entry.card,
        issues: entry.issues,
        displayWord,
        contextSentence,
        targetLevel: resolveTargetLevel(entry.card),
      });
    }

    if (chunk.length === 0) {
      continue;
    }

    const batchLabel =
      chunk.length === 1
        ? chunk[0].displayWord
        : `${chunk[0].displayWord} (+${chunk.length - 1})`;

    if (batchStart > 0) {
      await waitWithCountdown(REPAIR_CARD_DELAY_MS, (waitSecondsRemaining) => {
        params.onProgress?.({
          total: affectedEntries.length,
          completed: processedCount,
          currentWord: batchLabel,
          fixedCount: fixedWords.length,
          retryCount: retryItems.length,
          phase: 'waiting',
          waitSecondsRemaining,
        });
      });
    }

    params.onProgress?.({
      total: affectedEntries.length,
      completed: processedCount,
      currentWord: batchLabel,
      fixedCount: fixedWords.length,
      retryCount: retryItems.length,
      phase: 'translating',
    });

    const batchRequestItems: BatchAnalyzeWordRequestItem[] = chunk.map((item) => {
      const phraseMeta = getCardPhraseMeta({
        word: item.displayWord,
        wordWithTashkeel: item.displayWord,
        wordType: item.card.wordType,
        partOfSpeech: item.card.partOfSpeech,
        isPhrase: item.card.isPhrase,
        phraseCategory: item.card.phraseCategory,
      });
      return {
        id: item.card.id,
        word: item.displayWord,
        contextSentence: item.contextSentence,
        level: item.targetLevel,
        isPhrase: phraseMeta.isPhrase,
        phraseCategory: phraseMeta.isPhrase ? phraseMeta.category : undefined,
      };
    });

    const batchResults: Record<string, WordAnalysis> = {};
    let batchEndpointUnavailable = false;
    let batchRetried = false;
    let batchQuotaExceeded = false;
    let batchErrorMessage: string | undefined;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const missingItems = batchRequestItems.filter((req) => !batchResults[req.id]);
      if (missingItems.length === 0) break;

      const batchRes = await analyzeArabicWordsBatchClient(missingItems);
      batchEndpointUnavailable = Boolean(batchRes.endpointUnavailable);
      batchErrorMessage = batchRes.errorMessage || batchErrorMessage;

      for (const [id, value] of Object.entries(batchRes.results || {})) {
        if (value && !isFakePlaceholderTranslation(value)) {
          batchResults[id] = value;
        }
      }

      const hitQuota =
        Boolean(batchRes.quotaExceeded) ||
        isQuotaExceededSignal(null, batchRes.errorMessage);
      batchQuotaExceeded = hitQuota;

      if (batchEndpointUnavailable) {
        break;
      }

      if (hitQuota && attempt === 0) {
        batchRetried = true;
        await waitWithCountdown(REPAIR_QUOTA_RETRY_DELAY_MS, (waitSecondsRemaining) => {
          params.onProgress?.({
            total: affectedEntries.length,
            completed: processedCount,
            currentWord: batchLabel,
            fixedCount: fixedWords.length,
            retryCount: retryItems.length,
            phase: 'retrying',
            waitSecondsRemaining,
          });
        });
        params.onProgress?.({
          total: affectedEntries.length,
          completed: processedCount,
          currentWord: batchLabel,
          fixedCount: fixedWords.length,
          retryCount: retryItems.length,
          phase: 'translating',
        });
        continue;
      }

      break;
    }

    const batchExhaustedQuota = batchQuotaExceeded && batchRetried;

    for (const item of chunk) {
      const { card, issues, displayWord, contextSentence, targetLevel } = item;

      params.onProgress?.({
        total: affectedEntries.length,
        completed: processedCount,
        currentWord: displayWord,
        fixedCount: fixedWords.length,
        retryCount: retryItems.length,
        phase: 'translating',
      });

      try {
        let analysis: WordAnalysis | null = batchResults[card.id] ?? null;
        let lastAttemptError: unknown = null;

        // Fall back to single-card endpoint only when the batch endpoint is unavailable
        // or when a card was omitted without exhausting the batch quota retry.
        if (!analysis && (batchEndpointUnavailable || !batchExhaustedQuota)) {
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              analysis = await analyzeArabicWordClient({
                word: displayWord,
                contextSentence,
                level: targetLevel,
                bypassCache: true,
              });
              lastAttemptError = null;
            } catch (attemptErr) {
              analysis = null;
              lastAttemptError = attemptErr;
            }

            const hitQuota =
              lastAttemptError !== null
                ? isQuotaExceededSignal(null, lastAttemptError)
                : isFakePlaceholderTranslation(analysis) && isQuotaExceededSignal(analysis);

            if (hitQuota && attempt === 0 && !batchRetried) {
              batchRetried = true;
              await waitWithCountdown(REPAIR_QUOTA_RETRY_DELAY_MS, (waitSecondsRemaining) => {
                params.onProgress?.({
                  total: affectedEntries.length,
                  completed: processedCount,
                  currentWord: displayWord,
                  fixedCount: fixedWords.length,
                  retryCount: retryItems.length,
                  phase: 'retrying',
                  waitSecondsRemaining,
                });
              });
              params.onProgress?.({
                total: affectedEntries.length,
                completed: processedCount,
                currentWord: displayWord,
                fixedCount: fixedWords.length,
                retryCount: retryItems.length,
                phase: 'translating',
              });
              continue;
            }
            break;
          }
        }

        const lexiconMatch = lookupFallbackWord(
          displayWord,
          contextSentence,
          undefined,
          targetLevel
        );

        if (!analysis && !lexiconMatch) {
          if (batchExhaustedQuota) {
            retryItems.push({
              cardId: card.id,
              word: displayWord,
              reason:
                batchErrorMessage ||
                'Gemini API free quota temporarily exceeded — please retry shortly.',
            });
            processedCount += 1;
            continue;
          }
          throw lastAttemptError ?? new Error(batchErrorMessage || 'Failed to analyze card.');
        }

        const normalizedAnalysis: WordAnalysis | null = analysis
          ? {
              ...analysis,
              englishMeaning: extractMeaningText(
                analysis as WordAnalysis & { translation?: string }
              ),
            }
          : null;

        const resolvedAnalysis: WordAnalysis = normalizedAnalysis ?? {
          word: displayWord,
          wordWithTashkeel: lexiconMatch?.wordWithTashkeel || displayWord,
          vocalizedWord: lexiconMatch?.vocalizedWord || displayWord,
          transliteration: lexiconMatch?.transliteration || transliterateArabic(displayWord),
          englishMeaning: '',
          partOfSpeech: lexiconMatch?.partOfSpeech || card.partOfSpeech || 'Noun',
          wordType: lexiconMatch?.wordType || card.wordType,
          root: lexiconMatch?.root || card.root,
          examples: lexiconMatch?.examples || [],
          source: 'lexicon',
          notice:
            batchErrorMessage ||
            'Gemini API free quota temporarily exceeded — please retry shortly.',
        };

        const isGeminiValid =
          Boolean(normalizedAnalysis) && !isFakePlaceholderTranslation(normalizedAnalysis);

        // 1. Translation (always prefer englishMeaning, falling back to translation)
        const needsTranslation = issues.includes('translation');
        let nextMeaning = card.englishMeaning;
        let fixedTranslation = false;

        if (needsTranslation) {
          const geminiMeaning = isGeminiValid
            ? extractMeaningText(resolvedAnalysis as WordAnalysis & { translation?: string })
            : '';
          const lexiconMeaning =
            lexiconMatch && !isFakePlaceholderTranslation(lexiconMatch)
              ? extractMeaningText(lexiconMatch as WordAnalysis & { translation?: string })
              : '';
          const candidateMeaning = geminiMeaning || lexiconMeaning;

          if (
            candidateMeaning &&
            !isCardMissingOrPlaceholderTranslation({
              englishMeaning: candidateMeaning,
              word: card.word,
              wordWithTashkeel: card.wordWithTashkeel,
            })
          ) {
            nextMeaning = candidateMeaning;
            fixedTranslation = true;
          }
        }

        // 2. Word Type (نوع الكلمة) with fallback to Part of Speech
        const needsPos = issues.includes('partOfSpeech');
        const candidatePos =
          (isGeminiValid ? resolvedAnalysis.partOfSpeech?.trim() : '') ||
          lexiconMatch?.partOfSpeech?.trim() ||
          '';
        const candidateWordTypeRaw =
          (isGeminiValid ? resolvedAnalysis.wordType?.trim() : '') ||
          lexiconMatch?.wordType?.trim() ||
          candidatePos ||
          '';
        const currentPosValid =
          Boolean(card.partOfSpeech?.trim()) && !GENERIC_POS_REGEX.test(card.partOfSpeech.trim());
        const nextPartOfSpeech =
          currentPosValid && (card.hasCustomEdits || !needsPos)
            ? card.partOfSpeech
            : candidatePos && !GENERIC_POS_REGEX.test(candidatePos)
              ? candidatePos
              : card.partOfSpeech || 'Noun';

        const currentWordTypeClean = stripTashkeel((card.wordType || '').trim());
        const phraseMetaForRepair = getCardPhraseMeta({
          word: displayWord,
          wordWithTashkeel: displayWord,
          wordType: resolvedAnalysis.wordType || card.wordType || candidateWordTypeRaw,
          partOfSpeech: nextPartOfSpeech,
          isPhrase: card.isPhrase || resolvedAnalysis.isPhrase,
          phraseCategory: card.phraseCategory || resolvedAnalysis.phraseCategory,
        });
        const currentWordTypeValid = Boolean(
          currentWordTypeClean &&
            (VALID_ARABIC_WORD_TYPES.has(currentWordTypeClean) ||
              (phraseMetaForRepair.isPhrase && /عبارة|تركيب|اصطلاح|ربط/.test(currentWordTypeClean)))
        );
        const enrichedMeta = enrichWordMeta(
          displayWord,
          nextPartOfSpeech,
          currentWordTypeValid
            ? card.wordType
            : resolvedAnalysis.wordType || lexiconMatch?.wordType || candidateWordTypeRaw,
          card.root || resolvedAnalysis.root || lexiconMatch?.root
        );
        const nextWordType = phraseMetaForRepair.isPhrase
          ? phraseMetaForRepair.labelAr
          : currentWordTypeValid
            ? currentWordTypeClean
            : inferArabicWordType(
                resolvedAnalysis.wordType ||
                  lexiconMatch?.wordType ||
                  enrichedMeta.wordType ||
                  nextPartOfSpeech
              );
        const cleanNextWordType = stripTashkeel((nextWordType || '').trim());
        const hasValidNextWordType = Boolean(
          cleanNextWordType &&
            (VALID_ARABIC_WORD_TYPES.has(cleanNextWordType) ||
              (phraseMetaForRepair.isPhrase && /عبارة|تركيب|اصطلاح|ربط/.test(cleanNextWordType)))
        );
        const hasValidNextPos = Boolean(nextPartOfSpeech && !GENERIC_POS_REGEX.test(nextPartOfSpeech));
        const fixedWordType = needsPos && (hasValidNextWordType || hasValidNextPos);

        // 3. Arabic Root (الجذر) — skip phrases & idioms
        const needsRoot = issues.includes('root') && !phraseMetaForRepair.isPhrase;
        const existingRoot = formatMinimalArabicRoot(card.root);
        const candidateRoot =
          formatMinimalArabicRoot(resolvedAnalysis.root) ||
          formatMinimalArabicRoot(lexiconMatch?.root) ||
          formatMinimalArabicRoot(enrichedMeta.root);
        const nextRoot = existingRoot || candidateRoot || card.root || '';
        const fixedRoot = needsRoot && Boolean(formatMinimalArabicRoot(nextRoot));

        // 4. Contextual Examples
        const needsExamples = issues.includes('examples');
        const candidateExamplesSource =
          isGeminiValid && Array.isArray(resolvedAnalysis.examples) && resolvedAnalysis.examples.length > 0
            ? resolvedAnalysis.examples
            : lexiconMatch?.examples;
        const nextExamples = needsExamples
          ? mergeRepairedExamples(card.examples, candidateExamplesSource)
          : card.examples;
        const beforeValidCount = Array.isArray(card.examples)
          ? card.examples.filter((ex) => isExampleSentenceComplete(ex)).length
          : 0;
        const afterValidCount = Array.isArray(nextExamples)
          ? nextExamples.filter((ex) => isExampleSentenceComplete(ex)).length
          : 0;
        const fixedExamples = needsExamples && afterValidCount > beforeValidCount;

        const repairedFields: VocabRepairField[] = [];
        if (fixedTranslation) {
          repairedFields.push('translation');
          breakdown.translations += 1;
        }
        if (fixedExamples) {
          repairedFields.push('examples');
          breakdown.examples += 1;
        }
        if (fixedRoot) {
          repairedFields.push('root');
          breakdown.roots += 1;
        }
        if (fixedWordType) {
          repairedFields.push('partOfSpeech');
          breakdown.partsOfSpeech += 1;
          breakdown.wordTypes = (breakdown.wordTypes ?? 0) + 1;
        }

        if (repairedFields.length === 0) {
          retryItems.push({
            cardId: card.id,
            word: displayWord,
            reason:
              resolvedAnalysis.notice ||
              batchErrorMessage ||
              'Translation service temporarily busy — tap Retry to try again.',
          });
          processedCount += 1;
          continue;
        }

        const rawTashkeel =
          !card.hasCustomEdits && resolvedAnalysis.wordWithTashkeel?.trim()
            ? applySmartPartialTashkeel(
                normalizeStandaloneVocabWord(resolvedAnalysis.wordWithTashkeel, {
                  wordType: nextWordType,
                  partOfSpeech: nextPartOfSpeech,
                }) || resolvedAnalysis.wordWithTashkeel
              )
            : card.wordWithTashkeel;

        const nextWordWithTashkeel = rawTashkeel || card.wordWithTashkeel;
        const nextWord = card.hasCustomEdits
          ? card.word
          : stripTashkeel(nextWordWithTashkeel) || card.word;
        const nextKey = card.hasCustomEdits
          ? card.normalizedKey
          : normalizeStandaloneArabicKey(nextWordWithTashkeel) || card.normalizedKey;
        const nextVocalized = card.hasCustomEdits
          ? card.vocalizedWord
          : resolvedAnalysis.vocalizedWord?.trim() ||
            stripFinalIrabForSpeech(nextWordWithTashkeel, {
              wordType: nextWordType,
              partOfSpeech: nextPartOfSpeech,
            });

        if (nextWordWithTashkeel !== card.wordWithTashkeel) {
          invalidateCachedArabicAudio(card.wordWithTashkeel, 'word');
        }

        const phraseMeta = getCardPhraseMeta({
          word: nextWordWithTashkeel,
          wordWithTashkeel: nextWordWithTashkeel,
          wordType: resolvedAnalysis.wordType || nextWordType,
          partOfSpeech: nextPartOfSpeech,
          isPhrase: card.isPhrase || resolvedAnalysis.isPhrase,
          phraseCategory: card.phraseCategory || resolvedAnalysis.phraseCategory,
        });

        const resolvedPartOfSpeech =
          phraseMeta.isPhrase && !/idiom|connector|phrase/i.test(nextPartOfSpeech)
            ? phraseMeta.labelEn
            : nextPartOfSpeech;
        const resolvedWordType = phraseMeta.isPhrase ? phraseMeta.labelAr : nextWordType;

        const nextSimpleArabicMeaning =
          targetLevel === 'intermediate' || targetLevel === 'advanced'
            ? card.simpleArabicMeaning?.trim() ||
              (isGeminiValid ? resolvedAnalysis.simpleArabicMeaning?.trim() : '') ||
              lexiconMatch?.simpleArabicMeaning?.trim() ||
              undefined
            : undefined;

        const resolvedTransliteration =
          card.hasCustomEdits && card.transliteration?.trim()
            ? card.transliteration
            : resolvedAnalysis.transliteration?.trim() ||
              lexiconMatch?.transliteration?.trim() ||
              card.transliteration?.trim() ||
              transliterateArabic(nextVocalized || nextWordWithTashkeel);

        const updatedCard: VocabCard = {
          ...card,
          userId:
            card.userId ||
            (params.activeUser && !params.activeUser.isGuest ? params.activeUser.id : undefined),
          word: nextWord,
          wordWithTashkeel: nextWordWithTashkeel,
          vocalizedWord: nextVocalized,
          normalizedKey: nextKey,
          englishMeaning: nextMeaning,
          simpleArabicMeaning: nextSimpleArabicMeaning,
          transliteration: resolvedTransliteration,
          partOfSpeech: resolvedPartOfSpeech,
          wordType: resolvedWordType,
          root: phraseMeta.isPhrase
            ? undefined
            : formatMinimalArabicRoot(nextRoot) || nextRoot || undefined,
          ...(phraseMeta.isPhrase
            ? { isPhrase: true, phraseCategory: phraseMeta.category }
            : {}),
          examples: nextExamples,
        };

        repairedById.set(card.id, updatedCard);
        fixedWords.push({
          cardId: card.id,
          word: nextWordWithTashkeel,
          englishMeaning: nextMeaning,
          source: isGeminiValid ? resolvedAnalysis.source || 'gemini' : 'lexicon',
          repairedFields,
        });

        // Immediately persist each repaired card so progress is never lost if the batch stops early
        params.onCardsRepaired(safeCards.map((existing) => repairedById.get(existing.id) ?? existing));

        if (isGeminiValid && normalizedAnalysis) {
          const cacheWordKey = normalizeArabicWord(nextWordWithTashkeel);
          if (cacheWordKey) {
            nextAnalysisCache[cacheWordKey] = normalizedAnalysis;
            cacheTouched = true;
            params.onAnalysisCacheRepaired?.({ ...nextAnalysisCache });
          }
        }

        // If translation itself failed even though another field improved, let user know retry is available
        if (needsTranslation && !fixedTranslation) {
          retryItems.push({
            cardId: card.id,
            word: displayWord,
            reason:
              resolvedAnalysis.notice ||
              'Updated partial metadata, but English translation still needs retry.',
          });
        }
      } catch (err) {
        retryItems.push({
          cardId: card.id,
          word: displayWord,
          reason:
            err instanceof Error
              ? err.message
              : 'Failed to repair card — tap Retry to try again.',
        });
      }

      processedCount += 1;
    }
  }

  const fixedCards = Array.from(repairedById.values());
  const nextCards =
    fixedCards.length > 0
      ? safeCards.map((card) => repairedById.get(card.id) ?? card)
      : safeCards;

  if (cacheTouched && params.onAnalysisCacheRepaired) {
    params.onAnalysisCacheRepaired(nextAnalysisCache);
  }

  let supabaseAttempted = false;
  let supabaseSynced = false;
  let supabaseSyncedCount = 0;
  let supabaseError: string | undefined;

  if (
    fixedCards.length > 0 &&
    params.activeUser &&
    !params.activeUser.isGuest &&
    isSupabaseConfigured()
  ) {
    supabaseAttempted = true;
    params.onProgress?.({
      total: affectedEntries.length,
      completed: affectedEntries.length,
      currentWord: '',
      fixedCount: fixedWords.length,
      retryCount: retryItems.length,
      phase: 'syncing',
    });

    const syncRes = await upsertVocabCardsToCloudWithResult(
      params.activeUser,
      fixedCards
    );
    supabaseSynced = syncRes.ok;
    supabaseSyncedCount = syncRes.syncedCount;
    supabaseError = syncRes.error;

    if (!syncRes.ok) {
      console.error('[Qalam Vocab Repair] Failed to sync repaired cards to Supabase:', syncRes.error);
    }
  }

  const firstFailureReason = retryItems.find((item) => item.reason?.trim())?.reason?.trim();

  const summary: TranslationRepairSummary = {
    repairedAt: Date.now(),
    scannedCount: scopedCards.length,
    affectedCount: affectedEntries.length,
    fixedCount: fixedWords.length,
    retryCount: retryItems.length,
    ...(firstFailureReason ? { geminiFailureReason: firstFailureReason } : {}),
    fixedBreakdown: breakdown,
    fixedWords,
    retryItems,
    supabaseAttempted,
    supabaseSynced,
    supabaseSyncedCount,
    supabaseError,
  };

  return { nextCards, summary };
}
