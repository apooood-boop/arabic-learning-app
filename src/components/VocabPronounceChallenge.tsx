import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Shuffle,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { getLexiconSpeechText } from '../data/fallbackLexicon';
import {
  VOCAB_PRONOUNCE_CHALLENGE_POINTS,
  VOCAB_PRONOUNCE_DAILY_MAX_COUNT,
} from '../data/rewardsCatalog';
import {
  ProficiencyLevel,
  SrsRating,
  VocabCard,
} from '../types/arabic';
import {
  applySmartPartialTashkeel,
  speakArabic,
  stripTashkeel,
  unlockArabicAudioContext,
} from '../utils/arabic';
import { stopAllAppAudio } from '../utils/audioManager';
import {
  evaluatePronunciationAttempt,
  type PronunciationEvalResult,
  useArabicSpeechRecognition,
} from '../utils/arabicSpeechEval';
import { playMilestoneOrSuccessSfx } from '../utils/uiSounds';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';

export interface VocabPronounceAwardResult {
  awardedPoints: number;
  dailyCount: number;
  capped: boolean;
}

interface VocabPronounceChallengeProps {
  cards: VocabCard[];
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  selectedLevel?: ProficiencyLevel;
  dailyCompletedCount: number;
  dailyMaxCount?: number;
  pointsPerChallenge?: number;
  rewardedTodayCardIds?: string[];
  onAwardPronouncePoints?: (card: VocabCard) => VocabPronounceAwardResult;
  onRecordReview?: () => void;
  onRateSrs?: (id: string, rating: SrsRating) => void;
}

interface DiacriticHint {
  markNameAr: string;
  markNameEn: string;
  tipAr: string;
  tipEn: string;
}

const DIACRITIC_DETECTORS: Array<{
  regex: RegExp;
  hint: DiacriticHint;
}> = [
  {
    regex: /\u0651/,
    hint: {
      markNameAr: 'الشَّدَّة ( ّ )',
      markNameEn: 'Shadda ( ّ )',
      tipAr: 'أَطِل زمن الحرف المشدَّد قليلاً مع نبرة واضحة دون تقطيع.',
      tipEn: 'Hold the doubled consonant slightly longer for crisp stress.',
    },
  },
  {
    regex: /[\u064B\u064C\u064D]/,
    hint: {
      markNameAr: 'التَّنْوين ( ـً / ـٌ / ـٍ )',
      markNameEn: 'Tanween',
      tipAr: 'يُلفظ التنوين نوناً ساكنة لطيفة عند الوصل، ويمكن الوقف عليه بالسكون (ومداً بالألف للفتح المنوّن).',
      tipEn: 'Pronounce a soft -n ending when continuing, or pause calmly at the end of the word.',
    },
  },
  {
    regex: /\u0652/,
    hint: {
      markNameAr: 'السُّكون ( ْ )',
      markNameEn: 'Sukun ( ْ )',
      tipAr: 'اسكن على الحرف الساكن بسلاسة من غير حركة زائدة بعده.',
      tipEn: 'Rest cleanly on the silent consonant without adding an extra vowel.',
    },
  },
  {
    regex: /\u064E/,
    hint: {
      markNameAr: 'الفَتْحة ( َ )',
      markNameEn: 'Fatha ( َ )',
      tipAr: 'افتح الفم بخفّة لإبراز حركة الفتحة القصيرة.',
      tipEn: 'Keep the short "a" open and light.',
    },
  },
  {
    regex: /\u064F/,
    hint: {
      markNameAr: 'الضَّمَّة ( ُ )',
      markNameEn: 'Damma ( ُ )',
      tipAr: 'اضمم الشفتين بوضوح لإبراز حركة الضمة القصيرة.',
      tipEn: 'Round the lips lightly for the short "u" sound.',
    },
  },
  {
    regex: /\u0650/,
    hint: {
      markNameAr: 'الكَسْرة ( ِ )',
      markNameEn: 'Kasra ( ِ )',
      tipAr: 'أمل اللسان قليلاً لإظهار الكسرة الصافية.',
      tipEn: 'Keep the short "i" crisp and clear.',
    },
  },
];

function extractGentleDiacriticGuide(vocalizedWord: string): {
  hints: DiacriticHint[];
  gentleTipAr: string;
  gentleTipEn: string;
} {
  const hints: DiacriticHint[] = [];
  for (const item of DIACRITIC_DETECTORS) {
    if (item.regex.test(vocalizedWord)) {
      hints.push(item.hint);
    }
  }

  const topHint = hints[0];
  if (topHint) {
    return {
      hints: hints.slice(0, 4),
      gentleTipAr: `تنبيه لطيف للحركات (${topHint.markNameAr}): ${topHint.tipAr}`,
      gentleTipEn: `Gentle Harakat note (${topHint.markNameEn}): ${topHint.tipEn}`,
    };
  }

  return {
    hints: [],
    gentleTipAr:
      'تذكير لطيف: راقب وضوح المدود والحركات القصيرة على مخارج الحروف أثناء النطق.',
    gentleTipEn:
      'Gentle reminder: keep short vowels and long vowels balanced across the word.',
  };
}

function buildOrderedDeck(
  cards: VocabCard[],
  rewardedTodayIds: Set<string>,
  shuffleSeed: number
): VocabCard[] {
  if (cards.length === 0) return [];
  const notDone = cards.filter((c) => !rewardedTodayIds.has(c.id));
  const alreadyDone = cards.filter((c) => rewardedTodayIds.has(c.id));
  const pool = [...notDone, ...alreadyDone];
  if (shuffleSeed === 0) return pool;

  const copy = [...pool];
  let seed = shuffleSeed * 2654435761;
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function VocabPronounceChallenge({
  cards,
  speechRate,
  onChangeSpeechRate,
  selectedLevel = 'intermediate',
  dailyCompletedCount,
  dailyMaxCount = VOCAB_PRONOUNCE_DAILY_MAX_COUNT,
  pointsPerChallenge = VOCAB_PRONOUNCE_CHALLENGE_POINTS,
  rewardedTodayCardIds = [],
  onAwardPronouncePoints,
  onRecordReview,
  onRateSrs,
}: VocabPronounceChallengeProps) {
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const rewardedSet = useMemo(() => new Set(rewardedTodayCardIds), [rewardedTodayCardIds]);

  const deck = useMemo(
    () => buildOrderedDeck(cards, rewardedSet, shuffleSeed),
    // Keep current order stable mid-round when rewardedSet updates until user shuffles
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, shuffleSeed]
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [evalResult, setEvalResult] = useState<PronunciationEvalResult | null>(null);
  const [challengeStatus, setChallengeStatus] = useState<
    'idle' | 'passed_mic' | 'passed_manual' | 'retry'
  >('idle');
  const [awardNotice, setAwardNotice] = useState<{
    awardedPoints: number;
    capped: boolean;
  } | null>(null);
  const [showManualFallback, setShowManualFallback] = useState(false);
  const [completedSessionIds, setCompletedSessionIds] = useState<Record<string, boolean>>({});

  const speechRec = useArabicSpeechRecognition({ continuous: false });
  const wasListeningRef = useRef(false);
  const hasEvaluatedTurnRef = useRef(false);

  const safeIndex = deck.length > 0 ? Math.min(currentIndex, deck.length - 1) : 0;
  const currentCard = deck[safeIndex] ?? null;

  useEffect(() => {
    setCurrentIndex((prev) => (deck.length === 0 ? 0 : Math.min(prev, deck.length - 1)));
  }, [deck.length]);

  useEffect(() => {
    return () => {
      stopAllAppAudio();
    };
  }, []);

  const targetVocalized = useMemo(() => {
    if (!currentCard) return '';
    return currentCard.hasCustomEdits
      ? currentCard.wordWithTashkeel
      : currentCard.vocalizedWord ||
          applySmartPartialTashkeel(currentCard.wordWithTashkeel || currentCard.word);
  }, [currentCard]);

  const diacriticGuide = useMemo(
    () => extractGentleDiacriticGuide(targetVocalized || currentCard?.wordWithTashkeel || ''),
    [currentCard?.wordWithTashkeel, targetVocalized]
  );

  const handlePlayWord = useCallback(() => {
    if (!currentCard) return;
    unlockArabicAudioContext();
    if (audioState !== 'idle') {
      stopAllAppAudio();
      setAudioState('idle');
      return;
    }

    const speechText = currentCard.hasCustomEdits
      ? currentCard.wordWithTashkeel
      : currentCard.vocalizedWord ||
        getLexiconSpeechText(
          currentCard.word,
          currentCard.wordWithTashkeel,
          currentCard.wordType,
          currentCard.partOfSpeech
        );

    const cardLevel = currentCard.level ?? selectedLevel;
    speakArabic(currentCard.wordWithTashkeel, {
      rate: speechRate,
      level: cardLevel,
      naturalPace: cardLevel === 'advanced',
      mode: 'word',
      vocalizedText: speechText,
      meaningHint: currentCard.englishMeaning,
      wordType: currentCard.wordType,
      partOfSpeech: currentCard.partOfSpeech,
      onLoading: () => setAudioState('loading'),
      onStart: () => setAudioState('playing'),
      onEnd: () => setAudioState('idle'),
    });
  }, [audioState, currentCard, selectedLevel, speechRate]);

  const completeSuccess = useCallback(
    (card: VocabCard, via: 'mic' | 'manual') => {
      const alreadyCompletedThisTurn = Boolean(completedSessionIds[card.id]);
      setChallengeStatus(via === 'mic' ? 'passed_mic' : 'passed_manual');
      playMilestoneOrSuccessSfx();

      if (!alreadyCompletedThisTurn) {
        setCompletedSessionIds((prev) => ({ ...prev, [card.id]: true }));
        if (onAwardPronouncePoints) {
          const res = onAwardPronouncePoints(card);
          setAwardNotice({ awardedPoints: res.awardedPoints, capped: res.capped });
        }
        onRecordReview?.();
        if (onRateSrs && card.srsRating === 'hard') {
          onRateSrs(card.id, 'good');
        }
      }
    },
    [completedSessionIds, onAwardPronouncePoints, onRateSrs, onRecordReview]
  );

  const evaluateMicTranscript = useCallback(
    (rawTranscript: string) => {
      if (!currentCard) return;
      const clean = rawTranscript.trim();
      if (!clean) return;
      hasEvaluatedTurnRef.current = true;
      const level = currentCard.level ?? selectedLevel;
      const result = evaluatePronunciationAttempt(
        targetVocalized || currentCard.wordWithTashkeel,
        clean,
        level
      );
      setEvalResult(result);

      const hasMatchedWord = result.tokens.some((t) => t.status === 'matched');
      const isPass = result.scorePercent >= 65 || (hasMatchedWord && result.scorePercent >= 55);
      if (isPass) {
        completeSuccess(currentCard, 'mic');
      } else {
        setChallengeStatus('retry');
      }
    },
    [completeSuccess, currentCard, selectedLevel, targetVocalized]
  );

  // Automatically evaluate right when Web Speech recognition finishes capturing a spoken attempt
  useEffect(() => {
    const wasListening = wasListeningRef.current;
    wasListeningRef.current = speechRec.isListening;
    if (wasListening && !speechRec.isListening && !hasEvaluatedTurnRef.current) {
      const spoken = (speechRec.getSnapshotTranscript() || speechRec.combinedTranscript).trim();
      if (spoken) {
        evaluateMicTranscript(spoken);
      }
    }
  }, [
    evaluateMicTranscript,
    speechRec,
    speechRec.combinedTranscript,
    speechRec.isListening,
  ]);

  const resetTurnState = useCallback(() => {
    stopAllAppAudio();
    setAudioState('idle');
    speechRec.reset();
    hasEvaluatedTurnRef.current = false;
    setEvalResult(null);
    setChallengeStatus('idle');
    setAwardNotice(null);
    setShowManualFallback(false);
  }, [speechRec]);

  const handleSelectCardIndex = useCallback(
    (nextIdx: number) => {
      if (deck.length === 0) return;
      resetTurnState();
      setCurrentIndex(((nextIdx % deck.length) + deck.length) % deck.length);
    },
    [deck.length, resetTurnState]
  );

  const handleToggleMic = useCallback(() => {
    unlockArabicAudioContext();
    stopAllAppAudio();
    setAudioState('idle');

    if (speechRec.isListening) {
      speechRec.stop();
      const snapshot = (speechRec.getSnapshotTranscript() || speechRec.combinedTranscript).trim();
      if (snapshot && !hasEvaluatedTurnRef.current) {
        evaluateMicTranscript(snapshot);
      }
      return;
    }

    hasEvaluatedTurnRef.current = false;
    setEvalResult(null);
    setChallengeStatus('idle');
    setAwardNotice(null);
    const started = speechRec.start();
    if (!started) {
      setShowManualFallback(true);
    }
  }, [evaluateMicTranscript, speechRec]);

  const handleConfirmManualPractice = useCallback(() => {
    if (!currentCard) return;
    unlockArabicAudioContext();
    stopAllAppAudio();
    setAudioState('idle');
    speechRec.stop();
    setEvalResult(null);
    completeSuccess(currentCard, 'manual');
  }, [completeSuccess, currentCard, speechRec]);

  if (!currentCard) {
    return (
      <div className="rounded-2xl border border-[#DCE5D3] bg-white p-8 text-center shadow-2xs space-y-2">
        <p dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
          أضف كلمات إلى مفرداتك لبدء تحدّي النطق
        </p>
        <p className="text-xs text-[#5A6552]">
          Save Arabic words or phrases to your deck to start practicing pronunciation.
        </p>
      </div>
    );
  }

  const dailyPointsEarned = Math.min(dailyCompletedCount, dailyMaxCount) * pointsPerChallenge;
  const dailyPointsCap = dailyMaxCount * pointsPerChallenge;
  const dailyCapped = dailyCompletedCount >= dailyMaxCount;
  const hasCardRewardToday = rewardedSet.has(currentCard.id) || Boolean(completedSessionIds[currentCard.id]);
  const micUnavailableOrErrored =
    !speechRec.isSupported ||
    speechRec.errorKind === 'unsupported' ||
    speechRec.errorKind === 'permission-denied' ||
    speechRec.errorKind === 'no-mic';

  return (
    <div className="space-y-4">
      {/* Top Daily Challenge Progress & Speed Bar */}
      <div className="rounded-2xl border border-[#DCE5D3] bg-white px-4 py-3.5 sm:px-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#2D3B22] text-[#FACC15]">
              <Mic className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-sm font-bold text-[#1F2718]"
                >
                  تحدّي النطق اليومي
                </span>
                <span className="text-xs font-medium text-[#5A6552]">
                  · Pronunciation Challenge
                </span>
              </div>
              <p className="text-[11px] text-[#5A6552]" dir="rtl" lang="ar">
                +{pointsPerChallenge} نقاط لكل نطق ناجح · حد أقصى {dailyMaxCount} تحديات ({dailyPointsCap} نقطة/يوم)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                dailyCapped
                  ? 'border-[#D4A338]/45 bg-[#FFFBEB] text-[#855A0C]'
                  : 'border-[#DCE5D3] bg-[#F4F7EF] text-[#2D3B22]'
              }`}
            >
              <Award className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                {Math.min(dailyCompletedCount, dailyMaxCount)}/{dailyMaxCount}
              </span>
              <span className="text-[#DCE5D3]" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#9A6F14]">
                +{dailyPointsEarned}/{dailyPointsCap} pts
              </span>
            </div>

            {onChangeSpeechRate && (
              <SpeechSpeedControl
                rate={speechRate}
                onChange={onChangeSpeechRate}
                variant="compact"
              />
            )}
          </div>
        </div>
      </div>

      {/* Main Prompt Card */}
      <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-sm space-y-5">
        {/* Card Index & Deck Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
          <div className="flex items-center gap-2">
            <span className="font-mono tabular-nums font-semibold text-[#2D3B22]">
              {safeIndex + 1} / {deck.length}
            </span>
            {hasCardRewardToday && (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                <span className="font-arabic-cairo">تمت ممارستها</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSelectCardIndex(safeIndex - 1)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
            >
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Prev</span>
            </button>
            <button
              type="button"
              onClick={() => {
                resetTurnState();
                setShuffleSeed((s) => s + 1);
                setCurrentIndex(0);
              }}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
              title="ترتيب عشوائي · Shuffle"
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-arabic-cairo">خلط</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectCardIndex(safeIndex + 1)}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
            >
              <span className="font-arabic-cairo">التالي</span>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Target Arabic Word Display */}
        <div className="rounded-2xl border border-[#DCE5D3]/80 bg-[#FAFBF8] px-4 py-6 sm:px-6 text-center space-y-2.5">
          <div
            dir="rtl"
            lang="ar"
            className="font-arabic text-3xl sm:text-4xl md:text-5xl font-bold leading-relaxed text-[#1F2718]"
          >
            {targetVocalized}
          </div>
          {currentCard.transliteration && (
            <p className="font-mono text-xs sm:text-sm text-[#5A6552]">
              {currentCard.transliteration}
            </p>
          )}
          {currentCard.englishMeaning && (
            <p className="text-sm sm:text-base font-semibold text-[#2D3B22]">
              {currentCard.englishMeaning}
            </p>
          )}
        </div>

        {/* Listen & Microphone Action Row */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
          <button
            type="button"
            onClick={handlePlayWord}
            className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all cursor-pointer touch-manipulation ${
              audioState !== 'idle'
                ? 'border-[#2D3B22] bg-[#EEF2E9] text-[#2D3B22]'
                : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22]/40 hover:bg-[#FAFBF8]'
            }`}
          >
            {audioState === 'loading' ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#D4A338]" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
            )}
            <span className="font-arabic-cairo">
              {audioState === 'playing' ? 'إيقاف الصوت · Stop' : 'استمع للكلمة · Listen'}
            </span>
          </button>

          {speechRec.isSupported && (
            <button
              type="button"
              onClick={handleToggleMic}
              className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold shadow-xs transition-all cursor-pointer touch-manipulation ${
                speechRec.isListening
                  ? 'bg-rose-600 text-white hover:bg-rose-700 animate-pulse'
                  : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
              }`}
            >
              {speechRec.isListening ? (
                <>
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span className="font-arabic-cairo">إيقاف والتحقّق · Stop &amp; Check</span>
                </>
              ) : (
                <>
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">انطق عبر الميكروفون · Speak</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Live Transcript Preview while listening */}
        {(speechRec.isListening || speechRec.combinedTranscript) && !evalResult && (
          <div className="rounded-xl border border-[#DCE5D3] bg-[#F4F7EF] px-4 py-3 text-center space-y-1">
            <p className="text-[11px] font-semibold text-[#5A6552]">
              {speechRec.isListening
                ? 'جاري الاستماع... تحدّث بوضوح · Listening...'
                : 'ما التقطه الميكروفون · Captured transcript:'}
            </p>
            <p dir="rtl" lang="ar" className="font-arabic text-xl font-bold text-[#1F2718]">
              {speechRec.combinedTranscript || '...'}
            </p>
            {!speechRec.isListening && speechRec.combinedTranscript.trim() && (
              <button
                type="button"
                onClick={() => evaluateMicTranscript(speechRec.combinedTranscript)}
                className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-[#2D3B22] px-3 py-1.5 text-xs font-semibold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer"
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-arabic-cairo">تحقّق الآن · Check Now</span>
              </button>
            )}
          </div>
        )}

        {/* Microphone Unavailable or Error Notice */}
        {speechRec.errorMessage && !evalResult && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 space-y-1">
            <p dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
              {speechRec.errorMessage.ar}
            </p>
            <p className="text-[11px] text-amber-800">{speechRec.errorMessage.en}</p>
          </div>
        )}

        {/* Gentle Fallback Toggle / Card (always reachable, auto-highlighted if mic unavailable) */}
        <div className="border-t border-[#DCE5D3]/70 pt-3">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setShowManualFallback((prev) => !prev)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                micUnavailableOrErrored || showManualFallback
                  ? 'border-[#D4A338]/55 bg-[#FFFBEB] text-[#855A0C]'
                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#1F2718]'
              }`}
            >
              {micUnavailableOrErrored && <MicOff className="h-3.5 w-3.5" aria-hidden="true" />}
              <span className="font-arabic-cairo">
                {micUnavailableOrErrored
                  ? 'الميكروفون غير متاح — تأكيد النطق ومراجعة الحركات'
                  : 'بديل لطيف بدون ميكروفون · Review Harakat & Confirm'}
              </span>
            </button>
          </div>

          {(showManualFallback || micUnavailableOrErrored) && challengeStatus !== 'passed_mic' && (
            <div className="mt-3 rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-bold text-[#2D3B22]">
                  مراجعة الحركات والتشكيل قبل التأكيد
                </p>
                <span className="text-[11px] text-[#5A6552]">
                  Zero point deduction · Gentle self-check
                </span>
              </div>

              {diacriticGuide.hints.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {diacriticGuide.hints.map((hint, idx) => (
                    <div
                      key={`${hint.markNameEn}-${idx}`}
                      className="rounded-xl border border-[#DCE5D3]/90 bg-white px-3 py-2 text-xs"
                    >
                      <div className="font-semibold text-[#2D3B22]" dir="rtl" lang="ar">
                        {hint.markNameAr}{' '}
                        <span className="font-normal text-[#5A6552]">· {hint.markNameEn}</span>
                      </div>
                      <p dir="rtl" lang="ar" className="mt-0.5 text-[11px] text-[#4A5543]">
                        {hint.tipAr}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p dir="rtl" lang="ar" className="text-xs text-[#4A5543]">
                  استمع للكلمة ثم ردّدها بصوت واضح مع الانتباه لمخارج الحروف ({stripTashkeel(currentCard.wordWithTashkeel)}).
                </p>
              )}

              {challengeStatus !== 'passed_manual' && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={handleConfirmManualPractice}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span className="font-arabic-cairo">
                      نطقتُ الكلمة وراجعتُ الحركات ✓ · Confirm Practice
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Encouraging Feedback & Gentle Diacritic Advisory Note */}
        {challengeStatus !== 'idle' && (
          <div
            className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
              challengeStatus === 'passed_mic' || challengeStatus === 'passed_manual'
                ? 'border-emerald-200 bg-emerald-50/75 text-emerald-950'
                : 'border-amber-200 bg-amber-50/80 text-amber-950'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {challengeStatus === 'retry' ? (
                    <RotateCcw className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-4 w-4 text-emerald-700 shrink-0" aria-hidden="true" />
                  )}
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold">
                    {challengeStatus === 'passed_mic'
                      ? evalResult?.summaryAr || 'أحسنت! نطق واضح وجميل.'
                      : challengeStatus === 'passed_manual'
                        ? 'أحسنت! واصل التدرّب بصوت واضح ومراجعة الحركات.'
                        : evalResult?.summaryAr || 'محاولة طيبة! استمع مرة أخرى ثم أعد المحاولة بهدوء.'}
                  </p>
                </div>
                <p className="text-xs opacity-85">
                  {challengeStatus === 'passed_mic'
                    ? evalResult?.summaryEn || 'Great job! Clear and accurate pronunciation.'
                    : challengeStatus === 'passed_manual'
                      ? 'Well done! Keep practicing aloud and noticing each short vowel.'
                      : evalResult?.summaryEn || 'Good effort! Listen once more and retry calmly (no points deducted).'}
                </p>
              </div>

              {awardNotice && (challengeStatus === 'passed_mic' || challengeStatus === 'passed_manual') && (
                <span
                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold shrink-0 ${
                    awardNotice.awardedPoints > 0
                      ? 'bg-[#2D3B22] text-[#FACC15]'
                      : 'bg-white/90 text-[#5A6552] border border-[#DCE5D3]'
                  }`}
                >
                  {awardNotice.awardedPoints > 0
                    ? `+${awardNotice.awardedPoints} نقطة · pts`
                    : 'اكتمل حد اليوم (+25)'}
                </span>
              )}
            </div>

            {evalResult?.spokenTextAr && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/80 px-3 py-2 text-xs">
                <span className="font-semibold text-[#5A6552]">ما سُمع:</span>
                <span dir="rtl" lang="ar" className="font-arabic text-base font-bold text-[#1F2718]">
                  {evalResult.spokenTextAr}
                </span>
                <span className="ms-auto font-mono font-bold text-[#2D3B22]">
                  {evalResult.scorePercent}%
                </span>
              </div>
            )}

            {/* Gentle Harakat Advisory Note (Zero point deduction) */}
            <div className="rounded-xl border border-[#DCE5D3]/80 bg-white/85 px-3.5 py-2.5 text-xs space-y-0.5 text-[#2D3B22]">
              <p dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
                {evalResult?.advisoryIrabAr || diacriticGuide.gentleTipAr}
              </p>
              <p className="text-[11px] text-[#5A6552]">
                {evalResult?.advisoryIrabEn || diacriticGuide.gentleTipEn}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {challengeStatus === 'retry' && speechRec.isSupported && (
                <button
                  type="button"
                  onClick={handleToggleMic}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100/60 cursor-pointer"
                >
                  <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="font-arabic-cairo">أعد المحاولة · Retry</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSelectCardIndex(safeIndex + 1)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-1.5 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer"
              >
                <span className="font-arabic-cairo">الكلمة التالية · Next Word</span>
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
