import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  Lock,
  Pencil,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  REWARD_VOCAB_MORE_EXAMPLES_ID,
  REWARDS_SHOP_CATALOG,
} from '../data/rewardsCatalog';
import { enrichWordMeta, getLexiconSpeechText } from '../data/fallbackLexicon';
import {
  PracticeStatus,
  RewardShopItem,
  SentencePair,
  SrsRating,
  VocabCard,
} from '../types/arabic';
import {
  applySmartPartialTashkeel,
  LEVEL_LABELS,
  speakArabic,
  unlockArabicAudioContext,
} from '../utils/arabic';
import { speakEnglishSpeech, stopAllAppAudio } from '../utils/audioManager';
import { fetchMoreWordExamplesClient } from '../utils/geminiClient';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';
import { SrsMasteryRing, VocabStatusBadge } from './SrsMasteryRing';

interface VocabQuickPracticeModalProps {
  card: VocabCard;
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  onUpdateStatus: (id: string, status: PracticeStatus) => void;
  onRateSrs?: (id: string, rating: SrsRating) => void;
  onEditCard?: (card: VocabCard) => void;
  ownedRewardIds?: string[];
  onUnlockFeatureInPlace?: (itemId: string) => {
    ok: boolean;
    missingPoints?: number;
    item?: RewardShopItem;
    message?: string;
  };
  onOpenDailyMissions?: () => void;
  onClose: () => void;
}

export function VocabQuickPracticeModal({
  card,
  speechRate,
  onChangeSpeechRate,
  onUpdateStatus,
  onRateSrs,
  onEditCard,
  ownedRewardIds = [],
  onUnlockFeatureInPlace,
  onOpenDailyMissions,
  onClose,
}: VocabQuickPracticeModalProps) {
  const [showMeaning, setShowMeaning] = useState(false);
  const [generatedSentences, setGeneratedSentences] = useState<SentencePair[]>([]);
  const [isGeneratingSentences, setIsGeneratingSentences] = useState(false);
  const [sentenceNotice, setSentenceNotice] = useState<string | null>(null);
  const [sentenceUnlockNotice, setSentenceUnlockNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [audioTarget, setAudioTarget] = useState<string | null>(null);
  const [audioPhase, setAudioPhase] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [isSpeakingEn, setIsSpeakingEn] = useState(false);
  const [ratedFeedback, setRatedFeedback] = useState<SrsRating | null>(null);

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      reqSeqRef.current += 1;
      stopAllAppAudio();
    };
  }, []);

  const handleClose = useCallback(() => {
    reqSeqRef.current += 1;
    stopAllAppAudio();
    setAudioTarget(null);
    setAudioPhase('idle');
    setIsSpeakingEn(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleClose]);

  const hasMoreExamplesUnlocked = ownedRewardIds.includes(REWARD_VOCAB_MORE_EXAMPLES_ID);
  const moreExamplesPrice =
    REWARDS_SHOP_CATALOG.find((item) => item.id === REWARD_VOCAB_MORE_EXAMPLES_ID)?.price ?? 25;

  const handleGenerateVariedSentences = useCallback(
    async (options?: { isInitialFreeLoad?: boolean }) => {
      if (isGeneratingSentences) return;
      const existingCount = (card.examples?.length ?? 0) + generatedSentences.length;
      if (!options?.isInitialFreeLoad && existingCount > 0 && !hasMoreExamplesUnlocked) {
        if (onUnlockFeatureInPlace) {
          const res = onUnlockFeatureInPlace(REWARD_VOCAB_MORE_EXAMPLES_ID);
          if (!res.ok) {
            const missing = Math.max(1, res.missingPoints ?? moreExamplesPrice);
            setSentenceUnlockNotice({
              ok: false,
              text: `You need ${missing} more points — تحتاج ${missing} نقطة إضافية لفتح توليد أمثلة إضافية.`,
            });
            return;
          }
          setSentenceUnlockNotice({
            ok: true,
            text:
              res.message ||
              'تم فتح أمثلة وسياقات إضافية للبطاقات وتفعيلها! · Extra examples unlocked',
          });
        } else {
          setSentenceUnlockNotice({
            ok: false,
            text: `You need ${moreExamplesPrice} more points`,
          });
          return;
        }
      }

      setIsGeneratingSentences(true);
      setSentenceNotice(null);
      const seq = ++reqSeqRef.current;

      try {
        const existingPool = [...(card.examples || []), ...generatedSentences];
        const res = await fetchMoreWordExamplesClient({
          word: card.wordWithTashkeel || card.word,
          englishMeaning: card.englishMeaning,
          partOfSpeech: card.partOfSpeech,
          level: card.level ?? 'intermediate',
          existingExamples: existingPool,
          count: 3,
          concisePractice: true,
        });

        if (!mountedRef.current || reqSeqRef.current !== seq) return;

        if (res.examples.length > 0) {
          setGeneratedSentences((prev) => [...res.examples, ...prev].slice(0, 6));
        } else {
          setSentenceNotice(
            'تم عرض الجمل المتاحة حالياً — يمكنك إعادة المحاولة لتوليد أمثلة إضافية.'
          );
        }

        if (res.notice && res.source === 'fallback') {
          setSentenceNotice(res.notice);
        }
      } catch {
        if (!mountedRef.current || reqSeqRef.current !== seq) return;
        setSentenceNotice('تعذر توليد جمل جديدة حالياً. حاول مرة أخرى بعد قليل.');
      } finally {
        if (mountedRef.current && reqSeqRef.current === seq) {
          setIsGeneratingSentences(false);
        }
      }
    },
    [
      card.englishMeaning,
      card.examples,
      card.level,
      card.partOfSpeech,
      card.word,
      card.wordWithTashkeel,
      generatedSentences,
      hasMoreExamplesUnlocked,
      isGeneratingSentences,
      moreExamplesPrice,
      onUnlockFeatureInPlace,
    ]
  );

  // If the card has no examples yet, automatically load concise varied-context practice sentences (always free baseline)
  const autoRequestedCardRef = useRef<string | null>(null);
  useEffect(() => {
    if (card.examples.length === 0 && autoRequestedCardRef.current !== card.id) {
      autoRequestedCardRef.current = card.id;
      void handleGenerateVariedSentences({ isInitialFreeLoad: true });
    }
  }, [card.examples.length, card.id, handleGenerateVariedSentences]);

  const { wordType, root } = enrichWordMeta(
    card.wordWithTashkeel,
    card.partOfSpeech,
    card.wordType,
    card.root
  );

  const displayWordAr = card.hasCustomEdits
    ? card.wordWithTashkeel
    : applySmartPartialTashkeel(card.wordWithTashkeel);

  const hasSimpleArabicMeaning =
    (card.level === 'intermediate' || card.level === 'advanced') &&
    Boolean(card.simpleArabicMeaning?.trim());

  const practiceSentences: Array<SentencePair & { isGenerated?: boolean }> = [
    ...generatedSentences.map((ex) => ({ ...ex, isGenerated: true })),
    ...(card.examples || []).map((ex) => ({ ...ex, isGenerated: false })),
  ];

  const handlePlayWord = () => {
    unlockArabicAudioContext();
    setIsSpeakingEn(false);
    if (audioTarget === 'word') {
      stopAllAppAudio();
      setAudioTarget(null);
      setAudioPhase('idle');
      return;
    }

    stopAllAppAudio();
    const vocalizedText = card.hasCustomEdits
      ? card.wordWithTashkeel
      : card.vocalizedWord ||
        getLexiconSpeechText(
          card.word,
          card.wordWithTashkeel,
          wordType,
          card.partOfSpeech
        );

    speakArabic(card.wordWithTashkeel, {
      rate: speechRate,
      level: card.level,
      naturalPace: card.level === 'advanced',
      mode: 'word',
      vocalizedText,
      meaningHint: card.englishMeaning,
      wordType,
      partOfSpeech: card.partOfSpeech,
      onLoading: () => {
        setAudioTarget('word');
        setAudioPhase('loading');
      },
      onStart: () => {
        setAudioTarget('word');
        setAudioPhase('playing');
      },
      onEnd: () => {
        setAudioTarget((curr) => (curr === 'word' ? null : curr));
        setAudioPhase('idle');
      },
      onError: () => {
        setAudioTarget(null);
        setAudioPhase('idle');
      },
    });
  };

  const handlePlaySentence = (arabicSentence: string, key: string) => {
    unlockArabicAudioContext();
    setIsSpeakingEn(false);
    if (audioTarget === key) {
      stopAllAppAudio();
      setAudioTarget(null);
      setAudioPhase('idle');
      return;
    }

    stopAllAppAudio();
    speakArabic(arabicSentence, {
      rate: speechRate,
      level: card.level,
      naturalPace: card.level === 'advanced',
      mode: 'example',
      vocalizedText: arabicSentence,
      onLoading: () => {
        setAudioTarget(key);
        setAudioPhase('loading');
      },
      onStart: () => {
        setAudioTarget(key);
        setAudioPhase('playing');
      },
      onEnd: () => {
        setAudioTarget((curr) => (curr === key ? null : curr));
        setAudioPhase('idle');
      },
      onError: () => {
        setAudioTarget(null);
        setAudioPhase('idle');
      },
    });
  };

  const handleSpeakEnglishMeaning = () => {
    const clean = card.englishMeaning?.trim();
    if (!clean) return;
    if (isSpeakingEn) {
      stopAllAppAudio();
      setIsSpeakingEn(false);
      return;
    }
    stopAllAppAudio();
    setAudioTarget(null);
    setAudioPhase('idle');
    setIsSpeakingEn(true);
    speakEnglishSpeech(clean, {
      rate: speechRate,
      onStart: () => setIsSpeakingEn(true),
      onEnd: () => setIsSpeakingEn(false),
      onError: () => setIsSpeakingEn(false),
    });
  };

  const handleRateRecall = (rating: SrsRating) => {
    if (onRateSrs) {
      onRateSrs(card.id, rating);
    } else {
      onUpdateStatus(card.id, rating === 'hard' ? 'needs_review' : 'learned');
    }
    setRatedFeedback(rating);
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#16200F]/65 backdrop-blur-xs p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-practice-modal-title"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg max-h-[85dvh] flex flex-col rounded-3xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden animate-card-reveal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="shrink-0 bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] px-4 sm:px-5 py-3 sm:py-4 text-white flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-[#FAFBF8] border border-[#DCE5D3]/60 shadow-xs mt-0.5">
              <SrsMasteryRing card={card} size="sm" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <h2
                id="quick-practice-modal-title"
                className="font-display text-sm sm:text-lg font-bold tracking-tight flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug"
              >
                <span className="font-arabic-cairo text-[#FEF08A]">تدرّب على الكلمة</span>
                <span className="text-white/40" aria-hidden="true">·</span>
                <span className="whitespace-nowrap">Practice Card</span>
              </h2>
              <p className="text-[11px] text-[#DCE5D3] leading-snug">
                اختبر التذكر، استمع للنطق والجمل، ثم قيّم استيعابك للعودة إلى القائمة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onEditCard && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onEditCard(card);
                }}
                title="تعديل البطاقة"
                aria-label={`Edit ${card.wordWithTashkeel}`}
                className="inline-flex h-8 sm:h-9 items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-2 sm:px-2.5 text-xs font-semibold text-white hover:bg-white/20 transition-colors cursor-pointer"
              >
                <Pencil className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                <span className="hidden sm:inline font-arabic-cairo">تعديل · Edit</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close practice card and return to list"
              className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer touch-manipulation"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Practice Content */}
        <div className="flex-1 min-h-0 p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain">
          {/* Status & Meta Strip */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <VocabStatusBadge status={card.status} srsRating={card.srsRating} />
              {wordType && (
                <span className="rounded-md border border-[#DCE5D3] bg-white px-2 py-0.5 font-arabic-cairo text-[11px] font-semibold text-[#2D3B22]">
                  {wordType}
                </span>
              )}
              {card.partOfSpeech && (
                <span className="rounded-md border border-[#CDE0C4] bg-[#EEF2E9] px-2 py-0.5 text-[11px] font-semibold text-[#2D3B22]">
                  {card.partOfSpeech}
                </span>
              )}
              {card.level && (
                <span className="rounded-md border border-[#DCE5D3] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#5A6552]">
                  {LEVEL_LABELS[card.level].en}
                </span>
              )}
              {root && (
                <span
                  dir="rtl"
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5CE8F] bg-[#FBF3DC] px-2 py-0.5 text-[11px] font-bold text-[#1F2718]"
                >
                  <span className="font-arabic-cairo text-[#7A5B10]">الجذر:</span>
                  <span className="font-mono">{root}</span>
                </span>
              )}
            </div>

            {onChangeSpeechRate && (
              <div className="shrink-0 self-start sm:self-auto">
                <SpeechSpeedControl
                  rate={speechRate}
                  onChange={onChangeSpeechRate}
                  variant="compact"
                />
              </div>
            )}
          </div>

          {/* Target Arabic Word Card + Pronunciation */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-white px-5 py-6 text-center shadow-2xs space-y-3">
            <p
              dir="rtl"
              lang="ar"
              className="font-arabic-scheherazade text-4xl sm:text-5xl font-bold text-[#1F2718] leading-[1.7] break-words select-text"
            >
              {displayWordAr}
            </p>

            {card.transliteration && (
              <p className="font-mono text-xs text-[#5A6552]" dir="ltr">
                {card.transliteration}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={handlePlayWord}
                aria-busy={audioTarget === 'word' && audioPhase === 'loading'}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-all cursor-pointer touch-manipulation ${
                  audioTarget === 'word'
                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A] ring-2 ring-[#DCE5D3]'
                    : 'border-[#DCE5D3] bg-[#FBF3DC]/75 text-[#7A5B10] hover:bg-[#FBF3DC]'
                }`}
              >
                {audioTarget === 'word' && audioPhase === 'loading' ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Volume2
                    className={`h-4 w-4 ${
                      audioTarget === 'word' && audioPhase === 'playing' ? 'animate-pulse' : ''
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span className="font-arabic-cairo">
                  {audioTarget === 'word'
                    ? audioPhase === 'loading'
                      ? 'تحميل... · Loading'
                      : 'إيقاف · Stop'
                    : 'استمع · Listen'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowMeaning((prev) => !prev)}
                aria-expanded={showMeaning}
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-all cursor-pointer touch-manipulation ${
                  showMeaning
                    ? 'border-[#3B4D2B] bg-[#EEF2E9] text-[#2D3B22]'
                    : 'border-[#D4A338] bg-gradient-to-r from-[#D4A338] to-[#E8B948] text-[#1F2718] shadow-xs hover:brightness-105'
                }`}
              >
                {showMeaning ? (
                  <>
                    <EyeOff className="h-4 w-4 text-[#5A6552]" aria-hidden="true" />
                    <span className="font-arabic-cairo">إخفاء · Hide</span>
                  </>
                ) : (
                  <>
                    <Eye className="h-4 w-4 text-[#1F2718]" aria-hidden="true" />
                    <span className="font-arabic-cairo">إظهار · Reveal</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Active Recall Meaning Panel */}
          {showMeaning && (
            <div className="rounded-2xl border border-[#3B4D2B]/30 bg-white p-4 space-y-3 animate-card-reveal shadow-2xs">
              {/* Simple Arabic Meaning FIRST (strictly for Intermediate & Advanced) */}
              {hasSimpleArabicMeaning && card.simpleArabicMeaning && (
                <div
                  dir="rtl"
                  lang="ar"
                  className="rounded-xl border border-[#E5CE8F] bg-[#FBF3DC]/70 px-3.5 py-2.5 text-right space-y-1"
                >
                  <p className="font-arabic-cairo text-[11px] font-bold text-[#7A5B10]">
                    معنى الكلمة
                  </p>
                  <p className="font-arabic-cairo text-sm sm:text-base font-semibold text-[#1F2718] leading-relaxed">
                    {card.simpleArabicMeaning.trim()}
                  </p>
                </div>
              )}

              {/* English Meaning + Listen */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#5A6552]">
                    English Meaning
                  </p>
                  <p className="font-display text-lg sm:text-xl font-bold text-[#1F2718] leading-snug break-words">
                    {card.englishMeaning}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSpeakEnglishMeaning}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold transition-all cursor-pointer shrink-0 ${
                    isSpeakingEn
                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                      : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:bg-[#EEF2E9]'
                  }`}
                >
                  <Volume2
                    className={`h-3.5 w-3.5 ${isSpeakingEn ? 'animate-pulse' : 'text-[#9A6F14]'}`}
                    aria-hidden="true"
                  />
                  <span className="font-arabic-cairo">
                    {isSpeakingEn ? 'يعمل · Playing' : 'استمع · Listen EN'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Short Varied-Context Sentences Section */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs sm:text-sm font-bold text-[#2D3B22] flex items-center gap-1.5">
                  <span className="font-arabic-cairo">جمل قصيرة في سياقات مختلفة</span>
                  <span className="text-[#DCE5D3]" aria-hidden="true">·</span>
                  <span className="text-xs font-semibold text-[#5A6552]">
                    Contextual Practice
                  </span>
                </h3>
                <p className="text-[11px] text-[#5A6552]">
                  اضغط على أيقونة الصوت لسماع كل جملة والتدرّب على استخدام الكلمة
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleGenerateVariedSentences()}
                disabled={isGeneratingSentences}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold disabled:opacity-60 transition-colors cursor-pointer shrink-0 touch-manipulation ${
                  practiceSentences.length === 0 || hasMoreExamplesUnlocked
                    ? 'border-[#D4A338] bg-[#FBF3DC] text-[#2D3B22] hover:bg-[#F7E8BD]'
                    : 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A560B] hover:bg-[#FBF3DC]'
                }`}
              >
                {isGeneratingSentences ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                    <span className="font-arabic-cairo">توليد... · Loading</span>
                  </>
                ) : practiceSentences.length > 0 && !hasMoreExamplesUnlocked ? (
                  <>
                    <Lock className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                    <span className="font-arabic-cairo">توليد جمل · More</span>
                    <span className="rounded-md bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                      {moreExamplesPrice} pts · Unlock
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                    <span className="font-arabic-cairo">توليد جمل · Generate</span>
                  </>
                )}
              </button>
            </div>

            {sentenceUnlockNotice && (
              <div
                role="status"
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] font-semibold ${
                  sentenceUnlockNotice.ok
                    ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                    : 'border-[#E8C97A] bg-[#FEF9EC] text-[#6E4F0E]'
                }`}
              >
                <span className="min-w-0 flex-1">{sentenceUnlockNotice.text}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!sentenceUnlockNotice.ok && onOpenDailyMissions && (
                    <button
                      type="button"
                      onClick={() => {
                        handleClose();
                        onOpenDailyMissions();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2 py-1 text-[10px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      <span>اكسب نقاطاً · Earn</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSentenceUnlockNotice(null)}
                    aria-label="Dismiss notice"
                    className="rounded p-0.5 hover:bg-black/5 cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}

            {sentenceNotice && (
              <p className="rounded-xl border border-[#E5CE8F] bg-[#FBF3DC]/60 px-3 py-1.5 text-[11px] font-medium text-[#7A5B10]">
                {sentenceNotice}
              </p>
            )}

            {isGeneratingSentences && practiceSentences.length === 0 ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#DCE5D3] bg-[#FAFBF8] px-4 py-6 text-xs text-[#5A6552]">
                <Loader2 className="h-4 w-4 animate-spin text-[#9A6F14]" aria-hidden="true" />
                <span className="font-arabic-cairo">
                  جاري تجهيز جمل قصيرة وبسيطة في سياقات متنوعة...
                </span>
              </div>
            ) : practiceSentences.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DCE5D3] bg-[#FAFBF8] px-4 py-5 text-center text-xs text-[#5A6552]">
                لا توجد جمل مرفقة بعد — اضغط &ldquo;توليد جمل بسيطة جديدة&rdquo; لعرض جمل تدريبية.
              </div>
            ) : (
              <div className="space-y-2.5">
                {practiceSentences.map((ex, idx) => {
                  const sentKey = `sent-${idx}`;
                  const isActive = audioTarget === sentKey;
                  const isLoading = isActive && audioPhase === 'loading';
                  const isPlaying = isActive && audioPhase === 'playing';
                  const displayAr =
                    !ex.isGenerated && card.hasCustomEdits
                      ? ex.arabic
                      : applySmartPartialTashkeel(ex.arabic);

                  return (
                    <div
                      key={`${sentKey}-${ex.arabic.slice(0, 16)}`}
                      className={`rounded-xl border px-3.5 py-2.5 space-y-1.5 transition-colors ${
                        ex.isGenerated
                          ? 'border-[#E5CE8F]/80 bg-[#FBF3DC]/35'
                          : 'border-[#DCE5D3] bg-[#FAFBF8]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <button
                          type="button"
                          onClick={() => handlePlaySentence(displayAr, sentKey)}
                          aria-busy={isLoading}
                          aria-label={`Listen to practice sentence ${idx + 1}`}
                          className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-all cursor-pointer touch-manipulation ${
                            isActive
                              ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] ring-2 ring-[#DCE5D3]'
                              : 'border-[#DCE5D3] bg-white text-[#9A6F14] hover:bg-[#FBF3DC]'
                          }`}
                        >
                          {isLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <Volume2
                              className={`h-3.5 w-3.5 ${isPlaying ? 'animate-pulse' : ''}`}
                              aria-hidden="true"
                            />
                          )}
                        </button>

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            {ex.isGenerated && (
                              <span className="rounded bg-[#FEF9C3] border border-[#E5CE8F] px-1.5 py-0.5 font-arabic-cairo text-[10px] font-bold text-[#7A5B10]">
                                جملة تدريبية
                              </span>
                            )}
                            {ex.contextLabel && (
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#3B4D2B]">
                                {ex.contextLabel}
                              </span>
                            )}
                          </div>
                          <p
                            dir="rtl"
                            lang="ar"
                            className="font-arabic-scheherazade text-xl leading-[1.9] text-[#1F2718] text-right select-text"
                          >
                            {displayAr}
                          </p>
                          {ex.english && (
                            <p className="text-xs text-[#4A5543] leading-relaxed border-t border-[#EEF2E9] pt-1">
                              {ex.english}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recall Assessment Footer */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-[#2D3B22]">
                <span className="font-arabic-cairo">قيّم مدى تذكّرك للكلمة</span>
                <span className="mx-1.5 text-[#DCE5D3]" aria-hidden="true">·</span>
                <span className="font-normal text-[#5A6552]">Rate Recall</span>
              </p>

              {ratedFeedback && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#C5DEC1] bg-[#EEF6EC] px-2.5 py-0.5 text-[11px] font-bold text-[#23491E] animate-card-reveal">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#2E7D32]" aria-hidden="true" />
                  <span className="font-arabic-cairo">
                    تم التحديث ({ratedFeedback === 'hard' ? 'صعب' : ratedFeedback === 'good' ? 'متوسط' : 'سهل'})
                  </span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleRateRecall('hard')}
                className={`flex flex-col items-center justify-center rounded-xl border px-3 py-2.5 text-center transition-all cursor-pointer touch-manipulation ${
                  card.srsRating === 'hard'
                    ? 'border-[#C2410C] bg-[#C2410C] text-white shadow-xs'
                    : 'border-orange-200 bg-[#FEF2E8] text-[#9A3412] hover:border-[#C2410C]'
                }`}
              >
                <span className="inline-flex items-center gap-1 font-arabic-cairo text-sm font-bold">
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>صعب</span>
                </span>
                <span className="text-[10px] opacity-85">Hard · مراجعة</span>
              </button>

              <button
                type="button"
                onClick={() => handleRateRecall('good')}
                className={`flex flex-col items-center justify-center rounded-xl border px-3 py-2.5 text-center transition-all cursor-pointer touch-manipulation ${
                  card.srsRating === 'good'
                    ? 'border-[#B68419] bg-gradient-to-r from-[#D4A338] to-[#E8B948] text-[#1F2718] shadow-xs'
                    : 'border-[#E5CE8F] bg-[#FBF3DC]/70 text-[#6B4E0C] hover:border-[#D4A338]'
                }`}
              >
                <span className="font-arabic-cairo text-sm font-bold">متوسط</span>
                <span className="text-[10px] opacity-85">Medium · 2d</span>
              </button>

              <button
                type="button"
                onClick={() => handleRateRecall('easy')}
                className={`flex flex-col items-center justify-center rounded-xl border px-3 py-2.5 text-center transition-all cursor-pointer touch-manipulation ${
                  card.srsRating === 'easy'
                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A] shadow-xs'
                    : 'border-[#CDE0C4] bg-[#EEF2E9] text-[#2D3B22] hover:border-[#2D3B22]'
                }`}
              >
                <span className="font-arabic-cairo text-sm font-bold">سهل</span>
                <span className="text-[10px] opacity-85">Easy · 7d</span>
              </button>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleClose}
                className="inline-flex min-h-[38px] items-center justify-center rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-4 py-1.5 text-xs font-bold text-[#2D3B22] hover:bg-[#EEF2E9] transition-colors cursor-pointer touch-manipulation"
              >
                <span className="font-arabic-cairo">العودة · Back</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') {
    return modalContent;
  }
  return createPortal(modalContent, document.body);
}
