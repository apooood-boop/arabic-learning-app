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
  Coins,
  Compass,
  Ear,
  Eye,
  EyeOff,
  Gauge,
  Headphones,
  HelpCircle,
  Loader2,
  Lock,
  MessageCircle,
  Mic,
  Music2,
  PenLine,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Sparkles,
  Square,
  TextQuote,
  Trash2,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  REWARD_AUDIO_AUTO_LOOP_ID,
  REWARD_AUDIO_CALM_CHIME_ID,
  REWARD_AUDIO_DICTATION_SENTENCE_ID,
  REWARD_AUDIO_DRILL_SENTENCES_ID,
  REWARD_AUDIO_EXTRA_PACK_ID,
  REWARD_AUDIO_GEN_MORE_SENTENCES_ID,
  REWARD_AUDIO_NATURAL_PHRASING_ID,
  REWARD_AUDIO_PAIRS_TEST_ME_ID,
  REWARD_AUDIO_REPEAT_SENTENCES_ID,
  REWARD_AUDIO_SENTENCE_EVAL_ID,
  REWARD_AUDIO_SLOW_PHRASE_ID,
  REWARD_AUDIO_SLOW_SPEED_ID,
  REWARDS_SHOP_CATALOG,
} from '../data/rewardsCatalog';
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
  RewardShopItem,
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
import { beginAudioSession, endAudioSession } from '../utils/audioManager';
import { playCorrectSfx, playWrongSfx } from '../utils/uiSounds';
import {
  DictationEvalResult,
  evaluateDictationInput,
  evaluatePronunciationAttempt,
  LISTENING_LEVEL_EVAL_RUBRIC,
  PronunciationEvalResult,
  useArabicSpeechRecognition,
} from '../utils/arabicSpeechEval';
import {
  evaluateFreeArabicSpeechClient,
  generateListeningPracticeBatchClient,
  transcribeArabicAudioClient,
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
import { AudioWaveform } from './AudioWaveform';
import { PronunciationComparePanel } from './PronunciationComparePanel';
import { SoundCueGraphic } from './SoundCueGraphic';
import {
  formatSpeedPercent,
  getDefaultSpeechRateForLevel,
  normalizeSpeechRate,
  SpeechSpeedControl,
  type SpeechSpeedValue,
} from './SpeechSpeedControl';
import {
  isItemInKeySet,
  normalizeListeningSessionKey,
  pickDiverseSessionItem,
} from '../utils/listeningSession';
import {
  ListeningSubState,
  sanitizeListeningSubState,
} from '../utils/navigationState';

type StudioMode = 'repeat' | 'dictation' | 'pairs' | 'drills' | 'free';

function isSameListeningSubState(
  a: Required<ListeningSubState>,
  b: Required<ListeningSubState>
): boolean {
  return (
    a.activeMode === b.activeMode &&
    a.drillSubTab === b.drillSubTab &&
    a.repeatSource === b.repeatSource &&
    a.dictationKind === b.dictationKind &&
    a.pairsLevelScope === b.pairsLevelScope &&
    a.practiceLevel === b.practiceLevel
  );
}

function getLocalDayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getStudioItemPrice(itemId: string, fallback: number): number {
  return REWARDS_SHOP_CATALOG.find((item) => item.id === itemId)?.price ?? fallback;
}

interface ListeningPronunciationViewProps {
  cards: VocabCard[];
  lessons?: Lesson[];
  selectedLevel: ProficiencyLevel;
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  persistedState?: Partial<ListeningSubState>;
  onPersistedStateChange?: (next: ListeningSubState) => void;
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
  onAwardAudioPoints?: (params: {
    attemptKey: string;
    labelAr: string;
    labelEn: string;
    scorePercent?: number;
  }) => number;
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
  { id: 'free', ar: 'تكلم / قل شيئاً', en: 'Free Arabic Speaking', icon: MessageCircle },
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
  persistedState,
  onPersistedStateChange,
  notesCount: _notesCount = 0,
  onOpenNotes: _onOpenNotes,
  ownedRewardIds = [],
  onUnlockFeatureInPlace,
  onOpenDailyMissions,
  onAwardAudioPoints,
}: ListeningPronunciationViewProps) {
  const initialOwnedSet = new Set(ownedRewardIds);
  const resolveValidListeningState = (
    raw?: Partial<ListeningSubState>
  ): Required<ListeningSubState> => {
    const clean = sanitizeListeningSubState(raw).state;
    return {
      activeMode: clean.activeMode,
      drillSubTab:
        clean.drillSubTab === 'sentence_reading' && !initialOwnedSet.has(REWARD_AUDIO_SENTENCE_EVAL_ID)
          ? 'listen_choose'
          : clean.drillSubTab,
      repeatSource:
        clean.repeatSource === 'sentences' && !initialOwnedSet.has(REWARD_AUDIO_REPEAT_SENTENCES_ID)
          ? 'words'
          : clean.repeatSource,
      dictationKind:
        clean.dictationKind === 'sentence' && !initialOwnedSet.has(REWARD_AUDIO_DICTATION_SENTENCE_ID)
          ? 'word'
          : clean.dictationKind,
      pairsLevelScope: clean.pairsLevelScope,
      practiceLevel: clean.practiceLevel ?? selectedLevel,
    };
  };

  const initialListeningRef = useRef<Required<ListeningSubState> | null>(null);
  if (initialListeningRef.current === null) {
    initialListeningRef.current = resolveValidListeningState(persistedState);
  }

  const [activeMode, setActiveMode] = useState<StudioMode>(initialListeningRef.current.activeMode);
  const [practiceLevel, setPracticeLevel] = useState<ProficiencyLevel>(
    initialListeningRef.current.practiceLevel
  );
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [generatingMoreFor, setGeneratingMoreFor] = useState<string | null>(null);
  const [genNotice, setGenNotice] = useState<string | null>(null);
  const [autoLoopEnabled, setAutoLoopEnabled] = useState(false);
  const [slowPhraseEnabled, setSlowPhraseEnabled] = useState(false);
  const [calmChimeEnabled, setCalmChimeEnabled] = useState(true);
  const studioUnlockNoticeRef = useRef<HTMLDivElement>(null);
  const [studioUnlockNotice, setStudioUnlockNotice] = useState<{
    ok: boolean;
    text: string;
    missingPoints?: number;
  } | null>(null);
  const [audioPointsBadge, setAudioPointsBadge] = useState<{
    points: number;
    labelEn: string;
  } | null>(null);

  const ownedRewardSet = useMemo(() => new Set(ownedRewardIds), [ownedRewardIds]);
  const hasNaturalPhrasing = ownedRewardSet.has(REWARD_AUDIO_NATURAL_PHRASING_ID);
  const hasSlowSpeed = ownedRewardSet.has(REWARD_AUDIO_SLOW_SPEED_ID);
  const hasAutoLoop = ownedRewardSet.has(REWARD_AUDIO_AUTO_LOOP_ID);
  const hasExtraPack = ownedRewardSet.has(REWARD_AUDIO_EXTRA_PACK_ID);
  const hasSlowPhrase = ownedRewardSet.has(REWARD_AUDIO_SLOW_PHRASE_ID);
  const hasCalmChime = ownedRewardSet.has(REWARD_AUDIO_CALM_CHIME_ID);
  const hasDrillSentences = ownedRewardSet.has(REWARD_AUDIO_DRILL_SENTENCES_ID);
  const hasSentenceEval = ownedRewardSet.has(REWARD_AUDIO_SENTENCE_EVAL_ID);
  const hasPairsTestMe = ownedRewardSet.has(REWARD_AUDIO_PAIRS_TEST_ME_ID);
  const hasDictationSentence = ownedRewardSet.has(REWARD_AUDIO_DICTATION_SENTENCE_ID);
  const hasGenMoreSentences = ownedRewardSet.has(REWARD_AUDIO_GEN_MORE_SENTENCES_ID);
  const hasRepeatSentences = ownedRewardSet.has(REWARD_AUDIO_REPEAT_SENTENCES_ID);

  const naturalPhrasingPrice = getStudioItemPrice(REWARD_AUDIO_NATURAL_PHRASING_ID, 90);
  const slowSpeedPrice = getStudioItemPrice(REWARD_AUDIO_SLOW_SPEED_ID, 70);
  const autoLoopPrice = getStudioItemPrice(REWARD_AUDIO_AUTO_LOOP_ID, 60);
  const extraPackPrice = getStudioItemPrice(REWARD_AUDIO_EXTRA_PACK_ID, 85);
  const slowPhrasePrice = getStudioItemPrice(REWARD_AUDIO_SLOW_PHRASE_ID, 90);
  const calmChimePrice = getStudioItemPrice(REWARD_AUDIO_CALM_CHIME_ID, 75);
  const drillSentencesPrice = getStudioItemPrice(REWARD_AUDIO_DRILL_SENTENCES_ID, 35);
  const sentenceEvalPrice = getStudioItemPrice(REWARD_AUDIO_SENTENCE_EVAL_ID, 45);
  const pairsTestMePrice = getStudioItemPrice(REWARD_AUDIO_PAIRS_TEST_ME_ID, 30);
  const dictationSentencePrice = getStudioItemPrice(REWARD_AUDIO_DICTATION_SENTENCE_ID, 35);
  const genMoreSentencesPrice = getStudioItemPrice(REWARD_AUDIO_GEN_MORE_SENTENCES_ID, 30);
  const repeatSentencesPrice = getStudioItemPrice(REWARD_AUDIO_REPEAT_SENTENCES_ID, 40);

  const playCalmChime = () => {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const playTone = (freq: number, startOffset: number, duration: number, peakGain: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };
      playTone(523.25, 0, 0.35, 0.08);
      playTone(659.25, 0.11, 0.45, 0.07);
      window.setTimeout(() => {
        void ctx.close().catch(() => {});
      }, 900);
    } catch {
      // Ignore Web Audio failures gracefully
    }
  };

  const handleAttemptUnlock = (itemId: string, onUnlocked?: () => void) => {
    if (!onUnlockFeatureInPlace) return;
    const res = onUnlockFeatureInPlace(itemId);
    if (res.ok) {
      setStudioUnlockNotice({
        ok: true,
        text:
          res.message ||
          `تم فتح "${res.item?.titleAr ?? ''}" وتفعيله! · Unlocked ${res.item?.titleEn ?? ''}`,
      });
      onUnlocked?.();
    } else {
      const missing = Math.max(1, res.missingPoints ?? 1);
      setStudioUnlockNotice({
        ok: false,
        missingPoints: missing,
        text: `You need ${missing} more points — تحتاج ${missing} نقطة إضافية لفتح هذه الميزة.`,
      });
      window.setTimeout(() => {
        studioUnlockNoticeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 40);
    }
  };

  const awardStudioPracticePoints = (params: {
    attemptKey: string;
    labelAr: string;
    labelEn: string;
    scorePercent?: number;
  }) => {
    if (
      hasCalmChime &&
      calmChimeEnabled &&
      (params.scorePercent === undefined || params.scorePercent >= 70)
    ) {
      playCalmChime();
    }
    if (!onAwardAudioPoints) return;
    const pts = onAwardAudioPoints(params);
    if (pts > 0) {
      setAudioPointsBadge({ points: pts, labelEn: params.labelEn });
    }
  };

  useEffect(() => {
    if (!audioPointsBadge) return;
    const timer = window.setTimeout(() => setAudioPointsBadge(null), 3200);
    return () => window.clearTimeout(timer);
  }, [audioPointsBadge]);

  useEffect(() => {
    if (!hasAutoLoop && autoLoopEnabled) {
      setAutoLoopEnabled(false);
    }
    if (!hasSlowPhrase && slowPhraseEnabled) {
      setSlowPhraseEnabled(false);
    }
  }, [hasAutoLoop, autoLoopEnabled, hasSlowPhrase, slowPhraseEnabled]);

  useEffect(() => {
    if (!hasSentenceEval) {
      setDrillSubTab((prev) => (prev === 'sentence_reading' ? 'listen_choose' : prev));
    }
    if (!hasRepeatSentences) {
      setRepeatSource((prev) => (prev === 'sentences' ? 'words' : prev));
    }
    if (!hasDictationSentence) {
      setDictationKind((prev) => (prev === 'sentence' ? 'word' : prev));
    }
    if (!hasDrillSentences) {
      setLcKind((prev) => (prev === 'sentences' ? 'words' : prev));
    }
  }, [hasSentenceEval, hasRepeatSentences, hasDictationSentence, hasDrillSentences]);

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

  const [localFallbackRate, setLocalFallbackRate] = useState<SpeechSpeedValue>(() =>
    normalizeSpeechRate(speechRate)
  );
  useEffect(() => {
    setLocalFallbackRate(normalizeSpeechRate(speechRate));
  }, [speechRate]);

  const savedRecordingsRef = useRef<Record<string, SavedPronunciationRecording>>({});
  const userAudioRef = useRef<HTMLAudioElement | null>(null);
  const userAudioUrlRef = useRef<string | null>(null);
  const compareSessionRef = useRef<number>(0);
  const compareTimerRef = useRef<number | null>(null);
  const loopSessionRef = useRef<number>(0);
  const loopTimerRef = useRef<number | null>(null);
  const prevSelectedLevelPropRef = useRef<ProficiencyLevel>(selectedLevel);
  const lastEmittedSubStateRef = useRef<Required<ListeningSubState>>(initialListeningRef.current);
  const activeCaptureTargetRef = useRef<{
    key: string;
    mode: RecordingExerciseMode;
    itemId: string;
    textAr: string;
    english?: string;
  } | null>(null);

  const rawActiveRate = onChangeSpeechRate
    ? normalizeSpeechRate(speechRate)
    : localFallbackRate;
  const activeRate: SpeechSpeedValue =
    !hasSlowSpeed && rawActiveRate <= 0.75 ? 0.8 : rawActiveRate;
  const activeRateLabel = formatSpeedPercent(activeRate);

  const handleStudioSpeedChange = (nextRate: SpeechSpeedValue) => {
    const normalized = normalizeSpeechRate(nextRate);
    if (normalized === 0.75 && !hasSlowSpeed) {
      handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () => {
        setLocalFallbackRate(0.75);
        onChangeSpeechRate?.(0.75);
      });
      return;
    }
    setLocalFallbackRate(normalized);
    onChangeSpeechRate?.(normalized);
  };

  useEffect(() => {
    if (prevSelectedLevelPropRef.current !== selectedLevel) {
      prevSelectedLevelPropRef.current = selectedLevel;
      setPracticeLevel(selectedLevel);
    }
  }, [selectedLevel]);

  useEffect(() => {
    savedRecordingsRef.current = savedRecordings;
  }, [savedRecordings]);

  useEffect(() => {
    let mounted = true;
    void getAllSavedRecordings().then((rows) => {
      if (!mounted) return;
      const map: Record<string, SavedPronunciationRecording> = {};
      for (const row of rows) {
        map[row.key] = row;
      }
      savedRecordingsRef.current = map;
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
    loopSessionRef.current += 1;
    if (compareTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(compareTimerRef.current);
      compareTimerRef.current = null;
    }
    if (loopTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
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

  const splitArabicIntoSlowPhrases = (text: string): string[] => {
    const clauses = text
      .split(/[،؛.!؟]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const chunks: string[] = [];
    for (const clause of clauses) {
      const words = clause.split(/\s+/).filter(Boolean);
      if (words.length <= 3) {
        chunks.push(words.join(' '));
      } else {
        for (let i = 0; i < words.length; i += 2) {
          const slice = words.slice(i, i + 2);
          if (slice.length === 1 && chunks.length > 0) {
            chunks[chunks.length - 1] = `${chunks[chunks.length - 1]} ${slice[0]}`;
          } else {
            chunks.push(slice.join(' '));
          }
        }
      }
    }
    return chunks.length > 1 ? chunks : [text];
  };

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

    const requestedRate = options?.rate ?? activeRate;
    const resolvedRate = !hasSlowSpeed && requestedRate <= 0.75 ? 0.8 : requestedRate;
    const sessionToken = loopSessionRef.current;

    const usePhraseBreakdown =
      hasSlowPhrase &&
      slowPhraseEnabled &&
      mode !== 'word' &&
      cleanSpeech.trim().split(/\s+/).length >= 3;

    const phraseChunks = usePhraseBreakdown ? splitArabicIntoSlowPhrases(cleanSpeech) : [cleanSpeech];
    const effectiveRate = usePhraseBreakdown ? Math.min(resolvedRate, 0.8) : resolvedRate;

    const launchPhraseChunk = (chunkIdx: number, remainingLoops: number) => {
      if (loopSessionRef.current !== sessionToken) return;
      const chunkText = phraseChunks[chunkIdx] || cleanSpeech;
      setPlayingId(id);
      speakArabic(chunkText, {
        rate: effectiveRate,
        level: practiceLevel,
        mode: usePhraseBreakdown ? 'example' : mode,
        vocalizedText: usePhraseBreakdown ? chunkText : (options?.vocalizedText ?? textAr),
        naturalPace: !usePhraseBreakdown && practiceLevel === 'advanced',
        onEnd: () => {
          if (loopSessionRef.current !== sessionToken) return;
          if (chunkIdx + 1 < phraseChunks.length) {
            loopTimerRef.current = window.setTimeout(() => {
              launchPhraseChunk(chunkIdx + 1, remainingLoops);
            }, 380);
            return;
          }
          if (hasAutoLoop && autoLoopEnabled && remainingLoops > 0) {
            loopTimerRef.current = window.setTimeout(() => {
              launchPhraseChunk(0, remainingLoops - 1);
            }, 450);
            return;
          }
          setPlayingId((cur) => (cur === id ? null : cur));
        },
        onError: (msg) => {
          setPlayingId((cur) => (cur === id ? null : cur));
          setAudioNotice(msg);
        },
      });
    };

    launchPhraseChunk(0, hasAutoLoop && autoLoopEnabled ? 3 : 0);
  };

  const playSavedUserAudio = (recording: SavedPronunciationRecording) => {
    setAudioNotice(null);
    if (playingUserKey === recording.key && !compareState) {
      stopAllAudioPlayback();
      return;
    }

    stopAllAudioPlayback();

    let sessionToken = 0;
    try {
      sessionToken = beginAudioSession('user-recording', stopUserRecordingPlayback);
      const url = URL.createObjectURL(recording.blob);
      userAudioUrlRef.current = url;
      const audio = new Audio(url);
      userAudioRef.current = audio;
      setPlayingUserKey(recording.key);

      audio.onended = () => {
        endAudioSession(sessionToken);
        stopUserRecordingPlayback();
      };
      audio.onerror = () => {
        endAudioSession(sessionToken);
        stopUserRecordingPlayback();
        setAudioNotice('تعذّر تشغيل التسجيل المحفوظ في هذا المتصفح. يمكنك إعادة التسجيل.');
      };

      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          endAudioSession(sessionToken);
          stopUserRecordingPlayback();
          setAudioNotice('تعذّر بدء تشغيل التسجيل الصوتي. جرّب النقر مرة أخرى.');
        });
      }
    } catch {
      endAudioSession(sessionToken);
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
        let sessionToken = 0;
        try {
          sessionToken = beginAudioSession('user-recording', () => {
            if (compareSessionRef.current === sessionId) {
              setCompareState(null);
            }
            stopUserRecordingPlayback();
          });
          const url = URL.createObjectURL(recording.blob);
          userAudioUrlRef.current = url;
          const audio = new Audio(url);
          userAudioRef.current = audio;
          setPlayingUserKey(recording.key);

          audio.onended = () => {
            endAudioSession(sessionToken);
            if (compareSessionRef.current === sessionId) {
              setCompareState(null);
            }
            stopUserRecordingPlayback();
          };
          audio.onerror = () => {
            endAudioSession(sessionToken);
            if (compareSessionRef.current === sessionId) {
              setCompareState(null);
            }
            stopUserRecordingPlayback();
          };
          const p = audio.play();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {
              endAudioSession(sessionToken);
              if (compareSessionRef.current === sessionId) {
                setCompareState(null);
              }
              stopUserRecordingPlayback();
            });
          }
        } catch {
          endAudioSession(sessionToken);
          if (compareSessionRef.current === sessionId) {
            setCompareState(null);
          }
          stopUserRecordingPlayback();
        }
      }, 350);
    };

    speakArabic(cleanSpeech, {
      rate: activeRate,
      level: practiceLevel,
      mode: modelMode,
      vocalizedText: modelTextAr,
      naturalPace: practiceLevel === 'advanced',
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
  ): Promise<SavedPronunciationRecording | null> => {
    const audioResult = await audioRecorder.stopRecording();
    if (!audioResult) return null;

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
    savedRecordingsRef.current = { ...savedRecordingsRef.current, [rec.key]: rec };
    setSavedRecordings((prev) => ({ ...prev, [rec.key]: rec }));
    await savePronunciationRecording(rec);
    return rec;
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
  // Session Mastery (>80% exclusion), Practiced History & <=80% Retry Tracking
  // =========================================================================
  const [pronMasteredKeys, setPronMasteredKeys] = useState<Set<string>>(() => new Set());
  const [pronPracticedKeys, setPronPracticedKeys] = useState<Set<string>>(() => new Set());
  const [pronRetryScores, setPronRetryScores] = useState<Record<string, number>>({});
  const pronMasteredRef = useRef<Set<string>>(new Set());
  const pronPracticedRef = useRef<Set<string>>(new Set());
  const pronRetryRef = useRef<Record<string, number>>({});

  const [dictMasteredKeys, setDictMasteredKeys] = useState<Set<string>>(() => new Set());
  const [dictPracticedKeys, setDictPracticedKeys] = useState<Set<string>>(() => new Set());
  const [dictRetryScores, setDictRetryScores] = useState<Record<string, number>>({});
  const dictMasteredRef = useRef<Set<string>>(new Set());
  const dictPracticedRef = useRef<Set<string>>(new Set());
  const dictRetryRef = useRef<Record<string, number>>({});

  const [lcMasteredKeys, setLcMasteredKeys] = useState<Set<string>>(() => new Set());
  const [lcPracticedKeys, setLcPracticedKeys] = useState<Set<string>>(() => new Set());
  const [lcRetryScores, setLcRetryScores] = useState<Record<string, number>>({});
  const lcMasteredRef = useRef<Set<string>>(new Set());
  const lcPracticedRef = useRef<Set<string>>(new Set());
  const lcRetryRef = useRef<Record<string, number>>({});

  const autoReplenishAttemptedRef = useRef<Set<string>>(new Set());

  const recordPronunciationOutcome = (id: string, textAr: string, scorePercent: number) => {
    const norm = normalizeListeningSessionKey(textAr);
    const nextPracticed = new Set(pronPracticedRef.current);
    nextPracticed.add(id);
    if (norm) nextPracticed.add(norm);
    pronPracticedRef.current = nextPracticed;
    setPronPracticedKeys(nextPracticed);

    if (scorePercent > 80) {
      const nextMastered = new Set(pronMasteredRef.current);
      nextMastered.add(id);
      if (norm) nextMastered.add(norm);
      pronMasteredRef.current = nextMastered;
      setPronMasteredKeys(nextMastered);

      if (id in pronRetryRef.current || (norm && norm in pronRetryRef.current)) {
        const nextRetry = { ...pronRetryRef.current };
        delete nextRetry[id];
        if (norm) delete nextRetry[norm];
        pronRetryRef.current = nextRetry;
        setPronRetryScores(nextRetry);
      }
    } else {
      const alreadyMastered =
        pronMasteredRef.current.has(id) || (norm ? pronMasteredRef.current.has(norm) : false);
      if (!alreadyMastered) {
        const nextRetry = {
          ...pronRetryRef.current,
          [id]: scorePercent,
          ...(norm ? { [norm]: scorePercent } : {}),
        };
        pronRetryRef.current = nextRetry;
        setPronRetryScores(nextRetry);
      }
    }
  };

  const markPronunciationPracticed = (id: string, textAr: string) => {
    const norm = normalizeListeningSessionKey(textAr);
    if (pronPracticedRef.current.has(id) && (!norm || pronPracticedRef.current.has(norm))) {
      return;
    }
    const nextPracticed = new Set(pronPracticedRef.current);
    nextPracticed.add(id);
    if (norm) nextPracticed.add(norm);
    pronPracticedRef.current = nextPracticed;
    setPronPracticedKeys(nextPracticed);
  };

  const recordDictationOutcome = (id: string, textAr: string, accuracyPercent: number) => {
    const norm = normalizeListeningSessionKey(textAr);
    const nextPracticed = new Set(dictPracticedRef.current);
    nextPracticed.add(id);
    if (norm) nextPracticed.add(norm);
    dictPracticedRef.current = nextPracticed;
    setDictPracticedKeys(nextPracticed);

    if (accuracyPercent > 80) {
      const nextMastered = new Set(dictMasteredRef.current);
      nextMastered.add(id);
      if (norm) nextMastered.add(norm);
      dictMasteredRef.current = nextMastered;
      setDictMasteredKeys(nextMastered);

      if (id in dictRetryRef.current || (norm && norm in dictRetryRef.current)) {
        const nextRetry = { ...dictRetryRef.current };
        delete nextRetry[id];
        if (norm) delete nextRetry[norm];
        dictRetryRef.current = nextRetry;
        setDictRetryScores(nextRetry);
      }
    } else {
      const nextRetry = {
        ...dictRetryRef.current,
        [id]: accuracyPercent,
        ...(norm ? { [norm]: accuracyPercent } : {}),
      };
      dictRetryRef.current = nextRetry;
      setDictRetryScores(nextRetry);
    }
  };

  const markDictationPracticed = (id: string, textAr: string) => {
    const norm = normalizeListeningSessionKey(textAr);
    const nextPracticed = new Set(dictPracticedRef.current);
    nextPracticed.add(id);
    if (norm) nextPracticed.add(norm);
    dictPracticedRef.current = nextPracticed;
    setDictPracticedKeys(nextPracticed);
  };

  const recordLcOutcome = (id: string, textAr: string, isCorrect: boolean) => {
    const norm = normalizeListeningSessionKey(textAr);
    const nextPracticed = new Set(lcPracticedRef.current);
    nextPracticed.add(id);
    if (norm) nextPracticed.add(norm);
    lcPracticedRef.current = nextPracticed;
    setLcPracticedKeys(nextPracticed);

    if (isCorrect) {
      const nextMastered = new Set(lcMasteredRef.current);
      nextMastered.add(id);
      if (norm) nextMastered.add(norm);
      lcMasteredRef.current = nextMastered;
      setLcMasteredKeys(nextMastered);

      if (id in lcRetryRef.current || (norm && norm in lcRetryRef.current)) {
        const nextRetry = { ...lcRetryRef.current };
        delete nextRetry[id];
        if (norm) delete nextRetry[norm];
        lcRetryRef.current = nextRetry;
        setLcRetryScores(nextRetry);
      }
    } else {
      const nextRetry = {
        ...lcRetryRef.current,
        [id]: 0,
        ...(norm ? { [norm]: 0 } : {}),
      };
      lcRetryRef.current = nextRetry;
      setLcRetryScores(nextRetry);
    }
  };

  const markLcPracticed = (id: string, textAr: string) => {
    const norm = normalizeListeningSessionKey(textAr);
    const nextPracticed = new Set(lcPracticedRef.current);
    nextPracticed.add(id);
    if (norm) nextPracticed.add(norm);
    lcPracticedRef.current = nextPracticed;
    setLcPracticedKeys(nextPracticed);
  };

  // =========================================================================
  // 1. Repeat & Pronunciation Evaluation State
  // =========================================================================
  const [repeatSource, setRepeatSource] = useState<'all' | 'words' | 'sentences' | 'vocab'>(
    initialListeningRef.current.repeatSource
  );
  const [activeRepeatId, setActiveRepeatId] = useState<string | null>(null);
  const [repeatHistory, setRepeatHistory] = useState<string[]>([]);
  const [repeatCompletedView, setRepeatCompletedView] = useState(false);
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
      const personalCards = combined.filter((i) => i.fromUserVocab);
      if (personalCards.length > 0) return personalCards;
      const withSource = combined.filter((i) => i.sourceLabel);
      return withSource.length > 0 ? withSource : combined;
    }
    if (repeatSource === 'words') {
      const wordsOnly = combined.filter((i) => i.kind === 'word');
      return wordsOnly.length > 0 ? wordsOnly : combined;
    }
    if (repeatSource === 'sentences') {
      const sentencesOnly = combined.filter((i) => i.kind === 'sentence');
      return sentencesOnly.length > 0 ? sentencesOnly : combined;
    }
    if (!hasRepeatSentences) {
      const freeWords = combined.filter((i) => i.kind === 'word' || i.fromUserVocab);
      if (freeWords.length > 0) return freeWords;
    }
    return combined;
  }, [cards, lessons, practiceLevel, repeatSource, extraRepeatItems, hasRepeatSentences]);

  const repeatPoolRef = useRef<RepeatTargetItem[]>(repeatPool);
  repeatPoolRef.current = repeatPool;

  const repeatSessionStats = useMemo(
    () =>
      pickDiverseSessionItem({
        pool: repeatPool,
        getText: (i) => i.textAr,
        masteredKeys: pronMasteredKeys,
        practicedKeys: pronPracticedKeys,
        retryScores: pronRetryScores,
      }),
    [repeatPool, pronMasteredKeys, pronPracticedKeys, pronRetryScores]
  );

  const activeRepeatItem =
    repeatPool.find((i) => i.id === activeRepeatId) ??
    repeatSessionStats.item ??
    repeatPool[0] ??
    REPEAT_PRACTICE_ITEMS[0];
  const activeRepeatRecordingKey = makeRecordingKey('repeat', activeRepeatItem.id);
  const activeRepeatSavedRecording = savedRecordings[activeRepeatRecordingKey] ?? null;

  const selectDiverseRepeatItem = (options?: {
    excludeCurrent?: boolean;
    allowAutoReplenish?: boolean;
    overridePool?: RepeatTargetItem[];
  }) => {
    const pool = options?.overridePool ?? repeatPoolRef.current;
    const excludeIds =
      options?.excludeCurrent && activeRepeatItem?.id ? new Set([activeRepeatItem.id]) : undefined;
    const pick = pickDiverseSessionItem({
      pool,
      getText: (i) => i.textAr,
      masteredKeys: pronMasteredRef.current,
      practicedKeys: pronPracticedRef.current,
      retryScores: pronRetryRef.current,
      excludeIds,
    });

    if (pick.item) {
      setRepeatCompletedView(false);
      setActiveRepeatId(pick.item.id);
      return;
    }

    if (options?.allowAutoReplenish) {
      const attemptKey = `repeat:${practiceLevel}:${repeatSource}:${pool.length}`;
      if (!autoReplenishAttemptedRef.current.has(attemptKey)) {
        autoReplenishAttemptedRef.current.add(attemptKey);
        void handleGenerateMore('repeat', { autoReplenish: true });
        return;
      }
    }
    setRepeatCompletedView(true);
  };

  useEffect(() => {
    setRepeatEval(null);
    setRepeatManualInput('');
    setRepeatHistory([]);
    repeatSpeech.reset();
    if (activeCaptureTargetRef.current?.mode === 'repeat') {
      activeCaptureTargetRef.current = null;
      audioRecorder.abortRecording();
    }
    selectDiverseRepeatItem({ excludeCurrent: true, allowAutoReplenish: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceLevel, repeatSource]);

  useEffect(() => {
    const captured = repeatSpeech.transcript.trim();
    if (!repeatSpeech.isListening && activeMode === 'repeat') {
      let evalScore: number | undefined;
      if (captured) {
        const evaluated = evaluatePronunciationAttempt(
          activeRepeatItem.textAr,
          captured,
          practiceLevel
        );
        setRepeatEval(evaluated);
        evalScore = evaluated.scorePercent;
        recordPronunciationOutcome(activeRepeatItem.id, activeRepeatItem.textAr, evalScore);
        awardStudioPracticePoints({
          attemptKey: `${getLocalDayKey()}:repeat:${activeRepeatItem.id}`,
          labelAr: 'إتمام نطق · Repeat Practice',
          labelEn: 'Repeat & Pronunciation',
          scorePercent: evalScore,
        });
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
  }, [activeMode, activeRepeatItem.id, activeRepeatItem.textAr, repeatSpeech.isListening, repeatSpeech.transcript]);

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
        ? evaluatePronunciationAttempt(activeRepeatItem.textAr, captured, practiceLevel)
            .scorePercent
        : undefined;
      if (typeof score === 'number') {
        recordPronunciationOutcome(activeRepeatItem.id, activeRepeatItem.textAr, score);
        awardStudioPracticePoints({
          attemptKey: `${getLocalDayKey()}:repeat:${activeRepeatItem.id}`,
          labelAr: 'إتمام نطق · Repeat Practice',
          labelEn: 'Repeat & Pronunciation',
          scorePercent: score,
        });
      }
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

    if (delta < 0) {
      const poolIds = new Set(repeatPool.map((i) => i.id));
      for (let idx = repeatHistory.length - 1; idx >= 0; idx--) {
        const candidateId = repeatHistory[idx];
        if (!poolIds.has(candidateId) || candidateId === activeRepeatItem.id) continue;
        const candidate = repeatPool.find((i) => i.id === candidateId);
        if (candidate && !isItemInKeySet(candidate, (x) => x.textAr, pronMasteredRef.current)) {
          setRepeatHistory(repeatHistory.slice(0, idx));
          setRepeatCompletedView(false);
          setActiveRepeatId(candidate.id);
          return;
        }
      }
      selectDiverseRepeatItem({ excludeCurrent: true, allowAutoReplenish: false });
      return;
    }

    if (
      activeRepeatItem &&
      !isItemInKeySet(activeRepeatItem, (x) => x.textAr, pronMasteredRef.current)
    ) {
      setRepeatHistory((prev) =>
        prev[prev.length - 1] === activeRepeatItem.id ? prev : [...prev.slice(-14), activeRepeatItem.id]
      );
    }
    if (activeRepeatItem) {
      markPronunciationPracticed(activeRepeatItem.id, activeRepeatItem.textAr);
    }
    selectDiverseRepeatItem({ excludeCurrent: true, allowAutoReplenish: true });
  };

  const handleResetPronunciationSession = (scope: 'repeat' | 'sentence_reading') => {
    stopAllAudioPlayback();
    const targetPool =
      scope === 'repeat'
        ? repeatPoolRef.current.map((i) => ({ id: i.id, textAr: i.textAr }))
        : srPoolRef.current.map((i) => ({ id: i.id, textAr: i.sentenceAr }));

    const nextMastered = new Set(pronMasteredRef.current);
    const nextPracticed = new Set(pronPracticedRef.current);
    const nextRetry = { ...pronRetryRef.current };

    for (const item of targetPool) {
      const norm = normalizeListeningSessionKey(item.textAr);
      nextMastered.delete(item.id);
      nextPracticed.delete(item.id);
      delete nextRetry[item.id];
      if (norm) {
        nextMastered.delete(norm);
        nextPracticed.delete(norm);
        delete nextRetry[norm];
      }
    }

    pronMasteredRef.current = nextMastered;
    pronPracticedRef.current = nextPracticed;
    pronRetryRef.current = nextRetry;
    setPronMasteredKeys(nextMastered);
    setPronPracticedKeys(nextPracticed);
    setPronRetryScores(nextRetry);

    for (const key of Array.from(autoReplenishAttemptedRef.current)) {
      if (key.startsWith(`${scope}:`)) {
        autoReplenishAttemptedRef.current.delete(key);
      }
    }

    if (scope === 'repeat') {
      setRepeatEval(null);
      setRepeatManualInput('');
      setRepeatHistory([]);
      setRepeatCompletedView(false);
      selectDiverseRepeatItem({ excludeCurrent: true, allowAutoReplenish: false });
      setGenNotice('تمت إعادة تعيين جلسة التكرار والنطق بنجاح — يمكنك الآن التدرب من جديد.');
    } else {
      setSrEval(null);
      setSrManualInput('');
      setSrHistory([]);
      setSrCompletedView(false);
      selectDiverseSrItem({ excludeCurrent: true, allowAutoReplenish: false });
      setGenNotice('تمت إعادة تعيين جلسة قراءة الجمل بنجاح.');
    }
  };

  // =========================================================================
  // 2. Smart Dictation State ("كلمة" vs "جملة")
  // =========================================================================
  const [dictationKind, setDictationKind] = useState<'word' | 'sentence'>(
    initialListeningRef.current.dictationKind
  );
  const [activeDictationId, setActiveDictationId] = useState<string | null>(null);
  const [dictationHistory, setDictationHistory] = useState<string[]>([]);
  const [dictationCompletedView, setDictationCompletedView] = useState(false);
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

  const dictationPoolRef = useRef<DictationTargetItem[]>(dictationPool);
  dictationPoolRef.current = dictationPool;

  const dictationSessionStats = useMemo(
    () =>
      pickDiverseSessionItem({
        pool: dictationPool,
        getText: (i) => i.textAr,
        masteredKeys: dictMasteredKeys,
        practicedKeys: dictPracticedKeys,
        retryScores: dictRetryScores,
      }),
    [dictationPool, dictMasteredKeys, dictPracticedKeys, dictRetryScores]
  );

  const activeDictation =
    dictationPool.find((i) => i.id === activeDictationId) ??
    dictationSessionStats.item ??
    dictationPool[0] ??
    DICTATION_ITEMS[0];

  const selectDiverseDictationItem = (options?: {
    excludeCurrent?: boolean;
    allowAutoReplenish?: boolean;
    overridePool?: DictationTargetItem[];
  }) => {
    const pool = options?.overridePool ?? dictationPoolRef.current;
    const excludeIds =
      options?.excludeCurrent && activeDictation?.id ? new Set([activeDictation.id]) : undefined;
    const pick = pickDiverseSessionItem({
      pool,
      getText: (i) => i.textAr,
      masteredKeys: dictMasteredRef.current,
      practicedKeys: dictPracticedRef.current,
      retryScores: dictRetryRef.current,
      excludeIds,
    });
    if (pick.item) {
      setDictationCompletedView(false);
      setActiveDictationId(pick.item.id);
      return;
    }
    if (options?.allowAutoReplenish) {
      const attemptKey = `dictation:${practiceLevel}:${dictationKind}:${pool.length}`;
      if (!autoReplenishAttemptedRef.current.has(attemptKey)) {
        autoReplenishAttemptedRef.current.add(attemptKey);
        void handleGenerateMore('dictation', { autoReplenish: true });
        return;
      }
    }
    setDictationCompletedView(true);
  };

  useEffect(() => {
    setDictationInput('');
    setDictationReveal(false);
    setDictationResult(null);
    setDictationHistory([]);
    selectDiverseDictationItem({ excludeCurrent: true, allowAutoReplenish: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceLevel, dictationKind]);

  const handleCheckDictation = () => {
    const res = evaluateDictationInput(activeDictation.textAr, dictationInput, practiceLevel);
    setDictationResult(res);
    setDictationReveal(true);
    recordDictationOutcome(activeDictation.id, activeDictation.textAr, res.accuracyPercent);
    awardStudioPracticePoints({
      attemptKey: `${getLocalDayKey()}:dictation:${activeDictation.id}`,
      labelAr: 'إملاء ذكي · Audio Dictation',
      labelEn: 'Audio Dictation',
      scorePercent: res.accuracyPercent,
    });
  };

  const handleNextDictation = (delta = 1) => {
    stopArabicSpeech();
    setPlayingId(null);
    setDictationInput('');
    setDictationReveal(false);
    setDictationResult(null);

    if (delta < 0) {
      const poolIds = new Set(dictationPool.map((i) => i.id));
      for (let idx = dictationHistory.length - 1; idx >= 0; idx--) {
        const candidateId = dictationHistory[idx];
        if (!poolIds.has(candidateId) || candidateId === activeDictation.id) continue;
        const candidate = dictationPool.find((i) => i.id === candidateId);
        if (candidate && !isItemInKeySet(candidate, (x) => x.textAr, dictMasteredRef.current)) {
          setDictationHistory(dictationHistory.slice(0, idx));
          setDictationCompletedView(false);
          setActiveDictationId(candidate.id);
          return;
        }
      }
      selectDiverseDictationItem({ excludeCurrent: true, allowAutoReplenish: false });
      return;
    }

    if (
      activeDictation &&
      !isItemInKeySet(activeDictation, (x) => x.textAr, dictMasteredRef.current)
    ) {
      setDictationHistory((prev) =>
        prev[prev.length - 1] === activeDictation.id ? prev : [...prev.slice(-14), activeDictation.id]
      );
    }
    if (activeDictation) {
      markDictationPracticed(activeDictation.id, activeDictation.textAr);
    }
    selectDiverseDictationItem({ excludeCurrent: true, allowAutoReplenish: true });
  };

  const handleResetDictationSession = () => {
    stopArabicSpeech();
    setPlayingId(null);
    const nextMastered = new Set(dictMasteredRef.current);
    const nextPracticed = new Set(dictPracticedRef.current);
    const nextRetry = { ...dictRetryRef.current };
    for (const item of dictationPoolRef.current) {
      const norm = normalizeListeningSessionKey(item.textAr);
      nextMastered.delete(item.id);
      nextPracticed.delete(item.id);
      delete nextRetry[item.id];
      if (norm) {
        nextMastered.delete(norm);
        nextPracticed.delete(norm);
        delete nextRetry[norm];
      }
    }
    dictMasteredRef.current = nextMastered;
    dictPracticedRef.current = nextPracticed;
    dictRetryRef.current = nextRetry;
    setDictMasteredKeys(nextMastered);
    setDictPracticedKeys(nextPracticed);
    setDictRetryScores(nextRetry);
    for (const key of Array.from(autoReplenishAttemptedRef.current)) {
      if (key.startsWith('dictation:')) autoReplenishAttemptedRef.current.delete(key);
    }
    setDictationInput('');
    setDictationReveal(false);
    setDictationResult(null);
    setDictationHistory([]);
    setDictationCompletedView(false);
    selectDiverseDictationItem({ excludeCurrent: true, allowAutoReplenish: false });
    setGenNotice('تمت إعادة تعيين جلسة الإملاء الذكي بنجاح.');
  };

  // =========================================================================
  // 3. Sound-Alike Pairs ("المتشابهات") + "اختبرني" State
  // =========================================================================
  const [pairsLevelScope, setPairsLevelScope] = useState<'all' | ProficiencyLevel>(
    initialListeningRef.current.pairsLevelScope
  );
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
      playCorrectSfx();
    } else {
      playWrongSfx();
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
  const [drillSubTab, setDrillSubTab] = useState<'listen_choose' | 'sentence_reading'>(
    initialListeningRef.current.drillSubTab
  );
  const [lcKind, setLcKind] = useState<'words' | 'sentences'>(() =>
    initialOwnedSet.has(REWARD_AUDIO_DRILL_SENTENCES_ID) ? 'sentences' : 'words'
  );
  const [activeLcId, setActiveLcId] = useState<string | null>(null);
  const [lcCompletedView, setLcCompletedView] = useState(false);
  const [lcSelectedOpt, setLcSelectedOpt] = useState<number | null>(null);
  const [lcRevealAudioText, setLcRevealAudioText] = useState(false);

  const wordLcPool = useMemo<ListenChooseItem[]>(() => {
    const wordSeeds: Array<{
      id: string;
      level: ProficiencyLevel;
      textAr: string;
      speechTextAr?: string;
      english: string;
      fromUserVocab?: boolean;
      sourceLabel?: string;
    }> = [];
    const seen = new Set<string>();

    const levelCards = cards.filter((c) => !c.level || c.level === practiceLevel);
    const cardSource = levelCards.length >= 2 ? levelCards : cards;
    for (const card of cardSource) {
      const wordText = applySmartPartialTashkeel((card.wordWithTashkeel || card.word).trim());
      const norm = stripTashkeel(wordText).trim();
      const meaning = card.englishMeaning.trim();
      if (!norm || !meaning || seen.has(norm)) continue;
      seen.add(norm);
      wordSeeds.push({
        id: `lc-word-card-${card.id}`,
        level: card.level ?? practiceLevel,
        textAr: wordText,
        speechTextAr: card.vocalizedWord || stripFinalIrabForSpeech(wordText),
        english: meaning,
        fromUserVocab: true,
        sourceLabel: 'من بطاقاتك · Flashcard',
      });
    }

    for (const item of REPEAT_PRACTICE_ITEMS) {
      if (item.kind !== 'word' || item.level !== practiceLevel) continue;
      const norm = stripTashkeel(item.textAr).trim();
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      wordSeeds.push({
        id: `lc-word-rep-${item.id}`,
        level: item.level,
        textAr: item.textAr,
        speechTextAr: item.speechTextAr || stripFinalIrabForSpeech(item.textAr),
        english: item.english,
      });
    }

    for (const item of DICTATION_ITEMS) {
      if (item.kind !== 'word' || item.level !== practiceLevel) continue;
      const norm = stripTashkeel(item.textAr).trim();
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      wordSeeds.push({
        id: `lc-word-dict-${item.id}`,
        level: item.level,
        textAr: item.textAr,
        speechTextAr: item.speechTextAr || stripFinalIrabForSpeech(item.textAr),
        english: item.englishHint,
      });
    }

    const fallbackMeanings = Array.from(
      new Set([
        ...wordSeeds.map((w) => w.english),
        ...REPEAT_PRACTICE_ITEMS.filter((i) => i.kind === 'word').map((i) => i.english),
        ...DICTATION_ITEMS.filter((i) => i.kind === 'word').map((i) => i.englishHint),
      ])
    ).filter(Boolean);

    return wordSeeds.map((entry, idx) => {
      const distractors = fallbackMeanings.filter((m) => m !== entry.english);
      const chosenDistractors: string[] = [];
      for (let step = 0; step < distractors.length && chosenDistractors.length < 3; step++) {
        const pick = distractors[(idx * 3 + step) % distractors.length];
        if (!chosenDistractors.includes(pick)) chosenDistractors.push(pick);
      }
      const correctSlot = idx % 4;
      const options: Array<{ textEn: string }> = [];
      let cursor = 0;
      for (let slot = 0; slot < 4; slot++) {
        options.push({
          textEn: slot === correctSlot ? entry.english : chosenDistractors[cursor++] || 'Arabic vocabulary',
        });
      }
      return {
        id: entry.id,
        level: entry.level,
        audioTextAr: entry.textAr,
        speechTextAr: entry.speechTextAr || entry.textAr,
        promptTypeAr: 'استمع للكلمة واختر معناها الصحيح',
        promptTypeEn: 'Listen to the Arabic word and choose its meaning',
        options,
        correctIndex: correctSlot,
        explanationAr: `«${entry.textAr}» تعني: ${entry.english}`,
        explanationEn: `«${entry.textAr}» → ${entry.english}`,
        fromUserVocab: entry.fromUserVocab,
        sourceLabel: entry.sourceLabel,
      };
    });
  }, [cards, practiceLevel]);

  const sentenceLcPool = useMemo(() => {
    const curated = LISTEN_CHOOSE_ITEMS.filter((i) => i.level === practiceLevel);
    const seenKeys = new Set(curated.map((i) => stripTashkeel(i.audioTextAr).trim()));
    const autoVocabItems = buildAutoListenChooseFromCards(cards, practiceLevel, seenKeys);
    const extraItems = extraListenChooseItems.filter((i) => i.level === practiceLevel);
    const merged = [...curated, ...autoVocabItems, ...extraItems];
    return merged.length > 0 ? merged : LISTEN_CHOOSE_ITEMS;
  }, [cards, practiceLevel, extraListenChooseItems]);

  const lcPool = useMemo(() => {
    if (lcKind === 'words' || !hasDrillSentences) {
      return wordLcPool.length > 0 ? wordLcPool : sentenceLcPool;
    }
    return sentenceLcPool;
  }, [hasDrillSentences, lcKind, sentenceLcPool, wordLcPool]);

  const lcPoolRef = useRef<ListenChooseItem[]>(lcPool);
  lcPoolRef.current = lcPool;

  const lcSessionStats = useMemo(
    () =>
      pickDiverseSessionItem({
        pool: lcPool,
        getText: (i) => i.audioTextAr,
        masteredKeys: lcMasteredKeys,
        practicedKeys: lcPracticedKeys,
        retryScores: lcRetryScores,
      }),
    [lcPool, lcMasteredKeys, lcPracticedKeys, lcRetryScores]
  );

  const activeLcItem =
    lcPool.find((i) => i.id === activeLcId) ?? lcSessionStats.item ?? lcPool[0] ?? LISTEN_CHOOSE_ITEMS[0];

  const [activeSrId, setActiveSrId] = useState<string | null>(null);
  const [srHistory, setSrHistory] = useState<string[]>([]);
  const [srCompletedView, setSrCompletedView] = useState(false);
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

  const srPoolRef = useRef<SentenceReadingItem[]>(srPool);
  srPoolRef.current = srPool;

  const srSessionStats = useMemo(
    () =>
      pickDiverseSessionItem({
        pool: srPool,
        getText: (i) => i.sentenceAr,
        masteredKeys: pronMasteredKeys,
        practicedKeys: pronPracticedKeys,
        retryScores: pronRetryScores,
      }),
    [srPool, pronMasteredKeys, pronPracticedKeys, pronRetryScores]
  );

  const activeSrItem =
    srPool.find((i) => i.id === activeSrId) ?? srSessionStats.item ?? srPool[0] ?? SENTENCE_READING_ITEMS[0];
  const activeSrRecordingKey = makeRecordingKey('sentence_reading', activeSrItem.id);
  const activeSrSavedRecording = savedRecordings[activeSrRecordingKey] ?? null;

  const selectDiverseLcItem = (options?: {
    excludeCurrent?: boolean;
    allowAutoReplenish?: boolean;
    overridePool?: ListenChooseItem[];
  }) => {
    const pool = options?.overridePool ?? lcPoolRef.current;
    const excludeIds =
      options?.excludeCurrent && activeLcItem?.id ? new Set([activeLcItem.id]) : undefined;
    const pick = pickDiverseSessionItem({
      pool,
      getText: (i) => i.audioTextAr,
      masteredKeys: lcMasteredRef.current,
      practicedKeys: lcPracticedRef.current,
      retryScores: lcRetryRef.current,
      excludeIds,
    });
    if (pick.item) {
      setLcCompletedView(false);
      setActiveLcId(pick.item.id);
      return;
    }
    if (options?.allowAutoReplenish) {
      const attemptKey = `listen_choose:${practiceLevel}:${pool.length}`;
      if (!autoReplenishAttemptedRef.current.has(attemptKey)) {
        autoReplenishAttemptedRef.current.add(attemptKey);
        void handleGenerateMore('listen_choose', { autoReplenish: true });
        return;
      }
    }
    setLcCompletedView(true);
  };

  const selectDiverseSrItem = (options?: {
    excludeCurrent?: boolean;
    allowAutoReplenish?: boolean;
    overridePool?: SentenceReadingItem[];
  }) => {
    const pool = options?.overridePool ?? srPoolRef.current;
    const excludeIds =
      options?.excludeCurrent && activeSrItem?.id ? new Set([activeSrItem.id]) : undefined;
    const pick = pickDiverseSessionItem({
      pool,
      getText: (i) => i.sentenceAr,
      masteredKeys: pronMasteredRef.current,
      practicedKeys: pronPracticedRef.current,
      retryScores: pronRetryRef.current,
      excludeIds,
    });
    if (pick.item) {
      setSrCompletedView(false);
      setActiveSrId(pick.item.id);
      return;
    }
    if (options?.allowAutoReplenish) {
      const attemptKey = `sentence_reading:${practiceLevel}:${pool.length}`;
      if (!autoReplenishAttemptedRef.current.has(attemptKey)) {
        autoReplenishAttemptedRef.current.add(attemptKey);
        void handleGenerateMore('sentence_reading', { autoReplenish: true });
        return;
      }
    }
    setSrCompletedView(true);
  };

  useEffect(() => {
    setLcSelectedOpt(null);
    setLcRevealAudioText(false);
    setSrEval(null);
    setSrManualInput('');
    setSrHistory([]);
    srSpeech.reset();
    if (activeCaptureTargetRef.current?.mode === 'sentence_reading') {
      activeCaptureTargetRef.current = null;
      audioRecorder.abortRecording();
    }
    selectDiverseLcItem({ excludeCurrent: true, allowAutoReplenish: true });
    selectDiverseSrItem({ excludeCurrent: true, allowAutoReplenish: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [practiceLevel]);

  useEffect(() => {
    setLcSelectedOpt(null);
    setLcRevealAudioText(false);
    selectDiverseLcItem({ excludeCurrent: false, allowAutoReplenish: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lcKind]);

  const handleResetLcSession = () => {
    stopArabicSpeech();
    setPlayingId(null);
    const nextMastered = new Set(lcMasteredRef.current);
    const nextPracticed = new Set(lcPracticedRef.current);
    const nextRetry = { ...lcRetryRef.current };
    for (const item of lcPoolRef.current) {
      const norm = normalizeListeningSessionKey(item.audioTextAr);
      nextMastered.delete(item.id);
      nextPracticed.delete(item.id);
      delete nextRetry[item.id];
      if (norm) {
        nextMastered.delete(norm);
        nextPracticed.delete(norm);
        delete nextRetry[norm];
      }
    }
    lcMasteredRef.current = nextMastered;
    lcPracticedRef.current = nextPracticed;
    lcRetryRef.current = nextRetry;
    setLcMasteredKeys(nextMastered);
    setLcPracticedKeys(nextPracticed);
    setLcRetryScores(nextRetry);
    for (const key of Array.from(autoReplenishAttemptedRef.current)) {
      if (key.startsWith('listen_choose:')) autoReplenishAttemptedRef.current.delete(key);
    }
    setLcSelectedOpt(null);
    setLcRevealAudioText(false);
    setLcCompletedView(false);
    selectDiverseLcItem({ excludeCurrent: true, allowAutoReplenish: false });
    setGenNotice('تمت إعادة تعيين أسئلة الفهم والاستماع.');
  };

  useEffect(() => {
    const captured = srSpeech.transcript.trim();
    if (!srSpeech.isListening && activeMode === 'drills' && drillSubTab === 'sentence_reading') {
      let evalScore: number | undefined;
      if (captured) {
        const evaluated = evaluatePronunciationAttempt(
          activeSrItem.sentenceAr,
          captured,
          practiceLevel
        );
        setSrEval(evaluated);
        evalScore = evaluated.scorePercent;
        recordPronunciationOutcome(activeSrItem.id, activeSrItem.sentenceAr, evalScore);
        awardStudioPracticePoints({
          attemptKey: `${getLocalDayKey()}:sentence-reading:${activeSrItem.id}`,
          labelAr: 'قراءة الجملة · Sentence Reading',
          labelEn: 'Sentence Reading',
          scorePercent: evalScore,
        });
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
  }, [activeMode, activeSrItem.id, activeSrItem.sentenceAr, drillSubTab, srSpeech.isListening, srSpeech.transcript]);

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
        ? evaluatePronunciationAttempt(activeSrItem.sentenceAr, captured, practiceLevel)
            .scorePercent
        : undefined;
      if (typeof score === 'number') {
        recordPronunciationOutcome(activeSrItem.id, activeSrItem.sentenceAr, score);
        awardStudioPracticePoints({
          attemptKey: `${getLocalDayKey()}:sentence-reading:${activeSrItem.id}`,
          labelAr: 'قراءة الجملة · Sentence Reading',
          labelEn: 'Sentence Reading',
          scorePercent: score,
        });
      }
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

  const handleMoveSr = (delta: number) => {
    stopAllAudioPlayback();
    srSpeech.reset();
    if (activeCaptureTargetRef.current?.mode === 'sentence_reading') {
      activeCaptureTargetRef.current = null;
      audioRecorder.abortRecording();
    }
    setSrEval(null);
    setSrManualInput('');

    if (delta < 0) {
      const poolIds = new Set(srPool.map((i) => i.id));
      for (let idx = srHistory.length - 1; idx >= 0; idx--) {
        const candidateId = srHistory[idx];
        if (!poolIds.has(candidateId) || candidateId === activeSrItem.id) continue;
        const candidate = srPool.find((i) => i.id === candidateId);
        if (candidate && !isItemInKeySet(candidate, (x) => x.sentenceAr, pronMasteredRef.current)) {
          setSrHistory(srHistory.slice(0, idx));
          setSrCompletedView(false);
          setActiveSrId(candidate.id);
          return;
        }
      }
      selectDiverseSrItem({ excludeCurrent: true, allowAutoReplenish: false });
      return;
    }

    if (
      activeSrItem &&
      !isItemInKeySet(activeSrItem, (x) => x.sentenceAr, pronMasteredRef.current)
    ) {
      setSrHistory((prev) =>
        prev[prev.length - 1] === activeSrItem.id ? prev : [...prev.slice(-14), activeSrItem.id]
      );
    }
    if (activeSrItem) {
      markPronunciationPracticed(activeSrItem.id, activeSrItem.sentenceAr);
    }
    selectDiverseSrItem({ excludeCurrent: true, allowAutoReplenish: true });
  };

  const handleGenerateMore = async (
    targetMode: 'repeat' | 'dictation' | 'pairs' | 'listen_choose' | 'sentence_reading',
    options?: { autoReplenish?: boolean; bypassSentenceGenCheck?: boolean }
  ): Promise<boolean> => {
    if (generatingMoreFor) return false;
    const requiresSentenceGenUnlock =
      targetMode === 'sentence_reading' ||
      (targetMode === 'dictation' && dictationKind === 'sentence') ||
      (targetMode === 'repeat' && repeatSource === 'sentences') ||
      (targetMode === 'listen_choose' && lcKind === 'sentences');

    if (
      requiresSentenceGenUnlock &&
      !hasGenMoreSentences &&
      !options?.bypassSentenceGenCheck
    ) {
      if (options?.autoReplenish) {
        if (targetMode === 'repeat') setRepeatCompletedView(true);
        if (targetMode === 'dictation') setDictationCompletedView(true);
        if (targetMode === 'listen_choose') setLcCompletedView(true);
        if (targetMode === 'sentence_reading') setSrCompletedView(true);
        return false;
      }
      handleAttemptUnlock(REWARD_AUDIO_GEN_MORE_SENTENCES_ID, () => {
        void handleGenerateMore(targetMode, { ...options, bypassSentenceGenCheck: true });
      });
      return false;
    }

    setGeneratingMoreFor(targetMode);
    if (!options?.autoReplenish) {
      setGenNotice(null);
    }

    const vocabWords = cards
      .filter((c) => !c.level || c.level === practiceLevel)
      .slice(0, 12)
      .map((c) => ({
        arabic: c.wordWithTashkeel || c.word,
        english: c.englishMeaning,
      }));

    const existingTexts =
      targetMode === 'repeat'
        ? repeatPoolRef.current.map((i) => i.textAr)
        : targetMode === 'dictation'
          ? dictationPoolRef.current.map((i) => i.textAr)
          : targetMode === 'pairs'
            ? allMergedPairs.map((p) => `${p.items[0].wordAr} / ${p.items[1].wordAr}`)
            : targetMode === 'listen_choose'
              ? lcPoolRef.current.map((i) => i.audioTextAr)
              : srPoolRef.current.map((i) => i.sentenceAr);

    try {
      const batch = await generateListeningPracticeBatchClient({
        mode: targetMode,
        level: practiceLevel,
        dictationKind: targetMode === 'dictation' ? dictationKind : undefined,
        vocabWords,
        existingTexts,
      });

      if (targetMode === 'repeat') {
        const rawAdded = batch?.repeatItems ?? [];
        const added =
          repeatSource === 'vocab'
            ? rawAdded.map((item) => ({ ...item, fromUserVocab: true }))
            : rawAdded;
        if (added.length > 0) {
          const updatedPool = [...repeatPoolRef.current, ...added];
          setExtraRepeatItems((prev) => [...prev, ...added]);
          setRepeatEval(null);
          setRepeatManualInput('');
          setRepeatCompletedView(false);
          const matchingFilter =
            repeatSource === 'words'
              ? added.filter((i) => i.kind === 'word')
              : repeatSource === 'sentences'
                ? added.filter((i) => i.kind === 'sentence')
                : added;
          const pickFrom = matchingFilter.length > 0 ? matchingFilter : added;
          const chosen = pickFrom[Math.floor(Math.random() * pickFrom.length)] ?? updatedPool[0];
          if (chosen) setActiveRepeatId(chosen.id);
          setGenNotice(
            options?.autoReplenish
              ? `أتممت العناصر السابقة (> 80%) — تم جلب ${added.length} تمارين جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}!`
              : `تمت إضافة ${added.length} تمارين جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`
          );
          return true;
        }
        // Fallback: pull remaining cards/other levels not yet in repeatPool or mastered
        const existingSet = new Set(repeatPoolRef.current.map((r) => stripTashkeel(r.textAr).trim()));
        const fallbackRaw = buildAutoRepeatItemsFromSources(
          cards,
          lessons,
          practiceLevel === 'intermediate' ? 'advanced' : 'intermediate',
          existingSet
        ).filter((i) => !isItemInKeySet(i, (x) => x.textAr, pronMasteredRef.current));
        const fallbackFiltered =
          repeatSource === 'words'
            ? fallbackRaw.filter((i) => i.kind === 'word')
            : repeatSource === 'sentences'
              ? fallbackRaw.filter((i) => i.kind === 'sentence')
              : fallbackRaw;
        const fallbackFromCards = (fallbackFiltered.length > 0 ? fallbackFiltered : fallbackRaw)
          .slice(0, 4)
          .map((item) => ({
            ...item,
            level: practiceLevel,
            fromUserVocab: repeatSource === 'vocab' ? true : item.fromUserVocab,
            sourceLabel: 'تمرين إضافي · Extra Mix',
          }));
        if (fallbackFromCards.length > 0) {
          setExtraRepeatItems((prev) => [...prev, ...fallbackFromCards]);
          setRepeatEval(null);
          setRepeatManualInput('');
          setRepeatCompletedView(false);
          const chosen =
            fallbackFromCards[Math.floor(Math.random() * fallbackFromCards.length)] ??
            fallbackFromCards[0];
          if (chosen) setActiveRepeatId(chosen.id);
          setGenNotice(`تمت إضافة ${fallbackFromCards.length} تمارين إضافية من مفرداتك ودروسك.`);
          return true;
        }
        if (options?.autoReplenish) {
          setRepeatCompletedView(true);
        }
        setGenNotice(
          options?.autoReplenish
            ? 'أتممت جميع العناصر المتاحة بنسبة تتجاوز 80%! يمكنك إعادة تعيين الجلسة أو التبديل لمستوى آخر.'
            : 'استخدم مفردات إضافية من الدروس أو أعد المحاولة بعد قليل لتوليد المزيد.'
        );
        return false;
      } else if (targetMode === 'dictation') {
        const added = batch?.dictationItems ?? [];
        if (added.length > 0) {
          setExtraDictationItems((prev) => [...prev, ...added]);
          setDictationInput('');
          setDictationReveal(false);
          setDictationResult(null);
          setDictationCompletedView(false);
          const chosen = added[Math.floor(Math.random() * added.length)] ?? added[0];
          if (chosen) setActiveDictationId(chosen.id);
          setGenNotice(
            options?.autoReplenish
              ? `أتممت جمل الإملاء السابقة — تم جلب ${added.length} تمارين جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}!`
              : `تمت إضافة ${added.length} جمل/كلمات إملاء لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`
          );
          return true;
        }
        const existingSet = new Set(dictationPoolRef.current.map((d) => stripTashkeel(d.textAr).trim()));
        const fallbackExtra = buildAutoDictationItemsFromSources(
          cards,
          lessons,
          practiceLevel === 'intermediate' ? 'advanced' : 'intermediate',
          dictationKind,
          existingSet
        )
          .filter((i) => !isItemInKeySet(i, (x) => x.textAr, dictMasteredRef.current))
          .slice(0, 4)
          .map((item) => ({ ...item, level: practiceLevel, sourceLabel: 'تمرين إضافي · Extra Mix' }));
        if (fallbackExtra.length > 0) {
          setExtraDictationItems((prev) => [...prev, ...fallbackExtra]);
          setDictationInput('');
          setDictationReveal(false);
          setDictationResult(null);
          setDictationCompletedView(false);
          const chosen = fallbackExtra[Math.floor(Math.random() * fallbackExtra.length)] ?? fallbackExtra[0];
          if (chosen) setActiveDictationId(chosen.id);
          setGenNotice(`تمت إضافة ${fallbackExtra.length} تمارين إملاء من بطاقاتك ودروسك.`);
          return true;
        }
        if (options?.autoReplenish) {
          setDictationCompletedView(true);
        }
        setGenNotice(
          options?.autoReplenish
            ? 'أتممت جميع تمارين الإملاء المتاحة! يمكنك إعادة تعيين الجلسة أو التبديل بين كلمة وجملة.'
            : 'الذكاء الاصطناعي في استراحة مؤقتة — يمكنك التنقل بين بطاقاتك ودروسك الحالية.'
        );
        return false;
      } else if (targetMode === 'pairs') {
        const added = batch?.soundPairs ?? [];
        if (added.length > 0) {
          setExtraSoundPairs((prev) => [...added, ...prev]);
          setGenNotice(`تمت إضافة ${added.length} أزواج متشابهة جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`);
          return true;
        }
        setGenNotice('يمكنك إضافة كلمات متشابهة إلى بطاقاتك لتظهر تلقائياً هنا، أو أعد المحاولة بعد قليل.');
        return false;
      } else if (targetMode === 'listen_choose') {
        const added = batch?.listenChooseItems ?? [];
        if (added.length > 0) {
          setExtraListenChooseItems((prev) => [...prev, ...added]);
          setLcSelectedOpt(null);
          setLcRevealAudioText(false);
          setLcCompletedView(false);
          const chosen = added[Math.floor(Math.random() * added.length)] ?? added[0];
          if (chosen) setActiveLcId(chosen.id);
          setGenNotice(
            options?.autoReplenish
              ? `أحسنت! تم جلب ${added.length} أسئلة استماع جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`
              : `تمت إضافة ${added.length} أسئلة استماع جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`
          );
          return true;
        }
        const existingSet = new Set(lcPoolRef.current.map((i) => stripTashkeel(i.audioTextAr).trim()));
        const fallbackLc = buildAutoListenChooseFromCards(
          cards,
          practiceLevel,
          existingSet
        )
          .filter((i) => !isItemInKeySet(i, (x) => x.audioTextAr, lcMasteredRef.current))
          .slice(0, 4);
        if (fallbackLc.length > 0) {
          setExtraListenChooseItems((prev) => [...prev, ...fallbackLc]);
          setLcSelectedOpt(null);
          setLcCompletedView(false);
          const chosen = fallbackLc[Math.floor(Math.random() * fallbackLc.length)] ?? fallbackLc[0];
          if (chosen) setActiveLcId(chosen.id);
          setGenNotice(`تمت إضافة ${fallbackLc.length} أسئلة من بطاقات مفرداتك.`);
          return true;
        }
        if (options?.autoReplenish) {
          setLcCompletedView(true);
        }
        setGenNotice('تم استعراض جميع العناصر المتاحة حالياً — يمكنك إعادة تعيين الجلسة أو المحاولة بعد قليل.');
        return false;
      } else if (targetMode === 'sentence_reading') {
        const added = batch?.sentenceReadingItems ?? [];
        if (added.length > 0) {
          setExtraSentenceReadingItems((prev) => [...prev, ...added]);
          setSrEval(null);
          setSrManualInput('');
          setSrCompletedView(false);
          const chosen = added[Math.floor(Math.random() * added.length)] ?? added[0];
          if (chosen) setActiveSrId(chosen.id);
          setGenNotice(
            options?.autoReplenish
              ? `أتممت الجمل السابقة (> 80%) — تم جلب ${added.length} جمل قراءة جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}!`
              : `تمت إضافة ${added.length} جمل قراءة جديدة لمستوى ${LEVEL_LABELS[practiceLevel].ar}.`
          );
          return true;
        }
        const existingSet = new Set(srPoolRef.current.map((i) => stripTashkeel(i.sentenceAr).trim()));
        const fallbackSr = buildAutoSentenceReadingFromSources(
          cards,
          lessons,
          practiceLevel === 'intermediate' ? 'advanced' : 'intermediate',
          existingSet
        )
          .filter((i) => !isItemInKeySet(i, (x) => x.sentenceAr, pronMasteredRef.current))
          .slice(0, 4)
          .map((i) => ({ ...i, level: practiceLevel }));
        if (fallbackSr.length > 0) {
          setExtraSentenceReadingItems((prev) => [...prev, ...fallbackSr]);
          setSrEval(null);
          setSrManualInput('');
          setSrCompletedView(false);
          const chosen = fallbackSr[Math.floor(Math.random() * fallbackSr.length)] ?? fallbackSr[0];
          if (chosen) setActiveSrId(chosen.id);
          setGenNotice(`تمت إضافة ${fallbackSr.length} جمل إضافية من الدروس والمفردات.`);
          return true;
        }
        if (options?.autoReplenish) {
          setSrCompletedView(true);
        }
        setGenNotice(
          options?.autoReplenish
            ? 'أتممت جميع الجمل المتاحة بنسبة تتجاوز 80%! يمكنك إعادة تعيين الجلسة أو تغيير المستوى.'
            : 'الخدمة مشغولة مؤقتاً — يمكنك قراءة الجمل المتوفرة أو التبديل بين المستويات.'
        );
        return false;
      }
      return false;
    } finally {
      setGeneratingMoreFor(null);
    }
  };

  const diversifyModeEntry = (nextMode: StudioMode) => {
    if (nextMode === 'repeat') {
      setRepeatEval(null);
      setRepeatManualInput('');
      selectDiverseRepeatItem({ excludeCurrent: true, allowAutoReplenish: false });
    } else if (nextMode === 'dictation') {
      setDictationInput('');
      setDictationReveal(false);
      setDictationResult(null);
      selectDiverseDictationItem({ excludeCurrent: true, allowAutoReplenish: false });
    } else if (nextMode === 'drills') {
      if (drillSubTab === 'listen_choose') {
        setLcSelectedOpt(null);
        setLcRevealAudioText(false);
        selectDiverseLcItem({ excludeCurrent: true, allowAutoReplenish: false });
      } else {
        setSrEval(null);
        setSrManualInput('');
        selectDiverseSrItem({ excludeCurrent: true, allowAutoReplenish: false });
      }
    }
  };

  // Sync incoming persistedState updates (e.g. browser Back/Forward hashchange) without triggering audio
  useEffect(() => {
    if (!persistedState) return;
    const incoming = resolveValidListeningState(persistedState);
    if (!isSameListeningSubState(incoming, lastEmittedSubStateRef.current)) {
      stopAllAudioPlayback();
      lastEmittedSubStateRef.current = incoming;
      setActiveMode(incoming.activeMode);
      setDrillSubTab(incoming.drillSubTab);
      setRepeatSource(incoming.repeatSource);
      setDictationKind(incoming.dictationKind);
      setPairsLevelScope(incoming.pairsLevelScope);
      setPracticeLevel(incoming.practiceLevel);
      setPairsSubMode('practice');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    persistedState?.activeMode,
    persistedState?.drillSubTab,
    persistedState?.repeatSource,
    persistedState?.dictationKind,
    persistedState?.pairsLevelScope,
    persistedState?.practiceLevel,
  ]);

  // Emit validated internal state changes upstream for refresh & hash persistence
  useEffect(() => {
    const nextState: Required<ListeningSubState> = {
      activeMode,
      drillSubTab,
      repeatSource,
      dictationKind,
      pairsLevelScope,
      practiceLevel,
    };
    if (!isSameListeningSubState(nextState, lastEmittedSubStateRef.current)) {
      lastEmittedSubStateRef.current = nextState;
      onPersistedStateChange?.(nextState);
    }
  }, [
    activeMode,
    dictationKind,
    drillSubTab,
    onPersistedStateChange,
    pairsLevelScope,
    practiceLevel,
    repeatSource,
  ]);

  // =========================================================================
  // 5. Free Arabic Speaking ("تكلّم / قل شيئاً") State
  // =========================================================================
  const [selectedPromptId, setSelectedPromptId] = useState<string | null>(null);
  const [showSpeakGuide, setShowSpeakGuide] = useState(false);
  const [freeManualDraft, setFreeManualDraft] = useState('');
  const [freeTranscribing, setFreeTranscribing] = useState(false);
  const [freeEvaluating, setFreeEvaluating] = useState(false);
  const [freeEvaluation, setFreeEvaluation] = useState<FreeSpeechEvaluation | null>(null);
  const [freeHintNotice, setFreeHintNotice] = useState<string | null>(null);
  const [isStartingFreeSpeaking, setIsStartingFreeSpeaking] = useState(false);
  const waitingToEvaluateRef = useRef(false);

  const freeSpeech = useArabicSpeechRecognition({ continuous: true });

  const activePromptIdea =
    FREE_SPEAKING_PROMPT_IDEAS.find((p) => p.id === selectedPromptId) ?? null;
  const freeTargetId = selectedPromptId || 'general';
  const freeRecordingKey = makeRecordingKey('free', freeTargetId);
  const activeFreeSavedRecording = savedRecordings[freeRecordingKey] ?? null;

  // Sync live recognized transcript directly into draft box as user speaks
  useEffect(() => {
    if (freeSpeech.combinedTranscript) {
      setFreeManualDraft(freeSpeech.combinedTranscript);
    }
  }, [freeSpeech.combinedTranscript]);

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
      awardStudioPracticePoints({
        attemptKey: `${getLocalDayKey()}:free-speak:${stripTashkeel(result.transcriptAr).trim().slice(0, 60) || trimmed.slice(0, 60)}`,
        labelAr: 'تقييم التحدث الحر · Free Speaking',
        labelEn: 'Free Arabic Speaking',
        scorePercent: result.clarityScore,
      });
      const existingFree = savedRecordingsRef.current[freeRecordingKey];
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
        savedRecordingsRef.current = {
          ...savedRecordingsRef.current,
          [updatedFree.key]: updatedFree,
        };
        setSavedRecordings((prev) => ({ ...prev, [updatedFree.key]: updatedFree }));
        void savePronunciationRecording(updatedFree);
      }
    } finally {
      setFreeEvaluating(false);
    }
  };

  const handleStartFreeSpeaking = async () => {
    stopAllAudioPlayback();
    freeSpeech.reset();
    audioRecorder.clearRecorderError();
    setFreeEvaluation(null);
    setFreeHintNotice(null);
    setFreeManualDraft('');
    setFreeTranscribing(false);
    waitingToEvaluateRef.current = false;
    setIsStartingFreeSpeaking(true);
    activeCaptureTargetRef.current = {
      key: freeRecordingKey,
      mode: 'free',
      itemId: freeTargetId,
      textAr: activePromptIdea?.titleAr || 'تحدّث بحرية بالعربية',
      english: activePromptIdea?.titleEn || 'Free Arabic Speaking',
    };

    // Start MediaRecorder first so browser prompts once cleanly without mic lock contention
    const startedAudio = audioRecorder.isAudioRecordingSupported
      ? await audioRecorder.startRecording()
      : false;

    let startedRec = false;
    const micBlockedOrMissing =
      audioRecorder.recorderErrorCode === 'permission-denied' ||
      audioRecorder.recorderErrorCode === 'not-found';

    if (freeSpeech.isSupported && !micBlockedOrMissing && (startedAudio || !audioRecorder.isAudioRecordingSupported)) {
      startedRec = freeSpeech.start();
    }

    setIsStartingFreeSpeaking(false);

    if (!startedAudio && !startedRec) {
      activeCaptureTargetRef.current = null;
      if (!audioRecorder.recorderError && !freeSpeech.errorMessage) {
        setFreeHintNotice(
          'تعذّر تشغيل الميكروفون في هذا المتصفح. تأكد من السماح بالوصول أو اكتب حديثك العربي أدناه.'
        );
      }
    }
  };

  const handleFinishFreeSpeaking = async () => {
    setIsStartingFreeSpeaking(false);
    waitingToEvaluateRef.current = false;
    const snapshotBeforeStop = (freeSpeech.getSnapshotTranscript() || freeManualDraft).trim();
    freeSpeech.stop();

    if (freeSpeech.isSupported) {
      await new Promise((resolve) => setTimeout(resolve, 180));
    }

    const webSpeechText = (
      freeSpeech.getSnapshotTranscript() ||
      snapshotBeforeStop ||
      freeManualDraft
    ).trim();

    const pendingTarget = activeCaptureTargetRef.current;
    let savedAudio: SavedPronunciationRecording | null = null;
    if (pendingTarget && pendingTarget.mode === 'free') {
      activeCaptureTargetRef.current = null;
      savedAudio = await persistCapturedRecording(
        pendingTarget,
        undefined,
        webSpeechText || undefined
      );
    } else if (audioRecorder.isRecordingAudio) {
      await audioRecorder.stopRecording();
    }

    let finalSpoken = webSpeechText;
    let transcribeErr: string | undefined;

    if (!finalSpoken && savedAudio?.blob) {
      setFreeTranscribing(true);
      try {
        const transcribed = await transcribeArabicAudioClient(savedAudio.blob, savedAudio.mimeType);
        if (transcribed.transcriptAr.trim()) {
          finalSpoken = transcribed.transcriptAr.trim();
          const updatedSaved: SavedPronunciationRecording = {
            ...savedAudio,
            transcriptAr: finalSpoken,
          };
          savedRecordingsRef.current = {
            ...savedRecordingsRef.current,
            [updatedSaved.key]: updatedSaved,
          };
          setSavedRecordings((prev) => ({ ...prev, [updatedSaved.key]: updatedSaved }));
          void savePronunciationRecording(updatedSaved);
        } else {
          transcribeErr = transcribed.error;
        }
      } finally {
        setFreeTranscribing(false);
      }
    }

    if (finalSpoken) {
      setFreeManualDraft(finalSpoken);
      void runFreeEvaluation(finalSpoken);
    } else if (savedAudio?.blob) {
      setFreeHintNotice(
        transcribeErr ||
          'تم حفظ تسجيلك الصوتي، ولكن لم يُلتقط كلام عربي واضح. يمكنك إعادة المحاولة أو كتابة ما قلته أدناه.'
      );
    } else {
      setFreeHintNotice('لم يتم التقاط كلام كافٍ. يمكنك إعادة المحاولة أو كتابة ما تريد قوله أدناه.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Studio Banner */}
      <section className="rounded-3xl bg-gradient-to-br from-[#24301B] via-[#2D3B22] to-[#3B4D2B] p-6 sm:p-8 text-[#FAFBF8] shadow-xl">
        <div className="flex flex-col gap-4">
          <div className="w-full min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#FEF08A]">
              <Headphones className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
              <span>Listening &amp; Pronunciation Studio</span>
              <span aria-hidden="true">·</span>
              <span className="font-arabic-cairo text-[#DCE5D3]">
                {LEVEL_LABELS[practiceLevel].ar}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5 sm:gap-3 min-w-0">
              <h1
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-[clamp(1.375rem,3vw,2rem)] font-bold text-[#FACC15] leading-[1.35]"
              >
                الاستماع والنطق
              </h1>
              <span className="font-display text-[clamp(1.05rem,2vw,1.35rem)] font-semibold text-white">
                Listening, Dictation &amp; Speaking
              </span>
            </div>

            <p className="text-xs sm:text-sm text-[#DCE5D3] leading-relaxed">
              Train your ear and pronunciation through spoken repetition, smart sound-contrast
              dictation, minimal pairs, listening drills, and encouraging free Arabic speaking.
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2.5">
            {/* Level Selector */}
            <div
              role="group"
              aria-label="Practice proficiency level"
              className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-white/15 bg-[#16200F]/80 p-1"
            >
              {(['beginner', 'intermediate', 'advanced'] as ProficiencyLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => {
                    setPracticeLevel(lvl);
                    handleStudioSpeedChange(getDefaultSpeechRateForLevel(lvl));
                    setGenNotice(null);
                  }}
                  className={`min-h-[40px] sm:min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                    practiceLevel === lvl
                      ? 'bg-[#FACC15] text-[#1F2718] font-bold shadow-xs'
                      : 'text-[#DCE5D3] hover:text-white'
                  }`}
                >
                  <span className="font-arabic-cairo">{LEVEL_LABELS[lvl].ar} · {LEVEL_LABELS[lvl].en}</span>
                </button>
              ))}
            </div>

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
                <span className="font-arabic-cairo">تسجيلاتي · Clips</span>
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
          </div>

          {/* Active Level Evaluation Axis Banner */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 lg:gap-4 items-stretch rounded-2xl border border-[#E5CE8F]/90 bg-[#FAFBF8] p-4 sm:p-5 text-[#1F2718] shadow-md">
            <div className="lg:col-span-7 min-w-0 flex flex-col justify-center gap-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D3B22] px-2.5 py-1 font-arabic-cairo text-xs font-bold text-[#FACC15] whitespace-nowrap">
                  <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].badgeAr}</span>
                </span>
                <span className="text-xs font-semibold text-[#4A5543] break-words">
                  {LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].badgeEn}
                </span>
              </div>
              <p
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-[13px] sm:text-sm font-medium text-[#2D3B22] leading-[1.75] break-words"
              >
                {LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].focusSummaryAr}
              </p>
            </div>
            <div className="lg:col-span-5 min-w-0 flex flex-col justify-center rounded-xl border border-[#E5CE8F] bg-[#FBF3DC] px-4 py-3 text-[#1F2718] space-y-1">
              <p
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-xs sm:text-[13px] font-bold text-[#7A560B] leading-relaxed break-words"
              >
                {LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].irabRuleAr}
              </p>
              <p className="text-[11px] sm:text-xs font-medium text-[#5A6552] leading-relaxed break-words">
                {LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].irabRuleEn}
              </p>
            </div>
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
                  diversifyModeEntry(tab.id);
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

      {/* Studio Unlockable Tools Strip + Instant Point Rewards */}
      <div className="rounded-2xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 shadow-2xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold text-[#5A6552] whitespace-nowrap">
              أدوات الاستوديو · Studio Tools:
            </span>

            {/* Auto Loop (60 pts) */}
            <button
              type="button"
              onClick={() => {
                if (!hasAutoLoop) {
                  handleAttemptUnlock(REWARD_AUDIO_AUTO_LOOP_ID, () => setAutoLoopEnabled(true));
                  return;
                }
                setAutoLoopEnabled((prev) => !prev);
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hasAutoLoop
                  ? autoLoopEnabled
                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                    : 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316] hover:border-[#2D3B22]'
                  : 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A5710] hover:border-[#D4A338]'
              }`}
            >
              {hasAutoLoop ? (
                <Repeat className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              )}
              <span className="font-arabic-cairo">تكرار تلقائي · Auto Loop</span>
              {!hasAutoLoop ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#2D3B22] px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15] tabular-nums">
                  {autoLoopPrice} · Unlock
                </span>
              ) : (
                <span className="text-[10px] font-bold uppercase opacity-90">
                  {autoLoopEnabled ? 'ON' : 'OFF'}
                </span>
              )}
            </button>

            {/* Slow Speed 0.75x (70 pts) */}
            <button
              type="button"
              onClick={() => {
                if (!hasSlowSpeed) {
                  handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () => handleStudioSpeedChange(0.75));
                  return;
                }
                handleStudioSpeedChange(
                  activeRate === 0.75 ? getDefaultSpeechRateForLevel(practiceLevel) : 0.75
                );
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hasSlowSpeed
                  ? activeRate === 0.75
                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                    : 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316] hover:border-[#2D3B22]'
                  : 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A5710] hover:border-[#D4A338]'
              }`}
            >
              {hasSlowSpeed ? (
                <Gauge className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              )}
              <span className="font-arabic-cairo">بطء 0.75x · Slow</span>
              {!hasSlowSpeed ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#2D3B22] px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15] tabular-nums">
                  {slowSpeedPrice} · Unlock
                </span>
              ) : (
                <span className="text-[10px] font-bold tabular-nums">
                  {activeRate === 0.75 ? '0.75x' : `${activeRate}x`}
                </span>
              )}
            </button>

            {/* Slow Phrase Breakdown (90 pts) */}
            <button
              type="button"
              onClick={() => {
                if (!hasSlowPhrase) {
                  handleAttemptUnlock(REWARD_AUDIO_SLOW_PHRASE_ID, () => setSlowPhraseEnabled(true));
                  return;
                }
                setSlowPhraseEnabled((prev) => !prev);
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hasSlowPhrase
                  ? slowPhraseEnabled
                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                    : 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316] hover:border-[#2D3B22]'
                  : 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A5710] hover:border-[#D4A338]'
              }`}
            >
              {hasSlowPhrase ? (
                <TextQuote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              )}
              <span className="font-arabic-cairo">تقطيع الجمل · Slow Phrases</span>
              {!hasSlowPhrase ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#2D3B22] px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15] tabular-nums">
                  {slowPhrasePrice} · Unlock
                </span>
              ) : (
                <span className="text-[10px] font-bold uppercase opacity-90">
                  {slowPhraseEnabled ? 'ON' : 'OFF'}
                </span>
              )}
            </button>

            {/* Calm Chime Feedback (75 pts) */}
            <button
              type="button"
              onClick={() => {
                if (!hasCalmChime) {
                  handleAttemptUnlock(REWARD_AUDIO_CALM_CHIME_ID, () => {
                    setCalmChimeEnabled(true);
                    playCalmChime();
                  });
                  return;
                }
                const nextState = !calmChimeEnabled;
                setCalmChimeEnabled(nextState);
                if (nextState) playCalmChime();
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                hasCalmChime
                  ? calmChimeEnabled
                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                    : 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316] hover:border-[#2D3B22]'
                  : 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A5710] hover:border-[#D4A338]'
              }`}
            >
              {hasCalmChime ? (
                <Music2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              )}
              <span className="font-arabic-cairo">نغمات هادئة · Calm Chime</span>
              {!hasCalmChime ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#2D3B22] px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15] tabular-nums">
                  {calmChimePrice} · Unlock
                </span>
              ) : (
                <span className="text-[10px] font-bold uppercase opacity-90">
                  {calmChimeEnabled ? 'ON' : 'OFF'}
                </span>
              )}
            </button>

            {/* Extra Pronunciation Pack (85 pts) */}
            <button
              type="button"
              disabled={Boolean(generatingMoreFor)}
              onClick={() => {
                const targetGenMode =
                  activeMode === 'drills'
                    ? drillSubTab
                    : activeMode === 'free'
                      ? 'repeat'
                      : activeMode;
                if (!hasExtraPack) {
                  handleAttemptUnlock(REWARD_AUDIO_EXTRA_PACK_ID, () => {
                    void handleGenerateMore(targetGenMode);
                  });
                  return;
                }
                void handleGenerateMore(targetGenMode);
              }}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                hasExtraPack
                  ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316] hover:border-[#2D3B22]'
                  : 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A5710] hover:border-[#D4A338]'
              }`}
            >
              {hasExtraPack ? (
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              )}
              <span className="font-arabic-cairo">حزمة إضافية · Extra Pack</span>
              {!hasExtraPack && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#2D3B22] px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15] tabular-nums">
                  {extraPackPrice} · Unlock
                </span>
              )}
            </button>
          </div>

          {audioPointsBadge && (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-2.5 py-1 text-xs font-bold text-[#244316] whitespace-nowrap shrink-0">
              <Coins className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
              <span className="tabular-nums">+{audioPointsBadge.points}</span>
              <span>{audioPointsBadge.labelEn}</span>
            </div>
          )}
        </div>

        {studioUnlockNotice && (
          <div
            ref={studioUnlockNoticeRef}
            role="status"
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
              studioUnlockNotice.ok
                ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                : 'border-[#E8C97A] bg-[#FEF9EC] text-[#6E4F0E]'
            }`}
          >
            <span className="font-semibold">{studioUnlockNotice.text}</span>
            <div className="flex items-center gap-2 shrink-0">
              {!studioUnlockNotice.ok && onOpenDailyMissions && (
                <button
                  type="button"
                  onClick={() => {
                    setStudioUnlockNotice(null);
                    onOpenDailyMissions();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>اكسب نقاطاً · Daily Missions</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setStudioUnlockNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-1 hover:bg-white/60 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Expandable Saved Pronunciations Library (for replaying & comparing any saved recording) */}
      {showSavedLibrary && savedRecordingsList.length > 0 && (
        <section
          aria-label="Saved pronunciation recordings"
          className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-6 shadow-xs space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#EEF2E9] pb-3">
            <div className="min-w-0 flex-1">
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
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCE5D3] text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718] cursor-pointer"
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
                          <span className="break-words">{rec.english}</span>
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
                        {isPlayingMine ? 'إيقاف · Stop' : 'تسجيلي · Mine'}
                      </span>
                    </button>

                    <div className="inline-flex items-center gap-1 shrink-0">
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
                        {isPlayingModel ? (
                          <AudioWaveform size="xs" state="playing" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span className="font-arabic-cairo">النموذج · Model</span>
                      </button>
                      <SpeechSpeedControl
                        rate={activeRate}
                        onChange={handleStudioSpeedChange}
                        variant="compact"
                        lockedRates={!hasSlowSpeed ? [0.75] : []}
                        lockedRateCost={slowSpeedPrice}
                        onLockedRateSelect={() =>
                          handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                            handleStudioSpeedChange(0.75)
                          )
                        }
                      />
                    </div>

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
                            {compareState?.stage === 'model' ? 'النموذج... · Model' : 'تسجيلك... · Yours'}
                          </span>
                        </>
                      ) : (
                        <>
                          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                          <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span className="font-arabic-cairo">مقارنة · Compare</span>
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
          <div className="flex flex-col gap-3.5 border-b border-[#EEF2E9] pb-4">
            <div className="w-full min-w-0 space-y-1">
              <h2
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-[clamp(1.125rem,2.3vw,1.35rem)] font-bold text-[#2D3B22]"
              >
                التكرار وتقييم النطق
              </h2>
              <p className="text-xs sm:text-[13px] text-[#5A6552] leading-relaxed">
                Listen closely at normal or slow speed, then record yourself reading aloud.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: 'الكل · All' },
                  { id: 'words', label: 'كلمات · Words' },
                  { id: 'sentences', label: 'جمل · Sentences' },
                  { id: 'vocab', label: `مفرداتي · Vocab (${cards.length})` },
                ] as const
              ).map((filter) => {
                const isSentencesLocked = filter.id === 'sentences' && !hasRepeatSentences;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    onClick={() => {
                      if (isSentencesLocked) {
                        handleAttemptUnlock(REWARD_AUDIO_REPEAT_SENTENCES_ID, () =>
                          setRepeatSource('sentences')
                        );
                        return;
                      }
                      setRepeatSource(filter.id);
                    }}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      repeatSource === filter.id
                        ? 'bg-[#2D3B22] text-white'
                        : isSentencesLocked
                          ? 'border border-dashed border-[#D4A338] bg-[#FEF9EC] text-[#6E4F0E] hover:bg-[#FBF3DC]'
                          : 'bg-[#EEF2E9] text-[#3F4A37] hover:bg-[#DCE5D3]'
                    }`}
                  >
                    {isSentencesLocked && (
                      <Lock className="h-3 w-3 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                    )}
                    <span className="font-arabic-cairo">{filter.label}</span>
                    {isSentencesLocked && (
                      <span className="rounded bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                        {repeatSentencesPrice} · Unlock
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                disabled={generatingMoreFor === 'repeat'}
                onClick={() => void handleGenerateMore('repeat')}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#D4A338] bg-[#FEF9EC] px-3 py-1.5 text-xs font-bold text-[#2D3B22] hover:bg-[#FBF3DC] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Generate more level-appropriate words and sentences"
              >
                {generatingMoreFor === 'repeat' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                ) : repeatSource === 'sentences' && !hasGenMoreSentences ? (
                  <Lock className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span className="font-arabic-cairo">توليد المزيد · More</span>
                {repeatSource === 'sentences' && !hasGenMoreSentences && (
                  <span className="rounded bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                    {genMoreSentencesPrice} · Unlock
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Prompt Card or Session Completion Card */}
          {(repeatCompletedView || (generatingMoreFor === 'repeat' && repeatSessionStats.allMastered)) ? (
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-6 sm:p-8 text-center space-y-4">
              {generatingMoreFor === 'repeat' ? (
                <>
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF5E8] text-[#2D3B22]">
                    <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                      جاري جلب تمارين نطق جديدة لمستوى {LEVEL_LABELS[practiceLevel].ar}...
                    </h3>
                    <p className="text-xs text-[#5A6552]">
                      You completed all previous items above 80% — generating fresh targets now.
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]">
                    <Award className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                      أحسنت! أتممت جميع عناصر هذه الجلسة بنسبة تتجاوز 80%
                    </h3>
                    <p className="text-xs text-[#5A6552]">
                      Every item in this set scored above 80% and will not repeat during this session.
                    </p>
                    <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-semibold text-[#244316] pt-1">
                      المتقن في هذه القائمة: {repeatSessionStats.masteredInPoolCount} / {repeatPool.length}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      disabled={generatingMoreFor === 'repeat'}
                      onClick={() => void handleGenerateMore('repeat')}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {repeatSource === 'sentences' && !hasGenMoreSentences ? (
                        <Lock className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span className="font-arabic-cairo">توليد تمارين جديدة · Generate More</span>
                      {repeatSource === 'sentences' && !hasGenMoreSentences && (
                        <span className="rounded bg-[#FACC15] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1F2718]">
                          {genMoreSentencesPrice} pts · Unlock
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResetPronunciationSession('repeat')}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-bold text-[#2D3B22] hover:border-[#2D3B22] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span className="font-arabic-cairo">إعادة تعيين الجلسة · Reset Session</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-arabic-cairo font-semibold text-[#2D3B22]">
                    {activeRepeatItem.kind === 'word' ? 'كلمة مستهدفة' : 'جملة مستهدفة'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums">
                    متبقٍ: <strong className="text-[#2D3B22]">{repeatSessionStats.eligibleCount}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums text-[#244316]">
                    متقن (&gt;80%): <strong>{repeatSessionStats.masteredInPoolCount}</strong>/{repeatPool.length}
                  </span>
                  {repeatSessionStats.retryCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums text-[#9A6F14]">
                        مراجعة (≤80%): <strong>{repeatSessionStats.retryCount}</strong>
                      </span>
                    </>
                  )}
                  {(activeRepeatItem.sourceLabel || activeRepeatItem.fromUserVocab) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="rounded-md border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[11px] text-[#7A540E] font-semibold">
                        {activeRepeatItem.sourceLabel || 'Saved Vocab'}
                      </span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span
                    title={LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].focusSummaryAr}
                    className="rounded-md border border-[#C6D9B7] bg-[#EEF5E8] px-2 py-0.5 font-arabic-cairo text-[11px] font-bold text-[#244316]"
                  >
                    {LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].badgeAr}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleResetPronunciationSession('repeat')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                    title="إعادة العناصر المتقنة إلى قائمة التدريب من جديد"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-arabic-cairo">إعادة الجلسة · Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRepeatShowTranslit((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                  >
                    {repeatShowTranslit ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{repeatShowTranslit ? 'إخفاء النطق · Hide Translit' : 'إظهار النطق · Show Translit'}</span>
                  </button>
                </div>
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
                <div className="rounded-xl border border-[#E8C97A]/70 bg-[#FEF9EC] px-4 py-2.5 text-xs text-[#5E4410] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1.5">
                  <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold min-w-0">
                    {activeRepeatItem.focusSoundAr}
                  </span>
                  <span className="text-[11px] opacity-85 min-w-0">{activeRepeatItem.focusSoundEn}</span>
                </div>
              )}

              {/* Audio & Recording Controls */}
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <div className="inline-flex items-center gap-1.5 shrink-0">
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
                    {playingId === `rep-normal-${activeRepeatItem.id}` ? (
                      <AudioWaveform size="xs" state="playing" />
                    ) : (
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="font-arabic-cairo">استماع · Listen</span>
                  </button>
                  <SpeechSpeedControl
                    rate={activeRate}
                    onChange={handleStudioSpeedChange}
                    variant="compact"
                    lockedRates={!hasSlowSpeed ? [0.75] : []}
                    lockedRateCost={slowSpeedPrice}
                    onLockedRateSelect={() =>
                      handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                        handleStudioSpeedChange(0.75)
                      )
                    }
                  />
                </div>

                {repeatSpeech.isListening || audioRecorder.isRecordingAudio ? (
                  <button
                    type="button"
                    onClick={handleStopRepeatRecording}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 py-2 text-xs font-bold text-white hover:bg-[#9A3412] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation shadow-sm"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span className="font-arabic-cairo">إيقاف · Stop</span>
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
                        ? 'إيقاف · Stop'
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
                          const evaluated = evaluatePronunciationAttempt(
                            activeRepeatItem.textAr,
                            repeatManualInput,
                            practiceLevel
                          );
                          setRepeatEval(evaluated);
                          recordPronunciationOutcome(
                            activeRepeatItem.id,
                            activeRepeatItem.textAr,
                            evaluated.scorePercent
                          );
                          awardStudioPracticePoints({
                            attemptKey: `${getLocalDayKey()}:repeat:${activeRepeatItem.id}`,
                            labelAr: 'إتمام نطق · Repeat Practice',
                            labelEn: 'Repeat & Pronunciation',
                            scorePercent: evaluated.scorePercent,
                          });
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
              {repeatEval && (() => {
                const evalLvl = repeatEval.evaluationLevel || practiceLevel;
                const evalRubric = LISTENING_LEVEL_EVAL_RUBRIC[evalLvl];
                return (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl font-mono text-base font-bold tabular-nums ${
                          repeatEval.scorePercent >= 85
                            ? 'bg-[#EEF5E8] text-[#244316] border border-[#C6D9B7]'
                            : repeatEval.scorePercent >= 60
                              ? 'bg-[#FEF9EC] text-[#7A540E] border border-[#E8C97A]'
                              : 'bg-[#FEF2E8] text-[#9A3412] border border-orange-300'
                        }`}
                      >
                        {repeatEval.scorePercent}%
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-[#EEF5E8] border border-[#C6D9B7] px-2 py-0.5 font-arabic-cairo text-[10px] font-bold text-[#244316]">
                            {LEVEL_LABELS[evalLvl].ar} · {evalRubric.badgeAr}
                          </span>
                        </div>
                        <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#1F2718]">
                          {repeatEval.summaryAr}
                        </p>
                        <p className="text-xs text-[#5A6552]">{repeatEval.summaryEn}</p>
                        <p dir="rtl" lang="ar" className={`font-arabic-cairo text-[11px] font-semibold ${
                          repeatEval.scorePercent > 80 ? 'text-[#244316]' : 'text-[#9A6F14]'
                        }`}>
                          {repeatEval.scorePercent > 80
                            ? repeatSessionStats.eligibleCount === 0
                              ? 'تجاوزت 80%! أتممت العناصر الحالية — اضغط «التالي» لجلب تمارين جديدة أو إعادة تعيين الجلسة.'
                              : 'تجاوزت 80% — لن يتكرر هذا العنصر في هذه الجلسة.'
                            : 'الدرجة ≤ 80% — سيعود هذا العنصر للمراجعة لاحقاً في الجلسة حتى تتقنه.'}
                        </p>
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

                  {/* Strengths first */}
                  {repeatEval.strengthAr && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-3.5 py-2.5 text-xs text-[#244316]">
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="space-y-0.5 min-w-0">
                        <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold">
                          ما أتقنته أولاً: {repeatEval.strengthAr}
                        </p>
                        {repeatEval.strengthEn && (
                          <p className="text-[11px] text-[#355A23]">{repeatEval.strengthEn}</p>
                        )}
                      </div>
                    </div>
                  )}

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

                  {/* Level-calibrated I'rab advisory / check */}
                  {repeatEval.advisoryIrabAr && (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-0.5 ${
                        evalLvl === 'intermediate'
                          ? 'border-[#E8C97A] bg-[#FEF9EC] text-[#6E4F0E]'
                          : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-arabic-cairo font-bold">
                          {evalLvl === 'intermediate'
                            ? 'ملاحظة إعرابية إرشادية · بدون خصم على الدرجة'
                            : 'تقييم الإعراب وأواخر الكلمات'}
                        </span>
                        <span className="text-[10px] font-semibold opacity-80">
                          {evalLvl === 'intermediate'
                            ? 'Advisory only · Zero score impact'
                            : 'Scored I’rab & Endings'}
                        </span>
                      </div>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo">
                        {repeatEval.advisoryIrabAr}
                      </p>
                      {repeatEval.advisoryIrabEn && (
                        <p className="text-[11px] opacity-80">{repeatEval.advisoryIrabEn}</p>
                      )}
                    </div>
                  )}

                  {/* Next step practical tip */}
                  {repeatEval.nextStepTipAr && (
                    <div className="flex items-start gap-2 rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3.5 py-2.5 text-xs text-[#3F4A37]">
                      <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#9A6F14]" aria-hidden="true" />
                      <div className="space-y-0.5 min-w-0">
                        <p dir="rtl" lang="ar" className="font-arabic-cairo font-semibold text-[#2D3B22]">
                          نصيحة للارتقاء: {repeatEval.nextStepTipAr}
                        </p>
                        {repeatEval.nextStepTipEn && (
                          <p className="text-[11px] text-[#5A6552]">{repeatEval.nextStepTipEn}</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                );
              })()}

              {/* Replay My Recording & Side-by-Side Comparison with AI Model */}
              {activeRepeatSavedRecording && !(repeatSpeech.isListening || audioRecorder.isRecordingAudio) && (
                <PronunciationComparePanel
                  recording={activeRepeatSavedRecording}
                  activeRateLabel={activeRateLabel}
                  speechRate={activeRate}
                  onChangeSpeechRate={handleStudioSpeedChange}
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
          )}

          {/* Item Navigation */}
          {!repeatCompletedView && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handleMoveRepeat(-1)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] whitespace-nowrap cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Previous · السابق</span>
              </button>

              <button
                type="button"
                onClick={() => handleMoveRepeat(1)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
              >
                <span>Next Target · التالي</span>
                <ArrowRight className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* MODE 2: Smart Dictation (Word or Sentence)                           */}
      {/* =================================================================== */}
      {activeMode === 'dictation' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-col gap-3.5 border-b border-[#EEF2E9] pb-4">
            <div className="w-full min-w-0 space-y-1">
              <h2
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-[clamp(1.125rem,2.3vw,1.35rem)] font-bold text-[#2D3B22]"
              >
                الإملاء الذكي
              </h2>
              <p className="text-xs sm:text-[13px] text-[#5A6552] leading-relaxed">
                Hear the word or sentence without seeing the text, write it in Arabic, and spot subtle sound differences.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] p-1">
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
                  onClick={() => {
                    if (!hasDictationSentence) {
                      handleAttemptUnlock(REWARD_AUDIO_DICTATION_SENTENCE_ID, () =>
                        setDictationKind('sentence')
                      );
                      return;
                    }
                    setDictationKind('sentence');
                  }}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    dictationKind === 'sentence'
                      ? 'bg-[#2D3B22] text-[#FACC15]'
                      : !hasDictationSentence
                        ? 'border border-dashed border-[#D4A338]/70 bg-[#FEF9EC] text-[#6E4F0E] hover:bg-[#FBF3DC]'
                        : 'text-[#3F4A37] hover:text-[#1F2718]'
                  }`}
                >
                  {!hasDictationSentence && (
                    <Lock className="h-3 w-3 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                  )}
                  <span className="font-arabic-cairo">جملة · Sentence</span>
                  {!hasDictationSentence && (
                    <span className="rounded bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                      {dictationSentencePrice} · Unlock
                    </span>
                  )}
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
                ) : dictationKind === 'sentence' && !hasGenMoreSentences ? (
                  <Lock className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span className="font-arabic-cairo">توليد المزيد · More</span>
                {dictationKind === 'sentence' && !hasGenMoreSentences && (
                  <span className="rounded bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                    {genMoreSentencesPrice} · Unlock
                  </span>
                )}
              </button>
            </div>
          </div>

          {(dictationCompletedView || (generatingMoreFor === 'dictation' && dictationSessionStats.allMastered)) ? (
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-6 sm:p-8 text-center space-y-4">
              {generatingMoreFor === 'dictation' ? (
                <>
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF5E8] text-[#2D3B22]">
                    <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                      جاري جلب تمارين إملاء جديدة لمستوى {LEVEL_LABELS[practiceLevel].ar}...
                    </h3>
                    <p className="text-xs text-[#5A6552]">Generating fresh dictation prompts now.</p>
                  </div>
                </>
              ) : (
                <>
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]">
                    <Award className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                      أحسنت! أتممت جميع تمارين الإملاء الحالية بنسبة تتجاوز 80%
                    </h3>
                    <p className="text-xs text-[#5A6552]">
                      Mastered dictation prompts will not repeat during this session.
                    </p>
                    <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-semibold text-[#244316] pt-1">
                      المتقن: {dictationSessionStats.masteredInPoolCount} / {dictationPool.length}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      disabled={generatingMoreFor === 'dictation'}
                      onClick={() => void handleGenerateMore('dictation')}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {dictationKind === 'sentence' && !hasGenMoreSentences ? (
                        <Lock className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span className="font-arabic-cairo">توليد تمارين جديدة · Generate More</span>
                      {dictationKind === 'sentence' && !hasGenMoreSentences && (
                        <span className="rounded bg-[#FACC15] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1F2718]">
                          {genMoreSentencesPrice} pts · Unlock
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={handleResetDictationSession}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-bold text-[#2D3B22] hover:border-[#2D3B22] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      <span className="font-arabic-cairo">إعادة تعيين الجلسة · Reset Session</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
                <div className="flex flex-wrap items-center gap-2">
                  <span>
                    {dictationKind === 'word' ? 'Word Dictation · إملاء كلمة' : 'Sentence Dictation · إملاء جملة'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums">
                    متبقٍ: <strong className="text-[#2D3B22]">{dictationSessionStats.eligibleCount}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums text-[#244316]">
                    متقن (&gt;80%): <strong>{dictationSessionStats.masteredInPoolCount}</strong>/{dictationPool.length}
                  </span>
                  {dictationSessionStats.retryCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums text-[#9A6F14]">
                        مراجعة (≤80%): <strong>{dictationSessionStats.retryCount}</strong>
                      </span>
                    </>
                  )}
                  {(activeDictation.sourceLabel || activeDictation.fromUserVocab) && (
                    <span className="rounded-md border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-semibold text-[#7A540E]">
                      {activeDictation.sourceLabel || 'من مفرداتك'}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleResetDictationSession}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                    title="إعادة تعيين جلسة الإملاء الذكي"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-arabic-cairo">إعادة الجلسة · Reset</span>
                  </button>
                  <span className="text-[#9A6F14] font-medium">
                    Hint: {activeDictation.englishHint}
                  </span>
                </div>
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

                <div className="flex flex-wrap items-center justify-center gap-2">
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
                    {playingId === `dic-normal-${activeDictation.id}` ? (
                      <AudioWaveform size="xs" state="playing" />
                    ) : (
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span className="font-arabic-cairo">تشغيل · Play</span>
                  </button>
                  <SpeechSpeedControl
                    rate={activeRate}
                    onChange={handleStudioSpeedChange}
                    variant="compact"
                    lockedRates={!hasSlowSpeed ? [0.75] : []}
                    lockedRateCost={slowSpeedPrice}
                    onLockedRateSelect={() =>
                      handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                        handleStudioSpeedChange(0.75)
                      )
                    }
                  />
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
                    <span>{dictationReveal ? 'إخفاء · Hide' : 'إظهار · Reveal'}</span>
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
              {dictationResult && (() => {
                const dictLvl = dictationResult.evaluationLevel || practiceLevel;
                const dictRubric = LISTENING_LEVEL_EVAL_RUBRIC[dictLvl];
                return (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl font-mono text-base font-bold tabular-nums ${
                          dictationResult.isExact
                            ? 'bg-[#EEF5E8] text-[#244316] border border-[#C6D9B7]'
                            : dictationResult.accuracyPercent >= 75
                              ? 'bg-[#FEF9EC] text-[#7A540E] border border-[#E8C97A]'
                              : 'bg-[#FEF2E8] text-[#9A3412] border border-orange-300'
                        }`}
                      >
                        {dictationResult.accuracyPercent}%
                      </div>
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-[#EEF5E8] border border-[#C6D9B7] px-2 py-0.5 font-arabic-cairo text-[10px] font-bold text-[#244316]">
                            {LEVEL_LABELS[dictLvl].ar} · {dictRubric.badgeAr}
                          </span>
                        </div>
                        <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#1F2718]">
                          {dictationResult.summaryAr}
                        </p>
                        <p className="text-xs text-[#5A6552]">{dictationResult.summaryEn}</p>
                        <p dir="rtl" lang="ar" className={`font-arabic-cairo text-[11px] font-semibold ${
                          dictationResult.accuracyPercent > 80 ? 'text-[#244316]' : 'text-[#9A6F14]'
                        }`}>
                          {dictationResult.accuracyPercent > 80
                            ? 'تجاوزت 80% — لن يتكرر هذا العنصر في جلسة الإملاء الحالية.'
                            : 'الدرجة ≤ 80% — سيبقى هذا العنصر ضمن المراجعة في الجلسة.'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Strengths first */}
                  {dictationResult.strengthAr && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-3.5 py-2.5 text-xs text-[#244316]">
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="space-y-0.5 min-w-0">
                        <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold">
                          ما أتقنته أولاً: {dictationResult.strengthAr}
                        </p>
                        {dictationResult.strengthEn && (
                          <p className="text-[11px] text-[#355A23]">{dictationResult.strengthEn}</p>
                        )}
                      </div>
                    </div>
                  )}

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

                  {/* Level-calibrated I'rab / endings check */}
                  {dictationResult.advisoryIrabAr && (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-0.5 ${
                        dictLvl === 'intermediate'
                          ? 'border-[#E8C97A] bg-[#FEF9EC] text-[#6E4F0E]'
                          : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-arabic-cairo font-bold">
                          {dictLvl === 'intermediate'
                            ? 'ملاحظة إعرابية إرشادية · بدون خصم على الدرجة'
                            : 'دقة الإعراب وأواخر الكلمات'}
                        </span>
                        <span className="text-[10px] font-semibold opacity-80">
                          {dictLvl === 'intermediate'
                            ? 'Advisory only · Zero score impact'
                            : 'Scored endings & hamza'}
                        </span>
                      </div>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo">
                        {dictationResult.advisoryIrabAr}
                      </p>
                      {dictationResult.advisoryIrabEn && (
                        <p className="text-[11px] opacity-80">{dictationResult.advisoryIrabEn}</p>
                      )}
                    </div>
                  )}

                  <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3.5 py-2.5 text-xs text-[#3F4A37] space-y-1">
                    <div>
                      <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold text-[#2D3B22]">
                        {activeDictation.focusNoteAr}
                      </span>
                      <span className="mx-1.5 text-[#9A6F14]">·</span>
                      <span>{activeDictation.focusNoteEn}</span>
                    </div>
                    {dictationResult.nextStepTipAr && (
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] font-semibold text-[#2D3B22] pt-1 border-t border-[#E6ECE0]">
                        نصيحة للارتقاء: {dictationResult.nextStepTipAr}
                      </p>
                    )}
                  </div>
                </div>
                );
              })()}
            </div>
          )}

          {!dictationCompletedView && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => handleNextDictation(-1)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] whitespace-nowrap cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Previous · السابق</span>
              </button>
              <button
                type="button"
                onClick={() => handleNextDictation(1)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
              >
                <span>Next Prompt · التالي</span>
                <ArrowRight className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
              </button>
            </div>
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* MODE 3: Sound-Alike Pairs ("المتشابهات") + "اختبرني"                 */}
      {/* =================================================================== */}
      {activeMode === 'pairs' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-col gap-3.5 border-b border-[#EEF2E9] pb-4">
            <div className="w-full min-w-0 space-y-1">
              <h2
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-[clamp(1.125rem,2.3vw,1.35rem)] font-bold text-[#2D3B22]"
              >
                المتشابهات الصوتية
              </h2>
              <p className="text-xs sm:text-[13px] text-[#5A6552] leading-relaxed">
                Master similar-sounding Arabic word pairs, then test your ear in «اختبرني».
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {pairsSubMode === 'practice' && (
                <>
                  <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] p-1">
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
                          {lvl === 'all' ? 'الكل · All' : `${LEVEL_LABELS[lvl].ar} · ${LEVEL_LABELS[lvl].en}`}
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
                    <span className="font-arabic-cairo">توليد المزيد · More</span>
                  </button>
                </>
              )}

              {pairsSubMode === 'practice' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!hasPairsTestMe) {
                      handleAttemptUnlock(REWARD_AUDIO_PAIRS_TEST_ME_ID, startSoundAlikeTest);
                      return;
                    }
                    startSoundAlikeTest();
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
                >
                  {!hasPairsTestMe ? (
                    <Lock className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Award className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span className="font-arabic-cairo">اختبرني · Test Me</span>
                  {!hasPairsTestMe && (
                    <span className="rounded bg-[#FACC15] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1F2718]">
                      {pairsTestMePrice} · Unlock
                    </span>
                  )}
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
            <div className="grid gap-4 lg:grid-cols-2">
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

                  <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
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

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                playClip(clipIdNormal, entry.speechTextAr || entry.wordAr, {
                                  rate: activeRate,
                                  mode: 'word',
                                  vocalizedText: entry.wordAr,
                                })
                              }
                              className={`flex-1 inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                playingId === clipIdNormal
                                  ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#2D3B22]'
                              }`}
                            >
                              {playingId === clipIdNormal ? (
                                <AudioWaveform size="xs" state="playing" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span className="font-arabic-cairo">استماع · Listen</span>
                            </button>
                            <SpeechSpeedControl
                              rate={activeRate}
                              onChange={handleStudioSpeedChange}
                              variant="compact"
                              lockedRates={!hasSlowSpeed ? [0.75] : []}
                              lockedRateCost={slowSpeedPrice}
                              onLockedRateSelect={() =>
                                handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                                  handleStudioSpeedChange(0.75)
                                )
                              }
                            />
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
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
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
                        <div className="inline-flex items-center gap-2">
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
                            className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                              playingId === `test-q-n-${testQuestionIdx}`
                                ? 'bg-[#D4A338] text-[#1F2718]'
                                : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                            }`}
                          >
                            {playingId === `test-q-n-${testQuestionIdx}` ? (
                              <AudioWaveform size="xs" state="playing" />
                            ) : (
                              <Volume2 className="h-4 w-4" aria-hidden="true" />
                            )}
                            <span className="font-arabic-cairo">اسمع · Listen</span>
                          </button>
                          <SpeechSpeedControl
                            rate={activeRate}
                            onChange={handleStudioSpeedChange}
                            variant="compact"
                            lockedRates={!hasSlowSpeed ? [0.75] : []}
                            lockedRateCost={slowSpeedPrice}
                            onLockedRateSelect={() =>
                              handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                                handleStudioSpeedChange(0.75)
                              )
                            }
                          />
                        </div>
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
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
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
          <div className="flex flex-col gap-3.5 border-b border-[#EEF2E9] pb-4">
            <div className="w-full min-w-0 space-y-1">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-[clamp(1.125rem,2.3vw,1.35rem)] font-bold text-[#2D3B22]"
                >
                  الاستماع وتقييم النطق
                </h2>
                <span className="text-xs font-semibold text-[#9A6F14]">
                  · Listen &amp; Pronounce Check
                </span>
              </div>
              <p className="text-xs sm:text-[13px] text-[#5A6552] leading-relaxed">
                {drillSubTab === 'listen_choose'
                  ? 'Listen to Arabic speech first, then pick the matching meaning or natural response.'
                  : 'Read full sentences aloud adapted to your level and review your word-level fluency score.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] p-1">
                <button
                  type="button"
                  onClick={() => {
                    stopAllAudioPlayback();
                    setDrillSubTab('listen_choose');
                    setLcSelectedOpt(null);
                    setLcRevealAudioText(false);
                    selectDiverseLcItem({ excludeCurrent: true, allowAutoReplenish: false });
                  }}
                  className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    drillSubTab === 'listen_choose'
                      ? 'bg-[#2D3B22] text-[#FACC15]'
                      : 'text-[#3F4A37] hover:text-[#1F2718]'
                  }`}
                >
                  <span className="font-arabic-cairo">استمع واختر · Listen</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopAllAudioPlayback();
                    if (!hasSentenceEval) {
                      handleAttemptUnlock(REWARD_AUDIO_SENTENCE_EVAL_ID, () => {
                        setDrillSubTab('sentence_reading');
                        setSrEval(null);
                        setSrManualInput('');
                        selectDiverseSrItem({ excludeCurrent: true, allowAutoReplenish: false });
                      });
                      return;
                    }
                    setDrillSubTab('sentence_reading');
                    setSrEval(null);
                    setSrManualInput('');
                    selectDiverseSrItem({ excludeCurrent: true, allowAutoReplenish: false });
                  }}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    drillSubTab === 'sentence_reading'
                      ? 'bg-[#2D3B22] text-[#FACC15]'
                      : !hasSentenceEval
                        ? 'border border-dashed border-[#D4A338]/70 bg-[#FEF9EC] text-[#6E4F0E] hover:bg-[#FBF3DC]'
                        : 'text-[#3F4A37] hover:text-[#1F2718]'
                  }`}
                >
                  {!hasSentenceEval && (
                    <Lock className="h-3 w-3 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                  )}
                  <span className="font-arabic-cairo">قراءة الجمل · Read</span>
                  {!hasSentenceEval && (
                    <span className="rounded bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                      {sentenceEvalPrice} · Unlock
                    </span>
                  )}
                </button>
              </div>

              {drillSubTab === 'listen_choose' && (
                <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] p-1">
                  <button
                    type="button"
                    onClick={() => setLcKind('words')}
                    className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      lcKind === 'words' || !hasDrillSentences
                        ? 'bg-[#2D3B22] text-[#FACC15]'
                        : 'text-[#3F4A37] hover:text-[#1F2718]'
                    }`}
                  >
                    <span className="font-arabic-cairo">كلمات · Words</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!hasDrillSentences) {
                        handleAttemptUnlock(REWARD_AUDIO_DRILL_SENTENCES_ID, () =>
                          setLcKind('sentences')
                        );
                        return;
                      }
                      setLcKind('sentences');
                    }}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      lcKind === 'sentences' && hasDrillSentences
                        ? 'bg-[#2D3B22] text-[#FACC15]'
                        : !hasDrillSentences
                          ? 'border border-dashed border-[#D4A338]/70 bg-[#FEF9EC] text-[#6E4F0E] hover:bg-[#FBF3DC]'
                          : 'text-[#3F4A37] hover:text-[#1F2718]'
                    }`}
                  >
                    {!hasDrillSentences && (
                      <Lock className="h-3 w-3 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                    )}
                    <span className="font-arabic-cairo">جمل · Sentences</span>
                    {!hasDrillSentences && (
                      <span className="rounded bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                        {drillSentencesPrice} · Unlock
                      </span>
                    )}
                  </button>
                </div>
              )}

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
                ) : (drillSubTab === 'sentence_reading' ||
                    (drillSubTab === 'listen_choose' && lcKind === 'sentences')) &&
                  !hasGenMoreSentences ? (
                  <Lock className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span className="font-arabic-cairo">توليد المزيد · More</span>
                {(drillSubTab === 'sentence_reading' ||
                  (drillSubTab === 'listen_choose' && lcKind === 'sentences')) &&
                  !hasGenMoreSentences && (
                    <span className="rounded bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                      {genMoreSentencesPrice} · Unlock
                    </span>
                  )}
              </button>
            </div>
          </div>

          {drillSubTab === 'listen_choose' ? (
            (lcCompletedView || (generatingMoreFor === 'listen_choose' && lcSessionStats.allMastered)) ? (
              <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-6 sm:p-8 text-center space-y-4">
                {generatingMoreFor === 'listen_choose' ? (
                  <>
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF5E8] text-[#2D3B22]">
                      <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                        جاري جلب أسئلة استماع جديدة لمستوى {LEVEL_LABELS[practiceLevel].ar}...
                      </h3>
                      <p className="text-xs text-[#5A6552]">Generating fresh listening prompts now.</p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]">
                      <Award className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                        أحسنت! أجبت على جميع أسئلة الاستماع الحالية بنجاح
                      </h3>
                      <p className="text-xs text-[#5A6552]">
                        Completed items will not repeat in this session.
                      </p>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-semibold text-[#244316] pt-1">
                        المتقن: {lcSessionStats.masteredInPoolCount} / {lcPool.length}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                      <button
                        type="button"
                        disabled={generatingMoreFor === 'listen_choose'}
                        onClick={() => void handleGenerateMore('listen_choose')}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {lcKind === 'sentences' && !hasGenMoreSentences ? (
                          <Lock className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span className="font-arabic-cairo">توليد أسئلة جديدة · Generate More</span>
                        {lcKind === 'sentences' && !hasGenMoreSentences && (
                          <span className="rounded bg-[#FACC15] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1F2718]">
                            {genMoreSentencesPrice} pts · Unlock
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleResetLcSession}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-bold text-[#2D3B22] hover:border-[#2D3B22] transition-colors cursor-pointer"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        <span className="font-arabic-cairo">إعادة تعيين الجلسة · Reset Session</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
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
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums">
                      متبقٍ: <strong className="text-[#2D3B22]">{lcSessionStats.eligibleCount}</strong> · متقن:{' '}
                      <strong className="text-[#244316]">{lcSessionStats.masteredInPoolCount}</strong>/{lcPool.length}
                    </span>
                    <button
                      type="button"
                      onClick={handleResetLcSession}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">إعادة · Reset</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 text-center space-y-4">
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        playClip(`lc-n-${activeLcItem.id}`, activeLcItem.speechTextAr || activeLcItem.audioTextAr, {
                          rate: activeRate,
                          mode: lcKind === 'words' || !hasDrillSentences ? 'word' : 'sentence',
                          vocalizedText: activeLcItem.audioTextAr,
                        })
                      }
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                        playingId === `lc-n-${activeLcItem.id}`
                          ? 'bg-[#D4A338] text-[#1F2718]'
                          : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                      }`}
                    >
                      {playingId === `lc-n-${activeLcItem.id}` ? (
                        <AudioWaveform size="xs" state="playing" />
                      ) : (
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span className="font-arabic-cairo">استمع · Listen</span>
                    </button>
                    <SpeechSpeedControl
                      rate={activeRate}
                      onChange={handleStudioSpeedChange}
                      variant="compact"
                      lockedRates={!hasSlowSpeed ? [0.75] : []}
                      lockedRateCost={slowSpeedPrice}
                      onLockedRateSelect={() =>
                        handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                          handleStudioSpeedChange(0.75)
                        )
                      }
                    />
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
                        onClick={() => {
                          setLcSelectedOpt(idx);
                          const isCorrect = idx === activeLcItem.correctIndex;
                          if (isCorrect) {
                            playCorrectSfx();
                          } else {
                            playWrongSfx();
                          }
                          recordLcOutcome(
                            activeLcItem.id,
                            activeLcItem.audioTextAr,
                            isCorrect
                          );
                          awardStudioPracticePoints({
                            attemptKey: `${getLocalDayKey()}:listen-choose:${activeLcItem.id}`,
                            labelAr: 'تمرين استماع · Listen & Choose',
                            labelEn: 'Listen & Choose',
                            scorePercent: isCorrect ? 100 : 50,
                          });
                        }}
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

                {lcSelectedOpt !== null && (() => {
                  const isLcCorrect = lcSelectedOpt === activeLcItem.correctIndex;
                  const lcMasteryNoteAr = isLcCorrect
                    ? practiceLevel === 'beginner'
                      ? 'أحسنت! التقطت الفكرة الرئيسية والمعنى العام من الاستماع بوضوح.'
                      : practiceLevel === 'advanced'
                        ? 'ممتاز! ميّزت الدلالة الدقيقة وترابط التركيب في المقطع الصوتي.'
                        : 'رائع! ربطت بين نطق العبارة وسياقها اللغوي بدقة.'
                    : practiceLevel === 'beginner'
                      ? 'محاولة طيبة! أعد الاستماع للتركيز على الكلمة المفتاحية وفهم المعنى العام دون قلق من التفاصيل.'
                      : practiceLevel === 'advanced'
                        ? 'راجع السياق الدقيق وأواخر الكلمات في الجملة المسموعة لتحديد المعنى المقصود.'
                        : 'أعد الاستماع ببطء لربط الكلمات الأساسية وفهم تركيب الجملة في سياقها.';
                  return (
                  <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md border px-2 py-0.5 font-arabic-cairo text-[10px] font-bold ${
                            isLcCorrect
                              ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                              : 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A540E]'
                          }`}
                        >
                          {LEVEL_LABELS[practiceLevel].ar} · {LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].badgeAr}
                        </span>
                      </div>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-bold text-[#244316]">
                        {lcMasteryNoteAr}
                      </p>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-semibold text-[#2D3B22]">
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
                        markLcPracticed(activeLcItem.id, activeLcItem.audioTextAr);
                        selectDiverseLcItem({ excludeCurrent: true, allowAutoReplenish: true });
                      }}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Next · التالي</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                  );
                })()}
              </div>
            )
          ) : (
            /* Sentence Reading Evaluation */
            (srCompletedView || (generatingMoreFor === 'sentence_reading' && srSessionStats.allMastered)) ? (
              <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-6 sm:p-8 text-center space-y-4">
                {generatingMoreFor === 'sentence_reading' ? (
                  <>
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF5E8] text-[#2D3B22]">
                      <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                        جاري جلب جمل قراءة جديدة لمستوى {LEVEL_LABELS[practiceLevel].ar}...
                      </h3>
                      <p className="text-xs text-[#5A6552]">
                        All previous sentences scored above 80% — generating fresh reading targets.
                      </p>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]">
                      <Award className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div className="space-y-1">
                      <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                        أحسنت! قرأت جميع الجمل الحالية بنسبة تتجاوز 80%
                      </h3>
                      <p className="text-xs text-[#5A6552]">
                        Sentences scored above 80% will not repeat during this session.
                      </p>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-semibold text-[#244316] pt-1">
                        المتقن: {srSessionStats.masteredInPoolCount} / {srPool.length}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                      <button
                        type="button"
                        disabled={generatingMoreFor === 'sentence_reading'}
                        onClick={() => void handleGenerateMore('sentence_reading')}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] disabled:opacity-60 transition-colors cursor-pointer"
                      >
                        {!hasGenMoreSentences ? (
                          <Lock className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-4 w-4" aria-hidden="true" />
                        )}
                        <span className="font-arabic-cairo">توليد جمل جديدة · Generate More</span>
                        {!hasGenMoreSentences && (
                          <span className="rounded bg-[#FACC15] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1F2718]">
                            {genMoreSentencesPrice} pts · Unlock
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetPronunciationSession('sentence_reading')}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-bold text-[#2D3B22] hover:border-[#2D3B22] transition-colors cursor-pointer"
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        <span className="font-arabic-cairo">إعادة تعيين الجلسة · Reset Session</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 sm:p-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5A6552]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span>
                      Sentence Reading Fluency · قراءة الجمل —{' '}
                      <strong className="font-arabic-cairo text-[#2D3B22]">
                        {LEVEL_LABELS[practiceLevel].ar}
                      </strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums">
                      متبقٍ: <strong className="text-[#2D3B22]">{srSessionStats.eligibleCount}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums text-[#244316]">
                      متقن (&gt;80%): <strong>{srSessionStats.masteredInPoolCount}</strong>/{srPool.length}
                    </span>
                    {srSessionStats.retryCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span dir="rtl" lang="ar" className="font-arabic-cairo tabular-nums text-[#9A6F14]">
                          مراجعة (≤80%): <strong>{srSessionStats.retryCount}</strong>
                        </span>
                      </>
                    )}
                    {(activeSrItem.sourceLabel || activeSrItem.fromUserVocab) && (
                      <span className="rounded-md border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-semibold text-[#7A540E]">
                        {activeSrItem.sourceLabel || 'من مفرداتك'}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResetPronunciationSession('sentence_reading')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="font-arabic-cairo">إعادة الجلسة · Reset</span>
                  </button>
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

                <div className="rounded-xl border border-[#E8C97A]/70 bg-[#FEF9EC] px-4 py-2.5 text-xs text-[#5E4410] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1.5">
                  <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold min-w-0">
                    {activeSrItem.rhythmTipAr}
                  </span>
                  <span className="text-[11px] opacity-85 min-w-0">{activeSrItem.rhythmTipEn}</span>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        playClip(`sr-n-${activeSrItem.id}`, activeSrItem.sentenceAr, {
                          rate: activeRate,
                          mode: 'sentence',
                          vocalizedText: activeSrItem.sentenceAr,
                        })
                      }
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        playingId === `sr-n-${activeSrItem.id}`
                          ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                          : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22]'
                      }`}
                    >
                      {playingId === `sr-n-${activeSrItem.id}` ? (
                        <AudioWaveform size="xs" state="playing" />
                      ) : (
                        <Volume2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span className="font-arabic-cairo">نموذج · Model</span>
                    </button>
                    <SpeechSpeedControl
                      rate={activeRate}
                      onChange={handleStudioSpeedChange}
                      variant="compact"
                      lockedRates={!hasSlowSpeed ? [0.75] : []}
                      lockedRateCost={slowSpeedPrice}
                      onLockedRateSelect={() =>
                        handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                          handleStudioSpeedChange(0.75)
                        )
                      }
                    />
                  </div>

                  {srSpeech.isListening || audioRecorder.isRecordingAudio ? (
                    <button
                      type="button"
                      onClick={handleStopSrRecording}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#C2410C] px-5 py-2 text-xs font-bold text-white hover:bg-[#9A3412] whitespace-nowrap cursor-pointer"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span className="font-arabic-cairo">إيقاف · Stop</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStartSrRecording}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
                    >
                      <Mic className="h-4 w-4" aria-hidden="true" />
                      <span className="font-arabic-cairo">اقرأ وسجّل · Record</span>
                    </button>
                  )}

                  {activeSrSavedRecording && !(srSpeech.isListening || audioRecorder.isRecordingAudio) && (
                    <button
                      type="button"
                      onClick={() => playSavedUserAudio(activeSrSavedRecording)}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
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
                          ? 'إيقاف · Stop'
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
                            const evaluated = evaluatePronunciationAttempt(
                              activeSrItem.sentenceAr,
                              srManualInput,
                              practiceLevel
                            );
                            setSrEval(evaluated);
                            recordPronunciationOutcome(
                              activeSrItem.id,
                              activeSrItem.sentenceAr,
                              evaluated.scorePercent
                            );
                            awardStudioPracticePoints({
                              attemptKey: `${getLocalDayKey()}:sentence-reading:${activeSrItem.id}`,
                              labelAr: 'قراءة الجملة · Sentence Reading',
                              labelEn: 'Sentence Reading',
                              scorePercent: evaluated.scorePercent,
                            });
                          }
                        }}
                        className="min-h-[40px] rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        تقييم · Evaluate
                      </button>
                    </div>
                  </div>
                )}

                {srEval && (() => {
                  const srLvl = srEval.evaluationLevel || practiceLevel;
                  const srRubric = LISTENING_LEVEL_EVAL_RUBRIC[srLvl];
                  return (
                  <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-3">
                    <div className="flex items-center gap-3">
                      <span
                        className={`rounded-xl border px-3 py-1.5 font-mono text-base font-bold tabular-nums shrink-0 ${
                          srEval.scorePercent >= 85
                            ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                            : srEval.scorePercent >= 60
                              ? 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A540E]'
                              : 'border-orange-300 bg-[#FEF2E8] text-[#9A3412]'
                        }`}
                      >
                        {srEval.scorePercent}%
                      </span>
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md bg-[#EEF5E8] border border-[#C6D9B7] px-2 py-0.5 font-arabic-cairo text-[10px] font-bold text-[#244316]">
                            {LEVEL_LABELS[srLvl].ar} · {srRubric.badgeAr}
                          </span>
                        </div>
                        <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#1F2718]">
                          {srEval.summaryAr}
                        </p>
                        <p className="text-xs text-[#5A6552]">{srEval.summaryEn}</p>
                        <p dir="rtl" lang="ar" className={`font-arabic-cairo text-[11px] font-semibold ${
                          srEval.scorePercent > 80 ? 'text-[#244316]' : 'text-[#9A6F14]'
                        }`}>
                          {srEval.scorePercent > 80
                            ? srSessionStats.eligibleCount === 0
                              ? 'تجاوزت 80%! أتممت الجمل الحالية — اضغط «الجملة التالية» لجلب جمل جديدة أو إعادة التعيين.'
                              : 'تجاوزت 80% — لن تتكرر هذه الجملة في الجلسة الحالية.'
                            : 'الدرجة ≤ 80% — ستعود هذه الجملة للمراجعة لاحقاً في الجلسة.'}
                        </p>
                      </div>
                    </div>

                    {srEval.strengthAr && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-3.5 py-2.5 text-xs text-[#244316]">
                        <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="space-y-0.5 min-w-0">
                          <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold">
                            ما أتقنته أولاً: {srEval.strengthAr}
                          </p>
                          {srEval.strengthEn && (
                            <p className="text-[11px] text-[#355A23]">{srEval.strengthEn}</p>
                          )}
                        </div>
                      </div>
                    )}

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

                    {srEval.advisoryIrabAr && (
                      <div
                        className={`rounded-xl border px-3.5 py-2.5 text-xs space-y-0.5 ${
                          srLvl === 'intermediate'
                            ? 'border-[#E8C97A] bg-[#FEF9EC] text-[#6E4F0E]'
                            : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-arabic-cairo font-bold">
                            {srLvl === 'intermediate'
                              ? 'ملاحظة إعرابية إرشادية · بدون خصم على الدرجة'
                              : 'تقييم الإعراب وأواخر الكلمات'}
                          </span>
                          <span className="text-[10px] font-semibold opacity-80">
                            {srLvl === 'intermediate'
                              ? 'Advisory only · Zero score impact'
                              : 'Scored I’rab & Endings'}
                          </span>
                        </div>
                        <p dir="rtl" lang="ar" className="font-arabic-cairo">
                          {srEval.advisoryIrabAr}
                        </p>
                        {srEval.advisoryIrabEn && (
                          <p className="text-[11px] opacity-80">{srEval.advisoryIrabEn}</p>
                        )}
                      </div>
                    )}

                    {srEval.nextStepTipAr && (
                      <div className="flex items-start gap-2 rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3.5 py-2.5 text-xs text-[#3F4A37]">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 mt-0.5 text-[#9A6F14]" aria-hidden="true" />
                        <div className="space-y-0.5 min-w-0">
                          <p dir="rtl" lang="ar" className="font-arabic-cairo font-semibold text-[#2D3B22]">
                            نصيحة للارتقاء: {srEval.nextStepTipAr}
                          </p>
                          {srEval.nextStepTipEn && (
                            <p className="text-[11px] text-[#5A6552]">{srEval.nextStepTipEn}</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })()}

                {activeSrSavedRecording && !(srSpeech.isListening || audioRecorder.isRecordingAudio) && (
                  <PronunciationComparePanel
                    recording={activeSrSavedRecording}
                    activeRateLabel={activeRateLabel}
                    speechRate={activeRate}
                    onChangeSpeechRate={handleStudioSpeedChange}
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

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => handleMoveSr(-1)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] whitespace-nowrap cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Previous · السابق</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveSr(1)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
                  >
                    <span>Next Sentence · الجملة التالية</span>
                    <ArrowRight className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )
          )}
        </section>
      )}

      {/* =================================================================== */}
      {/* MODE 5: Free Arabic Speaking ("تكلّم / قل شيئاً")                   */}
      {/* =================================================================== */}
      {activeMode === 'free' && (
        <section className="rounded-3xl border border-[#DCE5D3] bg-white p-5 sm:p-7 shadow-xs space-y-6">
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3.5 border-b border-[#EEF2E9] pb-4">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-[clamp(1.125rem,2.3vw,1.35rem)] font-bold text-[#2D3B22]"
                >
                  تكلم / قل شيئاً
                </h2>
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#C6D9B7] bg-[#EEF5E8] px-2.5 py-0.5 font-arabic-cairo text-[11px] font-bold text-[#244316]">
                  <span>{LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].badgeAr}</span>
                  <span className="text-[#5A6552] font-semibold">
                    · {LISTENING_LEVEL_EVAL_RUBRIC[practiceLevel].irabRuleAr}
                  </span>
                </span>
              </div>
              <p className="text-xs sm:text-[13px] text-[#5A6552] leading-relaxed">
                Speak freely in Arabic about any story, news, or daily thought — get gentle, practical feedback tailored to your active level.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">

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
                كيف تتحدث؟
              </span>
            </button>
            </div>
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
                        className="rounded-xl border border-[#DCE5D3] bg-white p-3.5 space-y-2.5"
                      >
                        <div className="w-full space-y-1">
                          <p
                            dir="rtl"
                            lang="ar"
                            className="w-full font-arabic-scheherazade text-2xl font-bold text-[#1F2718] leading-relaxed text-right break-words"
                          >
                            {phrase.ar}
                          </p>
                          <p className="w-full font-mono text-[11px] text-[#9A6F14] break-words">
                            {phrase.translit}
                          </p>
                          <p className="w-full text-xs text-[#5A6552] leading-snug">
                            {phrase.en}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 border-t border-[#EEF2E9] pt-2">
                          <SpeechSpeedControl
                            rate={activeRate}
                            onChange={handleStudioSpeedChange}
                            variant="compact"
                            lockedRates={!hasSlowSpeed ? [0.75] : []}
                            lockedRateCost={slowSpeedPrice}
                            onLockedRateSelect={() =>
                              handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                                handleStudioSpeedChange(0.75)
                              )
                            }
                          />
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
                            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                              playingId === `guide-${phrase.id}`
                                ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718]'
                                : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#2D3B22]'
                            }`}
                          >
                            {playingId === `guide-${phrase.id}` ? (
                              <AudioWaveform size="xs" state="playing" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>اسمع · Play</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFreeManualDraft((prev) =>
                                prev.trim() ? `${prev.trim()} ${phrase.speechAr}` : phrase.speechAr
                              );
                            }}
                            title="Insert phrase into draft box"
                            className="inline-flex min-h-[36px] items-center rounded-lg border border-[#DCE5D3] bg-[#EEF2E9] px-3 py-1 text-xs font-semibold text-[#2D3B22] hover:bg-[#DCE5D3] whitespace-nowrap cursor-pointer touch-manipulation"
                          >
                            استخدمها · Use
                          </button>
                        </div>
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
              {!(isStartingFreeSpeaking || freeSpeech.isListening || audioRecorder.isRecordingAudio) ? (
                <button
                  type="button"
                  onClick={handleStartFreeSpeaking}
                  disabled={freeEvaluating || freeTranscribing || isStartingFreeSpeaking}
                  className="inline-flex min-h-[52px] items-center gap-3 rounded-2xl bg-[#2D3B22] px-7 py-3.5 text-sm font-bold text-[#FACC15] hover:bg-[#3B4D2B] disabled:opacity-60 transition-colors shadow-md whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  {freeTranscribing ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                      <span className="font-arabic-cairo text-base">جارٍ استخراج النص من التسجيل...</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-5 w-5" aria-hidden="true" />
                      <span className="font-arabic-cairo text-base">تحدّث · Start Speaking</span>
                    </>
                  )}
                </button>
              ) : (
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <div className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2.5 text-xs font-semibold text-[#2D3B22]">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
                    <span className="font-arabic-cairo">
                      {isStartingFreeSpeaking ? 'جارٍ تهيئة الميكروفون...' : 'جارٍ الاستماع لك...'}
                    </span>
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
                    onClick={() => void handleFinishFreeSpeaking()}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#C2410C] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#9A3412] transition-colors shadow-sm whitespace-nowrap cursor-pointer touch-manipulation"
                  >
                    <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                    <span className="font-arabic-cairo">إنهاء · Finish</span>
                  </button>
                </div>
              )}

              {/* Live Transcript Preview while recording */}
              {(isStartingFreeSpeaking || freeSpeech.isListening || audioRecorder.isRecordingAudio) && (
                <div className="w-full max-w-2xl rounded-2xl border border-[#DCE5D3] bg-white p-4 text-right min-h-[76px] shadow-xs">
                  <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl text-[#1F2718] leading-relaxed">
                    {freeSpeech.combinedTranscript ||
                      (isStartingFreeSpeaking
                        ? 'جارٍ تهيئة الميكروفون وبدء التسجيل...'
                        : 'تحدّث بطبيعتك باللغة العربية... يتم تسجيل صوتك الآن، وسيتم تحويله وتقييمه فور الضغط على إنهاء.')}
                  </p>
                </div>
              )}
            </div>

            {/* Graceful Error / Unsupported Mic Fallback */}
            {(() => {
              const neitherSupported =
                !freeSpeech.isSupported && !audioRecorder.isAudioRecordingSupported;
              const speechErrActive =
                Boolean(freeSpeech.errorMessage) &&
                freeSpeech.errorKind !== 'unsupported' &&
                !audioRecorder.isRecordingAudio;
              const showNotice =
                neitherSupported ||
                Boolean(audioRecorder.recorderError) ||
                Boolean(freeHintNotice) ||
                speechErrActive;
              if (!showNotice) return null;

              const arNotice =
                audioRecorder.recorderErrorCode === 'permission-denied'
                  ? 'تم رفض إذن الميكروفون. يرجى السماح بالوصول للميكروفون من إعدادات المتصفح ثم إعادة المحاولة.'
                  : audioRecorder.recorderErrorCode === 'not-found'
                    ? 'لم يتم العثور على ميكروفون متصل بجهازك. تأكد من توصيل الميكروفون ثم حاول مجدداً.'
                    : audioRecorder.recorderErrorCode === 'busy'
                      ? 'الميكروفون مشغول حالياً في تطبيق أو تبويب آخر. أغلقه ثم أعد المحاولة أو اكتب النص أدناه.'
                      : freeHintNotice ||
                        (speechErrActive ? freeSpeech.errorMessage?.ar : undefined) ||
                        audioRecorder.recorderError ||
                        'التسجيل الصوتي غير مدعوم في هذا المتصفح — يمكنك كتابة حديثك بالعربية أدناه للحصول على نفس التقييم اللطيف.';

              const enNotice =
                audioRecorder.recorderError ||
                (speechErrActive ? freeSpeech.errorMessage?.en : undefined) ||
                (neitherSupported
                  ? 'Audio capture is not supported in this browser; type your Arabic sentences below for evaluation.'
                  : undefined);

              return (
                <div role="status" className="rounded-2xl border border-[#E8C97A] bg-[#FEF9EC] p-4 space-y-2 text-xs text-[#6E4F0E]">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 shrink-0 text-[#C2410C] mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#1F2718]">
                        {arNotice}
                      </p>
                      {enNotice && <p>{enNotice}</p>}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Editable Transcript / Manual Fallback Composer */}
            {!(freeSpeech.isListening || audioRecorder.isRecordingAudio) && (
              <div className="space-y-2.5 pt-2 border-t border-[#EEF2E9]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="free-speech-transcript"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2D3B22] min-w-0 flex-1"
                  >
                    <PenLine className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                    <span>النص الملتقط أو المسودة · Spoken Transcript (editable if needed):</span>
                  </label>
                  {(freeManualDraft || freeEvaluation) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFreeManualDraft('');
                        setFreeEvaluation(null);
                        setFreeHintNotice(null);
                        audioRecorder.clearRecorderError();
                        freeSpeech.reset();
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#5A6552] hover:text-[#2D3B22] whitespace-nowrap cursor-pointer"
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
                    disabled={freeEvaluating || freeTranscribing}
                    onClick={() => void runFreeEvaluation(freeManualDraft || freeSpeech.transcript)}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-white hover:bg-[#3B4D2B] disabled:opacity-60 whitespace-nowrap cursor-pointer"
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
                speechRate={activeRate}
                onChangeSpeechRate={handleStudioSpeedChange}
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
          {freeEvaluation && (() => {
            const freeLvl = freeEvaluation.evaluationLevel || practiceLevel;
            const freeRubric = LISTENING_LEVEL_EVAL_RUBRIC[freeLvl];
            return (
            <div className="space-y-5">
              {freeEvaluation.notice && (
                <div className="rounded-xl border border-[#E8C97A] bg-[#FEF9EC] px-4 py-2.5 text-xs text-[#6E4F0E]">
                  {freeEvaluation.notice}
                </div>
              )}

              {/* Encouragement + Clarity Score + Strengths First */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]">
                      <span className="font-mono text-lg font-bold tabular-nums leading-none">
                        {freeEvaluation.clarityScore}%
                      </span>
                      <span className="text-[10px] font-semibold mt-0.5">وضوح</span>
                    </div>
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-md bg-[#EEF5E8] border border-[#C6D9B7] px-2 py-0.5 font-arabic-cairo text-[10px] font-bold text-[#244316]">
                          {LEVEL_LABELS[freeLvl].ar} · {freeRubric.badgeAr}
                        </span>
                        <span className="text-[11px] text-[#5A6552]">{freeRubric.irabRuleAr}</span>
                      </div>
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                        {freeEvaluation.encouragementAr}
                      </p>
                      <p className="text-xs text-[#5A6552]">{freeEvaluation.encouragementEn}</p>
                    </div>
                  </div>
                </div>

                {/* Strengths mastered first */}
                {freeEvaluation.strengthsAr && freeEvaluation.strengthsAr.length > 0 && (
                  <div className="rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] p-3.5 space-y-1.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#244316]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="font-arabic-cairo">ما أتقنته أولاً · What You Mastered First</span>
                    </div>
                    <ul className="space-y-1 text-xs text-[#244316]">
                      {freeEvaluation.strengthsAr.map((item, idx) => (
                        <li key={`str-${idx}`} className="space-y-0.5">
                          <p dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
                            • {item}
                          </p>
                          {freeEvaluation.strengthsEn?.[idx] && (
                            <p className="text-[11px] text-[#355A23] pl-2">
                              {freeEvaluation.strengthsEn[idx]}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Transcribed Speech */}
                <div className="rounded-xl border border-[#DCE5D3] bg-white p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#5A6552]">
                      كلامك بالعربية · Transcribed Speech
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          playClip('free-transcript', freeEvaluation.transcriptAr, {
                            rate: activeRate,
                            mode: 'sentence',
                            vocalizedText: freeEvaluation.transcriptAr,
                          })
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#2D3B22] hover:text-[#9A6F14] whitespace-nowrap cursor-pointer"
                      >
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>استماع · Listen</span>
                      </button>
                      <SpeechSpeedControl
                        rate={activeRate}
                        onChange={handleStudioSpeedChange}
                        variant="compact"
                        lockedRates={!hasSlowSpeed ? [0.75] : []}
                        lockedRateCost={slowSpeedPrice}
                        onLockedRateSelect={() =>
                          handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                            handleStudioSpeedChange(0.75)
                          )
                        }
                      />
                    </div>
                  </div>
                  <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-2xl leading-relaxed text-[#1F2718]">
                    {freeEvaluation.transcriptAr}
                  </p>
                </div>
              </div>

              {/* Pronunciation Check: ONLY unclear/error words */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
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
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div dir="rtl" className="flex items-center gap-2 font-arabic-scheherazade text-xl font-bold">
                            <span className="text-[#9A3412] line-through decoration-1">
                              {issue.spokenWordAr}
                            </span>
                            <span className="text-xs text-[#5A6552]">←</span>
                            <span className="text-[#2D3B22]">{issue.targetWordAr}</span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <SpeechSpeedControl
                              rate={activeRate}
                              onChange={handleStudioSpeedChange}
                              variant="compact"
                              lockedRates={!hasSlowSpeed ? [0.75] : []}
                              lockedRateCost={slowSpeedPrice}
                              onLockedRateSelect={() =>
                                handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                                  handleStudioSpeedChange(0.75)
                                )
                              }
                            />
                            <button
                              type="button"
                              onClick={() =>
                                playClip(`free-word-${idx}`, stripFinalIrabForSpeech(issue.targetWordAr), {
                                  rate: activeRate,
                                  mode: 'word',
                                  vocalizedText: issue.targetWordAr,
                                })
                              }
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] whitespace-nowrap cursor-pointer"
                            >
                              <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                              <span>اسمع · Listen</span>
                            </button>
                          </div>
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

              {/* Sentence Structure Check: Lockable via Rewards (90 pts) while Pronunciation Clarity stays 100% free */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                    سلامة الجمل والتعبير · Natural Phrasing
                  </h3>
                  {!hasNaturalPhrasing ? (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-[#E8C97A] bg-[#FEF9EC] px-2 py-0.5 text-[11px] font-bold text-[#7A5710] tabular-nums">
                      <Lock className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                      <span>{naturalPhrasingPrice} · Locked</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-[#C6D9B7] bg-[#EEF5E8] px-2 py-0.5 text-[11px] font-bold text-[#244316]">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>مفتوح · Unlocked</span>
                    </span>
                  )}
                </div>

                {!hasNaturalPhrasing ? (
                  <div className="rounded-xl border border-[#E8C97A] bg-[#FEF9EC] p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#2D3B22]">
                          افتح تحليل الصياغة الطبيعية واقتراحات تحسين الجمل
                        </p>
                        <p className="text-xs text-[#5A6552]">
                          {freeEvaluation.sentenceSuggestions.length > 0
                            ? `${freeEvaluation.sentenceSuggestions.length} phrasing suggestion(s) ready — unlock once for ${naturalPhrasingPrice} points to reveal natural Arabic alternatives.`
                            : `Unlock once for ${naturalPhrasingPrice} points to check sentence flow and reveal natural Arabic phrasing alternatives.`}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAttemptUnlock(REWARD_AUDIO_NATURAL_PHRASING_ID)}
                        className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="font-arabic-cairo tabular-nums">
                          فتح · Unlock ({naturalPhrasingPrice})
                        </span>
                      </button>
                    </div>
                    {studioUnlockNotice && !studioUnlockNotice.ok && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E8C97A] bg-white px-3 py-2 text-xs text-[#6E4F0E]">
                        <span className="font-semibold">{studioUnlockNotice.text}</span>
                        {onOpenDailyMissions && (
                          <button
                            type="button"
                            onClick={() => {
                              setStudioUnlockNotice(null);
                              onOpenDailyMissions();
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
                          >
                            <Sparkles className="h-3 w-3" aria-hidden="true" />
                            <span>اكسب نقاطاً · Daily Missions</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : freeEvaluation.sentenceSuggestions.length === 0 ? (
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
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-[#2D3B22]">
                                صياغة عربية طبيعية · Natural Arabic:
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <SpeechSpeedControl
                                  rate={activeRate}
                                  onChange={handleStudioSpeedChange}
                                  variant="compact"
                                  lockedRates={!hasSlowSpeed ? [0.75] : []}
                                  lockedRateCost={slowSpeedPrice}
                                  onLockedRateSelect={() =>
                                    handleAttemptUnlock(REWARD_AUDIO_SLOW_SPEED_ID, () =>
                                      handleStudioSpeedChange(0.75)
                                    )
                                  }
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    playClip(`free-sent-${idx}`, item.naturalAlternativeAr, {
                                      rate: activeRate,
                                      mode: 'sentence',
                                      vocalizedText: item.naturalAlternativeAr,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2D3B22] hover:text-[#9A6F14] whitespace-nowrap cursor-pointer"
                                >
                                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>اسمع · Listen</span>
                                </button>
                              </div>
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

              {/* Level-Calibrated I'rab & Endings Feedback (Advisory-only in Intermediate, Scored in Advanced) */}
              {freeLvl !== 'beginner' && (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#2D3B22]">
                      الإعراب وأواخر الكلمات · I&apos;rab &amp; Endings
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-0.5 text-[11px] font-bold ${
                        freeLvl === 'intermediate'
                          ? 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A5710]'
                          : 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                      }`}
                    >
                      {freeLvl === 'intermediate'
                        ? 'ملاحظة إرشادية · بدون خصم على الدرجة'
                        : 'مؤثر في الدرجة · Scored in Advanced'}
                    </span>
                  </div>

                  {!freeEvaluation.irabAdvisoryNotes || freeEvaluation.irabAdvisoryNotes.length === 0 ? (
                    <div className="flex items-center gap-2.5 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-4 py-3 text-xs text-[#244316]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <p dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
                        {freeLvl === 'intermediate'
                          ? 'تراكيبك وأواخر كلماتك سليمة — ولا يُخصم أي جزء من الدرجة على الإعراب في المستوى المتوسط.'
                          : 'أواخر الكلمات والتطابق الإعرابي منضبطة وجميلة في كلامك.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {freeEvaluation.irabAdvisoryNotes.map((item, idx) => (
                        <div
                          key={`irab-${idx}`}
                          className={`rounded-xl border p-3.5 space-y-1.5 ${
                            freeLvl === 'intermediate'
                              ? 'border-[#E8C97A] bg-[#FEF9EC]'
                              : 'border-[#DCE5D3] bg-[#FAFBF8]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div dir="rtl" className="flex flex-wrap items-center gap-2 font-arabic-scheherazade text-xl font-bold">
                              <span className="text-[#7A540E]">{item.phraseAr}</span>
                              <span className="text-xs text-[#5A6552]">←</span>
                              <span className="text-[#244316]">{item.suggestedFormAr}</span>
                            </div>
                            <span className="text-[10px] font-semibold text-[#6E4F0E]">
                              {item.affectedScore ? 'مؤثر في التقييم' : 'إرشادية فقط · بدون خصم'}
                            </span>
                          </div>
                          <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-semibold text-[#2D3B22]">
                            {item.noteAr}
                          </p>
                          <p className="text-[11px] text-[#5A6552]">{item.noteEn}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Compact Practical Next Step Tip */}
              {freeEvaluation.nextStepTipAr && (
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] px-4 py-3 text-xs text-[#3F4A37]">
                  <Sparkles className="h-4 w-4 shrink-0 mt-0.5 text-[#9A6F14]" aria-hidden="true" />
                  <div className="space-y-0.5 min-w-0">
                    <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#2D3B22]">
                      نصيحة عملية للارتقاء: {freeEvaluation.nextStepTipAr}
                    </p>
                    {freeEvaluation.nextStepTipEn && (
                      <p className="text-[11px] text-[#5A6552]">{freeEvaluation.nextStepTipEn}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
            );
          })()}
        </section>
      )}
    </div>
  );
}
