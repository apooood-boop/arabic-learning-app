import { AuthUser, VocabCard, WordAnalysis } from '../types/arabic';
import {
  applySmartPartialTashkeel,
  clearAllArabicAudioCaches,
  getAudioDiagnosticsSnapshot,
  invalidateCachedArabicAudio,
  normalizeStandaloneArabicKey,
  normalizeStandaloneVocabWord,
  speakArabic,
  stripFinalIrabForSpeech,
  stripTashkeel,
  unlockArabicAudioContext,
  type AudioDiagnosticsSnapshot,
} from './arabic';
import { isAdminUser } from './auth';
import { fetchServerGeminiStatus, pingServerGeminiHealth } from './geminiAuth';
import {
  analyzeArabicWordClient,
  clearGeminiResponseCaches,
  getGeminiTextDiagnosticsSnapshot,
  isFakePlaceholderTranslation,
  type GeminiTextDiagnosticsSnapshot,
} from './geminiClient';

import {
  getSupabaseConfigStatus,
  pingSupabaseConnection,
  type SupabaseConfigStatus,
} from './supabaseClient';
import {
  isCardMissingOrPlaceholderTranslation,
  repairMissingCardTranslations,
  type TranslationRepairProgress,
  type TranslationRepairSummary,
} from './vocabTranslationRepair';

export type { TranslationRepairProgress, TranslationRepairSummary };

function assertAdminActor(actorUser: AuthUser | null): void {
  if (!isAdminUser(actorUser)) {
    throw new Error('صلاحيات الأدمن مطلوبة لتشغيل هذه الأداة · Admin privileges are required.');
  }
}

export function maskApiKey(rawKey: string | null): string {
  if (!rawKey) return 'Not Configured';
  const trimmed = rawKey.trim();
  if (trimmed.length <= 10) return '••••••';
  return `${trimmed.slice(0, 6)}••••${trimmed.slice(-4)} (len ${trimmed.length})`;
}

export type DiagnosticCheckKey = 'gemini' | 'voices' | 'audioPath' | 'cardsAndCache' | 'supabase';

export interface SupabaseDiagnosticsSnapshot {
  isConfigured: boolean;
  url: string | null;
  maskedKey: string;
  statusSummary: string;
  error?: string;
}

export interface AdminHealthSnapshot {
  checkedAt: number;
  apiKeyConfigured: boolean;
  apiKeyMasked: string;
  apiKeyFormat: 'Server-Side (GEMINI_API_KEY)' | 'Missing';
  geminiKeySource?: string;
  serverRuntime?: string;
  geminiStatusSummary: string;
  geminiText: GeminiTextDiagnosticsSnapshot;
  audio: AudioDiagnosticsSnapshot;
  audioContextState: string;
  audioPathReady: boolean;
  supabase: SupabaseDiagnosticsSnapshot;
  wordCacheTotal: number;
  wordCachePlaceholders: number;
  vocabCardsTotal: number;
  vocabCardsWithPlaceholders: number;
  vocabCardsNeedingNormalization: number;
  vocabCardsCustomEdited: number;
  checkErrors: Partial<Record<DiagnosticCheckKey, string>>;
}

function createEmptyGeminiTextSnapshot(): GeminiTextDiagnosticsSnapshot {
  return {
    cooldownActive: false,
    cooldownRemainingSec: 0,
    quotaReason: null,
    memoryCacheEntries: 0,
    persistentCacheEntries: 0,
    placeholderEntriesInResponseCache: 0,
  };
}

function createEmptyAudioSnapshot(): AudioDiagnosticsSnapshot {
  return {
    speechSynthesisSupported: false,
    totalVoices: 0,
    arabicVoices: [],
    memoryCachedClips: 0,
    persistentCachedClips: 0,
    geminiAudioCooldownActive: false,
    geminiAudioCooldownRemainingSec: 0,
    geminiAudioRejectedReason: null,
    staticApiTtsUnavailable: false,
  };
}

function runGeminiAndKeyCheck(): {
  apiKeyConfigured: boolean;
  apiKeyMasked: string;
  apiKeyFormat: AdminHealthSnapshot['apiKeyFormat'];
  geminiText: GeminiTextDiagnosticsSnapshot;
  geminiStatusSummary: string;
  error?: string;
} {
  try {
    const geminiText = getGeminiTextDiagnosticsSnapshot();
    const geminiStatusSummary = geminiText.cooldownActive
      ? `Cooldown active (${geminiText.cooldownRemainingSec}s remaining)`
      : 'Server-side AI endpoints (/api/*)';

    return {
      apiKeyConfigured: true,
      apiKeyMasked: 'Managed server-side (GEMINI_API_KEY)',
      apiKeyFormat: 'Server-Side (GEMINI_API_KEY)',
      geminiText,
      geminiStatusSummary,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to inspect Gemini AI status.';
    return {
      apiKeyConfigured: false,
      apiKeyMasked: 'Check Error',
      apiKeyFormat: 'Missing',
      geminiText: createEmptyGeminiTextSnapshot(),
      geminiStatusSummary: `Check failed: ${msg}`,
      error: msg,
    };
  }
}

async function probeGeminiEndpointMetadata(skipLivePing = false): Promise<{
  configured: boolean;
  reachable: boolean;
  source: string;
  runtime?: string;
  summary: string;
}> {
  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
    12000
  );
  try {
    const serverStatus = await fetchServerGeminiStatus(controller.signal);
    if (!serverStatus.configured) {
      if (serverStatus.reachable) {
        const summary =
          serverStatus.runtime === 'cloudflare-worker'
            ? 'Missing GEMINI_API_KEY on Cloudflare Worker — add GEMINI_API_KEY under Workers & Pages > Settings > Variables & Secrets'
            : `Server key missing (${serverStatus.source}) — set GEMINI_API_KEY in Settings > Secrets`;
        return {
          configured: false,
          reachable: true,
          source: serverStatus.source,
          runtime: serverStatus.runtime,
          summary,
        };
      }
      return {
        configured: false,
        reachable: false,
        source: serverStatus.source || 'Status check unreachable',
        runtime: serverStatus.runtime,
        summary: 'Unable to verify server Gemini key status (/api/gemini/status unavailable)',
      };
    }

    if (skipLivePing) {
      return {
        configured: true,
        reachable: true,
        source: serverStatus.source,
        runtime: serverStatus.runtime,
        summary: `Server key active (${serverStatus.source}) — local cooldown active`,
      };
    }

    const ping = await pingServerGeminiHealth(controller.signal);
    if (ping.ok) {
      return {
        configured: true,
        reachable: true,
        source: ping.source || serverStatus.source,
        runtime: ping.runtime || serverStatus.runtime,
        summary: `Server AI reachable (HTTP ${ping.status} · ${ping.modelUsed || 'gemini-4-hydrogen'})`,
      };
    }
    if (ping.status === 429) {
      return {
        configured: true,
        reachable: true,
        source: ping.source || serverStatus.source,
        runtime: ping.runtime || serverStatus.runtime,
        summary: 'Server AI rate-limited (HTTP 429)',
      };
    }
    if (ping.status === 401 || ping.status === 403) {
      return {
        configured: true,
        reachable: true,
        source: ping.source || serverStatus.source,
        runtime: ping.runtime || serverStatus.runtime,
        summary: `Server AI auth rejected (HTTP ${ping.status})`,
      };
    }
    return {
      configured: true,
      reachable: true,
      source: ping.source || serverStatus.source,
      runtime: ping.runtime || serverStatus.runtime,
      summary: ping.message || `Server AI responded HTTP ${ping.status}`,
    };
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      return {
        configured: true,
        reachable: false,
        source: 'Timeout',
        summary: 'Server AI connectivity probe timed out',
      };
    }
    return {
      configured: true,
      reachable: false,
      source: 'Unavailable',
      summary: err instanceof Error ? `Network check: ${err.message}` : 'Network check failed',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

function runSpeechVoicesCheckSync(): {
  speechSynthesisSupported: boolean;
  totalVoices: number;
  arabicVoices: AudioDiagnosticsSnapshot['arabicVoices'];
  error?: string;
} {
  try {
    const speechSynthesisSupported =
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined';

    if (!speechSynthesisSupported) {
      return {
        speechSynthesisSupported: false,
        totalVoices: 0,
        arabicVoices: [],
      };
    }

    const voices = window.speechSynthesis.getVoices() || [];
    const arabicVoices = voices
      .filter((v) => typeof v?.lang === 'string' && v.lang.toLowerCase().startsWith('ar'))
      .map((v) => ({
        name: v.name,
        lang: v.lang,
        localService: Boolean(v.localService),
      }));

    return {
      speechSynthesisSupported: true,
      totalVoices: voices.length,
      arabicVoices,
    };
  } catch (err) {
    return {
      speechSynthesisSupported: false,
      totalVoices: 0,
      arabicVoices: [],
      error: err instanceof Error ? err.message : 'Failed to read browser speechSynthesis voices.',
    };
  }
}

async function runSpeechVoicesCheckAsync(): Promise<{
  speechSynthesisSupported: boolean;
  totalVoices: number;
  arabicVoices: AudioDiagnosticsSnapshot['arabicVoices'];
  error?: string;
}> {
  try {
    const initial = runSpeechVoicesCheckSync();
    if (initial.error || !initial.speechSynthesisSupported || initial.totalVoices > 0) {
      return initial;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return initial;
    }

    // Wait briefly (max 250ms) in case voices are still hydrating asynchronously
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        try {
          window.speechSynthesis.removeEventListener('voiceschanged', finish);
        } catch {
          // Ignore listener removal errors
        }
        resolve();
      };
      const timer = window.setTimeout(finish, 250);
      try {
        window.speechSynthesis.addEventListener(
          'voiceschanged',
          () => {
            window.clearTimeout(timer);
            finish();
          },
          { once: true }
        );
      } catch {
        window.clearTimeout(timer);
        finish();
      }
    });

    return runSpeechVoicesCheckSync();
  } catch (err) {
    return {
      speechSynthesisSupported: false,
      totalVoices: 0,
      arabicVoices: [],
      error: err instanceof Error ? err.message : 'SpeechSynthesis voice check failed.',
    };
  }
}

function runAudioPathAndCacheCheck(
  voicesResult: {
    speechSynthesisSupported: boolean;
    totalVoices: number;
    arabicVoices: AudioDiagnosticsSnapshot['arabicVoices'];
  },
  apiKeyConfigured: boolean
): {
  audio: AudioDiagnosticsSnapshot;
  audioContextState: string;
  audioPathReady: boolean;
  error?: string;
} {
  try {
    const baseAudio = getAudioDiagnosticsSnapshot();
    const audio: AudioDiagnosticsSnapshot = {
      ...baseAudio,
      speechSynthesisSupported:
        voicesResult.speechSynthesisSupported || baseAudio.speechSynthesisSupported,
      totalVoices: Math.max(voicesResult.totalVoices, baseAudio.totalVoices),
      arabicVoices:
        voicesResult.arabicVoices.length > 0
          ? voicesResult.arabicVoices
          : baseAudio.arabicVoices,
    };

    let audioContextState = 'unavailable';
    if (typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        try {
          const probeCtx = new AudioCtx();
          audioContextState = probeCtx.state || 'ready';
          void probeCtx.close().catch(() => {});
        } catch {
          audioContextState = 'supported (needs user gesture)';
        }
      }
    }

    const hasNativeVoice = audio.arabicVoices.length > 0;
    const hasGeminiFallback =
      apiKeyConfigured && !audio.geminiAudioCooldownActive && !audio.geminiAudioRejectedReason;
    const hasCachedAudio = audio.memoryCachedClips > 0 || audio.persistentCachedClips > 0;
    const audioPathReady =
      hasNativeVoice || hasGeminiFallback || hasCachedAudio || audioContextState !== 'unavailable';

    return {
      audio,
      audioContextState,
      audioPathReady,
    };
  } catch (err) {
    return {
      audio: createEmptyAudioSnapshot(),
      audioContextState: 'error',
      audioPathReady: false,
      error: err instanceof Error ? err.message : 'Audio path diagnostics failed.',
    };
  }
}

function runCardsAndCacheScan(
  activeVocabCards: VocabCard[],
  analysisCache: Record<string, WordAnalysis>
): {
  wordCacheTotal: number;
  wordCachePlaceholders: number;
  vocabCardsTotal: number;
  vocabCardsWithPlaceholders: number;
  vocabCardsNeedingNormalization: number;
  vocabCardsCustomEdited: number;
  error?: string;
} {
  try {
    const wordCacheEntries = Object.values(analysisCache || {});
    const wordCachePlaceholders = wordCacheEntries.filter((entry) =>
      isFakePlaceholderTranslation(entry)
    ).length;

    const safeCards = Array.isArray(activeVocabCards) ? activeVocabCards : [];
    let vocabCardsWithPlaceholders = 0;
    let vocabCardsNeedingNormalization = 0;
    let vocabCardsCustomEdited = 0;

    for (const card of safeCards) {
      if (!card || typeof card !== 'object') continue;
      if (card.hasCustomEdits) {
        vocabCardsCustomEdited += 1;
      }
      if (isCardMissingOrPlaceholderTranslation(card)) {
        vocabCardsWithPlaceholders += 1;
      }
      if (!card.hasCustomEdits && card.wordWithTashkeel) {
        const normalized = applySmartPartialTashkeel(
          normalizeStandaloneVocabWord(card.wordWithTashkeel, {
            wordType: card.wordType,
            partOfSpeech: card.partOfSpeech,
          }) || card.wordWithTashkeel
        );
        if (normalized && normalized !== card.wordWithTashkeel) {
          vocabCardsNeedingNormalization += 1;
        }
      }
    }

    return {
      wordCacheTotal: wordCacheEntries.length,
      wordCachePlaceholders,
      vocabCardsTotal: safeCards.length,
      vocabCardsWithPlaceholders,
      vocabCardsNeedingNormalization,
      vocabCardsCustomEdited,
    };
  } catch (err) {
    return {
      wordCacheTotal: 0,
      wordCachePlaceholders: 0,
      vocabCardsTotal: Array.isArray(activeVocabCards) ? activeVocabCards.length : 0,
      vocabCardsWithPlaceholders: 0,
      vocabCardsNeedingNormalization: 0,
      vocabCardsCustomEdited: 0,
      error: err instanceof Error ? err.message : 'Saved cards & cache scan failed.',
    };
  }
}

export function runAdminHealthCheck(
  actorUser: AuthUser | null,
  activeVocabCards: VocabCard[],
  analysisCache: Record<string, WordAnalysis>
): AdminHealthSnapshot {
  assertAdminActor(actorUser);

  const checkErrors: Partial<Record<DiagnosticCheckKey, string>> = {};

  // 1. API Key & Gemini check
  const geminiRes = runGeminiAndKeyCheck();
  if (geminiRes.error) checkErrors.gemini = geminiRes.error;

  // 2. Browser speechSynthesis voices check
  const voicesRes = runSpeechVoicesCheckSync();
  if (voicesRes.error) checkErrors.voices = voicesRes.error;

  // 3. Audio path & TTS cache check
  const audioPathRes = runAudioPathAndCacheCheck(voicesRes, geminiRes.apiKeyConfigured);
  if (audioPathRes.error) checkErrors.audioPath = audioPathRes.error;

  // 4. Saved cards & cache scan
  const cardsRes = runCardsAndCacheScan(activeVocabCards, analysisCache);
  if (cardsRes.error) checkErrors.cardsAndCache = cardsRes.error;

  // 5. Supabase cloud database configuration check
  const supabaseCfg = getSupabaseConfigStatus();
  if (supabaseCfg.error) checkErrors.supabase = supabaseCfg.error;
  const supabaseDiag: SupabaseDiagnosticsSnapshot = {
    isConfigured: supabaseCfg.isConfigured,
    url: supabaseCfg.url,
    maskedKey: supabaseCfg.maskedKey,
    statusSummary: supabaseCfg.isConfigured
      ? 'Configured (Cloud sync ready)'
      : 'Not Configured (Operating in Local Fallback Mode)',
    error: supabaseCfg.error,
  };

  return {
    checkedAt: Date.now(),
    apiKeyConfigured: geminiRes.apiKeyConfigured,
    apiKeyMasked: geminiRes.apiKeyMasked,
    apiKeyFormat: geminiRes.apiKeyFormat,
    geminiStatusSummary: geminiRes.geminiStatusSummary,
    geminiText: geminiRes.geminiText,
    audio: audioPathRes.audio,
    audioContextState: audioPathRes.audioContextState,
    audioPathReady: audioPathRes.audioPathReady,
    supabase: supabaseDiag,
    wordCacheTotal: cardsRes.wordCacheTotal,
    wordCachePlaceholders: cardsRes.wordCachePlaceholders,
    vocabCardsTotal: cardsRes.vocabCardsTotal,
    vocabCardsWithPlaceholders: cardsRes.vocabCardsWithPlaceholders,
    vocabCardsNeedingNormalization: cardsRes.vocabCardsNeedingNormalization,
    vocabCardsCustomEdited: cardsRes.vocabCardsCustomEdited,
    checkErrors,
  };
}

export async function runFullAdminReScan(
  actorUser: AuthUser | null,
  activeVocabCards: VocabCard[],
  analysisCache: Record<string, WordAnalysis>
): Promise<AdminHealthSnapshot> {
  assertAdminActor(actorUser);

  const checkErrors: Partial<Record<DiagnosticCheckKey, string>> = {};

  // Execute each diagnostic check independently in its own try/catch + async isolation
  // so any slow or failing check never blocks completion of the others.
  const [geminiSettled, voicesSettled, cardsSettled, supabaseSettled] = await Promise.allSettled([
    (async () => {
      const base = runGeminiAndKeyCheck();
      if (!base.error && typeof window !== 'undefined') {
        try {
          const probe = await probeGeminiEndpointMetadata(base.geminiText.cooldownActive);
          return {
            ...base,
            apiKeyConfigured: probe.configured,
            apiKeyFormat: (probe.configured ? 'Server-Side (GEMINI_API_KEY)' : 'Missing') as AdminHealthSnapshot['apiKeyFormat'],
            apiKeyMasked: probe.configured
              ? probe.source
              : probe.reachable
                ? 'Missing GEMINI_API_KEY on server'
                : probe.source,
            geminiKeySource: probe.source,
            serverRuntime: probe.runtime,
            geminiStatusSummary: probe.summary,
          };
        } catch (err) {
          return {
            ...base,
            error: err instanceof Error ? err.message : 'Gemini endpoint probe failed.',
          };
        }
      }
      return base;
    })(),
    runSpeechVoicesCheckAsync(),
    Promise.resolve().then(() => runCardsAndCacheScan(activeVocabCards, analysisCache)),
    pingSupabaseConnection(),
  ]);

  const geminiRes =
    geminiSettled.status === 'fulfilled'
      ? geminiSettled.value
      : {
          apiKeyConfigured: false,
          apiKeyMasked: 'Check Error',
          apiKeyFormat: 'Missing' as const,
          geminiText: createEmptyGeminiTextSnapshot(),
          geminiStatusSummary: 'Gemini check threw unexpectedly',
          error:
            geminiSettled.reason instanceof Error
              ? geminiSettled.reason.message
              : String(geminiSettled.reason),
        };
  if (geminiRes.error) checkErrors.gemini = geminiRes.error;

  const voicesRes =
    voicesSettled.status === 'fulfilled'
      ? voicesSettled.value
      : {
          speechSynthesisSupported: false,
          totalVoices: 0,
          arabicVoices: [] as AudioDiagnosticsSnapshot['arabicVoices'],
          error:
            voicesSettled.reason instanceof Error
              ? voicesSettled.reason.message
              : String(voicesSettled.reason),
        };
  if (voicesRes.error) checkErrors.voices = voicesRes.error;

  const audioPathRes = runAudioPathAndCacheCheck(voicesRes, geminiRes.apiKeyConfigured);
  if (audioPathRes.error) checkErrors.audioPath = audioPathRes.error;

  const cardsRes =
    cardsSettled.status === 'fulfilled'
      ? cardsSettled.value
      : {
          wordCacheTotal: 0,
          wordCachePlaceholders: 0,
          vocabCardsTotal: Array.isArray(activeVocabCards) ? activeVocabCards.length : 0,
          vocabCardsWithPlaceholders: 0,
          vocabCardsNeedingNormalization: 0,
          vocabCardsCustomEdited: 0,
          error:
            cardsSettled.reason instanceof Error
              ? cardsSettled.reason.message
              : String(cardsSettled.reason),
        };
  if (cardsRes.error) checkErrors.cardsAndCache = cardsRes.error;

  const baseSupabaseCfg = getSupabaseConfigStatus();
  let supabaseSummary = baseSupabaseCfg.isConfigured
    ? 'Configured'
    : 'Not Configured (Operating in Local Fallback Mode)';

  if (supabaseSettled.status === 'fulfilled') {
    const probe = supabaseSettled.value;
    supabaseSummary = probe.status;
    if (!probe.ok && baseSupabaseCfg.isConfigured) {
      checkErrors.supabase = probe.details || probe.status;
    }
  } else {
    supabaseSummary = 'Ping failed';
    checkErrors.supabase = String(supabaseSettled.reason);
  }

  const supabaseDiag: SupabaseDiagnosticsSnapshot = {
    isConfigured: baseSupabaseCfg.isConfigured,
    url: baseSupabaseCfg.url,
    maskedKey: baseSupabaseCfg.maskedKey,
    statusSummary: supabaseSummary,
    error: baseSupabaseCfg.error || checkErrors.supabase,
  };

  return {
    checkedAt: Date.now(),
    apiKeyConfigured: geminiRes.apiKeyConfigured,
    apiKeyMasked: geminiRes.apiKeyMasked,
    apiKeyFormat: geminiRes.apiKeyFormat,
    geminiKeySource: (geminiRes as { geminiKeySource?: string }).geminiKeySource,
    serverRuntime: (geminiRes as { serverRuntime?: string }).serverRuntime,
    geminiStatusSummary: geminiRes.geminiStatusSummary,
    geminiText: geminiRes.geminiText,
    audio: audioPathRes.audio,
    audioContextState: audioPathRes.audioContextState,
    audioPathReady: audioPathRes.audioPathReady,
    supabase: supabaseDiag,
    wordCacheTotal: cardsRes.wordCacheTotal,
    wordCachePlaceholders: cardsRes.wordCachePlaceholders,
    vocabCardsTotal: cardsRes.vocabCardsTotal,
    vocabCardsWithPlaceholders: cardsRes.vocabCardsWithPlaceholders,
    vocabCardsNeedingNormalization: cardsRes.vocabCardsNeedingNormalization,
    vocabCardsCustomEdited: cardsRes.vocabCardsCustomEdited,
    checkErrors,
  };
}

export interface AutoRepairReport {
  repairedAt: number;
  removedWordCachePlaceholders: number;
  cleanedVocabPlaceholders: number;
  normalizedVocabCards: number;
  preservedCustomEditedCards: number;
  clearedGeminiCacheEntries: number;
  clearedAudioCacheEntries: number;
  repairedOtherAccountCards: number;
  nextVocabCards?: VocabCard[];
  nextAnalysisCache?: Record<string, WordAnalysis>;
}

export function runAutoDataAndCacheRepair(params: {
  actorUser: AuthUser | null;
  activeVocabCards: VocabCard[];
  analysisCache: Record<string, WordAnalysis>;
  onVocabRepaired: (nextCards: VocabCard[]) => void;
  onAnalysisCacheRepaired: (nextCache: Record<string, WordAnalysis>) => void;
}): AutoRepairReport {
  assertAdminActor(params.actorUser);

  // 1. Scan and remove placeholder entries from qalam_word_cache_v2
  let removedWordCachePlaceholders = 0;
  const cleanedWordCache: Record<string, WordAnalysis> = {};
  for (const [key, val] of Object.entries(params.analysisCache || {})) {
    if (isFakePlaceholderTranslation(val)) {
      removedWordCachePlaceholders += 1;
    } else {
      cleanedWordCache[key] = val;
    }
  }
  params.onAnalysisCacheRepaired(cleanedWordCache);

  // 2. Repair active user's vocabCards: clean placeholders + normalize standalone form (preserving hasCustomEdits)
  let cleanedVocabPlaceholders = 0;
  let normalizedVocabCards = 0;
  let preservedCustomEditedCards = 0;

  const repairCardList = (cards: VocabCard[]): { next: VocabCard[]; changed: boolean } => {
    let listChanged = false;
    const next = cards.map((card) => {
      let updated = card;
      let cardChanged = false;

      if (isCardMissingOrPlaceholderTranslation(card)) {
        cleanedVocabPlaceholders += 1;
        if (!card.englishMeaning?.trim().startsWith('Translation pending')) {
          cardChanged = true;
          updated = {
            ...updated,
            englishMeaning: 'Translation pending — tap Translate or Edit to retry',
            transliteration:
              card.transliteration === card.word ? '' : card.transliteration,
          };
        }
      }

      if (card.hasCustomEdits) {
        preservedCustomEditedCards += 1;
      } else {
        const standaloneAr = applySmartPartialTashkeel(
          normalizeStandaloneVocabWord(updated.wordWithTashkeel, {
            wordType: updated.wordType,
            partOfSpeech: updated.partOfSpeech,
          }) || updated.wordWithTashkeel
        );
        const nextWord = stripTashkeel(standaloneAr) || updated.word;
        const nextKey = normalizeStandaloneArabicKey(standaloneAr) || updated.normalizedKey;
        const nextVocalized = stripFinalIrabForSpeech(standaloneAr, {
          wordType: updated.wordType,
          partOfSpeech: updated.partOfSpeech,
        });

        if (
          standaloneAr !== updated.wordWithTashkeel ||
          nextKey !== updated.normalizedKey ||
          nextWord !== updated.word
        ) {
          normalizedVocabCards += 1;
          cardChanged = true;
          invalidateCachedArabicAudio(updated.wordWithTashkeel, 'word');
          updated = {
            ...updated,
            word: nextWord,
            wordWithTashkeel: standaloneAr,
            normalizedKey: nextKey,
            vocalizedWord: nextVocalized,
          };
        }
      }

      if (cardChanged) listChanged = true;
      return updated;
    });
    return { next, changed: listChanged };
  };

  const activeRepair = repairCardList(params.activeVocabCards);
  if (activeRepair.changed) {
    params.onVocabRepaired(activeRepair.next);
  }

  // Also scan any other qalam_vocab_cards_v2::* stores in localStorage for placeholders
  let repairedOtherAccountCards = 0;
  if (typeof window !== 'undefined') {
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const storageKey = window.localStorage.key(i);
        if (!storageKey || !storageKey.startsWith('qalam_vocab_cards_v2::')) continue;
        const raw = window.localStorage.getItem(storageKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as VocabCard[];
        if (!Array.isArray(parsed)) continue;
        let touched = false;
        const fixed = parsed.map((c) => {
          if (c.englishMeaning?.trim().startsWith('Contextual Arabic word')) {
            touched = true;
            repairedOtherAccountCards += 1;
            return {
              ...c,
              englishMeaning: 'Translation pending — tap Translate or Edit to retry',
            };
          }
          return c;
        });
        if (touched) {
          window.localStorage.setItem(storageKey, JSON.stringify(fixed));
        }
      }
    } catch {
      // Ignore storage scan errors
    }
  }

  // 3. Clear Gemini response cache + cooldowns & stale TTS audio caches
  const geminiCleared = clearGeminiResponseCaches();
  const audioCleared = clearAllArabicAudioCaches();

  return {
    repairedAt: Date.now(),
    removedWordCachePlaceholders,
    cleanedVocabPlaceholders,
    normalizedVocabCards,
    preservedCustomEditedCards,
    clearedGeminiCacheEntries: geminiCleared.clearedMemory + geminiCleared.clearedPersistent,
    clearedAudioCacheEntries: audioCleared.clearedMemory + audioCleared.clearedPersistent,
    repairedOtherAccountCards,
    nextVocabCards: activeRepair.next,
    nextAnalysisCache: cleanedWordCache,
  };
}

export async function runAdminVocabTranslationRepair(params: {
  actorUser: AuthUser | null;
  activeVocabCards: VocabCard[];
  analysisCache: Record<string, WordAnalysis>;
  onVocabRepaired: (nextCards: VocabCard[]) => void;
  onAnalysisCacheRepaired: (nextCache: Record<string, WordAnalysis>) => void;
  onProgress?: (progress: TranslationRepairProgress) => void;
}): Promise<{ nextCards: VocabCard[]; summary: TranslationRepairSummary }> {
  assertAdminActor(params.actorUser);
  return repairMissingCardTranslations({
    activeUser: params.actorUser,
    cards: params.activeVocabCards,
    analysisCache: params.analysisCache,
    onCardsRepaired: params.onVocabRepaired,
    onAnalysisCacheRepaired: params.onAnalysisCacheRepaired,
    onProgress: params.onProgress,
  });
}

export interface LiveToolTestResult {
  tool: 'gemini_ping' | 'supabase_ping' | 'translation' | 'audio' | 'vocab_edit_cache';
  ok: boolean;
  durationMs: number;
  summary: string;
  details: string;
}

export async function pingSupabaseApiStatus(
  actorUser: AuthUser | null
): Promise<LiveToolTestResult> {
  assertAdminActor(actorUser);
  const res = await pingSupabaseConnection();
  return {
    tool: 'supabase_ping',
    ok: res.ok,
    durationMs: res.latencyMs,
    summary: `Supabase: ${res.status}`,
    details: res.details || 'Connection check completed.',
  };
}

export async function pingGeminiApiStatus(
  actorUser: AuthUser | null
): Promise<LiveToolTestResult> {
  assertAdminActor(actorUser);
  const started = performance.now();
  const controller = new AbortController();
  const timer = window.setTimeout(
    () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
    30000
  );

  try {
    const serverStatus = await fetchServerGeminiStatus(controller.signal);
    if (serverStatus.reachable && !serverStatus.configured) {
      return {
        tool: 'gemini_ping',
        ok: false,
        durationMs: Math.round(performance.now() - started),
        summary: 'Server GEMINI_API_KEY is not configured',
        details:
          serverStatus.runtime === 'cloudflare-worker'
            ? 'Add GEMINI_API_KEY under Cloudflare Workers > Settings > Variables & Secrets.'
            : 'Set GEMINI_API_KEY in Settings > Secrets so server-side AI features can respond.',
      };
    }

    const ping = await pingServerGeminiHealth(controller.signal);
    const durationMs = Math.round(performance.now() - started);

    if (ping.ok) {
      return {
        tool: 'gemini_ping',
        ok: true,
        durationMs,
        summary: `Server Gemini AI HTTP ${ping.status} OK`,
        details: `Live server probe succeeded via ${ping.modelUsed || 'gemini-4-hydrogen'} (${ping.source || serverStatus.source}).`,
      };
    }

    if (ping.status === 405) {
      return {
        tool: 'gemini_ping',
        ok: false,
        durationMs,
        summary: 'Server route /api/gemini/ping returned HTTP 405',
        details: 'Server route POST /api/gemini/ping must be active to check server Gemini health.',
      };
    }

    const snippet = (ping.message || '').replace(/\s+/g, ' ').slice(0, 180);
    return {
      tool: 'gemini_ping',
      ok: false,
      durationMs,
      summary: `Server Gemini AI returned HTTP ${ping.status}`,
      details: snippet || 'Server AI ping did not succeed.',
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - started);
    return {
      tool: 'gemini_ping',
      ok: false,
      durationMs,
      summary: 'Gemini API network/timeout error',
      details: err instanceof Error ? err.message : String(err),
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function testTranslationTool(
  actorUser: AuthUser | null,
  sampleArabic: string
): Promise<LiveToolTestResult> {
  assertAdminActor(actorUser);
  const word = sampleArabic.trim() || 'مَكْتَبَة';
  const started = performance.now();

  try {
    const res = await analyzeArabicWordClient({
      word,
      contextSentence: word,
      level: 'intermediate',
    });
    const durationMs = Math.round(performance.now() - started);
    return {
      tool: 'translation',
      ok: true,
      durationMs,
      summary: `Translated "${res.wordWithTashkeel}" → "${res.englishMeaning}" (${res.source || 'gemini'})`,
      details: [
        `POS: ${res.partOfSpeech}`,
        res.transliteration ? `Transliteration: ${res.transliteration}` : '',
        `Examples returned: ${res.examples.length}`,
        res.notice ? `Notice: ${res.notice}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    };
  } catch (err) {
    const durationMs = Math.round(performance.now() - started);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      tool: 'translation',
      ok: false,
      durationMs,
      summary: 'Translation call returned an error',
      details: msg,
    };
  }
}

export async function testAudioPlaybackTool(
  actorUser: AuthUser | null,
  sampleArabic: string
): Promise<LiveToolTestResult> {
  assertAdminActor(actorUser);
  const text = sampleArabic.trim() || 'مَرْحَبًا';
  const started = performance.now();
  const beforeSnap = getAudioDiagnosticsSnapshot();

  unlockArabicAudioContext();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (ok: boolean, summary: string, details: string) => {
      if (settled) return;
      settled = true;
      resolve({
        tool: 'audio',
        ok,
        durationMs: Math.round(performance.now() - started),
        summary,
        details,
      });
    };

    const watchdog = window.setTimeout(() => {
      finish(
        false,
        'Audio test timed out after 7s',
        `Arabic voices installed: ${beforeSnap.arabicVoices.length} | Audio cooldown: ${
          beforeSnap.geminiAudioCooldownActive ? `${beforeSnap.geminiAudioCooldownRemainingSec}s` : 'none'
        }`
      );
    }, 7000);

    speakArabic(text, {
      mode: 'word',
      rate: 1,
      onStart: () => {
        window.clearTimeout(watchdog);
        const afterSnap = getAudioDiagnosticsSnapshot();
        const src = afterSnap.lastTtsPlaybackSource;
        const isNeural = src === 'gemini-wav' || src === 'cache-wav';
        const sourceLabel =
          src === 'gemini-wav'
            ? `Gemini Neural WAV (${afterSnap.lastTtsModel || 'gemini-3.8-flash-lite-tts'})`
            : src === 'cache-wav'
              ? 'Cached Neural WAV'
              : src === 'server-fallback'
                ? `Fallback MP3 (Reason: ${afterSnap.lastTtsFallbackReason || 'Gemini unavailable'})`
                : src === 'public-web'
                  ? `Public Web TTS Fallback (Reason: ${afterSnap.lastTtsFallbackReason || 'Server TTS skipped'})`
                  : src === 'speech-synthesis'
                    ? 'Browser SpeechSynthesis Fallback'
                    : 'Audio stream';
        finish(
          true,
          `Audio playback started for "${text}" via ${isNeural ? 'Gemini Neural Voice' : sourceLabel}`,
          `Engine: ${sourceLabel} | Browser ar-* voices: ${afterSnap.arabicVoices.length} | Cached clips (mem/disk): ${afterSnap.memoryCachedClips}/${afterSnap.persistentCachedClips}`
        );
      },
      onError: (msg) => {
        window.clearTimeout(watchdog);
        const afterSnap = getAudioDiagnosticsSnapshot();
        finish(
          false,
          'Audio playback reported diagnostic error',
          `${msg} | Browser ar-* voices: ${afterSnap.arabicVoices.length} | Gemini cooldown: ${
            afterSnap.geminiAudioCooldownActive
              ? `${afterSnap.geminiAudioCooldownRemainingSec}s`
              : 'inactive'
          }`
        );
      },
    });
  });
}

export function testVocabEditAndCacheTool(
  actorUser: AuthUser | null,
  sampleArabic: string
): LiveToolTestResult {
  assertAdminActor(actorUser);
  const started = performance.now();
  const input = sampleArabic.trim() || 'كِتَابًا';

  const standalone = applySmartPartialTashkeel(
    normalizeStandaloneVocabWord(input, { wordType: 'اسم', partOfSpeech: 'Noun' }) || input
  );
  const pausal = stripFinalIrabForSpeech(standalone, { wordType: 'اسم', partOfSpeech: 'Noun' });
  invalidateCachedArabicAudio(input, 'word');
  invalidateCachedArabicAudio(standalone, 'word');

  const durationMs = Math.round(performance.now() - started);
  const caseStripped = standalone !== input;

  return {
    tool: 'vocab_edit_cache',
    ok: Boolean(standalone && pausal),
    durationMs,
    summary: `Normalized "${input}" → "${standalone}" (Pausal speech: "${pausal}")`,
    details: `Case-ending normalized: ${caseStripped ? 'Yes' : 'Already standalone'} · Cache invalidation executed cleanly`,
  };
}

export function formatDiagnosticReportText(params: {
  health: AdminHealthSnapshot;
  repair?: AutoRepairReport | null;
  translationRepair?: TranslationRepairSummary | null;
  testResults?: LiveToolTestResult[];
}): string {
  const { health, repair, translationRepair, testResults = [] } = params;
  const checkErrorEntries = Object.entries(health.checkErrors || {}).filter(([, msg]) => Boolean(msg));
  const lines = [
    '=== Qalam Admin Diagnostics Report ===',
    `Generated: ${new Date().toISOString()}`,
    `Last Scanned At: ${new Date(health.checkedAt).toISOString()}`,
    `Server Gemini AI: ${health.apiKeyConfigured ? `${health.apiKeyMasked} [${health.apiKeyFormat}]` : 'MISSING'}`,
    `Gemini Status: ${health.geminiStatusSummary}`,
    `Supabase Cloud DB: ${
      health.supabase.isConfigured
        ? `Configured [${health.supabase.maskedKey}] - ${health.supabase.statusSummary}`
        : 'Not Configured (Operating in Local Fallback Mode)'
    }`,
    `Gemini Text Cooldown: ${
      health.geminiText.cooldownActive
        ? `ACTIVE (${health.geminiText.cooldownRemainingSec}s) - ${health.geminiText.quotaReason || ''}`
        : 'Ready (No cooldown)'
    }`,
    `AudioContext: ${health.audioContextState} | Audio Path Ready: ${health.audioPathReady ? 'Yes' : 'No'}`,
    `Gemini Audio Cooldown: ${
      health.audio.geminiAudioCooldownActive
        ? `ACTIVE (${health.audio.geminiAudioCooldownRemainingSec}s)`
        : 'Ready (No cooldown)'
    }${health.audio.geminiAudioRejectedReason ? ` | Rejected: ${health.audio.geminiAudioRejectedReason}` : ''}`,
    `Browser SpeechSynthesis: ${health.audio.speechSynthesisSupported ? 'Supported' : 'Unsupported'} | Total voices: ${health.audio.totalVoices} | Arabic (ar-*) voices: ${health.audio.arabicVoices.length}`,
    ...(health.audio.arabicVoices.length > 0
      ? [`  Voices: ${health.audio.arabicVoices.map((v) => `${v.name} (${v.lang})`).join(', ')}`]
      : []),
    `Caches: WordCache=${health.wordCacheTotal} (Placeholders=${health.wordCachePlaceholders}) | GeminiRespCache=${health.geminiText.persistentCacheEntries} | TTSCache(mem/disk)=${health.audio.memoryCachedClips}/${health.audio.persistentCachedClips}`,
    `Vocabulary Deck: Total=${health.vocabCardsTotal} | CustomEdited=${health.vocabCardsCustomEdited} | NeedsNormalization=${health.vocabCardsNeedingNormalization} | Placeholders=${health.vocabCardsWithPlaceholders}`,
    ...(checkErrorEntries.length > 0
      ? [
          '--- Isolated Check Errors ---',
          ...checkErrorEntries.map(([checkName, msg]) => `[${checkName}] ${msg}`),
        ]
      : []),
  ];

  if (repair) {
    lines.push(
      '--- Last Auto-Repair Run ---',
      `Removed WordCache Placeholders: ${repair.removedWordCachePlaceholders}`,
      `Cleaned Vocab Placeholders: ${repair.cleanedVocabPlaceholders} (Other stores: ${repair.repairedOtherAccountCards})`,
      `Normalized Standalone Cards: ${repair.normalizedVocabCards} (Preserved custom edits: ${repair.preservedCustomEditedCards})`,
      `Cleared Stale Caches (Gemini/Audio): ${repair.clearedGeminiCacheEntries} / ${repair.clearedAudioCacheEntries}`
    );
  }

  if (translationRepair) {
    lines.push(
      '--- Last Missing Translation Repair Run ---',
      `Scanned: ${translationRepair.scannedCount} | Affected: ${translationRepair.affectedCount} | Fixed: ${translationRepair.fixedCount} | Needs Retry: ${translationRepair.retryCount}`,
      `Supabase vocabulary_cards Sync: ${
        translationRepair.supabaseAttempted
          ? translationRepair.supabaseSynced
            ? `Synced (${translationRepair.supabaseSyncedCount} cards)`
            : `Failed (${translationRepair.supabaseError || 'Unknown error'})`
          : 'Not attempted'
      }`
    );
  }

  if (testResults.length > 0) {
    lines.push('--- Live Tool Test Results ---');
    for (const t of testResults) {
      lines.push(`[${t.ok ? 'PASS' : 'WARN/ERR'}] ${t.tool} (${t.durationMs}ms): ${t.summary} — ${t.details}`);
    }
  }

  return lines.join('\n');
}
