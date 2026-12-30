import {
  buildDailyCurriculumDraftLesson,
  buildDailyCurriculumPrompt,
  buildExistingTopicSet,
  CURRICULUM_LEVELS,
  CurriculumLessonSeed,
  DAILY_CURRICULUM_QUOTA_PER_LEVEL,
  isTopicDuplicate,
  MAX_ON_DEMAND_CURRICULUM_PER_LEVEL,
  registerSeenTopic,
  selectFallbackSeedsForLevel,
} from './src/data/dailyCurriculumBank';
import {
  buildResilientWordAnalysis,
  enrichWordMeta,
  lookupFallbackWord,
  transliterateArabic,
} from './src/data/fallbackLexicon';
import {
  doesPhraseMatchTokensAt,
  extractCuratedPhrasesFromText,
  findCuratedPhrase,
  getPhraseCategoryMeta,
  normalizeArabicPhraseTokens,
} from './src/data/arabicPhrases';
import { generateFallbackLessonQuiz } from './src/data/lessonQuizzes';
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
  WordAnalysis,
} from './src/types/arabic';
import {
  applySmartPartialTashkeel,
  formatMinimalArabicRoot,
  getCardPhraseMeta,
  inferArabicWordType,
  normalizeArabicWord,
  normalizeStandaloneVocabWord,
  parsePastedTranscriptSegments,
  sanitizeArabicForSpeech,
  sanitizeArabicTashkeel,
  stripFinalIrabForSpeech,
  stripTashkeel,
} from './src/utils/arabic';
import { buildFallbackFreeSpeechEvaluation } from './src/utils/freeSpeechFallback';

interface WorkerAssetsBinding {
  fetch(request: Request): Promise<Response>;
}

interface WorkerSecretBinding {
  get?(): Promise<string>;
  value?: string;
  secret?: string;
  apiKey?: string;
  key?: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface WorkerEnv {
  GEMINI_API_KEY?: string | WorkerSecretBinding;
  GOOGLE_GEMINI_API_KEY?: string | WorkerSecretBinding;
  GOOGLE_API_KEY?: string | WorkerSecretBinding;
  GENAI_API_KEY?: string | WorkerSecretBinding;
  GOOGLE_GENAI_API_KEY?: string | WorkerSecretBinding;
  GEMINI_KEY?: string | WorkerSecretBinding;
  API_KEY?: string | WorkerSecretBinding;
  VITE_GEMINI_API_KEY?: string | WorkerSecretBinding;
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_ANON_KEY?: string;
  ASSETS?: WorkerAssetsBinding;
  [key: string]: unknown;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-goog-api-key',
  'Access-Control-Expose-Headers':
    'Content-Type, X-Qalam-Tts-Source, X-Qalam-Tts-Fallback-Reason, X-Qalam-Tts-Model, X-TTS-Cache, X-Qalam-Cache-Debug',
};

function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...(extraHeaders || {}),
    },
  });
}

function methodNotAllowedResponse(method: string, allowed: string[]): Response {
  const allowHeader = [...allowed, 'OPTIONS'].join(', ');
  return jsonResponse(
    {
      error: {
        message: `Method ${method} not allowed. Use ${allowed.join(' or ')}.`,
      },
    },
    405,
    { Allow: allowHeader }
  );
}

const PLACEHOLDER_API_KEYS = new Set([
  'my_gemini_api_key',
  'your_gemini_api_key',
  'your_api_key',
  'gemini_api_key',
  'replace_me',
  'undefined',
  'null',
]);

function getTrimmedKey(raw?: unknown): string {
  if (typeof raw !== 'string') return '';
  let trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  if (!trimmed || PLACEHOLDER_API_KEYS.has(trimmed.toLowerCase())) {
    return '';
  }
  return trimmed;
}

async function readBindingOrStringKey(raw?: unknown): Promise<string> {
  const direct = getTrimmedKey(raw);
  if (direct) return direct;
  if (raw && typeof raw === 'object') {
    const maybePromise = raw as PromiseLike<unknown>;
    if (typeof maybePromise.then === 'function') {
      try {
        const awaited = await maybePromise;
        const awaitedKey = getTrimmedKey(awaited);
        if (awaitedKey) return awaitedKey;
      } catch {
        // Ignore rejected binding promise
      }
    }
    const obj = raw as WorkerSecretBinding;
    for (const prop of [obj.value, obj.secret, obj.apiKey, obj.key]) {
      const candidate = getTrimmedKey(prop);
      if (candidate) return candidate;
    }
    if (typeof obj.get === 'function') {
      try {
        const val = await obj.get();
        return getTrimmedKey(val);
      } catch {
        return '';
      }
    }
  }
  return '';
}

const WORKER_KEY_CANDIDATE_NAMES = [
  'GEMINI_API_KEY',
  'GOOGLE_GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'GENAI_API_KEY',
  'GOOGLE_GENAI_API_KEY',
  'GEMINI_KEY',
  'API_KEY',
  'VITE_GEMINI_API_KEY',
] as const;

const FLEXIBLE_GEMINI_KEY_PATTERN =
  /^(?:VITE_)?(?:GOOGLE_)?(?:GENAI|GEMINI)_?API_?KEY$|^GEMINI_?KEY$/i;

async function resolveFromObjectContainer(
  container: Record<string, unknown> | undefined | null,
  labelPrefix: string
): Promise<{ apiKey: string; source: string } | null> {
  if (!container || typeof container !== 'object') return null;

  for (const name of WORKER_KEY_CANDIDATE_NAMES) {
    try {
      const resolved = await readBindingOrStringKey(container[name]);
      if (resolved) {
        return { apiKey: resolved, source: `${labelPrefix} (${name})` };
      }
    } catch {
      // Ignore inaccessible host binding properties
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
  try {
    for (const k in container) discoveredKeys.add(k);
  } catch {
    // Ignore
  }

  for (const rawKeyName of discoveredKeys) {
    const cleanKeyName = rawKeyName.trim();
    if (FLEXIBLE_GEMINI_KEY_PATTERN.test(cleanKeyName)) {
      try {
        const resolved = await readBindingOrStringKey(container[rawKeyName]);
        if (resolved) {
          return { apiKey: resolved, source: `${labelPrefix} (${cleanKeyName})` };
        }
      } catch {
        // Ignore
      }
    }
  }

  return null;
}

async function resolveWorkerGeminiKey(
  env?: WorkerEnv | null
): Promise<{ apiKey: string; source: string; checkedSources: string[] }> {
  const checkedSources = [
    'env.GEMINI_API_KEY',
    'env.GOOGLE_GEMINI_API_KEY',
    'env.GOOGLE_API_KEY',
    'env.GENAI_API_KEY',
    'env.GOOGLE_GENAI_API_KEY',
    'env.GEMINI_KEY',
    'env.API_KEY',
    'env.VITE_GEMINI_API_KEY',
    'process.env.GEMINI_API_KEY',
    'globalThis.__env__',
  ];

  // Direct fast-path on Cloudflare Worker env bindings/secrets
  const directEnvKey = await readBindingOrStringKey(env?.GEMINI_API_KEY);
  if (directEnvKey) {
    return {
      apiKey: directEnvKey,
      source: 'Worker Env (GEMINI_API_KEY)',
      checkedSources,
    };
  }

  const fromEnv = await resolveFromObjectContainer(
    env as Record<string, unknown> | undefined | null,
    'Worker Env'
  );
  if (fromEnv) {
    return { ...fromEnv, checkedSources };
  }

  const g = globalThis as {
    process?: { env?: Record<string, unknown> };
    __env__?: Record<string, unknown>;
    env?: Record<string, unknown>;
    GEMINI_API_KEY?: unknown;
    GOOGLE_GEMINI_API_KEY?: unknown;
    GOOGLE_API_KEY?: unknown;
  };

  const fromProcEnv = await resolveFromObjectContainer(g?.process?.env, 'Runtime process.env');
  if (fromProcEnv) {
    return { ...fromProcEnv, checkedSources };
  }

  const fromGlobalDunderEnv = await resolveFromObjectContainer(
    g?.__env__,
    'Global Runtime (__env__)'
  );
  if (fromGlobalDunderEnv) {
    return { ...fromGlobalDunderEnv, checkedSources };
  }

  const fromGlobalEnv = await resolveFromObjectContainer(g?.env, 'Global Runtime (env)');
  if (fromGlobalEnv) {
    return { ...fromGlobalEnv, checkedSources };
  }

  for (const [keyName, rawVal] of [
    ['GEMINI_API_KEY', g?.GEMINI_API_KEY],
    ['GOOGLE_GEMINI_API_KEY', g?.GOOGLE_GEMINI_API_KEY],
    ['GOOGLE_API_KEY', g?.GOOGLE_API_KEY],
  ] as const) {
    const resolved = await readBindingOrStringKey(rawVal);
    if (resolved) {
      return {
        apiKey: resolved,
        source: `Global Runtime (${keyName})`,
        checkedSources,
      };
    }
  }

  return { apiKey: '', source: 'None', checkedSources };
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeProficiencyLevel(raw?: unknown): ProficiencyLevel {
  if (raw === 'beginner' || raw === 'intermediate' || raw === 'advanced') {
    return raw;
  }
  return 'intermediate';
}

function buildGeminiAuthHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey.startsWith('ya29.')) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  } else {
    headers['x-goog-api-key'] = apiKey;
  }
  return headers;
}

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

  return stripped
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && /[\u0600-\u06FF]/.test(line))
    .map((line) => line.replace(/^[A-Za-z0-9\s._\-–—:|]+(?=\s*[\u0600-\u06FF])/, '').trim())
    .filter((line) => /[\u0600-\u06FF]/.test(line))
    .join('\n')
    .trim();
}

function normalizeExampleDedupKey(arabic: string): string {
  return stripTashkeel(arabic)
    .replace(/[.,،؛:؟!«»"'()[\]\-—]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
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

async function parseRequestSourceObj(
  request: Request,
  url: URL
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  const queryObj: Record<string, unknown> = {};
  url.searchParams.forEach((value, key) => {
    queryObj[key] = value;
  });

  if (request.method === 'GET' || request.method === 'HEAD') {
    return { ok: true, data: queryObj };
  }

  const rawText = await request.text().catch(() => '');
  if (!rawText.trim()) {
    return { ok: true, data: queryObj };
  }

  try {
    const parsed = JSON.parse(rawText) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, data: { ...queryObj, ...(parsed as Record<string, unknown>) } };
    }
    return { ok: false, error: 'Request JSON body must be an object.' };
  } catch {
    return { ok: false, error: 'Invalid JSON request body.' };
  }
}

const WORKER_TEXT_MODEL_FALLBACK_ORDER = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];

const workerWordCache = new Map<string, WordAnalysis>();
const workerLessonPhrasesCache = new Map<string, DetectedArabicPhrase[]>();
const workerTtsCache = new Map<string, { bytes: Uint8Array; contentType: string }>();
const workerTtsFallbackCache = new Map<
  string,
  { bytes: Uint8Array; contentType: string; expiresAt: number }
>();
let workerGeminiTtsCooldownUntil = 0;

function setWorkerWordCache(key: string, value: WordAnalysis): void {
  if (workerWordCache.size >= 400) {
    const oldest = workerWordCache.keys().next().value;
    if (oldest) workerWordCache.delete(oldest);
  }
  workerWordCache.set(key, value);
}

function setWorkerTtsCache(
  key: string,
  entry: { bytes: Uint8Array; contentType: string }
): void {
  if (workerTtsCache.size >= 250) {
    const oldest = workerTtsCache.keys().next().value;
    if (oldest) workerTtsCache.delete(oldest);
  }
  workerTtsCache.set(key, entry);
}

function setWorkerTtsFallbackCache(
  key: string,
  entry: { bytes: Uint8Array; contentType: string }
): void {
  if (workerTtsFallbackCache.size >= 100) {
    const oldest = workerTtsFallbackCache.keys().next().value;
    if (oldest) workerTtsFallbackCache.delete(oldest);
  }
  workerTtsFallbackCache.set(key, {
    ...entry,
    expiresAt: Date.now() + 90_000,
  });
}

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

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function ensureWavBytes(rawBytes: Uint8Array, mimeType?: string): Uint8Array {
  if (
    rawBytes.byteLength >= 4 &&
    rawBytes[0] === 0x52 &&
    rawBytes[1] === 0x49 &&
    rawBytes[2] === 0x46 &&
    rawBytes[3] === 0x46
  ) {
    return rawBytes;
  }

  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);

  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  header[0] = 0x52; // R
  header[1] = 0x49; // I
  header[2] = 0x46; // F
  header[3] = 0x46; // F
  view.setUint32(4, 36 + rawBytes.byteLength, true);
  header[8] = 0x57; // W
  header[9] = 0x41; // A
  header[10] = 0x56; // V
  header[11] = 0x45; // E
  header[12] = 0x66; // f
  header[13] = 0x6d; // m
  header[14] = 0x74; // t
  header[15] = 0x20; // space
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  header[36] = 0x64; // d
  header[37] = 0x61; // a
  header[38] = 0x74; // t
  header[39] = 0x61; // a
  view.setUint32(40, rawBytes.byteLength, true);

  return concatUint8Arrays([header, rawBytes]);
}

function audioBytesResponse(
  bytes: Uint8Array,
  contentType: string,
  ttsSource: 'gemini' | 'fallback',
  cacheControl: string,
  extraMeta?: {
    model?: string;
    fallbackReason?: string;
    cacheStatus?: 'HIT' | 'MISS';
    cacheDebug?: string;
  }
): Response {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const headers: Record<string, string> = {
    'Content-Type': contentType,
    'X-Qalam-Tts-Source': ttsSource,
    'Cache-Control': cacheControl,
    ...CORS_HEADERS,
  };
  if (extraMeta?.model) {
    headers['X-Qalam-Tts-Model'] = extraMeta.model;
  }
  if (extraMeta?.fallbackReason) {
    headers['X-Qalam-Tts-Fallback-Reason'] = extraMeta.fallbackReason;
  }
  if (extraMeta?.cacheStatus) {
    headers['X-TTS-Cache'] = extraMeta.cacheStatus;
  }
  if (extraMeta?.cacheDebug) {
    headers['X-Qalam-Cache-Debug'] = extraMeta.cacheDebug;
  }
  return new Response(copy.buffer, {
    status: 200,
    headers,
  });
}

const SUPABASE_TTS_CACHE_BUCKET = 'qalam-tts-cache';

interface WorkerSupabaseStorageConfig {
  supabaseUrl: string;
  apiKey: string;
  hasServiceKey: boolean;
}

interface WorkerSupabaseStorageResolution {
  cfg: WorkerSupabaseStorageConfig | null;
  debugReason?: 'missing-url' | 'missing-service-key';
}

async function resolveWorkerEnvString(value: unknown): Promise<string> {
  if (typeof value === 'string') return value.trim();
  if (value && typeof value === 'object') {
    const binding = value as WorkerSecretBinding;
    if (typeof binding.get === 'function') {
      try {
        const fetched = await binding.get();
        if (typeof fetched === 'string') return fetched.trim();
      } catch {
        return '';
      }
    }
    if (typeof binding.value === 'string') return binding.value.trim();
    if (typeof binding.secret === 'string') return binding.secret.trim();
  }
  return '';
}

async function getWorkerSupabaseStorageConfig(
  env: WorkerEnv
): Promise<WorkerSupabaseStorageResolution> {
  const supabaseUrl = (
    (await resolveWorkerEnvString(env?.SUPABASE_URL)) ||
    (await resolveWorkerEnvString(env?.VITE_SUPABASE_URL))
  )
    .replace(/\/+$/, '')
    .replace(/\/storage\/v1$/i, '');
  if (!supabaseUrl) {
    return { cfg: null, debugReason: 'missing-url' };
  }

  const serviceKey = await resolveWorkerEnvString(env?.SUPABASE_SERVICE_ROLE_KEY);
  const anonKey =
    (await resolveWorkerEnvString(env?.VITE_SUPABASE_ANON_KEY)) ||
    (await resolveWorkerEnvString(env?.SUPABASE_ANON_KEY));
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

function sanitizeStorageObjectKey(objectPath: string): string {
  const segments = objectPath
    .split('/')
    .map((segment) =>
      segment
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, '')
        .replace(/^\.+$/, '')
    )
    .filter(Boolean);
  return segments.join('/');
}

function encodeStoragePath(objectPath: string): string {
  return sanitizeStorageObjectKey(objectPath)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function formatSupabaseErrorDetail(rawText: string): string {
  if (!rawText) return '';
  let candidate = rawText;
  try {
    const parsed = JSON.parse(rawText) as {
      error?: unknown;
      message?: unknown;
      statusCode?: unknown;
    };
    const parts = [parsed.error, parsed.message]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim());
    if (parts.length > 0) {
      candidate = parts[0];
    }
  } catch {
    // Plain text error body
  }
  return candidate
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function isSupabaseNotFoundResponse(status: number, rawText: string): boolean {
  if (status === 404) return true;
  if (status === 400 && rawText) {
    if (/"statusCode"\s*:\s*"?404"?/i.test(rawText)) return true;
    if (/not[_\s-]*found|object not found/i.test(rawText)) return true;
  }
  return false;
}

interface CanonicalTtsCacheDescriptor {
  l1Key: string;
  storagePath: string;
  hashHex: string;
}

async function buildCanonicalTtsCacheDescriptor(params: {
  text: string;
  level: 'beginner' | 'intermediate' | 'advanced';
  mode: 'word' | 'example' | 'sentence';
  pace: 'slow' | 'medium' | 'natural';
  speed?: string;
  model: string;
  voice: string;
  style?: string;
  format: string;
}): Promise<CanonicalTtsCacheDescriptor> {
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

interface SupabaseTtsReadResult {
  audio: { bytes: Uint8Array; contentType: string } | null;
  debugReason: string;
  matchedPath?: string;
}

const DEFAULT_TTS_STYLE_HINTS = new Set(
  [
    'Natural, effortless, fluent Modern Standard Arabic pronunciation of an eloquent native speaker at normal everyday tempo. Articulate every letter and harakah crisply with zero artificial slowdown, ending cleanly in pausal form.',
    'Fluent, expressive Modern Standard Arabic reading at the natural everyday speaking cadence of an eloquent native speaker—smooth, connected phrasing with accurate diacritics and zero artificial slowdown.',
    'Calm, deliberate, unhurried Modern Standard Arabic learner pronunciation. Articulate every letter cleanly from start to finish with zero clipping, honoring every Fatha, Kasra, Damma, Shaddah, and Sukun, and ending cleanly on the final consonant without adding trailing case vowels.',
    'Calm, warm, unhurried Modern Standard Arabic reading for beginners, articulating every word and visible diacritic clearly without rushing.',
    'Balanced, clear, fluid Modern Standard Arabic pronunciation at a comfortable everyday pace. Articulate every letter and visible diacritic cleanly, ending in pausal form with zero clipping.',
    'Smooth, warm, articulate Modern Standard Arabic reading at a balanced intermediate pace with natural phrasing and clear diacritics.',
  ].map((s) => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase())
);

function isBuiltInDefaultTtsStyle(rawStyle: string): boolean {
  if (!rawStyle) return true;
  if (/at normal tempo/i.test(rawStyle)) return true;
  const normalized = rawStyle.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  return DEFAULT_TTS_STYLE_HINTS.has(normalized);
}

async function fetchStorageObjectBytes(
  url: string,
  headers: Record<string, string>,
  hasServiceKey: boolean,
  timeoutMs = 3000
): Promise<SupabaseTtsReadResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      if (isSupabaseNotFoundResponse(resp.status, errText)) {
        return { audio: null, debugReason: 'read-404' };
      }
      if ((resp.status === 401 || resp.status === 403) && !hasServiceKey) {
        return { audio: null, debugReason: `read-${resp.status}-no-service-key` };
      }
      if (resp.status === 400) {
        const detail = formatSupabaseErrorDetail(errText);
        return {
          audio: null,
          debugReason: detail ? `read-400:${detail}` : 'read-400',
        };
      }
      return { audio: null, debugReason: `read-${resp.status}` };
    }
    const buffer = await resp.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength <= 44) {
      return { audio: null, debugReason: 'read-too-short' };
    }
    const rawContentType = resp.headers.get('content-type') || '';
    const contentType = /^audio\//i.test(rawContentType) ? rawContentType : 'audio/wav';
    return { audio: { bytes, contentType }, debugReason: 'read-hit' };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { audio: null, debugReason: 'read-timeout' };
    }
    return { audio: null, debugReason: 'read-error' };
  } finally {
    clearTimeout(timer);
  }
}

async function readTtsAudioFromSupabaseStorage(
  cfg: WorkerSupabaseStorageConfig | null,
  candidatePaths: string[]
): Promise<SupabaseTtsReadResult> {
  if (!cfg || !cfg.supabaseUrl) return { audio: null, debugReason: 'missing-url' };

  const uniquePaths = Array.from(
    new Set(
      candidatePaths
        .map((p) => sanitizeStorageObjectKey(p))
        .filter((p) => p.length > 0)
    )
  );
  if (uniquePaths.length === 0) {
    return { audio: null, debugReason: 'missing-object-path' };
  }

  let primaryFailure = 'read-404';
  for (let i = 0; i < uniquePaths.length; i += 1) {
    const safeKey = uniquePaths[i];
    const encodedPath = encodeStoragePath(safeKey);
    const publicUrl = `${cfg.supabaseUrl}/storage/v1/object/public/${SUPABASE_TTS_CACHE_BUCKET}/${encodedPath}`;

    // Always try the direct public bucket URL first (works even without service/anon keys)
    const publicRes = await fetchStorageObjectBytes(publicUrl, {}, cfg.hasServiceKey, 2800);
    if (publicRes.audio) {
      return { ...publicRes, debugReason: 'read-hit', matchedPath: safeKey };
    }

    let lastFailure = publicRes.debugReason;

    // Fallback to authenticated endpoint when a key is available (covers private buckets)
    if (cfg.apiKey && (cfg.hasServiceKey || publicRes.debugReason !== 'read-404')) {
      const authUrl = `${cfg.supabaseUrl}/storage/v1/object/${SUPABASE_TTS_CACHE_BUCKET}/${encodedPath}`;
      const authRes = await fetchStorageObjectBytes(
        authUrl,
        {
          apikey: cfg.apiKey,
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        cfg.hasServiceKey,
        2800
      );
      if (authRes.audio) {
        return { ...authRes, debugReason: 'read-hit', matchedPath: safeKey };
      }
      lastFailure = authRes.debugReason;
    }

    if (i === 0) {
      primaryFailure = lastFailure;
    } else if (primaryFailure === 'read-404' && lastFailure !== 'read-404') {
      primaryFailure = lastFailure;
    }

    // Don't waste extra round-trips probing alternate keys on hard auth/timeout errors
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

function normalizeTtsUploadContentType(rawContentType: string, safeKey: string): string {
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

function isSupabaseDuplicateResponse(status: number, rawText: string): boolean {
  if (status === 409) return true;
  if (status === 400 && rawText) {
    if (/"statusCode"\s*:\s*"?409"?/i.test(rawText)) return true;
    if (/duplicate|already\s*exists|resource\s*already\s*exists/i.test(rawText)) return true;
  }
  return false;
}

function isSupabaseMimeErrorResponse(rawText: string): boolean {
  return Boolean(rawText && /mime|content[-_\s]*type|invalid_mime_type|not supported/i.test(rawText));
}

async function uploadTtsAudioToSupabaseStorage(
  cfg: WorkerSupabaseStorageConfig | null,
  missingReason: string | undefined,
  objectPath: string,
  bytes: Uint8Array,
  contentType: string
): Promise<string> {
  if (!cfg || !cfg.supabaseUrl) return missingReason || 'missing-url';
  if (!cfg.apiKey) return missingReason || 'missing-service-key';
  const safeKey = sanitizeStorageObjectKey(objectPath);
  if (!safeKey) return 'missing-object-path';
  if (bytes.byteLength <= 44) return 'audio-too-short';

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const encodedPath = encodeStoragePath(safeKey);
  const uploadUrl = `${cfg.supabaseUrl}/storage/v1/object/${SUPABASE_TTS_CACHE_BUCKET}/${encodedPath}`;
  const normalizedMime = normalizeTtsUploadContentType(contentType, safeKey);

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
        body: copy.buffer,
        signal: controller.signal,
      });
      if (resp.ok) {
        return { ok: true, status: resp.status, errText: '' };
      }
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

  // Handle already-existing object or strict POST upsert rejection via PUT retry
  if (res.status === 409 || res.status === 400) {
    const wasDuplicate = isSupabaseDuplicateResponse(res.status, res.errText);
    const wasMimeError = isSupabaseMimeErrorResponse(res.errText);

    if (wasDuplicate) {
      const putRes = await attemptUpload('PUT', normalizedMime);
      if (putRes.ok || isSupabaseDuplicateResponse(putRes.status, putRes.errText)) {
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
        if (mimeRes.ok || isSupabaseDuplicateResponse(mimeRes.status, mimeRes.errText)) {
          return 'ok';
        }
        res = mimeRes;
        if (res.timedOut || res.status === -1 || res.status === 401 || res.status === 403) {
          break;
        }
      }
    } else {
      const putRes = await attemptUpload('PUT', normalizedMime);
      if (putRes.ok || isSupabaseDuplicateResponse(putRes.status, putRes.errText)) {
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
    const detail = formatSupabaseErrorDetail(res.errText);
    return detail ? `upload-400:${detail}` : 'upload-400';
  }
  return `upload-${res.status}`;
}

function extractInteractionsAudio(outer: unknown): { data: string; mimeType?: string } | null {
  if (!outer || typeof outer !== 'object') return null;
  const obj = outer as {
    output_audio?: { data?: string; mime_type?: string; mimeType?: string };
    outputs?: Array<{ type?: string; data?: string; mime_type?: string; mimeType?: string }>;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; data?: string; mime_type?: string; mimeType?: string }>;
    }>;
  };

  if (obj.output_audio?.data) {
    return {
      data: obj.output_audio.data,
      mimeType: obj.output_audio.mime_type || obj.output_audio.mimeType,
    };
  }

  if (Array.isArray(obj.outputs)) {
    for (let i = obj.outputs.length - 1; i >= 0; i -= 1) {
      const item = obj.outputs[i];
      if (item?.type === 'audio' && item.data) {
        return { data: item.data, mimeType: item.mime_type || item.mimeType };
      }
    }
  }

  if (Array.isArray(obj.steps)) {
    for (let i = obj.steps.length - 1; i >= 0; i -= 1) {
      const step = obj.steps[i];
      if (step?.type === 'user_input') break;
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (let j = step.content.length - 1; j >= 0; j -= 1) {
          const item = step.content[j];
          if (item?.type === 'audio' && item.data) {
            return { data: item.data, mimeType: item.mime_type || item.mimeType };
          }
        }
      }
    }
  }

  return null;
}

function extractInteractionsText(outer: unknown): string {
  if (!outer || typeof outer !== 'object') return '';
  const obj = outer as {
    output_text?: string;
    outputs?: Array<{ type?: string; text?: string }>;
    steps?: Array<{
      type?: string;
      content?: Array<{ type?: string; text?: string }>;
    }>;
  };
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const joined = obj.outputs
      .filter((item) => item?.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text || '')
      .join('\n')
      .trim();
    if (joined) return joined;
  }
  if (Array.isArray(obj.steps)) {
    for (let i = obj.steps.length - 1; i >= 0; i -= 1) {
      const step = obj.steps[i];
      if (step?.type === 'user_input') break;
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        const joined = step.content
          .filter((c) => c?.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text || '')
          .join('\n')
          .trim();
        if (joined) return joined;
      }
    }
  }
  return '';
}

function parseGeminiErrorMessage(rawText: string, status: number): string {
  const fallback = `HTTP ${status}`;
  if (!rawText) return fallback;
  try {
    const parsed = JSON.parse(rawText) as { error?: { message?: string }; message?: string };
    const msg = parsed?.error?.message || parsed?.message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg.trim().slice(0, 260);
    }
  } catch {
    // Keep trimmed plain text
  }
  return rawText.trim().slice(0, 260) || fallback;
}

async function runWorkerGeminiTextJson<T>(params: {
  apiKey: string;
  prompt: string;
  systemInstruction?: string;
  preferredModels?: string[];
  responseJsonSchema?: Record<string, unknown>;
  timeoutMs?: number;
  maxOutputTokens?: number;
}): Promise<{
  data: T | null;
  modelUsed?: string;
  quotaExceeded?: boolean;
  errorStatus?: number;
  errorMessage?: string;
}> {
  const modelsToTry = params.preferredModels?.length
    ? params.preferredModels
    : WORKER_TEXT_MODEL_FALLBACK_ORDER;
  const headers = buildGeminiAuthHeaders(params.apiKey);
  const timeoutMs = params.timeoutMs ?? 13000;

  let lastStatus = 502;
  let lastMessage = 'Gemini API request failed.';

  for (const modelName of modelsToTry) {
    const useInteractions = modelName.startsWith('gemini-4') || modelName.startsWith('gemini-3');

    if (useInteractions) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const interactionBody: Record<string, unknown> = {
          model: modelName,
          input: params.prompt,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            ...(params.responseJsonSchema ? { schema: params.responseJsonSchema } : {}),
          },
          generation_config: {
            thinking_level: modelName.startsWith('gemini-4') ? 'low' : 'minimal',
          },
          store: false,
        };
        if (params.systemInstruction) {
          interactionBody.system_instruction = params.systemInstruction;
        }

        const upstream = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/interactions',
          {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify(interactionBody),
          }
        );
        const rawText = await upstream.text().catch(() => '');
        if (!upstream.ok) {
          lastStatus = upstream.status;
          lastMessage = parseGeminiErrorMessage(rawText, upstream.status);
          if (upstream.status === 429) {
            return {
              data: null,
              quotaExceeded: true,
              errorStatus: 429,
              errorMessage: lastMessage,
            };
          }
          if (upstream.status === 401 || upstream.status === 403) {
            return {
              data: null,
              errorStatus: upstream.status,
              errorMessage: lastMessage,
            };
          }
          // Fall through to :generateContent on 400/404/5xx if applicable
        } else {
          const outer = JSON.parse(rawText) as unknown;
          const innerText = extractInteractionsText(outer);
          const parsed = parseModelJsonSafe<T>(innerText);
          if (parsed !== null) {
            return { data: parsed, modelUsed: modelName };
          }
          lastMessage = 'Empty or unparseable JSON response from Gemini Interactions API.';
        }
      } catch (err) {
        lastMessage =
          err instanceof Error && err.name === 'AbortError'
            ? 'TIMEOUT_UPSTREAM'
            : err instanceof Error
              ? err.message
              : String(err);
      } finally {
        clearTimeout(timer);
      }
    }

    // Standard generateContent path (fallback for 2.5 models or if Interactions endpoint returned 400/404)
    const generationConfig: Record<string, unknown> = {
      maxOutputTokens: params.maxOutputTokens ?? 4096,
      responseMimeType: 'application/json',
    };
    if (params.responseJsonSchema) {
      generationConfig.responseJsonSchema = params.responseJsonSchema;
    }

    const payload: Record<string, unknown> = {
      contents: [{ role: 'user', parts: [{ text: params.prompt }] }],
      generationConfig,
    };
    if (params.systemInstruction) {
      payload.systemInstruction = {
        parts: [{ text: params.systemInstruction }],
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
        {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify(payload),
        }
      );
      const rawText = await upstream.text().catch(() => '');
      if (!upstream.ok) {
        lastStatus = upstream.status;
        lastMessage = parseGeminiErrorMessage(rawText, upstream.status);
        if (upstream.status === 429) {
          return {
            data: null,
            quotaExceeded: true,
            errorStatus: 429,
            errorMessage: lastMessage,
          };
        }
        if (upstream.status === 401 || upstream.status === 403) {
          return {
            data: null,
            errorStatus: upstream.status,
            errorMessage: lastMessage,
          };
        }
        continue;
      }

      const outer = JSON.parse(rawText) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const innerText = outer?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = parseModelJsonSafe<T>(innerText);
      if (parsed !== null) {
        return { data: parsed, modelUsed: modelName };
      }
      lastMessage = 'Empty or unparseable JSON response from Gemini API.';
    } catch (err) {
      lastMessage =
        err instanceof Error && err.name === 'AbortError'
          ? 'TIMEOUT_UPSTREAM'
          : err instanceof Error
            ? err.message
            : String(err);
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    data: null,
    errorStatus: lastStatus,
    errorMessage: lastMessage,
  };
}

async function handleWorkerTtsRequest(
  request: Request,
  url: URL,
  env: WorkerEnv,
  ctx?: WorkerExecutionContext
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return methodNotAllowedResponse(request.method, ['GET', 'POST']);
  }

  const parsedSource = await parseRequestSourceObj(request, url);
  if (!parsedSource.ok) {
    return jsonResponse({ error: parsedSource.error }, 400);
  }
  const sourceObj = parsedSource.data;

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
    Boolean(rawStyle) && !isBuiltInDefaultTtsStyle(rawStyle);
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
    return jsonResponse({ error: 'Arabic text is required for TTS.' }, 400);
  }

  const cacheDescriptor = await buildCanonicalTtsCacheDescriptor({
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

  // Build deduplicated read candidates to match both canonical `tts/<hash>.wav` and
  // any previously uploaded legacy style/level object keys without changing the upload key.
  const storageCandidatePaths: string[] = [
    storageObjectPath,
    `tts/${level}/${cacheDescriptor.hashHex}.${audioFormat}`,
  ];
  if (rawStyle && !hasExplicitCustomStyle && !/at normal tempo/i.test(rawStyle)) {
    const legacyStyleDescriptor = await buildCanonicalTtsCacheDescriptor({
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
    await getWorkerSupabaseStorageConfig(env);
  let storageReadDebug: string = storageConfigMissingReason || 'missing-url';
  if (supabaseStorageCfg) {
    try {
      const storageLookup = await readTtsAudioFromSupabaseStorage(
        supabaseStorageCfg,
        storageCandidatePaths
      );
      storageReadDebug = storageLookup.debugReason;
      if (storageLookup.audio) {
        setWorkerTtsCache(cacheKey, storageLookup.audio);
        return audioBytesResponse(
          storageLookup.audio.bytes,
          storageLookup.audio.contentType,
          'gemini',
          'public, max-age=86400',
          { cacheStatus: 'HIT', cacheDebug: 'read-hit' }
        );
      }
      if (
        storageReadDebug === 'read-404' &&
        hasExplicitCustomStyle &&
        rawStyle.length > 0
      ) {
        storageReadDebug = 'key-mismatch';
      }
    } catch {
      storageReadDebug = 'read-error';
      // Safe fallback: proceed to in-memory cache / Gemini TTS if Storage lookup fails
    }
  }

  // 2. Check L1 worker memory cache before cooldown or Gemini
  const cachedAudio = workerTtsCache.get(cacheKey);
  if (cachedAudio) {
    return audioBytesResponse(
      cachedAudio.bytes,
      cachedAudio.contentType,
      'gemini',
      'public, max-age=86400',
      { cacheStatus: 'HIT', cacheDebug: 'memory-hit' }
    );
  }

  const { apiKey } = await resolveWorkerGeminiKey(env);
  let fallbackReason = !apiKey
    ? 'missing_key'
    : Date.now() < workerGeminiTtsCooldownUntil
      ? 'cooldown'
      : cleanText.length > 900
        ? 'text_too_long'
        : 'none';
  const canAttemptGeminiTts =
    Boolean(apiKey) && Date.now() >= workerGeminiTtsCooldownUntil && cleanText.length <= 900;

  if (canAttemptGeminiTts && apiKey) {
    const primaryTimeoutMs =
      mode === 'word' ? 7500 : cleanText.length > 420 ? 15000 : 10500;
    const secondaryTimeoutMs =
      mode === 'word' ? 6500 : cleanText.length > 420 ? 12000 : 8500;
    const headers = buildGeminiAuthHeaders(apiKey);

    // Primary: Gemini 3.8 Neural TTS via /v1beta/interactions (supports speech_metadata + WAV output)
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
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), attempt.timeoutMs);
      try {
        const inputPayload = attempt.withMetadata
          ? [
              {
                type: 'text',
                text: cleanText,
                annotations: [
                  {
                    type: 'speech_metadata',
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

        const upstream = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/interactions',
          {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              model: attempt.model,
              input: inputPayload,
              response_format: { type: 'audio' },
              generation_config: {
                speech_config: [{ voice: 'Kore' }],
              },
              store: false,
            }),
          }
        );

        const text = await upstream.text().catch(() => '');
        if (!upstream.ok) {
          if (
            upstream.status === 401 ||
            upstream.status === 403 ||
            /UNAUTHENTICATED|API_KEY_SERVICE_BLOCKED|API keys are not supported/i.test(text)
          ) {
            workerGeminiTtsCooldownUntil = Date.now() + 5 * 60 * 1000;
            fallbackReason = `auth_${upstream.status}`;
            break;
          }
          if (upstream.status === 429 || isGeminiQuotaError(text)) {
            workerGeminiTtsCooldownUntil = Date.now() + extractQuotaCooldownMs(text);
            fallbackReason = 'quota_429';
            break;
          }
          if (upstream.status >= 500) {
            skipPlainMetadataRetry = true;
          }
          fallbackReason = `interactions_${upstream.status}`;
          continue;
        }

        const outer = JSON.parse(text) as unknown;
        const inlineAudio = extractInteractionsAudio(outer);
        if (inlineAudio?.data) {
          const rawBytes = base64ToUint8Array(inlineAudio.data);
          const wavBytes = ensureWavBytes(rawBytes, inlineAudio.mimeType);
          if (wavBytes.byteLength > 44) {
            setWorkerTtsCache(cacheKey, { bytes: wavBytes, contentType: 'audio/wav' });
            const cacheDebug = await uploadTtsAudioToSupabaseStorage(
              supabaseStorageCfg,
              storageConfigMissingReason,
              storageObjectPath,
              wavBytes,
              'audio/wav'
            );
            return audioBytesResponse(
              wavBytes,
              'audio/wav',
              'gemini',
              'public, max-age=86400',
              { model: attempt.model, cacheStatus: 'MISS', cacheDebug }
            );
          }
        }
        fallbackReason = 'empty_interaction_audio';
      } catch (err) {
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        if (isTimeout) {
          skipPlainMetadataRetry = true;
        }
        fallbackReason = isTimeout ? 'timeout' : 'network_error';
      } finally {
        clearTimeout(timer);
      }
    }

    // Secondary Neural Fallback: gemini-2.5-flash-preview-tts via :generateContent (when interactions didn't short-circuit on auth/quota)
    if (fallbackReason !== 'auth_401' && fallbackReason !== 'auth_403' && fallbackReason !== 'quota_429') {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), secondaryTimeoutMs);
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

        const upstream = await fetch(
          'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent',
          {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: promptText }] }],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: 'Kore' },
                  },
                },
              },
            }),
          }
        );

        const text = await upstream.text().catch(() => '');
        if (upstream.ok) {
          const outer = JSON.parse(text) as {
            candidates?: Array<{
              content?: {
                parts?: Array<{
                  inlineData?: { data?: string; mimeType?: string };
                }>;
              };
            }>;
          };
          const inlineAudio = outer?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
          if (inlineAudio?.data) {
            const rawBytes = base64ToUint8Array(inlineAudio.data);
            const wavBytes = ensureWavBytes(rawBytes, inlineAudio.mimeType);
            if (wavBytes.byteLength > 44) {
              setWorkerTtsCache(cacheKey, { bytes: wavBytes, contentType: 'audio/wav' });
              const cacheDebug = await uploadTtsAudioToSupabaseStorage(
                supabaseStorageCfg,
                storageConfigMissingReason,
                storageObjectPath,
                wavBytes,
                'audio/wav'
              );
              return audioBytesResponse(
                wavBytes,
                'audio/wav',
                'gemini',
                'public, max-age=86400',
                { model: 'gemini-2.5-flash-preview-tts', cacheStatus: 'MISS', cacheDebug }
              );
            }
          }
        } else if (upstream.status === 429 || isGeminiQuotaError(text)) {
          workerGeminiTtsCooldownUntil = Date.now() + extractQuotaCooldownMs(text);
          fallbackReason = 'quota_429';
        } else {
          fallbackReason = `tts_${upstream.status}`;
        }
      } catch {
        // Proceed to Google TTS fallback
      } finally {
        clearTimeout(timer);
      }
    }
  }

  const fallbackCacheDebug =
    fallbackReason === 'quota_429'
      ? `${storageReadDebug};quota_429`
      : fallbackReason === 'cooldown'
        ? `${storageReadDebug};cooldown`
        : `${storageReadDebug};skipped-fallback`;

  const cachedFallback = workerTtsFallbackCache.get(cacheKey);
  if (cachedFallback && cachedFallback.expiresAt > Date.now()) {
    return audioBytesResponse(
      cachedFallback.bytes,
      cachedFallback.contentType,
      'fallback',
      'no-store',
      { fallbackReason, cacheDebug: fallbackCacheDebug }
    );
  }

  try {
    const chunks = splitTextForTts(cleanText);
    const buffers: Uint8Array[] = [];

    for (const chunk of chunks) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=ar&client=tw-ob`;
        const upstream = await fetch(ttsUrl, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
        });
        if (!upstream.ok) {
          throw new Error(`TTS upstream error: ${upstream.status}`);
        }
        const buf = await upstream.arrayBuffer();
        buffers.push(new Uint8Array(buf));
      } finally {
        clearTimeout(timer);
      }
    }

    const merged = concatUint8Arrays(buffers);
    if (merged.byteLength === 0) {
      throw new Error('Empty TTS audio response.');
    }

    setWorkerTtsFallbackCache(cacheKey, { bytes: merged, contentType: 'audio/mpeg' });
    return audioBytesResponse(merged, 'audio/mpeg', 'fallback', 'no-store', {
      fallbackReason,
      cacheDebug: fallbackCacheDebug,
    });
  } catch {
    return jsonResponse(
      { error: 'Arabic TTS audio stream is currently unavailable.' },
      502
    );
  }
}

async function handleWorkerWordAnalyze(
  request: Request,
  url: URL,
  env: WorkerEnv
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'POST') {
    return methodNotAllowedResponse(request.method, ['GET', 'POST']);
  }

  const parsedSource = await parseRequestSourceObj(request, url);
  if (!parsedSource.ok) {
    return jsonResponse({ error: parsedSource.error }, 400);
  }
  const sourceObj = parsedSource.data;

  const rawWord = sourceObj.word;
  if (!rawWord || typeof rawWord !== 'string' || !rawWord.trim()) {
    return jsonResponse({ error: 'An Arabic word is required.' }, 400);
  }

  const trimmedWord = rawWord.trim();
  const rawContext = sourceObj.contextSentence;
  const trimmedContext =
    typeof rawContext === 'string' && rawContext.trim() ? rawContext.trim() : trimmedWord;
  const targetLevel = normalizeProficiencyLevel(sourceObj.level);
  const rawIsPhrase = sourceObj.isPhrase;
  const parsedIsPhrase =
    typeof rawIsPhrase === 'string'
      ? rawIsPhrase.trim().toLowerCase() === 'true' || rawIsPhrase.trim() === '1'
      : Boolean(rawIsPhrase);
  const isMultiWordPhrase =
    parsedIsPhrase || stripTashkeel(trimmedWord).replace(/\s+/g, ' ').trim().includes(' ');
  const phraseCategory =
    typeof sourceObj.phraseCategory === 'string'
      ? (sourceObj.phraseCategory as PhraseCategory)
      : undefined;

  const rawBypassCache = sourceObj.bypassCache;
  const bypassCache =
    typeof rawBypassCache === 'string'
      ? rawBypassCache.trim().toLowerCase() === 'true' || rawBypassCache.trim() === '1'
      : Boolean(rawBypassCache);

  const cacheKey = `v3::${targetLevel}::${isMultiWordPhrase ? 'phr' : 'w'}::${normalizeArabicWord(trimmedWord)}::${trimmedContext.slice(0, 80)}`;
  if (!bypassCache) {
    const cached = workerWordCache.get(cacheKey);
    if (cached && cached.source === 'gemini') {
      return jsonResponse({ ...cached, source: 'cache' });
    }
  }

  const { apiKey } = await resolveWorkerGeminiKey(env);
  if (!apiKey) {
    const fallback = buildResilientWordAnalysis(
      trimmedWord,
      trimmedContext,
      'Missing GEMINI_API_KEY on Worker. Using built-in Arabic analysis.',
      targetLevel
    );
    return jsonResponse(fallback);
  }

  try {
    const includeSimpleArabicMeaning =
      targetLevel === 'intermediate' || targetLevel === 'advanced';
    const curatedSeed = isMultiWordPhrase ? findCuratedPhrase(trimmedWord) : null;
    const targetPhraseHint = curatedSeed ? curatedSeed.category : phraseCategory;

    const wordAnalyzeSchema: Record<string, unknown> = {
      type: 'object',
      properties: {
        wordWithTashkeel: { type: 'string' },
        vocalizedWord: { type: 'string' },
        partOfSpeech: { type: 'string' },
        wordType: { type: 'string' },
        root: { type: 'string' },
        transliteration: { type: 'string' },
        ...(includeSimpleArabicMeaning ? { simpleArabicMeaning: { type: 'string' } } : {}),
        englishMeaning: { type: 'string' },
        examples: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              arabic: { type: 'string' },
              english: { type: 'string' },
              contextLabel: { type: 'string' },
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

    const prompt = isMultiWordPhrase
      ? `Analyze this Arabic multi-word expression, idiom, collocation, or discourse connector as ONE single cohesive unit for a ${targetLevel} learner.
Expression: "${trimmedWord}"
Context sentence: "${trimmedContext}"
${targetPhraseHint ? `Expected category hint: ${targetPhraseHint}` : ''}

${getLevelExampleInstruction(targetLevel)}

Return strict JSON with keys:
- wordWithTashkeel: FULL multi-word Arabic expression kept intact as one unit with Smart Partial Tashkeel.
- vocalizedWord: FULL Arabic expression with complete internal harakat in pausal form.
- partOfSpeech: ONE of "Idiom", "Connector", or "Phrase".
- wordType: ONE of "تعبير اصطلاحي", "أداة ربط", or "تركيب شائع".
- root: "".
- transliteration: Latin phonetic transliteration.${
          includeSimpleArabicMeaning
            ? '\n- simpleArabicMeaning: short natural Arabic explanation (4–10 simple Arabic words).'
            : ''
        }
- englishMeaning: accurate contextual English meaning of the expression as a whole unit.
- examples: array of 2 objects ({ arabic, english, contextLabel }) calibrated to ${targetLevel}.`
      : `Analyze this Arabic word for a ${targetLevel} learner.
Word: "${trimmedWord}"
Context sentence: "${trimmedContext}"

${getLevelExampleInstruction(targetLevel)}

Return strict JSON with keys:
- wordWithTashkeel: Arabic word with Smart Partial Tashkeel (vowelize final letter, Shaddah, critical Sukun).
- vocalizedWord: exact same Arabic word with COMPLETE internal harakat for audio pronunciation in PAUSAL form WITHOUT trailing case vowels or tanween on final letter.
- partOfSpeech: concise English POS (e.g. "Noun", "Verb (Present)", "Adjective", "Preposition").
- wordType: ONE of "اسم", "فعل", "حرف", "ظرف", "صفة", or "ضمير".
- root: ONLY the 3 or 4 root Arabic letters separated by " - " (e.g. "ك - ت - ب"), or "" if particle/pronoun.
- transliteration: Latin phonetic transliteration.${
          includeSimpleArabicMeaning
            ? '\n- simpleArabicMeaning: very short clear everyday Arabic explanation (3–8 Arabic words).'
            : ''
        }
- englishMeaning: accurate English meaning in the given context.
- examples: array of 2 objects ({ arabic, english, contextLabel }) using Smart Partial Tashkeel.`;

    const sdkResult = await runWorkerGeminiTextJson<
      Partial<Omit<WordAnalysis, 'word' | 'source'>> & {
        meaning?: string;
        translation?: string;
        english?: string;
        pos?: string;
      }
    >({
      apiKey,
      prompt,
      systemInstruction:
        'You are a native-speaking Arabic linguist and curriculum designer. Return strictly valid compact JSON matching the requested schema.',
      preferredModels: [
        'gemini-3.5-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-4-hydrogen',
      ],
      responseJsonSchema: wordAnalyzeSchema,
      timeoutMs: 13000,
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
      (parsed.transliteration || '').trim() || transliterateArabic(finalVocalizedWord || finalDisplayWord);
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

    setWorkerWordCache(cacheKey, result);
    return jsonResponse(result);
  } catch (err: unknown) {
    const rawMsg =
      err instanceof Error ? err.message : 'Failed to analyze Arabic word with Gemini API.';
    const isInvalidKey =
      /API key|API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED|401|403/i.test(rawMsg);
    const isQuota = isGeminiQuotaError(rawMsg);
    const isTimeout = /TIMEOUT_UPSTREAM|AbortError|timed out/i.test(rawMsg);

    const friendlyNotice = isInvalidKey
      ? 'Gemini API key was rejected on Worker.'
      : isQuota
        ? 'Gemini API free quota temporarily exceeded.'
        : isTimeout
          ? 'Gemini translation request timed out.'
          : `Gemini translation request failed (${rawMsg.slice(0, 120)}).`;

    const fallback = buildResilientWordAnalysis(
      trimmedWord,
      trimmedContext,
      `${friendlyNotice} Using built-in Arabic analysis.`,
      targetLevel
    );
    return jsonResponse({ ...fallback, geminiError: rawMsg.slice(0, 220) });
  }
}

async function handleWorkerWordAnalyzeBatch(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  if (request.method !== 'POST') {
    return methodNotAllowedResponse(request.method, ['POST']);
  }

  let bodyObj: {
    items?: Array<{
      id?: string;
      word?: string;
      contextSentence?: string;
      level?: string;
      isPhrase?: boolean;
      phraseCategory?: PhraseCategory;
    }>;
  } = {};
  try {
    bodyObj = (await request.json()) as typeof bodyObj;
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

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
    return jsonResponse({ ok: true, results: {} });
  }

  const { apiKey } = await resolveWorkerGeminiKey(env);
  if (!apiKey) {
    return jsonResponse({
      ok: false,
      notConfigured: true,
      errorMessage: 'Missing GEMINI_API_KEY on Worker.',
      results: {},
    });
  }

  const batchSchema: Record<string, unknown> = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            wordWithTashkeel: { type: 'string' },
            vocalizedWord: { type: 'string' },
            partOfSpeech: { type: 'string' },
            wordType: { type: 'string' },
            root: { type: 'string' },
            transliteration: { type: 'string' },
            simpleArabicMeaning: { type: 'string' },
            englishMeaning: { type: 'string' },
            examples: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  arabic: { type: 'string' },
                  english: { type: 'string' },
                  contextLabel: { type: 'string' },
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
    const sdkResult = await runWorkerGeminiTextJson<{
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
      prompt,
      systemInstruction:
        'You are a native-speaking Arabic linguist and curriculum designer. Analyze every item accurately in ONE compact valid JSON object matching the exact schema.',
      preferredModels: [
        'gemini-3.5-flash-lite',
        'gemini-2.5-flash',
        'gemini-2.5-flash-lite',
        'gemini-4-hydrogen',
      ],
      responseJsonSchema: batchSchema,
      timeoutMs: 22000,
      maxOutputTokens: 6144,
    });

    if (!sdkResult.data || !Array.isArray(sdkResult.data.items)) {
      return jsonResponse({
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
      setWorkerWordCache(cacheKey, analysis);
      results[id] = analysis;
    }

    return jsonResponse({
      ok: Object.keys(results).length > 0,
      modelUsed: sdkResult.modelUsed,
      results,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'Batch analysis failed.';
    return jsonResponse({
      ok: false,
      quotaExceeded: isGeminiQuotaError(rawMsg),
      errorMessage: rawMsg.slice(0, 220),
      results: {},
    });
  }
}

async function handleWorkerGeminiPing(env: WorkerEnv): Promise<Response> {
  const noCacheHeaders = {
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
  };
  const { apiKey, source: keySource, checkedSources } = await resolveWorkerGeminiKey(env);
  if (!apiKey) {
    return jsonResponse(
      {
        ok: false,
        configured: false,
        keyStatus: 'missing',
        status: 500,
        source: 'None',
        runtime: 'cloudflare-worker',
        checkedSources,
        message:
          'Worker GEMINI_API_KEY is not configured. Add it in Cloudflare Workers > Settings > Variables and Secrets.',
      },
      200,
      noCacheHeaders
    );
  }

  const headers = buildGeminiAuthHeaders(apiKey);
  let lastStatus = 502;
  let lastMessage = 'Unable to reach Gemini AI service.';

  for (const modelName of WORKER_TEXT_MODEL_FALLBACK_ORDER) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const generationConfig: Record<string, unknown> = { maxOutputTokens: 8 };
      if (modelName.startsWith('gemini-4')) {
        generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
      } else if (modelName.startsWith('gemini-3')) {
        generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
      }

      const upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
        {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
            generationConfig,
          }),
        }
      );
      const rawText = await upstream.text().catch(() => '');
      if (upstream.ok) {
        return jsonResponse(
          {
            ok: true,
            configured: true,
            status: 200,
            modelUsed: modelName,
            source: keySource,
            runtime: 'cloudflare-worker',
            message: 'Server AI connectivity verified.',
          },
          200,
          noCacheHeaders
        );
      }
      lastStatus = upstream.status;
      lastMessage = rawText || `HTTP ${upstream.status}`;
      if (upstream.status === 404 || upstream.status === 503) {
        continue;
      }
      return jsonResponse(
        {
          ok: false,
          configured: true,
          status: upstream.status,
          modelUsed: modelName,
          source: keySource,
          runtime: 'cloudflare-worker',
          message: lastMessage.slice(0, 300),
        },
        200,
        noCacheHeaders
      );
    } catch (err) {
      lastMessage = err instanceof Error ? err.message : String(err);
    } finally {
      clearTimeout(timer);
    }
  }

  return jsonResponse(
    {
      ok: false,
      configured: true,
      status: lastStatus,
      source: keySource,
      runtime: 'cloudflare-worker',
      message: lastMessage.slice(0, 300),
    },
    200,
    noCacheHeaders
  );
}

async function generateDailyCurriculumDraftsOnWorker(params: {
  env: WorkerEnv;
  dateKey: string;
  missingCounts: Record<ProficiencyLevel, number>;
  existingTopics: string[];
  clientApiKey?: string;
  uniqueSuffix?: string;
}): Promise<{
  date: string;
  lessons: Lesson[];
  source: 'gemini' | 'curated-fallback';
  modelUsed?: string;
  notice?: string;
}> {
  const { env, dateKey, missingCounts, existingTopics } = params;
  const seenTopics = buildExistingTopicSet(existingTopics);
  const { apiKey } = await resolveWorkerGeminiKey(env);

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
    const prompt = buildDailyCurriculumPrompt(dateKey, missingCounts, existingTopics);
    const headers = buildGeminiAuthHeaders(apiKey);

    for (const modelName of WORKER_TEXT_MODEL_FALLBACK_ORDER) {
      const upstreamUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
      let succeeded = false;

      const generationConfig: Record<string, unknown> = {
        maxOutputTokens: 8192,
        responseMimeType: 'application/json',
      };
      if (modelName.startsWith('gemini-4')) {
        generationConfig.thinkingConfig = { thinkingLevel: 'LOW' };
      } else {
        generationConfig.temperature = 0.7;
        if (modelName.startsWith('gemini-3')) {
          generationConfig.thinkingConfig = { thinkingLevel: 'MINIMAL' };
        }
      }

      const payload = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig,
      };

      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) {
          await waitMs(700 * attempt);
        }
        try {
          const upstream = await fetch(upstreamUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
          });
          const text = await upstream.text().catch(() => '');

          if (!upstream.ok) {
            if (upstream.status === 404) break;
            if (
              upstream.status === 503 ||
              upstream.status === 429 ||
              /"status"\s*:\s*"UNAVAILABLE"/i.test(text)
            ) {
              continue;
            }
            break;
          }

          const outer = JSON.parse(text) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const innerText = outer?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          const parsed = parseModelJsonSafe<{
            lessons?: Array<Partial<CurriculumLessonSeed>>;
          }>(innerText);

          if (Array.isArray(parsed?.lessons)) {
            for (const rawItem of parsed.lessons) {
              const lvl = rawItem.level;
              if (!lvl || !CURRICULUM_LEVELS.includes(lvl)) continue;
              if (filledCounts[lvl] >= missingCounts[lvl]) continue;
              if (!rawItem.titleAr || !rawItem.titleEn || !rawItem.textAr) continue;

              const seed: CurriculumLessonSeed = {
                level: lvl,
                topicKey: String(rawItem.topicKey || rawItem.titleEn),
                titleAr: String(rawItem.titleAr),
                titleEn: String(rawItem.titleEn),
                description: String(
                  rawItem.description || `Curated ${lvl} Arabic reading passage.`
                ),
                textAr: String(rawItem.textAr),
              };
              if (isTopicDuplicate(seed, seenTopics)) continue;

              registerSeenTopic(seed, seenTopics);
              filledCounts[lvl] += 1;
              generatedLessons.push(
                buildDailyCurriculumDraftLesson(
                  seed,
                  dateKey,
                  filledCounts[lvl],
                  params.uniqueSuffix
                )
              );
            }
            source = 'gemini';
            modelUsed = modelName;
            succeeded = true;
            break;
          }
        } catch {
          // Retry or fall back cleanly
        }
      }

      if (succeeded) break;
    }
  } else {
    notice = 'Gemini key not configured on Worker; drafted from curated Arabic bank.';
  }

  for (const level of CURRICULUM_LEVELS) {
    const remaining = Math.max(0, missingCounts[level] - filledCounts[level]);
    if (remaining > 0) {
      const seeds = selectFallbackSeedsForLevel(level, remaining, seenTopics, dateKey);
      seeds.forEach((seed) => {
        filledCounts[level] += 1;
        generatedLessons.push(
          buildDailyCurriculumDraftLesson(seed, dateKey, filledCounts[level], params.uniqueSuffix)
        );
      });
    }
  }

  return { date: dateKey, lessons: generatedLessons, source, modelUsed, notice };
}

async function persistDraftsToSupabaseIfConfigured(
  env: WorkerEnv,
  lessons: Lesson[]
): Promise<void> {
  const supabaseUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseKey = (env.SUPABASE_SERVICE_ROLE_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!supabaseUrl || !supabaseKey || lessons.length === 0) return;

  const rows = lessons.map((lesson) => {
    const titleAr = (lesson.titleAr || '').trim();
    const titleEn = (lesson.titleEn || '').trim();
    const title =
      titleAr && titleEn && titleAr !== titleEn
        ? `${titleAr} | ${titleEn}`
        : titleAr || titleEn || 'Untitled Lesson';

    return {
      id: lesson.id,
      title,
      content: lesson.textAr || '',
      level: lesson.level,
      is_public: false,
      status: 'draft',
      author_id: null,
      created_at: new Date(lesson.createdAt || Date.now()).toISOString(),
    };
  });

  await fetch(`${supabaseUrl}/rest/v1/lessons?on_conflict=id`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
      Prefer: 'resolution=merge-duplicates',
    },
    body: JSON.stringify(rows),
  }).catch(() => undefined);
}

export default {
  async scheduled(
    _event: unknown,
    env: WorkerEnv,
    ctx: { waitUntil(p: Promise<unknown>): void }
  ): Promise<void> {
    const dateKey = getDateKey();
    const task = (async () => {
      const result = await generateDailyCurriculumDraftsOnWorker({
        env,
        dateKey,
        missingCounts: {
          beginner: DAILY_CURRICULUM_QUOTA_PER_LEVEL,
          intermediate: DAILY_CURRICULUM_QUOTA_PER_LEVEL,
          advanced: DAILY_CURRICULUM_QUOTA_PER_LEVEL,
        },
        existingTopics: [],
      });
      await persistDraftsToSupabaseIfConfigured(env, result.lessons);
    })();
    ctx.waitUntil(task);
  },

  async fetch(
    request: Request,
    env: WorkerEnv,
    ctx?: WorkerExecutionContext
  ): Promise<Response> {
    const url = new URL(request.url);
    const pathname =
      url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: CORS_HEADERS,
      });
    }

    if (pathname === '/api/tts') {
      return handleWorkerTtsRequest(request, url, env, ctx);
    }

    if (pathname === '/api/word/analyze-batch') {
      return handleWorkerWordAnalyzeBatch(request, env);
    }

    if (pathname === '/api/word/analyze' || pathname === '/api/analyze') {
      return handleWorkerWordAnalyze(request, url, env);
    }

    if (pathname === '/api/gemini/status') {
      if (request.method !== 'GET' && request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['GET', 'POST']);
      }
      const { apiKey, source, checkedSources } = await resolveWorkerGeminiKey(env);
      const configured = Boolean(apiKey);
      return jsonResponse(
        {
          ok: true,
          configured,
          status: configured ? 'configured' : 'missing',
          source: configured ? source : 'None',
          runtime: 'cloudflare-worker',
          checkedSources,
          message: configured
            ? `Gemini API key resolved via ${source}.`
            : 'Gemini API key is not configured in Worker env or runtime environment.',
        },
        200,
        {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          Pragma: 'no-cache',
        }
      );
    }

    if (pathname === '/api/gemini/ping') {
      if (request.method !== 'GET' && request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['GET', 'POST']);
      }
      return handleWorkerGeminiPing(env);
    }

    if (pathname === '/api/curriculum/daily') {
      if (request.method === 'GET') {
        return jsonResponse({
          ok: true,
          date: url.searchParams.get('date') || getDateKey(),
          quotaPerLevel: DAILY_CURRICULUM_QUOTA_PER_LEVEL,
          dailyTotal: DAILY_CURRICULUM_QUOTA_PER_LEVEL * CURRICULUM_LEVELS.length,
        });
      }

      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['GET', 'POST']);
      }

      let body: {
        date?: string;
        missingCounts?: Partial<Record<ProficiencyLevel, number>>;
        existingTopics?: string[];
        apiKey?: string;
        onDemand?: boolean;
      } = {};
      try {
        const parsed = (await request.json()) as unknown;
        if (parsed && typeof parsed === 'object') {
          body = parsed as typeof body;
        }
      } catch {
        return jsonResponse({ error: { message: 'Invalid JSON request body.' } }, 400);
      }

      const dateKey =
        typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : getDateKey();

      const isOnDemand = Boolean(body.onDemand);
      const maxAllowedPerLevel = isOnDemand
        ? MAX_ON_DEMAND_CURRICULUM_PER_LEVEL
        : DAILY_CURRICULUM_QUOTA_PER_LEVEL;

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

      const result = await generateDailyCurriculumDraftsOnWorker({
        env,
        dateKey,
        missingCounts,
        existingTopics,
        clientApiKey: body.apiKey,
        uniqueSuffix: isOnDemand ? Date.now().toString(36).slice(-4) : undefined,
      });

      return jsonResponse({
        ok: true,
        date: result.date,
        lessons: result.lessons,
        generatedCount: result.lessons.length,
        source: result.source,
        modelUsed: result.modelUsed,
        notice: result.notice,
      });
    }

    if (pathname === '/api/gemini/generateContent') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }

      let rawBody: Record<string, unknown> = {};
      try {
        const parsed = (await request.json()) as unknown;
        if (parsed && typeof parsed === 'object') {
          rawBody = parsed as Record<string, unknown>;
        }
      } catch {
        return jsonResponse({ error: { message: 'Invalid JSON request body.' } }, 400);
      }

      const { apiKey } = await resolveWorkerGeminiKey(env);
      if (!apiKey) {
        return jsonResponse(
          {
            error: {
              message: 'Gemini API key is not configured on Worker (GEMINI_API_KEY).',
            },
          },
          500
        );
      }

      const requestedModel =
        typeof rawBody.model === 'string' && rawBody.model.trim()
          ? rawBody.model.trim().replace(/^models\//, '')
          : 'gemini-2.5-flash';

      const forwardPayload =
        rawBody.payload !== undefined
          ? rawBody.payload
          : (() => {
              const copy = { ...rawBody };
              delete copy.model;
              delete copy.apiKey;
              return copy;
            })();

      const isTextFallbackModel = WORKER_TEXT_MODEL_FALLBACK_ORDER.includes(requestedModel);
      const modelsToTry = isTextFallbackModel
        ? [
            requestedModel,
            ...WORKER_TEXT_MODEL_FALLBACK_ORDER.filter((m) => m !== requestedModel),
          ]
        : [requestedModel];

      const upstreamHeaders = buildGeminiAuthHeaders(apiKey);
      let lastStatus = 502;
      let lastText = '';
      let lastContentType = 'application/json; charset=utf-8';

      try {
        for (const modelName of modelsToTry) {
          const upstreamUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`;
          const upstream = await fetch(upstreamUrl, {
            method: 'POST',
            headers: upstreamHeaders,
            body: JSON.stringify(forwardPayload || {}),
          });

          const text = await upstream.text().catch(() => '');
          const contentType =
            upstream.headers.get('Content-Type') || 'application/json; charset=utf-8';

          if (upstream.ok) {
            return new Response(text, {
              status: upstream.status,
              headers: {
                'Content-Type': contentType,
                'X-Qalam-Gemini-Model': modelName,
                ...CORS_HEADERS,
              },
            });
          }

          lastStatus = upstream.status;
          lastText = text;
          lastContentType = contentType;

          if (
            isTextFallbackModel &&
            (upstream.status === 404 ||
              upstream.status === 503 ||
              /"status"\s*:\s*"UNAVAILABLE"/i.test(text))
          ) {
            continue;
          }

          return new Response(text, {
            status: upstream.status,
            headers: {
              'Content-Type': contentType,
              ...CORS_HEADERS,
            },
          });
        }

        return new Response(
          lastText ||
            JSON.stringify({
              error: { message: 'All Gemini text models were temporarily unavailable.' },
            }),
          {
            status: lastStatus,
            headers: {
              'Content-Type': lastContentType,
              ...CORS_HEADERS,
            },
          }
        );
      } catch (err) {
        return jsonResponse(
          {
            error: {
              message: err instanceof Error ? err.message : 'Upstream Gemini fetch failed.',
            },
          },
          502
        );
      }
    }

    if (pathname === '/api/lesson/phrases') {
      if (request.method !== 'GET' && request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['GET', 'POST']);
      }
      const parsedSource = await parseRequestSourceObj(request, url);
      if (!parsedSource.ok) {
        return jsonResponse({ error: parsedSource.error }, 400);
      }
      const { lessonId, textAr, level } = parsedSource.data as {
        lessonId?: string;
        textAr?: string;
        level?: string;
      };
      if (!textAr || typeof textAr !== 'string' || !textAr.trim()) {
        return jsonResponse({ error: 'Arabic text is required.' }, 400);
      }

      const targetLevel = normalizeProficiencyLevel(level);
      const curated = extractCuratedPhrasesFromText(textAr);
      const cacheKey = `${lessonId || 'custom'}::${targetLevel}::${normalizeArabicWord(textAr).slice(0, 120)}`;
      const cached = workerLessonPhrasesCache.get(cacheKey);
      if (cached) {
        return jsonResponse({ phrases: cached, source: 'cache' });
      }

      const { apiKey } = await resolveWorkerGeminiKey(env);
      if (!apiKey) {
        workerLessonPhrasesCache.set(cacheKey, curated);
        return jsonResponse({ phrases: curated, source: 'curated' });
      }

      try {
        const sentences = textAr
          .split(/[.؟!؛\n]+/)
          .map((s) => normalizeArabicPhraseTokens(s))
          .filter((t) => t.length >= 2);

        const sdkResult = await runWorkerGeminiTextJson<{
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
          prompt: `Extract the most valuable multi-word Arabic expressions (2 to 5 consecutive words) that ACTUALLY APPEAR VERBATIM in this ${targetLevel} Arabic passage.\nCategories: "idiom", "connector", "collocation".\nPassage:\n${textAr.slice(0, 2600)}\nReturn JSON { "phrases": [{ "phraseAr", "diacritizedAr", "category", "meaningEn", "simpleArabicMeaning", "transliteration", "exampleAr", "exampleEn" }] }.`,
          systemInstruction:
            'You are an Arabic corpus linguist. Extract ONLY exact verbatim 2-5 word Arabic idioms, discourse connectors, and collocations present in the passage.',
          preferredModels: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-2.5-flash-lite'],
          timeoutMs: 8500,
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
            meaningEn: (raw.meaningEn || '').trim(),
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
        if (workerLessonPhrasesCache.size >= 200) {
          const firstKey = workerLessonPhrasesCache.keys().next().value;
          if (firstKey) workerLessonPhrasesCache.delete(firstKey);
        }
        workerLessonPhrasesCache.set(cacheKey, result);
        return jsonResponse({ phrases: result, source: 'gemini' });
      } catch {
        workerLessonPhrasesCache.set(cacheKey, curated);
        return jsonResponse({ phrases: curated, source: 'curated' });
      }
    }

    if (pathname === '/api/lesson/quiz' || pathname === '/api/lesson-quiz') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }
      const parsedSource = await parseRequestSourceObj(request, url);
      if (!parsedSource.ok) {
        return jsonResponse({ error: parsedSource.error }, 400);
      }
      const { lessonId, titleEn, level, textAr, attemptNumber, previousQuestions } =
        parsedSource.data as {
          lessonId?: string;
          titleEn?: string;
          level?: string;
          textAr?: string;
          attemptNumber?: number;
          previousQuestions?: string[];
        };

      if (!textAr || typeof textAr !== 'string' || !textAr.trim()) {
        return jsonResponse(
          { error: 'Arabic passage text is required to generate a quiz.' },
          400
        );
      }

      const cleanTitle = titleEn?.trim() || 'Arabic Reading Passage';
      const safeAttempt = Math.max(1, Number(attemptNumber) || 1);
      const cleanPrevious = Array.isArray(previousQuestions)
        ? previousQuestions
            .filter((q): q is string => typeof q === 'string' && q.trim().length > 0)
            .slice(-18)
        : [];

      const { apiKey } = await resolveWorkerGeminiKey(env);
      if (apiKey) {
        const antiRepeat =
          cleanPrevious.length > 0
            ? `\nPREVIOUSLY ASKED QUESTIONS (DO NOT REPEAT):\n${cleanPrevious.map((q, i) => `${i + 1}. ${q}`).join('\n')}`
            : '';
        const sdkResult = await runWorkerGeminiTextJson<{
          questions?: Array<{
            questionEn: string;
            questionAr: string;
            options: string[];
            correctIndex: number;
            explanation: string;
          }>;
        }>({
          apiKey,
          prompt: `Create exactly 3 multiple-choice reading comprehension questions based strictly on this Arabic passage for a ${level || 'intermediate'} learner.\nTitle: "${cleanTitle}"\nArabic Text:\n"""\n${textAr.slice(0, 3000)}\n"""\nReturn JSON { "questions": [{ "questionEn", "questionAr", "options": [4 strings], "correctIndex": 0..3, "explanation" }] }.${antiRepeat}`,
          systemInstruction:
            'You are an Arabic reading comprehension assessment designer. Return exactly 3 grounded multiple-choice questions in compact JSON.',
          timeoutMs: 12000,
        });

        const parsed = sdkResult.data;
        if (parsed && Array.isArray(parsed.questions) && parsed.questions.length >= 3) {
          const nonce = Date.now().toString(36).slice(-4);
          const questions: LessonQuizQuestion[] = parsed.questions.slice(0, 3).map((q, idx) => ({
            id: `ai-q-${safeAttempt}-${idx + 1}-${nonce}`,
            questionEn: q.questionEn,
            questionAr: applySmartPartialTashkeel(q.questionAr),
            options: q.options.slice(0, 4),
            correctIndex: Math.max(0, Math.min(3, Number(q.correctIndex) || 0)),
            explanation: q.explanation,
          }));
          const payload: LessonQuizResponse = { questions, source: 'gemini' };
          return jsonResponse(payload);
        }
      }

      const fallbackPayload: LessonQuizResponse = {
        questions: generateFallbackLessonQuiz(lessonId, textAr, cleanTitle, {
          attemptNumber: safeAttempt,
          previousQuestions: cleanPrevious,
        }),
        source: 'fallback',
        notice: 'Showing built-in comprehension questions for this passage.',
      };
      return jsonResponse(fallbackPayload);
    }

    if (pathname === '/api/lesson/process') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }
      const parsedSource = await parseRequestSourceObj(request, url);
      if (!parsedSource.ok) {
        return jsonResponse({ error: parsedSource.error }, 400);
      }
      const { contentType, textAr, estimatedDuration } = parsedSource.data as {
        contentType?: string;
        textAr?: string;
        estimatedDuration?: number;
      };
      const cleanText = typeof textAr === 'string' ? textAr.trim() : '';

      if (contentType === 'video') {
        const parsedSegments = parsePastedTranscriptSegments(
          cleanText,
          Number(estimatedDuration) || 240
        );
        const maxEndSec =
          parsedSegments.length > 0
            ? Math.ceil(parsedSegments[parsedSegments.length - 1].endSec)
            : Number(estimatedDuration) || 240;
        return jsonResponse({
          formattedTextAr: parsedSegments.map((s) => s.textAr).join('\n\n'),
          transcriptSegments: parsedSegments,
          videoDurationSeconds: Math.max(Number(estimatedDuration) || 0, maxEndSec),
          description:
            'YouTube video lesson with synced Arabic transcript and Smart Partial Tashkeel.',
          source: 'fallback',
        });
      }

      return jsonResponse({
        formattedTextAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(cleanText)),
        description:
          'Reading passage formatted with Smart Partial Tashkeel for interactive word lookup.',
        source: 'fallback',
      });
    }

    if (pathname === '/api/lesson/generate') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }
      const parsedSource = await parseRequestSourceObj(request, url);
      if (!parsedSource.ok) {
        return jsonResponse({ error: parsedSource.error }, 400);
      }
      const { topic, level } = parsedSource.data as { topic?: string; level?: string };
      const cleanTopic =
        (typeof topic === 'string' ? topic.trim() : '') || 'الحياةُ اليَوميّةُ والقراءةُ';
      const targetLevel = normalizeProficiencyLevel(level);
      const { apiKey } = await resolveWorkerGeminiKey(env);

      if (apiKey) {
        const lengthGuidance =
          targetLevel === 'beginner'
            ? '70–95 Arabic words across 2 short, clear paragraphs.'
            : targetLevel === 'advanced'
              ? '130–180 Arabic words across 3 rich literary paragraphs.'
              : '100–135 Arabic words across 2–3 well-structured paragraphs.';
        const sdkResult = await runWorkerGeminiTextJson<{
          titleAr?: string;
          titleEn?: string;
          textAr?: string;
          description?: string;
        }>({
          apiKey,
          prompt: `Write an engaging original Modern Standard Arabic reading passage on "${cleanTopic}" for a ${targetLevel} learner.\nLength: ${lengthGuidance}\nApply Smart Partial Tashkeel.\nReturn JSON { "titleAr", "titleEn", "textAr", "description" }.`,
          systemInstruction:
            'You are an Arabic literature educator crafting engaging reading passages. Return clean JSON.',
          timeoutMs: 16000,
        });

        const parsed = sdkResult.data;
        if (parsed?.textAr?.trim()) {
          return jsonResponse({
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
      return jsonResponse({
        titleAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(chosen.titleAr)),
        titleEn: chosen.titleEn,
        textAr: sanitizeArabicTashkeel(applySmartPartialTashkeel(chosen.textAr)),
        description: `Custom ${targetLevel} reading passage created with Qalam Custom Reading Pack.`,
        source: 'fallback',
      });
    }

    if (pathname === '/api/word/examples') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }
      const parsedSource = await parseRequestSourceObj(request, url);
      if (!parsedSource.ok) {
        return jsonResponse({ error: parsedSource.error }, 400);
      }
      const { word, englishMeaning, partOfSpeech, level, existingExamples, count, concisePractice } =
        parsedSource.data as {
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
        return jsonResponse({ examples: [], source: 'fallback' });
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

      const { apiKey } = await resolveWorkerGeminiKey(env);
      if (apiKey) {
        const levelDirective = concisePractice
          ? 'EVERY sentence MUST be concise and crystal-clear (4–8 Arabic words max).'
          : getLevelExampleInstruction(targetLevel);
        const existingSummary =
          existingList.length > 0
            ? existingList
                .slice(0, 8)
                .map((ex, i) => `${i + 1}. ${ex.arabic} (${ex.english})`)
                .join('\n')
            : 'None yet.';
        const sdkResult = await runWorkerGeminiTextJson<{
          examples?: Array<{ arabic?: string; english?: string; contextLabel?: string }>;
        }>({
          apiKey,
          prompt: `Generate ${requestedCount} NEW distinct Modern Standard Arabic sentences for "${cleanWord}"${
            englishMeaning ? ` (${englishMeaning})` : ''
          }${partOfSpeech ? ` [${partOfSpeech}]` : ''}.\n${levelDirective}\nAvoid:\n${existingSummary}\nReturn JSON { "examples": [{ "arabic", "english", "contextLabel" }] }.`,
          systemInstruction:
            'You are an expert Arabic lexicographer. Return fresh natural Arabic example sentences in JSON.',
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
            return jsonResponse({ examples: fresh.slice(0, requestedCount), source: 'gemini' });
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
      return jsonResponse({
        examples: fallbackExamples,
        source: 'fallback',
        notice:
          fallbackExamples.length > 0
            ? 'AI service unavailable — added built-in study examples.'
            : undefined,
      });
    }

    if (pathname === '/api/exams/generate') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }
      const parsedSource = await parseRequestSourceObj(request, url);
      if (!parsedSource.ok) {
        return jsonResponse({ error: parsedSource.error }, 400);
      }
      const { level, focus, count, words } = parsedSource.data as {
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
        ? words.filter((w) => w.wordWithTashkeel?.trim() && w.englishMeaning?.trim()).slice(0, 14)
        : [];
      const levelLabels: Record<ProficiencyLevel, { en: string; ar: string }> = {
        beginner: { en: 'Beginner', ar: 'المبتدئ' },
        intermediate: { en: 'Intermediate', ar: 'المتوسط' },
        advanced: { en: 'Advanced', ar: 'المتقدم' },
      };

      const { apiKey } = await resolveWorkerGeminiKey(env);
      if (apiKey && cleanWords.length > 0) {
        const wordsSummary = cleanWords
          .map(
            (w, i) =>
              `${i + 1}. "${w.wordWithTashkeel}" (${w.partOfSpeech || 'word'}) = "${w.englishMeaning}"${w.exampleAr ? ` | example: ${w.exampleAr}` : ''}`
          )
          .join('\n');
        const sdkResult = await runWorkerGeminiTextJson<{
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
          prompt: `Create a ${questionCount}-question Arabic vocabulary exam (${focus || 'saved'}) for a ${targetLevel} learner.\nWords:\n${wordsSummary}\nMix "meaning", "fill_blank", and "usage". For "usage", NEVER reveal the correct sentence inside promptAr or contextSentenceAr (leave contextSentenceAr ""). Use Smart Partial Tashkeel. Return JSON { "titleEn", "titleAr", "questions": [{ "type", "targetWordAr", "promptAr", "promptEn", "contextSentenceAr", "options": [4], "correctIndex", "explanationEn", "explanationAr" }] }.`,
          systemInstruction:
            'You are an Arabic assessment designer creating crisp textbook-quality MSA exams in JSON.',
          preferredModels: ['gemini-3.5-flash-lite', 'gemini-4-hydrogen', 'gemini-2.5-flash-lite'],
          timeoutMs: 14000,
        });

        const parsed = sdkResult.data;
        if (parsed && Array.isArray(parsed.questions) && parsed.questions.length > 0) {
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

          return jsonResponse({
            titleEn: parsed.titleEn || `${levelLabels[targetLevel].en} Vocabulary Exam`,
            titleAr: applySmartPartialTashkeel(
              parsed.titleAr || `امتحانُ المفرداتِ — المستوى ${levelLabels[targetLevel].ar}`
            ),
            level: targetLevel,
            questions: sanitizedQuestions,
            source: 'gemini',
          } satisfies GeneratedExam);
        }
      }

      // Return minimal fallback marker so client's fallbackBuilder builds cleanly if needed
      return jsonResponse({
        titleEn: `${levelLabels[targetLevel].en} Vocabulary Exam`,
        titleAr: `امتحانُ المفرداتِ — المستوى ${levelLabels[targetLevel].ar}`,
        level: targetLevel,
        questions: [],
        source: 'fallback',
      });
    }

    if (pathname === '/api/conversation/generate') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }
      const parsedSource = await parseRequestSourceObj(request, url);
      if (!parsedSource.ok) {
        return jsonResponse({ error: parsedSource.error }, 400);
      }
      const { level, scenarioId, customTopic, words } = parsedSource.data as {
        level?: string;
        scenarioId?: string;
        customTopic?: string;
        words?: Array<{ wordWithTashkeel?: string; englishMeaning?: string }>;
      };

      const targetLevel = normalizeProficiencyLevel(level);
      const cleanWords = Array.isArray(words)
        ? words.filter((w) => w.wordWithTashkeel?.trim() && w.englishMeaning?.trim()).slice(0, 8)
        : [];
      const chosenScenario = customTopic?.trim() || scenarioId?.trim() || 'cafe';
      const { apiKey } = await resolveWorkerGeminiKey(env);

      if (apiKey) {
        const wordsPrompt =
          cleanWords.length > 0
            ? `Include naturally if possible:\n${cleanWords.map((w) => `- ${w.wordWithTashkeel} (${w.englishMeaning})`).join('\n')}`
            : '';
        const sdkResult = await runWorkerGeminiTextJson<{
          titleAr?: string;
          titleEn?: string;
          settingAr?: string;
          settingEn?: string;
          targetWords?: string[];
          turns?: Array<{
            speakerAr?: string;
            speakerEn?: string;
            role?: 'partner' | 'learner';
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
          apiKey,
          prompt: `Create a realistic 6-turn Modern Standard Arabic conversation and 4 practice sentences for a ${targetLevel} learner on topic "${chosenScenario}".\n${wordsPrompt}\nUse Smart Partial Tashkeel. Return JSON { "titleAr", "titleEn", "settingAr", "settingEn", "targetWords": [], "turns": [{ "speakerAr", "speakerEn", "role": "partner"|"learner", "arabic", "transliteration", "english", "usedWords": [] }], "practiceSentences": [{ "arabic", "english", "focusWordAr", "tipEn" }] }.`,
          systemInstruction:
            'You are an Arabic dialogue designer. Return natural MSA dialogue turns in compact JSON.',
          timeoutMs: 14000,
        });
        const parsed = sdkResult.data;
        if (parsed && Array.isArray(parsed.turns) && parsed.turns.length > 0) {
          const payload: GeneratedConversation = {
            scenarioId: chosenScenario,
            titleAr: applySmartPartialTashkeel(parsed.titleAr || chosenScenario),
            titleEn: parsed.titleEn || `Dialogue: ${chosenScenario}`,
            settingAr: applySmartPartialTashkeel(parsed.settingAr || ''),
            settingEn: parsed.settingEn || 'Everyday Arabic conversation practice',
            level: targetLevel,
            targetWords: (parsed.targetWords || []).map((w) => applySmartPartialTashkeel(w)),
            turns: parsed.turns.map((t, i) => ({
              id: `ai-turn-${i + 1}`,
              speakerAr: t.speakerAr || (t.role === 'learner' ? 'أَنْتَ' : 'سَلْمَى'),
              speakerEn: t.speakerEn || (t.role === 'learner' ? 'You' : 'Salma'),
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
          };
          return jsonResponse(payload);
        }
      }

      return jsonResponse({ turns: [], source: 'fallback' });
    }

    if (pathname === '/api/ocr/arabic') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }
      const parsedSource = await parseRequestSourceObj(request, url);
      if (!parsedSource.ok) {
        return jsonResponse({ ok: false, error: { message: parsedSource.error } }, 400);
      }
      const { base64Data, mimeType } = parsedSource.data as {
        base64Data?: string;
        mimeType?: string;
      };
      const cleanBase64 = typeof base64Data === 'string' ? base64Data.trim() : '';
      if (!cleanBase64) {
        return jsonResponse({ ok: false, error: { message: 'Image data is required.' } }, 400);
      }
      const { apiKey } = await resolveWorkerGeminiKey(env);
      if (!apiKey) {
        return jsonResponse(
          { ok: false, error: { message: 'خدمة استخراج النص غير متوفرة حالياً.' } },
          503
        );
      }

      const headers = buildGeminiAuthHeaders(apiKey);
      let lastStatus = 502;
      let lastMessage = 'تعذّر استخراج النص من الصورة.';

      for (const modelName of WORKER_TEXT_MODEL_FALLBACK_ORDER) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 24000);
        try {
          const upstream = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
            {
              method: 'POST',
              headers,
              signal: controller.signal,
              body: JSON.stringify({
                systemInstruction: {
                  parts: [
                    {
                      text: 'You are a high-precision Arabic OCR transcription engine. Output ONLY the Arabic words and sentences visible in the image, preserving line breaks and Arabic punctuation. NEVER include English words or markdown.',
                    },
                  ],
                },
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: 'Extract ONLY the Arabic text from this image. Return pure Arabic text with no English commentary.',
                      },
                      {
                        inlineData: {
                          mimeType:
                            typeof mimeType === 'string' && mimeType.trim()
                              ? mimeType.trim()
                              : 'image/jpeg',
                          data: cleanBase64,
                        },
                      },
                    ],
                  },
                ],
              }),
            }
          );
          const text = await upstream.text().catch(() => '');
          if (!upstream.ok) {
            lastStatus = upstream.status;
            lastMessage = text || `HTTP ${upstream.status}`;
            if (upstream.status === 429) {
              return jsonResponse(
                {
                  ok: false,
                  error: {
                    message:
                      'تم بلوغ الحد المجاني المؤقت لخدمة الذكاء الاصطناعي (HTTP 429). حاول بعد قليل.',
                  },
                },
                429
              );
            }
            if (upstream.status === 404 || upstream.status === 503) continue;
            return jsonResponse({ ok: false, error: { message: lastMessage } }, upstream.status);
          }

          const outer = JSON.parse(text) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const rawText = (outer?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
          const pureArabic = sanitizeExtractedArabicOnlyText(rawText);
          if (!pureArabic) {
            return jsonResponse(
              {
                ok: false,
                error: {
                  message:
                    'لم يتم العثور على نص عربي واضح في هذه الصورة · No readable Arabic text detected in the image.',
                },
              },
              422
            );
          }
          return jsonResponse({ ok: true, text: pureArabic, modelUsed: modelName });
        } catch (err) {
          lastMessage = err instanceof Error ? err.message : String(err);
        } finally {
          clearTimeout(timer);
        }
      }

      return jsonResponse({ ok: false, error: { message: lastMessage } }, lastStatus);
    }

    if (pathname === '/api/listening/batch') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }
      return jsonResponse({ ok: false, source: 'fallback' });
    }

    if (pathname === '/api/speech/transcribe') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }

      let body: { base64Data?: string; mimeType?: string } = {};
      try {
        const parsed = (await request.json()) as unknown;
        if (parsed && typeof parsed === 'object') {
          body = parsed as typeof body;
        }
      } catch {
        return jsonResponse({ ok: false, transcriptAr: '', error: 'Invalid JSON request body.' }, 400);
      }

      const cleanBase64 = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
      if (!cleanBase64 || cleanBase64.length < 32) {
        return jsonResponse({ ok: false, transcriptAr: '', error: 'Audio data is required.' }, 400);
      }
      if (cleanBase64.length > 6_000_000) {
        return jsonResponse({ ok: false, transcriptAr: '', error: 'Audio recording is too large.' }, 413);
      }

      const rawMime =
        typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim().toLowerCase() : '';
      const allowedMimes = new Set([
        'audio/webm',
        'audio/mp4',
        'audio/m4a',
        'audio/ogg',
        'audio/wav',
        'audio/mpeg',
        'audio/aac',
        'audio/flac',
      ]);
      const safeMime = allowedMimes.has(rawMime) ? rawMime : 'audio/webm';

      const { apiKey } = await resolveWorkerGeminiKey(env);
      if (!apiKey) {
        return jsonResponse({ ok: false, transcriptAr: '', error: 'Transcription unavailable.' });
      }

      const headers = buildGeminiAuthHeaders(apiKey);
      for (const modelName of WORKER_TEXT_MODEL_FALLBACK_ORDER) {
        try {
          const upstream = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [
                      {
                        text: 'Transcribe ONLY the spoken Arabic speech in this audio clip into clean Arabic script. No English commentary, no markdown. Return empty string if silent.',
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
              }),
            }
          );
          if (!upstream.ok) {
            if (upstream.status === 429) {
              return jsonResponse(
                { ok: false, transcriptAr: '', error: 'Quota temporarily exceeded (HTTP 429).' },
                429
              );
            }
            continue;
          }
          const outer = (await upstream.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const rawText = (outer?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
          const arabicOnly = rawText
            .replace(/```(?:json|text|markdown)?/gi, '')
            .replace(/```/g, '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => /[\u0600-\u06FF]/.test(l))
            .join(' ')
            .trim();
          return jsonResponse({
            ok: Boolean(arabicOnly),
            transcriptAr: arabicOnly,
            source: 'gemini',
          });
        } catch {
          // Try next model
        }
      }

      return jsonResponse({ ok: false, transcriptAr: '', error: 'Could not transcribe audio.' });
    }

    if (pathname === '/api/speech/evaluate') {
      if (request.method !== 'POST') {
        return methodNotAllowedResponse(request.method, ['POST']);
      }

      let body: { transcript?: string; level?: string } = {};
      try {
        const parsed = (await request.json()) as unknown;
        if (parsed && typeof parsed === 'object') {
          body = parsed as typeof body;
        }
      } catch {
        return jsonResponse({ error: { message: 'Invalid JSON request body.' } }, 400);
      }

      const targetLevel: ProficiencyLevel =
        body.level === 'beginner' || body.level === 'advanced' ? body.level : 'intermediate';
      const cleanTranscript = typeof body.transcript === 'string' ? body.transcript.trim() : '';
      if (!cleanTranscript) {
        return jsonResponse(buildFallbackFreeSpeechEvaluation('', undefined, targetLevel));
      }

      const { apiKey } = await resolveWorkerGeminiKey(env);
      if (!apiKey) {
        return jsonResponse(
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
- Focus on basic word clarity, simple sentence building, and general meaning. Wide warmth (86-98 when clear).
- NEVER penalize harakat, diacritics, or i'rab. irabAdvisoryNotes MUST be [].`
          : targetLevel === 'advanced'
            ? `LEVEL: ADVANCED (المتقدم)
- Evaluate crisp articulation, sound syntax, AND i'rab / word endings accuracy (impacts clarityScore).`
            : `LEVEL: INTERMEDIATE (المتوسط)
- Evaluate articulation contrasts and sentence structure/cohesion.
- CRITICAL: Keep i'rab / word endings strictly as a GENTLE ADVISORY TIP with ZERO score deduction.`;

      const prompt = `A ${targetLevel} learner spoke freely in Arabic: "${cleanTranscript}".
${levelGuidance}
Return JSON with: clarityScore (integer 0-100), strengthsAr (1-3 strings highlighted FIRST), strengthsEn (1-3 strings), encouragementAr, encouragementEn, pronunciationIssues (array of {spokenWordAr, targetWordAr, noteAr, noteEn}), sentenceSuggestions (array of {originalAr, naturalAlternativeAr, explanationAr, explanationEn}), irabAdvisoryNotes (array of {phraseAr, suggestedFormAr, noteAr, noteEn}), nextStepTipAr, nextStepTipEn.`;

      const headers = buildGeminiAuthHeaders(apiKey);
      for (const modelName of WORKER_TEXT_MODEL_FALLBACK_ORDER) {
        try {
          const upstream = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
            {
              method: 'POST',
              headers,
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: prompt }] }],
                generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 2048 },
              }),
            }
          );
          if (!upstream.ok) continue;
          const outer = (await upstream.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
          };
          const parsed = parseModelJsonSafe<Partial<FreeSpeechEvaluation>>(
            outer?.candidates?.[0]?.content?.parts?.[0]?.text || ''
          );
          if (!parsed || typeof parsed.clarityScore !== 'number') continue;

          const sanitizedIssues = Array.isArray(parsed.pronunciationIssues)
            ? parsed.pronunciationIssues
                .filter((i) => i?.spokenWordAr?.trim() && i?.targetWordAr?.trim())
                .slice(0, 6)
                .map((i) => ({
                  spokenWordAr: i.spokenWordAr.trim(),
                  targetWordAr: applySmartPartialTashkeel(i.targetWordAr.trim()),
                  noteAr: i.noteAr?.trim() || 'انتبه لمخرج هذه الكلمة بوضوح.',
                  noteEn: i.noteEn?.trim() || 'Listen to the target pronunciation for clarity.',
                }))
            : [];

          const sanitizedSentences = Array.isArray(parsed.sentenceSuggestions)
            ? parsed.sentenceSuggestions
                .filter((s) => {
                  const orig = s?.originalAr?.trim() || '';
                  const alt = s?.naturalAlternativeAr?.trim() || '';
                  if (!orig || !alt) return false;
                  return targetLevel === 'advanced'
                    ? orig !== alt
                    : stripTashkeel(orig) !== stripTashkeel(alt);
                })
                .slice(0, 5)
                .map((s) => ({
                  originalAr: s.originalAr.trim(),
                  naturalAlternativeAr: applySmartPartialTashkeel(s.naturalAlternativeAr.trim()),
                  explanationAr: s.explanationAr?.trim() || 'صياغة أكثر سلاسة ووضوحاً.',
                  explanationEn: s.explanationEn?.trim() || 'More natural everyday phrasing.',
                }))
            : [];

          const sanitizedIrabNotes =
            targetLevel === 'beginner' || !Array.isArray(parsed.irabAdvisoryNotes)
              ? []
              : parsed.irabAdvisoryNotes
                  .filter((n) => n?.phraseAr?.trim() && n?.noteAr?.trim())
                  .slice(0, targetLevel === 'intermediate' ? 2 : 3)
                  .map((n) => ({
                    phraseAr: n.phraseAr.trim(),
                    suggestedFormAr: applySmartPartialTashkeel(
                      (n.suggestedFormAr || n.phraseAr || '').trim()
                    ),
                    noteAr:
                      targetLevel === 'intermediate' &&
                      !n.noteAr.includes('لا تؤثر') &&
                      !n.noteAr.includes('إرشاد')
                        ? `ملاحظة إرشادية لطيفة (لا تؤثر على الدرجة): ${n.noteAr.trim()}`
                        : n.noteAr.trim(),
                    noteEn:
                      n.noteEn?.trim() ||
                      (targetLevel === 'intermediate'
                        ? 'Advisory grammar note (zero score deduction).'
                        : 'Grammar/ending note evaluated for advanced accuracy.'),
                    affectedScore: targetLevel === 'advanced',
                  }));

          let calibratedScore = Math.max(40, Math.min(100, Math.round(parsed.clarityScore)));
          if (targetLevel === 'beginner' && sanitizedIssues.length === 0) {
            calibratedScore = Math.max(88, calibratedScore);
          } else if (
            targetLevel === 'intermediate' &&
            sanitizedIssues.length === 0 &&
            sanitizedSentences.length === 0
          ) {
            calibratedScore = Math.max(85, calibratedScore);
          } else if (
            targetLevel === 'advanced' &&
            sanitizedIrabNotes.length > 0 &&
            calibratedScore >= 96
          ) {
            calibratedScore = 94;
          }

          return jsonResponse({
            transcriptAr: applySmartPartialTashkeel(cleanTranscript),
            clarityScore: calibratedScore,
            evaluationLevel: targetLevel,
            strengthsAr:
              Array.isArray(parsed.strengthsAr) && parsed.strengthsAr.length > 0
                ? parsed.strengthsAr.slice(0, 3)
                : ['أتقنت وضوح الكلمات وترابط التعبير في حديثك.'],
            strengthsEn:
              Array.isArray(parsed.strengthsEn) && parsed.strengthsEn.length > 0
                ? parsed.strengthsEn.slice(0, 3)
                : ['Clear word delivery and understandable phrasing.'],
            encouragementAr:
              parsed.encouragementAr?.trim() || 'أحسنت! حديثك واضح ويعبّر عن فكرتك بشكل جميل.',
            encouragementEn:
              parsed.encouragementEn?.trim() || 'Well done! You expressed your thoughts clearly.',
            pronunciationIssues: sanitizedIssues,
            sentenceSuggestions: sanitizedSentences,
            irabAdvisoryNotes: sanitizedIrabNotes,
            nextStepTipAr:
              parsed.nextStepTipAr?.trim() || 'واصل الممارسة ببطء وهدوء لرفع الوضوح.',
            nextStepTipEn:
              parsed.nextStepTipEn?.trim() || 'Keep practicing steadily for greater fluency.',
            source: 'gemini',
          } satisfies FreeSpeechEvaluation);
        } catch {
          // Try next model or fallback
        }
      }

      return jsonResponse(buildFallbackFreeSpeechEvaluation(cleanTranscript, undefined, targetLevel));
    }

    if (
      pathname === '/api/admin/feedback' ||
      pathname.startsWith('/api/admin/feedback/') ||
      pathname === '/api/admin/grant-points' ||
      pathname === '/api/admin/update-role' ||
      pathname === '/api/admin/user-balances' ||
      pathname === '/api/lessons/cloud-upsert' ||
      pathname === '/api/wallet/pending-grants' ||
      pathname === '/api/wallet/claim-grants'
    ) {
      return jsonResponse(
        {
          ok: false,
          notConfigured: true,
          error: 'Use direct authenticated Supabase RLS client on Worker.',
        },
        501
      );
    }

    if (pathname.startsWith('/api/')) {
      return jsonResponse(
        {
          error: {
            message: `API route ${request.method} ${pathname} is not available on Worker.`,
          },
        },
        404
      );
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
