import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  CheckCircle2,
  Ear,
  Eye,
  EyeOff,
  Headphones,
  HelpCircle,
  Loader2,
  MessageCircle,
  Mic,
  NotebookPen,
  PenLine,
  RefreshCw,
  RotateCcw,
  Square,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  DICTATION_ITEMS,
  FREE_SPEAKING_PROMPT_IDEAS,
  LISTEN_CHOOSE_ITEMS,
  REPEAT_PRACTICE_ITEMS,
  RepeatTargetItem,
  SENTENCE_READING_ITEMS,
  SOUND_ALIKE_PAIRS,
  SoundAlikePair,
} from '../data/listeningPronunciationData';
import {
  FreeSpeechEvaluation,
  NoteContextTag,
  ProficiencyLevel,
  VocabCard,
} from '../types/arabic';
import {
  applySmartPartialTashkeel,
  formatTimestamp,
  LEVEL_LABELS,
  speakArabic,
  stopArabicSpeech,
  stripFinalIrabForSpeech,
} from '../utils/arabic';
import {
  DictationEvalResult,
  evaluateDictationInput,
  evaluatePronunciationAttempt,
  PronunciationEvalResult,
  useArabicSpeechRecognition,
} from '../utils/arabicSpeechEval';
import { evaluateFreeArabicSpeechClient } from '../utils/geminiClient';
import { SoundCueGraphic } from './SoundCueGraphic';

type StudioMode = 'repeat' | 'dictation' | 'pairs' | 'drills' | 'free';

interface ListeningPronunciationViewProps {
  cards: VocabCard[];
  selectedLevel: ProficiencyLevel;
  speechRate: number;
  notesCount?: number;
  onOpenNotes?: (context?: NoteContextTag) => void;
}

const MODE_TABS: Array<{
  id: StudioMode;
  ar: string;
  en: string;
  icon: typeof Mic;
}> = [
  { id: 'repeat', ar: 'التكرار والنطق', en: 'Repeat & Pronunciation Check', icon: Mic },
  { id: 'dictation', ar: 'الإملاء الذكي', en: 'Audio Dictation Practice', icon: PenLine },
  { id: 'pairs', ar: 'المتشابهات', en: 'Similar-Sounding Word Pairs', icon: Ear },
  { id: 'drills', ar: 'استمع واختر والقراءة', en: 'Listen & Sentence Reading', icon: Headphones },
  { id: 'free', ar: 'تكلّم / قل شيئاً', en: 'Free Arabic Speaking', icon: MessageCircle },
];

const FREE_SPEAK_STARTER_PHRASES = [
  {
    id: 'starter-intro',
    ar: 'أَهْلًا! اسْمِي ... وَأَنَا أَتَعَلَّمُ اللُّغَةَ العَرَبِيَّةَ',
    speechAr: 'أهلا، اسمي، وأنا أتعلم اللغة العربية',
    translit: 'ahlan! ismī ... wa-anā ataʿallamu l-lughata l-ʿarabīya',
    en: 'Hello! My name is ... and I am learning Arabic.',
  },
  {
    id: 'starter-day',
    ar: 'اليَوْمَ ذَهَبْتُ إِلَى ... وَكَانَ يَوْمًا جَمِيلًا',
    speechAr: 'اليوم ذهبت إلى، وكان يوما جميلا',
    translit: 'al-yawma dhahabtu ilā ... wa-kāna yawman jamīlan',
    en: 'Today I went to ... and it was a nice day.',
  },
  {
    id: 'starter-hobby',
    ar: 'أُحِبُّ أَنْ أَقْرَأَ وَأَتَحَدَّثَ مَعَ أَصْدِقَائِي فِي وَقْتِ الفَرَاغِ',
    speechAr: 'أحب أن أقرأ وأتحدث مع أصدقائي في وقت الفراغ',
    translit: 'uḥibbu an aqraʾa wa-ataḥaddatha maʿa aṣdiqāʾī fī waqti l-farāgh',
    en: 'I love reading and talking with my friends in my free time.',
  },
  {
    id: 'starter-opinion',
    ar: 'بِصَرَاحَةٍ، أَعْتَقِدُ أَنَّ هَذَا المَوْضُوعَ مُهِمٌّ لِأَنَّ...',
    speechAr: 'بصراحة، أعتقد أن هذا الموضوع مهم لأن',
    translit: 'bi-ṣarāḥatin, aʿtaqidu anna hādhā l-mawḍūʿa muhimmun li-anna...',
    en: 'Honestly, I think this topic is important because...',
  },
];

const FREE_SPEAK_TIPS = [
  {
    ar: 'تحدّث بهدوء وبنبرة واضحة دون استعجال؛ البطء البسيط يزيد الوضوح.',
    en: 'Speak steadily without rushing — a calm pace boosts clarity.',
  },
  {
    ar: 'لا تقلق بشأن حركات الإعراب في أواخر الكلمات؛ النطق الوقفي السلس طبيعي وممتاز.',
    en: 'Don’t stress final case endings; natural pausal pronunciation sounds great.',
  },
  {
    ar: 'توقّف لثانية قصيرة بين الجملة والأخرى لتُفصَل أفكارك بوضوح.',
    en: 'Pause briefly between sentences so each thought captures cleanly.',
  },
  {
    ar: 'أظهر الحروف المميّزة بوضوح مثل (ع / ح) و(ص / ض / ط / ظ) والمدود الطويلة.',
    en: 'Project emphatic & throat letters (ع, ح, ص, ط) and hold long vowels (ا / و / ي).',
  },
];

export function ListeningPronunciationView({
  cards,
  selectedLevel,
  speechRate,
  notesCount = 0,
  onOpenNotes,
}: ListeningPronunciationViewProps) {
  const [activeMode, setActiveMode] = useState<StudioMode>('repeat');
  const [practiceLevel, setPracticeLevel] = useState<ProficiencyLevel>(selectedLevel);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);

  useEffect(() => {
    setPracticeLevel(selectedLevel);
  }, [selectedLevel]);

  useEffect(() => {
    return () => {
      stopArabicSpeech();
    };
  }, []);

  const playClip = (
    id: string,
    textAr: string,
    options?: { rate?: number; mode?: 'word' | 'example' | 'sentence'; vocalizedText?: string }
  ) => {
    setAudioNotice(null);
    if (playingId === id) {
      stopArabicSpeech();
      setPlayingId(null);
      return;
    }

    const mode = options?.mode ?? (textAr.trim().split(/\s+/).length <= 2 ? 'word' : 'sentence');
    const cleanSpeech =
      mode === 'word' ? stripFinalIrabForSpeech(textAr) : textAr;

    setPlayingId(id);
    speakArabic(cleanSpeech, {
      rate: options?.rate ?? speechRate,
      mode,
      vocalizedText: options?.vocalizedText ?? textAr,
      onEnd: () => setPlayingId((cur) => (cur === id ? null : cur)),
      onError: (msg) => {
        setPlayingId((cur) => (cur === id ? null : cur));
        setAudioNotice(msg);
      },
    });
  };

  // =========================================================================
  // 1. Repeat & Pronunciation Evaluation State
  // =========================================================================
  const [repeatSource, setRepeatSource] = useState<'all' | 'words' | 'sentences' | 'vocab'>('all');
  const [repeatIndex, setRepeatIndex] = useState(0);
  const [repeatShowTranslit, setRepeatShowTranslit] = useState(true);
  const [repeatManualInput, setRepeatManualInput] = useState('');
  const [repeatEval, setRepeatEval] = useState<PronunciationEvalResult | null>(null);

  const repeatSpeech = useArabicSpeechRecognition({ continuous: false });

  const repeatPool = useMemo<RepeatTargetItem[]>(() => {
    const curated = REPEAT_PRACTICE_ITEMS.filter((item) => item.level === practiceLevel);
    const vocabTargets: RepeatTargetItem[] = cards
      .filter((c) => !c.level || c.level === practiceLevel)
      .slice(0, 8)
      .map((card) => ({
        id: `vocab-${card.id}`,
        level: card.level ?? practiceLevel,
        kind: card.word.trim().split(/\s+/).length > 2 ? 'sentence' : 'word',
        textAr: card.wordWithTashkeel || card.word,
        speechTextAr: stripFinalIrabForSpeech(card.wordWithTashkeel || card.word),
        transliteration: card.transliteration,
        english: card.englishMeaning,
        focusSoundAr: 'من بطاقات مفرداتك المحفوظة — كرّر الكلمة بصوت واضح.',
        focusSoundEn: 'From your saved vocabulary — repeat clearly at steady pace.',
        fromUserVocab: true,
      }));

    if (repeatSource === 'vocab') {
      return vocabTargets.length > 0 ? vocabTargets : curated;
    }
    if (repeatSource === 'words') {
      const merged = [...curated.filter((i) => i.kind === 'word'), ...vocabTargets.filter((i) => i.kind === 'word')];
      return merged.length > 0 ? merged : curated;
    }
    if (repeatSource === 'sentences') {
      return curated.filter((i) => i.kind === 'sentence');
    }
    return [...curated, ...vocabTargets.slice(0, 4)];
  }, [cards, practiceLevel, repeatSource]);

  const activeRepeatItem = repeatPool[repeatIndex % Math.max(1, repeatPool.length)] ?? REPEAT_PRACTICE_ITEMS[0];

  useEffect(() => {
    setRepeatIndex(0);
    setRepeatEval(null);
    setRepeatManualInput('');
    repeatSpeech.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceLevel, repeatSource]);

  useEffect(() => {
    const captured = repeatSpeech.transcript.trim();
    if (!repeatSpeech.isListening && captured && activeMode === 'repeat') {
      setRepeatEval(evaluatePronunciationAttempt(activeRepeatItem.textAr, captured));
    }
  }, [activeMode, activeRepeatItem.textAr, repeatSpeech.isListening, repeatSpeech.transcript]);

  const handleMoveRepeat = (delta: number) => {
    stopArabicSpeech();
    setPlayingId(null);
    repeatSpeech.reset();
    setRepeatEval(null);
    setRepeatManualInput('');
    setRepeatIndex((prev) => (prev + delta + repeatPool.length) % Math.max(1, repeatPool.length));
  };

  // =========================================================================
  // 2. Smart Dictation State ("كلمة" vs "جملة")
  // =========================================================================
  const [dictationKind, setDictationKind] = useState<'word' | 'sentence'>('word');
  const [dictationIndex, setDictationIndex] = useState(0);
  const [dictationInput, setDictationInput] = useState('');
  const [dictationReveal, setDictationReveal] = useState(false);
  const [dictationResult, setDictationResult] = useState<DictationEvalResult | null>(null);

  const dictationPool = useMemo(() => {
    const levelItems = DICTATION_ITEMS.filter(
      (item) => item.level === practiceLevel && item.kind === dictationKind
    );
    if (dictationKind === 'word' && cards.length > 0) {
      const vocabDictItems = cards
        .filter((c) => !c.level || c.level === practiceLevel)
        .filter((c) => c.word.trim().split(/\s+/).length === 1)
        .slice(0, 3)
        .map((c) => ({
          id: `dic-vocab-${c.id}`,
          level: c.level ?? practiceLevel,
          kind: 'word' as const,
          textAr: c.wordWithTashkeel || c.word,
          speechTextAr: stripFinalIrabForSpeech(c.wordWithTashkeel || c.word),
          englishHint: c.englishMeaning,
          focusNoteAr: 'كلمة من مفرداتك المحفوظة — انتبه للحروف والمدود.',
          focusNoteEn: 'From your saved vocabulary — watch letter shapes and vowel length.',
        }));
      return [...levelItems, ...vocabDictItems];
    }
    return levelItems;
  }, [cards, dictationKind, practiceLevel]);

  const activeDictation =
    dictationPool[dictationIndex % Math.max(1, dictationPool.length)] ?? DICTATION_ITEMS[0];

  useEffect(() => {
    setDictationIndex(0);
    setDictationInput('');
    setDictationReveal(false);
    setDictationResult(null);
  }, [practiceLevel, dictationKind]);

  const handleCheckDictation = () => {
    const res = evaluateDictationInput(activeDictation.textAr, dictationInput);
    setDictationResult(res);
    setDictationReveal(true);
  };

  const handleNextDictation = (delta = 1) => {
    stopArabicSpeech();
    setPlayingId(null);
    setDictationInput('');
    setDictationReveal(false);
    setDictationResult(null);
    setDictationIndex((prev) => (prev + delta + dictationPool.length) % Math.max(1, dictationPool.length));
  };

  // =========================================================================
  // 3. Sound-Alike Pairs ("المتشابهات") + "اختبرني" State
  // =========================================================================
  const [pairsLevelScope, setPairsLevelScope] = useState<'all' | ProficiencyLevel>('all');
  const [pairsSubMode, setPairsSubMode] = useState<'practice' | 'test'>('practice');
  const [testQueue, setTestQueue] = useState<Array<{ pair: SoundAlikePair; targetSlot: 0 | 1 }>>([]);
  const [testQuestionIdx, setTestQuestionIdx] = useState(0);
  const [testSelectedSlot, setTestSelectedSlot] = useState<0 | 1 | null>(null);
  const [testCorrectCount, setTestCorrectCount] = useState(0);
  const [testAnsweredCount, setTestAnsweredCount] = useState(0);

  const visiblePairs = useMemo(() => {
    if (pairsLevelScope === 'all') return SOUND_ALIKE_PAIRS;
    const filtered = SOUND_ALIKE_PAIRS.filter((p) => p.level === pairsLevelScope);
    return filtered.length > 0 ? filtered : SOUND_ALIKE_PAIRS;
  }, [pairsLevelScope]);

  const startSoundAlikeTest = () => {
    const sourcePairs = visiblePairs.length > 0 ? visiblePairs : SOUND_ALIKE_PAIRS;
    const expanded: Array<{ pair: SoundAlikePair; targetSlot: 0 | 1 }> = [];
    sourcePairs.forEach((pair, idx) => {
      expanded.push({ pair, targetSlot: idx % 2 === 0 ? 0 : 1 });
      expanded.push({ pair, targetSlot: idx % 2 === 0 ? 1 : 0 });
    });
    // Shuffle deterministically-fresh
    const shuffled = [...expanded].sort(() => Math.random() - 0.5).slice(0, 8);
    setTestQueue(shuffled);
    setTestQuestionIdx(0);
    setTestSelectedSlot(null);
    setTestCorrectCount(0);
    setTestAnsweredCount(0);
    setPairsSubMode('test');

    const first = shuffled[0];
    if (first) {
      const targetEntry = first.pair.items[first.targetSlot];
      window.setTimeout(() => {
        playClip(`test-pair-${first.pair.id}-${targetEntry.id}`, targetEntry.speechTextAr || targetEntry.wordAr, {
          mode: 'word',
          vocalizedText: targetEntry.wordAr,
          rate: speechRate,
        });
      }, 150);
    }
  };

  const currentTestItem = testQueue[testQuestionIdx];

  const handleSelectTestChoice = (slot: 0 | 1) => {
    if (!currentTestItem || testSelectedSlot !== null) return;
    setTestSelectedSlot(slot);
    setTestAnsweredCount((c) => c + 1);
    if (slot === currentTestItem.targetSlot) {
      setTestCorrectCount((c) => c + 1);
    }
  };

  const handleNextTestQuestion = () => {
    if (testQuestionIdx + 1 >= testQueue.length) {
      setPairsSubMode('practice');
      return;
    }
    const nextIdx = testQuestionIdx + 1;
    const nextItem = testQueue[nextIdx];
    setTestQuestionIdx(nextIdx);
    setTestSelectedSlot(null);
    if (nextItem) {
      const targetEntry = nextItem.pair.items[nextItem.targetSlot];
      playClip(`test-pair-${nextItem.pair.id}-${targetEntry.id}`, targetEntry.speechTextAr || targetEntry.wordAr, {
        mode: 'word',
        vocalizedText: targetEntry.wordAr,
        rate: speechRate,
      });
    }
  };

  // =========================================================================
  // 4. Listen & Choose + Sentence Reading State
  // =========================================================================
  const [drillSubTab, setDrillSubTab] = useState<'listen_choose' | 'sentence_reading'>('listen_choose');
  const [lcIndex, setLcIndex] = useState(0);
  const [lcSelectedOpt, setLcSelectedOpt] = useState<number | null>(null);
  const [lcRevealAudioText, setLcRevealAudioText] = useState(false);

  const lcPool = useMemo(() => {
    const items = LISTEN_CHOOSE_ITEMS.filter((i) => i.level === practiceLevel);
    return items.length > 0 ? items : LISTEN_CHOOSE_ITEMS;
  }, [practiceLevel]);

  const activeLcItem = lcPool[lcIndex % lcPool.length] ?? LISTEN_CHOOSE_ITEMS[0];

  const [srIndex, setSrIndex] = useState(0);
  const [srEval, setSrEval] = useState<PronunciationEvalResult | null>(null);
  const [srManualInput, setSrManualInput] = useState('');
  const srSpeech = useArabicSpeechRecognition({ continuous: false });

  const srPool = useMemo(() => {
    const items = SENTENCE_READING_ITEMS.filter((i) => i.level === practiceLevel);
    return items.length > 0 ? items : SENTENCE_READING_ITEMS;
  }, [practiceLevel]);

  const activeSrItem = srPool[srIndex % srPool.length] ?? SENTENCE_READING_ITEMS[0];

  useEffect(() => {
    setLcIndex(0);
    setLcSelectedOpt(null);
    setLcRevealAudioText(false);
    setSrIndex(0);
    setSrEval(null);
    setSrManualInput('');
    srSpeech.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceLevel]);

  useEffect(() => {
    const captured = srSpeech.transcript.trim();
    if (!srSpeech.isListening && captured && activeMode === 'drills' && drillSubTab === 'sentence_reading') {
      setSrEval(evaluatePronunciationAttempt(activeSrItem.sentenceAr, captured));
    }
  }, [activeMode, activeSrItem.sentenceAr, drillSubTab, srSpeech.isListening, srSpeech.transcript]);

  // =========================================================================
  // 5. Free Arabic Speaking ("تكلّم / قل شيئاً") State
  // =========================================================================
  const [selectedPromptId, setSelectedPromptId] = useState<string | null>(null);
  const [showSpeakGuide, setShowSpeakGuide] = useState(false);
  const [freeManualDraft, setFreeManualDraft] = useState('');
  const [freeEvaluating, setFreeEvaluating] = useState(false);
  const [freeEvaluation, setFreeEvaluation] = useState<FreeSpeechEvaluation | null>(null);
  const [freeHintNotice, setFreeHintNotice] = useState<string | null>(null);
  const waitingToEvaluateRef = useRef(false);

  const freeSpeech = useArabicSpeechRecognition({ continuous: true });

  const runFreeEvaluation = async (textToEval: string) => {
    const trimmed = textToEval.trim();
    if (!trimmed) {
      setFreeHintNotice('تحدّث بجملة عربية أو اكتبها في الحقل أدناه ثم اضغط «تقييم الحديث».');
      return;
    }
    setFreeHintNotice(null);
    setFreeEvaluating(true);
    try {
      const result = await evaluateFreeArabicSpeechClient({
        transcript: trimmed,
        level: practiceLevel,
      });
      setFreeEvaluation(result);
    } finally {
      setFreeEvaluating(false);
    }
  };

  useEffect(() => {
    if (!freeSpeech.isListening && waitingToEvaluateRef.current) {
      waitingToEvaluateRef.current = false;
      const finalSpoken = (freeSpeech.combinedTranscript || freeManualDraft).trim();
      if (finalSpoken) {
        setFreeManualDraft(finalSpoken);
        void runFreeEvaluation(finalSpoken);
      } else {
        setFreeHintNotice('لم يتم التقاط كلام كافٍ. يمكنك إعادة المحاولة أو كتابة ما تريد قوله أدناه.');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freeSpeech.isListening]);

  const handleStartFreeSpeaking = () => {
    stopArabicSpeech();
    setPlayingId(null);
    setFreeEvaluation(null);
    setFreeHintNotice(null);
    setFreeManualDraft('');
    waitingToEvaluateRef.current = false;
    freeSpeech.start();
  };

  const handleFinishFreeSpeaking = () => {
    const snapshot = (freeSpeech.combinedTranscript || freeManualDraft).trim();
    waitingToEvaluateRef.current = true;
    freeSpeech.stop();
    if (snapshot) {
      setFreeManualDraft(snapshot);
    }
  };

  const activePromptIdea =
    FREE_SPEAKING_PROMPT_IDEAS.find((p) => p.id === selectedPromptId) ?? null;

  return (
    <div className="space-y-6">
      {/* Studio Banner */}
      <section className="rounded-3xl bg-gradient-to-br from-[#24301B] via-[#2D3B22] to-[#3B4D2B] p-6 sm:p-8 text-[#FAFBF8] shadow-xl">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#FEF08A]">
              <Headphones className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
              <span>Listening &amp; Pronunciation Studio</span>
              <span aria-hidden="true">·</span>
              <span className="font-arabic-cairo text-[#DCE5D3]">
                {LEVEL_LABELS[practiceLevel].ar}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-3">
              <h1
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-2xl sm:text-3xl font-bold text-[#FACC15]"
              >
                الاستماع والنطق
              </h1>
              <span className="font-display text-lg sm:text-xl font-semibold text-white">
                Listening, Dictation &amp; Speaking
              </span>
            </div>

            <p className="text-sm text-[#DCE5D3] leading-relaxed">
              Train your ear and pronunciation through spoken repetition, smart sound-contrast
              dictation, minimal pairs, listening drills, and encouraging free Arabic speaking.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {/* Level Selector */}
            <div
              role="group"
              aria-label="Practice proficiency level"
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-[#16200F]/80 p-1"
            >
              {(['beginner', 'intermediate', 'advanced'] as ProficiencyLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setPracticeLevel(lvl)}
                  className={`min-h-[40px] sm:min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                    practiceLevel === lvl
                      ? 'bg-[#FACC15] text-[#1F2718] font-bold shadow-xs'
                      : 'text-[#DCE5D3] hover:text-white'
                  }`}
                >
                  <span className="font-arabic-cairo">{LEVEL_LABELS[lvl].ar}</span>
                </button>
              ))}
            </div>

            {onOpenNotes && (
              <button
                type="button"
                onClick={() =>
                  onOpenNotes({
                    type: 'listening',
                    label: 'الاستماع والنطق · Listening & Pronunciation',
                  })
                }
                className="inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
              >
                <NotebookPen className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                <span className="font-arabic-cairo">ملاحظاتي</span>
                {notesCount > 0 && (
                  <span className="font-mono text-[11px] font-bold text-[#FACC15] tabular-nums">
                    ({notesCount})
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </section>

      {audioNotice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-[#E8C97A] bg-[#FEF9EC] px-4 py-3 text-xs text-[#6E4F0E]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-[#9A6F14] mt-0.5" aria-hidden="true" />
          <span>{audioNotice}</span>
        </div>
      )}

      {/* Exercise Selector Tray (responsive flex-wrap across mobile, tablet, and desktop without orphan stretching) */}
      <nav
        aria-label="Listening and pronunciation exercises"
        className="w-full rounded-2xl border border-[#DCE5D3] bg-[#F3F6EE] p-2 sm:p-2.5"
      >
        <div className="flex flex-wrap items-stretch justify-center gap-2 sm:gap-2.5">
          {MODE_TABS.map((tab) => {
            const isActive = activeMode === tab.id;
            const IconComponent = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  stopArabicSpeech();
                  setPlayingId(null);
                  setActiveMode(tab.id);
                }}
                className={`group min-w-0 flex-[1_1_148px] sm:flex-[1_1_180px] lg:flex-[1_1_175px] max-w-full min-[360px]:max-w-[calc(50%-0.25rem)] sm:max-w-[250px] lg:max-w-[235px] xl:max-w-none min-h-[64px] rounded-xl border px-3 sm:px-3.5 py-2.5 text-left transition-all cursor-pointer touch-manipulation flex flex-col justify-between gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                  isActive
                    ? 'border-[#FACC15] bg-gradient-to-br from-[#2D3B22] to-[#3B4D2B] text-white shadow-sm ring-1 ring-[#FACC15]/35'
                    : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:border-[#D4A338] hover:bg-[#FAFBF8] shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2 min-w-0 w-full">
                  <span
                    className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors ${
                      isActive
                        ? 'bg-[#16200F]/75 text-[#FACC15]'
                        : 'bg-[#EEF2E9] text-[#2D3B22] group-hover:bg-[#FEF7E6] group-hover:text-[#9A6F14]'
                    }`}
                  >
                    <IconComponent className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span
                    dir="rtl"
                    lang="ar"
                    className={`font-arabic-cairo min-w-0 flex-1 text-sm font-bold leading-snug text-right break-words ${
                      isActive ? 'text-[#FACC15]' : 'text-[#2D3B22]'
                    }`}
                  >
                    {tab.ar}
                  </span>
                </div>

                <span
                  className={`block w-full text-[11px] font-medium leading-snug break-words ${
                    isActive ? 'text-[#FEF08A]' : 'text-[#5A6552]'
                  }`}
                >
                  {tab.en}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* =================================================================== */}
      {/* MODE 1: Repeat & Pronunciation Evaluation                            */}
      {/* =================================================================== */}
      {activeMode === 'repeat' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2E9] pb-4">
            <div>
              <h2
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-xl font-bold text-[#2D3B22]"
              >
                التكرار وتقييم النطق
              </h2>
              <p className="text-xs text-[#5A6552] mt-0.5">
                Listen closely at normal or slow speed, then record yourself reading aloud.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'words', label: 'كلمات' },
                  { id: 'sentences', label: 'جمل' },
                  { id: 'vocab', label: `مفرداتي (${cards.length})` },
                ] as const
              ).map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setRepeatSource(filter.id)}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    repeatSource === filter.id
                      ? 'bg-[#2D3B22] text-white'
                      : 'bg-[#EEF2E9] text-[#3F4A37] hover:bg-[#DCE5D3]'
                  }`}
                >
                  <span className="font-arabic-cairo">{filter.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Prompt Card */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
              <div className="flex items-center gap-2">
                <span className="font-arabic-cairo font-semibold text-[#2D3B22]">
                  {activeRepeatItem.kind === 'word' ? 'كلمة مستهدفة' : 'جملة مستهدفة'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {(repeatIndex % Math.max(1, repeatPool.length)) + 1} / {repeatPool.length}
                </span>
                {activeRepeatItem.fromUserVocab && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#9A6F14] font-semibold">Saved Vocab</span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => setRepeatShowTranslit((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
              >
                {repeatShowTranslit ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{repeatShowTranslit ? 'Hide transliteration' : 'Show transliteration'}</span>
              </button>
            </div>

            <div className="text-center space-y-2 py-2">
              <p
                dir="rtl"
                lang="ar"
                className={`font-arabic-scheherazade font-bold text-[#1F2718] leading-[1.9] ${
                  activeRepeatItem.kind === 'word' ? 'text-4xl sm:text-5xl' : 'text-3xl sm:text-4xl'
                }`}
              >
                {applySmartPartialTashkeel(activeRepeatItem.textAr)}
              </p>
              {repeatShowTranslit && (
                <p className="font-mono text-xs text-[#9A6F14]">{activeRepeatItem.transliteration}</p>
              )}
              <p className="text-sm font-medium text-[#3F4A37]">{activeRepeatItem.english}</p>
            </div>

            {(activeRepeatItem.focusSoundAr || activeRepeatItem.focusSoundEn) && (
              <div className="rounded-xl border border-[#E8C97A]/70 bg-[#FEF9EC] px-4 py-2.5 text-xs text-[#5E4410] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
                  {activeRepeatItem.focusSoundAr}
                </span>
                <span className="text-[11px] opacity-85">{activeRepeatItem.focusSoundEn}</span>
              </div>
            )}

            {/* Audio & Recording Controls */}
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() =>
                  playClip(`rep-normal-${activeRepeatItem.id}`, activeRepeatItem.speechTextAr || activeRepeatItem.textAr, {
                    rate: 1,
                    mode: activeRepeatItem.kind === 'word' ? 'word' : 'sentence',
                    vocalizedText: activeRepeatItem.textAr,
                  })
                }
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                  playingId === `rep-normal-${activeRepeatItem.id}`
                    ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                    : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22]'
                }`}
              >
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                <span className="font-arabic-cairo">استماع عادي (1x)</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  playClip(`rep-slow-${activeRepeatItem.id}`, activeRepeatItem.speechTextAr || activeRepeatItem.textAr, {
                    rate: 0.75,
                    mode: activeRepeatItem.kind === 'word' ? 'word' : 'sentence',
                    vocalizedText: activeRepeatItem.textAr,
                  })
                }
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                  playingId === `rep-slow-${activeRepeatItem.id}`
                    ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                    : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22]'
                }`}
              >
                <Ear className="h-4 w-4" aria-hidden="true" />
                <span className="font-arabic-cairo">استماع بطيء (0.75x)</span>
              </button>

              {repeatSpeech.isListening ? (
                <button
                  type="button"
                  onClick={() => repeatSpeech.stop()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 py-2 text-xs font-bold text-white hover:bg-[#9A3412] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation shadow-sm"
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span className="font-arabic-cairo">إيقاف التسجيل</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    stopArabicSpeech();
                    setPlayingId(null);
                    setRepeatEval(null);
                    repeatSpeech.start();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation shadow-sm"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">سجّل نطقك · Record</span>
                </button>
              )}
            </div>

            {/* Live Recording Status */}
            {repeatSpeech.isListening && (
              <div className="rounded-xl border border-[#2D3B22]/25 bg-white px-4 py-3 text-center space-y-1">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#2D3B22]">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
                  <span>Listening for Arabic speech... تحدّث الآن بوضوح</span>
                </div>
                {repeatSpeech.combinedTranscript && (
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-base text-[#1F2718]">
                    {repeatSpeech.combinedTranscript}
                  </p>
                )}
              </div>
            )}

            {/* Speech Recognition Unavailable / Denied Guidance + Manual Fallback */}
            {(!repeatSpeech.isSupported || repeatSpeech.errorMessage) && (
              <div
                role="alert"
                className="rounded-2xl border border-[#E8C97A] bg-[#FEF9EC] p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5 text-xs text-[#6E4F0E]">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#C2410C] mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#1F2718]">
                      {repeatSpeech.errorMessage?.ar ||
                        'التعرّف الصوتي التلقائي غير متاح في هذا المتصفح حالياً.'}
                    </p>
                    <p>
                      {repeatSpeech.errorMessage?.en ||
                        'Automatic speech recognition is unavailable in this browser. Use Chrome, Edge, or Safari with microphone access allowed, or test below.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    dir="rtl"
                    lang="ar"
                    value={repeatManualInput}
                    onChange={(e) => setRepeatManualInput(e.target.value)}
                    placeholder="خيار بديل: اكتب ما نطقته للتحقق..."
                    className="flex-1 rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-sm text-[#1F2718] focus:border-[#2D3B22] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (repeatManualInput.trim()) {
                        setRepeatEval(
                          evaluatePronunciationAttempt(activeRepeatItem.textAr, repeatManualInput)
                        );
                      }
                    }}
                    className="min-h-[42px] rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B4D2B] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    تحقّق · Check
                  </button>
                </div>
              </div>
            )}

            {/* Evaluation Breakdown */}
            {repeatEval && (
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-12 w-12 items-center justify-center rounded-2xl font-mono text-base font-bold tabular-nums ${
                        repeatEval.scorePercent >= 85
                          ? 'bg-[#EEF5E8] text-[#244316] border border-[#C6D9B7]'
                          : repeatEval.scorePercent >= 60
                            ? 'bg-[#FEF9EC] text-[#7A540E] border border-[#E8C97A]'
                            : 'bg-[#FEF2E8] text-[#9A3412] border border-orange-300'
                      }`}
                    >
                      {repeatEval.scorePercent}%
                    </div>
                    <div>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#1F2718]">
                        {repeatEval.summaryAr}
                      </p>
                      <p className="text-xs text-[#5A6552]">{repeatEval.summaryEn}</p>
                    </div>
                  </div>

                  {repeatEval.spokenTextAr && (
                    <div className="text-right">
                      <span className="text-[11px] text-[#6B7861]">ما التُقط · Heard:</span>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-semibold text-[#2D3B22]">
                        {repeatEval.spokenTextAr}
                      </p>
                    </div>
                  )}
                </div>

                {/* Word-by-word highlight */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#5A6552]">
                    تحليل الكلمات والأصوات · Word &amp; Sound Breakdown:
                  </p>
                  <div dir="rtl" className="flex flex-wrap gap-2">
                    {repeatEval.tokens.map((tok, idx) => (
                      <div
                        key={`${tok.targetWordAr}-${idx}`}
                        className={`rounded-xl border px-3 py-2 text-sm space-y-0.5 ${
                          tok.status === 'matched'
                            ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                            : tok.status === 'near'
                              ? 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A540E]'
                              : 'border-orange-300 bg-[#FEF2E8] text-[#9A3412]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-arabic-scheherazade text-lg font-bold">
                          {tok.status === 'matched' ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : tok.status === 'near' ? (
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span>{tok.targetWordAr}</span>
                        </div>
                        {tok.status !== 'matched' && (tok.hintAr || tok.spokenWordAr) && (
                          <p className="font-arabic-cairo text-[11px] leading-snug">
                            {tok.hintAr || `نُطقت: ${tok.spokenWordAr}`}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Item Navigation */}
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleMoveRepeat(-1)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Previous · السابق</span>
            </button>

            <button
              type="button"
              onClick={() => handleMoveRepeat(1)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B4D2B] cursor-pointer"
            >
              <span>Next Target · التالي</span>
              <ArrowRight className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* MODE 2: Smart Dictation (Word or Sentence)                           */}
      {/* =================================================================== */}
      {activeMode === 'dictation' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2E9] pb-4">
            <div>
              <h2
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-xl font-bold text-[#2D3B22]"
              >
                الإملاء الذكي
              </h2>
              <p className="text-xs text-[#5A6552] mt-0.5">
                Hear the word or sentence without seeing the text, write it in Arabic, and spot subtle sound differences.
              </p>
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] p-1">
              <button
                type="button"
                onClick={() => setDictationKind('word')}
                className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dictationKind === 'word'
                    ? 'bg-[#2D3B22] text-[#FACC15]'
                    : 'text-[#3F4A37] hover:text-[#1F2718]'
                }`}
              >
                <span className="font-arabic-cairo">كلمة · Word</span>
              </button>
              <button
                type="button"
                onClick={() => setDictationKind('sentence')}
                className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  dictationKind === 'sentence'
                    ? 'bg-[#2D3B22] text-[#FACC15]'
                    : 'text-[#3F4A37] hover:text-[#1F2718]'
                }`}
              >
                <span className="font-arabic-cairo">جملة · Sentence</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
              <span>
                {dictationKind === 'word' ? 'Word Dictation · إملاء كلمة' : 'Sentence Dictation · إملاء جملة'}
                {' · '}
                <span className="font-mono tabular-nums">
                  {(dictationIndex % Math.max(1, dictationPool.length)) + 1} / {dictationPool.length}
                </span>
              </span>
              <span className="text-[#9A6F14] font-medium">
                Hint: {activeDictation.englishHint}
              </span>
            </div>

            {/* Audio prompt without revealing text before submission */}
            <div className="rounded-2xl border border-dashed border-[#DCE5D3] bg-white p-5 text-center space-y-4">
              {!dictationReveal ? (
                <div className="space-y-1">
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#2D3B22]">
                    استمع جيداً واكتب ما تسمعه دون النظر للنص
                  </p>
                  <p className="text-xs text-[#6B7861]">
                    Target text stays hidden until you submit your spelling.
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <span className="text-[11px] font-semibold text-[#5A6552]">النص الصحيح · Reference:</span>
                  <p
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-scheherazade text-3xl sm:text-4xl font-bold text-[#1F2718]"
                  >
                    {applySmartPartialTashkeel(activeDictation.textAr)}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    playClip(
                      `dic-normal-${activeDictation.id}`,
                      activeDictation.speechTextAr || activeDictation.textAr,
                      {
                        rate: 1,
                        mode: dictationKind === 'word' ? 'word' : 'sentence',
                        vocalizedText: activeDictation.textAr,
                      }
                    )
                  }
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                    playingId === `dic-normal-${activeDictation.id}`
                      ? 'bg-[#D4A338] text-[#1F2718]'
                      : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                  }`}
                >
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">تشغيل الصوت (1x)</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    playClip(
                      `dic-slow-${activeDictation.id}`,
                      activeDictation.speechTextAr || activeDictation.textAr,
                      {
                        rate: 0.75,
                        mode: dictationKind === 'word' ? 'word' : 'sentence',
                        vocalizedText: activeDictation.textAr,
                      }
                    )
                  }
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                    playingId === `dic-slow-${activeDictation.id}`
                      ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                      : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#2D3B22]'
                  }`}
                >
                  <Ear className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">بطيء (0.75x)</span>
                </button>
              </div>
            </div>

            {/* Typed Input */}
            <div className="space-y-3">
              <label htmlFor="dictation-input" className="block text-xs font-semibold text-[#2D3B22]">
                اكتب ما سمعته بالعربية · Type what you heard in Arabic:
              </label>
              {dictationKind === 'word' ? (
                <input
                  id="dictation-input"
                  type="text"
                  dir="rtl"
                  lang="ar"
                  value={dictationInput}
                  onChange={(e) => setDictationInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCheckDictation();
                    }
                  }}
                  placeholder="اكتب الكلمة هنا..."
                  className="w-full rounded-2xl border border-[#DCE5D3] bg-white px-4 py-3.5 font-arabic-scheherazade text-2xl text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
                />
              ) : (
                <textarea
                  id="dictation-input"
                  rows={2}
                  dir="rtl"
                  lang="ar"
                  value={dictationInput}
                  onChange={(e) => setDictationInput(e.target.value)}
                  placeholder="اكتب الجملة هنا..."
                  className="w-full rounded-2xl border border-[#DCE5D3] bg-white px-4 py-3 font-arabic-scheherazade text-2xl text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setDictationReveal((v) => !v)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-medium text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                >
                  {dictationReveal ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{dictationReveal ? 'إخفاء النص' : 'إظهار النص المساعد'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCheckDictation}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">تحقّق من الإملاء · Check</span>
                </button>
              </div>
            </div>

            {/* Smart Dictation Diff Feedback */}
            {dictationResult && (
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-12 w-12 items-center justify-center rounded-2xl font-mono text-base font-bold tabular-nums ${
                        dictationResult.isExact
                          ? 'bg-[#EEF5E8] text-[#244316] border border-[#C6D9B7]'
                          : dictationResult.accuracyPercent >= 75
                            ? 'bg-[#FEF9EC] text-[#7A540E] border border-[#E8C97A]'
                            : 'bg-[#FEF2E8] text-[#9A3412] border border-orange-300'
                      }`}
                    >
                      {dictationResult.accuracyPercent}%
                    </div>
                    <div>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#1F2718]">
                        {dictationResult.summaryAr}
                      </p>
                      <p className="text-xs text-[#5A6552]">{dictationResult.summaryEn}</p>
                    </div>
                  </div>
                </div>

                {/* Letter-level diff */}
                {dictationResult.typedDiff.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] p-3.5 space-y-1.5">
                      <span className="text-[11px] font-semibold text-[#5A6552]">
                        كتابـتك (مقارنة الحروف) · Your Letters:
                      </span>
                      <div dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl leading-relaxed flex flex-wrap gap-0.5">
                        {dictationResult.typedDiff.map((item, idx) => (
                          <span
                            key={`td-${idx}`}
                            className={`rounded px-1 ${
                              item.status === 'match'
                                ? 'text-[#244316]'
                                : item.status === 'missing'
                                  ? 'bg-[#FEF9EC] text-[#9A6F14] underline decoration-dashed'
                                  : 'bg-[#FEF2E8] text-[#C2410C] font-bold'
                            }`}
                            title={
                              item.status === 'missing'
                                ? 'Missing letter'
                                : item.expectedChar
                                  ? `Expected ${item.expectedChar}`
                                  : undefined
                            }
                          >
                            {item.char === ' ' ? '\u00A0' : item.char}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] p-3.5 space-y-1.5">
                      <span className="text-[11px] font-semibold text-[#5A6552]">
                        الإملاء الصحيح · Expected Spelling:
                      </span>
                      <div dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl leading-relaxed flex flex-wrap gap-0.5">
                        {dictationResult.targetChars.map((item, idx) => (
                          <span
                            key={`tc-${idx}`}
                            className={`rounded px-1 ${
                              item.matched
                                ? 'text-[#244316]'
                                : 'bg-[#EEF5E8] text-[#2D3B22] font-bold ring-1 ring-[#D4A338]'
                            }`}
                          >
                            {item.char === ' ' ? '\u00A0' : item.char}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Detected Arabic Sound-Pair Insights */}
                {dictationResult.findings.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#2D3B22]">
                      ملاحظات الأصوات والحروف المتشابهة · Sound Contrast Notes:
                    </p>
                    <div className="space-y-2">
                      {dictationResult.findings.map((f) => (
                        <div
                          key={f.key}
                          className="rounded-xl border border-[#E8C97A] bg-[#FEF9EC] px-3.5 py-2.5 text-xs space-y-0.5"
                        >
                          <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#6E4F0E]">
                            {f.titleAr}
                          </p>
                          <p dir="rtl" lang="ar" className="font-arabic-cairo text-[#3F4A37]">
                            {f.detailAr}
                          </p>
                          <p className="text-[11px] text-[#6B7861]">
                            {f.titleEn} — {f.detailEn}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3.5 py-2.5 text-xs text-[#3F4A37]">
                  <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold text-[#2D3B22]">
                    {activeDictation.focusNoteAr}
                  </span>
                  <span className="mx-1.5 text-[#9A6F14]">·</span>
                  <span>{activeDictation.focusNoteEn}</span>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => handleNextDictation(-1)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Previous · السابق</span>
            </button>
            <button
              type="button"
              onClick={() => handleNextDictation(1)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B4D2B] cursor-pointer"
            >
              <span>Next Prompt · التالي</span>
              <ArrowRight className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* MODE 3: Sound-Alike Pairs ("المتشابهات") + "اختبرني"                 */}
      {/* =================================================================== */}
      {activeMode === 'pairs' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2E9] pb-4">
            <div>
              <h2
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-xl font-bold text-[#2D3B22]"
              >
                المتشابهات الصوتية
              </h2>
              <p className="text-xs text-[#5A6552] mt-0.5">
                Master similar-sounding Arabic word pairs, then test your ear in «اختبرني».
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {pairsSubMode === 'practice' && (
                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] p-1">
                  {(['all', 'beginner', 'intermediate', 'advanced'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setPairsLevelScope(lvl)}
                      className={`min-h-[36px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        pairsLevelScope === lvl
                          ? 'bg-white text-[#2D3B22] shadow-2xs'
                          : 'text-[#5A6552] hover:text-[#1F2718]'
                      }`}
                    >
                      <span className="font-arabic-cairo">
                        {lvl === 'all' ? 'الكل' : LEVEL_LABELS[lvl].ar}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {pairsSubMode === 'practice' ? (
                <button
                  type="button"
                  onClick={startSoundAlikeTest}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
                >
                  <Award className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">اختبرني · Test Me</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    stopArabicSpeech();
                    setPlayingId(null);
                    setPairsSubMode('practice');
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">العودة للمتشابهات · Practice Pairs</span>
                </button>
              )}
            </div>
          </div>

          {pairsSubMode === 'practice' ? (
            <div className="grid gap-4 md:grid-cols-2">
              {visiblePairs.map((pair) => (
                <article
                  key={pair.id}
                  className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-4 sm:p-5 space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                      {pair.titleAr}
                    </h3>
                    <span className="text-[11px] font-medium text-[#5A6552]">
                      {pair.titleEn}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {pair.items.map((entry) => {
                      const clipIdNormal = `pair-n-${pair.id}-${entry.id}`;
                      const clipIdSlow = `pair-s-${pair.id}-${entry.id}`;
                      return (
                        <div
                          key={entry.id}
                          className="rounded-xl border border-[#DCE5D3] bg-white p-3.5 flex flex-col justify-between gap-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <SoundCueGraphic cueKey={entry.cueKey} className="h-10 w-10 shrink-0" />
                            <span className="font-arabic-cairo text-xs font-bold text-[#9A6F14]">
                              {entry.highlightChar}
                            </span>
                          </div>

                          <div className="space-y-0.5">
                            <p
                              dir="rtl"
                              lang="ar"
                              className="font-arabic-scheherazade text-3xl font-bold text-[#1F2718] leading-tight"
                            >
                              {entry.wordAr}
                            </p>
                            <p className="font-mono text-[11px] text-[#9A6F14]">{entry.transliteration}</p>
                            <p className="text-xs font-semibold text-[#2D3B22]">{entry.meaningEn}</p>
                            <p dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] text-[#5A6552]">
                              {entry.meaningAr}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                playClip(clipIdNormal, entry.speechTextAr || entry.wordAr, {
                                  rate: 1,
                                  mode: 'word',
                                  vocalizedText: entry.wordAr,
                                })
                              }
                              className={`flex-1 inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                                playingId === clipIdNormal
                                  ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#2D3B22]'
                              }`}
                            >
                              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>1x</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                playClip(clipIdSlow, entry.speechTextAr || entry.wordAr, {
                                  rate: 0.75,
                                  mode: 'word',
                                  vocalizedText: entry.wordAr,
                                })
                              }
                              className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                                playingId === clipIdSlow
                                  ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#5A6552] hover:border-[#2D3B22] hover:text-[#2D3B22]'
                              }`}
                              title="Slow pronunciation (0.75x)"
                            >
                              <span>0.75x</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs text-[#3F4A37] leading-relaxed">
                    {pair.contrastRuleAr}
                  </p>
                </article>
              ))}
            </div>
          ) : (
            /* "اختبرني" 2-choice Audio Discrimination Mode */
            currentTestItem && (
              <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
                  <span className="font-semibold text-[#2D3B22]">
                    اختبرني · Sound Discrimination Test
                  </span>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span>
                      Question {testQuestionIdx + 1} / {testQueue.length}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-[#2D3B22]">
                      Score: {testCorrectCount}/{testAnsweredCount}
                    </span>
                  </div>
                </div>

                {/* Audio Prompt */}
                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 text-center space-y-4">
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                    استمع للكلمة ثم اختر الكلمة الصحيحة من الخيارين
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3">
                    {(() => {
                      const targetEntry = currentTestItem.pair.items[currentTestItem.targetSlot];
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              playClip(
                                `test-q-n-${testQuestionIdx}`,
                                targetEntry.speechTextAr || targetEntry.wordAr,
                                {
                                  rate: 1,
                                  mode: 'word',
                                  vocalizedText: targetEntry.wordAr,
                                }
                              )
                            }
                            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                              playingId === `test-q-n-${testQuestionIdx}`
                                ? 'bg-[#D4A338] text-[#1F2718]'
                                : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                            }`}
                          >
                            <Volume2 className="h-4 w-4" aria-hidden="true" />
                            <span className="font-arabic-cairo">اسمع الكلمة (1x)</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              playClip(
                                `test-q-s-${testQuestionIdx}`,
                                targetEntry.speechTextAr || targetEntry.wordAr,
                                {
                                  rate: 0.75,
                                  mode: 'word',
                                  vocalizedText: targetEntry.wordAr,
                                }
                              )
                            }
                            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                              playingId === `test-q-s-${testQuestionIdx}`
                                ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                                : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#2D3B22]'
                            }`}
                          >
                            <Ear className="h-4 w-4" aria-hidden="true" />
                            <span className="font-arabic-cairo">بطيء (0.75x)</span>
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Two Arabic Choices with Visual Cues */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {([0, 1] as const).map((slot) => {
                    const entry = currentTestItem.pair.items[slot];
                    const isPicked = testSelectedSlot === slot;
                    const isCorrectChoice = slot === currentTestItem.targetSlot;
                    const answered = testSelectedSlot !== null;

                    let cardStyle =
                      'border-[#DCE5D3] bg-white hover:border-[#D4A338] text-[#1F2718]';
                    if (answered) {
                      if (isCorrectChoice) {
                        cardStyle = 'border-[#3E7A25] bg-[#EEF5E8] text-[#244316] ring-2 ring-[#3E7A25]/20';
                      } else if (isPicked && !isCorrectChoice) {
                        cardStyle = 'border-[#C2410C] bg-[#FEF2E8] text-[#9A3412]';
                      } else {
                        cardStyle = 'border-[#DCE5D3] bg-white/70 text-[#5A6552] opacity-80';
                      }
                    }

                    return (
                      <button
                        key={`${entry.id}-${slot}`}
                        type="button"
                        disabled={answered}
                        onClick={() => handleSelectTestChoice(slot)}
                        className={`rounded-2xl border p-5 text-center transition-all flex flex-col items-center gap-3 cursor-pointer disabled:cursor-default ${cardStyle}`}
                      >
                        <SoundCueGraphic cueKey={entry.cueKey} className="h-12 w-12" />
                        <span
                          dir="rtl"
                          lang="ar"
                          className="font-arabic-scheherazade text-4xl font-bold leading-tight"
                        >
                          {entry.wordAr}
                        </span>
                        <span className="text-xs font-medium text-[#5A6552]">
                          {entry.meaningEn}
                        </span>
                        {answered && isCorrectChoice && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#244316]">
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            <span>الكلمة الصحيحة</span>
                          </span>
                        )}
                        {answered && isPicked && !isCorrectChoice && (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#C2410C]">
                            <XCircle className="h-4 w-4" aria-hidden="true" />
                            <span>اختيارك</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {testSelectedSlot !== null && (
                  <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#2D3B22]">
                        {testSelectedSlot === currentTestItem.targetSlot
                          ? 'إجابة صحيحة! أحسنت تمييز الصوت.'
                          : `الكلمة المنطوقة كانت «${currentTestItem.pair.items[currentTestItem.targetSlot].wordAr}».`}
                      </p>
                      <button
                        type="button"
                        onClick={handleNextTestQuestion}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer"
                      >
                        <span>
                          {testQuestionIdx + 1 >= testQueue.length
                            ? 'إنهاء الاختبار · Finish'
                            : 'السؤال التالي · Next'}
                        </span>
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs text-[#3F4A37]">
                      {currentTestItem.pair.contrastRuleAr}
                    </p>
                  </div>
                )}
              </div>
            )
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* MODE 4: Listen & Choose + Sentence Reading Evaluation                */}
      {/* =================================================================== */}
      {activeMode === 'drills' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2E9] pb-4">
            <div>
              <h2
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-xl font-bold text-[#2D3B22]"
              >
                {drillSubTab === 'listen_choose' ? 'استمع واختر' : 'تقييم قراءة الجمل'}
              </h2>
              <p className="text-xs text-[#5A6552] mt-0.5">
                {drillSubTab === 'listen_choose'
                  ? 'Listen to Arabic speech first, then pick the matching meaning or natural response.'
                  : 'Read full sentences aloud adapted to your level and review your word-level fluency score.'}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] p-1">
              <button
                type="button"
                onClick={() => setDrillSubTab('listen_choose')}
                className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  drillSubTab === 'listen_choose'
                    ? 'bg-[#2D3B22] text-[#FACC15]'
                    : 'text-[#3F4A37] hover:text-[#1F2718]'
                }`}
              >
                <span className="font-arabic-cairo">استمع واختر</span>
              </button>
              <button
                type="button"
                onClick={() => setDrillSubTab('sentence_reading')}
                className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  drillSubTab === 'sentence_reading'
                    ? 'bg-[#2D3B22] text-[#FACC15]'
                    : 'text-[#3F4A37] hover:text-[#1F2718]'
                }`}
              >
                <span className="font-arabic-cairo">تقييم قراءة الجمل</span>
              </button>
            </div>
          </div>

          {drillSubTab === 'listen_choose' ? (
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
                <span>
                  <span className="font-arabic-cairo font-semibold text-[#2D3B22]">
                    {activeLcItem.promptTypeAr}
                  </span>
                  {' · '}
                  {activeLcItem.promptTypeEn}
                </span>
                <span className="font-mono tabular-nums">
                  {(lcIndex % lcPool.length) + 1} / {lcPool.length}
                </span>
              </div>

              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 text-center space-y-4">
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      playClip(`lc-n-${activeLcItem.id}`, activeLcItem.speechTextAr || activeLcItem.audioTextAr, {
                        rate: 1,
                        mode: 'sentence',
                        vocalizedText: activeLcItem.audioTextAr,
                      })
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                      playingId === `lc-n-${activeLcItem.id}`
                        ? 'bg-[#D4A338] text-[#1F2718]'
                        : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                    }`}
                  >
                    <Volume2 className="h-4 w-4" aria-hidden="true" />
                    <span className="font-arabic-cairo">استمع للعبارة (1x)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      playClip(`lc-s-${activeLcItem.id}`, activeLcItem.speechTextAr || activeLcItem.audioTextAr, {
                        rate: 0.75,
                        mode: 'sentence',
                        vocalizedText: activeLcItem.audioTextAr,
                      })
                    }
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                      playingId === `lc-s-${activeLcItem.id}`
                        ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                        : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#2D3B22]'
                    }`}
                  >
                    <Ear className="h-4 w-4" aria-hidden="true" />
                    <span className="font-arabic-cairo">بطيء (0.75x)</span>
                  </button>
                </div>

                {(lcSelectedOpt !== null || lcRevealAudioText) ? (
                  <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl sm:text-3xl font-bold text-[#1F2718]">
                    {applySmartPartialTashkeel(activeLcItem.audioTextAr)}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => setLcRevealAudioText(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>إظهار النص المساعد · Reveal text</span>
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {activeLcItem.options.map((opt, idx) => {
                  const answered = lcSelectedOpt !== null;
                  const isSelected = lcSelectedOpt === idx;
                  const isCorrect = idx === activeLcItem.correctIndex;
                  let cls = 'border-[#DCE5D3] bg-white hover:border-[#D4A338] text-[#1F2718]';
                  if (answered) {
                    if (isCorrect) {
                      cls = 'border-[#3E7A25] bg-[#EEF5E8] text-[#244316]';
                    } else if (isSelected && !isCorrect) {
                      cls = 'border-[#C2410C] bg-[#FEF2E8] text-[#9A3412]';
                    } else {
                      cls = 'border-[#DCE5D3] bg-white/70 text-[#5A6552] opacity-80';
                    }
                  }
                  return (
                    <button
                      key={`lc-opt-${idx}`}
                      type="button"
                      disabled={answered}
                      onClick={() => setLcSelectedOpt(idx)}
                      className={`rounded-2xl border p-4 text-left transition-colors space-y-1 cursor-pointer disabled:cursor-default ${cls}`}
                    >
                      {opt.textAr && (
                        <p dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold">
                          {opt.textAr}
                        </p>
                      )}
                      <p className="text-xs sm:text-sm font-medium">{opt.textEn}</p>
                    </button>
                  );
                })}
              </div>

              {lcSelectedOpt !== null && (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-bold text-[#2D3B22]">
                      {activeLcItem.explanationAr}
                    </p>
                    <p className="text-xs text-[#5A6552]">{activeLcItem.explanationEn}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      stopArabicSpeech();
                      setPlayingId(null);
                      setLcSelectedOpt(null);
                      setLcRevealAudioText(false);
                      setLcIndex((prev) => (prev + 1) % lcPool.length);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span>Next · التالي</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* Sentence Reading Evaluation */
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
                <span>
                  Sentence Reading Fluency · قراءة الجمل —{' '}
                  <strong className="font-arabic-cairo text-[#2D3B22]">
                    {LEVEL_LABELS[practiceLevel].ar}
                  </strong>
                </span>
                <span className="font-mono tabular-nums">
                  {(srIndex % srPool.length) + 1} / {srPool.length}
                </span>
              </div>

              <div className="text-center space-y-2 py-2">
                <p
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-scheherazade text-3xl sm:text-4xl font-bold text-[#1F2718] leading-[1.9]"
                >
                  {applySmartPartialTashkeel(activeSrItem.sentenceAr)}
                </p>
                <p className="font-mono text-xs text-[#9A6F14]">{activeSrItem.transliteration}</p>
                <p className="text-sm text-[#3F4A37]">{activeSrItem.english}</p>
              </div>

              <div className="rounded-xl border border-[#E8C97A]/70 bg-[#FEF9EC] px-4 py-2.5 text-xs text-[#5E4410] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
                  {activeSrItem.rhythmTipAr}
                </span>
                <span className="text-[11px] opacity-85">{activeSrItem.rhythmTipEn}</span>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    playClip(`sr-n-${activeSrItem.id}`, activeSrItem.sentenceAr, {
                      rate: 1,
                      mode: 'sentence',
                      vocalizedText: activeSrItem.sentenceAr,
                    })
                  }
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer ${
                    playingId === `sr-n-${activeSrItem.id}`
                      ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                      : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22]'
                  }`}
                >
                  <Volume2 className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">نموذج القراءة (1x)</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    playClip(`sr-s-${activeSrItem.id}`, activeSrItem.sentenceAr, {
                      rate: 0.75,
                      mode: 'sentence',
                      vocalizedText: activeSrItem.sentenceAr,
                    })
                  }
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer ${
                    playingId === `sr-s-${activeSrItem.id}`
                      ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                      : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22]'
                  }`}
                >
                  <Ear className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">بطيء (0.75x)</span>
                </button>

                {srSpeech.isListening ? (
                  <button
                    type="button"
                    onClick={() => srSpeech.stop()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 py-2 text-xs font-bold text-white hover:bg-[#9A3412] cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span className="font-arabic-cairo">إيقاف التقييم</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      stopArabicSpeech();
                      setPlayingId(null);
                      setSrEval(null);
                      srSpeech.start();
                    }}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer"
                  >
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span className="font-arabic-cairo">اقرأ الجملة وسجّل</span>
                  </button>
                )}
              </div>

              {(!srSpeech.isSupported || srSpeech.errorMessage) && (
                <div role="alert" className="rounded-2xl border border-[#E8C97A] bg-[#FEF9EC] p-4 space-y-2.5">
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-bold text-[#6E4F0E]">
                    {srSpeech.errorMessage?.ar || 'التعرّف الصوتي غير متاح هنا — يمكنك كتابة قراءتك للتحقق.'}
                  </p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      dir="rtl"
                      lang="ar"
                      value={srManualInput}
                      onChange={(e) => setSrManualInput(e.target.value)}
                      placeholder="اكتب الجملة هنا..."
                      className="flex-1 rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-sm text-[#1F2718]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (srManualInput.trim()) {
                          setSrEval(evaluatePronunciationAttempt(activeSrItem.sentenceAr, srManualInput));
                        }
                      }}
                      className="min-h-[40px] rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      تقييم · Evaluate
                    </button>
                  </div>
                </div>
              )}

              {srEval && (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-3">
                  <div className="flex items-center gap-3">
                    <span className="rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-3 py-1.5 font-mono text-base font-bold text-[#244316] tabular-nums">
                      {srEval.scorePercent}%
                    </span>
                    <div>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#1F2718]">
                        {srEval.summaryAr}
                      </p>
                      <p className="text-xs text-[#5A6552]">{srEval.summaryEn}</p>
                    </div>
                  </div>
                  <div dir="rtl" className="flex flex-wrap gap-2">
                    {srEval.tokens.map((tok, i) => (
                      <span
                        key={`${tok.targetWordAr}-${i}`}
                        className={`rounded-lg border px-2.5 py-1 font-arabic-scheherazade text-lg font-semibold ${
                          tok.status === 'matched'
                            ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                            : tok.status === 'near'
                              ? 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A540E]'
                              : 'border-orange-300 bg-[#FEF2E8] text-[#9A3412]'
                        }`}
                      >
                        {tok.targetWordAr}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    stopArabicSpeech();
                    setPlayingId(null);
                    srSpeech.reset();
                    setSrEval(null);
                    setSrManualInput('');
                    setSrIndex((prev) => (prev + 1) % srPool.length);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B4D2B] cursor-pointer"
                >
                  <span>Next Sentence · الجملة التالية</span>
                  <ArrowRight className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* MODE 5: Free Arabic Speaking ("تكلّم / قل شيئاً")                   */}
      {/* =================================================================== */}
      {activeMode === 'free' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2E9] pb-4">
            <div>
              <h2
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-xl font-bold text-[#2D3B22]"
              >
                تكلّم / قل شيئاً
              </h2>
              <p className="text-xs text-[#5A6552] mt-0.5">
                Speak freely in Arabic about any story, news, or daily thought — get gentle, practical feedback without nitpicking.
              </p>
            </div>

            <button
              type="button"
              aria-expanded={showSpeakGuide}
              onClick={() => setShowSpeakGuide((prev) => !prev)}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                showSpeakGuide
                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                  : 'border-[#E8C97A] bg-[#FEF9EC] text-[#2D3B22] hover:border-[#D4A338]'
              }`}
            >
              <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>How to Speak</span>
              <span aria-hidden="true">·</span>
              <span dir="rtl" lang="ar" className="font-arabic-cairo">
                كيف تتحدّث؟
              </span>
            </button>
          </div>

          {showSpeakGuide && (
            <div
              role="region"
              aria-label="How to Speak interactive guide"
              className="rounded-2xl border border-[#E8C97A] bg-[#FEFBF2] p-4 sm:p-5 space-y-4 shadow-2xs"
            >
              <div className="flex items-center justify-between gap-2 border-b border-[#E8C97A]/50 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <HelpCircle className="h-4 w-4 text-[#9A6F14]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#2D3B22]">
                    How to Speak Guide
                  </h3>
                  <span aria-hidden="true" className="text-[#9A6F14]">·</span>
                  <span dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#2D3B22]">
                    دليل التحدّث السريع
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSpeakGuide(false)}
                  aria-label="Close How to Speak guide"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                {/* Starter Phrases */}
                <div className="space-y-2.5">
                  <p className="text-xs font-bold text-[#2D3B22]">
                    Starter Phrases · جمل مساعدة للبداية
                  </p>
                  <div className="space-y-2">
                    {FREE_SPEAK_STARTER_PHRASES.map((phrase) => (
                      <div
                        key={phrase.id}
                        className="rounded-xl border border-[#DCE5D3] bg-white p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p
                            dir="rtl"
                            lang="ar"
                            className="font-arabic-scheherazade text-xl font-bold text-[#1F2718] leading-snug"
                          >
                            {phrase.ar}
                          </p>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                playClip(`guide-${phrase.id}`, phrase.speechAr, {
                                  rate: 0.9,
                                  mode: 'sentence',
                                  vocalizedText: phrase.ar,
                                })
                              }
                              title="Listen to starter phrase"
                              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                                playingId === `guide-${phrase.id}`
                                  ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#2D3B22]'
                              }`}
                            >
                              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>اسمع</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFreeManualDraft((prev) =>
                                  prev.trim() ? `${prev.trim()} ${phrase.speechAr}` : phrase.speechAr
                                );
                              }}
                              title="Insert phrase into draft box"
                              className="inline-flex h-8 items-center rounded-lg border border-[#DCE5D3] bg-[#EEF2E9] px-2 text-[11px] font-semibold text-[#2D3B22] hover:bg-[#DCE5D3] cursor-pointer"
                            >
                              استخدمها
                            </button>
                          </div>
                        </div>
                        <p className="font-mono text-[11px] text-[#9A6F14]">{phrase.translit}</p>
                        <p className="text-xs text-[#5A6552]">{phrase.en}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Pronunciation & Delivery Tips */}
                <div className="space-y-2.5">
                  <p className="text-xs font-bold text-[#2D3B22]">
                    Pronunciation &amp; Delivery Tips · نصائح لنطق أوضح
                  </p>
                  <div className="space-y-2">
                    {FREE_SPEAK_TIPS.map((tip, idx) => (
                      <div
                        key={`speak-tip-${idx}`}
                        className="rounded-xl border border-[#DCE5D3] bg-white p-3 space-y-1"
                      >
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#2D3B22] font-mono text-[11px] font-bold text-[#FACC15] tabular-nums">
                            {idx + 1}
                          </span>
                          <div className="space-y-0.5">
                            <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-bold text-[#1F2718]">
                              {tip.ar}
                            </p>
                            <p className="text-[11px] text-[#5A6552]">{tip.en}</p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Optional Prompt Ideas */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-[#5A6552]">
              أفكار اختيارية للبداية · Optional prompt ideas (speak about anything you like):
            </p>
            <div className="flex flex-wrap gap-2">
              {FREE_SPEAKING_PROMPT_IDEAS.map((idea) => {
                const isSelected = selectedPromptId === idea.id;
                return (
                  <button
                    key={idea.id}
                    type="button"
                    onClick={() => setSelectedPromptId(isSelected ? null : idea.id)}
                    className={`min-h-[40px] max-w-full rounded-xl border px-3.5 py-2 text-xs transition-colors cursor-pointer flex flex-wrap items-center gap-2 ${
                      isSelected
                        ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] font-bold'
                        : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#D4A338]'
                    }`}
                  >
                    <MessageCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="font-arabic-cairo">{idea.titleAr}</span>
                    <span className={`text-[11px] ${isSelected ? 'text-[#DCE5D3]' : 'text-[#6B7861]'}`}>
                      {idea.titleEn}
                    </span>
                  </button>
                );
              })}
            </div>
            {activePromptIdea && (
              <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs text-[#9A6F14] pt-1">
                فكرة مقترحة: {activePromptIdea.hintAr}
              </p>
            )}
          </div>

          {/* Recording Stage */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
            <div className="flex flex-col items-center text-center gap-4">
              {!freeSpeech.isListening ? (
                <button
                  type="button"
                  onClick={handleStartFreeSpeaking}
                  disabled={freeEvaluating}
                  className="inline-flex min-h-[52px] items-center gap-3 rounded-2xl bg-[#2D3B22] px-7 py-3.5 text-sm font-bold text-[#FACC15] hover:bg-[#3B4D2B] disabled:opacity-60 transition-colors shadow-md cursor-pointer touch-manipulation"
                >
                  <Mic className="h-5 w-5" aria-hidden="true" />
                  <span className="font-arabic-cairo text-base">تكلّم / قل شيئاً</span>
                  <span className="text-xs font-normal text-[#DCE5D3]">Start Speaking</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2.5 text-xs font-semibold text-[#2D3B22]">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
                    <span className="font-arabic-cairo">جارٍ الاستماع لك...</span>
                    <span className="font-mono tabular-nums text-[#9A6F14]">
                      {formatTimestamp(freeSpeech.elapsedSeconds)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleFinishFreeSpeaking}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#C2410C] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#9A3412] transition-colors shadow-sm cursor-pointer touch-manipulation"
                  >
                    <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span className="font-arabic-cairo">إنهاء · Finish</span>
                  </button>
                </div>
              )}

              {/* Live Transcript Preview while recording */}
              {freeSpeech.isListening && (
                <div className="w-full max-w-2xl rounded-2xl border border-[#DCE5D3] bg-white p-4 text-right min-h-[76px]">
                  <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl text-[#1F2718] leading-relaxed">
                    {freeSpeech.combinedTranscript || 'تحدّث بطبيعتك باللغة العربية... سيظهر كلامك هنا.'}
                  </p>
                </div>
              )}
            </div>

            {/* Graceful Error / Unsupported Mic Fallback */}
            {(!freeSpeech.isSupported || freeSpeech.errorMessage || freeHintNotice) && (
              <div role="status" className="rounded-2xl border border-[#E8C97A] bg-[#FEF9EC] p-4 space-y-2 text-xs text-[#6E4F0E]">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#C2410C] mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#1F2718]">
                      {freeSpeech.errorMessage?.ar ||
                        freeHintNotice ||
                        'التعرّف الصوتي غير مدعوم في هذا المتصفح — يمكنك كتابة حديثك بالعربية أدناه للحصول على نفس التقييم اللطيف.'}
                    </p>
                    {freeSpeech.errorMessage?.en && <p>{freeSpeech.errorMessage.en}</p>}
                  </div>
                </div>
              </div>
            )}

            {/* Editable Transcript / Manual Fallback Composer */}
            {!freeSpeech.isListening && (
              <div className="space-y-2.5 pt-2 border-t border-[#EEF2E9]">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="free-speech-transcript"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2D3B22]"
                  >
                    <PenLine className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                    <span>النص الملتقط أو المسودة · Spoken Transcript (editable if needed):</span>
                  </label>
                  {(freeManualDraft || freeEvaluation) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFreeManualDraft('');
                        setFreeEvaluation(null);
                        setFreeHintNotice(null);
                        freeSpeech.reset();
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Clear · مسح</span>
                    </button>
                  )}
                </div>

                <textarea
                  id="free-speech-transcript"
                  rows={3}
                  dir="rtl"
                  lang="ar"
                  value={freeManualDraft || freeSpeech.transcript}
                  onChange={(e) => setFreeManualDraft(e.target.value)}
                  placeholder="سيظهر حديثك العربي هنا بعد التسجيل، أو يمكنك كتابته مباشرة للتقييم..."
                  className="w-full rounded-2xl border border-[#DCE5D3] bg-white px-4 py-3 font-arabic-scheherazade text-2xl leading-relaxed text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={freeEvaluating}
                    onClick={() => void runFreeEvaluation(freeManualDraft || freeSpeech.transcript)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-white hover:bg-[#3B4D2B] disabled:opacity-60 cursor-pointer"
                  >
                    {freeEvaluating ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" aria-hidden="true" />
                        <span className="font-arabic-cairo">جارٍ التقييم اللطيف...</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                        <span className="font-arabic-cairo">تقييم الحديث · Evaluate Speech</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Balanced Evaluation Output */}
          {freeEvaluation && (
            <div className="space-y-5">
              {freeEvaluation.notice && (
                <div className="rounded-xl border border-[#E8C97A] bg-[#FEF9EC] px-4 py-2.5 text-xs text-[#6E4F0E]">
                  {freeEvaluation.notice}
                </div>
              )}

              {/* Encouragement + Clarity Score */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]">
                      <span className="font-mono text-lg font-bold tabular-nums leading-none">
                        {freeEvaluation.clarityScore}%
                      </span>
                      <span className="text-[10px] font-semibold mt-0.5">وضوح</span>
                    </div>
                    <div className="space-y-1">
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                        {freeEvaluation.encouragementAr}
                      </p>
                      <p className="text-xs text-[#5A6552]">{freeEvaluation.encouragementEn}</p>
                    </div>
                  </div>
                </div>

                {/* Transcribed Speech */}
                <div className="rounded-xl border border-[#DCE5D3] bg-white p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#5A6552]">
                      كلامك بالعربية · Transcribed Speech
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        playClip('free-transcript', freeEvaluation.transcriptAr, {
                          rate: speechRate,
                          mode: 'sentence',
                          vocalizedText: freeEvaluation.transcriptAr,
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#2D3B22] hover:text-[#9A6F14] cursor-pointer"
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>استماع · Listen</span>
                    </button>
                  </div>
                  <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl leading-relaxed text-[#1F2718]">
                    {freeEvaluation.transcriptAr}
                  </p>
                </div>
              </div>

              {/* Pronunciation Check: ONLY unclear/error words */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                    ملاحظات النطق والوضوح · Pronunciation Clarity
                  </h3>
                  <span className="font-mono text-xs text-[#5A6552] tabular-nums">
                    Clarity: {freeEvaluation.clarityScore}%
                  </span>
                </div>

                {freeEvaluation.pronunciationIssues.length === 0 ? (
                  <div className="flex items-center gap-2.5 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-4 py-3 text-xs text-[#244316]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <span dir="rtl" lang="ar" className="font-arabic-cairo font-bold">
                        نطق كلماتك واضح ومفهوم جداً!
                      </span>
                      <span className="mx-1.5">·</span>
                      <span>No unclear words stood out in your speech.</span>
                    </div>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {freeEvaluation.pronunciationIssues.map((issue, idx) => (
                      <div
                        key={`p-issue-${idx}`}
                        className="rounded-xl border border-[#E8C97A] bg-[#FEF9EC] p-3.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div dir="rtl" className="flex items-center gap-2 font-arabic-scheherazade text-xl font-bold">
                            <span className="text-[#9A3412] line-through decoration-1">
                              {issue.spokenWordAr}
                            </span>
                            <span className="text-xs text-[#5A6552]">←</span>
                            <span className="text-[#2D3B22]">{issue.targetWordAr}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              playClip(`free-word-${idx}`, stripFinalIrabForSpeech(issue.targetWordAr), {
                                rate: 0.85,
                                mode: 'word',
                                vocalizedText: issue.targetWordAr,
                              })
                            }
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] cursor-pointer"
                          >
                            <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                            <span>اسمع</span>
                          </button>
                        </div>
                        <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs text-[#5E4410]">
                          {issue.noteAr}
                        </p>
                        <p className="text-[11px] text-[#6B7861]">{issue.noteEn}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Sentence Structure Check: ONLY genuinely broken/unnatural sentences */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-3">
                <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                  سلامة الجمل والتعبير · Natural Phrasing
                </h3>

                {freeEvaluation.sentenceSuggestions.length === 0 ? (
                  <div className="flex items-center gap-2.5 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-4 py-3 text-xs text-[#244316]">
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <span dir="rtl" lang="ar" className="font-arabic-cairo font-bold">
                        جملك سليمة وواضحة ومفهومة!
                      </span>
                      <span className="mx-1.5">·</span>
                      <span>Your sentence phrasing flows naturally — nothing needed fixing.</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {freeEvaluation.sentenceSuggestions.map((item, idx) => (
                      <div
                        key={`s-sug-${idx}`}
                        className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-4 space-y-2.5"
                      >
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="space-y-1">
                            <span className="text-[11px] font-medium text-[#6B7861]">
                              جملتك · Your phrasing:
                            </span>
                            <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-xl text-[#5A6552]">
                              {item.originalAr}
                            </p>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-[#2D3B22]">
                                صياغة عربية طبيعية · Natural Arabic:
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  playClip(`free-sent-${idx}`, item.naturalAlternativeAr, {
                                    rate: speechRate,
                                    mode: 'sentence',
                                    vocalizedText: item.naturalAlternativeAr,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#2D3B22] hover:text-[#9A6F14] cursor-pointer"
                              >
                                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>اسمع</span>
                              </button>
                            </div>
                            <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-xl font-bold text-[#244316]">
                              {item.naturalAlternativeAr}
                            </p>
                          </div>
                        </div>

                        <div className="border-t border-[#EEF2E9] pt-2 text-xs text-[#3F4A37] space-y-0.5">
                          <p dir="rtl" lang="ar" className="font-arabic-cairo font-semibold text-[#2D3B22]">
                            {item.explanationAr}
                          </p>
                          <p className="text-[#5A6552]">{item.explanationEn}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
