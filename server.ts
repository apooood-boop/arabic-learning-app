import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  buildResilientWordAnalysis,
  enrichWordMeta,
  findExactLexiconMatch,
  lookupFallbackWord,
  transliterateArabic,
} from './src/data/fallbackLexicon.ts';
import {
  doesPhraseMatchTokensAt,
  extractCuratedPhrasesFromText,
  findCuratedPhrase,
  getPhraseCategoryMeta,
  normalizeArabicPhraseTokens,
} from './src/data/arabicPhrases.ts';
import { generateFallbackLessonQuiz } from './src/data/lessonQuizzes.ts';
import type {
  DetectedArabicPhrase,
  FreeSpeechEvaluation,
  GeneratedConversation,
  GeneratedExam,
  Lesson,
  LessonQuizQuestion,
  LessonQuizResponse,
  PhraseCategory,
  ProficiencyLevel,
  SentencePair,
  TranscriptSegment,
  WordAnalysis,
} from './src/types/arabic.ts';
import type {
  DictationTargetItem,
  ListenChooseItem,
  RepeatTargetItem,
  SentenceReadingItem,
  SoundAlikePair,
} from './src/data/listeningPronunciationData.ts';
import { buildFallbackFreeSpeechEvaluation } from './src/utils/freeSpeechFallback.ts';
import {
  applySmartPartialTashkeel,
  formatAiSmartPartialTashkeel,
  formatMinimalArabicRoot,
  formatTimestamp,
  getCardPhraseMeta,
  inferArabicWordType,
  normalizeArabicWord,
  normalizeStandaloneVocabWord,
  parsePastedTranscriptSegments,
  sanitizeArabicForSpeech,
  sanitizeArabicTashkeel,
  stripFinalIrabForSpeech,
  stripTashkeel,
} from './src/utils/arabic.ts';
import { isValidUuid } from './src/utils/uuid.ts';
import {
  buildDailyCurriculumDraftLesson,
  buildDailyCurriculumPrompt,
  buildExistingTopicSet,
  CURRICULUM_LEVELS,
  CurriculumLessonSeed,
  DAILY_CURRICULUM_QUOTA_PER_LEVEL,
  MAX_ON_DEMAND_CURRICULUM_PER_LEVEL,
  isTopicDuplicate,
  registerSeenTopic,
  selectFallbackSeedsForLevel,
} from './src/data/dailyCurriculumBank.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '6mb' }));
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
    if (req.originalUrl.startsWith('/api')) {
      return res.status(400).json({ ok: false, error: { message: 'Invalid JSON request body.' } });
    }
  }
  return next(err);
});

// In-memory LRU-style server cache for instant repeat lookups
const serverWordCache = new Map<string, WordAnalysis>();
const serverLessonPhrasesCache = new Map<string, DetectedArabicPhrase[]>();
const MAX_CACHE_ENTRIES = 500;

const SERVER_PLACEHOLDER_KEYS = new Set([
  'my_gemini_api_key',
  'your_gemini_api_key',
  'your_api_key',
  'gemini_api_key',
  'replace_me',
  'undefined',
  'null',
]);

function getTrimmedServerKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || SERVER_PLACEHOLDER_KEYS.has(trimmed.toLowerCase())) {
    return '';
  }
  return trimmed;
}

const SERVER_KEY_CANDIDATE_NAMES = [
  'GEMINI_API_KEY',
  'GOOGLE_GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GENAI_API_KEY',
  'GOOGLE_GENAI_API_KEY',
  'GEMINI_KEY',
  'API_KEY',
  'VITE_GEMINI_API_KEY',
] as const;

const SERVER_FLEXIBLE_KEY_PATTERN =
  /^(?:VITE_)?(?:GOOGLE_)?(?:GENAI|GEMINI)_?API_?KEY$|^GEMINI_?KEY$/i;

function resolveServerKeyFromContainer(
  container: Record<string, unknown> | undefined | null,
  labelPrefix: string
): { apiKey: string; source: string } | null {
  if (!container || typeof container !== 'object') return null;

  for (const name of SERVER_KEY_CANDIDATE_NAMES) {
    try {
      const key = getTrimmedServerKey(container[name]);
      if (key) {
        return { apiKey: key, source: `${labelPrefix} (${name})` };
      }
    } catch {
      // Ignore inaccessible properties
    }
  }

  const discoveredKeys = new Set<string>();
  try {
    for (const k of Object.keys(container)) discoveredKeys.add(k);
  } catch {
    // Ignore
  }
  try {
    for (const k of Object.getOwnPropertyNames(container)) discoveredKeys.add(k);
  } catch {
    // Ignore
  }

  for (const rawName of discoveredKeys) {
    const cleanName = rawName.trim();
    if (SERVER_FLEXIBLE_KEY_PATTERN.test(cleanName)) {
      try {
        const key = getTrimmedServerKey(container[rawName]);
        if (key) {
          return { apiKey: key, source: `${labelPrefix} (${cleanName})` };
        }
      } catch {
        // Ignore
      }
    }
  }

  return null;
}

function getConfiguredApiKeyWithSource(): {
  apiKey: string | null;
  source: string;
  checkedSources: string[];
} {
  const checkedSources = [
    'process.env.GEMINI_API_KEY',
    'process.env.GOOGLE_GEMINI_API_KEY',
    'process.env.GOOGLE_API_KEY',
    'process.env.GENAI_API_KEY',
    'process.env.GOOGLE_GENAI_API_KEY',
    'process.env.GEMINI_KEY',
    'process.env.API_KEY',
    'process.env.VITE_GEMINI_API_KEY',
    'globalThis.__env__',
  ];

  const fromProcEnv = resolveServerKeyFromContainer(
    process.env as Record<string, unknown>,
    'Server Environment'
  );
  if (fromProcEnv) {
    return { ...fromProcEnv, checkedSources };
  }

  const g = globalThis as {
    __env__?: Record<string, unknown>;
    env?: Record<string, unknown>;
    GEMINI_API_KEY?: unknown;
    GOOGLE_GEMINI_API_KEY?: unknown;
    GOOGLE_API_KEY?: unknown;
  };

  const fromGlobalDunderEnv = resolveServerKeyFromContainer(
    g?.__env__,
    'Global Runtime (__env__)'
  );
  if (fromGlobalDunderEnv) {
    return { ...fromGlobalDunderEnv, checkedSources };
  }

  const fromGlobalEnv = resolveServerKeyFromContainer(g?.env, 'Global Runtime (env)');
  if (fromGlobalEnv) {
    return { ...fromGlobalEnv, checkedSources };
  }

  for (const [name, rawVal] of [
    ['GEMINI_API_KEY', g?.GEMINI_API_KEY],
    ['GOOGLE_GEMINI_API_KEY', g?.GOOGLE_GEMINI_API_KEY],
    ['GOOGLE_API_KEY', g?.GOOGLE_API_KEY],
  ] as const) {
    const key = getTrimmedServerKey(rawVal);
    if (key) {
      return {
        apiKey: key,
        source: `Global Runtime (${name})`,
        checkedSources,
      };
    }
  }

  return { apiKey: null, source: 'None', checkedSources };
}

function getConfiguredApiKey(): string | null {
  return getConfiguredApiKeyWithSource().apiKey;
}

function createServerGeminiClient(apiKey: string): GoogleGenAI {
  const cleanKey = apiKey.trim();
  const headers: Record<string, string> = {
    'User-Agent': 'aistudio-build',
  };
  if (cleanKey.startsWith('ya29.')) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }
  return new GoogleGenAI({
    apiKey: cleanKey,
    httpOptions: { headers },
  });
}

let cachedModuleAudioAiKey = '';
let cachedModuleAudioAiClient: GoogleGenAI | null = null;

function createServerTtsGeminiClient(apiKey: string): GoogleGenAI {
  const cleanKey = apiKey.trim();
  if (cachedModuleAudioAiClient && cachedModuleAudioAiKey === cleanKey) {
    return cachedModuleAudioAiClient;
  }
  const headers: Record<string, string> = {
    'User-Agent': 'aistudio-build',
  };
  if (cleanKey.startsWith('ya29.')) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }
  // speech_metadata, speech_config, and gemini-3.8-*-tts require v1beta
  cachedModuleAudioAiKey = cleanKey;
  cachedModuleAudioAiClient = new GoogleGenAI({
    apiKey: cleanKey,
    apiVersion: 'v1beta',
    httpOptions: { headers },
  });
  return cachedModuleAudioAiClient;
}

const SERVER_TEXT_MODEL_FALLBACK_ORDER = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];
const serverUnavailableGeminiModels = new Set<string>();

function cleanModelJsonString(raw: string): string {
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

function parseModelJsonSafe<T>(raw: string): T | null {
  const cleaned = cleanModelJsonString(raw || '');
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}

function sanitizeExtractedArabicOnlyText(rawText: string): string {
  const stripped = rawText
    .replace(/```(?:json|text|markdown)?/gi, '')
    .replace(/```/g, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/\u200B|\u200E|\u200F/g, '')
    .trim();
  if (!stripped) return '';

  const keptLines = stripped
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && /[\u0600-\u06FF]/.test(line))
    .map((line) => line.replace(/^[A-Za-z0-9\s._\-–—:|]+(?=\s*[\u0600-\u06FF])/, '').trim())
    .filter((line) => /[\u0600-\u06FF]/.test(line));

  return keptLines.join('\n').trim();
}

function normalizeExampleDedupKey(arabic: string): string {
  return stripTashkeel(arabic)
    .replace(/[.,،؛:؟!«»"'()[\]\-—]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isTransientUpstreamStatus(status: number, bodyText: string): boolean {
  return (
    status === 503 ||
    status === 429 ||
    /"status"\s*:\s*"UNAVAILABLE"/i.test(bodyText) ||
    /"code"\s*:\s*503/.test(bodyText)
  );
}

function extractSdkErrorDetails(err: unknown): { status: number; message: string } {
  const fallbackStatus = 502;
  if (!err || typeof err !== 'object') {
    return { status: fallbackStatus, message: String(err || 'Gemini API request failed.') };
  }
  const e = err as { status?: unknown; code?: unknown; message?: unknown };
  const numericStatus =
    typeof e.status === 'number' && e.status >= 400 && e.status < 600
      ? e.status
      : typeof e.code === 'number' && e.code >= 400 && e.code < 600
        ? e.code
        : null;
  const rawMessage = typeof e.message === 'string' ? e.message : String(err);
  if (numericStatus) {
    return { status: numericStatus, message: rawMessage };
  }
  if (/NOT_FOUND|not found|no longer available/i.test(rawMessage)) {
    return { status: 404, message: rawMessage };
  }
  if (/PERMISSION_DENIED|403/i.test(rawMessage)) {
    return { status: 403, message: rawMessage };
  }
  if (/API_KEY_INVALID|INVALID_ARGUMENT|400/i.test(rawMessage)) {
    return { status: 400, message: rawMessage };
  }
  if (/UNAUTHENTICATED|401/i.test(rawMessage)) {
    return { status: 401, message: rawMessage };
  }
  if (/RESOURCE_EXHAUSTED|quota|429/i.test(rawMessage)) {
    return { status: 429, message: rawMessage };
  }
  if (/UNAVAILABLE|503/i.test(rawMessage)) {
    return { status: 503, message: rawMessage };
  }
  return { status: fallbackStatus, message: rawMessage };
}

function getThinkingConfigForModel(
  modelName: string,
  preferMinimal = true
): { thinkingConfig: { thinkingLevel: ThinkingLevel } } | Record<string, never> {
  const clean = modelName.replace(/^models\//, '').toLowerCase();
  if (clean.startsWith('gemini-4')) {
    return { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } };
  }
  if (clean.startsWith('gemini-3')) {
    return {
      thinkingConfig: {
        thinkingLevel: preferMinimal ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW,
      },
    };
  }
  return {};
}

function convertGenAiSchemaToJsonSchema(schema: unknown): Record<string, unknown> | undefined {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return undefined;
  const src = schema as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === 'type' && typeof v === 'string') {
      out.type = v.toLowerCase();
    } else if (k === 'properties' && v && typeof v === 'object') {
      const nextProps: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(v as Record<string, unknown>)) {
        nextProps[pk] = convertGenAiSchemaToJsonSchema(pv) ?? pv;
      }
      out.properties = nextProps;
    } else if (k === 'items' && v && typeof v === 'object') {
      out.items = convertGenAiSchemaToJsonSchema(v) ?? v;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function getInteractionsThinkingLevel(
  modelName: string,
  preferMinimal = true
): 'low' | 'minimal' | undefined {
  const clean = modelName.replace(/^models\//, '').toLowerCase();
  if (clean.startsWith('gemini-4')) {
    return 'low';
  }
  if (clean.startsWith('gemini-3')) {
    return preferMinimal ? 'minimal' : 'low';
  }
  return undefined;
}

async function runServerGeminiTextJson<T>(params: {
  apiKey: string;
  contents: unknown;
  systemInstruction?: string;
  responseSchema?: unknown;
  interactionsSchema?: Record<string, unknown>;
  preferredModels?: string[];
  timeoutMs?: number;
  preferMinimalThinking?: boolean;
}): Promise<{
  data: T | null;
  modelUsed?: string;
  quotaExceeded?: boolean;
  authError?: boolean;
  errorStatus?: number;
  errorMessage?: string;
}> {
  const ai = createServerGeminiClient(params.apiKey);
  const baseOrder = params.preferredModels?.length
    ? params.preferredModels
    : SERVER_TEXT_MODEL_FALLBACK_ORDER;
  const available = baseOrder.filter((m) => !serverUnavailableGeminiModels.has(m));
  const modelsToTry =
    available.length > 0
      ? available
      : ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];
  const timeoutMs = params.timeoutMs ?? 13000;
  const convertedJsonSchema =
    params.interactionsSchema ?? convertGenAiSchemaToJsonSchema(params.responseSchema);

  let lastStatus = 502;
  let lastMessage = 'Gemini API request failed.';

  for (const modelName of modelsToTry) {
    const cleanModel = modelName.replace(/^models\//, '').toLowerCase();
    const canUseInteractions =
      typeof params.contents === 'string' &&
      (cleanModel.startsWith('gemini-4') || cleanModel.startsWith('gemini-3'));

    if (canUseInteractions) {
      try {
        const thinkingLevel = getInteractionsThinkingLevel(
          modelName,
          params.preferMinimalThinking ?? true
        );
        const interaction = await Promise.race([
          ai.interactions.create({
            model: modelName,
            input: params.contents as string,
            ...(params.systemInstruction
              ? { system_instruction: params.systemInstruction }
              : {}),
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              ...(convertedJsonSchema ? { schema: convertedJsonSchema } : {}),
            },
            ...(thinkingLevel
              ? { generation_config: { thinking_level: thinkingLevel } }
              : {}),
            store: false,
          } as never),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), timeoutMs)
          ),
        ]);

        const rawText = ((interaction as { output_text?: string })?.output_text ?? '').trim();
        const parsed = parseModelJsonSafe<T>(rawText);
        if (parsed !== null) {
          return { data: parsed, modelUsed: modelName };
        }
        lastMessage = 'Empty or unparseable JSON response from Gemini Interactions API.';
      } catch (err) {
        const { status, message } = extractSdkErrorDetails(err);
        lastStatus = status;
        lastMessage = message;

        if (status === 429) {
          return {
            data: null,
            quotaExceeded: true,
            errorStatus: 429,
            errorMessage: message,
          };
        }
        if (status === 401 || status === 403) {
          return {
            data: null,
            authError: true,
            errorStatus: status,
            errorMessage: message,
          };
        }
        // Fall through to generateContent below for 400/404/timeout/etc.
      }
    }

    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: params.contents as never,
          config: {
            ...getThinkingConfigForModel(modelName, params.preferMinimalThinking ?? true),
            ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
            responseMimeType: 'application/json',
            ...(params.responseSchema ? { responseSchema: params.responseSchema as never } : {}),
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), timeoutMs)
        ),
      ]);

      const rawText = (response?.text ?? '').trim();
      const parsed = parseModelJsonSafe<T>(rawText);
      if (parsed !== null) {
        return { data: parsed, modelUsed: modelName };
      }
      lastMessage = 'Empty or unparseable JSON response from Gemini API.';
    } catch (err) {
      const { status, message } = extractSdkErrorDetails(err);
      lastStatus = status;
      lastMessage = message;

      if (status === 404) {
        serverUnavailableGeminiModels.add(modelName);
        continue;
      }
      if (status === 429) {
        return {
          data: null,
          quotaExceeded: true,
          errorStatus: 429,
          errorMessage: message,
        };
      }
      if (status === 401 || status === 403) {
        return {
          data: null,
          authError: true,
          errorStatus: status,
          errorMessage: message,
        };
      }
      if (status === 503 || /TIMEOUT_UPSTREAM|UNAVAILABLE/i.test(message)) {
        continue;
      }
    }
  }

  return {
    data: null,
    errorStatus: lastStatus,
    errorMessage: lastMessage,
  };
}

function setServerCache(cacheKey: string, value: WordAnalysis) {
  if (serverWordCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = serverWordCache.keys().next().value;
    if (oldestKey) serverWordCache.delete(oldestKey);
  }
  serverWordCache.set(cacheKey, value);
}

function normalizeProficiencyLevel(raw?: string): ProficiencyLevel {
  if (raw === 'beginner' || raw === 'intermediate' || raw === 'advanced') {
    return raw;
  }
  return 'intermediate';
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

const handleWordAnalyze = async (req: any, res: any) => {
  const bodyObj = req.body && typeof req.body === 'object' ? req.body : {};
  const sourceObj = req.method === 'GET' ? req.query : { ...req.query, ...bodyObj };
  const { word, contextSentence, level, isPhrase, phraseCategory, bypassCache: rawBypassCache } =
    sourceObj as {
      word?: string;
      contextSentence?: string;
      level?: string;
      isPhrase?: boolean | string;
      phraseCategory?: PhraseCategory;
      bypassCache?: boolean | string;
    };

  if (!word || typeof word !== 'string' || !word.trim()) {
    return res.status(400).json({ error: 'An Arabic word is required.' });
  }

  const trimmedWord = word.trim();
  const trimmedContext =
    typeof contextSentence === 'string' && contextSentence.trim()
      ? contextSentence.trim()
      : trimmedWord;
  const targetLevel = normalizeProficiencyLevel(level);
  const parsedIsPhrase =
    typeof isPhrase === 'string'
      ? isPhrase.trim().toLowerCase() === 'true' || isPhrase.trim() === '1'
      : Boolean(isPhrase);
  const bypassCache =
    typeof rawBypassCache === 'string'
      ? rawBypassCache.trim().toLowerCase() === 'true' || rawBypassCache.trim() === '1'
      : Boolean(rawBypassCache);
  const isMultiWordPhrase =
    parsedIsPhrase || stripTashkeel(trimmedWord).replace(/\s+/g, ' ').trim().includes(' ');
  const cacheKey = `v3::${targetLevel}::${isMultiWordPhrase ? 'phr' : 'w'}::${normalizeArabicWord(trimmedWord)}::${trimmedContext.slice(0, 80)}`;

  // 1. Instant server cache hit (only live Gemini entries; never serve stale fallbacks)
  if (!bypassCache) {
    const cached = serverWordCache.get(cacheKey);
    if (cached && cached.source === 'gemini') {
      return res.json({ ...cached, source: 'cache' });
    }
  }

  // 2. If GEMINI_API_KEY is missing, return built-in lexicon analysis (never poison cache)
  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    const fallback = buildResilientWordAnalysis(
      trimmedWord,
      trimmedContext,
      'Missing GEMINI_API_KEY on server. Using built-in Arabic analysis.',
      targetLevel
    );
    return res.json(fallback);
  }

  try {
    const includeSimpleArabicMeaning =
      targetLevel === 'intermediate' || targetLevel === 'advanced';

    const curatedSeed = isMultiWordPhrase ? findCuratedPhrase(trimmedWord) : null;
    const targetPhraseHint = curatedSeed
      ? curatedSeed.category
      : phraseCategory;

    const prompt = isMultiWordPhrase
      ? `Analyze this Arabic multi-word expression, idiom, collocation, or discourse connector as ONE single cohesive unit for a ${targetLevel} learner.
Expression: "${trimmedWord}"
Context sentence: "${trimmedContext}"
${targetPhraseHint ? `Expected category hint: ${targetPhraseHint}` : ''}

${getLevelExampleInstruction(targetLevel)}

Return strict JSON with:
- wordWithTashkeel: the FULL multi-word Arabic expression kept intact as one unit (do NOT drop words or reduce to one word) with Smart Partial Tashkeel.
- vocalizedWord: the FULL Arabic expression with complete internal harakat for natural fluent audio pronunciation (pausal form at the end).
- partOfSpeech: choose ONE concise English label from: "Idiom", "Connector", or "Phrase".
- wordType: choose ONE Arabic category strictly from: "تعبير اصطلاحي" (for idioms/figurative expressions), "أداة ربط" (for discourse connectors/transitions), or "تركيب شائع" (for common collocations/multi-word phrases).
- root: "" (empty string for multi-word expressions).
- transliteration: clean Latin phonetic transliteration of the full phrase.${
          includeSimpleArabicMeaning
            ? `
- simpleArabicMeaning: a short, natural Arabic explanation of the expression (4–10 simple Arabic words).`
            : ''
        }
- englishMeaning: accurate contextual English meaning of the expression as a whole unit.
- examples: 2 natural Arabic sentences strictly calibrated to ${targetLevel} level using this expression cleanly, with English translations and contextLabel.`
      : `Analyze this Arabic word for a ${targetLevel} learner.
Word: "${trimmedWord}"
Context sentence: "${trimmedContext}"

${getLevelExampleInstruction(targetLevel)}

Return strict JSON with:
- wordWithTashkeel: the Arabic word formatted with Smart Partial Tashkeel (التشكيل الجزئي الذكي: vowelize final letter / حركة الإعراب, essential الشدة, and critical Sukun).
- vocalizedWord: the exact same Arabic word with COMPLETE internal harakat (فتحة، ضمة، كسرة، شدة، سكون) for crystal-clear audio pronunciation, in PAUSAL form WITHOUT trailing grammatical case vowels or tanween on the final letter (سكون الوقف بدون حركة الإعراب).
- partOfSpeech: concise English POS (e.g. "Noun", "Verb (Present)", "Adjective", "Adverb", "Preposition").
- wordType: ONE concise Arabic grammatical category chosen strictly from: "اسم", "فعل", "حرف", "ظرف", "صفة", or "ضمير".
- root: ONLY the original 3 or 4 root Arabic letters separated by " - " (for example "ك - ت - ب" or "ق - و - م"). NEVER include derived words, meanings, or extra text. Return "" if it is an uninflected particle/pronoun with no triliteral root.
- transliteration: clean Latin phonetic transliteration.${
      includeSimpleArabicMeaning
        ? `
- simpleArabicMeaning: a very short, clear explanation of the word in the SIMPLEST everyday Arabic possible (3–8 Arabic words only, easy for a learner to understand without complex diction; e.g. for "مَسْؤُولِيَّة": "تَحَمُّلُ الوَاجِبِ وَنَتَائِجِ الأَفْعَالِ"، ولـ"مُبَادَرَة": "خُطْوَةٌ يَبْدَأُ بِهَا الشَّخْصُ لِتَحْقِيقِ هَدَفٍ").`
        : ''
    }
- englishMeaning: accurate English meaning in the given context (if polysemous, mention primary + secondary sense briefly).
- examples: 2 (or 3 if strongly polysemous) HYPER-REALISTIC, natural Arabic sentences STRICTLY calibrated to the ${targetLevel} level above.
  * POLYSEMY RULE: If the word has multiple common meanings across contexts, each example showcases a distinct real-world meaning while staying strictly at the ${targetLevel} level!
  * Strictly use Smart Partial Tashkeel (التشكيل الجزئي الذكي: vowelize final endings/tanwin, Shaddah, and critical Sukun; leave middle letters clean).
  * Include contextLabel (e.g. "${targetLevel === 'beginner' ? 'Beginner · Daily Use' : targetLevel === 'advanced' ? 'Advanced · Literary Context' : 'Intermediate · Practical Use'}") and accurate English translation for each.`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        wordWithTashkeel: { type: Type.STRING },
        vocalizedWord: { type: Type.STRING },
        partOfSpeech: { type: Type.STRING },
        wordType: { type: Type.STRING },
        root: { type: Type.STRING },
        transliteration: { type: Type.STRING },
        ...(includeSimpleArabicMeaning ? { simpleArabicMeaning: { type: Type.STRING } } : {}),
        englishMeaning: { type: Type.STRING },
        examples: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              arabic: { type: Type.STRING },
              english: { type: Type.STRING },
              contextLabel: { type: Type.STRING },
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
    };

    const sdkResult = await runServerGeminiTextJson<
      Partial<Omit<WordAnalysis, 'word' | 'source'>> & {
        meaning?: string;
        translation?: string;
        english?: string;
        pos?: string;
      }
    >({
      apiKey,
      contents: prompt,
      systemInstruction:
        'You are a native-speaking Arabic linguist and curriculum designer. Strictly match example sentence complexity, length, and vocabulary to the requested learner level (beginner, intermediate, or advanced), provide complete internal vocalization without final case endings in vocalizedWord, and return Smart Partial Tashkeel in display fields.',
      responseSchema,
      preferredModels: [
        'gemini-3.5-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-4-hydrogen',
      ],
      timeoutMs: 13000,
      preferMinimalThinking: true,
    });

    const parsed = sdkResult.data;
    if (!parsed) {
      throw new Error(sdkResult.errorMessage || 'Empty response returned from Gemini API.');
    }

    const rawMeaning = (
      parsed.englishMeaning ||
      parsed.translation ||
      parsed.meaning ||
      parsed.english ||
      ''
    ).trim();
    if (!rawMeaning) {
      throw new Error('Empty meaning returned from Gemini API.');
    }

    const validParsedExamples = Array.isArray(parsed.examples)
      ? parsed.examples
          .filter((ex) => Boolean(ex?.arabic?.trim() && ex?.english?.trim()))
          .slice(0, 3)
          .map((ex) => ({
            arabic: applySmartPartialTashkeel(ex.arabic.trim()),
            english: ex.english.trim(),
            contextLabel: ex.contextLabel?.trim(),
          }))
      : [];

    const resolvedPartOfSpeechBase =
      (parsed.partOfSpeech || parsed.pos || '').trim() || 'Word';
    const resolvedWordType = inferArabicWordType(parsed.wordType || resolvedPartOfSpeechBase);
    const standaloneWordAr = normalizeStandaloneVocabWord(
      parsed.wordWithTashkeel || trimmedWord,
      {
        wordType: resolvedWordType,
        partOfSpeech: resolvedPartOfSpeechBase,
      }
    );
    const finalDisplayWord = applySmartPartialTashkeel(
      standaloneWordAr || parsed.wordWithTashkeel || trimmedWord
    );
    const phraseMeta = getCardPhraseMeta({
      word: trimmedWord,
      wordWithTashkeel: finalDisplayWord,
      wordType: resolvedWordType,
      partOfSpeech: resolvedPartOfSpeechBase,
      isPhrase: isMultiWordPhrase,
      phraseCategory: targetPhraseHint,
    });
    const resolvedPartOfSpeech =
      phraseMeta.isPhrase && !/idiom|connector|phrase/i.test(resolvedPartOfSpeechBase)
        ? phraseMeta.labelEn
        : resolvedPartOfSpeechBase;
    const enrichedMeta = enrichWordMeta(
      finalDisplayWord,
      resolvedPartOfSpeech,
      phraseMeta.isPhrase ? phraseMeta.labelAr : resolvedWordType,
      parsed.root
    );
    const finalWordType = phraseMeta.isPhrase
      ? phraseMeta.labelAr
      : enrichedMeta.wordType || resolvedWordType;
    const finalVocalizedWord = stripFinalIrabForSpeech(parsed.vocalizedWord || finalDisplayWord, {
      wordType: finalWordType,
      partOfSpeech: resolvedPartOfSpeech,
    });
    const finalTransliteration =
      (parsed.transliteration || '').trim() ||
      transliterateArabic(finalVocalizedWord || finalDisplayWord);
    const cleanSimpleArabicMeaning =
      includeSimpleArabicMeaning &&
      typeof parsed.simpleArabicMeaning === 'string' &&
      /[\u0621-\u064A]/.test(parsed.simpleArabicMeaning)
        ? applySmartPartialTashkeel(parsed.simpleArabicMeaning.trim())
        : undefined;

    const finalExamples =
      validParsedExamples.length > 0
        ? validParsedExamples
        : buildResilientWordAnalysis(trimmedWord, trimmedContext, undefined, targetLevel).examples;

    const result: WordAnalysis = {
      word: stripTashkeel(finalDisplayWord),
      wordWithTashkeel: finalDisplayWord,
      vocalizedWord: finalVocalizedWord,
      partOfSpeech: resolvedPartOfSpeech,
      wordType: finalWordType,
      root: phraseMeta.isPhrase ? '' : formatMinimalArabicRoot(parsed.root || enrichedMeta.root),
      transliteration: finalTransliteration,
      ...(cleanSimpleArabicMeaning ? { simpleArabicMeaning: cleanSimpleArabicMeaning } : {}),
      englishMeaning: rawMeaning,
      examples: finalExamples,
      level: targetLevel,
      source: 'gemini',
      ...(phraseMeta.isPhrase
        ? { isPhrase: true, phraseCategory: phraseMeta.category }
        : {}),
    };

    setServerCache(cacheKey, result);
    return res.json(result);
  } catch (err: unknown) {
    let message =
      err instanceof Error ? err.message : 'Failed to analyze Arabic word with Gemini API.';
    try {
      const parsedErr = JSON.parse(message) as { error?: { message?: string } };
      if (parsedErr?.error?.message) {
        message = parsedErr.error.message;
      }
    } catch {
      // Keep original message
    }

    const isInvalidKey =
      message.includes('API key') ||
      message.includes('API_KEY_INVALID') ||
      message.includes('PERMISSION_DENIED') ||
      message.includes('UNAUTHENTICATED') ||
      message.includes('401') ||
      message.includes('403');
    const isQuota = isGeminiQuotaError(message);

    const friendlyNotice = isInvalidKey
      ? 'Gemini API key was rejected.'
      : isQuota
        ? 'Gemini API quota temporarily exceeded.'
        : message === 'TIMEOUT_UPSTREAM'
          ? 'Translation request timed out.'
          : `Gemini translation request failed (${message.slice(0, 120)}).`;

    const fallback = buildResilientWordAnalysis(
      trimmedWord,
      trimmedContext,
      `${friendlyNotice} Using built-in Arabic analysis.`,
      targetLevel
    );
    return res.json({ ...fallback, geminiError: message.slice(0, 220) });
  }
};

app.post('/api/word/analyze', handleWordAnalyze);
app.get('/api/word/analyze', handleWordAnalyze);
app.post('/api/analyze', handleWordAnalyze);
app.get('/api/analyze', handleWordAnalyze);

app.post('/api/word/analyze-batch', async (req, res) => {
  const bodyObj = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    items?: Array<{
      id?: string;
      word?: string;
      contextSentence?: string;
      level?: string;
      isPhrase?: boolean;
      phraseCategory?: PhraseCategory;
    }>;
  };

  const rawItems = Array.isArray(bodyObj.items) ? bodyObj.items.slice(0, 5) : [];
  const validItems = rawItems
    .map((item, idx) => ({
      id: typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : `item_${idx}`,
      word: typeof item?.word === 'string' ? item.word.trim() : '',
      contextSentence:
        typeof item?.contextSentence === 'string' && item.contextSentence.trim()
          ? item.contextSentence.trim().slice(0, 240)
          : '',
      level: normalizeProficiencyLevel(item?.level),
      isPhrase: Boolean(item?.isPhrase),
      phraseCategory:
        typeof item?.phraseCategory === 'string'
          ? (item.phraseCategory as PhraseCategory)
          : undefined,
    }))
    .filter((item) => item.word.length > 0);

  if (validItems.length === 0) {
    return res.json({ ok: true, results: {} });
  }

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return res.json({
      ok: false,
      notConfigured: true,
      errorMessage: 'Missing GEMINI_API_KEY on server.',
      results: {},
    });
  }

  const batchSchema = {
    type: Type.OBJECT,
    properties: {
      items: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            wordWithTashkeel: { type: Type.STRING },
            vocalizedWord: { type: Type.STRING },
            partOfSpeech: { type: Type.STRING },
            wordType: { type: Type.STRING },
            root: { type: Type.STRING },
            transliteration: { type: Type.STRING },
            simpleArabicMeaning: { type: Type.STRING },
            englishMeaning: { type: Type.STRING },
            examples: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  arabic: { type: Type.STRING },
                  english: { type: Type.STRING },
                  contextLabel: { type: Type.STRING },
                },
                required: ['arabic', 'english'],
              },
            },
          },
          required: [
            'id',
            'wordWithTashkeel',
            'vocalizedWord',
            'partOfSpeech',
            'wordType',
            'root',
            'transliteration',
            'englishMeaning',
            'examples',
          ],
        },
      },
    },
    required: ['items'],
  };

  const formattedItems = validItems
    .map((item) => {
      const ctx = item.contextSentence || item.word;
      return `- id: "${item.id}", word: "${item.word}", level: "${item.level}", isPhrase: ${item.isPhrase}, context: "${ctx}"`;
    })
    .join('\n');

  const prompt = `Analyze each of the following ${validItems.length} Arabic words/phrases independently for Arabic learners.
Return strictly valid JSON matching the schema with an "items" array containing ONE entry per input id (preserving each exact "id").
For every item:
- "wordWithTashkeel": Smart Partial Tashkeel display form (standalone dictionary form for single words).
- "vocalizedWord": Complete internal diacritics without trailing case vowel (pausal form).
- "partOfSpeech": English POS (e.g., Noun, Verb, Adjective, Preposition, Adverb, Idiom, Phrase).
- "wordType": Arabic type (اسم، فعل، صفة، ظرف، حرف، ضمير، or phrase label).
- "root": 3-letter Arabic root spaced like "ك ت ب", or "" for particles/pronouns/phrases.
- "transliteration": Accurate phonetic Latin transliteration.
- "simpleArabicMeaning": Brief simple Arabic synonym/explanation if level is intermediate or advanced, else "".
- "englishMeaning": Clear, accurate English meaning.
- "examples": 2 natural contextual sentences matching that item's level (arabic with Smart Partial Tashkeel + accurate english translation).

Items:
${formattedItems}`;

  try {
    const sdkResult = await runServerGeminiTextJson<{
      items?: Array<{
        id?: string;
        wordWithTashkeel?: string;
        vocalizedWord?: string;
        partOfSpeech?: string;
        wordType?: string;
        root?: string;
        transliteration?: string;
        simpleArabicMeaning?: string;
        englishMeaning?: string;
        examples?: Array<{ arabic?: string; english?: string; contextLabel?: string }>;
      }>;
    }>({
      apiKey,
      contents: prompt,
      systemInstruction:
        'You are a native-speaking Arabic linguist and curriculum designer. Analyze every item accurately in ONE compact valid JSON object matching the exact schema.',
      responseSchema: batchSchema,
      preferredModels: [
        'gemini-3.5-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-4-hydrogen',
      ],
      timeoutMs: 22000,
      preferMinimalThinking: true,
    });

    if (!sdkResult.data || !Array.isArray(sdkResult.data.items)) {
      return res.json({
        ok: false,
        quotaExceeded: Boolean(sdkResult.quotaExceeded),
        errorMessage: sdkResult.errorMessage || 'Empty batch response from Gemini API.',
        results: {},
      });
    }

    const byId = new Map(validItems.map((it) => [it.id, it]));
    const results: Record<string, WordAnalysis> = {};

    for (const parsed of sdkResult.data.items) {
      const id = typeof parsed?.id === 'string' ? parsed.id.trim() : '';
      const input = byId.get(id);
      if (!input) continue;

      const rawMeaning = (parsed.englishMeaning || '').trim();
      if (!rawMeaning) continue;

      const validExamples = Array.isArray(parsed.examples)
        ? parsed.examples
            .filter((ex) => Boolean(ex?.arabic?.trim() && ex?.english?.trim()))
            .slice(0, 3)
            .map((ex) => ({
              arabic: applySmartPartialTashkeel(ex.arabic!.trim()),
              english: ex.english!.trim(),
              contextLabel: ex.contextLabel?.trim(),
            }))
        : [];

      const posBase = (parsed.partOfSpeech || '').trim() || 'Word';
      const inferredType = inferArabicWordType(parsed.wordType || posBase);
      const standaloneAr = normalizeStandaloneVocabWord(
        parsed.wordWithTashkeel || input.word,
        { wordType: inferredType, partOfSpeech: posBase }
      );
      const finalDisplayWord = applySmartPartialTashkeel(
        standaloneAr || parsed.wordWithTashkeel || input.word
      );
      const isMulti =
        input.isPhrase || stripTashkeel(input.word).replace(/\s+/g, ' ').trim().includes(' ');
      const phraseMeta = getCardPhraseMeta({
        word: input.word,
        wordWithTashkeel: finalDisplayWord,
        wordType: inferredType,
        partOfSpeech: posBase,
        isPhrase: isMulti,
        phraseCategory: input.phraseCategory,
      });
      const resolvedPos =
        phraseMeta.isPhrase && !/idiom|connector|phrase/i.test(posBase)
          ? phraseMeta.labelEn
          : posBase;
      const enrichedMeta = enrichWordMeta(
        finalDisplayWord,
        resolvedPos,
        phraseMeta.isPhrase ? phraseMeta.labelAr : inferredType,
        parsed.root
      );
      const finalWordType = phraseMeta.isPhrase
        ? phraseMeta.labelAr
        : enrichedMeta.wordType || inferredType;
      const finalVocalized = stripFinalIrabForSpeech(parsed.vocalizedWord || finalDisplayWord, {
        wordType: finalWordType,
        partOfSpeech: resolvedPos,
      });
      const finalTranslit =
        (parsed.transliteration || '').trim() ||
        transliterateArabic(finalVocalized || finalDisplayWord);
      const includeSimpleAr = input.level === 'intermediate' || input.level === 'advanced';
      const cleanSimpleAr =
        includeSimpleAr &&
        typeof parsed.simpleArabicMeaning === 'string' &&
        /[\u0621-\u064A]/.test(parsed.simpleArabicMeaning)
          ? applySmartPartialTashkeel(parsed.simpleArabicMeaning.trim())
          : undefined;
      const finalExamples =
        validExamples.length > 0
          ? validExamples
          : buildResilientWordAnalysis(
              input.word,
              input.contextSentence || input.word,
              undefined,
              input.level
            ).examples;

      const analysis: WordAnalysis = {
        word: stripTashkeel(finalDisplayWord),
        wordWithTashkeel: finalDisplayWord,
        vocalizedWord: finalVocalized,
        partOfSpeech: resolvedPos,
        wordType: finalWordType,
        root: phraseMeta.isPhrase ? '' : formatMinimalArabicRoot(parsed.root || enrichedMeta.root),
        transliteration: finalTranslit,
        ...(cleanSimpleAr ? { simpleArabicMeaning: cleanSimpleAr } : {}),
        englishMeaning: rawMeaning,
        examples: finalExamples,
        level: input.level,
        source: 'gemini',
        ...(phraseMeta.isPhrase
          ? { isPhrase: true, phraseCategory: phraseMeta.category }
          : {}),
      };

      const cacheKey = `v3::${input.level}::${phraseMeta.isPhrase ? 'phr' : 'w'}::${normalizeArabicWord(input.word)}::${(input.contextSentence || input.word).slice(0, 80)}`;
      setServerCache(cacheKey, analysis);
      results[id] = analysis;
    }

    return res.json({
      ok: Object.keys(results).length > 0,
      modelUsed: sdkResult.modelUsed,
      results,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Batch analysis failed.';
    return res.json({
      ok: false,
      quotaExceeded: isGeminiQuotaError(rawMsg),
      errorMessage: rawMsg.slice(0, 220),
      results: {},
    });
  }
});

app.post('/api/lesson/phrases', async (req, res) => {
  const { lessonId, textAr, level } = req.body as {
    lessonId?: string;
    textAr?: string;
    level?: string;
  };

  if (!textAr || typeof textAr !== 'string' || !textAr.trim()) {
    return res.status(400).json({ error: 'Arabic text is required.' });
  }

  const targetLevel = normalizeProficiencyLevel(level);
  const curated = extractCuratedPhrasesFromText(textAr);
  const cacheKey = `${lessonId || 'custom'}::${targetLevel}::${normalizeArabicWord(textAr).slice(0, 120)}`;
  const cached = serverLessonPhrasesCache.get(cacheKey);
  if (cached) {
    return res.json({ phrases: cached, source: 'cache' });
  }

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    serverLessonPhrasesCache.set(cacheKey, curated);
    return res.json({ phrases: curated, source: 'curated' });
  }

  try {
    const sentences = textAr
      .split(/[.؟!؛\n]+/)
      .map((s) => normalizeArabicPhraseTokens(s))
      .filter((t) => t.length >= 2);

    const prompt = `Extract the most valuable multi-word Arabic expressions (2 to 5 consecutive words) that ACTUALLY APPEAR VERBATIM in this ${targetLevel} Arabic passage.
Include:
- "idiom": figurative idioms & expressive phrases (تعبير اصطلاحي)
- "connector": cohesive connectors & transition phrases (أداة ربط), e.g., بفضل, على الرغم من, وفوق ذلك, من ناحية أخرى
- "collocation": meaningful frequent collocations or compound terms (تركيب شائع)

Passage:
${textAr.slice(0, 2600)}

Return JSON with "phrases" (3 to 10 items). Every "phraseAr" MUST be an exact contiguous 2-5 word span from the passage above (no invented phrases, no single words).`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        phrases: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              phraseAr: { type: Type.STRING },
              diacritizedAr: { type: Type.STRING },
              category: { type: Type.STRING, enum: ['idiom', 'connector', 'collocation'] },
              meaningEn: { type: Type.STRING },
              simpleArabicMeaning: { type: Type.STRING },
              transliteration: { type: Type.STRING },
              exampleAr: { type: Type.STRING },
              exampleEn: { type: Type.STRING },
            },
            required: ['phraseAr', 'diacritizedAr', 'category', 'meaningEn'],
          },
        },
      },
      required: ['phrases'],
    };

    const sdkResult = await runServerGeminiTextJson<{
      phrases?: Array<{
        phraseAr: string;
        diacritizedAr: string;
        category: PhraseCategory;
        meaningEn: string;
        simpleArabicMeaning?: string;
        transliteration?: string;
        exampleAr?: string;
        exampleEn?: string;
      }>;
    }>({
      apiKey,
      contents: prompt,
      systemInstruction:
        'You are an Arabic corpus linguist. Extract ONLY exact verbatim 2-5 word Arabic idioms, discourse connectors, and collocations present in the passage. Never fabricate phrases.',
      responseSchema,
      preferredModels: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-2.5-flash-lite'],
      timeoutMs: 8500,
      preferMinimalThinking: true,
    });

    const parsed = sdkResult.data ?? { phrases: [] };

    const merged = new Map<string, DetectedArabicPhrase>();
    for (const item of curated) {
      merged.set(item.normalizedKey, item);
    }

    for (const raw of parsed.phrases || []) {
      const targetTokens = normalizeArabicPhraseTokens(raw.phraseAr || '');
      if (targetTokens.length < 2 || targetTokens.length > 6) continue;
      const occursInText = sentences.some((sentTokens) => {
        for (let i = 0; i <= sentTokens.length - targetTokens.length; i += 1) {
          if (doesPhraseMatchTokensAt(sentTokens, i, targetTokens)) return true;
        }
        return false;
      });
      if (!occursInText) continue;

      const normKey = targetTokens.join(' ');
      if (merged.has(normKey)) continue;
      const cat: PhraseCategory =
        raw.category === 'idiom' || raw.category === 'connector' ? raw.category : 'collocation';
      const meta = getPhraseCategoryMeta(cat);
      const diacritized = applySmartPartialTashkeel((raw.diacritizedAr || raw.phraseAr).trim());

      merged.set(normKey, {
        id: `phrase-${normKey.replace(/\s+/g, '_')}`,
        phraseAr: stripTashkeel(diacritized),
        diacritizedAr: diacritized,
        normalizedKey: normKey,
        category: cat,
        categoryLabelAr: meta.labelAr,
        categoryLabelEn: meta.labelEn,
        meaningEn: raw.meaningEn.trim(),
        ...(raw.simpleArabicMeaning?.trim()
          ? { simpleArabicMeaning: applySmartPartialTashkeel(raw.simpleArabicMeaning.trim()) }
          : {}),
        transliteration: raw.transliteration?.trim() || '',
        ...(raw.exampleAr?.trim()
          ? { exampleAr: applySmartPartialTashkeel(raw.exampleAr.trim()) }
          : {}),
        ...(raw.exampleEn?.trim() ? { exampleEn: raw.exampleEn.trim() } : {}),
        source: 'gemini',
      });
    }

    const result = Array.from(merged.values());
    if (serverLessonPhrasesCache.size >= 200) {
      const firstKey = serverLessonPhrasesCache.keys().next().value;
      if (firstKey) serverLessonPhrasesCache.delete(firstKey);
    }
    serverLessonPhrasesCache.set(cacheKey, result);
    return res.json({ phrases: result, source: 'gemini' });
  } catch {
    serverLessonPhrasesCache.set(cacheKey, curated);
    return res.json({ phrases: curated, source: 'curated' });
  }
});

const handleLessonQuizRequest = async (req: express.Request, res: express.Response) => {
  const { lessonId, titleEn, level, textAr, attemptNumber, previousQuestions } = req.body as {
    lessonId?: string;
    titleEn?: string;
    level?: string;
    textAr?: string;
    attemptNumber?: number;
    previousQuestions?: string[];
  };

  if (!textAr || typeof textAr !== 'string' || !textAr.trim()) {
    return res.status(400).json({ error: 'Arabic passage text is required to generate a quiz.' });
  }

  const cleanTitle = titleEn?.trim() || 'Arabic Reading Passage';
  const safeAttempt = Math.max(1, Number(attemptNumber) || 1);
  const cleanPrevious = Array.isArray(previousQuestions)
    ? previousQuestions.filter((q): q is string => typeof q === 'string' && q.trim().length > 0).slice(-18)
    : [];
  const apiKey = getConfiguredApiKey();

  if (!apiKey) {
    const payload: LessonQuizResponse = {
      questions: generateFallbackLessonQuiz(lessonId, textAr, cleanTitle, {
        attemptNumber: safeAttempt,
        previousQuestions: cleanPrevious,
      }),
      source: 'fallback',
      notice: 'Showing built-in comprehension questions for this passage.',
    };
    return res.json(payload);
  }

  try {
    const antiRepeatSection =
      cleanPrevious.length > 0
        ? `\n\nPREVIOUSLY ASKED QUESTIONS (DO NOT REPEAT OR REWORD THESE):\n${cleanPrevious
            .map((q, idx) => `${idx + 1}. ${q}`)
            .join('\n')}`
        : '';

    const prompt = `Create exactly 3 multiple-choice reading comprehension questions based strictly on this Arabic passage for a ${level || 'intermediate'} learner.${
      safeAttempt > 1 || cleanPrevious.length > 0
        ? ` This is retake attempt #${safeAttempt}: produce 3 COMPLETELY NEW questions targeting different facts, details, vocabulary nuances, or inferences.`
        : ''
    }

Passage Title: "${cleanTitle}"
Arabic Text:
"""
${textAr.slice(0, 3000)}
"""

Rules:
- Each question must test real comprehension of facts, actions, or ideas stated directly in the passage above.
- Provide questionEn (clear English question), questionAr (Arabic question formatted with Smart Partial Tashkeel), 4 distinct options (concise English answers with key Arabic phrase in parentheses where helpful), correctIndex (0-3), and explanation (1 short sentence quoting or citing the relevant passage detail).${antiRepeatSection}`;

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              questionEn: { type: Type.STRING },
              questionAr: { type: Type.STRING },
              options: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              correctIndex: { type: Type.INTEGER },
              explanation: { type: Type.STRING },
            },
            required: ['questionEn', 'questionAr', 'options', 'correctIndex', 'explanation'],
          },
        },
      },
      required: ['questions'],
    };

    const sdkResult = await runServerGeminiTextJson<{
      questions?: Array<{
        questionEn: string;
        questionAr: string;
        options: string[];
        correctIndex: number;
        explanation: string;
      }>;
    }>({
      apiKey,
      contents: prompt,
      systemInstruction:
        'You are an Arabic reading comprehension assessment designer. Return exactly 3 grounded, distinct multiple-choice questions in compact JSON.',
      responseSchema,
      timeoutMs: 12000,
      preferMinimalThinking: true,
    });

    const parsed = sdkResult.data;

    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length < 3) {
      throw new Error('Incomplete quiz returned from Gemini API.');
    }

    const nonce = Date.now().toString(36).slice(-4);
    const questions: LessonQuizQuestion[] = parsed.questions.slice(0, 3).map((q, idx) => ({
      id: `ai-q-${safeAttempt}-${idx + 1}-${nonce}`,
      questionEn: q.questionEn,
      questionAr: applySmartPartialTashkeel(q.questionAr),
      options: q.options.slice(0, 4),
      correctIndex: Math.max(0, Math.min(3, Number(q.correctIndex) || 0)),
      explanation: q.explanation,
    }));

    const payload: LessonQuizResponse = {
      questions,
      source: 'gemini',
    };
    return res.json(payload);
  } catch {
    const payload: LessonQuizResponse = {
      questions: generateFallbackLessonQuiz(lessonId, textAr, cleanTitle, {
        attemptNumber: safeAttempt,
        previousQuestions: cleanPrevious,
      }),
      source: 'fallback',
      notice: 'Gemini API is temporarily busy. Showing built-in comprehension questions for this passage.',
    };
    return res.json(payload);
  }
};

app.post('/api/lesson/quiz', handleLessonQuizRequest);
app.post('/api/lesson-quiz', handleLessonQuizRequest);

function extractYouTubeVideoId(url?: string): string | null {
  if (!url || !url.trim()) return null;
  try {
    const parsed = new URL(url.trim());
    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.slice(1).split('/')[0] || null;
    }
    if (parsed.hostname.includes('youtube.com')) {
      if (parsed.pathname.startsWith('/embed/')) {
        return parsed.pathname.replace('/embed/', '').split('/')[0] || null;
      }
      if (parsed.pathname.startsWith('/shorts/')) {
        return parsed.pathname.replace('/shorts/', '').split('/')[0] || null;
      }
      return parsed.searchParams.get('v');
    }
  } catch {
    return null;
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

interface RawCaptionSegment {
  startSec: number;
  endSec: number;
  text: string;
}

function groupCaptionCues(
  cues: Array<{ startSec: number; durSec: number; text: string }>,
  targetSegmentCount = 48
): RawCaptionSegment[] {
  if (cues.length === 0) return [];

  const totalSpan = Math.max(
    15,
    cues[cues.length - 1].startSec + Math.max(2, cues[cues.length - 1].durSec)
  );
  const minSegmentSeconds = totalSpan > targetSegmentCount * 10 ? totalSpan / targetSegmentCount : 8;

  const grouped: RawCaptionSegment[] = [];
  let currentTexts: string[] = [];
  let currentStart = cues[0].startSec;
  let currentEnd = cues[0].startSec + cues[0].durSec;
  let currentWords = 0;

  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    currentTexts.push(cue.text);
    currentEnd = Math.max(currentEnd, cue.startSec + Math.max(1.5, cue.durSec));
    currentWords += cue.text.split(/\s+/).filter(Boolean).length;

    const elapsed = currentEnd - currentStart;
    const endsSentence = /[.؟!؛]$/.test(cue.text);
    const isLast = i === cues.length - 1;

    if (
      isLast ||
      (elapsed >= minSegmentSeconds && (endsSentence || currentWords >= 18)) ||
      currentWords >= 34 ||
      elapsed >= Math.max(22, minSegmentSeconds * 1.45)
    ) {
      grouped.push({
        startSec: Math.round(currentStart * 10) / 10,
        endSec: Math.round(currentEnd * 10) / 10,
        text: currentTexts.join(' ').replace(/\s+/g, ' ').trim(),
      });
      if (!isLast) {
        currentTexts = [];
        currentStart = cues[i + 1].startSec;
        currentEnd = cues[i + 1].startSec + cues[i + 1].durSec;
        currentWords = 0;
      }
    }
  }

  return grouped;
}

function extractJsonArrayAfter(source: string, marker: string): string | null {
  const markerIdx = source.indexOf(marker);
  if (markerIdx === -1) return null;
  const start = source.indexOf('[', markerIdx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  return null;
}

interface CaptionCue {
  startSec: number;
  durSec: number;
  text: string;
}

function parseCaptionPayload(bodyText: string): CaptionCue[] {
  const trimmed = bodyText.trim();
  if (!trimmed) return [];

  // Try JSON3 format
  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed) as {
        events?: Array<{
          tStartMs?: number;
          dDurationMs?: number;
          segs?: Array<{ utf8?: string }>;
        }>;
      };
      const cues: CaptionCue[] = [];
      for (const ev of json.events || []) {
        if (!Array.isArray(ev.segs)) continue;
        const text = ev.segs
          .map((s) => s.utf8 || '')
          .join('')
          .replace(/\s+/g, ' ')
          .trim();
        if (!text || text === '\n') continue;
        const startSec = Math.max(0, (Number(ev.tStartMs) || 0) / 1000);
        const durSec = Math.max(1.5, (Number(ev.dDurationMs) || 3000) / 1000);
        cues.push({ startSec, durSec, text });
      }
      if (cues.length > 0) return cues;
    } catch {
      // Fall through to XML parsing
    }
  }

  // Parse standard XML <text start="..." dur="..."> or srv3 <p t="..." d="...">
  const cues: CaptionCue[] = [];
  const textRegex = /<text\s+([^>]*)>([\s\S]*?)<\/text>/g;
  let match: RegExpExecArray | null;
  while ((match = textRegex.exec(trimmed)) !== null) {
    const attrs = match[1];
    const rawText = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawText) continue;
    const startMatch = attrs.match(/start="([\d.]+)"/);
    const durMatch = attrs.match(/dur="([\d.]+)"/);
    const startSec = startMatch ? Number(startMatch[1]) : 0;
    const durSec = durMatch ? Number(durMatch[1]) : 3;
    if (Number.isFinite(startSec)) {
      cues.push({
        startSec,
        durSec: Number.isFinite(durSec) && durSec > 0 ? durSec : 3,
        text: rawText,
      });
    }
  }
  if (cues.length > 0) return cues;

  const pRegex = /<p\s+([^>]*)>([\s\S]*?)<\/p>/g;
  while ((match = pRegex.exec(trimmed)) !== null) {
    const attrs = match[1];
    const rawText = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (!rawText) continue;
    const tMatch = attrs.match(/t="(\d+)"/);
    const dMatch = attrs.match(/d="(\d+)"/);
    const startSec = tMatch ? Number(tMatch[1]) / 1000 : 0;
    const durSec = dMatch ? Number(dMatch[1]) / 1000 : 3;
    if (Number.isFinite(startSec)) {
      cues.push({
        startSec,
        durSec: Number.isFinite(durSec) && durSec > 0 ? durSec : 3,
        text: rawText,
      });
    }
  }

  return cues;
}

async function fetchCaptionCuesFromTrackUrl(baseUrl: string): Promise<CaptionCue[]> {
  try {
    const urlObj = new URL(baseUrl);
    if (!urlObj.searchParams.has('fmt')) {
      urlObj.searchParams.set('fmt', 'srv3');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(urlObj.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    clearTimeout(timer);
    if (res.ok) {
      const cues = parseCaptionPayload(await res.text());
      if (cues.length > 0) return cues;
    }
  } catch {
    // Try original URL without extra params
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(baseUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      return parseCaptionPayload(await res.text());
    }
  } catch {
    // Non-fatal track fetch error
  }
  return [];
}

async function fetchYouTubeMetadataAndTranscript(youtubeUrl: string): Promise<{
  videoTitle: string;
  authorName: string;
  durationSeconds: number;
  languageCode: string;
  segments: RawCaptionSegment[];
}> {
  const videoId = extractYouTubeVideoId(youtubeUrl);
  let videoTitle = '';
  let authorName = '';
  let durationSeconds = 240;
  let languageCode = '';
  let segments: RawCaptionSegment[] = [];

  if (!videoId) {
    return { videoTitle, authorName, durationSeconds, languageCode, segments };
  }

  // 1. Fetch YouTube oEmbed metadata for real video title
  try {
    const oembedController = new AbortController();
    const oembedTimer = setTimeout(() => oembedController.abort(), 2500);
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`,
      { signal: oembedController.signal }
    );
    clearTimeout(oembedTimer);
    if (oembedRes.ok) {
      const oembedJson = (await oembedRes.json()) as { title?: string; author_name?: string };
      videoTitle = oembedJson.title?.trim() || '';
      authorName = oembedJson.author_name?.trim() || '';
    }
  } catch {
    // Non-fatal metadata lookup failure
  }

  let candidateTracks: Array<{ baseUrl?: string; languageCode?: string; kind?: string }> = [];

  // 2. Extract duration and captionTracks from watch page HTML
  try {
    const pageController = new AbortController();
    const pageTimer = setTimeout(() => pageController.abort(), 3500);
    const pageRes = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=ar`, {
      signal: pageController.signal,
      headers: {
        'Accept-Language': 'ar,en;q=0.9',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });
    clearTimeout(pageTimer);

    if (pageRes.ok) {
      const html = await pageRes.text();

      const lengthMatch = html.match(/"lengthSeconds":"(\d+)"/);
      if (lengthMatch?.[1]) {
        const parsedLen = Number(lengthMatch[1]);
        if (Number.isFinite(parsedLen) && parsedLen > 0) {
          durationSeconds = parsedLen;
        }
      } else {
        const approxMatch = html.match(/"approxDurationMs":"(\d+)"/);
        if (approxMatch?.[1]) {
          const parsedMs = Number(approxMatch[1]);
          if (Number.isFinite(parsedMs) && parsedMs > 0) {
            durationSeconds = Math.round(parsedMs / 1000);
          }
        }
      }

      const rawTracksJson = extractJsonArrayAfter(html, '"captionTracks":');
      if (rawTracksJson) {
        candidateTracks = JSON.parse(rawTracksJson) as Array<{
          baseUrl?: string;
          languageCode?: string;
          kind?: string;
        }>;
      }
    }
  } catch {
    // Try InnerTube / timedtext fallbacks next
  }

  // 3. Fallback: YouTube InnerTube player endpoint for captionTracks if watch page blocked or omitted them
  if (candidateTracks.length === 0) {
    try {
      const ytController = new AbortController();
      const ytTimer = setTimeout(() => ytController.abort(), 3500);
      const ytRes = await fetch('https://www.youtube.com/youtubei/v1/player', {
        method: 'POST',
        signal: ytController.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'com.google.android.youtube/19.09.37 (Linux; U; Android 11) gzip',
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'ANDROID',
              clientVersion: '19.09.37',
              hl: 'ar',
            },
          },
          videoId,
        }),
      });
      clearTimeout(ytTimer);

      if (ytRes.ok) {
        const ytData = (await ytRes.json()) as {
          videoDetails?: { lengthSeconds?: string; title?: string; author?: string };
          captions?: {
            playerCaptionsTracklistRenderer?: {
              captionTracks?: Array<{ baseUrl?: string; languageCode?: string; kind?: string }>;
            };
          };
        };
        if (ytData.videoDetails?.lengthSeconds) {
          const parsedLen = Number(ytData.videoDetails.lengthSeconds);
          if (Number.isFinite(parsedLen) && parsedLen > 0) {
            durationSeconds = parsedLen;
          }
        }
        if (!videoTitle && ytData.videoDetails?.title) {
          videoTitle = ytData.videoDetails.title.trim();
        }
        const innerTracks = ytData.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        if (Array.isArray(innerTracks)) {
          candidateTracks = innerTracks;
        }
      }
    } catch {
      // Non-fatal InnerTube fallback failure
    }
  }

  // 4. Fetch actual captions from preferred track
  if (candidateTracks.length > 0) {
    const preferredTrack =
      candidateTracks.find((t) => t.languageCode?.startsWith('ar') && t.kind !== 'asr') ??
      candidateTracks.find((t) => t.languageCode?.startsWith('ar')) ??
      candidateTracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ??
      candidateTracks[0];

    if (preferredTrack?.baseUrl) {
      languageCode = preferredTrack.languageCode || '';
      const cues = await fetchCaptionCuesFromTrackUrl(preferredTrack.baseUrl);
      if (cues.length > 0) {
        segments = groupCaptionCues(cues, 48);
        const lastSegEnd = Math.ceil(segments[segments.length - 1].endSec);
        if (lastSegEnd > durationSeconds) {
          durationSeconds = lastSegEnd;
        }
      }
    }
  }

  // 5. Fallback: Direct timedtext list/fetch endpoint
  if (segments.length === 0) {
    try {
      const listController = new AbortController();
      const listTimer = setTimeout(() => listController.abort(), 3000);
      const listRes = await fetch(
        `https://www.youtube.com/api/timedtext?v=${encodeURIComponent(videoId)}&type=list`,
        { signal: listController.signal }
      );
      clearTimeout(listTimer);

      if (listRes.ok) {
        const listXml = await listRes.text();
        const tracks: Array<{ lang: string; kind: string; name: string }> = [];
        const trRegex = /<track\s+([^>]+?)\/?>/g;
        let m: RegExpExecArray | null;
        while ((m = trRegex.exec(listXml)) !== null) {
          const attrs = m[1];
          const lang = attrs.match(/lang_code="([^"]+)"/)?.[1] || '';
          const kind = attrs.match(/kind="([^"]+)"/)?.[1] || '';
          const name = attrs.match(/name="([^"]*)"/)?.[1] || '';
          if (lang) tracks.push({ lang, kind, name });
        }

        const chosen =
          tracks.find((t) => t.lang.startsWith('ar') && t.kind !== 'asr') ??
          tracks.find((t) => t.lang.startsWith('ar')) ??
          tracks.find((t) => t.lang.startsWith('en') && t.kind !== 'asr') ??
          tracks[0];

        if (chosen) {
          languageCode = chosen.lang;
          const ttUrl = `https://www.youtube.com/api/timedtext?v=${encodeURIComponent(videoId)}&lang=${encodeURIComponent(chosen.lang)}${chosen.kind ? `&kind=${encodeURIComponent(chosen.kind)}` : ''}${chosen.name ? `&name=${encodeURIComponent(chosen.name)}` : ''}`;
          const cues = await fetchCaptionCuesFromTrackUrl(ttUrl);
          if (cues.length > 0) {
            segments = groupCaptionCues(cues, 48);
            const lastSegEnd = Math.ceil(segments[segments.length - 1].endSec);
            if (lastSegEnd > durationSeconds) {
              durationSeconds = lastSegEnd;
            }
          }
        }
      }
    } catch {
      // Non-fatal timedtext fallback failure
    }
  }

  return { videoTitle, authorName, durationSeconds, languageCode, segments };
}

app.post('/api/lesson/youtube-captions', async (req, res) => {
  const { youtubeUrl } = req.body as { youtubeUrl?: string };
  const cleanUrl = youtubeUrl?.trim() || '';
  const videoId = extractYouTubeVideoId(cleanUrl);

  if (!videoId) {
    return res.status(400).json({ error: 'Please provide a valid YouTube Video URL.' });
  }

  const { videoTitle, durationSeconds, languageCode, segments } =
    await fetchYouTubeMetadataAndTranscript(cleanUrl);

  if (segments.length === 0) {
    return res.json({
      ok: false,
      videoId,
      suggestedTitle: videoTitle,
      videoDurationSeconds: durationSeconds,
      languageCode: '',
      rawTranscriptText: '',
      message:
        'تعذّر استخراج الترجمة تلقائيًا من يوتيوب (قد تكون محجوبة أو غير متوفرة). يمكنك لصق نص الفيديو الحقيقي أدناه.',
    });
  }

  const rawTranscriptText = segments
    .map((seg) => `${formatTimestamp(seg.startSec)} ${seg.text}`)
    .join('\n\n');

  return res.json({
    ok: true,
    videoId,
    suggestedTitle: videoTitle,
    videoDurationSeconds: durationSeconds,
    languageCode,
    segmentCount: segments.length,
    rawTranscriptText,
  });
});

const SMART_TASHKEEL_SYSTEM_INSTRUCTION =
  'You are an authoritative Modern Standard Arabic (الفصحى) grammarian, morphologist, and textbook editor. Apply syntactically accurate Smart Partial Tashkeel (التشكيل الجزئي الذكي) strictly anchored to valid Arabic letters according to full-sentence grammatical analysis without changing, adding, deleting, or reordering any words, punctuation marks, numbers, spaces, or line breaks.';

function buildSmartPartialTashkeelPrompt(params: {
  passage: string;
  targetLevel: string;
  includeDescription?: boolean;
}): string {
  return `Apply syntactically and morphologically accurate Smart Partial Tashkeel (التشكيل الجزئي الذكي) to the following Arabic passage for a ${params.targetLevel} learner.

Arabic Text:
"""
${params.passage}
"""

Mandatory Grammatical & Morphological Rules (الضبط النحوي والصرفي الدقيق):
1. Analyze the COMPLETE sentence and clause context before marking any word ending (حركة الإعراب):
   - المبتدأ والخبر والفاعل ونائب الفاعل: mark with accurate nominative endings (الرفع، مثل: الصّورةُ الغالبةُ).
   - التبعية (النعت والعطف والتوكيد والبدل): strictly match the case ending of the word they follow (مثل: الصّورةُ الغالبةُ، في المركزِ الثّقافيِّ).
   - النواصب والجوازم: mark present verbs after (أنْ، لنْ، كيْ، حتّى) as subjunctive mansub (فتحة، مثل: أنْ يعبأَ، لنْ يتأخّرَ)، and after (لمْ، لمّا، لا النّاهية) as jussive majzum (سكون أو حذف حرف العلّة/النّون).
   - الإضافة وحروف الجر: mark every مضاف إليه and مجرور بحرف الجر accurately in the genitive (الجرّ، مثل: إيقاعِ التّصديقِ، في الصّباحِ الباكرِ).
   - النواسخ والمفاعيل والحال والتمييز: accurately distinguish اسم إنّ المنصوب، خبر كان المنصوب، المفعول به المنصوب، جمع المؤنّث السّالم المنصوب بالكسرة، والممنوع من الصّرف.
   - Tanwin Fath placement: place ً on the consonant BEFORE trailing Alef/Alef Maqsura (مثل: كتابًا، مبكّرًا), never on Alef itself.
2. Morphology & Partial Style (التشكيل الجزئي الواضح غير المزدحم):
   - Add essential Shaddah (الشّدّة) on doubled letters, sun letters after الـ (الشّمسُ، التّصديقِ), and nisba endings (ـيّ/ـيّة).
   - Add essential Sukun on diphthongs (بيْت، يوْم، خيْر) and short particles (مِنْ، عَنْ، لَمْ، أَنْ، قَدْ).
   - Keep internal disambiguation marks ONLY where ambiguity could occur (such as passive voice المبني للمجهول مثل كُتِبَ، أو ضمّ مضارع الرّباعي مثل يُعلِّمُ، أو اسم الفاعل مُدرِّسٌ) and leave clear internal letters uncluttered.
3. Strict Text & Character Integrity (حفظ النص ومنع التشكيل على المسافات وعلامات الترقيم):
   - Preserve EVERY Arabic word, spelling, hamza (أ إ آ ؤ ئ ء), punctuation mark (، ؛ ؟ . : ! « » -), number, space, double space, and line break verbatim.
   - NEVER place any diacritic mark on whitespace, newlines, punctuation (، ؛ ؟ . : !), digits, tatweel, or at the beginning of a line/sentence. Every diacritic must attach strictly to a valid Arabic base letter.
   - Do not guess uncertain marks—only mark words with clear grammatical justification.${
     params.includeDescription
       ? '\n4. Also provide descriptionEn: a concise 1-sentence English summary of the passage.'
       : ''
   }`;
}

function splitArabicTextIntoBalancedChunks(text: string, maxChunkChars = 2200): string[] {
  if (text.length <= maxChunkChars) return [text];

  const blocks = text.split(/(\n\s*\n)/);
  const chunks: string[] = [];
  let current = '';

  for (const block of blocks) {
    if ((current + block).length <= maxChunkChars) {
      current += block;
    } else {
      if (current) chunks.push(current);
      if (block.length <= maxChunkChars) {
        current = block;
      } else {
        // Long single paragraph: split cleanly at sentence boundaries without losing separators
        const sentences = block.split(/(?<=[.؟!؛\n])\s+/);
        let subChunk = '';
        for (const sent of sentences) {
          const candidate = subChunk ? `${subChunk} ${sent}` : sent;
          if (candidate.length <= maxChunkChars) {
            subChunk = candidate;
          } else {
            if (subChunk) chunks.push(subChunk);
            subChunk = sent;
          }
        }
        if (subChunk) chunks.push(subChunk);
        current = '';
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.filter((c) => c.length > 0);
}

app.post('/api/lesson/process', async (req, res) => {
  const { contentType, title, level, textAr, youtubeUrl } = req.body as {
    contentType?: 'text' | 'video';
    title?: string;
    subtitle?: string;
    level?: string;
    textAr?: string;
    youtubeUrl?: string;
  };

  const cleanTitle = title?.trim() || '';
  const rawText = typeof textAr === 'string' ? textAr : '';
  const cleanText = rawText.trim();
  const cleanUrl = youtubeUrl?.trim() || '';
  const targetLevel = level || 'intermediate';
  const apiKey = getConfiguredApiKey();

  const lessonTextModels = [
    'gemini-4-hydrogen',
    ...SERVER_TEXT_MODEL_FALLBACK_ORDER.filter((m) => m !== 'gemini-4-hydrogen'),
  ].filter((m) => !serverUnavailableGeminiModels.has(m));
  const activeModels =
    lessonTextModels.length > 0
      ? lessonTextModels
      : ['gemini-4-hydrogen', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];

  if (contentType === 'video') {
    const requestedDuration = Math.max(
      30,
      Number((req.body as { estimatedDuration?: unknown })?.estimatedDuration) || 240
    );
    const hasValidYoutubeUrl = Boolean(cleanUrl && extractYouTubeVideoId(cleanUrl));
    if (!cleanText && !hasValidYoutubeUrl) {
      return res.status(400).json({ error: 'Please provide a valid YouTube Video URL.' });
    }

    const ytMeta = hasValidYoutubeUrl
      ? await fetchYouTubeMetadataAndTranscript(cleanUrl)
      : {
          videoTitle: '',
          authorName: '',
          durationSeconds: requestedDuration,
          languageCode: '',
          segments: [] as RawCaptionSegment[],
        };
    const { videoTitle, durationSeconds, languageCode, segments: rawCaptionSegments } = ytMeta;

    // Case A: User manually supplied/pasted REAL transcript text -> preserve real timestamps if present, apply Smart Partial Tashkeel
    if (cleanText) {
      const parsedFromPaste = parsePastedTranscriptSegments(cleanText, durationSeconds);
      let finalSegments: TranscriptSegment[] = parsedFromPaste;
      let description =
        'Video lesson with full-length interactive Arabic transcript and Smart Partial Tashkeel.';
      let source: 'gemini' | 'fallback' = 'fallback';

      const pastedHasArabic = /[\u0600-\u06FF]/.test(cleanText);

      if (apiKey && parsedFromPaste.length > 0) {
        try {
          const ai = createServerGeminiClient(apiKey);

          const BATCH_SIZE = 16;
          const batches: TranscriptSegment[][] = [];
          for (let i = 0; i < parsedFromPaste.length; i += BATCH_SIZE) {
            batches.push(parsedFromPaste.slice(i, i + BATCH_SIZE));
          }

          const batchResults = await Promise.all(
            batches.slice(0, 5).map(async (batch, batchIdx) => {
              const offset = batchIdx * BATCH_SIZE;
              const numberedInput = batch
                .map((s, j) => `[${offset + j}] (${Math.round(s.startSec)}s-${Math.round(s.endSec)}s): ${s.textAr}`)
                .join('\n');

              const prompt = `Format and polish ONLY this exact pasted transcript for a ${targetLevel} Arabic learner. Strictly preserve every segment's real content without inventing extra dialogue.
Video Title: "${cleanTitle || videoTitle}"
Segments:
${numberedInput}

Rules:
- Return EXACTLY ${batch.length} items in "items" matching the exact order above.
- ${pastedHasArabic ? 'Keep the original Arabic words, punctuation, and spacing intact; apply syntactically accurate Smart Partial Tashkeel (الإعراب الصحيح لأواخر الكلمات حسب السياق، النواصب والجوازم، الإضافة، التبعية، الشّدّة والسكون). NEVER place diacritics on spaces or punctuation marks.' : `Translate each segment faithfully into natural Modern Standard Arabic (${targetLevel} level) and apply syntactically accurate Smart Partial Tashkeel.`}
${batchIdx === 0 ? '- Also provide descriptionEn: a concise 1-sentence English summary.' : ''}`;

              for (const modelName of activeModels) {
                try {
                  const timeoutPromise = new Promise<never>((_, reject) =>
                    setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), 16000)
                  );

                  const response = await Promise.race([
                    ai.models.generateContent({
                      model: modelName,
                      contents: prompt,
                      config: {
                        ...getThinkingConfigForModel(modelName, true),
                        systemInstruction: SMART_TASHKEEL_SYSTEM_INSTRUCTION,
                        responseMimeType: 'application/json',
                        responseSchema: {
                          type: Type.OBJECT,
                          properties: {
                            items: {
                              type: Type.ARRAY,
                              items: {
                                type: Type.OBJECT,
                                properties: {
                                  textAr: { type: Type.STRING },
                                },
                                required: ['textAr'],
                              },
                            },
                            descriptionEn: { type: Type.STRING },
                          },
                          required: ['items'],
                        },
                      },
                    }),
                    timeoutPromise,
                  ]);

                  const raw = (response?.text ?? '').trim();
                  const parsed = parseModelJsonSafe<{
                    items?: Array<{ textAr: string }>;
                    descriptionEn?: string;
                  }>(raw);
                  if (!parsed) continue;
                  return { offset, batch, parsed };
                } catch (modelErr) {
                  const msg = modelErr instanceof Error ? modelErr.message : String(modelErr);
                  if (/404|not found/i.test(msg)) {
                    serverUnavailableGeminiModels.add(modelName);
                  }
                }
              }
              return { offset, batch, parsed: {} as { items?: Array<{ textAr: string }>; descriptionEn?: string } };
            })
          );

          const updated = [...finalSegments];
          let anySuccess = false;
          for (const resBatch of batchResults) {
            if (resBatch.parsed.descriptionEn?.trim()) {
              description = resBatch.parsed.descriptionEn.trim();
            }
            if (Array.isArray(resBatch.parsed.items)) {
              resBatch.batch.forEach((origSeg, idxInBatch) => {
                const aiText = resBatch.parsed.items?.[idxInBatch]?.textAr?.trim();
                if (aiText) {
                  anySuccess = true;
                  updated[resBatch.offset + idxInBatch] = {
                    ...updated[resBatch.offset + idxInBatch],
                    textAr: pastedHasArabic
                      ? formatAiSmartPartialTashkeel(origSeg.textAr, aiText)
                      : sanitizeArabicTashkeel(applySmartPartialTashkeel(aiText)),
                  };
                }
              });
            }
          }
          if (anySuccess) {
            finalSegments = updated;
            source = 'gemini';
          }
        } catch {
          // Fall through with deterministic Smart Partial Tashkeel segments
        }
      }

      const maxEndSec = finalSegments.length > 0 ? Math.ceil(finalSegments[finalSegments.length - 1].endSec) : durationSeconds;
      return res.json({
        formattedTextAr: finalSegments.map((s) => s.textAr).join('\n\n'),
        transcriptSegments: finalSegments,
        videoDurationSeconds: Math.max(durationSeconds, maxEndSec),
        description,
        suggestedTitle: videoTitle || cleanTitle,
        source,
      });
    }

    // Case B: Extracted real timestamped captions from YouTube across the ENTIRE video
    if (rawCaptionSegments.length > 0) {
      const isArabicCaptions = languageCode.startsWith('ar') || /[\u0600-\u06FF]/.test(rawCaptionSegments[0].text);
      let finalSegments: TranscriptSegment[] = rawCaptionSegments.map((seg, idx) => ({
        id: `seg-${idx + 1}`,
        startSec: seg.startSec,
        endSec: seg.endSec,
        textAr: isArabicCaptions ? applySmartPartialTashkeel(seg.text) : seg.text,
      }));
      let description =
        'Full-length YouTube transcript extracted with timestamps and Smart Partial Tashkeel.';
      let source: 'gemini' | 'fallback' = 'fallback';

      if (apiKey) {
        try {
          const ai = createServerGeminiClient(apiKey);

          // Process ALL segments across the entire video in batches so timestamps stay 1:1
          const BATCH_SIZE = 16;
          const batches: RawCaptionSegment[][] = [];
          for (let i = 0; i < rawCaptionSegments.length; i += BATCH_SIZE) {
            batches.push(rawCaptionSegments.slice(i, i + BATCH_SIZE));
          }

          const batchResults = await Promise.all(
            batches.slice(0, 5).map(async (batch, batchIdx) => {
              const offset = batchIdx * BATCH_SIZE;
              const numberedInput = batch
                .map((s, j) => `[${offset + j}] (${Math.round(s.startSec)}s-${Math.round(s.endSec)}s): ${s.text}`)
                .join('\n');

              const prompt = `Process ONLY these real extracted YouTube video transcript segments for a ${targetLevel} Arabic learner. Do NOT invent extra dialogue.
Video Title: "${cleanTitle || videoTitle}"
Segments:
${numberedInput}

Rules:
- Return EXACTLY ${batch.length} items in the "items" array matching the exact order and indices above.
- For each segment: if the input is English or non-Arabic, translate it faithfully into natural Modern Standard Arabic (${targetLevel} level); if already Arabic, preserve words and punctuation cleanly.
- Apply syntactically accurate Smart Partial Tashkeel (الإعراب الصحيح لأواخر الكلمات حسب السياق، الشّدّة، والسكون). NEVER place diacritics on spaces or punctuation.
${batchIdx === 0 ? '- Also include descriptionEn: a concise 1-sentence English summary of the full video.' : ''}`;

              for (const modelName of activeModels) {
                try {
                  const timeoutPromise = new Promise<never>((_, reject) =>
                    setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), 16000)
                  );

                  const response = await Promise.race([
                    ai.models.generateContent({
                      model: modelName,
                      contents: prompt,
                      config: {
                        ...getThinkingConfigForModel(modelName, true),
                        systemInstruction: SMART_TASHKEEL_SYSTEM_INSTRUCTION,
                        responseMimeType: 'application/json',
                        responseSchema: {
                          type: Type.OBJECT,
                          properties: {
                            items: {
                              type: Type.ARRAY,
                              items: {
                                type: Type.OBJECT,
                                properties: {
                                  textAr: { type: Type.STRING },
                                },
                                required: ['textAr'],
                              },
                            },
                            descriptionEn: { type: Type.STRING },
                          },
                          required: ['items'],
                        },
                      },
                    }),
                    timeoutPromise,
                  ]);

                  const raw = (response?.text ?? '').trim();
                  const parsed = parseModelJsonSafe<{
                    items?: Array<{ textAr: string }>;
                    descriptionEn?: string;
                  }>(raw);
                  if (!parsed) continue;
                  return { offset, batch, parsed };
                } catch (modelErr) {
                  const msg = modelErr instanceof Error ? modelErr.message : String(modelErr);
                  if (/404|not found/i.test(msg)) {
                    serverUnavailableGeminiModels.add(modelName);
                  }
                }
              }
              return { offset, batch, parsed: {} as { items?: Array<{ textAr: string }>; descriptionEn?: string } };
            })
          );

          let anySuccess = false;
          const updated = [...finalSegments];
          for (const resBatch of batchResults) {
            if (resBatch.parsed.descriptionEn?.trim()) {
              description = resBatch.parsed.descriptionEn.trim();
            }
            if (Array.isArray(resBatch.parsed.items)) {
              resBatch.batch.forEach((origSeg, idxInBatch) => {
                const aiText = resBatch.parsed.items?.[idxInBatch]?.textAr?.trim();
                if (aiText) {
                  anySuccess = true;
                  updated[resBatch.offset + idxInBatch] = {
                    ...updated[resBatch.offset + idxInBatch],
                    textAr: isArabicCaptions
                      ? formatAiSmartPartialTashkeel(origSeg.text, aiText)
                      : sanitizeArabicTashkeel(applySmartPartialTashkeel(aiText)),
                  };
                }
              });
            }
          }

          if (anySuccess) {
            finalSegments = updated;
            source = 'gemini';
          }
        } catch {
          // Keep extracted captions with local Smart Partial Tashkeel
        }
      }

      return res.json({
        formattedTextAr: finalSegments.map((s) => s.textAr).join('\n\n'),
        transcriptSegments: finalSegments,
        videoDurationSeconds: durationSeconds,
        description,
        suggestedTitle: videoTitle || cleanTitle,
        source,
      });
    }

    // Case C: YouTube blocked captions or no subtitles exist -> NEVER invent or hallucinate a transcript
    return res.json({
      needsManualTranscript: true,
      formattedTextAr: '',
      transcriptSegments: [],
      videoDurationSeconds: durationSeconds,
      description: 'YouTube video lesson for listening comprehension and synced reading.',
      suggestedTitle: videoTitle || cleanTitle,
      message:
        'تعذّر جلب الترجمة تلقائيًا من يوتيوب (قد تكون محجوبة أو غير متوفرة). ألصق نص الفيديو الحقيقي أدناه أو انشره كدرس مرئي.',
      source: 'none',
    });
  }

  // Written Text lesson: apply grammatical Smart Partial Tashkeel via Gemini AI + strict alignment & sanitization
  if (!cleanText) {
    return res.status(400).json({ error: 'Arabic reading text content is required.' });
  }

  if (apiKey) {
    try {
      const ai = createServerGeminiClient(apiKey);
      const chunks = splitArabicTextIntoBalancedChunks(cleanText, 2200);
      let description = '';
      let anyAiChunkSucceeded = false;

      const formattedChunks: string[] = [];

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const isFirstChunk = i === 0;
        const prompt = buildSmartPartialTashkeelPrompt({
          passage: chunk,
          targetLevel,
          includeDescription: isFirstChunk,
        });

        const responseSchema = isFirstChunk
          ? {
              type: Type.OBJECT,
              properties: {
                formattedTextAr: { type: Type.STRING },
                descriptionEn: { type: Type.STRING },
              },
              required: ['formattedTextAr', 'descriptionEn'],
            }
          : {
              type: Type.OBJECT,
              properties: {
                formattedTextAr: { type: Type.STRING },
              },
              required: ['formattedTextAr'],
            };

        let chunkFormatted: string | null = null;
        for (const modelName of activeModels) {
          try {
            const timeoutPromise = new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), 24000)
            );

            const response = await Promise.race([
              ai.models.generateContent({
                model: modelName,
                contents: prompt,
                config: {
                  ...getThinkingConfigForModel(modelName, true),
                  systemInstruction: SMART_TASHKEEL_SYSTEM_INSTRUCTION,
                  responseMimeType: 'application/json',
                  responseSchema,
                },
              }),
              timeoutPromise,
            ]);

            const rawJson = (response?.text ?? '').trim();
            const parsed = parseModelJsonSafe<{
              formattedTextAr?: string;
              descriptionEn?: string;
            }>(rawJson);
            if (!parsed) continue;
            if (parsed.formattedTextAr?.trim()) {
              chunkFormatted = formatAiSmartPartialTashkeel(
                chunk,
                parsed.formattedTextAr
              );
              if (isFirstChunk && parsed.descriptionEn?.trim()) {
                description = parsed.descriptionEn.trim();
              }
              anyAiChunkSucceeded = true;
              break;
            }
          } catch (modelErr) {
            const msg = modelErr instanceof Error ? modelErr.message : String(modelErr);
            if (/404|not found/i.test(msg)) {
              serverUnavailableGeminiModels.add(modelName);
            }
          }
        }

        formattedChunks.push(chunkFormatted ?? applySmartPartialTashkeel(chunk));
      }

      if (anyAiChunkSucceeded) {
        return res.json({
          formattedTextAr: sanitizeArabicTashkeel(formattedChunks.join('')),
          description:
            description ||
            'Reading passage formatted with Smart Partial Tashkeel for interactive word lookup.',
          source: 'gemini',
        });
      }
    } catch {
      // Fall through to deterministic Smart Partial Tashkeel formatter
    }
  }

  return res.json({
    formattedTextAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(cleanText)),
    description: 'Reading passage formatted with Smart Partial Tashkeel for interactive word lookup.',
    source: 'fallback',
  });
});

const serverTtsCache = new Map<string, { buffer: Buffer; contentType: string }>();
const serverTtsFallbackCache = new Map<
  string,
  { buffer: Buffer; contentType: string; expiresAt: number }
>();
const MAX_TTS_CACHE_ENTRIES = 500;
let geminiTtsCooldownUntil = 0;

function isGeminiQuotaError(message: string): boolean {
  return /429|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(message);
}

function extractQuotaCooldownMs(message: string): number {
  const secMatch = message.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (secMatch?.[1]) {
    const secs = Number(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(15 * 60 * 1000, Math.max(30 * 1000, secs * 1000));
    }
  }
  return 5 * 60 * 1000;
}

function setServerTtsCache(key: string, entry: { buffer: Buffer; contentType: string }) {
  if (serverTtsCache.size >= MAX_TTS_CACHE_ENTRIES) {
    const oldestKey = serverTtsCache.keys().next().value;
    if (oldestKey) serverTtsCache.delete(oldestKey);
  }
  serverTtsCache.set(key, entry);
}

function setServerTtsFallbackCache(key: string, entry: { buffer: Buffer; contentType: string }) {
  if (serverTtsFallbackCache.size >= 150) {
    const oldestKey = serverTtsFallbackCache.keys().next().value;
    if (oldestKey) serverTtsFallbackCache.delete(oldestKey);
  }
  serverTtsFallbackCache.set(key, {
    ...entry,
    expiresAt: Date.now() + 90_000,
  });
}

function splitTextForTts(text: string, maxChunkLen = 175): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChunkLen) return [normalized];

  const chunks: string[] = [];
  const words = normalized.split(' ');
  let current = '';

  for (const word of words) {
    if ((current ? `${current} ${word}` : word).length <= maxChunkLen) {
      current = current ? `${current} ${word}` : word;
    } else {
      if (current) chunks.push(current);
      if (word.length > maxChunkLen) {
        chunks.push(word.slice(0, maxChunkLen));
        current = '';
      } else {
        current = word;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.slice(0, 6);
}

function ensureWavBuffer(rawBuffer: Buffer, mimeType?: string): Buffer {
  if (rawBuffer.length >= 4 && rawBuffer.subarray(0, 4).toString('ascii') === 'RIFF') {
    return rawBuffer;
  }
  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + rawBuffer.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(rawBuffer.length, 40);
  return Buffer.concat([header, rawBuffer]);
}

const SUPABASE_TTS_CACHE_BUCKET = 'qalam-tts-cache';

interface ServerSupabaseStorageConfig {
  supabaseUrl: string;
  apiKey: string;
  hasServiceKey: boolean;
}

function getServerSupabaseStorageConfig(): {
  cfg: ServerSupabaseStorageConfig | null;
  debugReason?: 'missing-url' | 'missing-service-key';
} {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/storage\/v1$/i, '');
  if (!supabaseUrl) {
    return { cfg: null, debugReason: 'missing-url' };
  }
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
  const apiKey = serviceKey || anonKey;
  return {
    cfg: {
      supabaseUrl,
      apiKey,
      hasServiceKey: Boolean(serviceKey),
    },
    debugReason: apiKey ? undefined : 'missing-service-key',
  };
}

function sanitizeServerStorageObjectKey(objectPath: string): string {
  return objectPath
    .split('/')
    .map((segment) =>
      segment
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, '')
        .replace(/^\.+$/, '')
    )
    .filter(Boolean)
    .join('/');
}

function encodeServerStoragePath(objectPath: string): string {
  return sanitizeServerStorageObjectKey(objectPath)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function formatServerSupabaseErrorDetail(rawText: string): string {
  if (!rawText) return '';
  let candidate = rawText;
  try {
    const parsed = JSON.parse(rawText) as { error?: unknown; message?: unknown };
    const parts = [parsed.error, parsed.message]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim());
    if (parts.length > 0) candidate = parts[0];
  } catch {
    // Plain text error body
  }
  return candidate
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function isServerSupabaseNotFound(status: number, rawText: string): boolean {
  if (status === 404) return true;
  if (status === 400 && rawText) {
    if (/"statusCode"\s*:\s*"?404"?/i.test(rawText)) return true;
    if (/not[_\s-]*found|object not found/i.test(rawText)) return true;
  }
  return false;
}

function isServerSupabaseDuplicate(status: number, rawText: string): boolean {
  if (status === 409) return true;
  if (status === 400 && rawText) {
    if (/"statusCode"\s*:\s*"?409"?/i.test(rawText)) return true;
    if (/duplicate|already\s*exists|resource\s*already\s*exists/i.test(rawText)) return true;
  }
  return false;
}

function isServerSupabaseMimeError(rawText: string): boolean {
  return Boolean(rawText && /mime|content[-_\s]*type|invalid_mime_type|not supported/i.test(rawText));
}

function normalizeServerTtsUploadMime(rawContentType: string, safeKey: string): string {
  const base = (rawContentType || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/wav' || base === 'audio/mpeg' || base === 'audio/ogg') {
    return base;
  }
  if (base === 'audio/x-wav' || base === 'audio/wave') {
    return 'audio/wav';
  }
  if (safeKey.endsWith('.mp3')) return 'audio/mpeg';
  if (safeKey.endsWith('.ogg')) return 'audio/ogg';
  return 'audio/wav';
}

const SERVER_DEFAULT_TTS_STYLE_HINTS = new Set(
  [
    'Natural, effortless, fluent Modern Standard Arabic pronunciation of an eloquent native speaker at normal everyday tempo. Articulate every letter and harakah crisply with zero artificial slowdown, ending cleanly in pausal form.',
    'Fluent, expressive Modern Standard Arabic reading at the natural everyday speaking cadence of an eloquent native speaker—smooth, connected phrasing with accurate diacritics and zero artificial slowdown.',
    'Calm, deliberate, unhurried Modern Standard Arabic learner pronunciation. Articulate every letter cleanly from start to finish with zero clipping, honoring every Fatha, Kasra, Damma, Shaddah, and Sukun, and ending cleanly on the final consonant without adding trailing case vowels.',
    'Calm, warm, unhurried Modern Standard Arabic reading for beginners, articulating every word and visible diacritic clearly without rushing.',
    'Balanced, clear, fluid Modern Standard Arabic pronunciation at a comfortable everyday pace. Articulate every letter and visible diacritic cleanly, ending in pausal form with zero clipping.',
    'Smooth, warm, articulate Modern Standard Arabic reading at a balanced intermediate pace with natural phrasing and clear diacritics.',
  ].map((s) => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase())
);

function isServerBuiltInDefaultTtsStyle(rawStyle: string): boolean {
  if (!rawStyle) return true;
  if (/at normal tempo/i.test(rawStyle)) return true;
  return SERVER_DEFAULT_TTS_STYLE_HINTS.has(
    rawStyle.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()
  );
}

interface ServerTtsCacheDescriptor {
  l1Key: string;
  storagePath: string;
  hashHex: string;
}

async function buildServerTtsCacheDescriptor(params: {
  text: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  mode: 'word' | 'example' | 'sentence';
  pace: 'slow' | 'medium' | 'natural';
  speed?: string;
  model: string;
  voice: string;
  style?: string;
  format: string;
}): Promise<ServerTtsCacheDescriptor> {
  const normalizedText = params.text
    .normalize('NFC')
    .replace(/\u0640/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const normalizedStyle = (params.style || 'default')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  const normalizedSpeed = (params.speed || params.pace).trim().toLowerCase();
  const normalizedModel = params.model.trim().toLowerCase();
  const normalizedVoice = params.voice.trim().toLowerCase();
  const normalizedFormat =
    params.format.trim().toLowerCase().replace(/[^a-z0-9]/g, '') || 'wav';

  const canonical = JSON.stringify({
    v: 'v4',
    text: normalizedText,
    level: params.level,
    mode: params.mode,
    pace: params.pace,
    speed: normalizedSpeed,
    model: normalizedModel,
    voice: normalizedVoice,
    style: normalizedStyle,
    format: normalizedFormat,
  });

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const hashHex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return {
    l1Key: `tts::v4::${params.level}::${hashHex}.${normalizedFormat}`,
    storagePath: `tts/${hashHex}.${normalizedFormat}`,
    hashHex,
  };
}

interface ServerSupabaseReadResult {
  audio: { buffer: Buffer; contentType: string } | null;
  debugReason: string;
}

async function fetchServerStorageObject(
  url: string,
  headers: Record<string, string>,
  hasServiceKey: boolean
): Promise<ServerSupabaseReadResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2800);
  try {
    const resp = await fetch(url, { method: 'GET', headers, signal: controller.signal });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      if (isServerSupabaseNotFound(resp.status, errText)) {
        return { audio: null, debugReason: 'read-404' };
      }
      if ((resp.status === 401 || resp.status === 403) && !hasServiceKey) {
        return { audio: null, debugReason: `read-${resp.status}-no-service-key` };
      }
      if (resp.status === 400) {
        const detail = formatServerSupabaseErrorDetail(errText);
        return { audio: null, debugReason: detail ? `read-400:${detail}` : 'read-400' };
      }
      return { audio: null, debugReason: `read-${resp.status}` };
    }
    const arrayBuf = await resp.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    if (buffer.length <= 44) return { audio: null, debugReason: 'read-too-short' };
    const rawContentType = resp.headers.get('content-type') || '';
    const contentType = /^audio\//i.test(rawContentType) ? rawContentType : 'audio/wav';
    return { audio: { buffer, contentType }, debugReason: 'read-hit' };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { audio: null, debugReason: 'read-timeout' };
    }
    return { audio: null, debugReason: 'read-error' };
  } finally {
    clearTimeout(timer);
  }
}

async function readServerTtsFromSupabaseStorage(
  cfg: ServerSupabaseStorageConfig | null,
  candidatePaths: string[]
): Promise<ServerSupabaseReadResult> {
  if (!cfg || !cfg.supabaseUrl) return { audio: null, debugReason: 'missing-url' };

  const uniquePaths = Array.from(
    new Set(candidatePaths.map((p) => sanitizeServerStorageObjectKey(p)).filter(Boolean))
  );
  if (uniquePaths.length === 0) return { audio: null, debugReason: 'missing-object-path' };

  let primaryFailure = 'read-404';
  for (let i = 0; i < uniquePaths.length; i += 1) {
    const safeKey = uniquePaths[i];
    const encodedPath = encodeServerStoragePath(safeKey);
    const publicUrl = `${cfg.supabaseUrl}/storage/v1/object/public/${SUPABASE_TTS_CACHE_BUCKET}/${encodedPath}`;
    const publicRes = await fetchServerStorageObject(publicUrl, {}, cfg.hasServiceKey);
    if (publicRes.audio) {
      return publicRes;
    }

    let lastFailure = publicRes.debugReason;
    if (cfg.apiKey && (cfg.hasServiceKey || publicRes.debugReason !== 'read-404')) {
      const authUrl = `${cfg.supabaseUrl}/storage/v1/object/${SUPABASE_TTS_CACHE_BUCKET}/${encodedPath}`;
      const authRes = await fetchServerStorageObject(
        authUrl,
        {
          apikey: cfg.apiKey,
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        cfg.hasServiceKey
      );
      if (authRes.audio) {
        return authRes;
      }
      lastFailure = authRes.debugReason;
    }

    if (i === 0) {
      primaryFailure = lastFailure;
    } else if (primaryFailure === 'read-404' && lastFailure !== 'read-404') {
      primaryFailure = lastFailure;
    }

    if (
      lastFailure.startsWith('read-401') ||
      lastFailure.startsWith('read-403') ||
      lastFailure === 'read-timeout'
    ) {
      return { audio: null, debugReason: lastFailure };
    }
  }

  return { audio: null, debugReason: primaryFailure };
}

async function uploadServerTtsToSupabaseStorage(
  cfg: ServerSupabaseStorageConfig | null,
  missingReason: string | undefined,
  objectPath: string,
  buffer: Buffer,
  contentType: string
): Promise<string> {
  if (!cfg || !cfg.supabaseUrl) return missingReason || 'missing-url';
  if (!cfg.apiKey) return missingReason || 'missing-service-key';
  const safeKey = sanitizeServerStorageObjectKey(objectPath);
  if (!safeKey) return 'missing-object-path';
  if (buffer.length <= 44) return 'audio-too-short';

  const encodedPath = encodeServerStoragePath(safeKey);
  const uploadUrl = `${cfg.supabaseUrl}/storage/v1/object/${SUPABASE_TTS_CACHE_BUCKET}/${encodedPath}`;
  const bodyBytes = new Uint8Array(buffer.byteLength);
  bodyBytes.set(buffer);
  const normalizedMime = normalizeServerTtsUploadMime(contentType, safeKey);

  const attemptUpload = async (
    method: 'POST' | 'PUT',
    mime: string
  ): Promise<{ ok: boolean; status: number; errText: string; timedOut?: boolean }> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const resp = await fetch(uploadUrl, {
        method,
        headers: {
          apikey: cfg.apiKey,
          Authorization: `Bearer ${cfg.apiKey}`,
          'Content-Type': mime,
          'x-upsert': 'true',
          'cache-control': '31536000',
        },
        body: bodyBytes,
        signal: controller.signal,
      });
      if (resp.ok) return { ok: true, status: resp.status, errText: '' };
      const errText = await resp.text().catch(() => '');
      return { ok: false, status: resp.status, errText };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { ok: false, status: 0, errText: '', timedOut: true };
      }
      return { ok: false, status: -1, errText: '' };
    } finally {
      clearTimeout(timer);
    }
  };

  let res = await attemptUpload('POST', normalizedMime);
  if (res.ok) return 'ok';
  if (res.timedOut) return 'upload-timeout';
  if (res.status === -1) return 'upload-error';
  if ((res.status === 401 || res.status === 403) && !cfg.hasServiceKey) {
    return `upload-${res.status}-no-service-key`;
  }

  if (res.status === 409 || res.status === 400) {
    const wasDuplicate = isServerSupabaseDuplicate(res.status, res.errText);
    const wasMimeError = isServerSupabaseMimeError(res.errText);

    if (wasDuplicate) {
      const putRes = await attemptUpload('PUT', normalizedMime);
      if (putRes.ok || isServerSupabaseDuplicate(putRes.status, putRes.errText)) {
        return 'ok';
      }
      res = putRes;
    } else if (wasMimeError) {
      const fallbackMimes =
        normalizedMime === 'audio/wav'
          ? ['audio/x-wav', 'application/octet-stream']
          : ['application/octet-stream'];
      for (const altMime of fallbackMimes) {
        const mimeRes = await attemptUpload('POST', altMime);
        if (mimeRes.ok || isServerSupabaseDuplicate(mimeRes.status, mimeRes.errText)) {
          return 'ok';
        }
        res = mimeRes;
        if (res.timedOut || res.status === -1 || res.status === 401 || res.status === 403) {
          break;
        }
      }
    } else {
      const putRes = await attemptUpload('PUT', normalizedMime);
      if (putRes.ok || isServerSupabaseDuplicate(putRes.status, putRes.errText)) {
        return 'ok';
      }
      res = putRes;
    }
  }

  if (res.timedOut) return 'upload-timeout';
  if (res.status === -1) return 'upload-error';
  if ((res.status === 401 || res.status === 403) && !cfg.hasServiceKey) {
    return `upload-${res.status}-no-service-key`;
  }
  if (res.status === 400) {
    const detail = formatServerSupabaseErrorDetail(res.errText);
    return detail ? `upload-400:${detail}` : 'upload-400';
  }
  return `upload-${res.status}`;
}

const handleTtsRequest = async (req: any, res: any) => {
  const bodyObj = req.body && typeof req.body === 'object' ? req.body : {};
  const sourceObj = req.method === 'POST' ? { ...req.query, ...bodyObj } : req.query;
  const rawQuery = typeof sourceObj.q === 'string' ? sourceObj.q : '';
  const mode =
    sourceObj.mode === 'word' || sourceObj.mode === 'example'
      ? sourceObj.mode
      : 'sentence';
  const pace =
    sourceObj.pace === 'natural' || sourceObj.pace === 'slow'
      ? sourceObj.pace
      : 'medium';
  const level: 'beginner' | 'intermediate' | 'advanced' =
    sourceObj.level === 'beginner' ||
    sourceObj.level === 'intermediate' ||
    sourceObj.level === 'advanced'
      ? sourceObj.level
      : pace === 'slow'
        ? 'beginner'
        : pace === 'natural'
          ? 'advanced'
          : 'intermediate';
  const rawRate =
    typeof sourceObj.rate === 'number' && Number.isFinite(sourceObj.rate)
      ? String(Number(sourceObj.rate.toFixed(2)))
      : typeof sourceObj.rate === 'string' && sourceObj.rate.trim()
        ? sourceObj.rate.trim().slice(0, 12)
        : pace;
  const rawFormat =
    typeof sourceObj.format === 'string' && sourceObj.format.trim()
      ? sourceObj.format.trim().toLowerCase()
      : 'wav';
  const audioFormat = rawFormat === 'mp3' || rawFormat === 'ogg' ? rawFormat : 'wav';
  const ttsPrimaryModel = 'gemini-3.8-flash-lite-tts';
  const ttsVoice = 'Kore';

  const rawStyle = typeof sourceObj.style === 'string' ? sourceObj.style.trim() : '';
  const hasExplicitCustomStyle =
    Boolean(rawStyle) && !isServerBuiltInDefaultTtsStyle(rawStyle);
  const styleHint = hasExplicitCustomStyle
    ? rawStyle.slice(0, 260)
    : pace === 'natural'
      ? mode === 'word'
        ? 'Natural, effortless, fluent Modern Standard Arabic pronunciation of an eloquent native speaker at normal everyday tempo. Articulate every letter and harakah crisply with zero artificial slowdown, ending cleanly in pausal form.'
        : 'Fluent, expressive Modern Standard Arabic reading at the natural everyday speaking cadence of an eloquent native speaker—smooth, connected phrasing with accurate diacritics and zero artificial slowdown.'
      : pace === 'slow'
        ? mode === 'word'
          ? 'Calm, deliberate, unhurried Modern Standard Arabic learner pronunciation. Articulate every letter cleanly from start to finish with zero clipping, honoring every Fatha, Kasra, Damma, Shaddah, and Sukun, and ending cleanly on the final consonant without adding trailing case vowels.'
          : 'Calm, warm, unhurried Modern Standard Arabic reading for beginners, articulating every word and visible diacritic clearly without rushing.'
        : mode === 'word'
          ? 'Balanced, clear, fluid Modern Standard Arabic pronunciation at a comfortable everyday pace. Articulate every letter and visible diacritic cleanly, ending in pausal form with zero clipping.'
          : 'Smooth, warm, articulate Modern Standard Arabic reading at a balanced intermediate pace with natural phrasing and clear diacritics.';

  const preparedQuery =
    mode === 'word' && !/[\u064B-\u065F\u0670]/.test(rawQuery)
      ? applySmartPartialTashkeel(rawQuery)
      : rawQuery;

  const cleanText =
    mode === 'word'
      ? stripFinalIrabForSpeech(preparedQuery).slice(0, 220)
      : sanitizeArabicForSpeech(rawQuery).slice(0, 900);

  if (!cleanText) {
    return res.status(400).json({ error: 'Arabic text is required for TTS.' });
  }

  const cacheDescriptor = await buildServerTtsCacheDescriptor({
    text: cleanText,
    level,
    mode,
    pace,
    speed: rawRate,
    model: ttsPrimaryModel,
    voice: ttsVoice,
    style: hasExplicitCustomStyle ? styleHint : 'default',
    format: audioFormat,
  });
  const cacheKey = cacheDescriptor.l1Key;
  const storageObjectPath = cacheDescriptor.storagePath;

  const storageCandidatePaths: string[] = [
    storageObjectPath,
    `tts/${level}/${cacheDescriptor.hashHex}.${audioFormat}`,
  ];
  if (rawStyle && !hasExplicitCustomStyle && !/at normal tempo/i.test(rawStyle)) {
    const legacyStyleDescriptor = await buildServerTtsCacheDescriptor({
      text: cleanText,
      level,
      mode,
      pace,
      speed: rawRate,
      model: ttsPrimaryModel,
      voice: ttsVoice,
      style: rawStyle.slice(0, 260),
      format: audioFormat,
    });
    storageCandidatePaths.push(
      legacyStyleDescriptor.storagePath,
      `tts/${level}/${legacyStyleDescriptor.hashHex}.${audioFormat}`
    );
  }

  // 1. Always read from Supabase Storage (`qalam-tts-cache`) FIRST before cooldown or Gemini
  const { cfg: supabaseStorageCfg, debugReason: storageConfigMissingReason } =
    getServerSupabaseStorageConfig();
  let storageReadDebug: string = storageConfigMissingReason || 'missing-url';
  if (supabaseStorageCfg) {
    try {
      const storageLookup = await readServerTtsFromSupabaseStorage(
        supabaseStorageCfg,
        storageCandidatePaths
      );
      storageReadDebug = storageLookup.debugReason;
      if (storageLookup.audio) {
        setServerTtsCache(cacheKey, storageLookup.audio);
        res.setHeader('Content-Type', storageLookup.audio.contentType);
        res.setHeader('X-Qalam-Tts-Source', 'gemini');
        res.setHeader('X-TTS-Cache', 'HIT');
        res.setHeader('X-Qalam-Cache-Debug', 'read-hit');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(storageLookup.audio.buffer);
      }
      if (storageReadDebug === 'read-404' && hasExplicitCustomStyle && rawStyle.length > 0) {
        storageReadDebug = 'key-mismatch';
      }
    } catch {
      storageReadDebug = 'read-error';
      // Silently proceed to memory cache / Gemini TTS generation if Storage lookup fails
    }
  }

  // 2. Check L1 server memory cache before cooldown or Gemini
  const cachedAudio = serverTtsCache.get(cacheKey);
  if (cachedAudio) {
    res.setHeader('Content-Type', cachedAudio.contentType);
    res.setHeader('X-Qalam-Tts-Source', 'gemini');
    res.setHeader('X-TTS-Cache', 'HIT');
    res.setHeader('X-Qalam-Cache-Debug', 'memory-hit');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(cachedAudio.buffer);
  }

  // Primary: expressive neural Gemini TTS (v1beta interactions) when key & quota are available
  const apiKey = getConfiguredApiKey();
  let fallbackReason = !apiKey
    ? 'missing_key'
    : Date.now() < geminiTtsCooldownUntil
      ? 'cooldown'
      : cleanText.length > 900
        ? 'text_too_long'
        : 'none';
  const canAttemptGeminiTts =
    Boolean(apiKey) && Date.now() >= geminiTtsCooldownUntil && cleanText.length <= 900;

  if (canAttemptGeminiTts && apiKey) {
    const audioAi = createServerTtsGeminiClient(apiKey);
    const primaryTimeoutMs =
      mode === 'word' ? 7500 : cleanText.length > 420 ? 15000 : 10500;
    const secondaryTimeoutMs =
      mode === 'word' ? 6500 : cleanText.length > 420 ? 12000 : 8500;

    const interactionAttempts: Array<{ model: string; withMetadata: boolean; timeoutMs: number }> = [
      { model: 'gemini-3.8-flash-lite-tts', withMetadata: true, timeoutMs: primaryTimeoutMs },
      { model: 'gemini-3.8-flash-lite-tts', withMetadata: false, timeoutMs: secondaryTimeoutMs },
      { model: 'gemini-3.8-flash-tts', withMetadata: true, timeoutMs: secondaryTimeoutMs },
    ];

    let skipPlainMetadataRetry = false;
    for (const attempt of interactionAttempts) {
      if (!attempt.withMetadata && skipPlainMetadataRetry) {
        continue;
      }
      try {
        const inputPayload = attempt.withMetadata
          ? [
              {
                type: 'text' as const,
                text: cleanText,
                annotations: [
                  {
                    type: 'speech_metadata' as const,
                    style: styleHint,
                  },
                ],
              },
            ]
          : pace === 'natural'
            ? mode === 'word'
              ? `Pronounce ONLY this Arabic word or short phrase at a natural, fluent everyday Modern Standard Arabic native speaker pace with no artificial slowdown, articulating every harakah and pausal ending crisply: ${cleanText}`
              : `Read this Arabic text fluently at the natural everyday speaking cadence of an eloquent native speaker, smoothly connecting phrases without artificial slowdown: ${cleanText}`
            : pace === 'slow'
              ? mode === 'word'
                ? `Pronounce ONLY this Arabic word or short phrase calmly at an unhurried, deliberate beginner learner pace. Enunciate the opening letter, every internal harakah (Fatha, Kasra, Damma, Shaddah, Sukun), and the final consonant cleanly in pausal form with zero clipping: ${cleanText}`
                : `Read this Arabic text calmly at an unhurried, crystal-clear beginner pace, giving each word clear articulation and natural pauses: ${cleanText}`
              : mode === 'word'
                ? `Pronounce ONLY this Arabic word or short phrase at a balanced, fluid Modern Standard Arabic pace, articulating every harakah and the pausal ending cleanly with zero clipping: ${cleanText}`
                : `Read this Arabic text smoothly at a balanced intermediate pace, respecting every visible diacritic and natural phrasing: ${cleanText}`;

        const ttsTimeout = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('TTS_TIMEOUT')), attempt.timeoutMs)
        );

        const interaction = await Promise.race([
          audioAi.interactions.create({
            model: attempt.model,
            input: inputPayload,
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [{ voice: 'Kore' }],
            },
            store: false,
          }),
          ttsTimeout,
        ]);

        const outputAudio = interaction.output_audio;
        if (outputAudio?.data) {
          const rawBuffer = Buffer.from(outputAudio.data, 'base64');
          const wavBuffer = ensureWavBuffer(rawBuffer, outputAudio.mime_type);
          if (wavBuffer.length > 44) {
            setServerTtsCache(cacheKey, { buffer: wavBuffer, contentType: 'audio/wav' });
            const cacheDebug = await uploadServerTtsToSupabaseStorage(
              supabaseStorageCfg,
              storageConfigMissingReason,
              storageObjectPath,
              wavBuffer,
              'audio/wav'
            );
            res.setHeader('Content-Type', 'audio/wav');
            res.setHeader('X-Qalam-Tts-Source', 'gemini');
            res.setHeader('X-Qalam-Tts-Model', attempt.model);
            res.setHeader('X-TTS-Cache', 'MISS');
            res.setHeader('X-Qalam-Cache-Debug', cacheDebug);
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.send(wavBuffer);
          }
        }
        fallbackReason = 'empty_interaction_audio';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/401|403|UNAUTHENTICATED|API_KEY_SERVICE_BLOCKED|API keys are not supported/i.test(msg)) {
          geminiTtsCooldownUntil = Date.now() + 5 * 60 * 1000;
          fallbackReason = /401/.test(msg) ? 'auth_401' : 'auth_403';
          console.info(
            '[TTS Server] Gemini TTS auth/permission restricted temporarily; using fallback stream.'
          );
          break;
        }
        if (isGeminiQuotaError(msg)) {
          const cooldownMs = extractQuotaCooldownMs(msg);
          geminiTtsCooldownUntil = Date.now() + cooldownMs;
          fallbackReason = 'quota_429';
          console.info(
            `[TTS Server] Gemini TTS quota reached; using fallback stream for ${Math.round(cooldownMs / 1000)}s.`
          );
          break;
        }
        if (/TTS_TIMEOUT|500|502|503|UNAVAILABLE/i.test(msg)) {
          skipPlainMetadataRetry = true;
        }
        fallbackReason = /TTS_TIMEOUT/i.test(msg) ? 'timeout' : 'interactions_error';
        console.info(`[TTS Server] Retry/fallback after ${attempt.model} interactions error:`, msg);
      }
    }

    // Secondary Neural Fallback: gemini-2.5-flash-preview-tts via generateContent
    if (fallbackReason !== 'auth_401' && fallbackReason !== 'auth_403' && fallbackReason !== 'quota_429') {
      try {
        const promptText =
          pace === 'natural'
            ? mode === 'word'
              ? `Pronounce ONLY this Arabic word or short phrase at a natural, fluent everyday Modern Standard Arabic native speaker pace with no artificial slowdown, articulating every harakah and pausal ending crisply: ${cleanText}`
              : `Read this Arabic text fluently at the natural everyday speaking cadence of an eloquent native speaker, smoothly connecting phrases without artificial slowdown: ${cleanText}`
            : pace === 'slow'
              ? mode === 'word'
                ? `Pronounce ONLY this Arabic word or short phrase calmly at an unhurried, deliberate beginner learner pace. Enunciate the opening letter, every internal harakah (Fatha, Kasra, Damma, Shaddah, Sukun), and the final consonant cleanly in pausal form with zero clipping: ${cleanText}`
                : `Read this Arabic text calmly at an unhurried, crystal-clear beginner pace, giving each word clear articulation and natural pauses: ${cleanText}`
              : mode === 'word'
                ? `Pronounce ONLY this Arabic word or short phrase at a balanced, fluid Modern Standard Arabic pace, articulating every harakah and the pausal ending cleanly with zero clipping: ${cleanText}`
                : `Read this Arabic text smoothly at a balanced intermediate pace, respecting every visible diacritic and natural phrasing: ${cleanText}`;

        const ttsTimeout = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('TTS_TIMEOUT')), secondaryTimeoutMs)
        );

        const response = await Promise.race([
          audioAi.models.generateContent({
            model: 'gemini-2.5-flash-preview-tts',
            contents: [{ role: 'user', parts: [{ text: promptText }] }],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
            },
          }),
          ttsTimeout,
        ]);

        const inlineAudio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        const base64Audio = inlineAudio?.data;
        if (base64Audio) {
          const rawBuffer = Buffer.from(base64Audio, 'base64');
          const wavBuffer = ensureWavBuffer(rawBuffer, inlineAudio?.mimeType);
          if (wavBuffer.length > 44) {
            setServerTtsCache(cacheKey, { buffer: wavBuffer, contentType: 'audio/wav' });
            const cacheDebug = await uploadServerTtsToSupabaseStorage(
              supabaseStorageCfg,
              storageConfigMissingReason,
              storageObjectPath,
              wavBuffer,
              'audio/wav'
            );
            res.setHeader('Content-Type', 'audio/wav');
            res.setHeader('X-Qalam-Tts-Source', 'gemini');
            res.setHeader('X-Qalam-Tts-Model', 'gemini-2.5-flash-preview-tts');
            res.setHeader('X-TTS-Cache', 'MISS');
            res.setHeader('X-Qalam-Cache-Debug', cacheDebug);
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.send(wavBuffer);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (isGeminiQuotaError(msg)) {
          geminiTtsCooldownUntil = Date.now() + extractQuotaCooldownMs(msg);
          fallbackReason = 'quota_429';
        }
      }
    }
  }

  const fallbackCacheDebug =
    fallbackReason === 'quota_429'
      ? `${storageReadDebug};quota_429`
      : fallbackReason === 'cooldown'
        ? `${storageReadDebug};cooldown`
        : `${storageReadDebug};skipped-fallback`;

  const cachedFallback = serverTtsFallbackCache.get(cacheKey);
  if (cachedFallback && cachedFallback.expiresAt > Date.now()) {
    res.setHeader('Content-Type', cachedFallback.contentType);
    res.setHeader('X-Qalam-Tts-Source', 'fallback');
    res.setHeader('X-Qalam-Tts-Fallback-Reason', fallbackReason);
    res.setHeader('X-Qalam-Cache-Debug', fallbackCacheDebug);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(cachedFallback.buffer);
  }

  try {
    const chunks = splitTextForTts(cleanText);
    const buffers: Buffer[] = [];

    for (const chunk of chunks) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=ar&client=tw-ob`;
      const upstream = await fetch(ttsUrl, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        },
      });
      clearTimeout(timer);

      if (!upstream.ok) {
        throw new Error(`TTS upstream error: ${upstream.status}`);
      }

      const arrayBuf = await upstream.arrayBuffer();
      buffers.push(Buffer.from(arrayBuf));
    }

    const merged = Buffer.concat(buffers);
    if (merged.length === 0) {
      throw new Error('Empty TTS audio response.');
    }

    // Store fallback only in short-lived TTL cache so genuine Gemini WAV replaces it cleanly on recovery
    setServerTtsFallbackCache(cacheKey, { buffer: merged, contentType: 'audio/mpeg' });

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('X-Qalam-Tts-Source', 'fallback');
    res.setHeader('X-Qalam-Tts-Fallback-Reason', fallbackReason);
    res.setHeader('X-Qalam-Cache-Debug', fallbackCacheDebug);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(merged);
  } catch (err) {
    console.error(
      '[TTS Server] Upstream Google TTS failed:',
      err instanceof Error ? err.message : err
    );
    return res.status(502).json({
      error: 'Arabic TTS audio stream is currently unavailable.',
    });
  }
};

app.get('/api/tts', handleTtsRequest);
app.post('/api/tts', handleTtsRequest);

// AI-Generated Vocabulary Retention & Comprehension Exam
app.post('/api/exams/generate', async (req, res) => {
  const { level, focus, count, words } = req.body as {
    level?: string;
    focus?: string;
    count?: number;
    words?: Array<{
      id?: string;
      wordWithTashkeel?: string;
      englishMeaning?: string;
      partOfSpeech?: string;
      exampleAr?: string;
      exampleEn?: string;
    }>;
  };

  const targetLevel = normalizeProficiencyLevel(level);
  const questionCount = Math.max(3, Math.min(10, Number(count) || 5));
  const cleanWords = Array.isArray(words)
    ? words
        .filter((w) => w.wordWithTashkeel?.trim() && w.englishMeaning?.trim())
        .slice(0, 14)
    : [];

  const levelLabels: Record<ProficiencyLevel, { en: string; ar: string }> = {
    beginner: { en: 'Beginner', ar: 'المبتدئ' },
    intermediate: { en: 'Intermediate', ar: 'المتوسط' },
    advanced: { en: 'Advanced', ar: 'المتقدم' },
  };

  const buildFallbackExam = (notice?: string): GeneratedExam => {
    const fallbackPool =
      cleanWords.length > 0
        ? cleanWords
        : [
            {
              id: 'lex-qahwa',
              wordWithTashkeel: 'القَهْوَةُ',
              englishMeaning: 'the coffee',
              partOfSpeech: 'Noun',
              exampleAr: 'شَرِبْتُ القَهْوَةَ فِي الصَّبَاحِ البَاكِرِ.',
              exampleEn: 'I drank coffee early in the morning.',
            },
            {
              id: 'lex-hikma',
              wordWithTashkeel: 'الحِكْمَةُ',
              englishMeaning: 'wisdom',
              partOfSpeech: 'Noun',
              exampleAr: 'تَأْتِي الحِكْمَةُ مِنَ التَّجْرِبَةِ وَالتَّأَمُّلِ.',
              exampleEn: 'Wisdom comes from experience and reflection.',
            },
            {
              id: 'lex-kitab',
              wordWithTashkeel: 'الكِتَابُ',
              englishMeaning: 'the book',
              partOfSpeech: 'Noun',
              exampleAr: 'قَرَأْتُ الكِتَابَ الجَدِيدَ فِي المَكْتَبَةِ.',
              exampleEn: 'I read the new book in the library.',
            },
          ];

    const distractorMeanings = [
      'the morning journey',
      'quiet conversation',
      'deep reflection',
      'the ancient market',
      'warm hospitality',
      'knowledge and study',
    ];

    const questions = Array.from({ length: Math.min(questionCount, Math.max(3, fallbackPool.length)) }).map(
      (_, idx) => {
        const target = fallbackPool[idx % fallbackPool.length];
        const wordAr = applySmartPartialTashkeel(target.wordWithTashkeel || 'الكَلِمَةُ');
        const meaning = target.englishMeaning || 'meaning';
        const isFillBlank = idx % 2 === 1 && target.exampleAr;

        if (isFillBlank && target.exampleAr) {
          const strippedTarget = stripTashkeel(wordAr);
          const blankSentence = target.exampleAr
            .split(/\s+/)
            .map((tok) => (stripTashkeel(tok).includes(strippedTarget) ? '______' : tok))
            .join(' ');
          const otherWords = fallbackPool
            .filter((w) => w.wordWithTashkeel !== target.wordWithTashkeel)
            .map((w) => applySmartPartialTashkeel(w.wordWithTashkeel || ''));
          const padArabic = ['المَكْتَبَةُ', 'الصَّبَاحُ', 'التَّعَلُّمُ', 'الرِّحْلَةُ'];
          const distractors = [...new Set([...otherWords, ...padArabic])]
            .filter((w) => stripTashkeel(w) !== strippedTarget)
            .slice(0, 3);
          const rawOptions = [wordAr, ...distractors];
          const correctIndex = idx % rawOptions.length;
          const rotated = [...rawOptions];
          [rotated[0], rotated[correctIndex]] = [rotated[correctIndex], rotated[0]];

          return {
            id: `exam-q-${idx + 1}`,
            type: 'fill_blank' as const,
            targetCardId: target.id,
            targetWordAr: wordAr,
            promptAr: 'اختر الكلمة المناسبة لإكمال الجملة:',
            promptEn: 'Choose the word that best completes the Arabic sentence:',
            contextSentenceAr: applySmartPartialTashkeel(
              blankSentence.includes('______') ? blankSentence : `${target.exampleAr} (______ )`
            ),
            options: rotated,
            correctIndex,
            explanationEn: `"${wordAr}" means "${meaning}" and fits the sentence context.`,
            explanationAr: `الكلمة الصّحيحة هي «${wordAr}» ومعناها (${meaning}).`,
          };
        }

        const otherMeanings = fallbackPool
          .filter((w) => w.englishMeaning !== meaning)
          .map((w) => w.englishMeaning || '');
        const distractors = [...new Set([...otherMeanings, ...distractorMeanings])]
          .filter((m) => m && m.toLowerCase() !== meaning.toLowerCase())
          .slice(0, 3);
        const rawOptions = [meaning, ...distractors];
        const correctIndex = idx % rawOptions.length;
        const rotated = [...rawOptions];
        [rotated[0], rotated[correctIndex]] = [rotated[correctIndex], rotated[0]];

        return {
          id: `exam-q-${idx + 1}`,
          type: 'meaning' as const,
          targetCardId: target.id,
          targetWordAr: wordAr,
          promptAr: `ما المَعْنَى الصَّحِيحُ لِكَلِمَةِ «${wordAr}»؟`,
          promptEn: `What is the accurate meaning of "${wordAr}"?`,
          contextSentenceAr: target.exampleAr
            ? applySmartPartialTashkeel(target.exampleAr)
            : undefined,
          options: rotated,
          correctIndex,
          explanationEn: `"${wordAr}" (${target.partOfSpeech || 'Arabic vocabulary'}) translates to "${meaning}".`,
          explanationAr: `تُترجم كلمة «${wordAr}» إلى "${meaning}".`,
        };
      }
    );

    return {
      titleEn: `${levelLabels[targetLevel].en} Vocabulary Exam`,
      titleAr: `امتحانُ المفرداتِ — المستوى ${levelLabels[targetLevel].ar}`,
      level: targetLevel,
      questions,
      source: 'fallback',
      notice,
    };
  };

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return res.json(buildFallbackExam('Using offline exam generator from your saved deck.'));
  }

  try {
    const wordsSummary =
      cleanWords.length > 0
        ? cleanWords
            .map(
              (w, i) =>
                `${i + 1}. "${w.wordWithTashkeel}" (${w.partOfSpeech || 'word'}) = "${w.englishMeaning}"${w.exampleAr ? ` | example: ${w.exampleAr}` : ''}`
            )
            .join('\n')
        : 'No custom saved cards yet; generate essential level-appropriate Modern Standard Arabic words.';

    const prompt = `Create a ${questionCount}-question Arabic vocabulary & contextual comprehension exam for a ${targetLevel} (${levelLabels[targetLevel].ar}) learner.
Focus mode: ${focus || 'saved_vocabulary'}

Learner's Saved Vocabulary Words:
${wordsSummary}

Requirements:
- Prioritize testing the learner's saved Arabic words listed above.
- Mix question types: "meaning" (identify the exact English meaning from context), "fill_blank" (complete an Arabic sentence with ______ using the right Arabic word from 4 choices), and "usage" (choose the best Arabic sentence or contextual nuance).
- CRITICAL FOR "usage" QUESTIONS: When options are Arabic sentences, NEVER repeat or reveal the correct answer sentence inside promptAr or contextSentenceAr! For "usage", set promptAr to a short neutral prompt like "اختر الجملة العربية الأصحَّ استخداماً لكلمة «...»:" and set contextSentenceAr to "".
- Use Smart Partial Tashkeel (التشكيل الجزئي الذكي) on all Arabic prompts, sentences, and Arabic options.
- Always provide exactly 4 distinct options per question and accurate correctIndex (0..3).
- Provide concise bilingual feedback (explanationEn and explanationAr).`;

    const sdkResult = await runServerGeminiTextJson<{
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
      apiKey,
      contents: prompt,
      systemInstruction:
        'You are an Arabic assessment designer creating crisp, pedagogical, textbook-quality Modern Standard Arabic exams.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titleEn: { type: Type.STRING },
          titleAr: { type: Type.STRING },
          questions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: { type: Type.STRING },
                targetWordAr: { type: Type.STRING },
                promptAr: { type: Type.STRING },
                promptEn: { type: Type.STRING },
                contextSentenceAr: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                correctIndex: { type: Type.INTEGER },
                explanationEn: { type: Type.STRING },
                explanationAr: { type: Type.STRING },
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
      preferredModels: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-2.5-flash-lite'],
      timeoutMs: 14000,
      preferMinimalThinking: true,
    });

    const parsed = sdkResult.data;
    if (!parsed || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      throw new Error('Invalid exam schema returned.');
    }

    const sanitizedQuestions = parsed.questions.slice(0, questionCount).map((q, idx) => {
      const normalizedTarget = normalizeArabicWord(q.targetWordAr || '');
      const matchedCard = cleanWords.find(
        (w) => normalizeArabicWord(w.wordWithTashkeel || '') === normalizedTarget
      );
      const qType: 'meaning' | 'fill_blank' | 'usage' =
        q.type === 'fill_blank' || q.type === 'usage' ? q.type : 'meaning';
      const opts = Array.isArray(q.options) && q.options.length >= 2 ? q.options.slice(0, 4) : ['Option A', 'Option B', 'Option C', 'Option D'];
      const safeIdx =
        typeof q.correctIndex === 'number' && q.correctIndex >= 0 && q.correctIndex < opts.length
          ? q.correctIndex
          : 0;

      const sanitizedOpts = opts.map((o) =>
        /[\u0600-\u06FF]/.test(o) ? applySmartPartialTashkeel(o) : o
      );
      const normalizedOpts = sanitizedOpts.map((o) => normalizeArabicWord(o));
      let safePromptAr = applySmartPartialTashkeel(q.promptAr || '');
      let safeContextAr = q.contextSentenceAr
        ? applySmartPartialTashkeel(q.contextSentenceAr)
        : undefined;

      if (qType === 'usage') {
        safeContextAr = undefined;
        const promptNorm = normalizeArabicWord(safePromptAr);
        const leaksOption = normalizedOpts.some(
          (optNorm) => optNorm.length >= 8 && promptNorm.includes(optNorm)
        );
        if (!safePromptAr.trim() || leaksOption) {
          const wordLabel = q.targetWordAr
            ? ` «${applySmartPartialTashkeel(q.targetWordAr)}»`
            : '';
          safePromptAr = `اختر الجملة العربية الأصحَّ استخداماً${wordLabel}:`;
        }
      }

      return {
        id: `ai-exam-q-${idx + 1}`,
        type: qType,
        targetCardId: matchedCard?.id,
        targetWordAr: applySmartPartialTashkeel(q.targetWordAr || ''),
        promptAr: safePromptAr,
        promptEn: q.promptEn || 'Select the best answer:',
        contextSentenceAr: safeContextAr,
        options: sanitizedOpts,
        correctIndex: safeIdx,
        explanationEn: q.explanationEn || 'Review this word in context.',
        explanationAr: applySmartPartialTashkeel(q.explanationAr || ''),
      };
    });

    return res.json({
      titleEn: parsed.titleEn || `${levelLabels[targetLevel].en} Vocabulary Exam`,
      titleAr: applySmartPartialTashkeel(
        parsed.titleAr || `امتحانُ المفرداتِ — المستوى ${levelLabels[targetLevel].ar}`
      ),
      level: targetLevel,
      questions: sanitizedQuestions,
      source: 'gemini',
    } satisfies GeneratedExam);
  } catch (err) {
    console.warn(
      '[Exams API] Falling back to local exam generator:',
      err instanceof Error ? err.message : err
    );
    return res.json(buildFallbackExam('Generated using local vocabulary exam builder.'));
  }
});

// AI-Generated Real-Life Arabic Conversation Scenarios & Practice Sentences
app.post('/api/conversation/generate', async (req, res) => {
  const { level, scenarioId, customTopic, words } = req.body as {
    level?: string;
    scenarioId?: string;
    customTopic?: string;
    words?: Array<{
      wordWithTashkeel?: string;
      englishMeaning?: string;
    }>;
  };

  const targetLevel = normalizeProficiencyLevel(level);
  const cleanWords = Array.isArray(words)
    ? words
        .filter((w) => w.wordWithTashkeel?.trim() && w.englishMeaning?.trim())
        .slice(0, 8)
    : [];
  const chosenScenario = customTopic?.trim() || scenarioId?.trim() || 'cafe';

  const buildFallbackConversation = (notice?: string): GeneratedConversation => {
    const usedList = cleanWords.map((w) => applySmartPartialTashkeel(w.wordWithTashkeel || ''));
    const spotlightOne = usedList[0] || 'القَهْوَةُ';
    const spotlightTwo = usedList[1] || 'السَّعَادَةُ';
    const topicTitleMap: Record<string, { ar: string; en: string }> = {
      cafe: { ar: 'حِوَارٌ فِي المَقْهَى الهَادِئِ', en: 'At a Neighborhood Café' },
      market: { ar: 'فِي السُّوقِ التَّقْلِيدِيِّ', en: 'At the Local Market' },
      travel: { ar: 'فِي المَطَارِ وَالسَّفَرِ', en: 'Travel & Airport' },
      work: { ar: 'فِي بِيئَةِ العَمَلِ وَالدِّرَاسَةِ', en: 'Work & Study Discussion' },
      daily: { ar: 'مُحَادَثَةٌ يَوْمِيَّةٌ بِالفُصْحَى', en: 'Everyday Arabic Conversation' },
    };
    const meta = topicTitleMap[chosenScenario] || {
      ar: `مُحَادَثَةٌ حَوْلَ: ${chosenScenario}`,
      en: `Dialogue: ${chosenScenario}`,
    };

    const turns = [
      {
        id: 'turn-1',
        speakerAr: 'سَلْمَى',
        speakerEn: 'Salma',
        role: 'partner' as const,
        arabic: applySmartPartialTashkeel('السَّلَامُ عَلَيْكُمْ! أَهْلًا بِكَ، كَيْفَ يَوْمُكَ اليَوْمَ؟'),
        transliteration: 'as-salāmu ʿalaykum! ahlan bika, kayfa yawmuka al-yawm?',
        english: 'Peace be upon you! Welcome, how is your day going today?',
        usedWords: [],
      },
      {
        id: 'turn-2',
        speakerAr: 'أَنْتَ',
        speakerEn: 'You',
        role: 'learner' as const,
        arabic: applySmartPartialTashkeel(`وَعَلَيْكُمُ السَّلَامُ! يَوْمِي جَمِيلٌ، وَأَنَا أَتَعَلَّمُ كَلِمَاتٍ جَدِيدَةً مِثْلَ ${spotlightOne}.`),
        transliteration: 'wa-ʿalaykumu s-salām! yawmī jamīl, wa-anā ataʿallamu kalimātin jadīda.',
        english: `And upon you be peace! My day is great, and I am learning new words like ${spotlightOne}.`,
        usedWords: [spotlightOne],
      },
      {
        id: 'turn-3',
        speakerAr: 'سَلْمَى',
        speakerEn: 'Salma',
        role: 'partner' as const,
        arabic: applySmartPartialTashkeel(`رَائِعٌ جِدًّا! هَلْ تَسْتَخْدِمُ ${spotlightOne} فِي حَيَاتِكَ اليَوْمِيَّةِ؟`),
        transliteration: 'rāʾiʿ jiddan! hal tastakhdimu hādhihi l-kalima fī ḥayātika al-yawmiyya?',
        english: `Wonderful! Do you use "${spotlightOne}" in your daily life?`,
        usedWords: [spotlightOne],
      },
      {
        id: 'turn-4',
        speakerAr: 'أَنْتَ',
        speakerEn: 'You',
        role: 'learner' as const,
        arabic: applySmartPartialTashkeel(`نَعَمْ، بِالتَّأْكِيدِ! فَهِيَ تَجْلِبُ لِي ${spotlightTwo} وَالمَعْرِفَةَ.`),
        transliteration: 'naʿam, bi-t-taʾkīd! fa-hiya tajlibu lī al-maʿrifa.',
        english: `Yes, of course! It brings me ${spotlightTwo} and knowledge.`,
        usedWords: [spotlightTwo],
      },
      {
        id: 'turn-5',
        speakerAr: 'سَلْمَى',
        speakerEn: 'Salma',
        role: 'partner' as const,
        arabic: applySmartPartialTashkeel('نُطْقُكَ وَاضِحٌ وَجَمِيلٌ. اسْتَمِرَّ فِي القِرَاءَةِ وَالِاسْتِمَاعِ كُلَّ يَوْمٍ!'),
        transliteration: 'nuṭquka wāḍiḥun wa-jamīl. istamirra fī l-qirāʾati wa-l-istimāʿi kulla yawm!',
        english: 'Your pronunciation is clear and natural. Keep reading and listening every day!',
        usedWords: [],
      },
    ];

    const practiceSentences = (cleanWords.length > 0
      ? cleanWords.slice(0, 4)
      : [
          { wordWithTashkeel: 'القَهْوَةُ', englishMeaning: 'the coffee' },
          { wordWithTashkeel: 'الحِكْمَةُ', englishMeaning: 'wisdom' },
          { wordWithTashkeel: 'السَّعَادَةُ', englishMeaning: 'happiness' },
        ]
    ).map((w, idx) => {
      const wAr = applySmartPartialTashkeel(w.wordWithTashkeel || '');
      return {
        id: `prac-${idx + 1}`,
        arabic: applySmartPartialTashkeel(`أُحِبُّ اسْتِخْدَامَ كَلِمَةِ ${wAr} فِي مُحَادَثَاتِي اليَوْمِيَّةِ.`),
        english: `I enjoy using the word "${wAr}" (${w.englishMeaning || ''}) in my daily conversations.`,
        focusWordAr: wAr,
        tipEn: `Practice saying "${wAr}" smoothly inside a full Modern Standard Arabic sentence.`,
      };
    });

    return {
      scenarioId: chosenScenario,
      titleAr: meta.ar,
      titleEn: meta.en,
      settingAr: 'مَوْقِفٌ تَوَاصُلِيٌّ وَاقِعِيٌّ لِلتَّدَرُّبِ عَلَى النُّطْقِ وَالمُفْرَدَاتِ الجَدِيدَةِ.',
      settingEn: 'A practical everyday Modern Standard Arabic conversation featuring your saved vocabulary.',
      level: targetLevel,
      targetWords: usedList.length > 0 ? usedList : ['القَهْوَةُ', 'السَّعَادَةُ'],
      turns,
      practiceSentences,
      source: 'fallback',
      notice,
    };
  };

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return res.json(
      buildFallbackConversation('Built with local conversation templates. Configure GEMINI_API_KEY in Settings > Secrets for custom AI dialogues.')
    );
  }

  try {
    const wordsInstruction =
      cleanWords.length > 0
        ? cleanWords.map((w) => `- ${w.wordWithTashkeel} (${w.englishMeaning})`).join('\n')
        : '- Use practical, natural vocabulary suited to the learner level.';

    const prompt = `Generate a realistic Modern Standard Arabic dialogue scenario and practice sentences for a ${targetLevel} learner.
Scenario / Topic: "${chosenScenario}"
${getLevelExampleInstruction(targetLevel)}

Naturally weave as many of these saved learner words as fit naturally into the dialogue & practice sentences:
${wordsInstruction}

Requirements:
- Produce 6 natural dialogue turns alternating between a conversational partner ("partner") and the learner ("learner").
- Include Arabic text with Smart Partial Tashkeel (التشكيل الجزئي الذكي), clean transliteration, natural English translation, and list which target words appeared in each turn (usedWords).
- Also produce 4 standalone real-life practice sentences featuring the learner's vocabulary with a brief tipEn for speaking practice.`;

    const sdkResult = await runServerGeminiTextJson<{
      titleAr?: string;
      titleEn?: string;
      settingAr?: string;
      settingEn?: string;
      targetWords?: string[];
      turns?: Array<{
        speakerAr: string;
        speakerEn: string;
        role: string;
        arabic: string;
        transliteration: string;
        english: string;
        usedWords?: string[];
      }>;
      practiceSentences?: Array<{
        arabic: string;
        english: string;
        focusWordAr: string;
        tipEn: string;
      }>;
    }>({
      apiKey,
      contents: prompt,
      systemInstruction:
        'You are a native Modern Standard Arabic conversation coach creating authentic, expressive dialogues with Smart Partial Tashkeel.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titleAr: { type: Type.STRING },
          titleEn: { type: Type.STRING },
          settingAr: { type: Type.STRING },
          settingEn: { type: Type.STRING },
          targetWords: { type: Type.ARRAY, items: { type: Type.STRING } },
          turns: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                speakerAr: { type: Type.STRING },
                speakerEn: { type: Type.STRING },
                role: { type: Type.STRING },
                arabic: { type: Type.STRING },
                transliteration: { type: Type.STRING },
                english: { type: Type.STRING },
                usedWords: { type: Type.ARRAY, items: { type: Type.STRING } },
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
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                arabic: { type: Type.STRING },
                english: { type: Type.STRING },
                focusWordAr: { type: Type.STRING },
                tipEn: { type: Type.STRING },
              },
              required: ['arabic', 'english', 'focusWordAr', 'tipEn'],
            },
          },
        },
        required: [
          'titleAr',
          'titleEn',
          'settingAr',
          'settingEn',
          'targetWords',
          'turns',
          'practiceSentences',
        ],
      },
      preferredModels: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-2.5-flash-lite'],
      timeoutMs: 14000,
      preferMinimalThinking: true,
    });

    const parsed = sdkResult.data;
    if (!parsed || !Array.isArray(parsed.turns) || parsed.turns.length === 0) {
      throw new Error('Empty dialogue returned.');
    }

    return res.json({
      scenarioId: chosenScenario,
      titleAr: applySmartPartialTashkeel(parsed.titleAr || chosenScenario),
      titleEn: parsed.titleEn || 'Arabic Conversation Practice',
      settingAr: applySmartPartialTashkeel(parsed.settingAr || ''),
      settingEn: parsed.settingEn || 'Real-life Arabic dialogue practice.',
      level: targetLevel,
      targetWords: (parsed.targetWords || []).map((w) => applySmartPartialTashkeel(w)),
      turns: parsed.turns.slice(0, 8).map((t, idx) => ({
        id: `ai-turn-${idx + 1}`,
        speakerAr: t.speakerAr || (t.role === 'learner' ? 'أنت' : 'الشريك'),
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
        tipEn: s.tipEn || '',
      })),
      source: 'gemini',
    } satisfies GeneratedConversation);
  } catch (err) {
    console.warn(
      '[Conversation API] Falling back to local dialogue generator:',
      err instanceof Error ? err.message : err
    );
    return res.json(buildFallbackConversation('Generated using built-in conversation scenario.'));
  }
});

const dailyCurriculumMemoryCache = new Map<
  string,
  { date: string; lessons: Lesson[]; source: 'gemini' | 'curated-fallback'; modelUsed?: string }
>();

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getTodayUtcOrLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const handleGeminiStatusRequest = (_req: express.Request, res: express.Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const { apiKey, source, checkedSources } = getConfiguredApiKeyWithSource();
  const configured = Boolean(apiKey);
  return res.json({
    ok: true,
    configured,
    status: configured ? 'configured' : 'missing',
    source: configured ? source : 'None',
    runtime: 'node-express',
    checkedSources,
    message: configured
      ? `Gemini API key resolved via ${source}.`
      : 'Gemini API key is not configured in server environment.',
  });
};

app.get('/api/gemini/status', handleGeminiStatusRequest);
app.post('/api/gemini/status', handleGeminiStatusRequest);

app.get('/api/curriculum/daily', (req, res) => {
  const dateKey =
    typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : getTodayUtcOrLocalDateKey();
  const cached = dailyCurriculumMemoryCache.get(dateKey);
  return res.json({
    ok: true,
    date: dateKey,
    quotaPerLevel: DAILY_CURRICULUM_QUOTA_PER_LEVEL,
    dailyTotal: DAILY_CURRICULUM_QUOTA_PER_LEVEL * CURRICULUM_LEVELS.length,
    cachedCount: cached?.lessons.length ?? 0,
    lessons: cached?.lessons ?? [],
    source: cached?.source ?? 'pending',
    modelUsed: cached?.modelUsed,
  });
});

app.post('/api/curriculum/daily', async (req, res) => {
  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
    date?: string;
    missingCounts?: Partial<Record<ProficiencyLevel, number>>;
    existingTopics?: string[];
    onDemand?: boolean;
  };

  const dateKey =
    typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
      ? body.date
      : getTodayUtcOrLocalDateKey();

  const isOnDemand = Boolean(body.onDemand);
  const maxAllowedPerLevel = isOnDemand
    ? MAX_ON_DEMAND_CURRICULUM_PER_LEVEL
    : DAILY_CURRICULUM_QUOTA_PER_LEVEL;
  const uniqueSuffix = isOnDemand ? Date.now().toString(36).slice(-4) : undefined;

  const missingCounts: Record<ProficiencyLevel, number> = {
    beginner: Math.min(
      maxAllowedPerLevel,
      Math.max(0, Number(body.missingCounts?.beginner ?? DAILY_CURRICULUM_QUOTA_PER_LEVEL))
    ),
    intermediate: Math.min(
      maxAllowedPerLevel,
      Math.max(0, Number(body.missingCounts?.intermediate ?? DAILY_CURRICULUM_QUOTA_PER_LEVEL))
    ),
    advanced: Math.min(
      maxAllowedPerLevel,
      Math.max(0, Number(body.missingCounts?.advanced ?? DAILY_CURRICULUM_QUOTA_PER_LEVEL))
    ),
  };

  const existingTopics = Array.isArray(body.existingTopics)
    ? body.existingTopics.filter((t): t is string => typeof t === 'string')
    : [];
  const seenTopics = buildExistingTopicSet(existingTopics);

  const totalRequested =
    missingCounts.beginner + missingCounts.intermediate + missingCounts.advanced;
  if (totalRequested === 0) {
    return res.json({
      ok: true,
      date: dateKey,
      lessons: [],
      generatedCount: 0,
      source: 'gemini',
    });
  }

  const apiKey = getConfiguredApiKey();

  const generatedLessons: Lesson[] = [];
  const filledCounts: Record<ProficiencyLevel, number> = {
    beginner: 0,
    intermediate: 0,
    advanced: 0,
  };

  let source: 'gemini' | 'curated-fallback' = 'curated-fallback';
  let modelUsed: string | undefined;
  let notice: string | undefined;

  if (apiKey) {
    const ai = createServerGeminiClient(apiKey);
    const prompt = buildDailyCurriculumPrompt(dateKey, missingCounts, existingTopics);
    const modelsToTry = SERVER_TEXT_MODEL_FALLBACK_ORDER.filter(
      (m) => !serverUnavailableGeminiModels.has(m)
    );
    const activeModels =
      modelsToTry.length > 0 ? modelsToTry : ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];

    for (const modelName of activeModels) {
      let succeeded = false;

      // Retry transient 503/UNAVAILABLE errors cleanly with short exponential backoff before switching models
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) {
          await waitMs(700 * attempt);
        }
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              ...getThinkingConfigForModel(modelName, false),
              responseMimeType: 'application/json',
            },
          });
          const innerText = (response.text ?? '').trim();
          const cleanedJson = innerText
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
          const parsed = JSON.parse(cleanedJson) as {
            lessons?: Array<Partial<CurriculumLessonSeed>>;
          };

          if (Array.isArray(parsed?.lessons)) {
            for (const rawItem of parsed.lessons) {
              const lvl = rawItem.level;
              if (!lvl || !CURRICULUM_LEVELS.includes(lvl)) continue;
              if (filledCounts[lvl] >= missingCounts[lvl]) continue;
              if (!rawItem.titleAr || !rawItem.titleEn || !rawItem.textAr) continue;

              const candidateSeed: CurriculumLessonSeed = {
                level: lvl,
                topicKey: String(rawItem.topicKey || rawItem.titleEn),
                titleAr: String(rawItem.titleAr),
                titleEn: String(rawItem.titleEn),
                description: String(
                  rawItem.description || `Curated ${lvl} Arabic reading passage.`
                ),
                textAr: String(rawItem.textAr),
              };

              if (isTopicDuplicate(candidateSeed, seenTopics)) {
                continue;
              }
              registerSeenTopic(candidateSeed, seenTopics);
              filledCounts[lvl] += 1;
              generatedLessons.push(
                buildDailyCurriculumDraftLesson(
                  candidateSeed,
                  dateKey,
                  filledCounts[lvl],
                  uniqueSuffix
                )
              );
            }
            source = 'gemini';
            modelUsed = modelName;
            succeeded = true;
            break;
          }
        } catch (err) {
          const { status, message } = extractSdkErrorDetails(err);
          if (status === 404) {
            serverUnavailableGeminiModels.add(modelName);
            break;
          }
          if (isTransientUpstreamStatus(status, message)) {
            continue;
          }
          console.warn(`[Daily Curriculum Agent] Attempt ${attempt + 1} failed on ${modelName}:`, message);
          break;
        }
      }

      if (succeeded) {
        break;
      }
    }
  } else {
    notice = 'Gemini API key not configured on server; curated Arabic bank used for today’s drafts.';
  }

  // Ensure every requested level reaches its requested quota without duplicates even if Gemini skipped a duplicate or returned 503
  for (const level of CURRICULUM_LEVELS) {
    const remaining = Math.max(0, missingCounts[level] - filledCounts[level]);
    if (remaining > 0) {
      const seeds = selectFallbackSeedsForLevel(level, remaining, seenTopics, dateKey);
      seeds.forEach((seed) => {
        filledCounts[level] += 1;
        generatedLessons.push(
          buildDailyCurriculumDraftLesson(seed, dateKey, filledCounts[level], uniqueSuffix)
        );
      });
    }
  }

  if (!isOnDemand) {
    dailyCurriculumMemoryCache.set(dateKey, {
      date: dateKey,
      lessons: generatedLessons,
      source,
      modelUsed,
    });
  }

  return res.json({
    ok: true,
    date: dateKey,
    lessons: generatedLessons,
    generatedCount: generatedLessons.length,
    source,
    modelUsed,
    notice,
  });
});

app.post('/api/speech/evaluate', async (req, res) => {
  const { transcript, level } = (req.body || {}) as {
    transcript?: string;
    level?: string;
  };
  const targetLevel = normalizeProficiencyLevel(level);
  const cleanTranscript = typeof transcript === 'string' ? transcript.trim() : '';

  if (!cleanTranscript) {
    return res.json(buildFallbackFreeSpeechEvaluation('', undefined, targetLevel));
  }

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return res.json(
      buildFallbackFreeSpeechEvaluation(
        cleanTranscript,
        'Showing built-in level-calibrated feedback.',
        targetLevel
      )
    );
  }

  const levelGuidance =
    targetLevel === 'beginner'
      ? `LEVEL: BEGINNER (المبتدئ)
Evaluation Focus:
- Focus on basic word clarity (وضوح الكلمة), understandable simple sentence building (بناء الجملة الأساسي), and communicating general meaning.
- Apply WIDE flexibility and warmth: give 86-98 if the core message is clear and words are recognizable.
- NEVER penalize harakat, diacritics, case endings (إعراب), or subtle phrasing style.
- irabAdvisoryNotes MUST be an empty array [].`
      : targetLevel === 'advanced'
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

  const prompt = `A ${targetLevel} learner spoke freely in Arabic and their speech-to-text transcript is below.
Transcribed Arabic speech:
"${cleanTranscript}"

${levelGuidance}

Output Rules (keep concise, motivating, bilingual):
1. clarityScore (integer 0-100): Calibrated strictly to the ${targetLevel} criteria above. Remember: for beginner and intermediate, NEVER deduct points for i'rab or diacritics.
2. strengthsAr & strengthsEn (arrays of 1-3 short items): ALWAYS lead by identifying concrete things the learner mastered first (e.g., clear words, natural connectors, clear verb usage, accurate consonants).
3. encouragementAr & encouragementEn: 1-2 warm, encouraging sentences praising what they communicated.
4. pronunciationIssues: Highlight ONLY words that genuinely appear garbled, unclear, or show letter confusion (e.g., ص/س, ط/ت, ح/هـ, ع/أ) — stricter check at intermediate/advanced, very forgiving at beginner. Return [] if clear.
5. sentenceSuggestions: Inspect sentences for structural flow appropriate to ${targetLevel}. At beginner, only fix broken/incomprehensible fragments. At intermediate/advanced, flag clear syntactic or cohesion improvements with naturalAlternativeAr (Smart Partial Tashkeel). Leave natural sentences untouched ([]).
6. irabAdvisoryNotes: Array of { phraseAr, suggestedFormAr, noteAr, noteEn }.
   - For beginner: ALWAYS [].
   - For intermediate: Optional gentle advisory tip only (ZERO impact on clarityScore).
   - For advanced: I'rab / word-ending accuracy notes (impact clarityScore when inaccurate).
7. nextStepTipAr & nextStepTipEn: One short, practical, actionable tip tailored to helping this ${targetLevel} learner level up.`;

  const sdkResult = await runServerGeminiTextJson<{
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
    apiKey,
    contents: prompt,
    systemInstruction:
      'You are a supportive, level-calibrated Arabic speaking coach. Always highlight what the learner mastered first, adapt strictness accurately to beginner/intermediate/advanced, never deduct points for i’rab at beginner or intermediate levels (intermediate i’rab notes are gentle advisory tips only), and keep feedback concise and motivating.',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        clarityScore: { type: Type.INTEGER },
        strengthsAr: { type: Type.ARRAY, items: { type: Type.STRING } },
        strengthsEn: { type: Type.ARRAY, items: { type: Type.STRING } },
        encouragementAr: { type: Type.STRING },
        encouragementEn: { type: Type.STRING },
        pronunciationIssues: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              spokenWordAr: { type: Type.STRING },
              targetWordAr: { type: Type.STRING },
              noteAr: { type: Type.STRING },
              noteEn: { type: Type.STRING },
            },
            required: ['spokenWordAr', 'targetWordAr', 'noteAr', 'noteEn'],
          },
        },
        sentenceSuggestions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              originalAr: { type: Type.STRING },
              naturalAlternativeAr: { type: Type.STRING },
              explanationAr: { type: Type.STRING },
              explanationEn: { type: Type.STRING },
            },
            required: ['originalAr', 'naturalAlternativeAr', 'explanationAr', 'explanationEn'],
          },
        },
        irabAdvisoryNotes: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              phraseAr: { type: Type.STRING },
              suggestedFormAr: { type: Type.STRING },
              noteAr: { type: Type.STRING },
              noteEn: { type: Type.STRING },
            },
            required: ['phraseAr', 'suggestedFormAr', 'noteAr', 'noteEn'],
          },
        },
        nextStepTipAr: { type: Type.STRING },
        nextStepTipEn: { type: Type.STRING },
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
    timeoutMs: 14000,
    preferMinimalThinking: true,
  });

  const parsed = sdkResult.data;
  if (!parsed || typeof parsed.clarityScore !== 'number') {
    return res.json(buildFallbackFreeSpeechEvaluation(cleanTranscript, undefined, targetLevel));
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
          return targetLevel === 'advanced'
            ? orig !== alt
            : stripTashkeel(orig) !== stripTashkeel(alt);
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
    targetLevel === 'beginner' || !Array.isArray(parsed.irabAdvisoryNotes)
      ? []
      : parsed.irabAdvisoryNotes
          .filter((item) => item.phraseAr?.trim() && item.noteAr?.trim())
          .slice(0, targetLevel === 'intermediate' ? 2 : 3)
          .map((item) => ({
            phraseAr: item.phraseAr!.trim(),
            suggestedFormAr: applySmartPartialTashkeel(
              (item.suggestedFormAr || item.phraseAr || '').trim()
            ),
            noteAr:
              targetLevel === 'intermediate' && !item.noteAr!.includes('لا تؤثر') && !item.noteAr!.includes('إرشاد')
                ? `ملاحظة إرشادية لطيفة (لا تؤثر على الدرجة): ${item.noteAr!.trim()}`
                : item.noteAr!.trim(),
            noteEn:
              item.noteEn?.trim() ||
              (targetLevel === 'intermediate'
                ? 'Advisory grammar note (zero score deduction).'
                : 'Grammar/ending note evaluated for advanced accuracy.'),
            affectedScore: targetLevel === 'advanced',
          }));

  let calibratedScore = Math.max(40, Math.min(100, Math.round(parsed.clarityScore)));
  if (targetLevel === 'beginner') {
    if (sanitizedIssues.length === 0) {
      calibratedScore = Math.max(88, calibratedScore);
    }
  } else if (targetLevel === 'intermediate') {
    // Hard guarantee: i'rab observations NEVER deduct points at Intermediate level
    if (sanitizedIssues.length === 0 && sanitizedSentences.length === 0) {
      calibratedScore = Math.max(85, calibratedScore);
    }
  } else if (targetLevel === 'advanced') {
    if (sanitizedIrabNotes.length > 0 && calibratedScore >= 96) {
      calibratedScore = 94;
    }
  }

  const sanitizedStrengthsAr = Array.isArray(parsed.strengthsAr)
    ? parsed.strengthsAr.map((s) => s.trim()).filter(Boolean).slice(0, 3)
    : [];
  const sanitizedStrengthsEn = Array.isArray(parsed.strengthsEn)
    ? parsed.strengthsEn.map((s) => s.trim()).filter(Boolean).slice(0, 3)
    : [];

  const result: FreeSpeechEvaluation = {
    transcriptAr: applySmartPartialTashkeel(cleanTranscript),
    clarityScore: calibratedScore,
    evaluationLevel: targetLevel,
    strengthsAr:
      sanitizedStrengthsAr.length > 0
        ? sanitizedStrengthsAr
        : [
            targetLevel === 'beginner'
              ? 'أتقنت نطق الكلمات وبناء جملة واضحة مفهومة.'
              : targetLevel === 'advanced'
                ? 'أتقنت التعبير المترابط واستخدام المفردات المناسبة.'
                : 'أتقنت وضوح الكلمات وترابط الجملة.',
          ],
    strengthsEn:
      sanitizedStrengthsEn.length > 0
        ? sanitizedStrengthsEn
        : [
            targetLevel === 'beginner'
              ? 'Clear word articulation and understandable sentence structure.'
              : targetLevel === 'advanced'
                ? 'Cohesive expression and strong vocabulary selection.'
                : 'Clear pronunciation and well-connected phrasing.',
          ],
    encouragementAr:
      parsed.encouragementAr?.trim() || 'أحسنت! حديثك واضح ويعبّر عن فكرتك بشكل جميل.',
    encouragementEn:
      parsed.encouragementEn?.trim() || 'Well done! You expressed your thoughts clearly in Arabic.',
    pronunciationIssues: sanitizedIssues,
    sentenceSuggestions: sanitizedSentences,
    irabAdvisoryNotes: sanitizedIrabNotes,
    nextStepTipAr:
      parsed.nextStepTipAr?.trim() ||
      (targetLevel === 'beginner'
        ? 'جرّب إضافة رابط بسيط مثل «و» أو «لأن» في جملتك القادمة.'
        : targetLevel === 'advanced'
          ? 'انتبه لضبط أواخر الكلمات والتطابق النحوي عند الوصل.'
          : 'واصل إبراز مخارج الحروف المتقاربة مع ربط الجمل بسلاسة.'),
    nextStepTipEn:
      parsed.nextStepTipEn?.trim() ||
      (targetLevel === 'beginner'
        ? 'Try linking a short follow-up clause with «و» or «لأن».'
        : targetLevel === 'advanced'
          ? 'Watch connected case endings and agreement across complex clauses.'
          : 'Keep sharpening adjacent consonant pairs while linking your clauses smoothly.'),
    source: 'gemini',
  };

  return res.json(result);
});

const ALLOWED_AUDIO_TRANSCRIBE_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/m4a',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
  'audio/flac',
]);

app.post('/api/speech/transcribe', async (req, res) => {
  const { base64Data, mimeType } = (req.body || {}) as {
    base64Data?: string;
    mimeType?: string;
  };
  const cleanBase64 = typeof base64Data === 'string' ? base64Data.trim() : '';
  if (!cleanBase64 || cleanBase64.length < 32) {
    return res.status(400).json({ ok: false, transcriptAr: '', error: 'Audio data is required.' });
  }
  if (cleanBase64.length > 6_000_000) {
    return res.status(413).json({
      ok: false,
      transcriptAr: '',
      error: 'Recording is too large for transcription. Please keep clips under 60 seconds.',
    });
  }

  const rawMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : '';
  const safeMime = ALLOWED_AUDIO_TRANSCRIBE_MIMES.has(rawMime) ? rawMime : 'audio/webm';

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return res.json({
      ok: false,
      transcriptAr: '',
      error: 'Transcription service unavailable.',
    });
  }

  const ai = createServerGeminiClient(apiKey);
  const modelsToTry = SERVER_TEXT_MODEL_FALLBACK_ORDER.filter(
    (m) => !serverUnavailableGeminiModels.has(m)
  );
  const activeModels =
    modelsToTry.length > 0 ? modelsToTry : ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];

  for (const modelName of activeModels) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: 'Listen to this learner audio clip and transcribe ONLY the spoken Arabic speech into clean Arabic script. Do NOT translate, do NOT add English commentary or formatting. If only silence or background noise is audible, return an empty string.',
                },
                {
                  inlineData: {
                    mimeType: safeMime,
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          config: {
            ...getThinkingConfigForModel(modelName, true),
            systemInstruction:
              'You are an accurate Arabic speech transcription engine for language learners. Output ONLY the spoken Arabic words in Arabic script, with no English notes, labels, or markdown. Return empty string if no Arabic speech is heard.',
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), 22000)
        ),
      ]);

      const rawText = (response?.text ?? '').trim();
      const pureArabic = sanitizeExtractedArabicOnlyText(rawText);
      return res.json({
        ok: Boolean(pureArabic),
        transcriptAr: pureArabic,
        source: 'gemini',
      });
    } catch (err) {
      const { status, message } = extractSdkErrorDetails(err);
      if (status === 404) {
        serverUnavailableGeminiModels.add(modelName);
        continue;
      }
      if (status === 429) {
        return res.status(429).json({
          ok: false,
          transcriptAr: '',
          error: 'تم بلوغ الحد المؤقت لخدمة النسخ الصوتي (HTTP 429). حاول بعد قليل.',
        });
      }
      if (status === 503 || /TIMEOUT_UPSTREAM|UNAVAILABLE/i.test(message)) {
        continue;
      }
      break;
    }
  }

  return res.json({
    ok: false,
    transcriptAr: '',
    error: 'تعذّر تحويل التسجيل الصوتي إلى نص حالياً.',
  });
});

app.post('/api/ocr/arabic', async (req, res) => {
  const { base64Data, mimeType } = (req.body || {}) as {
    base64Data?: string;
    mimeType?: string;
  };
  const cleanBase64 = typeof base64Data === 'string' ? base64Data.trim() : '';
  if (!cleanBase64) {
    return res.status(400).json({ ok: false, error: { message: 'Image data is required.' } });
  }

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return res.status(503).json({
      ok: false,
      error: { message: 'خدمة استخراج النص غير متوفرة حالياً.' },
    });
  }

  const ai = createServerGeminiClient(apiKey);
  const modelsToTry = SERVER_TEXT_MODEL_FALLBACK_ORDER.filter(
    (m) => !serverUnavailableGeminiModels.has(m)
  );
  const activeModels =
    modelsToTry.length > 0 ? modelsToTry : ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];

  let lastStatus = 502;
  let lastMessage = 'تعذّر استخراج النص من الصورة.';

  for (const modelName of activeModels) {
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: 'Extract ONLY the Arabic text from this image. Return pure Arabic text with no English commentary or extra notes.',
                },
                {
                  inlineData: {
                    mimeType: typeof mimeType === 'string' && mimeType.trim() ? mimeType.trim() : 'image/jpeg',
                    data: cleanBase64,
                  },
                },
              ],
            },
          ],
          config: {
            ...getThinkingConfigForModel(modelName, true),
            systemInstruction:
              'You are a high-precision Arabic OCR transcription engine. Output ONLY the Arabic words and sentences visible in the image, preserving line breaks and Arabic punctuation. NEVER include English words, translations, commentary, explanations, apologies, or markdown.',
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), 24000)
        ),
      ]);

      const rawText = (response?.text ?? '').trim();
      const pureArabic = sanitizeExtractedArabicOnlyText(rawText);
      if (!pureArabic) {
        return res.status(422).json({
          ok: false,
          error: {
            message:
              'لم يتم العثور على نص عربي واضح في هذه الصورة · No readable Arabic text detected in the image.',
          },
        });
      }
      return res.json({ ok: true, text: pureArabic, modelUsed: modelName });
    } catch (err) {
      const { status, message } = extractSdkErrorDetails(err);
      lastStatus = status;
      lastMessage = message;
      if (status === 404) {
        serverUnavailableGeminiModels.add(modelName);
        continue;
      }
      if (status === 429) {
        return res.status(429).json({
          ok: false,
          error: {
            message: 'تم بلوغ الحد المجاني المؤقت لخدمة الذكاء الاصطناعي (HTTP 429). حاول بعد قليل.',
          },
        });
      }
      if (status === 503 || /TIMEOUT_UPSTREAM|UNAVAILABLE/i.test(message)) {
        continue;
      }
      return res.status(status).json({
        ok: false,
        error: { message },
      });
    }
  }

  return res.status(lastStatus).json({
    ok: false,
    error: { message: lastMessage },
  });
});

app.post('/api/listening/batch', async (req, res) => {
  const { mode, level, dictationKind, vocabWords, existingTexts } = (req.body || {}) as {
    mode?: 'repeat' | 'dictation' | 'pairs' | 'listen_choose' | 'sentence_reading';
    level?: string;
    dictationKind?: 'word' | 'sentence';
    vocabWords?: Array<{ arabic?: string; english?: string }>;
    existingTexts?: string[];
  };

  const validModes = ['repeat', 'dictation', 'pairs', 'listen_choose', 'sentence_reading'];
  if (!mode || !validModes.includes(mode)) {
    return res.status(400).json({ ok: false, error: { message: 'Valid listening practice mode is required.' } });
  }

  const targetLevel = normalizeProficiencyLevel(level);
  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return res.json({ ok: false, source: 'fallback' });
  }

  const levelDesc =
    targetLevel === 'beginner'
      ? 'Beginner (مبتدئ): short everyday words (4-7 words max per sentence), simple daily topics.'
      : targetLevel === 'advanced'
        ? 'Advanced (متقدم): rich, idiomatic, nuanced Modern Standard Arabic (10-16 words per sentence), sophisticated vocabulary, deep sound contrasts.'
        : 'Intermediate (متوسط): practical real-world Modern Standard Arabic (7-12 words per sentence), natural connected clauses, work/travel/culture/study topics.';

  const cleanVocab = Array.isArray(vocabWords)
    ? vocabWords.filter((v) => v?.arabic?.trim() && v?.english?.trim()).slice(0, 12)
    : [];
  const vocabContext =
    cleanVocab.length > 0
      ? `\nLearner saved flashcards (weave some in naturally if helpful):\n${cleanVocab
          .map((v) => `- ${v.arabic} (${v.english})`)
          .join('\n')}`
      : '';

  const cleanExisting = Array.isArray(existingTexts)
    ? existingTexts.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).slice(-20)
    : [];
  const avoidContext =
    cleanExisting.length > 0
      ? `\nDO NOT repeat or closely duplicate any of these existing items:\n${cleanExisting
          .map((t) => `- ${t}`)
          .join('\n')}`
      : '';

  const nonce = Date.now().toString(36).slice(-4);

  if (mode === 'repeat') {
    const sdkResult = await runServerGeminiTextJson<{
      items?: Array<{
        kind?: 'word' | 'sentence';
        textAr?: string;
        transliteration?: string;
        english?: string;
        focusSoundAr?: string;
        focusSoundEn?: string;
      }>;
    }>({
      apiKey,
      contents: `Generate 4 fresh Arabic pronunciation & repetition items for ${levelDesc}.${vocabContext}${avoidContext}

Include 2 distinct words and 2 natural sentences. Apply Smart Partial Tashkeel on textAr. Explain the key Arabic consonant/vowel articulation point in focusSoundAr and focusSoundEn.`,
      systemInstruction:
        'You are an Arabic phonetics coach creating level-appropriate repetition drills in compact JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                kind: { type: Type.STRING },
                textAr: { type: Type.STRING },
                transliteration: { type: Type.STRING },
                english: { type: Type.STRING },
                focusSoundAr: { type: Type.STRING },
                focusSoundEn: { type: Type.STRING },
              },
              required: ['kind', 'textAr', 'transliteration', 'english', 'focusSoundAr', 'focusSoundEn'],
            },
          },
        },
        required: ['items'],
      },
      timeoutMs: 14000,
    });

    const parsed = sdkResult.data;
    if (!parsed?.items?.length) {
      return res.json({
        ok: false,
        source: 'fallback',
        quotaExceeded: Boolean(sdkResult.quotaExceeded),
      });
    }
    const repeatItems: RepeatTargetItem[] = parsed.items
      .filter((i) => i.textAr?.trim())
      .slice(0, 5)
      .map((i, idx) => {
        const textAr = applySmartPartialTashkeel(i.textAr!.trim());
        return {
          id: `ai-rep-${targetLevel}-${nonce}-${idx}`,
          level: targetLevel,
          kind: i.kind === 'word' || textAr.split(/\s+/).length <= 2 ? 'word' : 'sentence',
          textAr,
          speechTextAr: stripFinalIrabForSpeech(textAr),
          transliteration: i.transliteration?.trim() || '',
          english: i.english?.trim() || '',
          focusSoundAr: i.focusSoundAr?.trim(),
          focusSoundEn: i.focusSoundEn?.trim(),
          sourceLabel: 'توليد ذكي · AI Practice',
        };
      });
    return res.json({ ok: true, source: 'gemini', repeatItems });
  }

  if (mode === 'dictation') {
    const kind = dictationKind === 'word' ? 'word' : 'sentence';
    const sdkResult = await runServerGeminiTextJson<{
      items?: Array<{
        textAr?: string;
        englishHint?: string;
        focusNoteAr?: string;
        focusNoteEn?: string;
      }>;
    }>({
      apiKey,
      contents: `Generate 4 fresh Arabic ${kind === 'word' ? 'single-word' : 'sentence'} smart dictation prompts for ${levelDesc}.${vocabContext}${avoidContext}

Prioritize Arabic words/sentences that train tricky sound contrasts (س/ص, ت/ط, د/ض, ذ/ز/ظ, ح/هـ, ق/ك, ع/أ, or long vs. short vowels). Apply Smart Partial Tashkeel on textAr.`,
      systemInstruction:
        'You are an Arabic dictation coach creating level-calibrated spelling & listening prompts in compact JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                textAr: { type: Type.STRING },
                englishHint: { type: Type.STRING },
                focusNoteAr: { type: Type.STRING },
                focusNoteEn: { type: Type.STRING },
              },
              required: ['textAr', 'englishHint', 'focusNoteAr', 'focusNoteEn'],
            },
          },
        },
        required: ['items'],
      },
      timeoutMs: 14000,
    });

    const parsed = sdkResult.data;
    if (!parsed?.items?.length) {
      return res.json({
        ok: false,
        source: 'fallback',
        quotaExceeded: Boolean(sdkResult.quotaExceeded),
      });
    }
    const dictationItems: DictationTargetItem[] = parsed.items
      .filter((i) => i.textAr?.trim())
      .slice(0, 5)
      .map((i, idx) => {
        const textAr = applySmartPartialTashkeel(i.textAr!.trim());
        return {
          id: `ai-dic-${kind}-${targetLevel}-${nonce}-${idx}`,
          level: targetLevel,
          kind,
          textAr,
          speechTextAr: stripTashkeel(stripFinalIrabForSpeech(textAr)),
          englishHint: i.englishHint?.trim() || '',
          focusNoteAr: i.focusNoteAr?.trim() || 'راقب مخارج الحروف المتقاربة والمدود.',
          focusNoteEn: i.focusNoteEn?.trim() || 'Watch adjacent consonants and vowel lengths.',
          sourceLabel: 'توليد ذكي · AI Dictation',
        };
      });
    return res.json({ ok: true, source: 'gemini', dictationItems });
  }

  if (mode === 'pairs') {
    const sdkResult = await runServerGeminiTextJson<{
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
      apiKey,
      contents: `Generate 3 genuine Arabic minimal/sound-alike word pairs (المتشابهات) for ${levelDesc}.${vocabContext}${avoidContext}

Focus on pairs differing by a single Arabic sound contrast (س/ص, ت/ط, د/ض, ذ/ز/ظ, ح/هـ, ع/أ, ق/ك, short vs. long vowel, or sukūn vs. vowel). Both words MUST be real, common Arabic words with accurate meanings.`,
      systemInstruction: 'You are an Arabic phonology specialist generating minimal pairs in compact JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          pairs: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                contrastRuleAr: { type: Type.STRING },
                contrastRuleEn: { type: Type.STRING },
                wordA: {
                  type: Type.OBJECT,
                  properties: {
                    wordAr: { type: Type.STRING },
                    transliteration: { type: Type.STRING },
                    meaningEn: { type: Type.STRING },
                    meaningAr: { type: Type.STRING },
                    highlightChar: { type: Type.STRING },
                  },
                  required: ['wordAr', 'transliteration', 'meaningEn', 'meaningAr', 'highlightChar'],
                },
                wordB: {
                  type: Type.OBJECT,
                  properties: {
                    wordAr: { type: Type.STRING },
                    transliteration: { type: Type.STRING },
                    meaningEn: { type: Type.STRING },
                    meaningAr: { type: Type.STRING },
                    highlightChar: { type: Type.STRING },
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
      timeoutMs: 14000,
    });

    const parsed = sdkResult.data;
    if (!parsed?.pairs?.length) {
      return res.json({
        ok: false,
        source: 'fallback',
        quotaExceeded: Boolean(sdkResult.quotaExceeded),
      });
    }
    const soundPairs: SoundAlikePair[] = parsed.pairs
      .filter((p) => p.wordA?.wordAr?.trim() && p.wordB?.wordAr?.trim())
      .slice(0, 4)
      .map((p, idx) => {
        const wA = applySmartPartialTashkeel(p.wordA!.wordAr!.trim());
        const wB = applySmartPartialTashkeel(p.wordB!.wordAr!.trim());
        return {
          id: `ai-pair-${targetLevel}-${nonce}-${idx}`,
          titleAr: `${wA} × ${wB}`,
          titleEn: `${p.wordA?.transliteration || stripTashkeel(wA)} vs. ${p.wordB?.transliteration || stripTashkeel(wB)}`,
          level: targetLevel,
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
    return res.json({ ok: true, source: 'gemini', soundPairs });
  }

  if (mode === 'listen_choose') {
    const sdkResult = await runServerGeminiTextJson<{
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
      apiKey,
      contents: `Generate 4 varied Arabic listening comprehension questions for ${levelDesc}.${vocabContext}${avoidContext}

Mix natural spoken statements, everyday/professional dialogues, and meaning checks. Each item MUST have 4 distinct options (with textEn, and optional textAr for conversational reply items) and accurate correctIndex (0-3).`,
      systemInstruction:
        'You are an Arabic listening comprehension designer generating authentic level-calibrated audio quiz items in compact JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                audioTextAr: { type: Type.STRING },
                promptTypeAr: { type: Type.STRING },
                promptTypeEn: { type: Type.STRING },
                options: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      textAr: { type: Type.STRING },
                      textEn: { type: Type.STRING },
                    },
                    required: ['textEn'],
                  },
                },
                correctIndex: { type: Type.INTEGER },
                explanationAr: { type: Type.STRING },
                explanationEn: { type: Type.STRING },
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
      timeoutMs: 14000,
    });

    const parsed = sdkResult.data;
    if (!parsed?.items?.length) {
      return res.json({
        ok: false,
        source: 'fallback',
        quotaExceeded: Boolean(sdkResult.quotaExceeded),
      });
    }
    const listenChooseItems: ListenChooseItem[] = parsed.items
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
          id: `ai-lc-${targetLevel}-${nonce}-${idx}`,
          level: targetLevel,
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
      });
    return res.json({ ok: true, source: 'gemini', listenChooseItems });
  }

  // sentence_reading
  const sdkResult = await runServerGeminiTextJson<{
    items?: Array<{
      sentenceAr?: string;
      transliteration?: string;
      english?: string;
      rhythmTipAr?: string;
      rhythmTipEn?: string;
    }>;
  }>({
    apiKey,
    contents: `Generate 4 natural Arabic sentences for read-aloud pronunciation & fluency practice at ${levelDesc}.${vocabContext}${avoidContext}

Apply Smart Partial Tashkeel on sentenceAr and give clear rhythm/articulation tips in Arabic and English.`,
    systemInstruction:
      'You are an Arabic fluency coach creating read-aloud evaluation sentences in compact JSON.',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sentenceAr: { type: Type.STRING },
              transliteration: { type: Type.STRING },
              english: { type: Type.STRING },
              rhythmTipAr: { type: Type.STRING },
              rhythmTipEn: { type: Type.STRING },
            },
            required: ['sentenceAr', 'transliteration', 'english', 'rhythmTipAr', 'rhythmTipEn'],
          },
        },
      },
      required: ['items'],
    },
    timeoutMs: 14000,
  });

  const parsed = sdkResult.data;
  if (!parsed?.items?.length) {
    return res.json({
      ok: false,
      source: 'fallback',
      quotaExceeded: Boolean(sdkResult.quotaExceeded),
    });
  }
  const sentenceReadingItems: SentenceReadingItem[] = parsed.items
    .filter((i) => i.sentenceAr?.trim())
    .slice(0, 4)
    .map((i, idx) => ({
      id: `ai-sr-${targetLevel}-${nonce}-${idx}`,
      level: targetLevel,
      sentenceAr: applySmartPartialTashkeel(i.sentenceAr!.trim()),
      transliteration: i.transliteration?.trim() || '',
      english: i.english?.trim() || '',
      rhythmTipAr: i.rhythmTipAr?.trim() || 'اقرأ بإيقاع متزن وأوضح الحروف المفخّمة.',
      rhythmTipEn: i.rhythmTipEn?.trim() || 'Read with steady cadence and clear consonants.',
      sourceLabel: 'توليد ذكي · AI Fluency',
    }));
  return res.json({ ok: true, source: 'gemini', sentenceReadingItems });
});

app.post('/api/word/examples', async (req, res) => {
  const { word, englishMeaning, partOfSpeech, level, existingExamples, count, concisePractice } = (
    req.body || {}
  ) as {
    word?: string;
    englishMeaning?: string;
    partOfSpeech?: string;
    level?: string;
    existingExamples?: SentencePair[];
    count?: number;
    concisePractice?: boolean;
  };

  const cleanWord = typeof word === 'string' ? word.trim() : '';
  if (!cleanWord) {
    return res.json({ examples: [], source: 'fallback' });
  }

  const targetLevel = normalizeProficiencyLevel(level);
  const requestedCount = Math.max(2, Math.min(4, Number(count) || 3));
  const existingList = Array.isArray(existingExamples) ? existingExamples : [];
  const seenKeys = new Set(
    existingList.map((ex) => normalizeExampleDedupKey(ex?.arabic || '')).filter(Boolean)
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

  const apiKey = getConfiguredApiKey();
  if (apiKey) {
    const existingSummary =
      existingList.length > 0
        ? existingList
            .slice(0, 8)
            .map((ex, i) => `${i + 1}. ${ex.arabic} (${ex.english})`)
            .join('\n')
        : 'None yet.';

    const levelDirective = concisePractice
      ? `PRACTICE SENTENCE STYLE:
- EVERY sentence MUST be concise, simple, and crystal-clear (4–8 Arabic words max) for rapid active recall practice, regardless of learner level.
- Use straightforward everyday vocabulary and put each sentence in a DIFFERENT real-life context (e.g. Home/Family, Work/Study, Daily Conversation, Travel/Market).`
      : getLevelExampleInstruction(targetLevel);

    const sdkResult = await runServerGeminiTextJson<{
      examples?: Array<{
        arabic?: string;
        english?: string;
        contextLabel?: string;
      }>;
    }>({
      apiKey,
      contents: `Generate ${requestedCount} NEW, distinct real-life Modern Standard Arabic usage sentences for the Arabic word "${cleanWord}"${
        englishMeaning ? ` (meaning: "${englishMeaning}")` : ''
      }${partOfSpeech ? ` [${partOfSpeech}]` : ''}.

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
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          examples: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                arabic: { type: Type.STRING },
                english: { type: Type.STRING },
                contextLabel: { type: Type.STRING },
              },
              required: ['arabic', 'english', 'contextLabel'],
            },
          },
        },
        required: ['examples'],
      },
      timeoutMs: 12000,
    });

    const parsed = sdkResult.data;
    if (parsed && Array.isArray(parsed.examples) && parsed.examples.length > 0) {
      const fresh = filterUnique(
        parsed.examples.map((ex) => ({
          arabic: ex.arabic || '',
          english: ex.english || '',
          contextLabel: ex.contextLabel,
        }))
      );
      if (fresh.length > 0) {
        return res.json({ examples: fresh.slice(0, requestedCount), source: 'gemini' });
      }
    }
  }

  const fallbackWord = lookupFallbackWord(cleanWord, cleanWord, undefined, targetLevel);
  const candidates: SentencePair[] = [...(fallbackWord?.examples ?? [])];
  const displayWord = applySmartPartialTashkeel(cleanWord);
  const meaningHint =
    (typeof englishMeaning === 'string' && englishMeaning.trim()) ||
    fallbackWord?.englishMeaning ||
    'this word';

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
  return res.json({
    examples: fallbackExamples,
    source: 'fallback',
    notice:
      fallbackExamples.length > 0
        ? 'AI service unavailable — added built-in study examples.'
        : undefined,
  });
});

app.post('/api/lesson/generate', async (req, res) => {
  const { topic, level } = (req.body || {}) as {
    topic?: string;
    level?: string;
  };
  const cleanTopic = (typeof topic === 'string' ? topic.trim() : '') || 'الحياةُ اليَوميّةُ والقراءةُ';
  const targetLevel = normalizeProficiencyLevel(level);
  const apiKey = getConfiguredApiKey();

  if (apiKey) {
    const lengthGuidance =
      targetLevel === 'beginner'
        ? '70–95 Arabic words across 2 short, clear paragraphs using everyday vocabulary.'
        : targetLevel === 'advanced'
          ? '130–180 Arabic words across 3 rich literary paragraphs with cohesive connectors and nuanced vocabulary.'
          : '100–135 Arabic words across 2–3 well-structured paragraphs suited for intermediate learners.';

    const sdkResult = await runServerGeminiTextJson<{
      titleAr?: string;
      titleEn?: string;
      textAr?: string;
      description?: string;
    }>({
      apiKey,
      contents: `Write an engaging, original Modern Standard Arabic reading passage on this topic for a ${targetLevel} learner: "${cleanTopic}".

Requirements:
- Length & Style: ${lengthGuidance}
- Apply syntactically accurate Smart Partial Tashkeel (التشكيل الجزئي الذكي) on all Arabic text and titleAr without cluttering every vowel.
- Return titleAr, titleEn, textAr, and a concise 1-sentence English description.`,
      systemInstruction:
        'You are an Arabic literature educator crafting engaging, well-vocalized reading passages for learners. Return clean JSON.',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titleAr: { type: Type.STRING },
          titleEn: { type: Type.STRING },
          textAr: { type: Type.STRING },
          description: { type: Type.STRING },
        },
        required: ['titleAr', 'titleEn', 'textAr', 'description'],
      },
      timeoutMs: 16000,
    });

    const parsed = sdkResult.data;
    if (parsed?.textAr?.trim()) {
      return res.json({
        titleAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(parsed.titleAr || cleanTopic)),
        titleEn: (parsed.titleEn || `Custom Passage: ${cleanTopic}`).trim(),
        textAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(parsed.textAr.trim())),
        description:
          parsed.description?.trim() ||
          `Custom ${targetLevel} Arabic reading passage on ${cleanTopic}.`,
        source: 'gemini',
      });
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
  return res.json({
    titleAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(chosen.titleAr)),
    titleEn: chosen.titleEn,
    textAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(chosen.textAr)),
    description: `Custom ${targetLevel} reading passage created with Qalam Custom Reading Pack.`,
    source: 'fallback',
  });
});

const handleGeminiPingRequest = async (_req: express.Request, res: express.Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const { apiKey, source: keySource, checkedSources } = getConfiguredApiKeyWithSource();
  if (!apiKey) {
    return res.json({
      ok: false,
      configured: false,
      keyStatus: 'missing',
      status: 500,
      source: 'None',
      runtime: 'node-express',
      checkedSources,
      message: 'Server GEMINI_API_KEY is not configured.',
    });
  }

  const ai = createServerGeminiClient(apiKey);
  const candidateModels = SERVER_TEXT_MODEL_FALLBACK_ORDER.filter(
    (m) => !serverUnavailableGeminiModels.has(m)
  );
  const modelsToTry =
    candidateModels.length > 0 ? candidateModels : ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];

  let lastStatus = 502;
  let lastMessage = 'Unable to reach Gemini AI service.';

  for (const modelName of modelsToTry) {
    try {
      await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents: 'Reply with OK',
          config: {
            ...getThinkingConfigForModel(modelName, true),
            maxOutputTokens: 8,
          },
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('TIMEOUT_UPSTREAM')), 10000)
        ),
      ]);

      return res.json({
        ok: true,
        configured: true,
        status: 200,
        modelUsed: modelName,
        source: keySource,
        runtime: 'node-express',
        message: 'Server AI connectivity verified.',
      });
    } catch (err) {
      const { status, message } = extractSdkErrorDetails(err);
      lastStatus = status;
      lastMessage = message;
      if (status === 404) {
        serverUnavailableGeminiModels.add(modelName);
        continue;
      }
      if (status === 503 || /TIMEOUT_UPSTREAM|UNAVAILABLE/i.test(message)) {
        continue;
      }
      return res.json({
        ok: false,
        configured: true,
        status,
        modelUsed: modelName,
        source: keySource,
        runtime: 'node-express',
        message,
      });
    }
  }

  return res.json({
    ok: false,
    configured: true,
    status: lastStatus,
    source: keySource,
    runtime: 'node-express',
    message: lastMessage,
  });
};

app.post('/api/gemini/ping', handleGeminiPingRequest);
app.get('/api/gemini/ping', handleGeminiPingRequest);

// Secure Server-Side Gemini Route
app.post('/api/gemini/generateContent', async (req, res) => {
  const rawBody = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
    string,
    unknown
  >;
  const model = typeof rawBody.model === 'string' ? rawBody.model : undefined;
  const payload = (
    rawBody.payload && typeof rawBody.payload === 'object'
      ? rawBody.payload
      : (() => {
          const copy = { ...rawBody };
          delete copy.model;
          delete copy.apiKey;
          return copy;
        })()
  ) as Record<string, unknown>;

  const apiKey = getConfiguredApiKey();
  if (!apiKey) {
    return res.status(500).json({ error: { message: 'Server Gemini API key not configured.' } });
  }

  const ai = createServerGeminiClient(apiKey);
  const requestedModel = (model || 'gemini-4-hydrogen').replace(/^models\//, '');
  const isTextFallbackModel = SERVER_TEXT_MODEL_FALLBACK_ORDER.includes(requestedModel);

  const candidateModels = isTextFallbackModel
    ? [
        requestedModel,
        ...SERVER_TEXT_MODEL_FALLBACK_ORDER.filter((m) => m !== requestedModel),
      ].filter((m) => !serverUnavailableGeminiModels.has(m))
    : [requestedModel];

  const modelsToTry =
    candidateModels.length > 0 ? candidateModels : ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'];

  const rawGenConfig =
    payload.generationConfig && typeof payload.generationConfig === 'object'
      ? (payload.generationConfig as Record<string, unknown>)
      : {};

  let lastStatus = 502;
  let lastMessage = 'All configured Gemini text models were temporarily unavailable.';

  for (const modelName of modelsToTry) {
    try {
      const configCopy: Record<string, unknown> = {
        ...getThinkingConfigForModel(modelName, true),
        ...rawGenConfig,
      };
      if (modelName.startsWith('gemini-4')) {
        delete configCopy.temperature;
        delete configCopy.topP;
        delete configCopy.topK;
        delete configCopy.candidateCount;
      }
      if (payload.systemInstruction !== undefined) {
        configCopy.systemInstruction = payload.systemInstruction;
      }

      const sdkResponse = await ai.models.generateContent({
        model: modelName,
        contents: (payload.contents ?? '') as never,
        config: Object.keys(configCopy).length > 0 ? (configCopy as never) : undefined,
      });

      res.setHeader('Content-Type', 'application/json');
      res.setHeader('X-Qalam-Gemini-Model', modelName);
      return res.json(sdkResponse);
    } catch (err) {
      const { status, message } = extractSdkErrorDetails(err);
      lastStatus = status;
      lastMessage = message;

      if (status === 404 && isTextFallbackModel) {
        serverUnavailableGeminiModels.add(modelName);
        continue;
      }

      if (isTransientUpstreamStatus(status, message) && isTextFallbackModel) {
        continue;
      }

      return res.status(status).json({ error: { message } });
    }
  }

  return res.status(lastStatus).json({ error: { message: lastMessage } });
});

app.post('/api/lessons/cloud-upsert', async (req, res) => {
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const { rows } = req.body as { rows?: Array<Record<string, unknown>> };
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ ok: false, error: 'Rows array is required.' });
  }

  try {
    const response = await fetch(`${supabaseUrl}/rest/v1/lessons?on_conflict=id`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Prefer: 'resolution=merge-duplicates,return=representation',
      },
      body: JSON.stringify(rows),
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const msg =
        (data && typeof data === 'object' && 'message' in data && String((data as { message?: string }).message)) ||
        `Supabase service-role upsert failed (${response.status}).`;
      return res.status(response.status).json({ ok: false, error: msg });
    }
    return res.json({ ok: true, data });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to proxy lesson upsert.',
    });
  }
});

app.post('/api/lessons/cloud-delete', async (req, res) => {
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const { lessonId } = req.body as { lessonId?: string };
  if (!lessonId || typeof lessonId !== 'string') {
    return res.status(400).json({ ok: false, error: 'lessonId is required.' });
  }

  const trimmedId = lessonId.trim();
  if (!isValidUuid(trimmedId)) {
    return res.json({
      ok: true,
      skippedNonUuid: true,
      deletedCount: 0,
      message: 'Lesson ID is not a UUID; no Supabase UUID row deleted.',
    });
  }

  try {
    const response = await fetch(
      `${supabaseUrl}/rest/v1/lessons?id=eq.${encodeURIComponent(trimmedId)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
          Prefer: 'return=representation',
        },
      }
    );
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const msg =
        (data && typeof data === 'object' && 'message' in data && String((data as { message?: string }).message)) ||
        `Supabase service-role delete failed (${response.status}).`;
      return res.status(response.status).json({ ok: false, error: msg });
    }
    const deletedCount = Array.isArray(data) ? data.length : 0;
    return res.json({ ok: true, deletedCount });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to proxy lesson delete.',
    });
  }
});

function getServerSupabaseConfig(): { supabaseUrl: string; serviceKey: string } | null {
  const supabaseUrl = (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabaseUrl || !serviceKey) {
    return null;
  }
  return { supabaseUrl, serviceKey };
}

function isServerPrimaryOwnerEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) return false;
  const envOwner = (process.env.VITE_OWNER_EMAIL || process.env.OWNER_EMAIL || '')
    .trim()
    .toLowerCase();
  return normalized === 'apooood@gmail.com' || (Boolean(envOwner) && normalized === envOwner);
}

function resolveServerRole(email: string, storedRole?: unknown): 'student' | 'moderator' | 'admin' {
  if (isServerPrimaryOwnerEmail(email)) return 'admin';
  if (storedRole === 'admin' || storedRole === 'moderator' || storedRole === 'student') {
    return storedRole;
  }
  return 'student';
}

async function verifySupabaseBearerUser(
  cfg: { supabaseUrl: string; serviceKey: string },
  authHeader: string | undefined
): Promise<{ id: string; email: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length < 20) {
    return null;
  }
  try {
    const resp = await fetch(`${cfg.supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!resp.ok) return null;
    const data = (await resp.json().catch(() => null)) as {
      id?: string;
      email?: string;
    } | null;
    if (!data?.id || !data?.email) return null;
    return { id: String(data.id), email: String(data.email).trim().toLowerCase() };
  } catch {
    return null;
  }
}

async function fetchProfileRowAsService(
  cfg: { supabaseUrl: string; serviceKey: string },
  lookup: { id?: string; email?: string }
): Promise<{
  id: string;
  name: string;
  email: string;
  role: 'student' | 'moderator' | 'admin';
  isPrimaryOwner: boolean;
  createdAt: number;
} | null> {
  const headers = {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
  };
  const selectCols = 'id,name,email,role,is_primary_owner,created_at';
  const queries: string[] = [];
  if (lookup.id) {
    queries.push(`${cfg.supabaseUrl}/rest/v1/profiles?select=${selectCols}&id=eq.${encodeURIComponent(lookup.id)}&limit=1`);
  }
  if (lookup.email) {
    const cleanEmail = lookup.email.trim().toLowerCase();
    queries.push(`${cfg.supabaseUrl}/rest/v1/profiles?select=${selectCols}&email=eq.${encodeURIComponent(cleanEmail)}&limit=1`);
  }

  for (const url of queries) {
    const resp = await fetch(url, { headers });
    if (!resp.ok) continue;
    const rows = (await resp.json().catch(() => null)) as Array<Record<string, unknown>> | null;
    if (Array.isArray(rows) && rows.length > 0) {
      const row = rows[0];
      const email = String(row.email || '').trim().toLowerCase();
      return {
        id: String(row.id || ''),
        name: String(row.name || email.split('@')[0] || 'Learner'),
        email,
        role: resolveServerRole(email, row.role),
        isPrimaryOwner: isServerPrimaryOwnerEmail(email),
        createdAt: row.created_at ? Date.parse(String(row.created_at)) || Date.now() : Date.now(),
      };
    }
  }
  return null;
}

app.get('/api/auth/profile', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const verifiedUser = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedUser) {
    return res.status(401).json({ ok: false, error: 'Unauthorized.' });
  }

  try {
    const profile = await fetchProfileRowAsService(cfg, {
      id: verifiedUser.id,
      email: verifiedUser.email,
    });
    if (!profile) {
      return res.json({ ok: true, profile: null });
    }
    return res.json({ ok: true, profile });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to fetch profile.',
    });
  }
});

app.post('/api/admin/update-role', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const verifiedActor = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedActor) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }

  const actorProfile = await fetchProfileRowAsService(cfg, {
    id: verifiedActor.id,
    email: verifiedActor.email,
  });
  const actorIsAdmin =
    isServerPrimaryOwnerEmail(verifiedActor.email) || actorProfile?.role === 'admin';
  if (!actorIsAdmin) {
    return res.status(403).json({ ok: false, error: 'Admin privileges required.' });
  }

  const { targetUserId, targetEmail, nextRole } = (req.body || {}) as {
    targetUserId?: string;
    targetEmail?: string;
    nextRole?: string;
  };

  if (nextRole !== 'student' && nextRole !== 'moderator' && nextRole !== 'admin') {
    return res.status(400).json({ ok: false, error: 'Invalid role specified.' });
  }

  const cleanTargetId = typeof targetUserId === 'string' ? targetUserId.trim() : '';
  const cleanTargetEmail = typeof targetEmail === 'string' ? targetEmail.trim().toLowerCase() : '';
  if (!cleanTargetId && !cleanTargetEmail) {
    return res.status(400).json({ ok: false, error: 'targetUserId or targetEmail is required.' });
  }

  if (cleanTargetEmail && isServerPrimaryOwnerEmail(cleanTargetEmail) && nextRole !== 'admin') {
    return res.status(403).json({
      ok: false,
      error: 'The Primary Owner Admin role is immutable.',
    });
  }

  if (
    ((cleanTargetId && (cleanTargetId === verifiedActor.id || cleanTargetId === actorProfile?.id)) ||
      (cleanTargetEmail && cleanTargetEmail === verifiedActor.email)) &&
    nextRole !== 'admin'
  ) {
    return res.status(400).json({
      ok: false,
      error: 'You cannot downgrade your own active admin session.',
    });
  }

  try {
    const patchPayload = JSON.stringify({
      role: nextRole,
      updated_at: new Date().toISOString(),
    });
    const serviceHeaders = {
      'Content-Type': 'application/json',
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      Prefer: 'return=representation',
    };

    const filters: string[] = [];
    if (cleanTargetId) {
      filters.push(`id=eq.${encodeURIComponent(cleanTargetId)}`);
    }
    if (cleanTargetEmail) {
      filters.push(`email=eq.${encodeURIComponent(cleanTargetEmail)}`);
    }

    for (const filter of filters) {
      const resp = await fetch(`${cfg.supabaseUrl}/rest/v1/profiles?${filter}`, {
        method: 'PATCH',
        headers: serviceHeaders,
        body: patchPayload,
      });
      const rows = (await resp.json().catch(() => null)) as Array<Record<string, unknown>> | null;
      if (!resp.ok) {
        const msg =
          rows && typeof rows === 'object' && 'message' in rows
            ? String((rows as { message?: unknown }).message)
            : `Supabase role update failed (${resp.status}).`;
        return res.status(resp.status).json({ ok: false, error: msg });
      }
      if (Array.isArray(rows) && rows.length > 0) {
        const updated = rows[0];
        const email = String(updated.email || '').trim().toLowerCase();
        return res.json({
          ok: true,
          profile: {
            id: String(updated.id || ''),
            name: String(updated.name || ''),
            email,
            role: resolveServerRole(email, updated.role),
            isPrimaryOwner: isServerPrimaryOwnerEmail(email),
          },
        });
      }
    }

    return res.status(404).json({
      ok: false,
      error: 'Target user profile was not found in Supabase profiles table.',
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update profile role.',
    });
  }
});

app.get('/api/admin/user-balances', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const verifiedActor = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedActor) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }

  const actorProfile = await fetchProfileRowAsService(cfg, {
    id: verifiedActor.id,
    email: verifiedActor.email,
  });
  const actorIsAdmin =
    isServerPrimaryOwnerEmail(verifiedActor.email) || actorProfile?.role === 'admin';
  if (!actorIsAdmin) {
    return res.status(403).json({ ok: false, error: 'Admin privileges required.' });
  }

  const serviceHeaders = {
    apikey: cfg.serviceKey,
    Authorization: `Bearer ${cfg.serviceKey}`,
  };

  try {
    const balancesByUserId: Record<string, number> = {};
    const claimedIdsByUserId = new Map<string, Set<string>>();

    const progressResp = await fetch(
      `${cfg.supabaseUrl}/rest/v1/user_progress?select=user_id,rewards_wallet`,
      { headers: serviceHeaders }
    );
    if (progressResp.ok) {
      const progressRows = (await progressResp.json().catch(() => null)) as Array<{
        user_id?: string;
        rewards_wallet?: {
          balance?: number;
          claimedAdminGrantIds?: string[];
        } | null;
      }> | null;
      if (Array.isArray(progressRows)) {
        for (const row of progressRows) {
          const uid = String(row.user_id || '').trim();
          if (!uid) continue;
          const bal = Number(row.rewards_wallet?.balance ?? 0);
          balancesByUserId[uid] = Number.isFinite(bal) ? Math.max(0, Math.floor(bal)) : 0;
          if (Array.isArray(row.rewards_wallet?.claimedAdminGrantIds)) {
            claimedIdsByUserId.set(
              uid,
              new Set(row.rewards_wallet!.claimedAdminGrantIds.map((id) => String(id)))
            );
          }
        }
      }
    }

    const grantsResp = await fetch(
      `${cfg.supabaseUrl}/rest/v1/admin_point_grants?select=id,target_user_id,target_email,points,claimed_at&claimed_at=is.null`,
      { headers: serviceHeaders }
    );
    const unclaimedByEmail: Record<string, number> = {};
    if (grantsResp.ok) {
      const grantRows = (await grantsResp.json().catch(() => null)) as Array<{
        id?: string;
        target_user_id?: string;
        target_email?: string;
        points?: number;
        claimed_at?: number | null;
      }> | null;
      if (Array.isArray(grantRows)) {
        for (const grant of grantRows) {
          if (grant.claimed_at !== null && grant.claimed_at !== undefined) continue;
          const grantId = String(grant.id || '').trim();
          const uid = String(grant.target_user_id || '').trim();
          const email = String(grant.target_email || '').trim().toLowerCase();
          const pts = Math.max(0, Math.floor(Number(grant.points) || 0));
          if (pts <= 0) continue;
          if (uid && claimedIdsByUserId.get(uid)?.has(grantId)) continue;
          if (uid) {
            balancesByUserId[uid] = (balancesByUserId[uid] ?? 0) + pts;
          }
          if (email) {
            unclaimedByEmail[email] = (unclaimedByEmail[email] ?? 0) + pts;
          }
        }
      }
    }

    return res.json({ ok: true, balancesByUserId, unclaimedByEmail });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to fetch user balances.',
    });
  }
});

app.post('/api/admin/grant-points', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const verifiedActor = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedActor) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }

  const actorProfile = await fetchProfileRowAsService(cfg, {
    id: verifiedActor.id,
    email: verifiedActor.email,
  });
  const actorIsAdmin =
    isServerPrimaryOwnerEmail(verifiedActor.email) || actorProfile?.role === 'admin';
  if (!actorIsAdmin) {
    return res.status(403).json({ ok: false, error: 'Admin privileges required.' });
  }

  const body = (req.body || {}) as {
    targetUserId?: unknown;
    targetEmail?: unknown;
    points?: unknown;
    reason?: unknown;
  };

  const cleanTargetId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
  const cleanTargetEmail =
    typeof body.targetEmail === 'string' ? body.targetEmail.trim().toLowerCase() : '';
  if (!cleanTargetId && !cleanTargetEmail) {
    return res.status(400).json({ ok: false, error: 'Target user ID or email is required.' });
  }

  const parsedPoints = typeof body.points === 'number' ? body.points : Number(body.points);
  if (!Number.isInteger(parsedPoints) || parsedPoints < 1 || parsedPoints > 10000) {
    return res.status(400).json({
      ok: false,
      error: 'Points must be a positive integer between 1 and 10,000.',
    });
  }

  const cleanReason =
    typeof body.reason === 'string' ? body.reason.trim().slice(0, 160) || null : null;

  try {
    const targetProfile = await fetchProfileRowAsService(cfg, {
      id: cleanTargetId || undefined,
      email: cleanTargetEmail || undefined,
    });
    if (!targetProfile) {
      return res.status(404).json({
        ok: false,
        error: 'Target user profile was not found in Supabase profiles table.',
      });
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const serviceHeaders = {
      'Content-Type': 'application/json',
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      Prefer: 'return=representation',
    };

    // Omit id so Postgres generates a UUID via gen_random_uuid().
    const baseGrantPayload = {
      target_user_id: targetProfile.id,
      target_email: targetProfile.email,
      granted_by_id: actorProfile?.id || verifiedActor.id,
      granted_by_email: verifiedActor.email,
      points: parsedPoints,
      reason: cleanReason,
      balance_type: 'spendable',
      claimed_at: null,
      created_at: nowIso,
    };

    let insertResp = await fetch(`${cfg.supabaseUrl}/rest/v1/admin_point_grants`, {
      method: 'POST',
      headers: serviceHeaders,
      body: JSON.stringify(baseGrantPayload),
    });

    let insertedJson = (await insertResp.json().catch(() => null)) as
      | Array<Record<string, unknown>>
      | { message?: string; code?: string }
      | null;

    // Only supply an explicit UUID if the DB column is NOT NULL without a default (code 23502).
    if (
      !insertResp.ok &&
      insertedJson &&
      !Array.isArray(insertedJson) &&
      insertedJson.code === '23502' &&
      /"id"|\bid\b/i.test(String(insertedJson.message || ''))
    ) {
      insertResp = await fetch(`${cfg.supabaseUrl}/rest/v1/admin_point_grants`, {
        method: 'POST',
        headers: serviceHeaders,
        body: JSON.stringify({
          id: crypto.randomUUID(),
          ...baseGrantPayload,
        }),
      });
      insertedJson = (await insertResp.json().catch(() => null)) as
        | Array<Record<string, unknown>>
        | { message?: string; code?: string }
        | null;
    }

    if (!insertResp.ok) {
      const msg =
        insertedJson && typeof insertedJson === 'object' && 'message' in insertedJson
          ? String(insertedJson.message)
          : `Failed to store admin point grant (${insertResp.status}).`;
      return res.status(insertResp.status).json({ ok: false, error: msg });
    }

    const insertedRow = Array.isArray(insertedJson) ? insertedJson[0] : null;
    const persistedGrantId =
      insertedRow?.id != null && String(insertedRow.id).trim()
        ? String(insertedRow.id).trim()
        : crypto.randomUUID();
    const persistedCreatedAtRaw = insertedRow?.created_at;
    const persistedCreatedAt =
      typeof persistedCreatedAtRaw === 'string' && !Number.isNaN(Date.parse(persistedCreatedAtRaw))
        ? Date.parse(persistedCreatedAtRaw)
        : now;

    // Compute target user's up-to-date spendable balance (never modifies totalEarned)
    let spendableBalance = parsedPoints;
    const progressResp = await fetch(
      `${cfg.supabaseUrl}/rest/v1/user_progress?select=rewards_wallet&user_id=eq.${encodeURIComponent(
        targetProfile.id
      )}&limit=1`,
      { headers: serviceHeaders }
    );
    let claimedIds = new Set<string>();
    let baseBalance = 0;
    if (progressResp.ok) {
      const pRows = (await progressResp.json().catch(() => null)) as Array<{
        rewards_wallet?: { balance?: number; claimedAdminGrantIds?: string[] } | null;
      }> | null;
      if (Array.isArray(pRows) && pRows[0]?.rewards_wallet) {
        const bal = Number(pRows[0].rewards_wallet.balance ?? 0);
        baseBalance = Number.isFinite(bal) ? Math.max(0, Math.floor(bal)) : 0;
        if (Array.isArray(pRows[0].rewards_wallet.claimedAdminGrantIds)) {
          claimedIds = new Set(pRows[0].rewards_wallet.claimedAdminGrantIds.map(String));
        }
      }
    }

    const unclaimedResp = await fetch(
      `${cfg.supabaseUrl}/rest/v1/admin_point_grants?select=id,points&target_user_id=eq.${encodeURIComponent(
        targetProfile.id
      )}&claimed_at=is.null`,
      { headers: serviceHeaders }
    );
    if (unclaimedResp.ok) {
      const gRows = (await unclaimedResp.json().catch(() => null)) as Array<{
        id?: string;
        points?: number;
      }> | null;
      if (Array.isArray(gRows)) {
        const unclaimedSum = gRows.reduce((sum, g) => {
          const gid = String(g.id || '');
          if (claimedIds.has(gid)) return sum;
          return sum + Math.max(0, Math.floor(Number(g.points) || 0));
        }, 0);
        spendableBalance = baseBalance + unclaimedSum;
      } else {
        spendableBalance = baseBalance + parsedPoints;
      }
    } else {
      spendableBalance = baseBalance + parsedPoints;
    }

    return res.json({
      ok: true,
      grant: {
        id: persistedGrantId,
        targetUserId: targetProfile.id,
        targetEmail: targetProfile.email,
        grantedById: actorProfile?.id || verifiedActor.id,
        grantedByEmail: verifiedActor.email,
        points: parsedPoints,
        reason: cleanReason || undefined,
        balanceType: 'spendable',
        claimedAt: null,
        createdAt: persistedCreatedAt,
      },
      spendableBalance,
    });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to grant spendable points.',
    });
  }
});

app.get('/api/wallet/pending-grants', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({ ok: false, notConfigured: true, grants: [] });
  }

  const verifiedUser = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedUser) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }

  try {
    const profile = await fetchProfileRowAsService(cfg, {
      id: verifiedUser.id,
      email: verifiedUser.email,
    });
    const serviceHeaders = {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
    };

    const orFilters = [
      `target_user_id.eq.${verifiedUser.id}`,
      `target_email.eq.${verifiedUser.email}`,
    ];
    if (profile?.id && profile.id !== verifiedUser.id) {
      orFilters.push(`target_user_id.eq.${profile.id}`);
    }

    const url = `${cfg.supabaseUrl}/rest/v1/admin_point_grants?select=id,target_user_id,target_email,granted_by_id,granted_by_email,points,reason,balance_type,claimed_at,created_at&claimed_at=is.null&or=(${encodeURIComponent(
      orFilters.join(',')
    )})&order=created_at.asc`;
    const resp = await fetch(url, { headers: serviceHeaders });
    if (!resp.ok) {
      return res.json({ ok: true, grants: [] });
    }
    const rows = (await resp.json().catch(() => null)) as Array<Record<string, unknown>> | null;
    const grants = Array.isArray(rows)
      ? rows.map((row) => ({
          id: String(row.id || ''),
          targetUserId: String(row.target_user_id || ''),
          targetEmail: String(row.target_email || ''),
          grantedById: row.granted_by_id ? String(row.granted_by_id) : undefined,
          grantedByEmail: String(row.granted_by_email || ''),
          points: Math.max(0, Math.floor(Number(row.points) || 0)),
          reason: typeof row.reason === 'string' && row.reason.trim() ? row.reason.trim() : undefined,
          balanceType: 'spendable' as const,
          claimedAt: (() => {
            const raw = row.claimed_at;
            if (raw === null || raw === undefined || raw === '') return null;
            if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : null;
            const trimmed = String(raw).trim();
            if (/^\d+$/.test(trimmed)) return Number.isFinite(Number(trimmed)) ? Math.trunc(Number(trimmed)) : null;
            const parsed = Date.parse(trimmed);
            return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
          })(),
          createdAt: (() => {
            const raw = row.created_at;
            if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Math.trunc(raw);
            if (typeof raw === 'string') {
              const trimmed = raw.trim();
              if (/^\d+$/.test(trimmed)) {
                const n = Number(trimmed);
                if (Number.isFinite(n) && n > 0) return Math.trunc(n);
              }
              const parsed = Date.parse(trimmed);
              if (Number.isFinite(parsed) && parsed > 0) return Math.trunc(parsed);
            }
            return Date.now();
          })(),
        }))
      : [];

    return res.json({ ok: true, grants });
  } catch {
    return res.json({ ok: true, grants: [] });
  }
});

app.post('/api/wallet/claim-grants', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({ ok: false, notConfigured: true });
  }

  const verifiedUser = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedUser) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }

  const rawIds = Array.isArray((req.body as { grantIds?: unknown })?.grantIds)
    ? ((req.body as { grantIds: unknown[] }).grantIds)
    : [];
  const grantIds = Array.from(
    new Set(
      rawIds
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => /^[a-zA-Z0-9_-]{4,80}$/.test(id))
    )
  ).slice(0, 50);

  if (grantIds.length === 0) {
    return res.json({ ok: true, claimedCount: 0 });
  }

  // Claimed grant IDs are tracked inside user_progress.rewards_wallet.claimedAdminGrantIds.
  // Never issue UPDATE/PATCH on public.admin_point_grants so trg_protect_admin_point_grants_immutable is respected.
  return res.json({ ok: true, claimedCount: grantIds.length, trackedInWallet: true });
});

app.get('/api/admin/feedback', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const verifiedActor = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedActor) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }

  const actorProfile = await fetchProfileRowAsService(cfg, {
    id: verifiedActor.id,
    email: verifiedActor.email,
  });
  const actorIsAdmin =
    isServerPrimaryOwnerEmail(verifiedActor.email) || actorProfile?.role === 'admin';
  if (!actorIsAdmin) {
    return res.status(403).json({ ok: false, error: 'Admin privileges required.' });
  }

  try {
    const serviceHeaders = {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
    };
    const resp = await fetch(
      `${cfg.supabaseUrl}/rest/v1/user_feedback?select=id,user_id,user_name,user_email,user_role,type,message,page_context,status,created_at,updated_at&order=created_at.desc&limit=200`,
      { headers: serviceHeaders }
    );
    const rows = (await resp.json().catch(() => null)) as Array<Record<string, unknown>> | null;
    if (!resp.ok) {
      return res.status(resp.status).json({
        ok: false,
        error: 'Failed to load user feedback.',
      });
    }

    const items = Array.isArray(rows)
      ? rows.map((row) => ({
          id: String(row.id || ''),
          userId: row.user_id ? String(row.user_id) : null,
          userName: String(row.user_name || 'زائر · Guest'),
          userEmail: row.user_email ? String(row.user_email) : null,
          userRole:
            row.user_role === 'admin' ||
            row.user_role === 'moderator' ||
            row.user_role === 'student' ||
            row.user_role === 'visitor'
              ? row.user_role
              : 'visitor',
          type:
            row.type === 'bug' || row.type === 'note' || row.type === 'suggestion'
              ? row.type
              : 'suggestion',
          message: String(row.message || ''),
          pageContext: String(row.page_context || ''),
          status: row.status === 'resolved' ? 'resolved' : 'new',
          createdAt: Number(row.created_at) || Date.now(),
          updatedAt: Number(row.updated_at) || Number(row.created_at) || Date.now(),
        }))
      : [];

    return res.json({ ok: true, items });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to fetch user feedback.',
    });
  }
});

app.patch('/api/admin/feedback/:id', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const verifiedActor = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedActor) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }

  const actorProfile = await fetchProfileRowAsService(cfg, {
    id: verifiedActor.id,
    email: verifiedActor.email,
  });
  const actorIsAdmin =
    isServerPrimaryOwnerEmail(verifiedActor.email) || actorProfile?.role === 'admin';
  if (!actorIsAdmin) {
    return res.status(403).json({ ok: false, error: 'Admin privileges required.' });
  }

  const cleanId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(cleanId)) {
    return res.status(400).json({ ok: false, error: 'Invalid feedback identifier.' });
  }

  const nextStatus = (req.body as { status?: unknown })?.status;
  if (nextStatus !== 'new' && nextStatus !== 'resolved') {
    return res.status(400).json({ ok: false, error: 'Invalid feedback status.' });
  }

  try {
    const serviceHeaders = {
      'Content-Type': 'application/json',
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
    };
    const resp = await fetch(
      `${cfg.supabaseUrl}/rest/v1/user_feedback?id=eq.${encodeURIComponent(cleanId)}`,
      {
        method: 'PATCH',
        headers: serviceHeaders,
        body: JSON.stringify({ status: nextStatus, updated_at: Date.now() }),
      }
    );
    if (!resp.ok) {
      return res.status(resp.status).json({ ok: false, error: 'Failed to update feedback.' });
    }
    return res.json({ ok: true });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update feedback.',
    });
  }
});

app.delete('/api/admin/feedback/:id', async (req, res) => {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return res.status(501).json({
      ok: false,
      notConfigured: true,
      error: 'SUPABASE_SERVICE_ROLE_KEY is not configured on the server.',
    });
  }

  const verifiedActor = await verifySupabaseBearerUser(cfg, req.headers.authorization);
  if (!verifiedActor) {
    return res.status(401).json({ ok: false, error: 'Authentication required.' });
  }

  const actorProfile = await fetchProfileRowAsService(cfg, {
    id: verifiedActor.id,
    email: verifiedActor.email,
  });
  const actorIsAdmin =
    isServerPrimaryOwnerEmail(verifiedActor.email) || actorProfile?.role === 'admin';
  if (!actorIsAdmin) {
    return res.status(403).json({ ok: false, error: 'Admin privileges required.' });
  }

  const cleanId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!/^[a-zA-Z0-9_-]{4,80}$/.test(cleanId)) {
    return res.status(400).json({ ok: false, error: 'Invalid feedback identifier.' });
  }

  try {
    const serviceHeaders = {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
    };
    const resp = await fetch(
      `${cfg.supabaseUrl}/rest/v1/user_feedback?id=eq.${encodeURIComponent(cleanId)}`,
      {
        method: 'DELETE',
        headers: serviceHeaders,
      }
    );
    if (!resp.ok) {
      return res.status(resp.status).json({ ok: false, error: 'Failed to delete feedback.' });
    }
    return res.json({ ok: true });
  } catch (err) {
    return res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to delete feedback.',
    });
  }
});

app.use('/api', (req, res) => {
  res.status(404).json({
    ok: false,
    error: { message: `API route ${req.method} ${req.originalUrl} not found.` },
  });
});

async function startServer() {
  const PORT = 3000;
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Qalam server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
