import {
  buildResilientWordAnalysis,
  findExactLexiconMatch,
  lookupFallbackWord,
} from '../data/fallbackLexicon';
import { generateFallbackLessonQuiz } from '../data/lessonQuizzes';
import type {
  DictationTargetItem,
  ListenChooseItem,
  RepeatTargetItem,
  SentenceReadingItem,
  SoundAlikePair,
} from '../data/listeningPronunciationData';
import type {
  FreeSpeechEvaluation,
  GeneratedConversation,
  GeneratedExam,
  LessonContentType,
  LessonQuizQuestion,
  LessonQuizResponse,
  ProficiencyLevel,
  SentencePair,
  TranscriptSegment,
  WordAnalysis,
} from '../types/arabic';
import { buildFallbackFreeSpeechEvaluation } from './arabicSpeechEval';
import {
  applySmartPartialTashkeel,
  extractYouTubeVideoId,
  formatAiSmartPartialTashkeel,
  formatMinimalArabicRoot,
  inferArabicWordType,
  normalizeArabicWord,
  normalizeStandaloneArabicKey,
  normalizeStandaloneVocabWord,
  parsePastedTranscriptSegments,
  sanitizeArabicTashkeel,
  stripFinalIrabForSpeech,
  stripTashkeel,
} from './arabic';
import {
  fetchGeminiGenerateContent,
  GeminiRestResult,
  getClientGeminiApiKey,
  isGeminiModelUnavailable,
  markGeminiModelUnavailable,
  notifyGeminiQuotaNotice,
  parseGeminiQuotaInfo,
  resetGeminiRoutingCaches,
} from './geminiAuth';

export { getClientGeminiApiKey };

const GEMINI_API_COOLDOWN_KEY = 'qalam_gemini_text_cooldown_until';
const GEMINI_QUOTA_REASON_KEY = 'qalam_gemini_text_quota_reason';
const GEMINI_RESPONSE_CACHE_KEY = 'qalam_gemini_response_cache_v1';
const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_FALLBACK_LITE_MODEL = 'gemini-2.5-flash-lite';
const GEMINI_TEXT_MODEL_CHAIN = [
  GEMINI_MODEL,
  GEMINI_FALLBACK_LITE_MODEL,
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
] as const;
const GEMINI_FETCH_TIMEOUT_MS = 30000;
const MAX_MEMORY_RESPONSE_CACHE = 200;
const MAX_PERSISTENT_RESPONSE_CACHE = 90;

let memoryCooldownUntil = 0;
let memoryQuotaNotice: string | null = null;

function createTimeoutController(timeoutMs = GEMINI_FETCH_TIMEOUT_MS): {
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

function isTransient503OrUnavailable(status: number, errorBody: string): boolean {
  return (
    status === 503 ||
    /"status"\s*:\s*"UNAVAILABLE"|high demand|currently unavailable|temporarily unavailable/i.test(
      errorBody
    )
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined') {
      window.setTimeout(resolve, ms);
    } else {
      setTimeout(resolve, ms);
    }
  });
}

async function executeGeminiWithRetryAndFallback(params: {
  payload: unknown;
  apiKey?: string;
  timeoutMs?: number;
  logPrefix: string;
}): Promise<{ result: GeminiRestResult; modelUsed: string }> {
  const timeoutMs = params.timeoutMs ?? GEMINI_FETCH_TIMEOUT_MS;
  const availableModels = GEMINI_TEXT_MODEL_CHAIN.filter((m) => !isGeminiModelUnavailable(m));
  const candidateModels =
    availableModels.length > 0
      ? availableModels
      : ([GEMINI_FALLBACK_LITE_MODEL, 'gemini-3.5-flash-lite'] as const);

  let lastResult: GeminiRestResult | null = null;
  let lastModelUsed: string = candidateModels[0];
  let lastError: unknown = null;

  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i];
    if (isGeminiModelUnavailable(model)) {
      continue;
    }

    const maxAttemptsForModel = model === GEMINI_MODEL ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttemptsForModel; attempt++) {
      const { controller, cleanup } = createTimeoutController(timeoutMs);
      try {
        const res = await fetchGeminiGenerateContent({
          model,
          apiKey: params.apiKey,
          signal: controller.signal,
          logPrefix: params.logPrefix,
          payload: params.payload,
        });

        const activeModel = res.modelUsed || model;
        lastResult = res;
        lastModelUsed = activeModel;

        if (res.response.ok) {
          return { result: res, modelUsed: activeModel };
        }

        const status = res.response.status;
        if (status === 401 || status === 403 || status === 429) {
          return { result: res, modelUsed: activeModel };
        }

        if (status === 404) {
          markGeminiModelUnavailable(activeModel);
          break;
        }

        if (isTransient503OrUnavailable(status, res.errorBody)) {
          if (attempt < maxAttemptsForModel) {
            console.warn(
              `[${params.logPrefix}] ${activeModel} returned HTTP ${status} (UNAVAILABLE); retrying briefly...`
            );
            await sleepMs(650);
            continue;
          }
          const nextModel = candidateModels.slice(i + 1).find((m) => !isGeminiModelUnavailable(m));
          if (nextModel) {
            console.warn(
              `[${params.logPrefix}] ${activeModel} unavailable (HTTP ${status}); falling back to ${nextModel}.`
            );
            await sleepMs(350);
          }
          break;
        }

        return { result: res, modelUsed: activeModel };
      } catch (err) {
        lastError = err;
        lastModelUsed = model;
        const timedOut = isTimeoutOrAbortError(err);
        if (timedOut) {
          const nextModel = candidateModels.slice(i + 1).find((m) => !isGeminiModelUnavailable(m));
          if (nextModel) {
            console.warn(
              `[${params.logPrefix}] ${model} timed out after ${Math.round(timeoutMs / 1000)}s; falling back to ${nextModel}.`
            );
            await sleepMs(300);
            break;
          }
          throw err;
        }
        throw err;
      } finally {
        cleanup();
      }
    }
  }

  if (lastResult) {
    return { result: lastResult, modelUsed: lastModelUsed };
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini request failed.');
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

    const writeToStorage = (storage: Storage | undefined, entries: Array<[string, StoredGeminiEntry]>) => {
      if (!storage) return;
      let candidate = [...entries];
      while (candidate.length > 0) {
        try {
          storage.setItem(GEMINI_RESPONSE_CACHE_KEY, JSON.stringify(Object.fromEntries(candidate)));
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
  resetGeminiRoutingCaches();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage?.removeItem(GEMINI_API_COOLDOWN_KEY);
      window.sessionStorage?.removeItem(GEMINI_QUOTA_REASON_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('qalam:gemini-key-changed', () => {
    clearGeminiCooldowns();
  });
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

function getLevelExampleInstruction(level: ProficiencyLevel): string {
  if (level === 'beginner') {
    return `LEARNER LEVEL: Beginner (المبتدئ)
- EVERY example sentence MUST be short and simple (4–8 Arabic words max).
- Use ONLY high-frequency everyday words (home, family, food, school, morning routine) and straightforward grammar (simple nominal or SVO/VSO clauses).
- Avoid complex subordinate clauses, passive voice, or rare idioms.`;
  }
  if (level === 'advanced') {
    return `LEARNER LEVEL: Advanced (المتقدم)
- EVERY example sentence MUST be rich, idiomatic, or nuanced (11–18 Arabic words).
- Use sophisticated vocabulary, natural literary/media phrasing, cohesive connectors, or authentic Arabic idioms suitable for educated native discourse.`;
  }
  return `LEARNER LEVEL: Intermediate (المتوسط)
- EVERY example sentence MUST be natural and moderately detailed (8–14 Arabic words).
- Use practical real-world vocabulary (work, study, travel, culture, conversations) and clear connected clause structure.`;
}

function cleanJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const unfenced = (fencedMatch ? fencedMatch[1] : trimmed)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!unfenced.startsWith('{') && !unfenced.startsWith('[')) {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return unfenced.slice(firstBrace, lastBrace + 1).trim();
    }
    const firstBracket = unfenced.indexOf('[');
    const lastBracket = unfenced.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      return unfenced.slice(firstBracket, lastBracket + 1).trim();
    }
  }
  return unfenced;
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
  code?: 'MISSING_KEY' | 'QUOTA_EXCEEDED' | 'AUTH_ERROR' | 'NETWORK_ERROR' | 'EMPTY_RESPONSE' | 'API_ERROR';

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

function stripMarkdownFormatting(text: string): string {
  return text
    .replace(/```(?:json|text|markdown)?/gi, '')
    .replace(/```/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/^[-*•]\s+/gm, '')
    .trim();
}

function parseGeminiTranslationOutput(
  rawText: string,
  trimmedWord: string,
  targetLevel: ProficiencyLevel
): WordAnalysis | null {
  const cleanedRaw = rawText.trim();
  if (!cleanedRaw) return null;

  // 1. Try JSON parsing (including markdown-fenced or prose-wrapped JSON)
  try {
    const jsonCandidate = cleanJsonString(cleanedRaw);
    if (jsonCandidate.startsWith('{')) {
      const parsed = JSON.parse(jsonCandidate) as Partial<Omit<WordAnalysis, 'word' | 'source'>> & {
        meaning?: string;
        translation?: string;
        english?: string;
        pos?: string;
      };

      const rawMeaning = (
        parsed.englishMeaning ||
        parsed.translation ||
        parsed.meaning ||
        parsed.english ||
        ''
      ).trim();

      if (rawMeaning && !rawMeaning.startsWith('Contextual Arabic word')) {
        const resolvedPartOfSpeech =
          (parsed.partOfSpeech || parsed.pos || '').trim() || 'Word';
        const resolvedWordType = inferArabicWordType(parsed.wordType || resolvedPartOfSpeech);
        const standaloneWordAr = normalizeStandaloneVocabWord(
          parsed.wordWithTashkeel || trimmedWord,
          {
            wordType: resolvedWordType,
            partOfSpeech: resolvedPartOfSpeech,
          }
        );
        const finalDisplayWord = applySmartPartialTashkeel(
          standaloneWordAr || parsed.wordWithTashkeel || trimmedWord
        );

        const rawExamples = Array.isArray(parsed.examples) ? parsed.examples : [];
        const cleanExamples = rawExamples
          .filter(
            (ex): ex is { arabic: string; english: string; contextLabel?: string } =>
              Boolean(ex && typeof ex.arabic === 'string' && ex.arabic.trim() && typeof ex.english === 'string' && ex.english.trim())
          )
          .slice(0, 3)
          .map((ex) => ({
            arabic: applySmartPartialTashkeel(ex.arabic.trim()),
            english: ex.english.trim(),
            contextLabel: ex.contextLabel?.trim(),
          }));

        const allowSimpleArabic =
          targetLevel === 'intermediate' || targetLevel === 'advanced';
        const rawSimpleArabic =
          allowSimpleArabic &&
          typeof parsed.simpleArabicMeaning === 'string' &&
          /[\u0621-\u064A]/.test(parsed.simpleArabicMeaning)
            ? applySmartPartialTashkeel(parsed.simpleArabicMeaning.trim())
            : undefined;

        return {
          word: stripTashkeel(finalDisplayWord),
          wordWithTashkeel: finalDisplayWord,
          vocalizedWord: stripFinalIrabForSpeech(
            parsed.vocalizedWord || finalDisplayWord,
            {
              wordType: resolvedWordType,
              partOfSpeech: resolvedPartOfSpeech,
            }
          ),
          partOfSpeech: resolvedPartOfSpeech,
          wordType: resolvedWordType,
          root: formatMinimalArabicRoot(parsed.root),
          transliteration: (parsed.transliteration || '').trim(),
          ...(rawSimpleArabic ? { simpleArabicMeaning: rawSimpleArabic } : {}),
          englishMeaning: rawMeaning,
          examples: cleanExamples,
          level: targetLevel,
          source: 'gemini',
        };
      }
    }
  } catch {
    // Fall through cleanly to plain-text parsing below
  }

  // 2. Clean plain-text / markdown fallback parsing
  const plain = stripMarkdownFormatting(cleanedRaw);
  if (!plain || plain.startsWith('{') || plain.startsWith('[')) {
    return null;
  }

  const lines = plain
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let englishMeaning = '';
  let transliteration = '';
  let partOfSpeech = 'Translation';
  const extraContextLines: string[] = [];

  for (const line of lines) {
    const meaningMatch = line.match(/^(?:english\s*)?(?:translation|meaning|definition)\s*:\s*(.+)$/i);
    if (meaningMatch?.[1]) {
      englishMeaning = meaningMatch[1].trim();
      continue;
    }
    const translitMatch = line.match(/^transliteration\s*:\s*(.+)$/i);
    if (translitMatch?.[1]) {
      transliteration = translitMatch[1].trim();
      continue;
    }
    const posMatch = line.match(/^part\s*of\s*speech\s*:\s*(.+)$/i);
    if (posMatch?.[1]) {
      partOfSpeech = posMatch[1].trim();
      continue;
    }
    const contextMatch = line.match(/^(?:context|note|usage)\s*:\s*(.+)$/i);
    if (contextMatch?.[1]) {
      extraContextLines.push(contextMatch[1].trim());
      continue;
    }
    extraContextLines.push(line);
  }

  if (!englishMeaning) {
    englishMeaning = extraContextLines.join(' — ').trim() || plain;
  } else if (extraContextLines.length > 0 && extraContextLines.join(' ').length < 180) {
    englishMeaning = `${englishMeaning} (${extraContextLines.join('; ')})`;
  }

  if (!englishMeaning) return null;

  const resolvedWordType = inferArabicWordType(partOfSpeech);
  const standaloneWordAr = normalizeStandaloneVocabWord(trimmedWord, {
    wordType: resolvedWordType,
    partOfSpeech,
  });
  const finalDisplayWord = applySmartPartialTashkeel(standaloneWordAr || trimmedWord);

  return {
    word: stripTashkeel(finalDisplayWord),
    wordWithTashkeel: finalDisplayWord,
    vocalizedWord: stripFinalIrabForSpeech(finalDisplayWord, {
      wordType: resolvedWordType,
      partOfSpeech,
    }),
    partOfSpeech,
    wordType: resolvedWordType,
    root: '',
    transliteration,
    englishMeaning,
    examples: [],
    level: targetLevel,
    source: 'gemini',
  };
}

async function parseResponseJsonSafe<T>(response: Response): Promise<{
  data: T | null;
  isHtml: boolean;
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
      parseError: isHtml ? 'Server returned HTML instead of JSON.' : 'Empty JSON response.',
    };
  }

  try {
    return {
      data: JSON.parse(rawText) as T,
      isHtml: false,
    };
  } catch (err) {
    return {
      data: null,
      isHtml: false,
      parseError: err instanceof Error ? err.message : 'Invalid JSON response.',
    };
  }
}

async function generateGeminiJson<T>(params: {
  prompt: string;
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<T | null> {
  const apiKey = getClientGeminiApiKey();
  if (!apiKey) return null;
  if (Date.now() < getCooldownUntil()) return null;

  try {
    const { result, modelUsed } = await executeGeminiWithRetryAndFallback({
      apiKey,
      timeoutMs: params.timeoutMs ?? GEMINI_FETCH_TIMEOUT_MS,
      logPrefix: 'Gemini Client',
      payload: {
        systemInstruction: {
          parts: [{ text: params.systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: params.prompt }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: params.responseSchema,
        },
      },
    });

    const { response, errorBody, url } = result;

    if (!response.ok) {
      let extractedMessage = '';
      try {
        const parsed = JSON.parse(errorBody) as { error?: { message?: string } };
        if (parsed?.error?.message) {
          extractedMessage = parsed.error.message;
        }
      } catch {
        // not json
      }
      const targetUrl =
        url || `https://generativelanguage.googleapis.com/v1beta/models/${modelUsed}:generateContent`;
      const detail = extractedMessage || errorBody || response.statusText;
      console.error(
        `[Gemini Client] Request to ${targetUrl} failed (HTTP ${response.status} ${response.statusText}): ${detail}`
      );
      if (response.status === 429 || /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(errorBody)) {
        const quota = parseGeminiQuotaInfo(errorBody, 'text');
        setCooldown(quota.cooldownMs, quota.userMessage);
        notifyGeminiQuotaNotice(quota.userMessage);
      } else if (
        response.status === 401 ||
        response.status === 403 ||
        /API_KEY_INVALID|PERMISSION_DENIED/i.test(errorBody)
      ) {
        setCooldown(60 * 60 * 1000);
      }
      return null;
    }

    const { data: payload, isHtml, parseError } = await parseResponseJsonSafe<{
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    }>(response);

    if (!payload) {
      console.warn(
        `[Gemini Client] ${isHtml ? 'Endpoint returned HTML instead of JSON; falling back cleanly.' : parseError || 'Empty JSON payload.'}`
      );
      return null;
    }

    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      console.warn('[Gemini Client] Response succeeded but contained no candidate text:', payload);
      return null;
    }

    return JSON.parse(cleanJsonString(rawText)) as T;
  } catch (err) {
    console.warn(
      `[Gemini Client] Request failed, using built-in fallback:`,
      err instanceof Error ? err.message : err
    );
    return null;
  }
}

export async function analyzeArabicWordClient(params: {
  word: string;
  contextSentence?: string;
  level?: ProficiencyLevel;
  bypassCache?: boolean;
}): Promise<WordAnalysis> {
  const trimmedWord = params.word.trim();
  const trimmedContext = params.contextSentence?.trim() || trimmedWord;
  const targetLevel: ProficiencyLevel = params.level ?? 'intermediate';
  const cacheKey = `word::${targetLevel}::${normalizeStandaloneArabicKey(trimmedWord)}::${normalizePhraseCacheKey(trimmedContext).slice(0, 120)}`;

  if (!params.bypassCache) {
    const cached = getCachedGeminiResult<WordAnalysis>(cacheKey);
    if (cached && !isFakePlaceholderTranslation(cached)) {
      return { ...cached, source: 'cache' };
    }
  }

  const pending = inFlightClientTasks.get(cacheKey);
  if (pending) {
    return pending as Promise<WordAnalysis>;
  }

  const task = (async (): Promise<WordAnalysis> => {
    const apiKey = getClientGeminiApiKey();

    if (Date.now() < getCooldownUntil()) {
      const cooldownMsg =
        getActiveQuotaNotice() ||
        'Gemini free quota is cooling down. Showing built-in Arabic analysis.';
      console.warn('[Qalam Translation] Skipping request during quota cooldown:', cooldownMsg);
      return buildResilientWordAnalysis(trimmedWord, trimmedContext, cooldownMsg, targetLevel);
    }

    const includeSimpleArabicMeaning =
      targetLevel === 'intermediate' || targetLevel === 'advanced';

    const prompt = `Translate and analyze this Arabic word or phrase accurately for a ${targetLevel} learner.
Arabic word/phrase: "${trimmedWord}"
${trimmedContext !== trimmedWord ? `Context sentence: "${trimmedContext}"` : ''}

Give an accurate, natural English translation (including brief contextual meaning if helpful in this sentence).

${getLevelExampleInstruction(targetLevel)}

Return JSON with:
- wordWithTashkeel: normalize/extract the standalone vocabulary/dictionary form (NOT locked to sentence-specific grammatical case endings / الإعراب such as genitive -i or accusative -a/-an; e.g. turn "المَكْتَبَةِ" into "المَكْتَبَة", "كِتَابًا" into "كِتَاب", while keeping inherent past verbs or adverbs natural). Include essential Shaddah and Smart Partial Tashkeel.
- vocalizedWord: the exact same standalone Arabic word with full internal harakat in pausal form WITHOUT trailing case vowels or tanween on the final letter.
- partOfSpeech: concise English POS (e.g. "Noun", "Verb (Present)", "Adjective", "Phrase").
- wordType: ONE Arabic category from: "اسم", "فعل", "حرف", "ظرف", "صفة", or "ضمير".
- root: ONLY the 3 or 4 root Arabic letters separated by " - " (e.g. "ك - ت - ب"), or "" if none.
- transliteration: clean Latin phonetic transliteration of the standalone word/phrase.${
      includeSimpleArabicMeaning
        ? `
- simpleArabicMeaning: "معنى الكلمة" — a very brief, simplified explanation of the Arabic word using the simplest, clearest Arabic words possible (3–8 Arabic words max; e.g. "مَسْؤُولِيَّة" -> "تَحَمُّلُ الوَاجِبِ وَنَتَائِجِ الأَفْعَالِ"، "مُبَادَرَة" -> "خُطْوَةٌ يَبْدَأُ بِهَا الشَّخْصُ لِتَحْقِيقِ هَدَفٍ").`
        : ''
    }
- englishMeaning: accurate English translation and brief contextual meaning if needed.
- examples: 2 natural Arabic sentences strictly calibrated to the ${targetLevel} level with Smart Partial Tashkeel, English translation, and contextLabel.`;

    try {
      const { result, modelUsed } = await executeGeminiWithRetryAndFallback({
        apiKey: apiKey || undefined,
        timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
        logPrefix: 'Qalam Translation',
        payload: {
          systemInstruction: {
            parts: [
              {
                text: 'You are an expert Arabic-English translator and linguist. Provide an accurate, natural English translation and brief contextual meaning. Prefer clean JSON matching the requested schema, with standalone vocabulary normalization and pausal vocalizedWord.',
              },
            ],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: prompt }],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                wordWithTashkeel: { type: 'STRING' },
                vocalizedWord: { type: 'STRING' },
                partOfSpeech: { type: 'STRING' },
                wordType: { type: 'STRING' },
                root: { type: 'STRING' },
                transliteration: { type: 'STRING' },
                ...(includeSimpleArabicMeaning
                  ? { simpleArabicMeaning: { type: 'STRING' } }
                  : {}),
                englishMeaning: { type: 'STRING' },
                examples: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      arabic: { type: 'STRING' },
                      english: { type: 'STRING' },
                      contextLabel: { type: 'STRING' },
                    },
                    required: ['arabic', 'english'],
                  },
                },
              },
              required: [
                'wordWithTashkeel',
                'vocalizedWord',
                'partOfSpeech',
                'wordType',
                'root',
                'transliteration',
                ...(includeSimpleArabicMeaning ? ['simpleArabicMeaning'] : []),
                'englishMeaning',
                'examples',
              ],
            },
          },
        },
      });

      const { response, errorBody } = result;

      if (!response.ok) {
        console.error(
          `[Qalam Translation] ${modelUsed} error HTTP ${response.status} ${response.statusText}:`,
          errorBody
        );

        let userMessage = `Gemini translation failed (HTTP ${response.status}). Please try again.`;

        if (/Server Gemini API key not configured|no client API key is configured/i.test(errorBody)) {
          userMessage =
            'Translation notice: Gemini API key is not configured — showing built-in Arabic analysis.';
        } else if (
          response.status === 429 ||
          /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(errorBody)
        ) {
          const quota = parseGeminiQuotaInfo(errorBody, 'text');
          userMessage =
            quota.scope === 'daily'
              ? 'Gemini free daily translation quota was reached (HTTP 429). Please try again later.'
              : 'Gemini free translation quota is cooling down (HTTP 429). Please wait a few seconds and try again.';
          setCooldown(quota.cooldownMs, userMessage);
          notifyGeminiQuotaNotice(userMessage);
        } else if (
          response.status === 401 ||
          response.status === 403 ||
          /API_KEY_INVALID|PERMISSION_DENIED/i.test(errorBody)
        ) {
          setCooldown(60 * 60 * 1000, 'Gemini API key was rejected (HTTP 401/403).');
          userMessage = `Translation failed: Gemini API key was rejected (HTTP ${response.status}).`;
        }

        return buildResilientWordAnalysis(trimmedWord, trimmedContext, userMessage, targetLevel);
      }

      const { data: payload } = await parseResponseJsonSafe<{
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string }>;
          };
        }>;
      }>(response);
      const rawText =
        payload?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('\n')
          .trim() || '';

      if (!rawText) {
        console.warn('[Qalam Translation] Gemini returned empty response payload:', payload);
        return buildResilientWordAnalysis(
          trimmedWord,
          trimmedContext,
          'Showing built-in Arabic analysis (Gemini returned empty response).',
          targetLevel
        );
      }

      const parsedResult = parseGeminiTranslationOutput(rawText, trimmedWord, targetLevel);
      if (!parsedResult) {
        console.warn('[Qalam Translation] Could not parse Gemini translation response:', rawText);
        return buildResilientWordAnalysis(
          trimmedWord,
          trimmedContext,
          'Showing built-in Arabic analysis (Gemini response could not be parsed).',
          targetLevel
        );
      }

      setCachedGeminiResult(cacheKey, parsedResult);
      return parsedResult;
    } catch (err) {
      const isTimeout = isTimeoutOrAbortError(err);
      console.warn(
        `[Qalam Translation] Request failed, using built-in analysis:`,
        err
      );

      const userMessage = isTimeout
        ? 'Translation request timed out — showing built-in Arabic analysis.'
        : 'Gemini translation service temporarily unavailable — showing built-in Arabic analysis.';

      return buildResilientWordAnalysis(trimmedWord, trimmedContext, userMessage, targetLevel);
    }
  })();

  inFlightClientTasks.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlightClientTasks.delete(cacheKey);
  }
}

export function hasInstantLexiconMatch(word: string): boolean {
  return Boolean(findExactLexiconMatch(word));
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

  const apiKey = getClientGeminiApiKey();
  if (Date.now() < getCooldownUntil() || !params.textAr.trim()) {
    return fallbackPayload;
  }

  if (!apiKey) {
    try {
      const { controller, cleanup } = createTimeoutController(GEMINI_FETCH_TIMEOUT_MS);
      try {
        const resp = await fetch('/api/lesson/quiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            lessonId: params.lessonId,
            titleEn: cleanTitle,
            textAr: params.textAr,
            level: params.level || 'intermediate',
            attemptNumber,
            previousQuestions,
          }),
        });
        if (resp.ok) {
          const { data } = await parseResponseJsonSafe<LessonQuizResponse>(resp);
          if (data && Array.isArray(data.questions) && data.questions.length > 0) {
            if (!isRetake && data.source === 'gemini') {
              setCachedGeminiResult(cacheKey, data);
            }
            return data;
          }
        }
      } finally {
        cleanup();
      }
    } catch {
      // Fall through to local fallback quiz
    }
    return fallbackPayload;
  }

  const antiRepeatSection =
    previousQuestions.length > 0
      ? `\n\nPREVIOUSLY ASKED QUESTIONS (DO NOT REPEAT, REWORD, OR TEST THE SAME DETAIL AS THESE):\n${previousQuestions
          .map((q, idx) => `${idx + 1}. ${q}`)
          .join('\n')}`
      : '';

  const prompt = `Create exactly 3 multiple-choice reading comprehension questions based strictly on this Arabic passage for a ${params.level || 'intermediate'} learner.${
    isRetake
      ? ` This is retake attempt #${attemptNumber}: generate 3 COMPLETELY FRESH, distinct questions targeting different sentences, actions, details, vocabulary meanings, or inferences from the passage.`
      : ''
  }

Passage Title: "${cleanTitle}"
Arabic Text:
"""
${params.textAr.slice(0, 3000)}
"""

Rules:
- Each question must test real comprehension of facts, actions, or ideas stated directly in the passage above.
- Provide questionEn (clear English question), questionAr (Arabic question formatted with Smart Partial Tashkeel), 4 distinct options (concise English answers with key Arabic phrase in parentheses where helpful), correctIndex (0-3), and explanation (1 short sentence quoting or citing the relevant passage detail).${antiRepeatSection}`;

  const parsed = await generateGeminiJson<{
    questions?: Array<{
      questionEn?: string;
      questionAr?: string;
      options?: string[];
      correctIndex?: number;
      explanation?: string;
    }>;
  }>({
    prompt,
    systemInstruction:
      'You are an Arabic reading comprehension assessment designer. Return exactly 3 grounded, distinct multiple-choice questions in compact JSON.',
    timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        questions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              questionEn: { type: 'STRING' },
              questionAr: { type: 'STRING' },
              options: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
              correctIndex: { type: 'INTEGER' },
              explanation: { type: 'STRING' },
            },
            required: ['questionEn', 'questionAr', 'options', 'correctIndex', 'explanation'],
          },
        },
      },
      required: ['questions'],
    },
  });

  if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    return fallbackPayload;
  }

  const prevSet = new Set(
    previousQuestions.map((q) => stripTashkeel(q).toLowerCase().replace(/\s+/g, ' ').trim())
  );

  const nonce = Date.now().toString(36).slice(-4);
  const sanitizedAll: LessonQuizQuestion[] = parsed.questions.slice(0, 3).map((q, idx) => {
    const options =
      Array.isArray(q.options) && q.options.length >= 2
        ? q.options.slice(0, 4)
        : ['Option A', 'Option B', 'Option C', 'Option D'];
    const safeIdx =
      typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < options.length
        ? q.correctIndex
        : 0;
    return {
      id: `ai-q-${attemptNumber}-${idx + 1}-${nonce}`,
      questionEn: q.questionEn || 'What does the passage describe?',
      questionAr: applySmartPartialTashkeel(q.questionAr || ''),
      options,
      correctIndex: safeIdx,
      explanation: q.explanation || 'Stated directly in the reading passage.',
    };
  });

  const distinctAi = isRetake
    ? sanitizedAll.filter((q) => {
        const enNorm = stripTashkeel(q.questionEn).toLowerCase().replace(/\s+/g, ' ').trim();
        const arNorm = stripTashkeel(q.questionAr).toLowerCase().replace(/\s+/g, ' ').trim();
        return !prevSet.has(enNorm) && !prevSet.has(arNorm);
      })
    : sanitizedAll;

  const finalQuestions =
    distinctAi.length >= 3
      ? distinctAi.slice(0, 3)
      : [
          ...distinctAi,
          ...fallbackPayload.questions.filter(
            (fb) =>
              !distinctAi.some(
                (aiQ) =>
                  stripTashkeel(aiQ.questionEn).toLowerCase() ===
                  stripTashkeel(fb.questionEn).toLowerCase()
              )
          ),
        ].slice(0, 3);

  const quizResult: LessonQuizResponse = {
    questions: finalQuestions,
    source: distinctAi.length > 0 ? 'gemini' : 'fallback',
  };
  if (!isRetake) {
    setCachedGeminiResult(cacheKey, quizResult);
  }
  return quizResult;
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
  const timerCleanup = cleanup;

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
    timerCleanup();
  }

  return {
    ok: false,
    suggestedTitle: suggestedTitle || undefined,
    message: suggestedTitle
      ? `تم التعرّف على عنوان الفيديو («${suggestedTitle}»). لا يمكن سحب ترجمة يوتيوب مباشرة من المتصفح؛ ألصق نص الفيديو (العربي أو الإنجليزي مع التوقيت إن وُجد) أدناه أو انشر الفيديو مباشرة.`
      : 'لا يمكن سحب ترجمة يوتيوب مباشرة من المتصفح. ألصق نص الفيديو الحقيقي أدناه (مع التوقيت إن وُجد) أو انشر الدرس كفيديو مباشرة.',
  };
}

function buildClientSmartPartialTashkeelPrompt(params: {
  passage: string;
  level: ProficiencyLevel;
  title?: string;
}): string {
  return `Apply syntactically and morphologically accurate Smart Partial Tashkeel (التشكيل الجزئي الذكي) to the following Arabic reading passage for a ${params.level} learner.
${params.title ? `Title: "${params.title}"\n` : ''}
Arabic Text:
"""
${params.passage}
"""

Mandatory Grammatical & Morphological Rules (الضبط النحوي والصرفي الدقيق):
1. Analyze the COMPLETE sentence and clause context before marking any word ending (حركة الإعراب):
   - المبتدأ والخبر والفاعل ونائب الفاعل: mark nominative endings accurately (الرفع، مثل: الصّورةُ الغالبةُ).
   - التبعية (النعت والعطف والتوكيد والبدل): strictly match the case ending of the head noun (مثل: الصّورةُ الغالبةُ).
   - النواصب والجوازم: mark present verbs after (أنْ، لنْ، كيْ، حتّى) as mansub (فتحة، مثل: أنْ يعبأَ)، and after (لمْ، لمّا، لا النّاهية) as majzum (سكون أو حذف حرف العلّة/النّون).
   - الإضافة وحروف الجر: mark every مضاف إليه and مجرور بحرف الجر accurately in the genitive (الجرّ، مثل: إيقاعِ التّصديقِ).
   - النواسخ والمفاعيل والحال والتمييز وجمع المؤنّث السّالم والممنوع من الصّرف: mark according to standard Arabic grammar.
   - Tanwin Fath: place ً on the letter BEFORE trailing Alef/Alef Maqsura (كتابًا), never on Alef itself.
2. Morphology & Partial Style:
   - Add essential Shaddah (الشّدّة) on doubled letters, sun letters after الـ، and nisba endings (ـيّ/ـيّة).
   - Add essential Sukun on diphthongs (بيْت، يوْم) and short particles (مِنْ، عَنْ، لَمْ، أَنْ، قَدْ).
   - Keep internal disambiguation vowels ONLY where needed (such as passive كُتِبَ or Form II/IV يُعلِّمُ) and leave clear middle letters uncluttered.
3. Strict Character Integrity:
   - Keep EVERY Arabic word, spelling, hamza, punctuation mark (، ؛ ؟ . : ! « » -), number, space, double space, and line break verbatim.
   - NEVER place diacritics on spaces, newlines, punctuation marks (، ؛ ؟ . : !), digits, or at the start of a line. Every diacritic must follow a valid Arabic base letter.
   - Return formattedTextAr and a concise 1-sentence descriptionEn.`;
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

  const clientApiKey = getClientGeminiApiKey();

  // 1. Primary path: server-side /api/lesson/process (supports chunking, server key, & Gemini 4 Hydrogen)
  try {
    const { controller, cleanup } = createTimeoutController(26000);
    try {
      const serverRes = await fetch('/api/lesson/process', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contentType: 'text',
          title: params.title?.trim() || '',
          level: params.level,
          textAr: originalText,
          apiKey: clientApiKey || undefined,
        }),
      });

      if (serverRes.ok) {
        const { data } = await parseResponseJsonSafe<{
          formattedTextAr?: string;
          description?: string;
          source?: 'gemini' | 'fallback';
        }>(serverRes);
        if (data?.source === 'gemini' && data.formattedTextAr?.trim()) {
          return {
            formattedTextAr: formatAiSmartPartialTashkeel(
              originalText,
              data.formattedTextAr
            ),
            description: data.description?.trim() || defaultDesc,
            source: 'gemini',
          };
        }
      }
    } finally {
      cleanup();
    }
  } catch {
    // Fall through to client Gemini proxy/direct path
  }

  // 2. Secondary path: /api/gemini/generateContent or direct client key
  if (Date.now() >= getCooldownUntil()) {
    try {
      const { result } = await executeGeminiWithRetryAndFallback({
        apiKey: clientApiKey || undefined,
        timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
        logPrefix: 'Smart Tashkeel Client',
        payload: {
          systemInstruction: {
            parts: [
              {
                text: 'You are an authoritative Modern Standard Arabic (الفصحى) grammarian and textbook editor. Apply syntactically accurate Smart Partial Tashkeel strictly anchored to valid Arabic letters without altering words, punctuation, spaces, or line breaks.',
              },
            ],
          },
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: buildClientSmartPartialTashkeelPrompt({
                    passage: originalText.slice(0, 3500),
                    level: params.level,
                    title: params.title?.trim(),
                  }),
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: 'OBJECT',
              properties: {
                formattedTextAr: { type: 'STRING' },
                descriptionEn: { type: 'STRING' },
              },
              required: ['formattedTextAr', 'descriptionEn'],
            },
          },
        },
      });

      if (result.response.ok) {
        const { data: payload } = await parseResponseJsonSafe<{
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        }>(result.response);
        const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (rawText) {
          const parsed = JSON.parse(cleanJsonString(rawText)) as {
            formattedTextAr?: string;
            descriptionEn?: string;
          };
          if (parsed.formattedTextAr?.trim()) {
            return {
              formattedTextAr: formatAiSmartPartialTashkeel(
                originalText,
                parsed.formattedTextAr
              ),
              description: parsed.descriptionEn?.trim() || defaultDesc,
              source: 'gemini',
            };
          }
        }
      }
    } catch {
      // Fall through cleanly to sanitized deterministic fallback
    }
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

    const parsedSegments = parsePastedTranscriptSegments(
      cleanText,
      params.estimatedDuration || 240
    );
    let finalSegments = parsedSegments;
    let description =
      'YouTube video lesson with synced Arabic transcript and Smart Partial Tashkeel.';
    let source: 'gemini' | 'fallback' = 'fallback';
    const hasArabic = /[\u0600-\u06FF]/.test(cleanText);

    const apiKey = getClientGeminiApiKey();
    if (Date.now() >= getCooldownUntil() && parsedSegments.length > 0 && (apiKey || params.youtubeUrl)) {
      const batch = parsedSegments.slice(0, 18);
      const numberedInput = batch
        .map((s, idx) => `[${idx}] (${Math.round(s.startSec)}s-${Math.round(s.endSec)}s): ${s.textAr}`)
        .join('\n');

      const aiResult = apiKey
        ? await generateGeminiJson<{
            items?: Array<{ textAr?: string }>;
            descriptionEn?: string;
          }>({
            prompt: `Format and polish ONLY this exact pasted transcript for a ${params.level} Arabic learner. Strictly preserve every segment's real content without inventing extra dialogue.
Video Title: "${cleanTitle}"
Segments:
${numberedInput}

Rules:
- Return EXACTLY ${batch.length} items in "items" matching the exact order above.
- ${hasArabic ? 'Keep the original Arabic words, punctuation, and spacing intact; apply syntactically accurate Smart Partial Tashkeel (الإعراب الصحيح لأواخر الكلمات، النواصب والجوازم، الإضافة، التبعية، الشّدّة والسكون). NEVER place diacritics on spaces or punctuation.' : `Translate each segment faithfully into natural Modern Standard Arabic (${params.level} level) and apply syntactically accurate Smart Partial Tashkeel.`}
- Also provide descriptionEn: a concise 1-sentence English summary.`,
            systemInstruction:
              'You are an Arabic grammarian and editor. Format pasted transcripts faithfully with syntactically accurate Smart Partial Tashkeel without altering words or placing diacritics on punctuation or spaces.',
            timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
            responseSchema: {
              type: 'OBJECT',
              properties: {
                items: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      textAr: { type: 'STRING' },
                    },
                    required: ['textAr'],
                  },
                },
                descriptionEn: { type: 'STRING' },
              },
              required: ['items'],
            },
          })
        : null;

      if (aiResult?.descriptionEn?.trim()) {
        description = aiResult.descriptionEn.trim();
      }
      if (Array.isArray(aiResult?.items)) {
        source = 'gemini';
        finalSegments = parsedSegments.map((seg, idx) => {
          const aiText = aiResult.items?.[idx]?.textAr?.trim();
          if (!aiText) return seg;
          return {
            ...seg,
            textAr: hasArabic
              ? formatAiSmartPartialTashkeel(seg.textAr, aiText)
              : sanitizeArabicTashkeel(applySmartPartialTashkeel(aiText)),
          };
        });
      }
    }

    const maxEndSec =
      finalSegments.length > 0
        ? Math.ceil(finalSegments[finalSegments.length - 1].endSec)
        : params.estimatedDuration || 240;

    return {
      formattedTextAr: finalSegments.map((s) => s.textAr).join('\n\n'),
      transcriptSegments: finalSegments,
      videoDurationSeconds: Math.max(params.estimatedDuration || 0, maxEndSec),
      description,
      source,
    };
  }

  // Standard Arabic reading text: use Gemini Smart Partial Tashkeel + strict alignment & sanitization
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

  const apiKey = getClientGeminiApiKey();
  if (!apiKey || Date.now() < getCooldownUntil()) {
    const fb = params.fallbackBuilder();
    const qNotice = getActiveQuotaNotice();
    return qNotice ? { ...fb, notice: qNotice } : fb;
  }

  const levelLabels: Record<ProficiencyLevel, { en: string; ar: string }> = {
    beginner: { en: 'Beginner', ar: 'المبتدئ' },
    intermediate: { en: 'Intermediate', ar: 'المتوسط' },
    advanced: { en: 'Advanced', ar: 'المتقدم' },
  };

  const cleanWords = params.words.slice(0, 14);
  const questionCount = Math.max(3, Math.min(10, params.count));
  const wordsSummary =
    cleanWords.length > 0
      ? cleanWords
          .map(
            (w, i) =>
              `${i + 1}. "${w.wordWithTashkeel}" (${w.partOfSpeech || 'word'}) = "${w.englishMeaning}"${w.exampleAr ? ` | example: ${w.exampleAr}` : ''}`
          )
          .join('\n')
      : 'No custom saved cards yet; generate essential level-appropriate Modern Standard Arabic words.';

  const prompt = `Create a ${questionCount}-question Arabic vocabulary & contextual comprehension exam for a ${params.level} (${levelLabels[params.level].ar}) learner.
Focus mode: ${params.focus}

Learner's Saved Vocabulary Words (treat as flexible standalone dictionary entries, NOT frozen to any single sentence's case ending / i'rab):
${wordsSummary}

Requirements:
- Prioritize testing the learner's saved Arabic words listed above.
- Treat each saved word as a flexible vocabulary item: naturally inflect or adapt its case endings, prefixes (like ال or بـ), or verb forms inside fill-in-the-blank and contextual sentences so every Arabic sentence is 100% grammatical, while keeping targetWordAr clear as the standalone dictionary form.
- Mix question types: "meaning" (identify the exact English meaning from context), "fill_blank" (complete an Arabic sentence with ______ using the right Arabic word from 4 choices), and "usage" (choose the best Arabic sentence or contextual nuance).
- Use Smart Partial Tashkeel (التشكيل الجزئي الذكي) on all Arabic prompts, sentences, and Arabic options.
- Always provide exactly 4 distinct options per question and accurate correctIndex (0..3).
- Provide concise bilingual feedback (explanationEn and explanationAr).`;

  const parsed = await generateGeminiJson<{
    titleEn?: string;
    titleAr?: string;
    questions?: Array<{
      type?: string;
      targetWordAr?: string;
      promptAr?: string;
      promptEn?: string;
      contextSentenceAr?: string;
      options?: string[];
      correctIndex?: number;
      explanationEn?: string;
      explanationAr?: string;
    }>;
  }>({
    prompt,
    systemInstruction:
      'You are an Arabic assessment designer creating crisp, pedagogical, textbook-quality Modern Standard Arabic exams.',
    timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        titleEn: { type: 'STRING' },
        titleAr: { type: 'STRING' },
        questions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              type: { type: 'STRING' },
              targetWordAr: { type: 'STRING' },
              promptAr: { type: 'STRING' },
              promptEn: { type: 'STRING' },
              contextSentenceAr: { type: 'STRING' },
              options: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
              correctIndex: { type: 'INTEGER' },
              explanationEn: { type: 'STRING' },
              explanationAr: { type: 'STRING' },
            },
            required: [
              'type',
              'targetWordAr',
              'promptAr',
              'promptEn',
              'options',
              'correctIndex',
              'explanationEn',
              'explanationAr',
            ],
          },
        },
      },
      required: ['titleEn', 'titleAr', 'questions'],
    },
  });

  if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    return params.fallbackBuilder();
  }

  const sanitizedQuestions = parsed.questions.slice(0, questionCount).map((q, idx) => {
    const normalizedTarget = normalizeArabicWord(q.targetWordAr || '');
    const matchedCard = cleanWords.find(
      (w) => normalizeArabicWord(w.wordWithTashkeel || '') === normalizedTarget
    );
    const qType: 'meaning' | 'fill_blank' | 'usage' =
      q.type === 'fill_blank' || q.type === 'usage' ? q.type : 'meaning';
    const opts =
      Array.isArray(q.options) && q.options.length >= 2
        ? q.options.slice(0, 4)
        : ['Option A', 'Option B', 'Option C', 'Option D'];
    const safeIdx =
      typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < opts.length
        ? q.correctIndex
        : 0;

    return {
      id: `ai-exam-q-${idx + 1}`,
      type: qType,
      targetCardId: matchedCard?.id,
      targetWordAr: applySmartPartialTashkeel(q.targetWordAr || ''),
      promptAr: applySmartPartialTashkeel(q.promptAr || ''),
      promptEn: q.promptEn || 'Select the best answer:',
      contextSentenceAr: q.contextSentenceAr
        ? applySmartPartialTashkeel(q.contextSentenceAr)
        : undefined,
      options: opts.map((o) => (/[\u0600-\u06FF]/.test(o) ? applySmartPartialTashkeel(o) : o)),
      correctIndex: safeIdx,
      explanationEn: q.explanationEn || 'Review this word in context.',
      explanationAr: applySmartPartialTashkeel(q.explanationAr || ''),
    };
  });

  const examResult: GeneratedExam = {
    titleEn: parsed.titleEn || `${levelLabels[params.level].en} Vocabulary Exam`,
    titleAr: applySmartPartialTashkeel(
      parsed.titleAr || `امتحانُ المفرداتِ — المستوى ${levelLabels[params.level].ar}`
    ),
    level: params.level,
    questions: sanitizedQuestions,
    source: 'gemini',
  };
  setCachedGeminiResult(cacheKey, examResult);
  return examResult;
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

  const apiKey = getClientGeminiApiKey();
  if (!apiKey || Date.now() < getCooldownUntil()) {
    const fb = params.fallbackBuilder();
    const qNotice = getActiveQuotaNotice();
    return qNotice ? { ...fb, notice: qNotice } : fb;
  }
  const cleanWords = params.words.slice(0, 8);
  const wordsInstruction =
    cleanWords.length > 0
      ? cleanWords.map((w) => `- ${w.wordWithTashkeel} (${w.englishMeaning})`).join('\n')
      : '- Use practical, natural vocabulary suited to the learner level.';

  const prompt = `Generate a realistic Modern Standard Arabic dialogue scenario and practice sentences for a ${params.level} learner.
Scenario / Topic: "${chosenScenario}"
${getLevelExampleInstruction(params.level)}

Naturally weave as many of these saved learner vocabulary items as fit naturally into the dialogue & practice sentences (treat them as flexible standalone dictionary entries — adapt case endings/prefixes/verb conjugation naturally to fit each sentence's grammar rather than using frozen citation endings):
${wordsInstruction}

Requirements:
- Produce 6 natural dialogue turns alternating between a conversational partner ("partner") and the learner ("learner").
- Include Arabic text with Smart Partial Tashkeel (التشكيل الجزئي الذكي), clean transliteration, natural English translation, and list which target words appeared in each turn (usedWords).
- Also produce 4 standalone real-life practice sentences featuring the learner's vocabulary (grammatically adapted in fresh natural contexts) with a brief tipEn for speaking practice.`;

  const parsed = await generateGeminiJson<{
    titleAr?: string;
    titleEn?: string;
    settingAr?: string;
    settingEn?: string;
    targetWords?: string[];
    turns?: Array<{
      speakerAr?: string;
      speakerEn?: string;
      role?: string;
      arabic?: string;
      transliteration?: string;
      english?: string;
      usedWords?: string[];
    }>;
    practiceSentences?: Array<{
      arabic?: string;
      english?: string;
      focusWordAr?: string;
      tipEn?: string;
    }>;
  }>({
    prompt,
    systemInstruction:
      'You are a native Modern Standard Arabic conversation coach creating authentic, expressive dialogues with Smart Partial Tashkeel.',
    timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        titleAr: { type: 'STRING' },
        titleEn: { type: 'STRING' },
        settingAr: { type: 'STRING' },
        settingEn: { type: 'STRING' },
        targetWords: { type: 'ARRAY', items: { type: 'STRING' } },
        turns: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              speakerAr: { type: 'STRING' },
              speakerEn: { type: 'STRING' },
              role: { type: 'STRING' },
              arabic: { type: 'STRING' },
              transliteration: { type: 'STRING' },
              english: { type: 'STRING' },
              usedWords: { type: 'ARRAY', items: { type: 'STRING' } },
            },
            required: [
              'speakerAr',
              'speakerEn',
              'role',
              'arabic',
              'transliteration',
              'english',
              'usedWords',
            ],
          },
        },
        practiceSentences: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              arabic: { type: 'STRING' },
              english: { type: 'STRING' },
              focusWordAr: { type: 'STRING' },
              tipEn: { type: 'STRING' },
            },
            required: ['arabic', 'english', 'focusWordAr', 'tipEn'],
          },
        },
      },
      required: ['titleAr', 'titleEn', 'settingAr', 'settingEn', 'turns', 'practiceSentences'],
    },
  });

  if (!parsed || !Array.isArray(parsed.turns) || parsed.turns.length === 0) {
    return params.fallbackBuilder();
  }

  const convResult: GeneratedConversation = {
    scenarioId: chosenScenario,
    titleAr: applySmartPartialTashkeel(parsed.titleAr || 'مُحَادَثَةٌ عَرَبِيَّةٌ'),
    titleEn: parsed.titleEn || 'Arabic Conversation Practice',
    settingAr: applySmartPartialTashkeel(parsed.settingAr || ''),
    settingEn: parsed.settingEn || 'Everyday Modern Standard Arabic scenario.',
    level: params.level,
    targetWords: Array.isArray(parsed.targetWords)
      ? parsed.targetWords.map((w) => applySmartPartialTashkeel(w))
      : [],
    turns: parsed.turns.slice(0, 8).map((t, idx) => ({
      id: `ai-turn-${idx + 1}`,
      speakerAr: t.speakerAr || (t.role === 'learner' ? 'أَنْتَ' : 'شَرِيكُ الحِوَارِ'),
      speakerEn: t.speakerEn || (t.role === 'learner' ? 'You' : 'Partner'),
      role: t.role === 'learner' ? 'learner' : 'partner',
      arabic: applySmartPartialTashkeel(t.arabic || ''),
      transliteration: t.transliteration || '',
      english: t.english || '',
      usedWords: Array.isArray(t.usedWords)
        ? t.usedWords.map((w) => applySmartPartialTashkeel(w))
        : [],
    })),
    practiceSentences: (parsed.practiceSentences || []).slice(0, 5).map((s, idx) => ({
      id: `ai-prac-${idx + 1}`,
      arabic: applySmartPartialTashkeel(s.arabic || ''),
      english: s.english || '',
      focusWordAr: applySmartPartialTashkeel(s.focusWordAr || ''),
      tipEn: s.tipEn || 'Listen carefully and repeat aloud.',
    })),
    source: 'gemini',
  };
  setCachedGeminiResult(cacheKey, convResult);
  return convResult;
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

  const apiKey = getClientGeminiApiKey();
  if (!apiKey || Date.now() < getCooldownUntil()) {
    return buildFallbackFreeSpeechEvaluation(
      cleanTranscript,
      getActiveQuotaNotice() || undefined,
      params.level
    );
  }

  const levelGuidance =
    params.level === 'beginner'
      ? `LEVEL: BEGINNER (المبتدئ)
Evaluation Focus:
- Focus on basic word clarity (وضوح الكلمة), understandable simple sentence building (بناء الجملة الأساسي), and communicating general meaning.
- Apply WIDE flexibility and warmth: give 86-98 if the core message is clear and words are recognizable.
- NEVER penalize harakat, diacritics, case endings (إعراب), or subtle phrasing style.
- irabAdvisoryNotes MUST be an empty array [].`
      : params.level === 'advanced'
        ? `LEVEL: ADVANCED (المتقدم)
Evaluation Focus:
- Evaluate accurate pronunciation/letter clarity (النطق الصحيح الدقيق), eloquent cohesive linguistic structure (التركيب اللغوي السليم والترابط), AND accuracy of i'rab & word endings/grammatical agreement (صحة الإعراب وأواخر الكلمات مثل المرفوع/المنصوب/المجرور، واو الجماعة، الأسماء الخمسة، جمع المذكر السالم ـون/ـين، تاء التأنيث، التطابق).
- Factor accuracy of pronunciation, syntax, AND word-ending/i'rab markers directly into clarityScore (be constructive and fair, e.g., 85-98 when accurate, 72-84 when clear meaning has noticeable i'rab/syntax slips).
- Put concrete i'rab/word-ending observations in irabAdvisoryNotes (up to 3 items, [] if clean).`
        : `LEVEL: INTERMEDIATE (المتوسط)
Evaluation Focus:
- Raise precision compared to Beginner: evaluate pronunciation clarity & letter articulation contrasts (مخارج الحروف مثل ص/س، ط/ت، ح/هـ، ق/ك، ذ/ز) AND sentence structure/cohesion (تركيب الجملة وترابطها).
- CRITICAL RULE ON I'RAB: Keep i'rab / word endings strictly as a GENTLE ADVISORY NOTE ONLY with ZERO score deduction. NEVER deduct points from clarityScore for i'rab or missing harakat/case endings at Intermediate level.
- If a helpful i'rab or word-ending observation stands out (e.g., ـون/ـين, verb/noun ending, gender/number agreement), put it gently in irabAdvisoryNotes (up to 2 items) framed as a friendly tip that did not affect the score; otherwise return [].`;

  const prompt = `A ${params.level} learner spoke freely in Arabic and their speech-to-text transcript is below.
Transcribed Arabic speech:
"${cleanTranscript}"

${levelGuidance}

Output Rules (keep concise, motivating, bilingual):
1. clarityScore (integer 0-100): Calibrated strictly to the ${params.level} criteria above. Remember: for beginner and intermediate, NEVER deduct points for i'rab or diacritics.
2. strengthsAr & strengthsEn (arrays of 1-3 short items): ALWAYS lead by identifying concrete things the learner mastered first (e.g., clear words, natural connectors, clear verb usage, accurate consonants).
3. encouragementAr & encouragementEn: 1-2 warm, encouraging sentences praising what they communicated.
4. pronunciationIssues: Highlight ONLY words that genuinely appear garbled, unclear, or show letter confusion (e.g., ص/س, ط/ت, ح/هـ, ع/أ) — stricter check at intermediate/advanced, very forgiving at beginner. Return [] if clear.
5. sentenceSuggestions: Inspect sentences for structural flow appropriate to ${params.level}. At beginner, only fix broken/incomprehensible fragments. At intermediate/advanced, flag clear syntactic or cohesion improvements with naturalAlternativeAr (Smart Partial Tashkeel). Leave natural sentences untouched ([]).
6. irabAdvisoryNotes: Array of { phraseAr, suggestedFormAr, noteAr, noteEn }.
   - For beginner: ALWAYS [].
   - For intermediate: Optional gentle advisory tip only (ZERO impact on clarityScore).
   - For advanced: I'rab / word-ending accuracy notes (impact clarityScore when inaccurate).
7. nextStepTipAr & nextStepTipEn: One short, practical, actionable tip tailored to helping this ${params.level} learner level up.`;

  const parsed = await generateGeminiJson<{
    clarityScore?: number;
    strengthsAr?: string[];
    strengthsEn?: string[];
    encouragementAr?: string;
    encouragementEn?: string;
    pronunciationIssues?: Array<{
      spokenWordAr?: string;
      targetWordAr?: string;
      noteAr?: string;
      noteEn?: string;
    }>;
    sentenceSuggestions?: Array<{
      originalAr?: string;
      naturalAlternativeAr?: string;
      explanationAr?: string;
      explanationEn?: string;
    }>;
    irabAdvisoryNotes?: Array<{
      phraseAr?: string;
      suggestedFormAr?: string;
      noteAr?: string;
      noteEn?: string;
    }>;
    nextStepTipAr?: string;
    nextStepTipEn?: string;
  }>({
    prompt,
    systemInstruction:
      'You are a supportive, level-calibrated Arabic speaking coach. Always highlight what the learner mastered first, adapt strictness accurately to beginner/intermediate/advanced, never deduct points for i’rab at beginner or intermediate levels (intermediate i’rab notes are gentle advisory tips only), and keep feedback concise and motivating.',
    timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
    responseSchema: {
      type: 'OBJECT',
      properties: {
        clarityScore: { type: 'INTEGER' },
        strengthsAr: { type: 'ARRAY', items: { type: 'STRING' } },
        strengthsEn: { type: 'ARRAY', items: { type: 'STRING' } },
        encouragementAr: { type: 'STRING' },
        encouragementEn: { type: 'STRING' },
        pronunciationIssues: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              spokenWordAr: { type: 'STRING' },
              targetWordAr: { type: 'STRING' },
              noteAr: { type: 'STRING' },
              noteEn: { type: 'STRING' },
            },
            required: ['spokenWordAr', 'targetWordAr', 'noteAr', 'noteEn'],
          },
        },
        sentenceSuggestions: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              originalAr: { type: 'STRING' },
              naturalAlternativeAr: { type: 'STRING' },
              explanationAr: { type: 'STRING' },
              explanationEn: { type: 'STRING' },
            },
            required: ['originalAr', 'naturalAlternativeAr', 'explanationAr', 'explanationEn'],
          },
        },
        irabAdvisoryNotes: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              phraseAr: { type: 'STRING' },
              suggestedFormAr: { type: 'STRING' },
              noteAr: { type: 'STRING' },
              noteEn: { type: 'STRING' },
            },
            required: ['phraseAr', 'suggestedFormAr', 'noteAr', 'noteEn'],
          },
        },
        nextStepTipAr: { type: 'STRING' },
        nextStepTipEn: { type: 'STRING' },
      },
      required: [
        'clarityScore',
        'strengthsAr',
        'strengthsEn',
        'encouragementAr',
        'encouragementEn',
        'pronunciationIssues',
        'sentenceSuggestions',
        'irabAdvisoryNotes',
        'nextStepTipAr',
        'nextStepTipEn',
      ],
    },
  });

  if (!parsed || typeof parsed.clarityScore !== 'number') {
    return buildFallbackFreeSpeechEvaluation(cleanTranscript, undefined, params.level);
  }

  const sanitizedIssues = Array.isArray(parsed.pronunciationIssues)
    ? parsed.pronunciationIssues
        .filter((item) => item.spokenWordAr?.trim() && item.targetWordAr?.trim())
        .slice(0, 6)
        .map((item) => ({
          spokenWordAr: item.spokenWordAr!.trim(),
          targetWordAr: applySmartPartialTashkeel(item.targetWordAr!.trim()),
          noteAr: item.noteAr?.trim() || 'انتبه لمخرج هذه الكلمة بوضوح.',
          noteEn: item.noteEn?.trim() || 'Listen to the target pronunciation for clarity.',
        }))
    : [];

  const sanitizedSentences = Array.isArray(parsed.sentenceSuggestions)
    ? parsed.sentenceSuggestions
        .filter((item) => {
          const orig = item.originalAr?.trim() || '';
          const alt = item.naturalAlternativeAr?.trim() || '';
          if (!orig || !alt) return false;
          // Guard against nitpicking trivial harakat-only rewrites unless advanced
          return params.level === 'advanced' ? orig !== alt : stripTashkeel(orig) !== stripTashkeel(alt);
        })
        .slice(0, 5)
        .map((item) => ({
          originalAr: item.originalAr!.trim(),
          naturalAlternativeAr: applySmartPartialTashkeel(item.naturalAlternativeAr!.trim()),
          explanationAr: item.explanationAr?.trim() || 'صياغة أكثر سلاسة ووضوحاً.',
          explanationEn: item.explanationEn?.trim() || 'More natural everyday phrasing.',
        }))
    : [];

  const sanitizedIrabNotes =
    params.level === 'beginner' || !Array.isArray(parsed.irabAdvisoryNotes)
      ? []
      : parsed.irabAdvisoryNotes
          .filter((item) => item.phraseAr?.trim() && item.noteAr?.trim())
          .slice(0, params.level === 'intermediate' ? 2 : 3)
          .map((item) => ({
            phraseAr: item.phraseAr!.trim(),
            suggestedFormAr: applySmartPartialTashkeel(
              (item.suggestedFormAr || item.phraseAr || '').trim()
            ),
            noteAr: item.noteAr!.trim(),
            noteEn:
              item.noteEn?.trim() ||
              (params.level === 'intermediate'
                ? 'Advisory grammar note (no score impact).'
                : 'Grammar/ending note evaluated for advanced accuracy.'),
            affectedScore: params.level === 'advanced',
          }));

  const sanitizedStrengthsAr = Array.isArray(parsed.strengthsAr)
    ? parsed.strengthsAr.map((s) => s.trim()).filter(Boolean).slice(0, 3)
    : [];
  const sanitizedStrengthsEn = Array.isArray(parsed.strengthsEn)
    ? parsed.strengthsEn.map((s) => s.trim()).filter(Boolean).slice(0, 3)
    : [];

  const result: FreeSpeechEvaluation = {
    transcriptAr: applySmartPartialTashkeel(cleanTranscript),
    clarityScore: Math.max(40, Math.min(100, Math.round(parsed.clarityScore))),
    evaluationLevel: params.level,
    strengthsAr:
      sanitizedStrengthsAr.length > 0
        ? sanitizedStrengthsAr
        : [
            params.level === 'beginner'
              ? 'أتقنت نطق الكلمات وبناء جملة واضحة مفهومة.'
              : params.level === 'advanced'
                ? 'أتقنت التعبير المترابط واستخدام المفردات المناسبة.'
                : 'أتقنت وضوح الكلمات وترابط الجملة.',
          ],
    strengthsEn:
      sanitizedStrengthsEn.length > 0
        ? sanitizedStrengthsEn
        : [
            params.level === 'beginner'
              ? 'Clear word articulation and understandable sentence structure.'
              : params.level === 'advanced'
                ? 'Cohesive expression and strong vocabulary selection.'
                : 'Clear pronunciation and well-connected phrasing.',
          ],
    encouragementAr:
      parsed.encouragementAr?.trim() ||
      'أحسنت! حديثك واضح ويعبّر عن فكرتك بشكل جميل.',
    encouragementEn:
      parsed.encouragementEn?.trim() ||
      'Well done! You expressed your thoughts clearly in Arabic.',
    pronunciationIssues: sanitizedIssues,
    sentenceSuggestions: sanitizedSentences,
    irabAdvisoryNotes: sanitizedIrabNotes,
    nextStepTipAr:
      parsed.nextStepTipAr?.trim() ||
      (params.level === 'beginner'
        ? 'جرّب إضافة رابط بسيط مثل «و» أو «لأن» في جملتك القادمة.'
        : params.level === 'advanced'
          ? 'انتبه لضبط أواخر الكلمات والتطابق النحوي عند الوصل.'
          : 'واصل إبراز مخارج الحروف المتقاربة مع ربط الجمل بسلاسة.'),
    nextStepTipEn:
      parsed.nextStepTipEn?.trim() ||
      (params.level === 'beginner'
        ? 'Try linking a short follow-up clause with «و» or «لأن».'
        : params.level === 'advanced'
          ? 'Watch connected case endings and agreement across complex clauses.'
          : 'Keep sharpening adjacent consonant pairs while linking your clauses smoothly.'),
    source: 'gemini',
  };

  setCachedGeminiResult(cacheKey, result);
  return result;
}

function sanitizeExtractedArabicOnlyText(rawText: string): string {
  const stripped = stripMarkdownFormatting(rawText)
    .replace(/\u200B|\u200E|\u200F/g, '')
    .trim();
  if (!stripped) return '';

  const keptLines = stripped
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      // Keep only lines containing Arabic characters
      return /[\u0600-\u06FF]/.test(line);
    })
    .map((line) =>
      // Remove any leading non-Arabic English labels like "Text:" or "Arabic:"
      line.replace(/^[A-Za-z0-9\s._\-–—:|]+(?=\s*[\u0600-\u06FF])/, '').trim()
    )
    .filter((line) => /[\u0600-\u06FF]/.test(line));

  return keptLines.join('\n').trim();
}

export async function extractArabicTextFromImageClient(params: {
  base64Data: string;
  mimeType: string;
}): Promise<string> {
  const apiKey = getClientGeminiApiKey();
  if (Date.now() < getCooldownUntil()) {
    throw new Error(
      getActiveQuotaNotice() ||
        'خدمة استخراج النص في فترة انتظار مؤقتة حاليًا. حاول مرة أخرى بعد قليل.'
    );
  }

  try {
    const { result } = await executeGeminiWithRetryAndFallback({
      apiKey: apiKey || undefined,
      timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
      logPrefix: 'Qalam Photo OCR',
      payload: {
        systemInstruction: {
          parts: [
            {
              text: 'You are a high-precision Arabic OCR transcription engine. Output ONLY the Arabic words and sentences visible in the image, preserving line breaks and Arabic punctuation. NEVER include English words, translations, commentary, explanations, apologies, or markdown.',
            },
          ],
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: 'Extract ONLY the Arabic text from this image. Return pure Arabic text with no English commentary or extra notes.',
              },
              {
                inlineData: {
                  mimeType: params.mimeType || 'image/jpeg',
                  data: params.base64Data,
                },
              },
            ],
          },
        ],
      },
    });

    const { response, errorBody, errorMessage } = result;

    if (!response.ok) {
      if (response.status === 429 || /RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(errorBody)) {
        const quota = parseGeminiQuotaInfo(errorBody, 'text');
        setCooldown(quota.cooldownMs, quota.userMessage);
        throw new Error('تم بلوغ الحد المجاني المؤقت لخدمة الذكاء الاصطناعي (HTTP 429). حاول بعد قليل.');
      }
      if (response.status === 405) {
        throw new Error(
          'مسار الخادم /api/gemini/generateContent يحتاج إلى نشر على Cloudflare Worker (HTTP 405).'
        );
      }
      throw new Error(
        errorMessage || `تعذّر استخراج النص من الصورة (HTTP ${response.status}).`
      );
    }

    const { data: payload, parseError } = await parseResponseJsonSafe<{
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    }>(response);

    if (!payload) {
      throw new Error(
        parseError || 'تعذّر قراءة استجابة خدمة استخراج النص. يرجى المحاولة مرة أخرى.'
      );
    }

    const rawText =
      payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('\n')
        .trim() || '';

    const pureArabic = sanitizeExtractedArabicOnlyText(rawText);
    if (!pureArabic) {
      throw new Error(
        'لم يتم العثور على نص عربي واضح في هذه الصورة · No readable Arabic text detected in the image.'
      );
    }

    return pureArabic;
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
  const apiKey = getClientGeminiApiKey();
  if (!apiKey || Date.now() < getCooldownUntil()) {
    return null;
  }

  const levelDesc =
    params.level === 'beginner'
      ? 'Beginner (مبتدئ): short everyday words (4-7 words max per sentence), simple daily topics.'
      : params.level === 'advanced'
        ? 'Advanced (متقدم): rich, idiomatic, nuanced Modern Standard Arabic (10-16 words per sentence), sophisticated vocabulary, deep sound contrasts.'
        : 'Intermediate (متوسط): practical real-world Modern Standard Arabic (7-12 words per sentence), natural connected clauses, work/travel/culture/study topics.';

  const vocabContext =
    params.vocabWords && params.vocabWords.length > 0
      ? `\nLearner saved flashcards (weave some in naturally if helpful):\n${params.vocabWords
          .slice(0, 12)
          .map((v) => `- ${v.arabic} (${v.english})`)
          .join('\n')}`
      : '';

  const avoidContext =
    params.existingTexts && params.existingTexts.length > 0
      ? `\nDO NOT repeat or closely duplicate any of these existing items:\n${params.existingTexts
          .slice(-20)
          .map((t) => `- ${t}`)
          .join('\n')}`
      : '';

  const nonce = Date.now().toString(36).slice(-4);

  if (params.mode === 'repeat') {
    const parsed = await generateGeminiJson<{
      items?: Array<{
        kind?: 'word' | 'sentence';
        textAr?: string;
        transliteration?: string;
        english?: string;
        focusSoundAr?: string;
        focusSoundEn?: string;
      }>;
    }>({
      prompt: `Generate 4 fresh Arabic pronunciation & repetition items for ${levelDesc}.${vocabContext}${avoidContext}

Include 2 distinct words and 2 natural sentences. Apply Smart Partial Tashkeel on textAr. Explain the key Arabic consonant/vowel articulation point in focusSoundAr and focusSoundEn.`,
      systemInstruction:
        'You are an Arabic phonetics coach creating level-appropriate repetition drills in compact JSON.',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                kind: { type: 'STRING' },
                textAr: { type: 'STRING' },
                transliteration: { type: 'STRING' },
                english: { type: 'STRING' },
                focusSoundAr: { type: 'STRING' },
                focusSoundEn: { type: 'STRING' },
              },
              required: ['kind', 'textAr', 'transliteration', 'english', 'focusSoundAr', 'focusSoundEn'],
            },
          },
        },
        required: ['items'],
      },
    });

    if (!parsed?.items?.length) return null;
    return {
      source: 'gemini',
      repeatItems: parsed.items
        .filter((i) => i.textAr?.trim())
        .slice(0, 5)
        .map((i, idx) => {
          const textAr = applySmartPartialTashkeel(i.textAr!.trim());
          return {
            id: `ai-rep-${params.level}-${nonce}-${idx}`,
            level: params.level,
            kind: i.kind === 'word' || textAr.split(/\s+/).length <= 2 ? 'word' : 'sentence',
            textAr,
            speechTextAr: stripFinalIrabForSpeech(textAr),
            transliteration: i.transliteration?.trim() || '',
            english: i.english?.trim() || '',
            focusSoundAr: i.focusSoundAr?.trim(),
            focusSoundEn: i.focusSoundEn?.trim(),
            sourceLabel: 'توليد ذكي · AI Practice',
          };
        }),
    };
  }

  if (params.mode === 'dictation') {
    const kind = params.dictationKind || 'sentence';
    const parsed = await generateGeminiJson<{
      items?: Array<{
        textAr?: string;
        englishHint?: string;
        focusNoteAr?: string;
        focusNoteEn?: string;
      }>;
    }>({
      prompt: `Generate 4 fresh Arabic ${kind === 'word' ? 'single-word' : 'sentence'} smart dictation prompts for ${levelDesc}.${vocabContext}${avoidContext}

Prioritize Arabic words/sentences that train tricky sound contrasts (س/ص, ت/ط, د/ض, ذ/ز/ظ, ح/هـ, ق/ك, ع/أ, or long vs. short vowels). Apply Smart Partial Tashkeel on textAr.`,
      systemInstruction:
        'You are an Arabic dictation coach creating level-calibrated spelling & listening prompts in compact JSON.',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                textAr: { type: 'STRING' },
                englishHint: { type: 'STRING' },
                focusNoteAr: { type: 'STRING' },
                focusNoteEn: { type: 'STRING' },
              },
              required: ['textAr', 'englishHint', 'focusNoteAr', 'focusNoteEn'],
            },
          },
        },
        required: ['items'],
      },
    });

    if (!parsed?.items?.length) return null;
    return {
      source: 'gemini',
      dictationItems: parsed.items
        .filter((i) => i.textAr?.trim())
        .slice(0, 5)
        .map((i, idx) => {
          const textAr = applySmartPartialTashkeel(i.textAr!.trim());
          return {
            id: `ai-dic-${kind}-${params.level}-${nonce}-${idx}`,
            level: params.level,
            kind,
            textAr,
            speechTextAr: stripTashkeel(stripFinalIrabForSpeech(textAr)),
            englishHint: i.englishHint?.trim() || '',
            focusNoteAr: i.focusNoteAr?.trim() || 'راقب مخارج الحروف المتقاربة والمدود.',
            focusNoteEn: i.focusNoteEn?.trim() || 'Watch adjacent consonants and vowel lengths.',
            sourceLabel: 'توليد ذكي · AI Dictation',
          };
        }),
    };
  }

  if (params.mode === 'pairs') {
    const parsed = await generateGeminiJson<{
      pairs?: Array<{
        contrastRuleAr?: string;
        contrastRuleEn?: string;
        wordA?: {
          wordAr?: string;
          transliteration?: string;
          meaningEn?: string;
          meaningAr?: string;
          highlightChar?: string;
        };
        wordB?: {
          wordAr?: string;
          transliteration?: string;
          meaningEn?: string;
          meaningAr?: string;
          highlightChar?: string;
        };
      }>;
    }>({
      prompt: `Generate 3 genuine Arabic minimal/sound-alike word pairs (المتشابهات) for ${levelDesc}.${vocabContext}${avoidContext}

Focus on pairs differing by a single Arabic sound contrast (س/ص, ت/ط, د/ض, ذ/ز/ظ, ح/هـ, ع/أ, ق/ك, short vs. long vowel, or sukūn vs. vowel). Both words MUST be real, common Arabic words with accurate meanings.`,
      systemInstruction:
        'You are an Arabic phonology specialist generating minimal pairs in compact JSON.',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          pairs: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                contrastRuleAr: { type: 'STRING' },
                contrastRuleEn: { type: 'STRING' },
                wordA: {
                  type: 'OBJECT',
                  properties: {
                    wordAr: { type: 'STRING' },
                    transliteration: { type: 'STRING' },
                    meaningEn: { type: 'STRING' },
                    meaningAr: { type: 'STRING' },
                    highlightChar: { type: 'STRING' },
                  },
                  required: ['wordAr', 'transliteration', 'meaningEn', 'meaningAr', 'highlightChar'],
                },
                wordB: {
                  type: 'OBJECT',
                  properties: {
                    wordAr: { type: 'STRING' },
                    transliteration: { type: 'STRING' },
                    meaningEn: { type: 'STRING' },
                    meaningAr: { type: 'STRING' },
                    highlightChar: { type: 'STRING' },
                  },
                  required: ['wordAr', 'transliteration', 'meaningEn', 'meaningAr', 'highlightChar'],
                },
              },
              required: ['contrastRuleAr', 'contrastRuleEn', 'wordA', 'wordB'],
            },
          },
        },
        required: ['pairs'],
      },
    });

    if (!parsed?.pairs?.length) return null;
    const soundPairs: SoundAlikePair[] = parsed.pairs
      .filter((p) => p.wordA?.wordAr?.trim() && p.wordB?.wordAr?.trim())
      .slice(0, 4)
      .map((p, idx) => {
        const wA = applySmartPartialTashkeel(p.wordA!.wordAr!.trim());
        const wB = applySmartPartialTashkeel(p.wordB!.wordAr!.trim());
        return {
          id: `ai-pair-${params.level}-${nonce}-${idx}`,
          titleAr: `${wA} × ${wB}`,
          titleEn: `${p.wordA?.transliteration || stripTashkeel(wA)} vs. ${p.wordB?.transliteration || stripTashkeel(wB)}`,
          level: params.level,
          contrastRuleAr: p.contrastRuleAr?.trim() || 'انتبه للفرق الصوتي الدقيق بين الكلمتين.',
          contrastRuleEn: p.contrastRuleEn?.trim() || 'Listen closely to the subtle sound contrast.',
          sourceLabel: 'توليد ذكي · AI Pair',
          items: [
            {
              id: `ai-pa-${nonce}-${idx}`,
              wordAr: wA,
              speechTextAr: stripTashkeel(stripFinalIrabForSpeech(wA)),
              transliteration: p.wordA?.transliteration?.trim() || '',
              meaningEn: p.wordA?.meaningEn?.trim() || '',
              meaningAr: p.wordA?.meaningAr?.trim() || '',
              cueKey: 'vocab',
              highlightChar: p.wordA?.highlightChar?.trim() || wA[0] || '',
            },
            {
              id: `ai-pb-${nonce}-${idx}`,
              wordAr: wB,
              speechTextAr: stripTashkeel(stripFinalIrabForSpeech(wB)),
              transliteration: p.wordB?.transliteration?.trim() || '',
              meaningEn: p.wordB?.meaningEn?.trim() || '',
              meaningAr: p.wordB?.meaningAr?.trim() || '',
              cueKey: 'root',
              highlightChar: p.wordB?.highlightChar?.trim() || wB[0] || '',
            },
          ],
        };
      });
    return { source: 'gemini', soundPairs };
  }

  if (params.mode === 'listen_choose') {
    const parsed = await generateGeminiJson<{
      items?: Array<{
        audioTextAr?: string;
        promptTypeAr?: string;
        promptTypeEn?: string;
        options?: Array<{ textAr?: string; textEn?: string }>;
        correctIndex?: number;
        explanationAr?: string;
        explanationEn?: string;
      }>;
    }>({
      prompt: `Generate 4 varied Arabic listening comprehension questions for ${levelDesc}.${vocabContext}${avoidContext}

Mix natural spoken statements, everyday/professional dialogues, and meaning checks. Each item MUST have 4 distinct options (with textEn, and optional textAr for conversational reply items) and accurate correctIndex (0-3).`,
      systemInstruction:
        'You are an Arabic listening comprehension designer generating authentic level-calibrated audio quiz items in compact JSON.',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          items: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                audioTextAr: { type: 'STRING' },
                promptTypeAr: { type: 'STRING' },
                promptTypeEn: { type: 'STRING' },
                options: {
                  type: 'ARRAY',
                  items: {
                    type: 'OBJECT',
                    properties: {
                      textAr: { type: 'STRING' },
                      textEn: { type: 'STRING' },
                    },
                    required: ['textEn'],
                  },
                },
                correctIndex: { type: 'INTEGER' },
                explanationAr: { type: 'STRING' },
                explanationEn: { type: 'STRING' },
              },
              required: [
                'audioTextAr',
                'promptTypeAr',
                'promptTypeEn',
                'options',
                'correctIndex',
                'explanationAr',
                'explanationEn',
              ],
            },
          },
        },
        required: ['items'],
      },
    });

    if (!parsed?.items?.length) return null;
    return {
      source: 'gemini',
      listenChooseItems: parsed.items
        .filter((i) => i.audioTextAr?.trim() && Array.isArray(i.options) && i.options.length >= 2)
        .slice(0, 4)
        .map((i, idx) => {
          const audioTextAr = applySmartPartialTashkeel(i.audioTextAr!.trim());
          const options = i.options!.slice(0, 4).map((o) => ({
            textAr: o.textAr ? applySmartPartialTashkeel(o.textAr.trim()) : undefined,
            textEn: o.textEn?.trim() || '',
          }));
          const correctIndex =
            typeof i.correctIndex === 'number' &&
            i.correctIndex >= 0 &&
            i.correctIndex < options.length
              ? i.correctIndex
              : 0;
          return {
            id: `ai-lc-${params.level}-${nonce}-${idx}`,
            level: params.level,
            audioTextAr,
            speechTextAr: stripTashkeel(audioTextAr),
            promptTypeAr: i.promptTypeAr?.trim() || 'استمع للعبارة واختر المعنى الصحيح',
            promptTypeEn: i.promptTypeEn?.trim() || 'Listen and choose the matching meaning',
            options,
            correctIndex,
            explanationAr: i.explanationAr?.trim() || '',
            explanationEn: i.explanationEn?.trim() || '',
            sourceLabel: 'توليد ذكي · AI Listening',
          };
        }),
    };
  }

  // sentence_reading
  const parsed = await generateGeminiJson<{
    items?: Array<{
      sentenceAr?: string;
      transliteration?: string;
      english?: string;
      rhythmTipAr?: string;
      rhythmTipEn?: string;
    }>;
  }>({
    prompt: `Generate 4 natural Arabic sentences for read-aloud pronunciation & fluency practice at ${levelDesc}.${vocabContext}${avoidContext}

Apply Smart Partial Tashkeel on sentenceAr and give clear rhythm/articulation tips in Arabic and English.`,
    systemInstruction:
      'You are an Arabic fluency coach creating read-aloud evaluation sentences in compact JSON.',
    responseSchema: {
      type: 'OBJECT',
      properties: {
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              sentenceAr: { type: 'STRING' },
              transliteration: { type: 'STRING' },
              english: { type: 'STRING' },
              rhythmTipAr: { type: 'STRING' },
              rhythmTipEn: { type: 'STRING' },
            },
            required: ['sentenceAr', 'transliteration', 'english', 'rhythmTipAr', 'rhythmTipEn'],
          },
        },
      },
      required: ['items'],
    },
  });

  if (!parsed?.items?.length) return null;
  return {
    source: 'gemini',
    sentenceReadingItems: parsed.items
      .filter((i) => i.sentenceAr?.trim())
      .slice(0, 4)
      .map((i, idx) => ({
        id: `ai-sr-${params.level}-${nonce}-${idx}`,
        level: params.level,
        sentenceAr: applySmartPartialTashkeel(i.sentenceAr!.trim()),
        transliteration: i.transliteration?.trim() || '',
        english: i.english?.trim() || '',
        rhythmTipAr: i.rhythmTipAr?.trim() || 'اقرأ بإيقاع متزن وأوضح الحروف المفخّمة.',
        rhythmTipEn: i.rhythmTipEn?.trim() || 'Read with steady cadence and clear consonants.',
        sourceLabel: 'توليد ذكي · AI Fluency',
      })),
  };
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

  const apiKey = getClientGeminiApiKey();
  if (apiKey && Date.now() >= getCooldownUntil()) {
    const existingSummary =
      existingList.length > 0
        ? existingList
            .slice(0, 8)
            .map((ex, i) => `${i + 1}. ${ex.arabic} (${ex.english})`)
            .join('\n')
        : 'None yet.';

    const levelDirective = params.concisePractice
      ? `PRACTICE SENTENCE STYLE:
- EVERY sentence MUST be concise, simple, and crystal-clear (4–8 Arabic words max) for rapid active recall practice, regardless of learner level.
- Use straightforward everyday vocabulary and put each sentence in a DIFFERENT real-life context (e.g. Home/Family, Work/Study, Daily Conversation, Travel/Market).`
      : getLevelExampleInstruction(targetLevel);

    const parsed = await generateGeminiJson<{
      examples?: Array<{
        arabic?: string;
        english?: string;
        contextLabel?: string;
      }>;
    }>({
      prompt: `Generate ${requestedCount} NEW, distinct real-life Modern Standard Arabic usage sentences for the Arabic word "${cleanWord}"${
        params.englishMeaning ? ` (meaning: "${params.englishMeaning}")` : ''
      }${params.partOfSpeech ? ` [${params.partOfSpeech}]` : ''}.

${levelDirective}

Existing examples to NOT repeat or closely paraphrase:
${existingSummary}

Requirements:
- Return ${requestedCount} genuinely fresh sentences showing varied everyday, academic, conversational, or practical contexts.
- Inflect or attach natural prefixes/suffixes (such as ال or بـ or verb conjugation) so each sentence is 100% natural Arabic.
- Apply Smart Partial Tashkeel (التشكيل الجزئي الذكي) to every Arabic sentence.
- Include a short 2-3 word English contextLabel (e.g., "Daily Conversation", "Work & Study", "Home Life", "Travel").`,
      systemInstruction:
        'You are an expert Arabic lexicographer and language coach. Return fresh, natural Modern Standard Arabic example sentences with accurate English translations in JSON.',
      timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
      responseSchema: {
        type: 'OBJECT',
        properties: {
          examples: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                arabic: { type: 'STRING' },
                english: { type: 'STRING' },
                contextLabel: { type: 'STRING' },
              },
              required: ['arabic', 'english', 'contextLabel'],
            },
          },
        },
        required: ['examples'],
      },
    });

    if (parsed && Array.isArray(parsed.examples) && parsed.examples.length > 0) {
      const fresh = filterUnique(
        parsed.examples.map((ex) => ({
          arabic: ex.arabic || '',
          english: ex.english || '',
          contextLabel: ex.contextLabel,
        }))
      );
      if (fresh.length > 0) {
        return { examples: fresh.slice(0, requestedCount), source: 'gemini' };
      }
    }
  }

  // Graceful built-in fallback when Gemini is unavailable or quota-limited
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
    (!apiKey
      ? 'AI service unavailable — added built-in study examples.'
      : 'AI request did not return new examples — added built-in study examples.');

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
  const apiKey = getClientGeminiApiKey();

  if (apiKey && Date.now() >= getCooldownUntil()) {
    const lengthGuidance =
      targetLevel === 'beginner'
        ? '70–95 Arabic words across 2 short, clear paragraphs using everyday vocabulary.'
        : targetLevel === 'advanced'
        ? '130–180 Arabic words across 3 rich literary paragraphs with cohesive connectors and nuanced vocabulary.'
        : '100–135 Arabic words across 2–3 well-structured paragraphs suited for intermediate learners.';

    const parsed = await generateGeminiJson<{
      titleAr?: string;
      titleEn?: string;
      textAr?: string;
      description?: string;
    }>({
      prompt: `Write an engaging, original Modern Standard Arabic reading passage on this topic for a ${targetLevel} learner: "${cleanTopic}".

Requirements:
- Length & Style: ${lengthGuidance}
- Apply syntactically accurate Smart Partial Tashkeel (التشكيل الجزئي الذكي) on all Arabic text and titleAr without cluttering every vowel.
- Return titleAr, titleEn, textAr, and a concise 1-sentence English description.`,
      systemInstruction:
        'You are an Arabic literature educator crafting engaging, well-vocalized reading passages for learners. Return clean JSON.',
      timeoutMs: GEMINI_FETCH_TIMEOUT_MS,
      responseSchema: {
        type: 'OBJECT',
        properties: {
          titleAr: { type: 'STRING' },
          titleEn: { type: 'STRING' },
          textAr: { type: 'STRING' },
          description: { type: 'STRING' },
        },
        required: ['titleAr', 'titleEn', 'textAr', 'description'],
      },
    });

    if (parsed?.textAr?.trim()) {
      return {
        titleAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(parsed.titleAr || cleanTopic)),
        titleEn: (parsed.titleEn || `Custom Passage: ${cleanTopic}`).trim(),
        textAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(parsed.textAr.trim())),
        description:
          parsed.description?.trim() ||
          `Custom ${targetLevel} Arabic reading passage on ${cleanTopic}.`,
        source: 'gemini',
      };
    }
  }

  const fallbackTemplates: Record<ProficiencyLevel, { textAr: string; titleAr: string; titleEn: string }> = {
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



