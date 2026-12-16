import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Flame,
  Layers,
  Loader2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { getLexiconSpeechText } from '../data/fallbackLexicon';
import { ProficiencyLevel, SrsRating, VocabCard } from '../types/arabic';
import { speakArabic, stopArabicSpeech, unlockArabicAudioContext } from '../utils/arabic';
import { stopAllAppAudio } from '../utils/audioManager';
import { hasSystemModifierKey, isEditableKeyboardTarget } from '../utils/keyboard';
import { Flashcard3D } from './Flashcard3D';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';

export function isCardDueForQuickStudy(card: VocabCard, now = Date.now()): boolean {
  if (card.status === 'needs_review') return true;
  if (card.srsRating === 'hard') return true;
  if (typeof card.nextReviewAt === 'number') {
    return card.nextReviewAt <= now;
  }
  return card.status !== 'learned';
}

export function pickRandomQuickStudyCards(
  cards: VocabCard[],
  maxCards = 5,
  now = Date.now()
): VocabCard[] {
  const due = cards.filter((card) => isCardDueForQuickStudy(card, now));
  if (due.length <= maxCards) {
    const copy = [...due];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  const pool = [...due];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, maxCards);
}

interface QuickStudyModalProps {
  isOpen: boolean;
  cards: VocabCard[];
  selectedLevel?: ProficiencyLevel;
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  onRateSrs: (id: string, rating: SrsRating) => void;
  onGoToLessons: () => void;
  onGoToVocabulary: () => void;
  onClose: () => void;
  dailyWordGoal?: number;
  wordsToday?: number;
  onSessionComplete?: (summary: {
    reviewed: number;
    mastered: number;
    needsReview: number;
  }) => void;
}

export function QuickStudyModal({
  isOpen,
  cards,
  selectedLevel,
  speechRate,
  onChangeSpeechRate,
  onRateSrs,
  onGoToLessons,
  onGoToVocabulary,
  onClose,
  dailyWordGoal = 5,
  wordsToday = 0,
  onSessionComplete,
}: QuickStudyModalProps) {
  const [sessionCardIds, setSessionCardIds] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isComplete, setIsComplete] = useState(false);
  const [results, setResults] = useState<{ hard: number; good: number; easy: number }>({
    hard: 0,
    good: 0,
    easy: 0,
  });
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const sessionCompletedNotifiedRef = useRef(false);

  const cardMap = useMemo(() => {
    const map = new Map<string, VocabCard>();
    for (const c of cards) map.set(c.id, c);
    return map;
  }, [cards]);

  const startFreshRound = useCallback(() => {
    stopArabicSpeech();
    setAudioState('idle');
    sessionCompletedNotifiedRef.current = false;
    const picked = pickRandomQuickStudyCards(cards, 5, Date.now());
    setSessionCardIds(picked.map((c) => c.id));
    setCurrentIndex(0);
    setIsFlipped(false);
    setIsComplete(false);
    setResults({ hard: 0, good: 0, easy: 0 });
  }, [cards]);

  useEffect(() => {
    if (isOpen) {
      startFreshRound();
    } else {
      stopAllAppAudio();
      setAudioState('idle');
    }
    return () => {
      stopAllAppAudio();
    };
    // Intentionally initialize a fresh random pick only when opening the modal
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const sessionDeck = useMemo(
    () =>
      sessionCardIds
        .map((id) => cardMap.get(id))
        .filter((c): c is VocabCard => Boolean(c)),
    [sessionCardIds, cardMap]
  );

  const currentCard = sessionDeck[currentIndex] ?? null;

  const remainingDueCount = useMemo(() => {
    const now = Date.now();
    return cards.filter((card) => isCardDueForQuickStudy(card, now)).length;
  }, [cards]);

  const handleRateCard = useCallback(
    (rating: SrsRating) => {
      if (!currentCard) return;
      stopArabicSpeech();
      setAudioState('idle');
      onRateSrs(currentCard.id, rating);
      const nextResults = { ...results, [rating]: results[rating] + 1 };
      setResults(nextResults);

      if (currentIndex + 1 >= sessionDeck.length) {
        setIsComplete(true);
        if (!sessionCompletedNotifiedRef.current) {
          sessionCompletedNotifiedRef.current = true;
          const reviewed = nextResults.hard + nextResults.good + nextResults.easy;
          const mastered = nextResults.good + nextResults.easy;
          onSessionComplete?.({
            reviewed,
            mastered,
            needsReview: nextResults.hard,
          });
        }
      } else {
        setIsFlipped(false);
        setCurrentIndex((idx) => idx + 1);
      }
    },
    [currentCard, currentIndex, onRateSrs, onSessionComplete, results, sessionDeck.length]
  );

  const handleListenCurrent = useCallback(() => {
    if (!currentCard) return;
    unlockArabicAudioContext();
    if (audioState !== 'idle') {
      stopArabicSpeech();
      setAudioState('idle');
      return;
    }
    const cardLevel = currentCard.level ?? selectedLevel;
    speakArabic(currentCard.wordWithTashkeel, {
      rate: speechRate,
      level: cardLevel,
      naturalPace: cardLevel === 'advanced',
      mode: 'word',
      vocalizedText: currentCard.hasCustomEdits
        ? currentCard.wordWithTashkeel
        : currentCard.vocalizedWord ||
          getLexiconSpeechText(
            currentCard.word,
            currentCard.wordWithTashkeel,
            currentCard.wordType,
            currentCard.partOfSpeech
          ),
      meaningHint: currentCard.englishMeaning,
      wordType: currentCard.wordType,
      partOfSpeech: currentCard.partOfSpeech,
      onLoading: () => setAudioState('loading'),
      onStart: () => setAudioState('playing'),
      onEnd: () => setAudioState('idle'),
      onError: () => setAudioState('idle'),
    });
  }, [audioState, currentCard, selectedLevel, speechRate]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAllAppAudio();
        onClose();
        return;
      }
      if (!currentCard || isComplete) return;
      if (hasSystemModifierKey(e) || isEditableKeyboardTarget(e.target)) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        handleListenCurrent();
      } else if (isFlipped && e.key === '1') {
        handleRateCard('hard');
      } else if (isFlipped && e.key === '2') {
        handleRateCard('good');
      } else if (isFlipped && e.key === '3') {
        handleRateCard('easy');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, currentCard, isComplete, isFlipped, handleListenCurrent, handleRateCard, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182111]/60 backdrop-blur-xs p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-study-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-popover-in w-full max-w-2xl rounded-3xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden my-auto"
      >
        {/* Top Olive & Gold Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#3B4D2B] bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] px-4 py-3.5 sm:px-6 text-[#FAFBF8]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FACC15]/50 bg-[#16200F] text-[#FACC15]">
              <Zap className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="quick-study-modal-title"
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-base sm:text-lg font-bold text-[#FACC15] leading-tight"
                >
                  دراسة سريعة
                </h2>
                <span className="text-xs font-semibold text-[#DCE5D3]">· Quick Study</span>
              </div>
              <p className="text-[11px] text-[#DCE5D3]/90">
                {sessionDeck.length > 0 && !isComplete
                  ? `بطاقة ${currentIndex + 1} من ${sessionDeck.length} · Immediate SRS Sprint`
                  : 'مراجعة فورية بالبطاقات · Instant SRS Flashcards'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Quick Study"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-[#FAFBF8] hover:bg-white/20 transition-colors cursor-pointer touch-manipulation"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          {sessionDeck.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE5D3] bg-white px-5 py-10 text-center space-y-5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E8B948]/45 bg-[#FBF3DC] text-[#9A6F14]">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <p
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-xl font-bold text-[#2D3B22]"
                >
                  أحسنت! لا توجد بطاقات مستحقة للمراجعة الآن
                </p>
                <p className="text-sm text-[#5A6552] max-w-md mx-auto leading-relaxed">
                  You&apos;re all caught up on your SRS schedule. Explore a new reading lesson to save fresh Arabic words, or browse all cards in My Vocabulary.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToLessons();
                  }}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4.5 py-2 text-xs sm:text-sm font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors cursor-pointer"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>تصفح الدروس · Browse Lessons</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onGoToVocabulary();
                  }}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4.5 py-2 text-xs sm:text-sm font-semibold text-[#1F2718] hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                >
                  <Layers className="h-4 w-4 text-[#9A6F14]" aria-hidden="true" />
                  <span>مفرداتي · My Vocabulary</span>
                </button>
              </div>
            </div>
          ) : isComplete ? (
            (() => {
              const totalReviewed = results.hard + results.good + results.easy;
              const masteredCount = results.good + results.easy;
              const needsReviewCount = results.hard;
              const safeGoal = Math.max(1, Math.min(50, dailyWordGoal));
              const goalPct = Math.min(100, Math.round((wordsToday / safeGoal) * 100));
              const goalReached = wordsToday >= safeGoal;
              const remainingGoal = Math.max(0, safeGoal - wordsToday);

              return (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white px-4 py-6 sm:px-6 sm:py-7 text-center space-y-5 shadow-2xs">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E8B948]/45 bg-[#FBF3DC] text-[#9A6F14]">
                    <CheckCircle2 className="h-6 w-6 text-[#2D3B22]" aria-hidden="true" />
                  </div>

                  <div className="space-y-1.5">
                    <h3
                      dir="rtl"
                      lang="ar"
                      className="font-arabic-cairo text-xl sm:text-2xl font-bold text-[#2D3B22]"
                    >
                      ملخص جلسة الدراسة السريعة
                    </h3>
                    <p className="text-xs sm:text-sm text-[#5A6552]">
                      Reviewed{' '}
                      <span className="font-mono font-bold tabular-nums text-[#1F2718]">
                        {totalReviewed}
                      </span>{' '}
                      {totalReviewed === 1 ? 'card' : 'cards'} ·{' '}
                      <span className="inline-flex items-center gap-1 font-semibold text-[#9A6F14]">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        +5 نقاط الإنجاز · Points
                      </span>
                    </p>
                  </div>

                  {/* Primary Mastery Breakdown: Mastered vs Needs Review */}
                  <div className="mx-auto grid max-w-md grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[#CFE0C3] bg-[#EEF2E9]/70 px-3 py-3">
                      <p className="font-mono text-2xl font-bold tabular-nums text-[#2D3B22]">
                        {masteredCount}
                      </p>
                      <p className="font-arabic-cairo text-xs font-bold text-[#2D3B22] mt-0.5">
                        متقنة · Mastered
                      </p>
                      <p className="text-[10px] text-[#5A6552] mt-0.5">
                        Good ({results.good}) · Easy ({results.easy})
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#E8B948]/60 bg-[#FBF3DC]/75 px-3 py-3">
                      <p className="font-mono text-2xl font-bold tabular-nums text-[#C2410C]">
                        {needsReviewCount}
                      </p>
                      <p className="font-arabic-cairo text-xs font-bold text-[#9A3412] mt-0.5">
                        تحتاج مراجعة · Needs Review
                      </p>
                      <p className="text-[10px] text-[#7A5B10] mt-0.5">
                        Hard ({results.hard})
                      </p>
                    </div>
                  </div>

                  {/* Updated Daily Goal Progress */}
                  <div className="mx-auto max-w-md rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-3.5 text-left space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-bold text-[#1F2718]">
                        <Flame className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                        <span className="font-arabic-cairo">الهدف اليومي</span>
                        <span className="text-[#5A6552] font-medium">· Daily Goal</span>
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                        {wordsToday}/{safeGoal} ({goalPct}%)
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`Daily goal progress: ${wordsToday} of ${safeGoal} words`}
                      aria-valuenow={wordsToday}
                      aria-valuemin={0}
                      aria-valuemax={safeGoal}
                      className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2E9]"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-500 ease-out ${
                          goalReached
                            ? 'bg-gradient-to-r from-[#D4A338] to-[#FACC15]'
                            : 'bg-gradient-to-r from-[#3E522D] to-[#24301B]'
                        }`}
                        style={{ width: `${goalPct}%` }}
                      />
                    </div>
                    <p className="text-[11px] font-medium text-[#5A6552]">
                      {goalReached ? (
                        <span className="font-semibold text-[#9A6F14]">
                          أحسنت! اكتمل هدفك اليومي · Daily Goal Achieved!
                        </span>
                      ) : (
                        <span>
                          تبقى <strong className="font-mono text-[#1F2718]">{remainingGoal}</strong>{' '}
                          {remainingGoal === 1 ? 'word' : 'words'} لإكمال هدف اليوم
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {remainingDueCount > 0 ? (
                      <button
                        type="button"
                        onClick={startFreshRound}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs sm:text-sm font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="font-arabic-cairo">
                          متابعة · Continue ({Math.min(5, remainingDueCount)})
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onGoToLessons();
                        }}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs sm:text-sm font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="font-arabic-cairo">متابعة · Continue</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onGoToVocabulary();
                      }}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs sm:text-sm font-semibold text-[#1F2718] hover:bg-[#EEF2E9] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Layers className="h-4 w-4 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                      <span className="font-arabic-cairo">مفرداتي · Vocab</span>
                    </button>

                    <button
                      type="button"
                      onClick={onClose}
                      className="inline-flex min-h-[42px] items-center rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-4 py-2 text-xs sm:text-sm font-semibold text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718] transition-colors whitespace-nowrap cursor-pointer font-arabic-cairo"
                    >
                      إغلاق · Close
                    </button>
                  </div>
                </div>
              );
            })()
          ) : currentCard ? (
            <div className="space-y-4">
              {/* Progress Bar */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#5A6552]">
                  <span>
                    Card {currentIndex + 1} of {sessionDeck.length}
                  </span>
                  <span>
                    {Math.round(((currentIndex + 1) / sessionDeck.length) * 100)}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2E9]">
                  <div
                    className="h-full bg-gradient-to-r from-[#FACC15] to-[#2D3B22] transition-all duration-300"
                    style={{ width: `${((currentIndex + 1) / sessionDeck.length) * 100}%` }}
                  />
                </div>
              </div>

              <Flashcard3D
                card={currentCard}
                selectedLevel={selectedLevel}
                speechRate={speechRate}
                onChangeSpeechRate={onChangeSpeechRate}
                controlledFlipped={isFlipped}
                onFlipChange={setIsFlipped}
                onRateSrs={(_id, rating) => handleRateCard(rating)}
                onPrevCard={() => {
                  setIsFlipped(false);
                  setCurrentIndex((prev) => Math.max(0, prev - 1));
                }}
                onNextCard={() => {
                  if (currentIndex + 1 < sessionDeck.length) {
                    setIsFlipped(false);
                    setCurrentIndex((prev) => prev + 1);
                  }
                }}
                canGoPrev={currentIndex > 0}
                canGoNext={currentIndex + 1 < sessionDeck.length}
                cardPositionLabel={`${currentIndex + 1}/${sessionDeck.length}`}
              />

              {!isFlipped ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={currentIndex === 0}
                      onClick={() => {
                        setIsFlipped(false);
                        setCurrentIndex((prev) => Math.max(0, prev - 1));
                      }}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs font-semibold text-[#1F2718] hover:bg-[#EEF2E9] disabled:opacity-40 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">السابق · Prev</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleListenCurrent}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                        audioState !== 'idle'
                          ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                          : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:bg-[#FBF3DC]'
                      }`}
                    >
                      {audioState === 'loading' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FACC15]" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                      )}
                      <span className="font-arabic-cairo">استمع · Listen (L)</span>
                    </button>
                    {onChangeSpeechRate && (
                      <SpeechSpeedControl
                        rate={speechRate}
                        onChange={onChangeSpeechRate}
                        variant="compact"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsFlipped(true)}
                    className="inline-flex flex-1 sm:flex-none min-h-[40px] items-center justify-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs sm:text-sm font-bold text-[#FACC15] hover:bg-[#3B4D2B] shadow-xs transition-colors cursor-pointer"
                  >
                    <RotateCw className="h-4 w-4" aria-hidden="true" />
                    <span className="font-arabic-cairo">اقلب · Flip</span>
                  </button>
                </div>
              ) : (
                <p className="text-center text-xs text-[#5A6552]">
                  Tap <span className="font-arabic-cairo font-bold text-[#9A3412]">صعب</span>,{' '}
                  <span className="font-arabic-cairo font-bold text-[#7A5B10]">جيد</span>, or{' '}
                  <span className="font-arabic-cairo font-bold text-[#2D3B22]">سهل</span> on the card to save &amp; continue
                </p>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
