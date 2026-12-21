import {
  buildResilientWordAnalysis,
  findExactLexiconMatch,
  lookupFallbackWord,
} from '../data/fallbackLexicon';
import {
  extractCuratedPhrasesFromText,
  findCuratedPhrase,
} from '../data/arabicPhrases';
import { generateFallbackLessonQuiz } from '../data/lessonQuizzes';
import type {
  DictationTargetItem,
  ListenChooseItem,
  RepeatTargetItem,
  SentenceReadingItem,
  SoundAlikePair,
} from '../data/listeningPronunciationData';
import type {
  DetectedArabicPhrase,
  FreeSpeechEvaluation,
  GeneratedConversation,
  GeneratedExam,
  LessonContentType,
  LessonQuizResponse,
  PhraseCategory,
  ProficiencyLevel,
  SentencePair,
  TranscriptSegment,
  WordAnalysis,
} from '../types/arabic';
import { buildFallbackFreeSpeechEvaluation } from './freeSpeechFallback';
import {
  applySmartPartialTashkeel,
  extractYouTubeVideoId,
  normalizeArabicWord,
  normalizeStandaloneArabicKey,
  parsePastedTranscriptSegments,
  sanitizeArabicTashkeel,
  stripTashkeel,
} from './arabic';
import { notifyGeminiQuotaNotice, parseGeminiQuotaInfo } from './geminiAuth';

const GEMINI_API_COOLDOWN_KEY = 'qalam_gemini_text_cooldown_until';
const GEMINI_QUOTA_REASON_KEY = 'qalam_gemini_text_quota_reason';
const GEMINI_RESPONSE_CACHE_KEY = 'qalam_gemini_response_cache_v1';
const SERVER_API_TIMEOUT_MS = 30000;
const MAX_MEMORY_RESPONSE_CACHE = 200;
const MAX_PERSISTENT_RESPONSE_CACHE = 90;

let memoryCooldownUntil = 0;
let memoryQuotaNotice: string | null = null;

function createTimeoutController(timeoutMs = SERVER_API_TIMEOUT_MS): {
  controller: AbortController;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer =
    typeof window !== 'undefined'
      ? window.setTimeout(
          () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
          timeoutMs
        )
      : setTimeout(
          () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
          timeoutMs
        );
  return {
    controller,
    cleanup: () => clearTimeout(timer),
  };
}

function isTimeoutOrAbortError(err: unknown): boolean {
  if (err instanceof DOMException) {
    return err.name === 'TimeoutError' || err.name === 'AbortError';
  }
  const msg = err instanceof Error ? err.message : String(err);
  return /timed out|timeout|abort/i.test(msg);
}

interface StoredGeminiEntry {
  value: unknown;
  savedAt: number;
}

const memoryResponseCache = new Map<string, unknown>();
const inFlightClientTasks = new Map<string, Promise<unknown>>();

function normalizePhraseCacheKey(text: string): string {
  return stripTashkeel(text)
    .replace(/\u0640/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function readPersistentResponseMap(): Record<string, StoredGeminiEntry> {
  if (typeof window === 'undefined') return {};
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const raw = storage?.getItem(GEMINI_RESPONSE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, StoredGeminiEntry>;
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    } catch {
      // Ignore storage read errors
    }
  }
  return {};
}

function getCachedGeminiResult<T>(cacheKey: string): T | null {
  if (memoryResponseCache.has(cacheKey)) {
    return memoryResponseCache.get(cacheKey) as T;
  }
  try {
    const map = readPersistentResponseMap();
    const entry = map[cacheKey];
    if (entry && entry.value !== undefined) {
      memoryResponseCache.set(cacheKey, entry.value);
      return entry.value as T;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function setCachedGeminiResult<T>(cacheKey: string, value: T): void {
  if (memoryResponseCache.size >= MAX_MEMORY_RESPONSE_CACHE) {
    const oldestKey = memoryResponseCache.keys().next().value;
    if (oldestKey) memoryResponseCache.delete(oldestKey);
  }
  memoryResponseCache.set(cacheKey, value);

  if (typeof window === 'undefined') return;
  try {
    const map = readPersistentResponseMap();
    map[cacheKey] = { value, savedAt: Date.now() };
    const sorted = Object.entries(map)
      .sort((a, b) => (b[1]?.savedAt || 0) - (a[1]?.savedAt || 0))
      .slice(0, MAX_PERSISTENT_RESPONSE_CACHE);

    const writeToStorage = (
      storage: Storage | undefined,
      entries: Array<[string, StoredGeminiEntry]>
    ) => {
      if (!storage) return;
      let candidate = [...entries];
      while (candidate.length > 0) {
        try {
          storage.setItem(
            GEMINI_RESPONSE_CACHE_KEY,
            JSON.stringify(Object.fromEntries(candidate))
          );
          return;
        } catch {
          if (candidate.length <= 1) break;
          candidate = candidate.slice(0, Math.ceil(candidate.length / 2));
        }
      }
    };

    writeToStorage(window.localStorage, sorted);
    writeToStorage(window.sessionStorage, sorted.slice(0, 30));
  } catch {
    // Ignore storage write errors
  }
}

function getCooldownUntil(): number {
  if (memoryCooldownUntil > Date.now()) return memoryCooldownUntil;
  try {
    if (typeof window !== 'undefined') {
      const raw = window.sessionStorage?.getItem(GEMINI_API_COOLDOWN_KEY);
      const parsed = raw ? Number(raw) : 0;
      if (Number.isFinite(parsed) && parsed > Date.now()) {
        memoryCooldownUntil = parsed;
        return parsed;
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return 0;
}

function getActiveQuotaNotice(): string | null {
  if (Date.now() >= getCooldownUntil()) return null;
  if (memoryQuotaNotice) return memoryQuotaNotice;
  try {
    if (typeof window !== 'undefined') {
      const stored = window.sessionStorage?.getItem(GEMINI_QUOTA_REASON_KEY);
      if (stored) {
        memoryQuotaNotice = stored;
        return stored;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function setCooldown(durationMs: number, quotaReason?: string): void {
  const until = Date.now() + durationMs;
  memoryCooldownUntil = until;
  if (quotaReason) {
    memoryQuotaNotice = quotaReason;
  }
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage?.setItem(GEMINI_API_COOLDOWN_KEY, String(until));
      if (quotaReason) {
        window.sessionStorage?.setItem(GEMINI_QUOTA_REASON_KEY, quotaReason);
      }
    }
  } catch {
    // Ignore storage access errors
  }
}

export interface GeminiTextDiagnosticsSnapshot {
  cooldownActive: boolean;
  cooldownRemainingSec: number;
  quotaReason: string | null;
  memoryCacheEntries: number;
  persistentCacheEntries: number;
  placeholderEntriesInResponseCache: number;
}

export function getGeminiTextDiagnosticsSnapshot(): GeminiTextDiagnosticsSnapshot {
  const until = getCooldownUntil();
  const remainingMs = Math.max(0, until - Date.now());
  const persistentMap = readPersistentResponseMap();
  const persistentKeys = Object.keys(persistentMap);
  let placeholderEntriesInResponseCache = 0;

  for (const key of persistentKeys) {
    const val = persistentMap[key]?.value as Partial<WordAnalysis> | undefined;
    if (
      val &&
      typeof val.englishMeaning === 'string' &&
      (val.englishMeaning.startsWith('Contextual Arabic word') ||
        val.englishMeaning.startsWith('Contextual translation for') ||
        val.englishMeaning.includes('Live AI translation is temporarily busy'))
    ) {
      placeholderEntriesInResponseCache += 1;
    }
  }

  return {
    cooldownActive: remainingMs > 0,
    cooldownRemainingSec: Math.ceil(remainingMs / 1000),
    quotaReason: getActiveQuotaNotice(),
    memoryCacheEntries: memoryResponseCache.size,
    persistentCacheEntries: persistentKeys.length,
    placeholderEntriesInResponseCache,
  };
}

export function clearGeminiCooldowns(): void {
  memoryCooldownUntil = 0;
  memoryQuotaNotice = null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.removeItem(GEMINI_API_COOLDOWN_KEY);
      window.sessionStorage?.removeItem(GEMINI_QUOTA_REASON_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export function clearGeminiResponseCaches(): {
  clearedMemory: number;
  clearedPersistent: number;
} {
  const clearedMemory = memoryResponseCache.size;
  memoryResponseCache.clear();
  inFlightClientTasks.clear();
  clearGeminiCooldowns();

  let clearedPersistent = 0;
  if (typeof window !== 'undefined') {
    for (const storage of [window.localStorage, window.sessionStorage]) {
      try {
        const raw = storage?.getItem(GEMINI_RESPONSE_CACHE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            clearedPersistent = Math.max(clearedPersistent, Object.keys(parsed).length);
          }
          storage.removeItem(GEMINI_RESPONSE_CACHE_KEY);
        }
      } catch {
        // Ignore storage errors
      }
    }
  }

  return { clearedMemory, clearedPersistent };
}

export function isFakePlaceholderTranslation(
  analysis: Pick<WordAnalysis, 'englishMeaning'> | null | undefined
): boolean {
  const meaning = analysis?.englishMeaning?.trim() || '';
  return (
    !meaning ||
    meaning.startsWith('Contextual Arabic word') ||
    meaning.startsWith('Contextual translation for') ||
    meaning.startsWith('Translation pending') ||
    meaning.includes('Live AI translation is temporarily busy') ||
    meaning.includes('الترجمة الآلية مشغولة مؤقتًا')
  );
}

export class GeminiTranslationError extends Error {
  status?: number;
  code?:
    | 'MISSING_KEY'
    | 'QUOTA_EXCEEDED'
    | 'AUTH_ERROR'
    | 'NETWORK_ERROR'
    | 'EMPTY_RESPONSE'
    | 'API_ERROR';

  constructor(
    message: string,
    options?: {
      status?: number;
      code?: GeminiTranslationError['code'];
    }
  ) {
    super(message);
    this.name = 'GeminiTranslationError';
    this.status = options?.status;
    this.code = options?.code;
  }
}

async function parseResponseJsonSafe<T>(response: Response): Promise<{
  data: T | null;
  isHtml: boolean;
  rawText: string;
  parseError?: string;
}> {
  const rawText = await response.text().catch(() => '');
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isHtml =
    contentType.includes('text/html') ||
    /^\s*(?:<!doctype\b|<html\b|<head\b|<body\b)/i.test(rawText);

  if (isHtml || !rawText.trim()) {
    return {
      data: null,
      isHtml,
      rawText,
      parseError: isHtml ? 'Server returned HTML instead of JSON.' : 'Empty JSON response.',
    };
  }

  try {
    return {
      data: JSON.parse(rawText) as T,
      isHtml: false,
      rawText,
    };
  } catch (err) {
    return {
      data: null,
      isHtml: false,
      rawText,
      parseError: err instanceof Error ? err.message : 'Invalid JSON response.',
    };
  }
}

async function postServerApiJson<T>(
  endpoint: string,
  body: unknown,
  timeoutMs = SERVER_API_TIMEOUT_MS
): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  rawText: string;
  errorMessage?: string;
}> {
  const { controller, cleanup } = createTimeoutController(timeoutMs);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(body),
    });

    const parsed = await parseResponseJsonSafe<
      T & { error?: string | { message?: string } }
    >(response);

    const extractedErr =
      typeof parsed.data?.error === 'string'
        ? parsed.data.error
        : parsed.data?.error?.message;

    return {
      ok: response.ok && parsed.data !== null,
      status: response.status,
      data: parsed.data,
      rawText: parsed.rawText,
      errorMessage: extractedErr || parsed.parseError,
    };
  } finally {
    cleanup();
  }
}

export async function analyzeArabicWordClient(params: {
  word: string;
  contextSentence?: string;
  level?: ProficiencyLevel;
  bypassCache?: boolean;
  isPhrase?: boolean;
  phraseCategory?: PhraseCategory;
}): Promise<WordAnalysis> {
  const trimmedWord = params.word.trim();
  const trimmedContext = params.contextSentence?.trim() || trimmedWord;
  const targetLevel: ProficiencyLevel = params.level ?? 'intermediate';
  const isMultiWordPhrase = Boolean(
    params.isPhrase || stripTashkeel(trimmedWord).replace(/\s+/g, ' ').trim().includes(' ')
  );
  const cacheKey = `word::${targetLevel}::${isMultiWordPhrase ? 'phr' : 'w'}::${normalizeStandaloneArabicKey(trimmedWord)}::${normalizePhraseCacheKey(trimmedContext).slice(0, 120)}`;

  if (!params.bypassCache) {
    const cached = getCachedGeminiResult<WordAnalysis>(cacheKey);
    if (cached && !isFakePlaceholderTranslation(cached)) {
      return { ...cached, source: 'cache' };
    }
  }

  const pendingKey = params.bypassCache ? `${cacheKey}::bypass` : cacheKey;
  const pending = inFlightClientTasks.get(pendingKey);
  if (pending) {
    return pending as Promise<WordAnalysis>;
  }

  const task = (async (): Promise<WordAnalysis> => {
    if (!params.bypassCache && Date.now() < getCooldownUntil()) {
      const cooldownMsg =
        getActiveQuotaNotice() ||
        'Gemini free quota is cooling down. Showing built-in Arabic analysis.';
      return buildResilientWordAnalysis(trimmedWord, trimmedContext, cooldownMsg, targetLevel);
    }

    try {
      const res = await postServerApiJson<WordAnalysis>(
        '/api/word/analyze',
        {
          word: trimmedWord,
          contextSentence: trimmedContext,
          level: targetLevel,
          isPhrase: isMultiWordPhrase,
          phraseCategory: params.phraseCategory,
          bypassCache: Boolean(params.bypassCache),
        },
        20000
      );

      if (res.status === 429 || /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(res.rawText)) {
        const quota = parseGeminiQuotaInfo(res.rawText, 'text');
        setCooldown(quota.cooldownMs, quota.userMessage);
        notifyGeminiQuotaNotice(quota.userMessage);
      }

      if (res.ok && res.data && !isFakePlaceholderTranslation(res.data)) {
        if (res.data.source === 'gemini' || res.data.source === 'lexicon') {
          setCachedGeminiResult(cacheKey, res.data);
        }
        return res.data;
      }

      if (res.ok && res.data) {
        return res.data;
      }

      return buildResilientWordAnalysis(
        trimmedWord,
        trimmedContext,
        res.errorMessage || 'Gemini translation request failed. Showing built-in Arabic analysis.',
        targetLevel
      );
    } catch (err) {
      const isTimeout = isTimeoutOrAbortError(err);
      return buildResilientWordAnalysis(
        trimmedWord,
        trimmedContext,
        isTimeout
          ? 'Translation request timed out — showing built-in Arabic analysis.'
          : 'Translation service temporarily unavailable — showing built-in Arabic analysis.',
        targetLevel
      );
    }
  })();

  inFlightClientTasks.set(pendingKey, task);
  try {
    return await task;
  } finally {
    inFlightClientTasks.delete(pendingKey);
  }
}

export interface BatchAnalyzeWordRequestItem {
  id: string;
  word: string;
  contextSentence?: string;
  level?: ProficiencyLevel;
  isPhrase?: boolean;
  phraseCategory?: PhraseCategory;
}

export interface BatchAnalyzeWordsResult {
  ok: boolean;
  results: Record<string, WordAnalysis>;
  quotaExceeded?: boolean;
  errorMessage?: string;
  endpointUnavailable?: boolean;
}

export async function analyzeArabicWordsBatchClient(
  items: BatchAnalyzeWordRequestItem[]
): Promise<BatchAnalyzeWordsResult> {
  const cleanItems = items
    .filter((item) => Boolean(item?.id && item?.word?.trim()))
    .slice(0, 5)
    .map((item) => ({
      id: item.id,
      word: item.word.trim(),
      contextSentence: item.contextSentence?.trim() || item.word.trim(),
      level: item.level ?? 'intermediate',
      isPhrase: Boolean(
        item.isPhrase || stripTashkeel(item.word).replace(/\s+/g, ' ').trim().includes(' ')
      ),
      phraseCategory: item.phraseCategory,
    }));

  if (cleanItems.length === 0) {
    return { ok: true, results: {} };
  }

  try {
    const res = await postServerApiJson<{
      ok?: boolean;
      results?: Record<string, WordAnalysis>;
      quotaExceeded?: boolean;
      errorMessage?: string;
      notConfigured?: boolean;
    }>('/api/word/analyze-batch', { items: cleanItems }, 28000);

    if (res.status === 404 || res.status === 405 || res.data?.notConfigured) {
      return {
        ok: false,
        results: {},
        endpointUnavailable: true,
        errorMessage: res.data?.errorMessage || res.errorMessage,
      };
    }

    const hitQuota =
      Boolean(res.data?.quotaExceeded) ||
      res.status === 429 ||
      /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(res.data?.errorMessage || res.rawText);

    if (hitQuota) {
      const quota = parseGeminiQuotaInfo(res.data?.errorMessage || res.rawText, 'text');
      setCooldown(quota.cooldownMs, quota.userMessage);
      notifyGeminiQuotaNotice(quota.userMessage);
    }

    const results: Record<string, WordAnalysis> = {};
    if (res.data?.results && typeof res.data.results === 'object') {
      for (const item of cleanItems) {
        const entry = res.data.results[item.id];
        if (entry && !isFakePlaceholderTranslation(entry)) {
          results[item.id] = entry;
          const cacheKey = `word::${item.level}::${item.isPhrase ? 'phr' : 'w'}::${normalizeStandaloneArabicKey(item.word)}::${normalizePhraseCacheKey(item.contextSentence).slice(0, 120)}`;
          if (entry.source === 'gemini' || entry.source === 'lexicon') {
            setCachedGeminiResult(cacheKey, entry);
          }
        }
      }
    }

    return {
      ok: Object.keys(results).length > 0,
      results,
      quotaExceeded: hitQuota,
      errorMessage: res.data?.errorMessage || res.errorMessage,
    };
  } catch (err) {
    return {
      ok: false,
      results: {},
      errorMessage: err instanceof Error ? err.message : 'Batch analysis request failed.',
    };
  }
}

export function hasInstantLexiconMatch(word: string): boolean {
  return Boolean(findExactLexiconMatch(word) || findCuratedPhrase(word));
}

export async function extractLessonPhrasesClient(params: {
  lessonId?: string;
  textAr: string;
  level?: ProficiencyLevel;
}): Promise<DetectedArabicPhrase[]> {
  const cleanText = (params.textAr || '').trim();
  if (!cleanText) return [];

  const targetLevel: ProficiencyLevel = params.level ?? 'intermediate';
  const curated = extractCuratedPhrasesFromText(cleanText);
  const cacheKey = `phrases::${params.lessonId || 'custom'}::${targetLevel}::${normalizePhraseCacheKey(cleanText).slice(0, 140)}`;

  const cached = getCachedGeminiResult<DetectedArabicPhrase[]>(cacheKey);
  if (cached && Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  const pending = inFlightClientTasks.get(cacheKey);
  if (pending) {
    return pending as Promise<DetectedArabicPhrase[]>;
  }

  const task = (async (): Promise<DetectedArabicPhrase[]> => {
    try {
      const res = await postServerApiJson<{
        phrases?: DetectedArabicPhrase[];
        source?: string;
      }>(
        '/api/lesson/phrases',
        {
          lessonId: params.lessonId,
          textAr: cleanText,
          level: targetLevel,
        },
        14000
      );

      if (res.ok && Array.isArray(res.data?.phrases) && res.data.phrases.length > 0) {
        if (res.data.source === 'gemini' || res.data.source === 'cache') {
          setCachedGeminiResult(cacheKey, res.data.phrases);
        }
        return res.data.phrases;
      }
    } catch {
      // Fall back cleanly to curated local phrase extraction
    }
    return curated;
  })();

  inFlightClientTasks.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightClientTasks.delete(cacheKey);
  }
}

export async function generateLessonQuizClient(params: {
  lessonId?: string;
  titleEn?: string;
  textAr: string;
  level?: ProficiencyLevel;
  attemptNumber?: number;
  previousQuestions?: string[];
  bypassCache?: boolean;
}): Promise<LessonQuizResponse> {
  const cleanTitle = params.titleEn?.trim() || 'Arabic Reading Passage';
  const attemptNumber = Math.max(1, params.attemptNumber ?? 1);
  const previousQuestions = (params.previousQuestions || [])
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(-18);
  const isRetake = attemptNumber > 1 || previousQuestions.length > 0 || Boolean(params.bypassCache);

  const cacheKey = `quiz::${params.level || 'intermediate'}::${params.lessonId || ''}::${normalizePhraseCacheKey(params.textAr).slice(0, 220)}`;
  if (!isRetake) {
    const cached = getCachedGeminiResult<LessonQuizResponse>(cacheKey);
    if (cached) {
      return cached;
    }
  }

  const fallbackPayload: LessonQuizResponse = {
    questions: generateFallbackLessonQuiz(params.lessonId, params.textAr, cleanTitle, {
      attemptNumber,
      previousQuestions,
    }),
    source: 'fallback',
    notice: getActiveQuotaNotice() || 'Built-in comprehension questions for this passage.',
  };

  if (Date.now() < getCooldownUntil() || !params.textAr.trim()) {
    return fallbackPayload;
  }

  try {
    const res = await postServerApiJson<LessonQuizResponse>(
      '/api/lesson/quiz',
      {
        lessonId: params.lessonId,
        titleEn: cleanTitle,
        textAr: params.textAr,
        level: params.level || 'intermediate',
        attemptNumber,
        previousQuestions,
      },
      SERVER_API_TIMEOUT_MS
    );

    if (res.ok && res.data && Array.isArray(res.data.questions) && res.data.questions.length > 0) {
      if (!isRetake && res.data.source === 'gemini') {
        setCachedGeminiResult(cacheKey, res.data);
      }
      return res.data;
    }
  } catch {
    // Return deterministic built-in quiz fallback
  }

  return fallbackPayload;
}

export async function fetchYouTubeOEmbedClient(youtubeUrl: string): Promise<{
  ok: boolean;
  suggestedTitle?: string;
  message: string;
}> {
  const videoId = extractYouTubeVideoId(youtubeUrl);
  if (!videoId) {
    return {
      ok: false,
      message: 'Please enter a valid YouTube Video URL.',
    };
  }

  let suggestedTitle = '';
  const { controller, cleanup } = createTimeoutController(8000);

  try {
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
    const res = await fetch(oembedUrl, { signal: controller.signal });
    if (res.ok) {
      const { data } = await parseResponseJsonSafe<{ title?: string }>(res);
      if (data?.title?.trim()) {
        suggestedTitle = data.title.trim();
      }
    }
  } catch {
    // Ignore CORS or network failures gracefully
  } finally {
    cleanup();
  }

  return {
    ok: false,
    suggestedTitle: suggestedTitle || undefined,
    message: suggestedTitle
      ? `تم التعرّف على عنوان الفيديو («${suggestedTitle}»). لا يمكن سحب ترجمة يوتيوب مباشرة من المتصفح؛ ألصق نص الفيديو (العربي أو الإنجليزي مع التوقيت إن وُجد) أدناه أو انشر الفيديو مباشرة.`
      : 'لا يمكن سحب ترجمة يوتيوب مباشرة من المتصفح. ألصق نص الفيديو الحقيقي أدناه (مع التوقيت إن وُجد) أو انشر الدرس كفيديو مباشرة.',
  };
}

export async function applySmartPartialTashkeelWithAiClient(params: {
  text: string;
  level: ProficiencyLevel;
  title?: string;
}): Promise<{
  formattedTextAr: string;
  description: string;
  source: 'gemini' | 'fallback';
}> {
  const originalText = params.text;
  const cleanText = originalText.trim();
  const defaultDesc =
    'Reading passage formatted with Smart Partial Tashkeel for interactive word lookup.';

  if (!cleanText) {
    return {
      formattedTextAr: '',
      description: defaultDesc,
      source: 'fallback',
    };
  }

  try {
    const res = await postServerApiJson<{
      formattedTextAr?: string;
      description?: string;
      source?: 'gemini' | 'fallback';
    }>(
      '/api/lesson/process',
      {
        contentType: 'text',
        title: params.title?.trim() || '',
        level: params.level,
        textAr: originalText,
      },
      28000
    );

    if (res.ok && res.data?.formattedTextAr?.trim()) {
      return {
        formattedTextAr: sanitizeArabicTashkeel(res.data.formattedTextAr),
        description: res.data.description?.trim() || defaultDesc,
        source: res.data.source === 'gemini' ? 'gemini' : 'fallback',
      };
    }
  } catch {
    // Fall through cleanly to local Smart Partial Tashkeel formatter
  }

  return {
    formattedTextAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(originalText)),
    description: defaultDesc,
    source: 'fallback',
  };
}

export async function processLessonClient(params: {
  contentType: LessonContentType;
  title: string;
  level: ProficiencyLevel;
  textAr: string;
  youtubeUrl?: string;
  estimatedDuration?: number;
}): Promise<{
  needsManualTranscript?: boolean;
  message?: string;
  formattedTextAr: string;
  transcriptSegments?: TranscriptSegment[];
  videoDurationSeconds?: number;
  description: string;
  suggestedTitle?: string;
  source?: 'gemini' | 'fallback';
}> {
  const cleanTitle = params.title.trim();
  const cleanText = params.textAr.trim();

  if (params.contentType === 'video') {
    if (!cleanText) {
      const meta = params.youtubeUrl ? await fetchYouTubeOEmbedClient(params.youtubeUrl) : null;
      return {
        needsManualTranscript: true,
        suggestedTitle: meta?.suggestedTitle,
        formattedTextAr: '',
        description: 'YouTube video lesson for listening practice.',
        message:
          meta?.message ||
          'ألصق نص الفيديو الحقيقي أدناه أو اختر نشر الفيديو مباشرة للتدرّب على الاستماع.',
      };
    }

    try {
      const res = await postServerApiJson<{
        needsManualTranscript?: boolean;
        message?: string;
        formattedTextAr?: string;
        transcriptSegments?: TranscriptSegment[];
        videoDurationSeconds?: number;
        description?: string;
        suggestedTitle?: string;
        source?: 'gemini' | 'fallback';
      }>(
        '/api/lesson/process',
        {
          contentType: 'video',
          title: cleanTitle,
          level: params.level,
          textAr: cleanText,
          youtubeUrl: params.youtubeUrl?.trim() || undefined,
          estimatedDuration: params.estimatedDuration || 240,
        },
        SERVER_API_TIMEOUT_MS
      );

      if (res.ok && res.data && (res.data.formattedTextAr || res.data.transcriptSegments?.length)) {
        return {
          needsManualTranscript: res.data.needsManualTranscript,
          message: res.data.message,
          formattedTextAr: res.data.formattedTextAr || '',
          transcriptSegments: res.data.transcriptSegments,
          videoDurationSeconds: res.data.videoDurationSeconds || params.estimatedDuration || 240,
          description:
            res.data.description ||
            'YouTube video lesson with synced Arabic transcript and Smart Partial Tashkeel.',
          suggestedTitle: res.data.suggestedTitle,
          source: res.data.source || 'fallback',
        };
      }
    } catch {
      // Fall back cleanly to local pasted transcript segment parsing
    }

    const parsedSegments = parsePastedTranscriptSegments(
      cleanText,
      params.estimatedDuration || 240
    );
    const maxEndSec =
      parsedSegments.length > 0
        ? Math.ceil(parsedSegments[parsedSegments.length - 1].endSec)
        : params.estimatedDuration || 240;

    return {
      formattedTextAr: parsedSegments.map((s) => s.textAr).join('\n\n'),
      transcriptSegments: parsedSegments,
      videoDurationSeconds: Math.max(params.estimatedDuration || 0, maxEndSec),
      description: 'YouTube video lesson with synced Arabic transcript and Smart Partial Tashkeel.',
      source: 'fallback',
    };
  }

  const aiResult = await applySmartPartialTashkeelWithAiClient({
    text: cleanText,
    level: params.level,
    title: cleanTitle,
  });

  return {
    formattedTextAr: aiResult.formattedTextAr,
    description: aiResult.description,
    source: aiResult.source,
  };
}

export async function generateExamClient(params: {
  level: ProficiencyLevel;
  focus: 'saved' | 'hard' | 'level';
  count: number;
  words: Array<{
    id?: string;
    wordWithTashkeel: string;
    englishMeaning: string;
    partOfSpeech?: string;
    exampleAr?: string;
    exampleEn?: string;
  }>;
  fallbackBuilder: () => GeneratedExam;
}): Promise<GeneratedExam> {
  const wordsSig = params.words
    .slice(0, 14)
    .map((w) => normalizeArabicWord(w.wordWithTashkeel))
    .join(',');
  const cacheKey = `exam::${params.level}::${params.focus}::${params.count}::${wordsSig}`;
  const cached = getCachedGeminiResult<GeneratedExam>(cacheKey);
  if (cached) {
    return cached;
  }

  if (Date.now() < getCooldownUntil()) {
    const fb = params.fallbackBuilder();
    const qNotice = getActiveQuotaNotice();
    return qNotice ? { ...fb, notice: qNotice } : fb;
  }

  try {
    const res = await postServerApiJson<GeneratedExam>(
      '/api/exams/generate',
      {
        level: params.level,
        focus: params.focus,
        count: params.count,
        words: params.words.slice(0, 14),
      },
      SERVER_API_TIMEOUT_MS
    );

    if (res.ok && res.data && Array.isArray(res.data.questions) && res.data.questions.length > 0) {
      if (res.data.source === 'gemini') {
        setCachedGeminiResult(cacheKey, res.data);
      }
      return res.data;
    }
  } catch {
    // Return caller fallback builder
  }

  return params.fallbackBuilder();
}

export async function generateConversationClient(params: {
  level: ProficiencyLevel;
  scenarioId: string;
  customTopic?: string;
  words: Array<{
    wordWithTashkeel: string;
    englishMeaning: string;
  }>;
  fallbackBuilder: () => GeneratedConversation;
}): Promise<GeneratedConversation> {
  const chosenScenario = params.customTopic?.trim() || params.scenarioId.trim() || 'cafe';
  const wordsSig = params.words
    .slice(0, 8)
    .map((w) => normalizeArabicWord(w.wordWithTashkeel))
    .join(',');
  const cacheKey = `conv::${params.level}::${normalizePhraseCacheKey(chosenScenario)}::${wordsSig}`;
  const cached = getCachedGeminiResult<GeneratedConversation>(cacheKey);
  if (cached) {
    return cached;
  }

  if (Date.now() < getCooldownUntil()) {
    const fb = params.fallbackBuilder();
    const qNotice = getActiveQuotaNotice();
    return qNotice ? { ...fb, notice: qNotice } : fb;
  }

  try {
    const res = await postServerApiJson<GeneratedConversation>(
      '/api/conversation/generate',
      {
        level: params.level,
        scenarioId: params.scenarioId,
        customTopic: params.customTopic,
        words: params.words.slice(0, 8),
      },
      SERVER_API_TIMEOUT_MS
    );

    if (res.ok && res.data && Array.isArray(res.data.turns) && res.data.turns.length > 0) {
      if (res.data.source === 'gemini') {
        setCachedGeminiResult(cacheKey, res.data);
      }
      return res.data;
    }
  } catch {
    // Return caller fallback builder
  }

  return params.fallbackBuilder();
}

export async function evaluateFreeArabicSpeechClient(params: {
  transcript: string;
  level: ProficiencyLevel;
}): Promise<FreeSpeechEvaluation> {
  const cleanTranscript = params.transcript.trim();
  if (!cleanTranscript) {
    return buildFallbackFreeSpeechEvaluation('', undefined, params.level);
  }

  const cacheKey = `freespeech_v2::${params.level}::${normalizePhraseCacheKey(cleanTranscript).slice(0, 260)}`;
  const cached = getCachedGeminiResult<FreeSpeechEvaluation>(cacheKey);
  if (cached) {
    return cached;
  }

  if (Date.now() < getCooldownUntil()) {
    return buildFallbackFreeSpeechEvaluation(
      cleanTranscript,
      getActiveQuotaNotice() || undefined,
      params.level
    );
  }

  try {
    const res = await postServerApiJson<FreeSpeechEvaluation>(
      '/api/speech/evaluate',
      {
        transcript: cleanTranscript,
        level: params.level,
      },
      SERVER_API_TIMEOUT_MS
    );

    if (res.ok && res.data && typeof res.data.clarityScore === 'number') {
      if (res.data.source === 'gemini') {
        setCachedGeminiResult(cacheKey, res.data);
      }
      return res.data;
    }
  } catch {
    // Fall back cleanly to deterministic level-calibrated evaluation
  }

  return buildFallbackFreeSpeechEvaluation(cleanTranscript, undefined, params.level);
}

function readBlobAsBase64Payload(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read audio recording blob.'));
    reader.readAsDataURL(blob);
  });
}

export async function transcribeArabicAudioClient(
  blob: Blob,
  mimeType?: string
): Promise<{ transcriptAr: string; error?: string }> {
  if (!blob || blob.size < 128) {
    return { transcriptAr: '' };
  }
  if (Date.now() < getCooldownUntil()) {
    return { transcriptAr: '', error: getActiveQuotaNotice() || undefined };
  }

  try {
    const base64Data = await readBlobAsBase64Payload(blob);
    if (!base64Data) {
      return { transcriptAr: '' };
    }

    const res = await postServerApiJson<{
      ok?: boolean;
      transcriptAr?: string;
      error?: string;
    }>(
      '/api/speech/transcribe',
      {
        base64Data,
        mimeType: (mimeType || blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm',
      },
      24000
    );

    if (res.status === 429 || /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(res.rawText)) {
      const quota = parseGeminiQuotaInfo(res.rawText, 'text');
      setCooldown(quota.cooldownMs, quota.userMessage);
      return { transcriptAr: '', error: quota.userMessage };
    }

    if (res.ok && res.data && typeof res.data.transcriptAr === 'string') {
      return {
        transcriptAr: res.data.transcriptAr.trim(),
        error: res.data.error,
      };
    }

    return {
      transcriptAr: '',
      error: res.errorMessage || res.data?.error,
    };
  } catch {
    return { transcriptAr: '' };
  }
}

export async function extractArabicTextFromImageClient(params: {
  base64Data: string;
  mimeType: string;
}): Promise<string> {
  if (Date.now() < getCooldownUntil()) {
    throw new Error(
      getActiveQuotaNotice() ||
        'خدمة استخراج النص في فترة انتظار مؤقتة حاليًا. حاول مرة أخرى بعد قليل.'
    );
  }

  try {
    const res = await postServerApiJson<{
      ok?: boolean;
      text?: string;
    }>(
      '/api/ocr/arabic',
      {
        base64Data: params.base64Data,
        mimeType: params.mimeType || 'image/jpeg',
      },
      SERVER_API_TIMEOUT_MS
    );

    if (!res.ok) {
      if (res.status === 429 || /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(res.rawText)) {
        const quota = parseGeminiQuotaInfo(res.rawText, 'text');
        setCooldown(quota.cooldownMs, quota.userMessage);
        throw new Error('تم بلوغ الحد المجاني المؤقت لخدمة الذكاء الاصطناعي (HTTP 429). حاول بعد قليل.');
      }
      if (res.status === 405) {
        throw new Error('خدمة استخراج النص غير متوفرة مؤقتًا على الخادم (HTTP 405).');
      }
      throw new Error(
        res.errorMessage || `تعذّر استخراج النص من الصورة (HTTP ${res.status}).`
      );
    }

    const extracted = res.data?.text?.trim() || '';
    if (!extracted) {
      throw new Error(
        'لم يتم العثور على نص عربي واضح في هذه الصورة · No readable Arabic text detected in the image.'
      );
    }
    return extracted;
  } catch (err) {
    if (isTimeoutOrAbortError(err)) {
      throw new Error('انتهت مهلة قراءة الصورة · Photo OCR request timed out. Please try again.');
    }
    throw err instanceof Error ? err : new Error(String(err));
  }
}

export interface GeneratedListeningBatchResult {
  repeatItems?: RepeatTargetItem[];
  dictationItems?: DictationTargetItem[];
  soundPairs?: SoundAlikePair[];
  listenChooseItems?: ListenChooseItem[];
  sentenceReadingItems?: SentenceReadingItem[];
  source: 'gemini' | 'fallback';
}

export async function generateListeningPracticeBatchClient(params: {
  mode: 'repeat' | 'dictation' | 'pairs' | 'listen_choose' | 'sentence_reading';
  level: ProficiencyLevel;
  dictationKind?: 'word' | 'sentence';
  vocabWords?: Array<{ arabic: string; english: string }>;
  existingTexts?: string[];
}): Promise<GeneratedListeningBatchResult | null> {
  if (Date.now() < getCooldownUntil()) {
    return null;
  }

  try {
    const res = await postServerApiJson<
      GeneratedListeningBatchResult & { ok?: boolean; quotaExceeded?: boolean }
    >(
      '/api/listening/batch',
      {
        mode: params.mode,
        level: params.level,
        dictationKind: params.dictationKind,
        vocabWords: params.vocabWords,
        existingTexts: params.existingTexts,
      },
      SERVER_API_TIMEOUT_MS
    );

    if (res.data?.quotaExceeded) {
      const quota = parseGeminiQuotaInfo('', 'text');
      setCooldown(quota.cooldownMs, quota.userMessage);
      notifyGeminiQuotaNotice(quota.userMessage);
    }

    if (res.ok && res.data?.source === 'gemini') {
      return {
        repeatItems: res.data.repeatItems,
        dictationItems: res.data.dictationItems,
        soundPairs: res.data.soundPairs,
        listenChooseItems: res.data.listenChooseItems,
        sentenceReadingItems: res.data.sentenceReadingItems,
        source: 'gemini',
      };
    }
  } catch {
    // Fall back cleanly to built-in listening drills
  }

  return null;
}

function normalizeExampleDedupKey(arabic: string): string {
  return stripTashkeel(arabic)
    .replace(/[.,،؛:؟!«»"'()[\]\-—]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchMoreWordExamplesClient(params: {
  word: string;
  englishMeaning?: string;
  partOfSpeech?: string;
  level?: ProficiencyLevel;
  existingExamples?: SentencePair[];
  count?: number;
  concisePractice?: boolean;
}): Promise<{ examples: SentencePair[]; source: 'gemini' | 'fallback'; notice?: string }> {
  const cleanWord = params.word.trim();
  if (!cleanWord) {
    return { examples: [], source: 'fallback' };
  }

  const targetLevel: ProficiencyLevel = params.level ?? 'intermediate';
  const requestedCount = Math.max(2, Math.min(4, params.count ?? 3));
  const existingList = params.existingExamples ?? [];
  const seenKeys = new Set(
    existingList.map((ex) => normalizeExampleDedupKey(ex.arabic)).filter(Boolean)
  );

  const filterUnique = (items: SentencePair[]): SentencePair[] => {
    const unique: SentencePair[] = [];
    for (const item of items) {
      const ar = applySmartPartialTashkeel((item.arabic || '').trim());
      const en = (item.english || '').trim();
      if (!ar || !en) continue;
      const key = normalizeExampleDedupKey(ar);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      unique.push({
        arabic: ar,
        english: en,
        contextLabel: item.contextLabel?.trim() || 'Additional Context',
      });
    }
    return unique;
  };

  if (Date.now() >= getCooldownUntil()) {
    try {
      const res = await postServerApiJson<{
        examples?: SentencePair[];
        source?: 'gemini' | 'fallback';
        notice?: string;
      }>(
        '/api/word/examples',
        {
          word: cleanWord,
          englishMeaning: params.englishMeaning,
          partOfSpeech: params.partOfSpeech,
          level: targetLevel,
          existingExamples: existingList.slice(0, 8),
          count: requestedCount,
          concisePractice: params.concisePractice,
        },
        SERVER_API_TIMEOUT_MS
      );

      if (res.ok && res.data && Array.isArray(res.data.examples) && res.data.examples.length > 0) {
        return {
          examples: res.data.examples,
          source: res.data.source || 'fallback',
          notice: res.data.notice,
        };
      }
    } catch {
      // Fall through cleanly to local fallback examples
    }
  }

  const fallbackWord = lookupFallbackWord(cleanWord, cleanWord, undefined, targetLevel);
  const candidates: SentencePair[] = [...(fallbackWord?.examples ?? [])];
  const displayWord = applySmartPartialTashkeel(cleanWord);
  const meaningHint = params.englishMeaning?.trim() || fallbackWord?.englishMeaning || 'this word';

  candidates.push(
    {
      arabic: `يَسْتَخْدِمُ المُتَعَلِّمُ كَلِمَةَ «${displayWord}» فِي الحَدِيثِ اليَوْمِيِّ بِثِقَةٍ.`,
      english: `The learner uses the word "${displayWord}" (${meaningHint}) confidently in daily conversation.`,
      contextLabel: 'Everyday Practice',
    },
    {
      arabic: `تَظْهَرُ دَلَالَةُ «${displayWord}» بِوُضُوحٍ عِنْدَ قِرَاءَةِ الجُمْلَةِ كَامِلَةً.`,
      english: `The nuance of "${displayWord}" (${meaningHint}) becomes clear when reading the full sentence.`,
      contextLabel: 'Reading Nuance',
    },
    {
      arabic: `دَوَّنَ الطَّالِبُ «${displayWord}» فِي دَفْتَرِ المُفْرَدَاتِ لِمُرَاجَعَتِهَا لَاحِقًا.`,
      english: `The student noted "${displayWord}" in the vocabulary notebook to review it later.`,
      contextLabel: 'Study Context',
    }
  );

  const fallbackExamples = filterUnique(candidates).slice(0, requestedCount);
  const quotaNotice =
    getActiveQuotaNotice() ||
    'AI service unavailable — added built-in study examples.';

  return {
    examples: fallbackExamples,
    source: 'fallback',
    notice: fallbackExamples.length > 0 ? quotaNotice : undefined,
  };
}

export async function generateCustomReadingPassageClient(params: {
  topic: string;
  level: ProficiencyLevel;
}): Promise<{
  titleAr: string;
  titleEn: string;
  textAr: string;
  description: string;
  source: 'gemini' | 'fallback';
}> {
  const cleanTopic = params.topic.trim() || 'الحياةُ اليَوميّةُ والقراءةُ';
  const targetLevel = params.level || 'intermediate';

  if (Date.now() >= getCooldownUntil()) {
    try {
      const res = await postServerApiJson<{
        titleAr?: string;
        titleEn?: string;
        textAr?: string;
        description?: string;
        source?: 'gemini' | 'fallback';
      }>(
        '/api/lesson/generate',
        {
          topic: cleanTopic,
          level: targetLevel,
        },
        SERVER_API_TIMEOUT_MS
      );

      if (res.ok && res.data?.textAr?.trim()) {
        return {
          titleAr: res.data.titleAr || cleanTopic,
          titleEn: res.data.titleEn || `Custom Passage: ${cleanTopic}`,
          textAr: res.data.textAr,
          description:
            res.data.description ||
            `Custom ${targetLevel} Arabic reading passage on ${cleanTopic}.`,
          source: res.data.source || 'fallback',
        };
      }
    } catch {
      // Fall through cleanly to local template
    }
  }

  const fallbackTemplates: Record<
    ProficiencyLevel,
    { textAr: string; titleAr: string; titleEn: string }
  > = {
    beginner: {
      titleAr: `حولَ موضوعِ: ${cleanTopic}`,
      titleEn: `Custom Reading: ${cleanTopic}`,
      textAr:
        `في الصَّباحِ الباكِرِ، يَفتَحُ القارئُ نافِذَةَ غُرفَتِهِ لِيَستَقبِلَ الهَواءَ النَّقِيَّ، ثُمَّ يَجلِسُ مَعَ كِتابٍ جَديدٍ يَتَناوَلُ موضوعَ «${cleanTopic}».\n\n` +
        `يَقرَأُ الجُمَلَ بِهُدوءٍ وَيُلاحِظُ مَعانيَ الكَلِماتِ الجَديدَةِ فِي سِياقِها اليَومِيِّ. وَعِندَما يَكتُبُ مُلاحظاتِهِ البَسيطَةَ، يَشعُرُ بِفَرحَةِ التَّقَدُّمِ وَالفَهمِ الواضِحِ.`,
    },
    intermediate: {
      titleAr: `تَأمُّلاتٌ فِي ${cleanTopic}`,
      titleEn: `Reflections on ${cleanTopic}`,
      textAr:
        `تُعَدُّ القِراءَةُ المُتَأنِّيَةُ مِن أَنجَعِ الوَسائلِ لِتَوسيعِ المَدارِكِ وَفَهمِ التَّفاصيلِ الدَّقيقَةِ فِي موضوعِ «${cleanTopic}». فَحينَ يَتَمَهَّلُ القارِئُ بَينَ السُّطورِ، يَلتَقِطُ الفِكرَةَ الرَّئيسَةَ وَيَربِطُ بَينَ الأَسبابِ وَالنَّتائجِ.\n\n` +
        `كَما تُساعِدُ المُمَارَسَةُ المُنتَظِمَةُ عَلَى تَثبيتِ المُفرَداتِ وَالتَّعابيرِ الأَصيلَةِ فِي الذّاكِرَةِ، لِيُصبِحَ التَّعبيرُ العَرَبِيُّ أَكثَرَ سَلاسَةً وَوُضوحًا فِي الحَياةِ العَمَلِيَّةِ.`,
    },
    advanced: {
      titleAr: `آفاقٌ أَدَبِيَّةٌ حَولَ ${cleanTopic}`,
      titleEn: `Literary Perspectives: ${cleanTopic}`,
      textAr:
        `لَطالَما شَكَّلَ البَحثُ فِي مَيدانِ «${cleanTopic}» مِساحَةً خِصبَةً لِلتَّفَكُّرِ وَاستِقراءِ التَّحَوُّلاتِ الثَّقافِيَّةِ وَالفِكرِيَّةِ؛ إِذْ تَتَشابَكُ الدَّلالاتُ اللُّغَوِيَّةُ مَعَ التَّجرِبَةِ الإِنسانِيَّةِ لِتُنتِجَ رُؤيَةً أَعمَقَ لِلعالَمِ.\n\n` +
        `وَمَن يَتَتَبَّعُ تَطَوُّرَ الأَساليبِ البَيانِيَّةِ فِي هَذا البابِ، يُدرِكُ أَنَّ الفَصاحَةَ الحَقَّةَ تَكمُنُ فِي التَّوازُنِ الدَّقيقِ بَينَ جَزالَةِ اللَّفظِ وَإِشراقِ المَعنى.`,
    },
  };

  const chosen = fallbackTemplates[targetLevel];
  return {
    titleAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(chosen.titleAr)),
    titleEn: chosen.titleEn,
    textAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(chosen.textAr)),
    description: `Custom ${targetLevel} reading passage created with Qalam Custom Reading Pack.`,
    source: 'fallback',
  };
}
