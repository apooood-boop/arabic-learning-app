import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  Coins,
  Compass,
  Flame,
  GraduationCap,
  Lightbulb,
  Loader2,
  Lock,
  NotebookPen,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  REWARD_EXAM_CHALLENGE_MODE_ID,
  REWARD_EXAM_CUSTOM_Q_COUNT_ID,
  REWARD_EXAM_MISTAKE_REVIEW_ID,
  REWARD_EXAM_MIX_MODE_ID,
  REWARD_EXAM_SMART_HINTS_ID,
  REWARDS_SHOP_CATALOG,
} from '../data/rewardsCatalog';
import {
  GeneratedExam,
  NoteContextTag,
  ProficiencyLevel,
  RewardShopItem,
  SrsRating,
  VocabCard,
} from '../types/arabic';
import {
  applySmartPartialTashkeel,
  LEVEL_LABELS,
  normalizeStandaloneVocabWord,
  speakArabic,
  stopArabicSpeech,
  stripTashkeel,
  unlockArabicAudioContext,
} from '../utils/arabic';
import { generateExamClient } from '../utils/geminiClient';
import { ExamsSubState, sanitizeExamsSubState } from '../utils/navigationState';
import { playCorrectSfx, playWrongSfx } from '../utils/uiSounds';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';

export interface ExamAwardResult {
  awardedPoints: number;
  basePoints: number;
  highScoreBonus: number;
  challengeBonus: number;
}

interface ExamsViewProps {
  cards: VocabCard[];
  selectedLevel: ProficiencyLevel;
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  persistedState?: Partial<ExamsSubState>;
  onPersistedStateChange?: (next: ExamsSubState) => void;
  onRateSrs: (id: string, rating: SrsRating) => void;
  onRecordReview: () => void;
  onGoToLessons: () => void;
  notesCount?: number;
  onOpenNotes?: (context?: NoteContextTag) => void;
  ownedRewardIds?: string[];
  rewardBalance?: number;
  onUnlockFeatureInPlace?: (itemId: string) => {
    ok: boolean;
    missingPoints?: number;
    item?: RewardShopItem;
    message?: string;
  };
  onOpenDailyMissions?: () => void;
  onAwardExamPoints?: (params: {
    examKey: string;
    correctCount: number;
    totalCount: number;
    focus: ExamFocus;
    isChallenge?: boolean;
  }) => ExamAwardResult;
}

type ExamFocus = 'saved' | 'hard' | 'level';

function getItemPrice(itemId: string, fallback: number): number {
  return REWARDS_SHOP_CATALOG.find((item) => item.id === itemId)?.price ?? fallback;
}

function buildClientFallbackExam(
  cards: VocabCard[],
  level: ProficiencyLevel,
  count: number
): GeneratedExam {
  const pool = cards.length > 0 ? cards.slice(0, count) : [];
  const fallbackPool =
    pool.length > 0
      ? pool
      : [
          {
            id: 'fb-qahwa',
            wordWithTashkeel: 'القَهْوَةُ',
            englishMeaning: 'the coffee',
            examples: [
              {
                arabic: 'شَرِبْتُ القَهْوَةَ فِي الصَّبَاحِ.',
                english: 'I drank coffee in the morning.',
              },
            ],
          },
          {
            id: 'fb-hikma',
            wordWithTashkeel: 'الحِكْمَةُ',
            englishMeaning: 'wisdom',
            examples: [
              {
                arabic: 'تَأْتِي الحِكْمَةُ مِنَ التَّأَمُّلِ.',
                english: 'Wisdom comes from reflection.',
              },
            ],
          },
          {
            id: 'fb-saada',
            wordWithTashkeel: 'السَّعَادَةُ',
            englishMeaning: 'happiness',
            examples: [
              {
                arabic: 'السَّعَادَةُ فِي العَطَاءِ وَالقَنَاعَةِ.',
                english: 'Happiness lies in giving and contentment.',
              },
            ],
          },
        ];

  const backupMeanings = [
    'quiet hospitality',
    'ancient library',
    'morning journey',
    'creative knowledge',
  ];

  const questions = Array.from({ length: Math.min(count, Math.max(3, fallbackPool.length)) }).map(
    (_, idx) => {
      const card = fallbackPool[idx % fallbackPool.length];
      const isEdited = 'hasCustomEdits' in card && card.hasCustomEdits;
      const targetAr = isEdited
        ? card.wordWithTashkeel
        : applySmartPartialTashkeel(
            normalizeStandaloneVocabWord(card.wordWithTashkeel) || card.wordWithTashkeel
          );
      const meaning = card.englishMeaning;
      const otherMeanings = fallbackPool
        .filter((c) => c.englishMeaning !== meaning)
        .map((c) => c.englishMeaning);
      const distractors = [...new Set([...otherMeanings, ...backupMeanings])]
        .filter((m) => m.toLowerCase() !== meaning.toLowerCase())
        .slice(0, 3);
      const rawOpts = [meaning, ...distractors];
      const correctIndex = idx % rawOpts.length;
      const rotated = [...rawOpts];
      [rotated[0], rotated[correctIndex]] = [rotated[correctIndex], rotated[0]];

      return {
        id: `offline-exam-${idx + 1}`,
        type: 'meaning' as const,
        targetCardId: 'createdAt' in card ? card.id : undefined,
        targetWordAr: targetAr,
        promptAr: `ما المَعْنَى الدَّقِيقُ لِكَلِمَةِ «${targetAr}»؟`,
        promptEn: `Choose the accurate English meaning for "${targetAr}":`,
        contextSentenceAr: card.examples?.[0]?.arabic
          ? applySmartPartialTashkeel(card.examples[0].arabic)
          : undefined,
        options: rotated,
        correctIndex,
        explanationEn: `"${targetAr}" means "${meaning}".`,
        explanationAr: `الكلمةُ «${targetAr}» تعني "${meaning}".`,
      };
    }
  );

  return {
    titleEn: `${LEVEL_LABELS[level].en} Vocabulary Exam`,
    titleAr: `امتحانُ المفرداتِ — المستوى ${LEVEL_LABELS[level].ar}`,
    level,
    questions,
    source: 'fallback',
    notice: 'Built from your saved vocabulary deck.',
  };
}

export function ExamsView({
  cards,
  selectedLevel,
  speechRate,
  onChangeSpeechRate,
  persistedState,
  onPersistedStateChange,
  onRateSrs,
  onRecordReview,
  onGoToLessons,
  notesCount = 0,
  onOpenNotes,
  ownedRewardIds = [],
  onUnlockFeatureInPlace,
  onOpenDailyMissions,
  onAwardExamPoints,
}: ExamsViewProps) {
  const hardCards = cards.filter((c) => c.srsRating === 'hard');

  const resolveValidExamsState = (
    raw?: Partial<ExamsSubState>
  ): Required<ExamsSubState> => {
    const clean = sanitizeExamsSubState(raw).state;
    const validFocus: ExamFocus =
      clean.focus === 'hard' && hardCards.length === 0 ? 'saved' : clean.focus;
    return {
      focus: validFocus,
      examLevel: clean.examLevel ?? selectedLevel,
      questionCount: clean.questionCount,
    };
  };

  const initialResolvedRef = useRef<Required<ExamsSubState> | null>(null);
  if (initialResolvedRef.current === null) {
    initialResolvedRef.current = resolveValidExamsState(persistedState);
  }

  const [examLevel, setExamLevel] = useState<ProficiencyLevel>(
    initialResolvedRef.current.examLevel
  );
  const [focus, setFocus] = useState<ExamFocus>(initialResolvedRef.current.focus);
  const [questionCount, setQuestionCount] = useState<5 | 8 | 10>(
    initialResolvedRef.current.questionCount
  );
  const [isChallengeMode, setIsChallengeMode] = useState(false);

  const [focusDropdownOpen, setFocusDropdownOpen] = useState(false);
  const [levelDropdownOpen, setLevelDropdownOpen] = useState(false);
  const [questionsDropdownOpen, setQuestionsDropdownOpen] = useState(false);
  const dropdownsBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (dropdownsBarRef.current && !dropdownsBarRef.current.contains(e.target as Node)) {
        setFocusDropdownOpen(false);
        setLevelDropdownOpen(false);
        setQuestionsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocumentClick);
    return () => document.removeEventListener('mousedown', handleDocumentClick);
  }, []);

  const focusLabel = useMemo(() => {
    if (focus === 'saved') return `مفرداتي (${cards.length})`;
    if (focus === 'hard') return `صعبة (${hardCards.length})`;
    return 'دمج المستويات · Mix';
  }, [focus, cards.length, hardCards.length]);

  const levelLabel = useMemo(() => {
    const info = LEVEL_LABELS[examLevel];
    return `${info.ar} · ${info.en}`;
  }, [examLevel]);

  const questionsLabel = useMemo(() => {
    if (isChallengeMode) return '12 سؤالاً · Challenge';
    return `${questionCount} أسئلة · ${questionCount} Qs`;
  }, [isChallengeMode, questionCount]);

  const [exam, setExam] = useState<GeneratedExam | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [showSummary, setShowSummary] = useState(false);
  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [unlockFeedback, setUnlockFeedback] = useState<{
    ok: boolean;
    text: string;
    missingPoints?: number;
  } | null>(null);
  const [examAttemptKey, setExamAttemptKey] = useState<string>(() => `exam-${Date.now()}`);
  const [examAwardBreakdown, setExamAwardBreakdown] = useState<ExamAwardResult | null>(null);
  const awardedExamKeysRef = useRef<Set<string>>(new Set());

  const ownedSet = new Set(ownedRewardIds);
  const hasSmartHints = ownedSet.has(REWARD_EXAM_SMART_HINTS_ID);
  const hasMistakeReview = ownedSet.has(REWARD_EXAM_MISTAKE_REVIEW_ID);
  const hasChallengeMode = ownedSet.has(REWARD_EXAM_CHALLENGE_MODE_ID);
  const hasCustomQCount = ownedSet.has(REWARD_EXAM_CUSTOM_Q_COUNT_ID);
  const hasMixMode = ownedSet.has(REWARD_EXAM_MIX_MODE_ID);

  const smartHintsPrice = getItemPrice(REWARD_EXAM_SMART_HINTS_ID, 65);
  const mistakeReviewPrice = getItemPrice(REWARD_EXAM_MISTAKE_REVIEW_ID, 80);
  const challengeModePrice = getItemPrice(REWARD_EXAM_CHALLENGE_MODE_ID, 95);
  const customQCountPrice = getItemPrice(REWARD_EXAM_CUSTOM_Q_COUNT_ID, 30);
  const mixModePrice = getItemPrice(REWARD_EXAM_MIX_MODE_ID, 40);

  const handleInPlaceUnlock = (itemId: string, onUnlocked?: () => void) => {
    if (!onUnlockFeatureInPlace) return;
    const res = onUnlockFeatureInPlace(itemId);
    if (res.ok) {
      setUnlockFeedback({
        ok: true,
        text:
          res.message ||
          `تم فتح "${res.item?.titleAr ?? ''}" وتفعيله! · Unlocked ${res.item?.titleEn ?? ''}`,
      });
      onUnlocked?.();
    } else {
      const missing = Math.max(1, res.missingPoints ?? 1);
      setUnlockFeedback({
        ok: false,
        missingPoints: missing,
        text: `You need ${missing} more points — تحتاج ${missing} نقطة إضافية لفتح هذه الميزة.`,
      });
    }
  };

  const prevSelectedLevelPropRef = useRef<ProficiencyLevel>(selectedLevel);
  const lastEmittedRef = useRef<Required<ExamsSubState>>(initialResolvedRef.current);

  useEffect(() => {
    if (prevSelectedLevelPropRef.current !== selectedLevel) {
      prevSelectedLevelPropRef.current = selectedLevel;
      setExamLevel(selectedLevel);
    }
  }, [selectedLevel]);

  useEffect(() => {
    if (focus === 'hard' && hardCards.length === 0) {
      setFocus('saved');
    }
  }, [focus, hardCards.length]);

  useEffect(() => {
    if (!hasChallengeMode && isChallengeMode) {
      setIsChallengeMode(false);
    }
  }, [hasChallengeMode, isChallengeMode]);

  useEffect(() => {
    if (!hasMixMode && focus === 'level') {
      setFocus('saved');
    }
  }, [hasMixMode, focus]);

  useEffect(() => {
    if (!hasCustomQCount && (questionCount === 5 || questionCount === 10)) {
      setQuestionCount(8);
    }
  }, [hasCustomQCount, questionCount]);

  useEffect(() => {
    if (!persistedState) return;
    const incoming = resolveValidExamsState(persistedState);
    const prev = lastEmittedRef.current;
    if (
      incoming.focus !== prev.focus ||
      incoming.examLevel !== prev.examLevel ||
      incoming.questionCount !== prev.questionCount
    ) {
      lastEmittedRef.current = incoming;
      setFocus(incoming.focus);
      setExamLevel(incoming.examLevel);
      setQuestionCount(incoming.questionCount);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [persistedState?.focus, persistedState?.examLevel, persistedState?.questionCount]);

  useEffect(() => {
    const prev = lastEmittedRef.current;
    if (
      prev.focus !== focus ||
      prev.examLevel !== examLevel ||
      prev.questionCount !== questionCount
    ) {
      const next: Required<ExamsSubState> = { focus, examLevel, questionCount };
      lastEmittedRef.current = next;
      onPersistedStateChange?.(next);
    }
  }, [examLevel, focus, onPersistedStateChange, questionCount]);

  const handleGenerateExam = async (
    overrideFocus?: ExamFocus,
    overrideChallenge?: boolean
  ) => {
    const activeFocus = overrideFocus ?? focus;
    const activeChallenge =
      hasChallengeMode && (overrideChallenge !== undefined ? overrideChallenge : isChallengeMode);
    const activeCount = activeChallenge ? 12 : questionCount;

    stopArabicSpeech();
    setAudioState('idle');
    setLoading(true);
    setError(null);
    setSelectedAnswers({});
    setRevealedHints({});
    setCurrentIdx(0);
    setShowSummary(false);
    setExamAwardBreakdown(null);
    setExamAttemptKey(`exam-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);

    const candidateCards =
      activeFocus === 'hard' && hardCards.length > 0
        ? hardCards
        : activeFocus === 'level'
          ? cards.filter((c) => !c.level || c.level === examLevel)
          : cards;
    const wordsPayload = (candidateCards.length > 0 ? candidateCards : cards)
      .slice(0, 16)
      .map((c) => ({
        id: c.id,
        wordWithTashkeel: c.wordWithTashkeel,
        englishMeaning: c.englishMeaning,
        partOfSpeech: c.partOfSpeech,
        exampleAr: c.examples[0]?.arabic,
        exampleEn: c.examples[0]?.english,
      }));

    const fallbackBuilder = () =>
      buildClientFallbackExam(
        candidateCards.length > 0 ? candidateCards : cards,
        examLevel,
        activeCount
      );

    try {
      const data = await generateExamClient({
        level: examLevel,
        focus: activeFocus,
        count: activeCount,
        words: wordsPayload,
        fallbackBuilder,
      });
      setExam(data);
    } catch {
      setExam(fallbackBuilder());
    } finally {
      setLoading(false);
    }
  };

  const handleListen = (arabicText: string, mode: 'word' | 'example') => {
    unlockArabicAudioContext();
    if (audioState === 'loading') {
      return;
    }
    if (audioState !== 'idle') {
      stopArabicSpeech();
      setAudioState('idle');
      return;
    }
    speakArabic(arabicText, {
      rate: speechRate,
      mode,
      vocalizedText: arabicText,
      onLoading: () => setAudioState('loading'),
      onStart: () => setAudioState('playing'),
      onEnd: () => setAudioState('idle'),
      onError: () => setAudioState('idle'),
    });
  };

  const currentQuestion = exam?.questions[currentIdx] ?? null;

  const handlePickOption = (optionIdx: number) => {
    if (!currentQuestion || selectedAnswers[currentQuestion.id] !== undefined) return;
    setSelectedAnswers((prev) => ({ ...prev, [currentQuestion.id]: optionIdx }));
    const isCorrect = optionIdx === currentQuestion.correctIndex;
    if (isCorrect) {
      playCorrectSfx();
    } else {
      playWrongSfx();
    }
    if (currentQuestion.targetCardId) {
      onRateSrs(currentQuestion.targetCardId, isCorrect ? 'good' : 'hard');
    } else {
      onRecordReview();
    }
  };

  const answeredCount = exam
    ? exam.questions.filter((q) => selectedAnswers[q.id] !== undefined).length
    : 0;
  const correctCount = exam
    ? exam.questions.filter((q) => selectedAnswers[q.id] === q.correctIndex).length
    : 0;

  return (
    <section className="mx-auto max-w-4xl space-y-7 animate-fade-slide-up">
      {/* Studio Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-[#24301B] via-[#2D3B22] to-[#3B4D2B] p-6 sm:p-8 text-[#FAFBF8] shadow-xl">
        <div className="flex flex-col gap-4">
          <div className="w-full min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#FEF08A]">
              <GraduationCap className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
              <span>Smart Assessment Studio</span>
              <span aria-hidden="true">·</span>
              <span className="font-arabic-cairo text-[#DCE5D3]">
                {LEVEL_LABELS[examLevel].ar}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5 sm:gap-3 min-w-0">
              <h1
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-[clamp(1.375rem,3vw,2rem)] font-bold text-[#FACC15] leading-[1.35]"
              >
                الامتحانات الذكية
              </h1>
              <span className="font-display text-[clamp(1.05rem,2vw,1.35rem)] font-semibold text-white">
                Smart Exams
              </span>
            </div>

            <p className="text-xs sm:text-sm text-[#DCE5D3] leading-relaxed">
              AI-crafted vocabulary &amp; comprehension exams built directly from your newly saved words and level.
            </p>
          </div>

          {onOpenNotes && (
            <div className="w-full flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() =>
                  onOpenNotes({
                    type: 'exam',
                    label: 'الامتحانات · Exams',
                  })
                }
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
              >
                <NotebookPen className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                <span className="font-arabic-cairo">ملاحظاتي · Notes</span>
                {notesCount > 0 && (
                  <span className="font-mono text-[11px] font-bold text-[#FACC15] tabular-nums">
                    ({notesCount})
                  </span>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Exam Builder Controls: Unified Single-Row Dropdowns */}
      <div className="relative rounded-2xl border border-[#DCE5D3] bg-white p-3.5 sm:p-4 shadow-sm space-y-3.5">
        {/* Unified Dropdowns Bar */}
        <div
          ref={dropdownsBarRef}
          className="flex flex-wrap items-center gap-2.5 sm:gap-3 relative z-30"
        >
          {/* 1. Exam Focus Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setLevelDropdownOpen(false);
                setQuestionsDropdownOpen(false);
                setFocusDropdownOpen((prev) => !prev);
              }}
              aria-expanded={focusDropdownOpen}
              aria-haspopup="listbox"
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shadow-2xs ${
                focusDropdownOpen
                  ? 'border-[#3E522D] bg-[#EEF2E9] text-[#2D3B22] ring-2 ring-[#3E522D]/20'
                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#1F2718] hover:border-[#3E522D]/60 hover:bg-[#EEF2E9]'
              }`}
            >
              <span className="text-[11px] font-medium text-[#5A6552]">التركيز:</span>
              <span className="font-bold text-[#2D3B22] font-arabic-cairo">{focusLabel}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#5A6552] transition-transform duration-150 ${
                  focusDropdownOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {focusDropdownOpen && (
              <div
                role="listbox"
                className="absolute left-0 top-full mt-1.5 z-40 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-[#DCE5D3] bg-white p-1.5 shadow-xl space-y-1 animate-popover-in"
              >
                <div className="px-2 py-1 text-[10.5px] font-bold text-[#5A6552] border-b border-[#EEF2E9]">
                  تركيز الامتحان · Exam Focus
                </div>

                {/* Saved Words (Free) */}
                <button
                  type="button"
                  role="option"
                  aria-selected={focus === 'saved'}
                  onClick={() => {
                    setFocus('saved');
                    setFocusDropdownOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer text-left ${
                    focus === 'saved'
                      ? 'bg-[#EEF2E9] font-bold text-[#2D3B22]'
                      : 'hover:bg-[#FAFBF8] text-[#3B4D2B]'
                  }`}
                >
                  <span className="font-arabic-cairo truncate">مفرداتي · Saved ({cards.length})</span>
                  {focus === 'saved' && <Check className="h-3.5 w-3.5 text-[#2D3B22] shrink-0" />}
                </button>

                {/* Hard Words (Free) */}
                <button
                  type="button"
                  role="option"
                  aria-selected={focus === 'hard'}
                  onClick={() => {
                    setFocus('hard');
                    setFocusDropdownOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer text-left ${
                    focus === 'hard'
                      ? 'bg-[#EEF2E9] font-bold text-[#2D3B22]'
                      : 'hover:bg-[#FAFBF8] text-[#3B4D2B]'
                  }`}
                >
                  <span className="font-arabic-cairo truncate">صعبة · Hard ({hardCards.length})</span>
                  {focus === 'hard' && <Check className="h-3.5 w-3.5 text-[#2D3B22] shrink-0" />}
                </button>

                {/* Level Mix Mode (Gated by REWARD_EXAM_MIX_MODE_ID) */}
                {hasMixMode ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected={focus === 'level'}
                    onClick={() => {
                      setFocus('level');
                      setFocusDropdownOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer text-left ${
                      focus === 'level'
                        ? 'bg-[#EEF2E9] font-bold text-[#2D3B22]'
                        : 'hover:bg-[#FAFBF8] text-[#3B4D2B]'
                    }`}
                  >
                    <span className="font-arabic-cairo truncate">دمج المستويات · Level Mix</span>
                    {focus === 'level' && <Check className="h-3.5 w-3.5 text-[#2D3B22] shrink-0" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleInPlaceUnlock(REWARD_EXAM_MIX_MODE_ID, () => {
                        setFocus('level');
                        setFocusDropdownOpen(false);
                      });
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#E8B948]/55 bg-[#FBF3DC]/70 px-2.5 py-1.5 text-xs font-semibold text-[#8A610C] hover:bg-[#FBF3DC] transition-colors cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Lock className="h-3 w-3 shrink-0 text-[#9A6F14]" />
                      <span className="font-arabic-cairo truncate">دمج المستويات · Mix</span>
                    </span>
                    <span className="font-mono text-[10.5px] font-bold shrink-0">
                      {mixModePrice} pts · Unlock
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 2. Difficulty Level Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setFocusDropdownOpen(false);
                setQuestionsDropdownOpen(false);
                setLevelDropdownOpen((prev) => !prev);
              }}
              aria-expanded={levelDropdownOpen}
              aria-haspopup="listbox"
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shadow-2xs ${
                levelDropdownOpen
                  ? 'border-[#3E522D] bg-[#EEF2E9] text-[#2D3B22] ring-2 ring-[#3E522D]/20'
                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#1F2718] hover:border-[#3E522D]/60 hover:bg-[#EEF2E9]'
              }`}
            >
              <span className="text-[11px] font-medium text-[#5A6552]">المستوى:</span>
              <span className="font-bold text-[#2D3B22] font-arabic-cairo">{levelLabel}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#5A6552] transition-transform duration-150 ${
                  levelDropdownOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {levelDropdownOpen && (
              <div
                role="listbox"
                className="absolute left-0 top-full mt-1.5 z-40 w-56 max-w-[calc(100vw-2rem)] rounded-xl border border-[#DCE5D3] bg-white p-1.5 shadow-xl space-y-1 animate-popover-in"
              >
                <div className="px-2 py-1 text-[10.5px] font-bold text-[#5A6552] border-b border-[#EEF2E9]">
                  مستوى الصعوبة · Difficulty Level
                </div>

                {(['beginner', 'intermediate', 'advanced'] as ProficiencyLevel[]).map((lvl) => {
                  const info = LEVEL_LABELS[lvl];
                  const isSelected = examLevel === lvl;
                  return (
                    <button
                      key={lvl}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setExamLevel(lvl);
                        setLevelDropdownOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer text-left ${
                        isSelected
                          ? 'bg-[#EEF2E9] font-bold text-[#2D3B22]'
                          : 'hover:bg-[#FAFBF8] text-[#3B4D2B]'
                      }`}
                    >
                      <span className="font-arabic-cairo">
                        {info.ar} · {info.en}
                      </span>
                      {isSelected && <Check className="h-3.5 w-3.5 text-[#2D3B22] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Question Count & Challenge Mode Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setFocusDropdownOpen(false);
                setLevelDropdownOpen(false);
                setQuestionsDropdownOpen((prev) => !prev);
              }}
              aria-expanded={questionsDropdownOpen}
              aria-haspopup="listbox"
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shadow-2xs ${
                questionsDropdownOpen
                  ? 'border-[#3E522D] bg-[#EEF2E9] text-[#2D3B22] ring-2 ring-[#3E522D]/20'
                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#1F2718] hover:border-[#3E522D]/60 hover:bg-[#EEF2E9]'
              }`}
            >
              <span className="text-[11px] font-medium text-[#5A6552]">الأسئلة:</span>
              <span className="font-bold text-[#2D3B22] font-mono tabular-nums">{questionsLabel}</span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#5A6552] transition-transform duration-150 ${
                  questionsDropdownOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {questionsDropdownOpen && (
              <div
                role="listbox"
                className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 z-40 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-[#DCE5D3] bg-white p-1.5 shadow-xl space-y-1 animate-popover-in"
              >
                <div className="px-2 py-1 text-[10.5px] font-bold text-[#5A6552] border-b border-[#EEF2E9]">
                  طول الامتحان · Exam Length
                </div>

                {/* 8 Questions (Free baseline) */}
                <button
                  type="button"
                  role="option"
                  aria-selected={!isChallengeMode && questionCount === 8}
                  onClick={() => {
                    setIsChallengeMode(false);
                    setQuestionCount(8);
                    setQuestionsDropdownOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer text-left ${
                    !isChallengeMode && questionCount === 8
                      ? 'bg-[#EEF2E9] font-bold text-[#2D3B22]'
                      : 'hover:bg-[#FAFBF8] text-[#3B4D2B]'
                  }`}
                >
                  <span>8 أسئلة · 8 Qs (مجاني)</span>
                  {!isChallengeMode && questionCount === 8 && (
                    <Check className="h-3.5 w-3.5 text-[#2D3B22] shrink-0" />
                  )}
                </button>

                {/* 5 Questions */}
                {hasCustomQCount ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected={!isChallengeMode && questionCount === 5}
                    onClick={() => {
                      setIsChallengeMode(false);
                      setQuestionCount(5);
                      setQuestionsDropdownOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer text-left ${
                      !isChallengeMode && questionCount === 5
                        ? 'bg-[#EEF2E9] font-bold text-[#2D3B22]'
                        : 'hover:bg-[#FAFBF8] text-[#3B4D2B]'
                    }`}
                  >
                    <span>5 أسئلة · 5 Qs</span>
                    {!isChallengeMode && questionCount === 5 && (
                      <Check className="h-3.5 w-3.5 text-[#2D3B22] shrink-0" />
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleInPlaceUnlock(REWARD_EXAM_CUSTOM_Q_COUNT_ID, () => {
                        setIsChallengeMode(false);
                        setQuestionCount(5);
                        setQuestionsDropdownOpen(false);
                      });
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#E8B948]/55 bg-[#FBF3DC]/70 px-2.5 py-1.5 text-xs font-semibold text-[#8A610C] hover:bg-[#FBF3DC] transition-colors cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Lock className="h-3 w-3 shrink-0 text-[#9A6F14]" />
                      <span>5 أسئلة · 5 Qs</span>
                    </span>
                    <span className="font-mono text-[10.5px] font-bold shrink-0">
                      {customQCountPrice} pts · Unlock
                    </span>
                  </button>
                )}

                {/* 10 Questions */}
                {hasCustomQCount ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected={!isChallengeMode && questionCount === 10}
                    onClick={() => {
                      setIsChallengeMode(false);
                      setQuestionCount(10);
                      setQuestionsDropdownOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer text-left ${
                      !isChallengeMode && questionCount === 10
                        ? 'bg-[#EEF2E9] font-bold text-[#2D3B22]'
                        : 'hover:bg-[#FAFBF8] text-[#3B4D2B]'
                    }`}
                  >
                    <span>10 أسئلة · 10 Qs</span>
                    {!isChallengeMode && questionCount === 10 && (
                      <Check className="h-3.5 w-3.5 text-[#2D3B22] shrink-0" />
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleInPlaceUnlock(REWARD_EXAM_CUSTOM_Q_COUNT_ID, () => {
                        setIsChallengeMode(false);
                        setQuestionCount(10);
                        setQuestionsDropdownOpen(false);
                      });
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#E8B948]/55 bg-[#FBF3DC]/70 px-2.5 py-1.5 text-xs font-semibold text-[#8A610C] hover:bg-[#FBF3DC] transition-colors cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Lock className="h-3 w-3 shrink-0 text-[#9A6F14]" />
                      <span>10 أسئلة · 10 Qs</span>
                    </span>
                    <span className="font-mono text-[10.5px] font-bold shrink-0">
                      {customQCountPrice} pts · Unlock
                    </span>
                  </button>
                )}

                <div className="border-t border-[#EEF2E9] my-1" />

                {/* 12 Questions (Challenge Mode) */}
                {hasChallengeMode ? (
                  <button
                    type="button"
                    role="option"
                    aria-selected={isChallengeMode}
                    onClick={() => {
                      setIsChallengeMode(true);
                      setQuestionsDropdownOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer text-left ${
                      isChallengeMode
                        ? 'bg-[#2D3B22] font-bold text-[#FACC15]'
                        : 'hover:bg-[#FBF3DC] text-[#8A610C] font-semibold'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D4A338]" />
                      <span>12 سؤالاً · Challenge (+10 pts)</span>
                    </span>
                    {isChallengeMode && <Check className="h-3.5 w-3.5 text-[#FACC15] shrink-0" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      handleInPlaceUnlock(REWARD_EXAM_CHALLENGE_MODE_ID, () => {
                        setIsChallengeMode(true);
                        setQuestionsDropdownOpen(false);
                      });
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#E8B948]/55 bg-[#FBF3DC]/70 px-2.5 py-1.5 text-xs font-semibold text-[#8A610C] hover:bg-[#FBF3DC] transition-colors cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <Lock className="h-3 w-3 shrink-0 text-[#9A6F14]" />
                      <span>12 سؤالاً · Challenge</span>
                    </span>
                    <span className="font-mono text-[10.5px] font-bold shrink-0">
                      {challengeModePrice} pts · Unlock
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Active Mode Badges */}
          {isChallengeMode && (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4A338]/60 bg-[#FBF3DC] px-2.5 py-1.5 text-xs font-bold text-[#8A610C] shadow-2xs">
              <Sparkles className="h-3.5 w-3.5 text-[#B4831D]" aria-hidden="true" />
              <span>نمط التحدي مفعّل (+10 نقاط)</span>
            </span>
          )}

          {focus === 'level' && (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#3E522D]/40 bg-[#EEF2E9] px-2.5 py-1.5 text-xs font-bold text-[#2D3B22] shadow-2xs">
              <span>دمج المستويات شامل</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2E9] pt-3">
          <p className="text-xs text-[#5A6552] min-w-0 flex-1">
            {cards.length > 0
              ? `Incorporating words like ${cards
                  .slice(0, 3)
                  .map((c) => stripTashkeel(c.wordWithTashkeel))
                  .join('، ')}`
              : 'Save words from Lessons to personalize exams, or test essential Arabic vocabulary now.'}
          </p>

          <button
            type="button"
            disabled={loading}
            onClick={() => handleGenerateExam()}
            className="inline-flex items-center gap-2 rounded-xl bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] px-5 py-2.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60 shadow-sm transition-all whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.98]"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" aria-hidden="true" />
                <span>جاري الإنشاء... · Generating</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                <span>{exam ? 'امتحان جديد · Fresh Exam' : 'بدء الامتحان · Start Exam'}</span>
              </>
            )}
          </button>
        </div>

        {unlockFeedback && (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              unlockFeedback.ok
                ? 'border-[#CFE0C3] bg-[#EEF2E9] text-[#2D3B22] font-semibold'
                : 'border-[#E8B948] bg-[#FBF3DC] text-[#7A540E] font-medium'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              {unlockFeedback.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3E522D]" aria-hidden="true" />
              ) : (
                <Lock className="h-4 w-4 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              )}
              <span>{unlockFeedback.text}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!unlockFeedback.ok && onOpenDailyMissions && (
                <button
                  type="button"
                  onClick={() => {
                    setUnlockFeedback(null);
                    onOpenDailyMissions();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer whitespace-nowrap"
                >
                  <Compass className="h-3 w-3" aria-hidden="true" />
                  <span>المهام اليومية · Earn Points</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setUnlockFeedback(null)}
                aria-label="Dismiss notice"
                className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {error && (
          <p className="rounded-xl border border-orange-200 bg-[#FEF2E8] px-3.5 py-2 text-xs text-amber-950">
            {error}
          </p>
        )}
      </div>

      {/* Interactive Exam Stage */}
      {!exam && !loading && (
        <div className="rounded-2xl border border-[#DCE5D3] bg-white px-6 py-12 text-center space-y-4 shadow-2xs">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2E9] text-[#2D3B22]">
            <GraduationCap className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-bold text-[#1F2718]">
              Ready to Test Your Retention
            </h2>
            <p className="text-sm text-[#5A6552] max-w-md mx-auto">
              Click <span className="font-semibold text-[#2D3B22]">Start Exam</span> above to test contextual meaning, sentence completion, and usage of your saved Arabic vocabulary.
            </p>
          </div>
          {cards.length === 0 && (
            <button
              type="button"
              onClick={onGoToLessons}
              className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-4 py-2 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
            >
              تصفح الدروس · Lessons
            </button>
          )}
        </div>
      )}

      {exam && showSummary && (() => {
        const missedQuestions = exam.questions.filter(
          (q) => selectedAnswers[q.id] !== q.correctIndex
        );
        const pct = Math.round((correctCount / Math.max(1, exam.questions.length)) * 100);

        return (
          <div className="space-y-5 animate-game-pop">
            <div className="rounded-2xl border border-[#DCE5D3] bg-white p-6 sm:p-8 text-center shadow-sm space-y-5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FBF3DC] text-[#9A6F14]">
                <Award className="h-6 w-6 text-[#D4A338]" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <p dir="rtl" lang="ar" className="font-arabic-cairo text-2xl font-bold text-[#2D3B22]">
                  نتيجة الامتحان
                </p>
                <h2 className="font-display text-2xl font-bold text-[#1F2718]">{exam.titleEn}</h2>
                <p className="text-sm text-[#5A6552]">
                  You scored <strong className="font-mono text-[#1F2718]">{correctCount}</strong> out of{' '}
                  <strong className="font-mono text-[#1F2718]">{exam.questions.length}</strong> (
                  <strong className="font-mono text-[#2D3B22]">{pct}%</strong>).
                </p>
              </div>

              {examAwardBreakdown && examAwardBreakdown.awardedPoints > 0 && (
                <div className="mx-auto max-w-md rounded-2xl border border-[#E8B948]/65 bg-gradient-to-r from-[#FFFDF4] via-[#FBF3DC] to-[#EEF2E9] px-4 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-center gap-1.5 font-bold text-[#1F2718]">
                    <Coins className="h-4 w-4 text-[#9A6F14]" aria-hidden="true" />
                    <span className="font-mono tabular-nums text-sm text-[#8A610C]">
                      +{examAwardBreakdown.awardedPoints} pts
                    </span>
                    <span className="font-arabic-cairo text-[#2D3B22]">
                      نقاط مكتسبة تلقائياً · Points Earned
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A6552]">
                    إتمام الامتحان +{examAwardBreakdown.basePoints}
                    {examAwardBreakdown.highScoreBonus > 0
                      ? ` · تفوق (≥80%) +${examAwardBreakdown.highScoreBonus}`
                      : ''}
                    {examAwardBreakdown.challengeBonus > 0
                      ? ` · تحدي متقدم +${examAwardBreakdown.challengeBonus}`
                      : ''}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAnswers({});
                    setRevealedHints({});
                    setCurrentIdx(0);
                    setShowSummary(false);
                    setExamAwardBreakdown(null);
                    setExamAttemptKey(
                      `exam-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
                    );
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4.5 py-2.5 text-sm font-semibold text-[#1F2718] hover:bg-[#EEF2E9] cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
                  <span>إعادة الامتحان · Retake</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleGenerateExam()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3E522D] cursor-pointer"
                >
                  <RefreshCw className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                  <span>امتحان جديد · New Exam</span>
                </button>
              </div>
            </div>

            {/* Mistake Review Section (In-Place Unlockable) */}
            {missedQuestions.length > 0 && (
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2E9] pb-3">
                  <div className="space-y-0.5 min-w-[220px] flex-1">
                    <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                      شرح مفصل للأخطاء · Mistake Review
                    </h3>
                    <p className="text-xs text-[#5A6552]">
                      {missedQuestions.length}{' '}
                      {missedQuestions.length === 1 ? 'missed question' : 'missed questions'} to reinforce
                    </p>
                  </div>

                  {!hasMistakeReview && (
                    <button
                      type="button"
                      onClick={() => handleInPlaceUnlock(REWARD_EXAM_MISTAKE_REVIEW_ID)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8B948] bg-[#FBF3DC] px-3.5 py-2 text-xs font-bold text-[#8A610C] hover:brightness-95 transition-all whitespace-nowrap cursor-pointer"
                    >
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-mono tabular-nums">{mistakeReviewPrice}</span>
                      <span>Unlock</span>
                    </button>
                  )}
                </div>

                {!hasMistakeReview ? (
                  <div className="rounded-xl border border-dashed border-[#DCE5D3] bg-[#FAFBF8] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#5A6552]">
                    <p className="leading-relaxed">
                      افتح مراجعة الأخطاء لعرض إجابتك مقابل الإجابة الصحيحة والشرح والاستماع لكل كلمة أخطأت فيها.
                      <span className="block text-[11px] text-[#6B7861] mt-0.5">
                        Unlock Mistake Review directly here to study detailed Arabic/English explanations for missed items.
                      </span>
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {missedQuestions.map((mq, mIdx) => {
                      const pickedIdx = selectedAnswers[mq.id];
                      const pickedText =
                        typeof pickedIdx === 'number' ? mq.options[pickedIdx] : '—';
                      const correctText = mq.options[mq.correctIndex] ?? '';
                      return (
                        <div
                          key={`mistake-${mq.id}-${mIdx}`}
                          className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-4 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-xl font-bold text-[#1F2718]">
                              {applySmartPartialTashkeel(mq.targetWordAr || mq.promptAr)}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                handleListen(
                                  mq.contextSentenceAr || mq.targetWordAr,
                                  mq.contextSentenceAr ? 'example' : 'word'
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] cursor-pointer"
                            >
                              <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                              <span>استمع · Listen</span>
                            </button>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2 text-xs">
                            <div className="rounded-lg border border-orange-200 bg-[#FEF2E8] px-3 py-2 text-[#9A3412]">
                              <span className="block text-[10px] font-bold uppercase opacity-75">
                                إجابتك · Your Answer
                              </span>
                              <span className="font-semibold">{pickedText}</span>
                            </div>
                            <div className="rounded-lg border border-[#C6D9B7] bg-[#EEF5E8] px-3 py-2 text-[#244316]">
                              <span className="block text-[10px] font-bold uppercase opacity-75">
                                الصحيح · Correct
                              </span>
                              <span className="font-semibold">{correctText}</span>
                            </div>
                          </div>

                          <div className="text-xs text-[#3F4A37] space-y-0.5 pt-1 border-t border-[#EEF2E9]">
                            <p className="font-medium text-[#1F2718]">{mq.explanationEn}</p>
                            {mq.explanationAr && (
                              <p dir="rtl" lang="ar" className="font-arabic-cairo text-[#2D3B22]">
                                {mq.explanationAr}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {exam && !showSummary && currentQuestion && (() => {
        const matchedCard = currentQuestion.targetCardId
          ? cards.find((c) => c.id === currentQuestion.targetCardId)
          : cards.find(
              (c) =>
                stripTashkeel(c.wordWithTashkeel) === stripTashkeel(currentQuestion.targetWordAr)
            );
        const hintShown = hasSmartHints && Boolean(revealedHints[currentQuestion.id]);
        const isCurrentAnswered = selectedAnswers[currentQuestion.id] !== undefined;

        const rawTargetLetters = stripTashkeel(currentQuestion.targetWordAr || '')
          .trim()
          .replace(/[\s\p{P}\u0640]/gu, '');
        const coreHintLetters =
          rawTargetLetters.startsWith('ال') && rawTargetLetters.length > 3
            ? rawTargetLetters.slice(2)
            : rawTargetLetters;
        const hintLettersCount = coreHintLetters.length;
        const hintUsesMiddle = hintLettersCount >= 3 && coreHintLetters.endsWith('ة');
        const hintArabicChar =
          hintLettersCount >= 2
            ? hintUsesMiddle
              ? coreHintLetters[Math.floor(hintLettersCount / 2)]
              : coreHintLetters[hintLettersCount - 1]
            : '';

        const normalizedPromptAr = stripTashkeel(currentQuestion.promptAr || '')
          .replace(/[\s\p{P}\u0640]/gu, '')
          .trim();
        const usagePromptLeaksOption =
          currentQuestion.type === 'usage' &&
          currentQuestion.options.some((opt) => {
            const optNorm = stripTashkeel(opt || '')
              .replace(/[\s\p{P}\u0640]/gu, '')
              .trim();
            return optNorm.length >= 6 && normalizedPromptAr.includes(optNorm);
          });
        const displayPromptAr =
          currentQuestion.type === 'usage' && !isCurrentAnswered && usagePromptLeaksOption
            ? currentQuestion.targetWordAr
              ? `اختر الجملة العربية الأصحَّ استخداماً لكلمة «${applySmartPartialTashkeel(currentQuestion.targetWordAr)}»:`
              : 'اختر الجملة العربية الأصحَّ استخداماً:'
            : applySmartPartialTashkeel(currentQuestion.promptAr);

        return (
        <div className="rounded-2xl border border-[#DCE5D3] bg-white p-6 sm:p-8 shadow-sm space-y-6 animate-fade-slide-up">
          {/* Exam Top Progress */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[#5A6552]">
              <span className="font-semibold text-[#1F2718]">
                {exam.titleEn} · Q{currentIdx + 1}/{exam.questions.length}
              </span>
              <span>
                Score: {correctCount}/{answeredCount}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2E9]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#FACC15] to-[#2D3B22] transition-all duration-300"
                style={{
                  width: `${((currentIdx + 1) / exam.questions.length) * 100}%`,
                }}
              />
            </div>
          </div>

          {/* Question Prompt */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-3">
              <div className="space-y-1 w-full min-w-0">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#9A6F14]">
                  {currentQuestion.type === 'fill_blank'
                    ? 'Fill in the Blank'
                    : currentQuestion.type === 'usage'
                      ? 'Contextual Usage'
                      : 'Meaning & Retention'}
                </span>
                <p className="text-sm font-semibold text-[#1F2718]">
                  {currentQuestion.promptEn}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {!isCurrentAnswered && (
                  hasSmartHints ? (
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedHints((prev) => ({
                          ...prev,
                          [currentQuestion.id]: !prev[currentQuestion.id],
                        }))
                      }
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer shrink-0 ${
                        hintShown
                          ? 'border-[#D4A338] bg-[#FBF3DC] text-[#7A540E]'
                          : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#D4A338]'
                      }`}
                    >
                      <Lightbulb className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                      <span>تلميح · Hint</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        handleInPlaceUnlock(REWARD_EXAM_SMART_HINTS_ID, () =>
                          setRevealedHints((prev) => ({
                            ...prev,
                            [currentQuestion.id]: true,
                          }))
                        )
                      }
                      title="Unlock Smart Hints directly here"
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E8B948]/70 bg-[#FBF3DC]/85 px-2.5 py-1.5 text-xs font-bold text-[#8A610C] hover:bg-[#FBF3DC] transition-colors whitespace-nowrap cursor-pointer shrink-0"
                    >
                      <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="font-mono tabular-nums">{smartHintsPrice}</span>
                      <span>Unlock Hint</span>
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={() => {
                    const textToPlay =
                      currentQuestion.type === 'usage' && !isCurrentAnswered
                        ? currentQuestion.targetWordAr
                        : currentQuestion.contextSentenceAr || currentQuestion.targetWordAr;
                    handleListen(
                      textToPlay,
                      textToPlay === currentQuestion.targetWordAr ? 'word' : 'example'
                    );
                  }}
                  aria-label="Listen to question audio"
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer shrink-0 ${
                    audioState !== 'idle'
                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A]'
                      : 'border-[#DCE5D3] bg-white text-[#9A6F14] hover:bg-[#FBF3DC]'
                  }`}
                >
                  {audioState === 'loading' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Volume2
                      className={`h-3.5 w-3.5 ${audioState === 'playing' ? 'animate-pulse' : ''}`}
                      aria-hidden="true"
                    />
                  )}
                  <span>استمع · Listen</span>
                </button>
                {onChangeSpeechRate && (
                  <SpeechSpeedControl
                    rate={speechRate}
                    onChange={onChangeSpeechRate}
                    variant="compact"
                  />
                )}
              </div>
            </div>

            {hintShown && !isCurrentAnswered && (
              <div className="rounded-xl border border-[#E8C97A] bg-[#FEF9EC] px-3.5 py-2.5 text-xs text-[#5E4410] space-y-1 animate-fade-slide-up">
                <div className="flex flex-wrap items-center gap-2 font-bold text-[#7A540E]">
                  <Lightbulb className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>تلميح ذكي · Smart Hint</span>
                </div>
                <p dir="ltr" className="leading-relaxed text-left">
                  {matchedCard?.root ? `Root: ${matchedCard.root}` : ''}
                  {matchedCard?.partOfSpeech
                    ? `${matchedCard?.root ? ' · ' : ''}Type: ${matchedCard.partOfSpeech}`
                    : ''}
                  {hintLettersCount > 0 && currentQuestion.type !== 'usage' ? (
                    <>
                      {(matchedCard?.root || matchedCard?.partOfSpeech) ? ' · ' : ''}
                      <span>
                        {hintLettersCount} {hintLettersCount === 1 ? 'letter' : 'letters'}
                      </span>
                      {hintArabicChar && (
                        <>
                          <span> · {hintUsesMiddle ? 'Middle letter' : 'Ends with'} &ldquo;</span>
                          <bdi dir="rtl" className="font-arabic-cairo font-bold">
                            {hintArabicChar}
                          </bdi>
                          <span>&rdquo;</span>
                        </>
                      )}
                    </>
                  ) : null}
                  {!matchedCard?.root &&
                  !matchedCard?.partOfSpeech &&
                  (hintLettersCount === 0 || currentQuestion.type === 'usage')
                    ? 'Focus on sentence flow, word form, and grammar fit.'
                    : ''}
                </p>
              </div>
            )}

            <p
              dir="rtl"
              lang="ar"
              className="font-arabic-scheherazade text-2xl sm:text-3xl font-bold text-[#2D3B22] text-right leading-[1.9]"
            >
              {displayPromptAr}
            </p>

            {currentQuestion.contextSentenceAr && (currentQuestion.type !== 'usage' || isCurrentAnswered) && (
              <div className="rounded-xl border border-[#DCE5D3] bg-white px-4 py-3">
                <p
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-scheherazade text-xl sm:text-2xl text-[#1F2718] text-right leading-[2.0]"
                >
                  {applySmartPartialTashkeel(currentQuestion.contextSentenceAr)}
                </p>
              </div>
            )}
          </div>

          {/* Options */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {currentQuestion.options.map((opt, oIdx) => {
              const chosenIdx = selectedAnswers[currentQuestion.id];
              const isAnswered = chosenIdx !== undefined;
              const isPicked = chosenIdx === oIdx;
              const isCorrect = oIdx === currentQuestion.correctIndex;
              const isArabicOpt = /[\u0600-\u06FF]/.test(opt);

              let cls =
                'border-[#DCE5D3] bg-white text-[#1F2718] hover:border-[#D4A338] hover:bg-[#FAFBF8]';
              if (isAnswered) {
                if (isCorrect) {
                  cls = 'border-emerald-600 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/25';
                } else if (isPicked) {
                  cls = 'border-red-600 bg-red-50 text-red-950 ring-2 ring-red-500/25';
                } else {
                  cls = 'border-[#DCE5D3]/70 bg-[#FAFBF8] text-[#6B7861]';
                }
              }

              return (
                <button
                  key={`${currentQuestion.id}-opt-${oIdx}`}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handlePickOption(oIdx)}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition-all ${
                    !isAnswered ? 'cursor-pointer' : 'cursor-default'
                  } ${cls}`}
                >
                  <span
                    dir={isArabicOpt ? 'rtl' : 'ltr'}
                    lang={isArabicOpt ? 'ar' : 'en'}
                    className={
                      isArabicOpt
                        ? 'font-arabic-scheherazade text-xl font-bold flex-1 text-right'
                        : 'text-sm font-semibold'
                    }
                  >
                    {opt}
                  </span>
                  {isAnswered && isCorrect && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  )}
                  {isAnswered && isPicked && !isCorrect && (
                    <XCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Feedback + Next */}
          {selectedAnswers[currentQuestion.id] !== undefined && (
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between rounded-xl border border-[#DCE5D3] bg-[#EEF2E9]/70 px-4 py-3 animate-fade-slide-up">
              <div className="space-y-0.5 text-xs min-w-0 flex-1">
                <p className="font-semibold text-[#1F2718]">
                  {currentQuestion.explanationEn}
                </p>
                {currentQuestion.explanationAr && (
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-[#2D3B22]">
                    {currentQuestion.explanationAr}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  stopArabicSpeech();
                  setAudioState('idle');
                  if (currentIdx + 1 >= exam.questions.length) {
                    if (onAwardExamPoints && !awardedExamKeysRef.current.has(examAttemptKey)) {
                      awardedExamKeysRef.current.add(examAttemptKey);
                      const breakdown = onAwardExamPoints({
                        examKey: examAttemptKey,
                        correctCount,
                        totalCount: exam.questions.length,
                        focus,
                        isChallenge: exam.questions.length >= 12 || focus === 'hard',
                      });
                      setExamAwardBreakdown(breakdown);
                    }
                    setShowSummary(true);
                  } else {
                    setCurrentIdx((i) => i + 1);
                  }
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3E522D] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>
                  {currentIdx + 1 >= exam.questions.length ? 'النتيجة · Finish' : 'السؤال التالي · Next'}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
              </button>
            </div>
          )}

          {exam.questions[currentIdx]?.targetCardId && (
            <div className="flex items-center gap-1.5 text-[11px] text-[#5A6552]">
              <Flame className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
              <span>Missed words are automatically queued as Hard in your SRS deck.</span>
            </div>
          )}
        </div>
        );
      })()}
    </section>
  );
}
