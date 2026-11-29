import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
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
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  DICTATION_ITEMS,
  DictationTargetItem,
  FREE_SPEAKING_PROMPT_IDEAS,
  LISTEN_CHOOSE_ITEMS,
  ListenChooseItem,
  REPEAT_PRACTICE_ITEMS,
  RepeatTargetItem,
  SENTENCE_READING_ITEMS,
  SentenceReadingItem,
  SOUND_ALIKE_PAIRS,
  SoundAlikePair,
} from '../data/listeningPronunciationData';
import {
  FreeSpeechEvaluation,
  Lesson,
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
  stripTashkeel,
} from '../utils/arabic';
import {
  DictationEvalResult,
  evaluateDictationInput,
  evaluatePronunciationAttempt,
  PronunciationEvalResult,
  useArabicSpeechRecognition,
} from '../utils/arabicSpeechEval';
import {
  evaluateFreeArabicSpeechClient,
  generateListeningPracticeBatchClient,
} from '../utils/geminiClient';
import {
  buildAutoDictationItemsFromSources,
  buildAutoListenChooseFromCards,
  buildAutoRepeatItemsFromSources,
  buildAutoSentenceReadingFromSources,
  extractSoundAlikePairsFromCards,
} from '../utils/listeningGenerator';
import {
  deletePronunciationRecording,
  getAllSavedRecordings,
  makeRecordingKey,
  type RecordingExerciseMode,
  type SavedPronunciationRecording,
  savePronunciationRecording,
} from '../utils/recordingStore';
import { useAudioRecorder } from '../utils/useAudioRecorder';
import { PronunciationComparePanel } from './PronunciationComparePanel';
import { SoundCueGraphic } from './SoundCueGraphic';
import {
  formatSpeedPercent,
  getSecondarySlowRate,
  normalizeSpeechRate,
  SpeechSpeedControl,
  type SpeechSpeedValue,
} from './SpeechSpeedControl';

type StudioMode = 'repeat' | 'dictation' | 'pairs' | 'drills' | 'free';

interface ListeningPronunciationViewProps {
  cards: VocabCard[];
  lessons?: Lesson[];
  selectedLevel: ProficiencyLevel;
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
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
  { id: 'drills', ar: 'الاستماع وتقييم النطق', en: 'Listen & Pronounce Check', icon: Headphones },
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
  lessons = [],
  selectedLevel,
  speechRate,
  onChangeSpeechRate,
  notesCount = 0,
  onOpenNotes,
}: ListeningPronunciationViewProps) {
  const [activeMode, setActiveMode] = useState<StudioMode>('repeat');
  const [practiceLevel, setPracticeLevel] = useState<ProficiencyLevel>(selectedLevel);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [generatingMoreFor, setGeneratingMoreFor] = useState<string | null>(null);
  const [genNotice, setGenNotice] = useState<string | null>(null);

  // Saved pronunciation recordings & A/B comparison playback
  const audioRecorder = useAudioRecorder();
  const [savedRecordings, setSavedRecordings] = useState<
    Record<string, SavedPronunciationRecording>
  >({});
  const [playingUserKey, setPlayingUserKey] = useState<string | null>(null);
  const [compareState, setCompareState] = useState<{
    key: string;
    stage: 'model' | 'user';
  } | null>(null);
  const [showSavedLibrary, setShowSavedLibrary] = useState(false);

  const userAudioRef = useRef<HTMLAudioElement | null>(null);
  const userAudioUrlRef = useRef<string | null>(null);
  const compareSessionRef = useRef<number>(0);
  const compareTimerRef = useRef<number | null>(null);
  const activeCaptureTargetRef = useRef<{
    key: string;
    mode: RecordingExerciseMode;
    itemId: string;
    textAr: string;
    english?: string;
  } | null>(null);

  const activeRate = normalizeSpeechRate(speechRate);
  const activeRateLabel = formatSpeedPercent(activeRate);
  const secondarySlowRate = getSecondarySlowRate(activeRate);
  const secondarySlowLabel = formatSpeedPercent(secondarySlowRate);

  useEffect(() => {
    setPracticeLevel(selectedLevel);
  }, [selectedLevel]);

  useEffect(() => {
    let mounted = true;
    void getAllSavedRecordings().then((rows) => {
      if (!mounted) return;
      const map: Record<string, SavedPronunciationRecording> = {};
      for (const row of rows) {
        map[row.key] = row;
      }
      setSavedRecordings(map);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const stopUserRecordingPlayback = () => {
    if (userAudioRef.current) {
      try {
        userAudioRef.current.pause();
        userAudioRef.current.onended = null;
        userAudioRef.current.onerror = null;
      } catch {
        // Ignore
      }
      userAudioRef.current = null;
    }
    if (userAudioUrlRef.current) {
      try {
        URL.revokeObjectURL(userAudioUrlRef.current);
      } catch {
        // Ignore
      }
      userAudioUrlRef.current = null;
    }
    setPlayingUserKey(null);
  };

  const stopAllAudioPlayback = () => {
    compareSessionRef.current += 1;
    if (compareTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(compareTimerRef.current);
      compareTimerRef.current = null;
    }
    setCompareState(null);
    stopUserRecordingPlayback();
    stopArabicSpeech();
    setPlayingId(null);
  };

  useEffect(() => {
    return () => {
      stopAllAudioPlayback();
    };
    // Cleanup audio playback resources on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playClip = (
    id: string,
    textAr: string,
    options?: { rate?: number; mode?: 'word' | 'example' | 'sentence'; vocalizedText?: string }
  ) => {
    setAudioNotice(null);
    if (playingId === id && !compareState) {
      stopAllAudioPlayback();
      return;
    }

    stopAllAudioPlayback();

    const mode = options?.mode ?? (textAr.trim().split(/\s+/).length <= 2 ? 'word' : 'sentence');
    const cleanSpeech =
      mode === 'word' ? stripFinalIrabForSpeech(textAr) : textAr;

    setPlayingId(id);
    speakArabic(cleanSpeech, {
      rate: options?.rate ?? activeRate,
      mode,
      vocalizedText: options?.vocalizedText ?? textAr,
      onEnd: () => setPlayingId((cur) => (cur === id ? null : cur)),
      onError: (msg) => {
        setPlayingId((cur) => (cur === id ? null : cur));
        setAudioNotice(msg);
      },
    });
  };

  const playSavedUserAudio = (recording: SavedPronunciationRecording) => {
    setAudioNotice(null);
    if (playingUserKey === recording.key && !compareState) {
      stopAllAudioPlayback();
      return;
    }

    stopAllAudioPlayback();

    try {
      const url = URL.createObjectURL(recording.blob);
      userAudioUrlRef.current = url;
      const audio = new Audio(url);
      userAudioRef.current = audio;
      setPlayingUserKey(recording.key);

      audio.onended = () => {
        stopUserRecordingPlayback();
      };
      audio.onerror = () => {
        stopUserRecordingPlayback();
        setAudioNotice('تعذّر تشغيل التسجيل المحفوظ في هذا المتصفح. يمكنك إعادة التسجيل.');
      };

      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          stopUserRecordingPlayback();
          setAudioNotice('تعذّر بدء تشغيل التسجيل الصوتي. جرّب النقر مرة أخرى.');
        });
      }
    } catch {
      stopUserRecordingPlayback();
      setAudioNotice('تعذّر تشغيل التسجيل الصوتي.');
    }
  };

  const compareRecordingWithModel = (params: {
    recording: SavedPronunciationRecording;
    modelClipId: string;
    modelTextAr: string;
    modelSpeechTextAr?: string;
    modelMode: 'word' | 'sentence';
  }) => {
    const { recording, modelClipId, modelTextAr, modelSpeechTextAr, modelMode } = params;
    setAudioNotice(null);

    if (compareState?.key === recording.key) {
      stopAllAudioPlayback();
      return;
    }

    stopAllAudioPlayback();
    const sessionId = compareSessionRef.current;
    setCompareState({ key: recording.key, stage: 'model' });
    setPlayingId(modelClipId);

    const rawText = modelSpeechTextAr || modelTextAr;
    const cleanSpeech = modelMode === 'word' ? stripFinalIrabForSpeech(rawText) : rawText;

    const launchUserStep = () => {
      if (compareSessionRef.current !== sessionId) return;
      compareTimerRef.current = window.setTimeout(() => {
        if (compareSessionRef.current !== sessionId) return;
        setCompareState({ key: recording.key, stage: 'user' });
        try {
          const url = URL.createObjectURL(recording.blob);
          userAudioUrlRef.current = url;
          const audio = new Audio(url);
          userAudioRef.current = audio;
          setPlayingUserKey(recording.key);

          audio.onended = () => {
            if (compareSessionRef.current === sessionId) {
              setCompareState(null);
            }
            stopUserRecordingPlayback();
          };
          audio.onerror = () => {
            if (compareSessionRef.current === sessionId) {
              setCompareState(null);
            }
            stopUserRecordingPlayback();
          };
          const p = audio.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {
              if (compareSessionRef.current === sessionId) {
                setCompareState(null);
              }
              stopUserRecordingPlayback();
            });
          }
        } catch {
          if (compareSessionRef.current === sessionId) {
            setCompareState(null);
          }
          stopUserRecordingPlayback();
        }
      }, 350);
    };

    speakArabic(cleanSpeech, {
      rate: activeRate,
      mode: modelMode,
      vocalizedText: modelTextAr,
      onEnd: () => {
        if (compareSessionRef.current !== sessionId) return;
        setPlayingId((cur) => (cur === modelClipId ? null : cur));
        launchUserStep();
      },
      onError: (msg) => {
        if (compareSessionRef.current !== sessionId) return;
        setPlayingId((cur) => (cur === modelClipId ? null : cur));
        setAudioNotice(msg);
        launchUserStep();
      },
    });
  };

  const persistCapturedRecording = async (
    target: {
      key: string;
      mode: RecordingExerciseMode;
      itemId: string;
      textAr: string;
      english?: string;
    },
    scorePercent?: number,
    transcriptAr?: string
  ) => {
    const audioResult = await audioRecorder.stopRecording();
    if (!audioResult) return;

    const rec: SavedPronunciationRecording = {
      key: target.key,
      mode: target.mode,
      itemId: target.itemId,
      textAr: target.textAr,
      english: target.english,
      scorePercent,
      transcriptAr,
      durationSec: audioResult.durationSec,
      mimeType: audioResult.mimeType,
      blob: audioResult.blob,
      createdAt: Date.now(),
    };
    setSavedRecordings((prev) => ({ ...prev, [rec.key]: rec }));
    await savePronunciationRecording(rec);
  };

  const handleDeleteSavedRecording = async (key: string) => {
    if (playingUserKey === key || compareState?.key === key) {
      stopAllAudioPlayback();
    }
    setSavedRecordings((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    await deletePronunciationRecording(key);
  };

  const savedRecordingsList = useMemo(
    () => Object.values(savedRecordings).sort((a, b) => b.createdAt - a.createdAt),
    [savedRecordings]
  );

  // On-demand extra generated items per mode
  const [extraRepeatItems, setExtraRepeatItems] = useState<RepeatTargetItem[]>([]);
  const [extraDictationItems, setExtraDictationItems] = useState<DictationTargetItem[]>([]);
  const [extraSoundPairs, setExtraSoundPairs] = useState<SoundAlikePair[]>([]);
  const [extraListenChooseItems, setExtraListenChooseItems] = useState<ListenChooseItem[]>([]);
  const [extraSentenceReadingItems, setExtraSentenceReadingItems] = useState<SentenceReadingItem[]>([]);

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
    const curatedKeys = new Set(curated.map((i) => stripTashkeel(i.textAr).trim()));
    const autoItems = buildAutoRepeatItemsFromSources(cards, lessons, practiceLevel, curatedKeys);
    const customExtra = extraRepeatItems.filter((item) => item.level === practiceLevel);

    const combined = [...curated, ...autoItems, ...customExtra];
    if (repeatSource === 'vocab') {
      const onlyPersonal = combined.filter((i) => i.fromUserVocab || i.sourceLabel);
      return onlyPersonal.length > 0 ? onlyPersonal : combined;
    }
    if (repeatSource === 'words') {
      const wordsOnly = combined.filter((i) => i.kind === 'word');
      return wordsOnly.length > 0 ? wordsOnly : combined;
    }
    if (repeatSource === 'sentences') {
      const sentencesOnly = combined.filter((i) => i.kind === 'sentence');
      return sentencesOnly.length > 0 ? sentencesOnly : combined;
    }
    return combined;
  }, [cards, lessons, practiceLevel, repeatSource, extraRepeatItems]);

  const activeRepeatItem = repeatPool[repeatIndex % Math.max(1, repeatPool.length)] ?? REPEAT_PRACTICE_ITEMS[0];
  const activeRepeatRecordingKey = makeRecordingKey('repeat', activeRepeatItem.id);
  const activeRepeatSavedRecording = savedRecordings[activeRepeatRecordingKey] ?? null;

  useEffect(() => {
    setRepeatIndex(0);
    setRepeatEval(null);
    setRepeatManualInput('');
    repeatSpeech.reset();
    if (activeCaptureTargetRef.current?.mode === 'repeat') {
      activeCaptureTargetRef.current = null;
      audioRecorder.abortRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceLevel, repeatSource]);

  useEffect(() => {
    const captured = repeatSpeech.transcript.trim();
    if (!repeatSpeech.isListening && activeMode === 'repeat') {
      let evalScore: number | undefined;
      if (captured) {
        const evaluated = evaluatePronunciationAttempt(activeRepeatItem.textAr, captured);
        setRepeatEval(evaluated);
        evalScore = evaluated.scorePercent;
      }

      const pendingTarget = activeCaptureTargetRef.current;
      if (pendingTarget && pendingTarget.mode === 'repeat' && audioRecorder.isRecordingAudio) {
        activeCaptureTargetRef.current = null;
        void persistCapturedRecording(pendingTarget, evalScore, captured || undefined);
      } else if (captured && activeRepeatSavedRecording && typeof evalScore === 'number') {
        // Sync updated score/transcript onto just-saved recording
        const updatedRec: SavedPronunciationRecording = {
          ...activeRepeatSavedRecording,
          scorePercent: evalScore,
          transcriptAr: captured,
        };
        setSavedRecordings((prev) => ({ ...prev, [updatedRec.key]: updatedRec }));
        void savePronunciationRecording(updatedRec);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, activeRepeatItem.textAr, repeatSpeech.isListening, repeatSpeech.transcript]);

  const handleStartRepeatRecording = () => {
    stopAllAudioPlayback();
    setRepeatEval(null);
    activeCaptureTargetRef.current = {
      key: activeRepeatRecordingKey,
      mode: 'repeat',
      itemId: activeRepeatItem.id,
      textAr: activeRepeatItem.textAr,
      english: activeRepeatItem.english,
    };
    if (repeatSpeech.isSupported) {
      repeatSpeech.start();
    }
    void audioRecorder.startRecording();
  };

  const handleStopRepeatRecording = () => {
    if (repeatSpeech.isListening) {
      repeatSpeech.stop();
    }
    const pendingTarget = activeCaptureTargetRef.current;
    if (pendingTarget && pendingTarget.mode === 'repeat') {
      activeCaptureTargetRef.current = null;
      const captured = repeatSpeech.combinedTranscript.trim();
      const score = captured
        ? evaluatePronunciationAttempt(activeRepeatItem.textAr, captured).scorePercent
        : undefined;
      void persistCapturedRecording(pendingTarget, score, captured || undefined);
    } else if (audioRecorder.isRecordingAudio) {
      void persistCapturedRecording({
        key: activeRepeatRecordingKey,
        mode: 'repeat',
        itemId: activeRepeatItem.id,
        textAr: activeRepeatItem.textAr,
        english: activeRepeatItem.english,
      });
    }
  };

  const handleMoveRepeat = (delta: number) => {
    stopAllAudioPlayback();
    repeatSpeech.reset();
    if (activeCaptureTargetRef.current?.mode === 'repeat') {
      activeCaptureTargetRef.current = null;
      audioRecorder.abortRecording();
    }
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
    const seenKeys = new Set(levelItems.map((i) => stripTashkeel(i.textAr).trim()));
    const autoItems = buildAutoDictationItemsFromSources(
      cards,
      lessons,
      practiceLevel,
      dictationKind,
      seenKeys
    );
    const extraItems = extraDictationItems.filter(
      (item) => item.level === practiceLevel && item.kind === dictationKind
    );
    const merged = [...levelItems, ...autoItems, ...extraItems];
    return merged.length > 0 ? merged : DICTATION_ITEMS.filter((i) => i.kind === dictationKind);
  }, [cards, lessons, dictationKind, practiceLevel, extraDictationItems]);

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

  const vocabExtractedPairs = useMemo(() => extractSoundAlikePairsFromCards(cards), [cards]);

  const allMergedPairs = useMemo(() => {
    const seenTitleKeys = new Set<string>();
    const merged: SoundAlikePair[] = [];
    for (const p of [...vocabExtractedPairs, ...extraSoundPairs, ...SOUND_ALIKE_PAIRS]) {
      const key = `${stripTashkeel(p.items[0].wordAr)}|${stripTashkeel(p.items[1].wordAr)}`;
      const reverseKey = `${stripTashkeel(p.items[1].wordAr)}|${stripTashkeel(p.items[0].wordAr)}`;
      if (seenTitleKeys.has(key) || seenTitleKeys.has(reverseKey)) continue;
      seenTitleKeys.add(key);
      merged.push(p);
    }
    return merged;
  }, [vocabExtractedPairs, extraSoundPairs]);

  const visiblePairs = useMemo(() => {
    if (pairsLevelScope === 'all') return allMergedPairs;
    const filtered = allMergedPairs.filter((p) => p.level === pairsLevelScope);
    return filtered.length > 0 ? filtered : allMergedPairs;
  }, [allMergedPairs, pairsLevelScope]);

  const startSoundAlikeTest = () => {
    const sourcePairs = visiblePairs.length > 0 ? visiblePairs : SOUND_ALIKE_PAIRS;
    const expanded: Array<{ pair: SoundAlikePair; targetSlot: 0 | 1 }> = [];
    sourcePairs.forEach((pair, idx) => {
      expanded.push({ pair, targetSlot: idx % 2 === 0 ? 0 : 1 });
      expanded.push({ pair, targetSlot: idx % 2 === 0 ? 1 : 0 });
    });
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
          rate: activeRate,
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
        rate: activeRate,
      });
    }
  };

  // =========================================================================
  // 4. "الاستماع وتقييم النطق" (Listen & Pronounce Check) State
  // =========================================================================
  const [drillSubTab, setDrillSubTab] = useState<'listen_choose' | 'sentence_reading'>('listen_choose');
  const [lcIndex, setLcIndex] = useState(0);
  const [lcSelectedOpt, setLcSelectedOpt] = useState<number | null>(null);
  const [lcRevealAudioText, setLcRevealAudioText] = useState(false);

  const lcPool = useMemo(() => {
    const curated = LISTEN_CHOOSE_ITEMS.filter((i) => i.level === practiceLevel);
    const seenKeys = new Set(curated.map((i) => stripTashkeel(i.audioTextAr).trim()));
    const autoVocabItems = buildAutoListenChooseFromCards(cards, practiceLevel, seenKeys);
    const extraItems = extraListenChooseItems.filter((i) => i.level === practiceLevel);
    const merged = [...curated, ...autoVocabItems, ...extraItems];
    return merged.length > 0 ? merged : LISTEN_CHOOSE_ITEMS;
  }, [cards, practiceLevel, extraListenChooseItems]);

  const activeLcItem = lcPool[lcIndex % lcPool.length] ?? LISTEN_CHOOSE_ITEMS[0];

  const [srIndex, setSrIndex] = useState(0);
  const [srEval, setSrEval] = useState<PronunciationEvalResult | null>(null);
  const [srManualInput, setSrManualInput] = useState('');
  const srSpeech = useArabicSpeechRecognition({ continuous: false });

  const srPool = useMemo(() => {
    const curated = SENTENCE_READING_ITEMS.filter((i) => i.level === practiceLevel);
    const seenKeys = new Set(curated.map((i) => stripTashkeel(i.sentenceAr).trim()));
    const autoItems = buildAutoSentenceReadingFromSources(cards, lessons, practiceLevel, seenKeys);
    const extraItems = extraSentenceReadingItems.filter((i) => i.level === practiceLevel);
    const merged = [...curated, ...autoItems, ...extraItems];
    return merged.length > 0 ? merged : SENTENCE_READING_ITEMS;
  }, [cards, lessons, practiceLevel, extraSentenceReadingItems]);

  const activeSrItem = srPool[srIndex % srPool.length] ?? SENTENCE_READING_ITEMS[0];
  const activeSrRecordingKey = makeRecordingKey('sentence_reading', activeSrItem.id);
  const activeSrSavedRecording = savedRecordings[activeSrRecordingKey] ?? null;

  useEffect(() => {
    setLcIndex(0);
    setLcSelectedOpt(null);
    setLcRevealAudioText(false);
    setSrIndex(0);
    setSrEval(null);
    setSrManualInput('');
    srSpeech.reset();
    if (activeCaptureTargetRef.current?.mode === 'sentence_reading') {
      activeCaptureTargetRef.current = null;
      audioRecorder.abortRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceLevel]);

  useEffect(() => {
    const captured = srSpeech.transcript.trim();
    if (!srSpeech.isListening && activeMode === 'drills' && drillSubTab === 'sentence_reading') {
      let evalScore: number | undefined;
      if (captured) {
        const evaluated = evaluatePronunciationAttempt(activeSrItem.sentenceAr, captured);
        setSrEval(evaluated);
        evalScore = evaluated.scorePercent;
      }

      const pendingTarget = activeCaptureTargetRef.current;
      if (
        pendingTarget &&
        pendingTarget.mode === 'sentence_reading' &&
        audioRecorder.isRecordingAudio
      ) {
        activeCaptureTargetRef.current = null;
        void persistCapturedRecording(pendingTarget, evalScore, captured || undefined);
      } else if (captured && activeSrSavedRecording && typeof evalScore === 'number') {
        const updatedRec: SavedPronunciationRecording = {
          ...activeSrSavedRecording,
          scorePercent: evalScore,
          transcriptAr: captured,
        };
        setSavedRecordings((prev) => ({ ...prev, [updatedRec.key]: updatedRec }));
        void savePronunciationRecording(updatedRec);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, activeSrItem.sentenceAr, drillSubTab, srSpeech.isListening, srSpeech.transcript]);

  const handleStartSrRecording = () => {
    stopAllAudioPlayback();
    setSrEval(null);
    activeCaptureTargetRef.current = {
      key: activeSrRecordingKey,
      mode: 'sentence_reading',
      itemId: activeSrItem.id,
      textAr: activeSrItem.sentenceAr,
      english: activeSrItem.english,
    };
    if (srSpeech.isSupported) {
      srSpeech.start();
    }
    void audioRecorder.startRecording();
  };

  const handleStopSrRecording = () => {
    if (srSpeech.isListening) {
      srSpeech.stop();
    }
    const pendingTarget = activeCaptureTargetRef.current;
    if (pendingTarget && pendingTarget.mode === 'sentence_reading') {
      activeCaptureTargetRef.current = null;
      const captured = srSpeech.combinedTranscript.trim();
      const score = captured
        ? evaluatePronunciationAttempt(activeSrItem.sentenceAr, captured).scorePercent
        : undefined;
      void persistCapturedRecording(pendingTarget, score, captured || undefined);
    } else if (audioRecorder.isRecordingAudio) {
      void persistCapturedRecording({
        key: activeSrRecordingKey,
        mode: 'sentence_reading',
        itemId: activeSrItem.id,
        textAr: activeSrItem.sentenceAr,
        english: activeSrItem.english,
      });
    }
  };

  const handleGenerateMore = async (
    targetMode: 'repeat' | 'dictation' | 'pairs' | 'listen_choose' | 'sentence_reading'
  ) => {
    if (generatingMoreFor) return;
    setGeneratingMoreFor(targetMode);
    setGenNotice(null);

    const vocabWords = cards
      .filter((c) => !c.level || c.level === practiceLevel)
      .slice(0, 12)
      .map((c) => ({
        arabic: c.wordWithTashkeel || c.word,
        english: c.englishMeaning,
      }));

    const existingTexts =
      targetMode === 'repeat'
        ? repeatPool.map((i) => i.textAr)
        : targetMode === 'dictation'
          ? dictationPool.map((i) => i.textAr)
          : targetMode === 'pairs'
            ? allMergedPairs.map((p) => `${p.items[0].wordAr} / ${p.items[1].wordAr}`)
            : targetMode === 'listen_choose'
              ? lcPool.map((i) => i.audioTextAr)
              : srPool.map((i) => i.sentenceAr);

    try {
      const batch = await generateListeningPracticeBatchClient({
        mode: targetMode,
        level: practiceLevel,
        dictationKind: targetMode === 'dictation' ? dictationKind : undefined,
        vocabWords,
        existingTexts,
      });

      if (targetMode === 'repeat') {
        const added = batch?.repeatItems ?? [];
        if (added.length > 0) {
          const jumpIndex = repeatPool.length;
          setExtraRepeatItems((prev) => [...prev, ...added]);
          setRepeatIndex(jumpIndex);
          setRepeatEval(null);
          setGenNotice(`تمت إضافة ${added.length} تمارين جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`);
          return;
        }
        // Fallback: pull remaining cards/other levels not yet in repeatPool
        const existingSet = new Set(repeatPool.map((r) => stripTashkeel(r.textAr).trim()));
        const fallbackFromCards = buildAutoRepeatItemsFromSources(
          cards,
          lessons,
          practiceLevel === 'intermediate' ? 'advanced' : 'intermediate',
          existingSet
        )
          .slice(0, 4)
          .map((item) => ({ ...item, level: practiceLevel, sourceLabel: 'تمرين إضافي · Extra Mix' }));
        if (fallbackFromCards.length > 0) {
          const jumpIndex = repeatPool.length;
          setExtraRepeatItems((prev) => [...prev, ...fallbackFromCards]);
          setRepeatIndex(jumpIndex);
          setGenNotice(`تمت إضافة ${fallbackFromCards.length} تمارين من مفرداتك ودروسك.`);
        } else {
          setGenNotice('استخدم مفردات إضافية من الدروس أو أعد المحاولة بعد قليل لتوليد المزيد.');
        }
      } else if (targetMode === 'dictation') {
        const added = batch?.dictationItems ?? [];
        if (added.length > 0) {
          const jumpIndex = dictationPool.length;
          setExtraDictationItems((prev) => [...prev, ...added]);
          setDictationIndex(jumpIndex);
          setDictationInput('');
          setDictationReveal(false);
          setDictationResult(null);
          setGenNotice(`تمت إضافة ${added.length} جمل/كلمات إملاء لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`);
          return;
        }
        const existingSet = new Set(dictationPool.map((d) => stripTashkeel(d.textAr).trim()));
        const fallbackExtra = buildAutoDictationItemsFromSources(
          cards,
          lessons,
          practiceLevel === 'intermediate' ? 'advanced' : 'intermediate',
          dictationKind,
          existingSet
        )
          .slice(0, 4)
          .map((item) => ({ ...item, level: practiceLevel, sourceLabel: 'تمرين إضافي · Extra Mix' }));
        if (fallbackExtra.length > 0) {
          const jumpIndex = dictationPool.length;
          setExtraDictationItems((prev) => [...prev, ...fallbackExtra]);
          setDictationIndex(jumpIndex);
          setDictationInput('');
          setDictationReveal(false);
          setDictationResult(null);
          setGenNotice(`تمت إضافة ${fallbackExtra.length} تمارين إملاء من بطاقاتك ودروسك.`);
        } else {
          setGenNotice('الذكاء الاصطناعي في استراحة مؤقتة — يمكنك التنقل بين بطاقاتك ودروسك الحالية.');
        }
      } else if (targetMode === 'pairs') {
        const added = batch?.soundPairs ?? [];
        if (added.length > 0) {
          setExtraSoundPairs((prev) => [...added, ...prev]);
          setGenNotice(`تمت إضافة ${added.length} أزواج متشابهة جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`);
        } else {
          setGenNotice('يمكنك إضافة كلمات متشابهة إلى بطاقاتك لتظهر تلقائياً هنا، أو أعد المحاولة بعد قليل.');
        }
      } else if (targetMode === 'listen_choose') {
        const added = batch?.listenChooseItems ?? [];
        if (added.length > 0) {
          const jumpIndex = lcPool.length;
          setExtraListenChooseItems((prev) => [...prev, ...added]);
          setLcIndex(jumpIndex);
          setLcSelectedOpt(null);
          setLcRevealAudioText(false);
          setGenNotice(`تمت إضافة ${added.length} أسئلة استماع جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`);
          return;
        }
        const existingSet = new Set(lcPool.map((i) => stripTashkeel(i.audioTextAr).trim()));
        const fallbackLc = buildAutoListenChooseFromCards(
          cards,
          practiceLevel,
          existingSet
        ).slice(0, 4);
        if (fallbackLc.length > 0) {
          const jumpIndex = lcPool.length;
          setExtraListenChooseItems((prev) => [...prev, ...fallbackLc]);
          setLcIndex(jumpIndex);
          setLcSelectedOpt(null);
          setGenNotice(`تمت إضافة ${fallbackLc.length} أسئلة من بطاقات مفرداتك.`);
        } else {
          setGenNotice('تم استعراض جميع العناصر المتاحة حالياً — أعد المحاولة بعد قليل لتوليد المزيد.');
        }
      } else if (targetMode === 'sentence_reading') {
        const added = batch?.sentenceReadingItems ?? [];
        if (added.length > 0) {
          const jumpIndex = srPool.length;
          setExtraSentenceReadingItems((prev) => [...prev, ...added]);
          setSrIndex(jumpIndex);
          setSrEval(null);
          setSrManualInput('');
          setGenNotice(`تمت إضافة ${added.length} جمل قراءة جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`);
          return;
        }
        const existingSet = new Set(srPool.map((i) => stripTashkeel(i.sentenceAr).trim()));
        const fallbackSr = buildAutoSentenceReadingFromSources(
          cards,
          lessons,
          practiceLevel === 'intermediate' ? 'advanced' : 'intermediate',
          existingSet
        )
          .slice(0, 4)
          .map((i) => ({ ...i, level: practiceLevel }));
        if (fallbackSr.length > 0) {
          const jumpIndex = srPool.length;
          setExtraSentenceReadingItems((prev) => [...prev, ...fallbackSr]);
          setSrIndex(jumpIndex);
          setSrEval(null);
          setGenNotice(`تمت إضافة ${fallbackSr.length} جمل إضافية من الدروس والمفردات.`);
        } else {
          setGenNotice('الخدمة مشغولة مؤقتاً — يمكنك قراءة الجمل المتوفرة أو التبديل بين المستويات.');
        }
      }
    } finally {
      setGeneratingMoreFor(null);
    }
  };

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

  const activePromptIdea =
    FREE_SPEAKING_PROMPT_IDEAS.find((p) => p.id === selectedPromptId) ?? null;
  const freeTargetId = selectedPromptId || 'general';
  const freeRecordingKey = makeRecordingKey('free', freeTargetId);
  const activeFreeSavedRecording = savedRecordings[freeRecordingKey] ?? null;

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
      const existingFree = savedRecordings[freeRecordingKey];
      if (existingFree) {
        const updatedFree: SavedPronunciationRecording = {
          ...existingFree,
          textAr:
            result.sentenceSuggestions[0]?.naturalAlternativeAr ||
            result.transcriptAr ||
            existingFree.textAr,
          scorePercent: result.clarityScore,
          transcriptAr: result.transcriptAr,
        };
        setSavedRecordings((prev) => ({ ...prev, [updatedFree.key]: updatedFree }));
        void savePronunciationRecording(updatedFree);
      }
    } finally {
      setFreeEvaluating(false);
    }
  };

  useEffect(() => {
    if (!freeSpeech.isListening && waitingToEvaluateRef.current) {
      waitingToEvaluateRef.current = false;
      const finalSpoken = (freeSpeech.combinedTranscript || freeManualDraft).trim();
      const pendingTarget = activeCaptureTargetRef.current;
      if (pendingTarget && pendingTarget.mode === 'free' && audioRecorder.isRecordingAudio) {
        activeCaptureTargetRef.current = null;
        void persistCapturedRecording(pendingTarget, undefined, finalSpoken || undefined);
      }
      if (finalSpoken) {
        setFreeManualDraft(finalSpoken);
        void runFreeEvaluation(finalSpoken);
      } else if (!audioRecorder.isRecordingAudio) {
        setFreeHintNotice('لم يتم التقاط كلام كافٍ. يمكنك إعادة المحاولة أو كتابة ما تريد قوله أدناه.');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freeSpeech.isListening]);

  const handleStartFreeSpeaking = () => {
    stopAllAudioPlayback();
    setFreeEvaluation(null);
    setFreeHintNotice(null);
    setFreeManualDraft('');
    waitingToEvaluateRef.current = false;
    activeCaptureTargetRef.current = {
      key: freeRecordingKey,
      mode: 'free',
      itemId: freeTargetId,
      textAr: activePromptIdea?.titleAr || 'تحدّث بحرية بالعربية',
      english: activePromptIdea?.titleEn || 'Free Arabic Speaking',
    };
    if (freeSpeech.isSupported) {
      freeSpeech.start();
    }
    void audioRecorder.startRecording();
  };

  const handleFinishFreeSpeaking = () => {
    const snapshot = (freeSpeech.combinedTranscript || freeManualDraft).trim();
    if (freeSpeech.isListening) {
      waitingToEvaluateRef.current = true;
      freeSpeech.stop();
    } else if (audioRecorder.isRecordingAudio) {
      const pendingTarget = activeCaptureTargetRef.current;
      activeCaptureTargetRef.current = null;
      if (pendingTarget) {
        void persistCapturedRecording(pendingTarget, undefined, snapshot || undefined);
      }
    }
    if (snapshot) {
      setFreeManualDraft(snapshot);
    }
  };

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
                  onClick={() => {
                    setPracticeLevel(lvl);
                    setGenNotice(null);
                  }}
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

            {onChangeSpeechRate && (
              <SpeechSpeedControl
                rate={activeRate}
                onChange={onChangeSpeechRate}
                variant="dark"
              />
            )}

            {savedRecordingsList.length > 0 && (
              <button
                type="button"
                aria-expanded={showSavedLibrary}
                onClick={() => setShowSavedLibrary((prev) => !prev)}
                className={`inline-flex min-h-[44px] sm:min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                  showSavedLibrary
                    ? 'border-[#FACC15] bg-[#FACC15] text-[#1F2718] font-bold'
                    : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                }`}
                title="Replay & compare your saved pronunciation recordings"
              >
                <Mic className={`h-3.5 w-3.5 ${showSavedLibrary ? 'text-[#1F2718]' : 'text-[#FACC15]'}`} aria-hidden="true" />
                <span className="font-arabic-cairo">تسجيلاتي</span>
                <span className="font-mono text-[11px] font-bold tabular-nums">
                  ({savedRecordingsList.length})
                </span>
                {showSavedLibrary ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}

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

      {genNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#C6D9B7] bg-[#EEF5E8] px-4 py-2.5 text-xs text-[#244316]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 shrink-0 text-[#2D3B22]" aria-hidden="true" />
            <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
              {genNotice}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setGenNotice(null)}
            aria-label="Dismiss notice"
            className="rounded p-1 hover:bg-white/60 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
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
                  stopAllAudioPlayback();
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

      {/* Expandable Saved Pronunciations Library (for replaying & comparing any saved recording) */}
      {showSavedLibrary && savedRecordingsList.length > 0 && (
        <section
          aria-label="Saved pronunciation recordings"
          className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2E9] pb-3">
            <div>
              <h2 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                تسجيلاتي المحفوظة ومقارنتها بالنموذج
              </h2>
              <p className="text-xs text-[#5A6552]">
                Replay any saved recording or compare it back-to-back against the AI-generated model.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSavedLibrary(false)}
              aria-label="Close saved recordings panel"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE5D3] text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="divide-y divide-[#EEF2E9]">
            {savedRecordingsList.map((rec) => {
              const modeLabel =
                rec.mode === 'repeat'
                  ? 'التكرار'
                  : rec.mode === 'sentence_reading'
                    ? 'قراءة الجمل'
                    : 'تحدث حر';
              const modelClipId = `lib-model-${rec.key}`;
              const isPlayingMine = playingUserKey === rec.key && compareState?.key !== rec.key;
              const isPlayingModel = playingId === modelClipId && compareState?.key !== rec.key;
              const isComparing = compareState?.key === rec.key;
              const audioMode =
                rec.mode === 'repeat' && rec.textAr.trim().split(/\s+/).length <= 2
                  ? 'word'
                  : 'sentence';

              return (
                <div
                  key={rec.key}
                  className="py-3.5 first:pt-1 last:pb-1 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5A6552]">
                      <span className="font-arabic-cairo font-bold text-[#2D3B22]">{modeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatTimestamp(rec.durationSec)}</span>
                      {typeof rec.scorePercent === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-bold text-[#244316] tabular-nums">
                            {rec.scorePercent}%
                          </span>
                        </>
                      )}
                      {rec.english && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-xs">{rec.english}</span>
                        </>
                      )}
                    </div>
                    <p
                      dir="rtl"
                      lang="ar"
                      className="font-arabic-scheherazade text-2xl font-bold text-[#1F2718] leading-snug"
                    >
                      {applySmartPartialTashkeel(rec.textAr)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => playSavedUserAudio(rec)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isPlayingMine
                          ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                          : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#2D3B22]'
                      }`}
                    >
                      {isPlayingMine ? (
                        <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                      ) : (
                        <Mic className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                      )}
                      <span className="font-arabic-cairo">
                        {isPlayingMine ? 'إيقاف' : 'تسجيلي'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        playClip(modelClipId, rec.textAr, {
                          rate: activeRate,
                          mode: audioMode,
                          vocalizedText: rec.textAr,
                        })
                      }
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isPlayingModel
                          ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                          : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22]'
                      }`}
                    >
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">النموذج ({activeRateLabel})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        compareRecordingWithModel({
                          recording: rec,
                          modelClipId,
                          modelTextAr: rec.textAr,
                          modelMode: audioMode,
                        })
                      }
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isComparing
                          ? 'bg-[#C2410C] text-white'
                          : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                      }`}
                    >
                      {isComparing ? (
                        <>
                          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span className="font-arabic-cairo">
                            {compareState?.stage === 'model' ? 'النموذج...' : 'تسجيلك...'}
                          </span>
                        </>
                      ) : (
                        <>
                          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span className="font-arabic-cairo">مقارنة</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleDeleteSavedRecording(rec.key)}
                      aria-label="Delete recording"
                      title="Delete recording"
                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#DCE5D3] bg-white text-[#5A6552] hover:border-orange-300 hover:bg-[#FEF2E8] hover:text-[#9A3412] transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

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

              <button
                type="button"
                disabled={generatingMoreFor === 'repeat'}
                onClick={() => void handleGenerateMore('repeat')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D4A338] bg-[#FEF9EC] px-3 py-1.5 text-xs font-bold text-[#2D3B22] hover:bg-[#FBF3DC] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Generate more level-appropriate words and sentences"
              >
                {generatingMoreFor === 'repeat' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span className="font-arabic-cairo">توليد المزيد</span>
              </button>
            </div>
          </div>

          {/* Prompt Card */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-arabic-cairo font-semibold text-[#2D3B22]">
                  {activeRepeatItem.kind === 'word' ? 'كلمة مستهدفة' : 'جملة مستهدفة'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {(repeatIndex % Math.max(1, repeatPool.length)) + 1} / {repeatPool.length}
                </span>
                {(activeRepeatItem.sourceLabel || activeRepeatItem.fromUserVocab) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="rounded-md border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[11px] text-[#7A540E] font-semibold">
                      {activeRepeatItem.sourceLabel || 'Saved Vocab'}
                    </span>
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
                    rate: activeRate,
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
                <span className="font-arabic-cairo">استماع ({activeRateLabel})</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  playClip(`rep-slow-${activeRepeatItem.id}`, activeRepeatItem.speechTextAr || activeRepeatItem.textAr, {
                    rate: secondarySlowRate,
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
                <span className="font-arabic-cairo">أبطأ ({secondarySlowLabel})</span>
              </button>

              {repeatSpeech.isListening || audioRecorder.isRecordingAudio ? (
                <button
                  type="button"
                  onClick={handleStopRepeatRecording}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 py-2 text-xs font-bold text-white hover:bg-[#9A3412] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation shadow-sm"
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span className="font-arabic-cairo">إيقاف التسجيل</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartRepeatRecording}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation shadow-sm"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">سجّل نطقك · Record</span>
                </button>
              )}

              {activeRepeatSavedRecording && !(repeatSpeech.isListening || audioRecorder.isRecordingAudio) && (
                <button
                  type="button"
                  onClick={() => playSavedUserAudio(activeRepeatSavedRecording)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                    playingUserKey === activeRepeatRecordingKey && !compareState
                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                      : 'border-[#2D3B22]/35 bg-white text-[#2D3B22] hover:border-[#2D3B22]'
                  }`}
                >
                  {playingUserKey === activeRepeatRecordingKey && !compareState ? (
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5 fill-current text-[#D4A338]" aria-hidden="true" />
                  )}
                  <span className="font-arabic-cairo">
                    {playingUserKey === activeRepeatRecordingKey && !compareState
                      ? 'إيقاف تسجيلي'
                      : 'تشغيل تسجيلي · Replay'}
                  </span>
                </button>
              )}
            </div>

            {/* Live Recording Status */}
            {(repeatSpeech.isListening || audioRecorder.isRecordingAudio) && (
              <div className="rounded-xl border border-[#2D3B22]/25 bg-white px-4 py-3 text-center space-y-1">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#2D3B22]">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
                  <span>
                    {repeatSpeech.isListening
                      ? 'Listening & recording... تحدّث الآن بوضوح'
                      : `Recording your voice (${formatTimestamp(audioRecorder.recordingSeconds)})... تحدّث الآن`}
                  </span>
                </div>
                {repeatSpeech.combinedTranscript && (
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-base text-[#1F2718]">
                    {repeatSpeech.combinedTranscript}
                  </p>
                )}
              </div>
            )}

            {/* Speech Recognition Unavailable / Denied Guidance + Manual Fallback */}
            {(!repeatSpeech.isSupported || repeatSpeech.errorMessage || audioRecorder.recorderError) && (
              <div
                role="alert"
                className="rounded-2xl border border-[#E8C97A] bg-[#FEF9EC] p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5 text-xs text-[#6E4F0E]">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#C2410C] mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#1F2718]">
                      {repeatSpeech.errorMessage?.ar ||
                        audioRecorder.recorderError ||
                        (audioRecorder.isAudioRecordingSupported
                          ? 'التعرّف الصوتي النصي غير متاح هنا، لكن يمكنك تسجيل صوتك والاستماع إليه ومقارنته بالنموذج.'
                          : 'التعرّف الصوتي التلقائي غير متاح في هذا المتصفح حالياً.')}
                    </p>
                    <p>
                      {repeatSpeech.errorMessage?.en ||
                        audioRecorder.recorderError ||
                        (audioRecorder.isAudioRecordingSupported
                          ? 'Automatic speech-to-text is unavailable in this browser, but audio recording & AI model comparison still work above.'
                          : 'Automatic speech recognition is unavailable in this browser. Use Chrome, Edge, or Safari with microphone access allowed, or test below.')}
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

            {/* Replay My Recording & Side-by-Side Comparison with AI Model */}
            {activeRepeatSavedRecording && !(repeatSpeech.isListening || audioRecorder.isRecordingAudio) && (
              <PronunciationComparePanel
                recording={activeRepeatSavedRecording}
                activeRateLabel={activeRateLabel}
                isPlayingModel={
                  playingId === `rep-normal-${activeRepeatItem.id}` &&
                  compareState?.key !== activeRepeatRecordingKey
                }
                isPlayingUserRecording={
                  playingUserKey === activeRepeatRecordingKey &&
                  compareState?.key !== activeRepeatRecordingKey
                }
                compareStage={
                  compareState?.key === activeRepeatRecordingKey ? compareState.stage : 'idle'
                }
                onPlayModel={() =>
                  playClip(
                    `rep-normal-${activeRepeatItem.id}`,
                    activeRepeatItem.speechTextAr || activeRepeatItem.textAr,
                    {
                      rate: activeRate,
                      mode: activeRepeatItem.kind === 'word' ? 'word' : 'sentence',
                      vocalizedText: activeRepeatItem.textAr,
                    }
                  )
                }
                onPlayUserRecording={() => playSavedUserAudio(activeRepeatSavedRecording)}
                onCompareBoth={() =>
                  compareRecordingWithModel({
                    recording: activeRepeatSavedRecording,
                    modelClipId: `rep-normal-${activeRepeatItem.id}`,
                    modelTextAr: activeRepeatItem.textAr,
                    modelSpeechTextAr: activeRepeatItem.speechTextAr,
                    modelMode: activeRepeatItem.kind === 'word' ? 'word' : 'sentence',
                  })
                }
                onStopAll={stopAllAudioPlayback}
                onDeleteRecording={() => void handleDeleteSavedRecording(activeRepeatRecordingKey)}
              />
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

            <div className="flex flex-wrap items-center gap-2">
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

              <button
                type="button"
                disabled={generatingMoreFor === 'dictation'}
                onClick={() => void handleGenerateMore('dictation')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D4A338] bg-[#FEF9EC] px-3 py-1.5 text-xs font-bold text-[#2D3B22] hover:bg-[#FBF3DC] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Generate more dictation prompts for this level"
              >
                {generatingMoreFor === 'dictation' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span className="font-arabic-cairo">توليد المزيد</span>
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  {dictationKind === 'word' ? 'Word Dictation · إملاء كلمة' : 'Sentence Dictation · إملاء جملة'}
                  {' · '}
                  <span className="font-mono tabular-nums">
                    {(dictationIndex % Math.max(1, dictationPool.length)) + 1} / {dictationPool.length}
                  </span>
                </span>
                {(activeDictation.sourceLabel || activeDictation.fromUserVocab) && (
                  <span className="rounded-md border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-semibold text-[#7A540E]">
                    {activeDictation.sourceLabel || 'من مفرداتك'}
                  </span>
                )}
              </div>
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
                        rate: activeRate,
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
                  <span className="font-arabic-cairo">تشغيل الصوت ({activeRateLabel})</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    playClip(
                      `dic-slow-${activeDictation.id}`,
                      activeDictation.speechTextAr || activeDictation.textAr,
                      {
                        rate: secondarySlowRate,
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
                  <span className="font-arabic-cairo">أبطأ ({secondarySlowLabel})</span>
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
                <>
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

                  <button
                    type="button"
                    disabled={generatingMoreFor === 'pairs'}
                    onClick={() => void handleGenerateMore('pairs')}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#D4A338] bg-[#FEF9EC] px-3.5 py-2 text-xs font-bold text-[#2D3B22] hover:bg-[#FBF3DC] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    title="Generate more similar-sounding word pairs"
                  >
                    {generatingMoreFor === 'pairs' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                    )}
                    <span className="font-arabic-cairo">توليد المزيد</span>
                  </button>
                </>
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

          {pairsSubMode === 'practice' && vocabExtractedPairs.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E8C97A] bg-[#FEF9EC] px-4 py-2.5 text-xs text-[#6E4F0E]">
              <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
                تم استخراج <strong className="font-mono">{vocabExtractedPairs.length}</strong>{' '}
                {vocabExtractedPairs.length === 1 ? 'زوج متشابه' : 'أزواج متشابهة'} تلقائياً من بطاقات مفرداتك المحفوظة!
              </span>
              <span className="text-[11px] font-medium text-[#9A6F14]">
                Auto-fed from your Flashcards + Curated Minimal Pairs
              </span>
            </div>
          )}

          {pairsSubMode === 'practice' ? (
            <div className="grid gap-4 md:grid-cols-2">
              {visiblePairs.map((pair) => (
                <article
                  key={pair.id}
                  className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-4 sm:p-5 space-y-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                        {pair.titleAr}
                      </h3>
                      {(pair.fromUserVocab || pair.sourceLabel) && (
                        <span className="rounded-md border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[10px] font-bold text-[#7A540E] whitespace-nowrap">
                          {pair.sourceLabel || 'من بطاقاتك'}
                        </span>
                      )}
                    </div>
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
                                  rate: activeRate,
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
                              <span>{activeRateLabel}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                playClip(clipIdSlow, entry.speechTextAr || entry.wordAr, {
                                  rate: secondarySlowRate,
                                  mode: 'word',
                                  vocalizedText: entry.wordAr,
                                })
                              }
                              className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                                playingId === clipIdSlow
                                  ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#5A6552] hover:border-[#2D3B22] hover:text-[#2D3B22]'
                              }`}
                              title={`Slower comparison (${secondarySlowLabel})`}
                            >
                              <span>{secondarySlowLabel}</span>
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
                                  rate: activeRate,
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
                            <span className="font-arabic-cairo">اسمع الكلمة ({activeRateLabel})</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              playClip(
                                `test-q-s-${testQuestionIdx}`,
                                targetEntry.speechTextAr || targetEntry.wordAr,
                                {
                                  rate: secondarySlowRate,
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
                            <span className="font-arabic-cairo">أبطأ ({secondarySlowLabel})</span>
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
      {/* MODE 4: الاستماع وتقييم النطق (Listen & Pronounce Check)            */}
      {/* =================================================================== */}
      {activeMode === 'drills' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2E9] pb-4">
            <div>
              <div className="flex flex-wrap items-baseline gap-2">
                <h2
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-xl font-bold text-[#2D3B22]"
                >
                  الاستماع وتقييم النطق
                </h2>
                <span className="text-xs font-semibold text-[#9A6F14]">
                  · Listen &amp; Pronounce Check
                </span>
              </div>
              <p className="text-xs text-[#5A6552] mt-0.5">
                {drillSubTab === 'listen_choose'
                  ? 'Listen to Arabic speech first, then pick the matching meaning or natural response.'
                  : 'Read full sentences aloud adapted to your level and review your word-level fluency score.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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

              <button
                type="button"
                disabled={
                  generatingMoreFor ===
                  (drillSubTab === 'listen_choose' ? 'listen_choose' : 'sentence_reading')
                }
                onClick={() =>
                  void handleGenerateMore(
                    drillSubTab === 'listen_choose' ? 'listen_choose' : 'sentence_reading'
                  )
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D4A338] bg-[#FEF9EC] px-3 py-1.5 text-xs font-bold text-[#2D3B22] hover:bg-[#FBF3DC] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Generate more tailored drills for this level"
              >
                {generatingMoreFor ===
                (drillSubTab === 'listen_choose' ? 'listen_choose' : 'sentence_reading') ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span className="font-arabic-cairo">توليد المزيد</span>
              </button>
            </div>
          </div>

          {drillSubTab === 'listen_choose' ? (
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-arabic-cairo font-semibold text-[#2D3B22]">
                    {activeLcItem.promptTypeAr}
                  </span>
                  <span>· {activeLcItem.promptTypeEn}</span>
                  {(activeLcItem.sourceLabel || activeLcItem.fromUserVocab) && (
                    <span className="rounded-md border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-semibold text-[#7A540E]">
                      {activeLcItem.sourceLabel || 'من بطاقاتك'}
                    </span>
                  )}
                </div>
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
                        rate: activeRate,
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
                    <span className="font-arabic-cairo">استمع للعبارة ({activeRateLabel})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      playClip(`lc-s-${activeLcItem.id}`, activeLcItem.speechTextAr || activeLcItem.audioTextAr, {
                        rate: secondarySlowRate,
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
                    <span className="font-arabic-cairo">أبطأ ({secondarySlowLabel})</span>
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
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    Sentence Reading Fluency · قراءة الجمل —{' '}
                    <strong className="font-arabic-cairo text-[#2D3B22]">
                      {LEVEL_LABELS[practiceLevel].ar}
                    </strong>
                  </span>
                  {(activeSrItem.sourceLabel || activeSrItem.fromUserVocab) && (
                    <span className="rounded-md border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-semibold text-[#7A540E]">
                      {activeSrItem.sourceLabel || 'من مفرداتك'}
                    </span>
                  )}
                </div>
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
                      rate: activeRate,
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
                  <span className="font-arabic-cairo">نموذج القراءة ({activeRateLabel})</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    playClip(`sr-s-${activeSrItem.id}`, activeSrItem.sentenceAr, {
                      rate: secondarySlowRate,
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
                  <span className="font-arabic-cairo">أبطأ ({secondarySlowLabel})</span>
                </button>

                {srSpeech.isListening || audioRecorder.isRecordingAudio ? (
                  <button
                    type="button"
                    onClick={handleStopSrRecording}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 py-2 text-xs font-bold text-white hover:bg-[#9A3412] cursor-pointer"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span className="font-arabic-cairo">إيقاف التقييم</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartSrRecording}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer"
                  >
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span className="font-arabic-cairo">اقرأ الجملة وسجّل</span>
                  </button>
                )}

                {activeSrSavedRecording && !(srSpeech.isListening || audioRecorder.isRecordingAudio) && (
                  <button
                    type="button"
                    onClick={() => playSavedUserAudio(activeSrSavedRecording)}
                    className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
                      playingUserKey === activeSrRecordingKey && !compareState
                        ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                        : 'border-[#2D3B22]/35 bg-white text-[#2D3B22] hover:border-[#2D3B22]'
                    }`}
                  >
                    {playingUserKey === activeSrRecordingKey && !compareState ? (
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current text-[#D4A338]" aria-hidden="true" />
                    )}
                    <span className="font-arabic-cairo">
                      {playingUserKey === activeSrRecordingKey && !compareState
                        ? 'إيقاف تسجيلي'
                        : 'تشغيل تسجيلي · Replay'}
                    </span>
                  </button>
                )}
              </div>

              {(srSpeech.isListening || audioRecorder.isRecordingAudio) && (
                <div className="rounded-xl border border-[#2D3B22]/25 bg-white px-4 py-3 text-center space-y-1">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#2D3B22]">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
                    <span>
                      {srSpeech.isListening
                        ? 'Listening & recording... اقرأ الجملة الآن بوضوح'
                        : `Recording your reading (${formatTimestamp(audioRecorder.recordingSeconds)})...`}
                    </span>
                  </div>
                  {srSpeech.combinedTranscript && (
                    <p dir="rtl" lang="ar" className="font-arabic-cairo text-base text-[#1F2718]">
                      {srSpeech.combinedTranscript}
                    </p>
                  )}
                </div>
              )}

              {(!srSpeech.isSupported || srSpeech.errorMessage) && (
                <div role="alert" className="rounded-2xl border border-[#E8C97A] bg-[#FEF9EC] p-4 space-y-2.5">
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-bold text-[#6E4F0E]">
                    {srSpeech.errorMessage?.ar || 'التعرّف الصوتي غير متاح هنا — يمكنك تسجيل صوتك للمقارنة أو كتابة قراءتك للتحقق.'}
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

              {activeSrSavedRecording && !(srSpeech.isListening || audioRecorder.isRecordingAudio) && (
                <PronunciationComparePanel
                  recording={activeSrSavedRecording}
                  activeRateLabel={activeRateLabel}
                  isPlayingModel={
                    playingId === `sr-n-${activeSrItem.id}` &&
                    compareState?.key !== activeSrRecordingKey
                  }
                  isPlayingUserRecording={
                    playingUserKey === activeSrRecordingKey &&
                    compareState?.key !== activeSrRecordingKey
                  }
                  compareStage={
                    compareState?.key === activeSrRecordingKey ? compareState.stage : 'idle'
                  }
                  onPlayModel={() =>
                    playClip(`sr-n-${activeSrItem.id}`, activeSrItem.sentenceAr, {
                      rate: activeRate,
                      mode: 'sentence',
                      vocalizedText: activeSrItem.sentenceAr,
                    })
                  }
                  onPlayUserRecording={() => playSavedUserAudio(activeSrSavedRecording)}
                  onCompareBoth={() =>
                    compareRecordingWithModel({
                      recording: activeSrSavedRecording,
                      modelClipId: `sr-n-${activeSrItem.id}`,
                      modelTextAr: activeSrItem.sentenceAr,
                      modelMode: 'sentence',
                    })
                  }
                  onStopAll={stopAllAudioPlayback}
                  onDeleteRecording={() => void handleDeleteSavedRecording(activeSrRecordingKey)}
                />
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    stopAllAudioPlayback();
                    srSpeech.reset();
                    if (activeCaptureTargetRef.current?.mode === 'sentence_reading') {
                      activeCaptureTargetRef.current = null;
                      audioRecorder.abortRecording();
                    }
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
                                  rate: activeRate,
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
              {!(freeSpeech.isListening || audioRecorder.isRecordingAudio) ? (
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
                      {formatTimestamp(
                        freeSpeech.isListening
                          ? freeSpeech.elapsedSeconds
                          : audioRecorder.recordingSeconds
                      )}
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
              {(freeSpeech.isListening || audioRecorder.isRecordingAudio) && (
                <div className="w-full max-w-2xl rounded-2xl border border-[#DCE5D3] bg-white p-4 text-right min-h-[76px]">
                  <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl text-[#1F2718] leading-relaxed">
                    {freeSpeech.combinedTranscript || 'تحدّث بطبيعتك باللغة العربية... سيظهر كلامك هنا ويتم تسجيل صوتك للمقارنة.'}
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
                        'التعرّف الصوتي غير مدعوم في هذا المتصفح — يمكنك تسجيل صوتك للمقارنة أو كتابة حديثك بالعربية أدناه للحصول على نفس التقييم اللطيف.'}
                    </p>
                    {freeSpeech.errorMessage?.en && <p>{freeSpeech.errorMessage.en}</p>}
                  </div>
                </div>
              </div>
            )}

            {/* Editable Transcript / Manual Fallback Composer */}
            {!(freeSpeech.isListening || audioRecorder.isRecordingAudio) && (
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

            {activeFreeSavedRecording && !(freeSpeech.isListening || audioRecorder.isRecordingAudio) && (
              <PronunciationComparePanel
                recording={activeFreeSavedRecording}
                activeRateLabel={activeRateLabel}
                isPlayingModel={
                  playingId === `free-model-${freeTargetId}` &&
                  compareState?.key !== freeRecordingKey
                }
                isPlayingUserRecording={
                  playingUserKey === freeRecordingKey &&
                  compareState?.key !== freeRecordingKey
                }
                compareStage={
                  compareState?.key === freeRecordingKey ? compareState.stage : 'idle'
                }
                onPlayModel={() => {
                  const modelText =
                    freeEvaluation?.sentenceSuggestions[0]?.naturalAlternativeAr ||
                    freeEvaluation?.transcriptAr ||
                    freeManualDraft ||
                    activeFreeSavedRecording.textAr;
                  playClip(`free-model-${freeTargetId}`, modelText, {
                    rate: activeRate,
                    mode: 'sentence',
                    vocalizedText: modelText,
                  });
                }}
                onPlayUserRecording={() => playSavedUserAudio(activeFreeSavedRecording)}
                onCompareBoth={() => {
                  const modelText =
                    freeEvaluation?.sentenceSuggestions[0]?.naturalAlternativeAr ||
                    freeEvaluation?.transcriptAr ||
                    freeManualDraft ||
                    activeFreeSavedRecording.textAr;
                  compareRecordingWithModel({
                    recording: activeFreeSavedRecording,
                    modelClipId: `free-model-${freeTargetId}`,
                    modelTextAr: modelText,
                    modelMode: 'sentence',
                  });
                }}
                onStopAll={stopAllAudioPlayback}
                onDeleteRecording={() => void handleDeleteSavedRecording(freeRecordingKey)}
              />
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
                                  rate: Math.min(activeRate, 0.85),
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
