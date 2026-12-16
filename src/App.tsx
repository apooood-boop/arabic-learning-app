import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  CheckCircle2,
  Clock,
  Coins,
  Compass,
  Flame,
  GraduationCap,
  History,
  Layers,
  LogIn,
  MessageSquareHeart,
  NotebookPen,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  Video,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { ActivityCalendar7Days } from './components/ActivityCalendar7Days';
import { AddLessonModal } from './components/AddLessonModal';
import { AuthModal } from './components/AuthModal';
import { BadgesDrawer } from './components/BadgesDrawer';
import { computeWordsToday } from './components/DailyGoalCard';
import { DailyMissionsModal } from './components/DailyMissionsModal';
import { DesktopSidebar } from './components/DesktopSidebar';
import { EditLessonModal, type EditLessonSaveResult } from './components/EditLessonModal';
import { ExamsView } from './components/ExamsView';
import { FeedbackModal } from './components/FeedbackModal';
import { LandingPage } from './components/LandingPage';
import { LessonReader } from './components/LessonReader';
import { ListeningPronunciationView } from './components/ListeningPronunciationView';
import { MobileBottomNav } from './components/MobileBottomNav';
import { Navbar } from './components/Navbar';
import { NotesDrawer, type SaveNoteResult } from './components/NotesDrawer';
import { PracticeScope } from './components/PracticeMode';
import { CompactShopBadgeEmblem, FramedUserAvatar } from './components/ProfileBadgeVisual';
import { isCardDueForQuickStudy, QuickStudyModal } from './components/QuickStudyModal';
import { ReadingHistoryView } from './components/ReadingHistoryView';
import { RewardsShopModal } from './components/RewardsShopModal';
import { stopAllAppAudio } from './utils/audioManager';
import { updateActiveArabicPlaybackRate } from './utils/arabic';
import {
  getDefaultSpeechRateForLevel,
  normalizeSpeechRate,
  SPEECH_RATE_MANUAL_STORAGE_KEY,
  SPEECH_RATE_STORAGE_KEY,
  type SpeechSpeedValue,
} from './components/SpeechSpeedControl';
import { SplashOverlay } from './components/SplashOverlay';
import { StreakConfettiCanvas } from './components/StreakConfettiCanvas';
import { StreakSparkBurst } from './components/StreakSparkBurst';
import { UserManagementModal } from './components/UserManagementModal';
import { VocabularyView } from './components/VocabularyView';
import { type VocabPronounceAwardResult } from './components/VocabPronounceChallenge';
import { DailyStudyLog, WeeklyVocabChart } from './components/WeeklyVocabChart';
import {
  ActiveWordSelection,
  WordCompareState,
  WordContextMenu,
} from './components/WordContextMenu';
import { buildResilientWordAnalysis, lookupFallbackWord } from './data/fallbackLexicon';
import { SAMPLE_LESSONS } from './data/lessons';
import { ReferralShareCard } from './components/ReferralShareCard';
import {
  appendPointEarningEntries,
  AUDIO_MASTERY_BONUS_POINTS,
  AUDIO_PRACTICE_POINTS,
  canClaimDailyLoginBonus,
  computeOpeningBalanceFromProgress,
  DAILY_GOAL_POINTS,
  DEFAULT_REWARDS_WALLET,
  DEFAULT_STREAK_FREEZE_STATE,
  EXAM_CHALLENGE_BONUS_POINTS,
  EXAM_COMPLETED_POINTS,
  EXAM_HIGH_SCORE_BONUS_POINTS,
  FREE_BASELINE_FONT,
  FREE_BASELINE_THEME,
  getDailyLoginPointsForStreak,
  getShopItemForFont,
  getShopItemForTheme,
  isDoublePointsActive,
  LEARNED_WORD_POINTS,
  LESSON_COMPLETED_POINTS,
  MAX_STREAK_FREEZE_CHARGES,
  MILESTONE_POINTS_BONUS,
  MISSION_PRACTICE_10_WORDS_POINTS,
  MISSION_QUICK_STUDY_POINTS,
  MISSION_READ_2_LESSONS_POINTS,
  QUICK_STUDY_SESSION_POINTS,
  REFERRAL_BONUS_POINTS,
  REWARD_2X_POINTS_PASS_ID,
  REWARD_CUSTOM_READING_PACK_ID,
  REWARD_EXTRA_QUIZ_CREDITS_ID,
  REWARD_VOCAB_MORE_EXAMPLES_ID,
  REWARDS_SHOP_CATALOG,
  VOCAB_PRONOUNCE_CHALLENGE_POINTS,
  VOCAB_PRONOUNCE_DAILY_MAX_COUNT,
  WELCOME_GIFT_POINTS,
} from './data/rewardsCatalog';
import { getQalamRankInfo, type QalamRankDefinition } from './data/qalamRanks';
import {
  getMilestoneForTarget,
  isDailyStreakMilestoneDay,
  parseLocalDateKeyToTs,
  shiftLocalDateKey,
  STREAK_MILESTONES,
} from './data/streakMilestones';
import { useLocalStorage } from './hooks/useLocalStorage';
import {
  ActiveTab,
  AdminPointGrantRecord,
  ArabicFontStyle,
  AuthUser,
  DetectedArabicPhrase,
  Lesson,
  NoteContextTag,
  PointEarningEntry,
  PracticeStatus,
  ProficiencyLevel,
  ReaderPreferences,
  ReaderTheme,
  ReadingHistoryItem,
  RewardShopItem,
  RewardsWalletState,
  SentencePair,
  SrsRating,
  StreakFreezeState,
  StudyNote,
  StudyStreak,
  UnlockedStreakBadge,
  VocabCard,
  WordAnalysis,
} from './types/arabic';
import {
  ADMIN_GRANT_UPDATED_EVENT,
  canEditLessons,
  consumeLocalPendingAdminGrants,
  getActiveUser,
  getUserInitials,
  isAdminUser,
  logoutUser,
  refreshActiveUserFromCloud,
  syncAuthUserFromSupabaseSession,
} from './utils/auth';
import {
  normalizeReadingTheme,
  readStoredReadingTheme,
  writeStoredReadingTheme,
} from './utils/readerTheme';
import { isValidUuid, toDeterministicUuid } from './utils/uuid';
import {
  runDailyCurriculumAgent,
  runOnDemandCurriculumAgent,
} from './utils/dailyCurriculumAgent';
import {
  consumePendingRecoveryEvent,
  getSupabaseClient,
  hasSupabaseAuthRedirectInUrl,
  isSupabaseConfigured,
} from './utils/supabaseClient';
import {
  canUserDeleteLesson,
  canUserViewPublishedLesson,
  deleteLessonFromCloudWithResult,
  deleteStudyNoteFromCloud,
  deleteVocabCardFromCloud,
  deleteVocabCardsFromCloud,
  fetchLessonsFromCloudDetailed,
  fetchPendingAdminPointGrantsFromCloud,
  fetchStudyNotesFromCloud,
  fetchUserProgressFromCloud,
  fetchVocabCardsFromCloud,
  isPrivilegedLessonRole,
  markAdminPointGrantsClaimedInCloud,
  resolveLessonPublicFlag,
  upsertLessonToCloudWithResult,
  upsertStudyNotesToCloud,
  upsertStudyNoteToCloud,
  upsertUserProgressToCloud,
  upsertVocabCardsToCloudWithResult,
} from './utils/supabaseSync';
import {
  applySmartPartialTashkeel,
  cleanWordEdgePunctuation,
  countArabicWords,
  getArabicFontClass,
  invalidateCachedArabicAudio,
  LEVEL_LABELS,
  normalizeArabicWord,
  normalizeStandaloneArabicKey,
  normalizeStandaloneVocabWord,
  stripFinalIrabForSpeech,
  stripTashkeel,
} from './utils/arabic';
import { playMilestoneOrSuccessSfx, playWordSavedSfx } from './utils/uiSounds';
import {
  analyzeArabicWordClient,
  fetchMoreWordExamplesClient,
  isFakePlaceholderTranslation,
} from './utils/geminiClient';
import {
  AppNavigationRoute,
  clearNavigationPersistence,
  clearUrlHash,
  DEFAULT_EXAMS_SUBSTATE,
  DEFAULT_HISTORY_SUBSTATE,
  DEFAULT_LISTENING_SUBSTATE,
  DEFAULT_NAVIGATION_ROUTE,
  DEFAULT_SECTION_SUBSTATES,
  DEFAULT_VOCABULARY_SUBSTATE,
  ExamsSubState,
  HistorySubState,
  ListeningSubState,
  NavSection,
  parseHashToRoute,
  readSavedScrollY,
  readSavedVocabViewMode,
  resolveInitialNavigation,
  saveRouteToSession,
  saveScrollY,
  saveSectionSubStatesToSession,
  SectionSubStates,
  serializeRouteToHash,
  syncUrlHash,
  validateRouteAgainstLessons,
  VocabularySubState,
} from './utils/navigationState';

const DEFAULT_PREFERENCES: ReaderPreferences = {
  showTashkeel: true,
  fontSize: 32,
  fontStyle: 'scheherazade',
  speechRate: 1,
  readingTheme: 'light',
};

function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getYesterdayDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return getLocalDateKey(d);
}

function getLocalTimeGreeting(date = new Date()): 'صباح الخير' | 'مساء الخير' {
  return date.getHours() < 12 ? 'صباح الخير' : 'مساء الخير';
}

function resolveGreetingDisplayName(user: AuthUser | null): string | null {
  if (!user || user.isGuest) return null;
  const normalizedName =
    typeof user.name === 'string' ? user.name.replace(/\s+/g, ' ').trim() : '';
  if (normalizedName) {
    return normalizedName;
  }
  const emailLocal =
    typeof user.email === 'string' && user.email.includes('@')
      ? user.email.split('@')[0].replace(/\s+/g, ' ').trim()
      : '';
  return emailLocal || null;
}

const INITIAL_COMPARE_STATE: WordCompareState = {
  isOpen: false,
  loading: false,
  sentence: null,
  analysis: null,
  notFoundInLesson: false,
  error: null,
};

function stripProcliticsForLessonMatch(normWord: string): string {
  let w = normWord;
  if (/^[وفبكل]/.test(w) && w.length >= 4) {
    w = w.slice(1);
  }
  if (w.startsWith('ال') && w.length >= 5) {
    w = w.slice(2);
  }
  return w;
}

function findAlternateContextInLesson(
  lessonText: string,
  targetWord: string,
  currentSentence: string
): string | null {
  if (!lessonText.trim() || !targetWord.trim()) return null;

  const targetNorm = normalizeArabicWord(targetWord);
  const targetStand = normalizeStandaloneArabicKey(targetWord);
  const targetStem = stripProcliticsForLessonMatch(targetStand || targetNorm);
  if (!targetNorm) return null;

  const normalizeSentenceKey = (s: string) =>
    stripTashkeel(s)
      .replace(/\s+/g, ' ')
      .trim();

  const currentNorm = normalizeSentenceKey(currentSentence);
  const rawSentences = lessonText
    .split(/(?<=[.؟!؛])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  for (const candidate of rawSentences) {
    const candidateNorm = normalizeSentenceKey(candidate);
    if (!candidateNorm || candidateNorm === currentNorm) continue;

    const tokens = candidate.split(/\s+/);
    const hasMatch = tokens.some((rawTok) => {
      const parsed = cleanWordEdgePunctuation(rawTok);
      if (!parsed.isArabicWord) return false;
      const tokNorm = normalizeArabicWord(parsed.core);
      const tokStand = normalizeStandaloneArabicKey(parsed.core);
      if (!tokNorm) return false;
      if (tokNorm === targetNorm || tokStand === targetStand) return true;
      if (targetStem.length >= 3) {
        const tokStem = stripProcliticsForLessonMatch(tokStand || tokNorm);
        return tokStem === targetStem;
      }
      return false;
    });

    if (hasMatch) {
      return candidate;
    }
  }

  return null;
}

function mergeUniqueExamples(base: SentencePair[], additions: SentencePair[]): SentencePair[] {
  const seen = new Set<string>();
  const result: SentencePair[] = [];
  const normKey = (s: string) =>
    stripTashkeel(s)
      .replace(/[.,،؛:؟!«»"'()[\]\-—]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

  for (const ex of [...base, ...additions]) {
    if (!ex?.arabic?.trim()) continue;
    const key = normKey(ex.arabic);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(ex);
  }
  return result;
}

const STARTER_VOCAB_CARDS: VocabCard[] = [
  {
    id: 'starter-qahwa',
    normalizedKey: normalizeArabicWord('القهوةُ'),
    word: 'القهوةُ',
    wordWithTashkeel: 'القهوةُ',
    partOfSpeech: 'Noun',
    transliteration: 'al-qahwa',
    englishMeaning: 'the coffee',
    examples: [
      {
        arabic: 'رائحةُ القهوةِ العربيّةِ تملأُ أرجاءَ المطبخِ.',
        english: 'The aroma of Arabic coffee fills the corners of the kitchen.',
      },
      {
        arabic: 'يجتمعُ الأصدقاءُ لشربِ القهوةِ وتبادلِ الأخبارِ.',
        english: 'Friends gather to drink coffee and exchange news.',
      },
    ],
    lessonId: 'beg-morning-market',
    lessonTitle: 'A Morning in the Old Market',
    level: 'beginner',
    status: 'needs_review',
    tags: ['Daily Life', 'Food & Drink'],
    createdAt: 1700000000001,
    source: 'lexicon',
  },
  {
    id: 'starter-hikma',
    normalizedKey: normalizeArabicWord('الحكمةُ'),
    word: 'الحكمةُ',
    wordWithTashkeel: 'الحكمةُ',
    partOfSpeech: 'Noun',
    transliteration: 'al-ḥikma',
    englishMeaning: 'wisdom',
    examples: [
      {
        arabic: 'تأتي الحكمةُ منَ التّأمّلِ والتّجاربِ الطّويلةِ.',
        english: 'Wisdom comes from reflection and long experiences.',
      },
      {
        arabic: 'سمّيتْ دارُ العلمِ في بغدادَ ببيْتِ الحكمةِ.',
        english: 'The center of learning in Baghdad was named the House of Wisdom.',
      },
    ],
    lessonId: 'int-house-of-wisdom',
    lessonTitle: 'The House of Wisdom in Baghdad',
    level: 'intermediate',
    status: 'needs_review',
    tags: ['Culture & History'],
    createdAt: 1700000000002,
    source: 'lexicon',
  },
  {
    id: 'starter-saada',
    normalizedKey: normalizeArabicWord('السّعادةُ'),
    word: 'السّعادةُ',
    wordWithTashkeel: 'السّعادةُ',
    partOfSpeech: 'Noun',
    transliteration: 'as-saʿāda',
    englishMeaning: 'happiness',
    examples: [
      {
        arabic: 'تكمنُ السّعادةُ الحقيقيّةُ في القناعةِ والعطاءِ.',
        english: 'True happiness lies in contentment and generosity.',
      },
      {
        arabic: 'شعرتِ الطّالبةُ بالسّعادةِ عندَ استلامِ شهادتِها.',
        english: 'The student felt happiness upon receiving her certificate.',
      },
    ],
    lessonId: 'beg-family-garden',
    lessonTitle: 'Our Family Garden',
    level: 'beginner',
    status: 'learned',
    tags: ['Daily Life', 'Feelings'],
    createdAt: 1700000000003,
    source: 'lexicon',
  },
];

function migrateLegacyGuestStorage() {
  if (typeof window === 'undefined') return;
  try {
    const pairs: Array<[string, string]> = [
      ['qalam_vocab_cards', 'qalam_vocab_cards_v2::guest-demo'],
      ['qalam_study_streak', 'qalam_study_streak_v2::guest-demo'],
      ['qalam_daily_study_logs', 'qalam_daily_study_logs_v2::guest-demo'],
      ['qalam_selected_level', 'qalam_selected_level_v2::guest-demo'],
      ['qalam_reading_history', 'qalam_reading_history_v2::guest-demo'],
    ];
    for (const [legacyKey, nextKey] of pairs) {
      const legacyVal = window.localStorage.getItem(legacyKey);
      if (legacyVal && !window.localStorage.getItem(nextKey)) {
        window.localStorage.setItem(nextKey, legacyVal);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

migrateLegacyGuestStorage();

const DELETED_VOCAB_IDS_PREFIX = 'qalam_deleted_vocab_ids_v1';
const DELETED_NOTE_IDS_PREFIX = 'qalam_deleted_note_ids_v1';
const SYNCED_VOCAB_IDS_PREFIX = 'qalam_synced_vocab_ids_v1';
const SYNCED_NOTE_IDS_PREFIX = 'qalam_synced_note_ids_v1';
const STARTER_VOCAB_IDS = new Set(STARTER_VOCAB_CARDS.map((card) => card.id));

function readIdSetFromStorage(prefix: string, scope: string): Set<string> {
  if (typeof window === 'undefined' || !scope) return new Set();
  try {
    const raw = window.localStorage.getItem(`${prefix}::${scope}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0))
      : new Set();
  } catch {
    return new Set();
  }
}

function writeIdSetToStorage(prefix: string, scope: string, ids: Iterable<string>) {
  if (typeof window === 'undefined' || !scope) return;
  try {
    const unique = Array.from(new Set(ids)).slice(-1000);
    window.localStorage.setItem(`${prefix}::${scope}`, JSON.stringify(unique));
  } catch {
    // Ignore storage errors
  }
}

function addIdToStorageSet(prefix: string, scope: string, id: string) {
  if (!id) return;
  const current = readIdSetFromStorage(prefix, scope);
  if (!current.has(id)) {
    current.add(id);
    writeIdSetToStorage(prefix, scope, current);
  }
}

function removeIdFromStorageSet(prefix: string, scope: string, id: string) {
  if (!id) return;
  const current = readIdSetFromStorage(prefix, scope);
  if (current.delete(id)) {
    writeIdSetToStorage(prefix, scope, current);
  }
}

function hasStoredKey(key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
}

function migrateGuestDataToAccount(targetUserId: string) {
  if (typeof window === 'undefined' || !targetUserId || targetUserId === 'guest-demo') return;
  try {
    // Carry over tombstones so items deleted in guest mode stay deleted after signing in
    for (const tombstonePrefix of [DELETED_VOCAB_IDS_PREFIX, DELETED_NOTE_IDS_PREFIX]) {
      const guestIds = readIdSetFromStorage(tombstonePrefix, 'guest-demo');
      if (guestIds.size > 0) {
        const targetIds = readIdSetFromStorage(tombstonePrefix, targetUserId);
        for (const id of guestIds) targetIds.add(id);
        writeIdSetToStorage(tombstonePrefix, targetUserId, targetIds);
      }
    }

    const prefixes = [
      'qalam_vocab_cards_v2',
      'qalam_reading_history_v2',
      'qalam_study_streak_v2',
      'qalam_daily_study_logs_v2',
      'qalam_daily_goal_v2',
      'qalam_study_notes_v2',
      'qalam_selected_level_v2',
    ];
    for (const prefix of prefixes) {
      const guestVal = window.localStorage.getItem(`${prefix}::guest-demo`);
      const targetKey = `${prefix}::${targetUserId}`;
      const existingTarget = window.localStorage.getItem(targetKey);
      const isTargetEmpty =
        existingTarget === null || existingTarget === '[]' || existingTarget === '{}';
      if (guestVal && guestVal !== '[]' && guestVal !== '{}' && isTargetEmpty) {
        window.localStorage.setItem(targetKey, guestVal);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => getActiveUser());
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register' | 'forgot' | 'recovery'>('login');
  const [authModalEmail, setAuthModalEmail] = useState('');
  const [authModalNotice, setAuthModalNotice] = useState<string | null>(null);
  const [authModalError, setAuthModalError] = useState<string | null>(null);

  const sessionScope = currentUser ? currentUser.id : 'guest-demo';
  // Role/Auth Access Control: only signed-in non-guest users can add/manage custom content
  const canAddContent = Boolean(currentUser && !currentUser.isGuest);
  // Role/Auth Access Control: only admin or moderator roles can edit lessons across levels
  const canEditAnyLesson = canEditLessons(currentUser);

  const [customLessons, setCustomLessons] = useLocalStorage<Lesson[]>(
    'qalam_custom_lessons',
    []
  );
  const [generatingDailyDrafts, setGeneratingDailyDrafts] = useState(false);
  const [dailyCurriculumNotice, setDailyCurriculumNotice] = useState<string | null>(null);

  const initialNavRef = useRef<ReturnType<typeof resolveInitialNavigation> | null>(null);
  if (initialNavRef.current === null) {
    const initialVisibleCustom = customLessons.filter((l) =>
      canUserViewPublishedLesson(l, currentUser)
    );
    const initialLessons = [...initialVisibleCustom, ...SAMPLE_LESSONS];
    const initialLessonIds = new Set(initialLessons.map((l) => l.id));
    initialNavRef.current = resolveInitialNavigation(
      Boolean(currentUser),
      sessionScope,
      initialLessonIds
    );
  }

  const [activeTab, setActiveTab] = useState<ActiveTab>(initialNavRef.current.route.tab);
  const [activeNavSection, setActiveNavSection] = useState<NavSection>(
    initialNavRef.current.route.navSection
  );
  const [sectionSubStates, setSectionSubStates] = useState<SectionSubStates>(
    initialNavRef.current.subStates
  );
  const [activeHeroSwitch, setActiveHeroSwitch] = useState<
    'levels' | 'practice' | 'notes' | 'addText' | null
  >(() => (initialNavRef.current?.route.navSection === 'levels' ? 'levels' : null));
  const [selectedLevel, setSelectedLevel] = useLocalStorage<ProficiencyLevel>(
    `qalam_selected_level_v2::${sessionScope}`,
    'beginner'
  );
  const [vocabCards, setVocabCards] = useLocalStorage<VocabCard[]>(
    `qalam_vocab_cards_v2::${sessionScope}`,
    STARTER_VOCAB_CARDS
  );
  const [readingHistory, setReadingHistory] = useLocalStorage<ReadingHistoryItem[]>(
    `qalam_reading_history_v2::${sessionScope}`,
    []
  );
  const [preferences, setPreferences] = useLocalStorage<ReaderPreferences>(
    'qalam_reader_prefs',
    DEFAULT_PREFERENCES
  );
  // Persistent localStorage translation cache for 0ms repeat lookups
  const [analysisCache, setAnalysisCache] = useLocalStorage<Record<string, WordAnalysis>>(
    'qalam_word_cache_v2',
    {}
  );
  // Daily study streak persisted per user session
  const [studyStreak, setStudyStreak] = useLocalStorage<StudyStreak>(
    `qalam_study_streak_v2::${sessionScope}`,
    { count: 0, lastActivityDate: null }
  );
  const [celebratedMilestone, setCelebratedMilestone] = useLocalStorage<{
    target: number;
    date: string;
  } | null>(`qalam_streak_milestone_celebrated_v1::${sessionScope}`, null);
  const [unlockedBadges, setUnlockedBadges] = useLocalStorage<UnlockedStreakBadge[]>(
    `qalam_streak_badges_v1::${sessionScope}`,
    []
  );
  const [confettiPlayedMilestone, setConfettiPlayedMilestone] = useLocalStorage<{
    target: number;
    date: string;
  } | null>(`qalam_streak_confetti_played_v1::${sessionScope}`, null);
  const [streakConfettiKey, setStreakConfettiKey] = useState(0);
  const streakConfettiCounterRef = useRef(0);
  const [streakSparkKey, setStreakSparkKey] = useState(0);
  const streakSparkCounterRef = useRef(0);
  const triggerStreakSpark = useCallback(() => {
    streakSparkCounterRef.current += 1;
    setStreakSparkKey(streakSparkCounterRef.current);
  }, []);
  const [streakUnlockToast, setStreakUnlockToast] = useState<{
    target: number;
    rewardEn: string;
    rewardAr: string;
  } | null>(null);
  // Daily vocabulary learning logs for weekly progress chart per user session
  const [dailyLogs, setDailyLogs] = useLocalStorage<Record<string, DailyStudyLog>>(
    `qalam_daily_study_logs_v2::${sessionScope}`,
    {}
  );
  // Daily word target for My Daily Goal module per user session
  const [dailyWordGoal, setDailyWordGoal] = useLocalStorage<number>(
    `qalam_daily_goal_v2::${sessionScope}`,
    5
  );
  const [studyNotes, setStudyNotes] = useLocalStorage<StudyNote[]>(
    `qalam_study_notes_v2::${sessionScope}`,
    []
  );
  const [streakFreezeState, setStreakFreezeState] = useLocalStorage<StreakFreezeState>(
    `qalam_streak_freezes_v1::${sessionScope}`,
    DEFAULT_STREAK_FREEZE_STATE
  );
  const [rewardsWallet, setRewardsWallet] = useLocalStorage<RewardsWalletState>(
    `qalam_rewards_wallet_v1::${sessionScope}`,
    DEFAULT_REWARDS_WALLET
  );
  const [eveningReminderMuted, setEveningReminderMuted] = useLocalStorage<boolean>(
    `qalam_evening_reminder_muted_v1::${sessionScope}`,
    false
  );
  const [eveningReminderDismissedDate, setEveningReminderDismissedDate] = useLocalStorage<
    string | null
  >(`qalam_evening_reminder_dismissed_v1::${sessionScope}`, null);

  const [activeLessonId, setActiveLessonId] = useState<string | null>(
    initialNavRef.current.route.lessonId
  );
  const [practiceScopeRequest, setPracticeScopeRequest] = useState<{
    scope: PracticeScope;
    seq: number;
  }>({ scope: 'all', seq: 0 });
  const [isAddLessonOpen, setIsAddLessonOpen] = useState(false);
  const [editingLesson, setEditingLesson] = useState<Lesson | null>(null);
  const [isQuickStudyOpen, setIsQuickStudyOpen] = useState(false);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [isBadgesOpen, setIsBadgesOpen] = useState(false);
  const [isRewardsShopOpen, setIsRewardsShopOpen] = useState(false);
  const [isDailyMissionsOpen, setIsDailyMissionsOpen] = useState(false);
  const [isUserManagementOpen, setIsUserManagementOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);
  const [notesContext, setNotesContext] = useState<NoteContextTag | null>(null);
  const [apiNotice, setApiNotice] = useState<string | null>(null);
  const [audioToast, setAudioToast] = useState<string | null>(null);
  const [lessonToast, setLessonToast] = useState<{ ok: boolean; message: string } | null>(null);
  const [pointsToast, setPointsToast] = useState<{
    points: number;
    labelAr: string;
    labelEn: string;
    badgeText?: string;
  } | null>(null);
  const [rankUpToast, setRankUpToast] = useState<QalamRankDefinition | null>(null);
  const [freezeNoticeDismissedDate, setFreezeNoticeDismissedDate] = useState<string | null>(null);
  const [isAfter8Pm, setIsAfter8Pm] = useState<boolean>(() => new Date().getHours() >= 20);
  const [vocabDeleteError, setVocabDeleteError] = useState<string | null>(null);
  const [vocabToast, setVocabToast] = useState<{
    wordAr: string;
    meaning: string;
    alreadySaved?: boolean;
  } | null>(null);
  const [resolvedCloudUserId, setResolvedCloudUserId] = useState<string | null>(null);
  const [publishNotice, setPublishNotice] = useState<{
    lessonId: string;
    title: string;
    levelEn: string;
    levelAr: string;
  } | null>(null);

  // Word Context Menu State
  const [wordSelection, setWordSelection] = useState<ActiveWordSelection | null>(null);
  const [popoverMode, setPopoverMode] = useState<'menu' | 'translation'>('menu');
  const [wordAnalysis, setWordAnalysis] = useState<WordAnalysis | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [savingVocab, setSavingVocab] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [compareState, setCompareState] = useState<WordCompareState>(INITIAL_COMPARE_STATE);
  const [extraExamplesLoading, setExtraExamplesLoading] = useState(false);
  const [extraExamplesNotice, setExtraExamplesNotice] = useState<string | null>(null);
  const activeWordSelectionRef = useRef<ActiveWordSelection | null>(null);
  activeWordSelectionRef.current = wordSelection;

  // In-flight deduplication map for background prefetching
  const inFlightRequests = useRef<Map<string, Promise<WordAnalysis>>>(new Map());
  const levelsSectionRef = useRef<HTMLElement | null>(null);
  const customLessonsRef = useRef<Lesson[]>(customLessons);
  const audioToastTimerRef = useRef<number | null>(null);
  const lessonToastTimerRef = useRef<number | null>(null);
  const vocabToastTimerRef = useRef<number | null>(null);
  const pendingInitialScrollRef = useRef<number>(initialNavRef.current.restoreScrollY);
  const hasRestoredInitialScrollRef = useRef<boolean>(
    initialNavRef.current.restoreScrollY <= 0
  );
  const hasInitializedRouteSyncRef = useRef<boolean>(false);
  const isSyncingFromHistoryRef = useRef<boolean>(false);
  const lastSyncedPrimaryRouteRef = useRef<AppNavigationRoute>(initialNavRef.current.route);

  useEffect(() => {
    customLessonsRef.current = customLessons;
  }, [customLessons]);

  useEffect(() => {
    try {
      const isManualRate =
        window.localStorage.getItem(SPEECH_RATE_MANUAL_STORAGE_KEY) === 'true';
      let nextRate = getDefaultSpeechRateForLevel(selectedLevel);
      if (isManualRate) {
        const storedRaw = window.localStorage.getItem(SPEECH_RATE_STORAGE_KEY);
        if (storedRaw !== null) {
          const parsed = Number(storedRaw);
          if (Number.isFinite(parsed)) {
            nextRate = normalizeSpeechRate(parsed);
          }
        }
      }
      window.localStorage.setItem(SPEECH_RATE_STORAGE_KEY, String(nextRate));

      const storedTheme = readStoredReadingTheme();
      const nextTheme = storedTheme ?? normalizeReadingTheme(preferences.readingTheme);
      writeStoredReadingTheme(nextTheme);

      setPreferences((prev) => {
        if (prev.speechRate === nextRate && prev.readingTheme === nextTheme) {
          return prev;
        }
        return {
          ...prev,
          speechRate: nextRate,
          readingTheme: nextTheme,
        };
      });
    } catch {
      // Ignore storage errors
    }
    // Initialize speech rate & reading theme persistence once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpdatePreferences = useCallback(
    (updater: ReaderPreferences | ((prev: ReaderPreferences) => ReaderPreferences)) => {
      setPreferences((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        const normalizedRate = normalizeSpeechRate(next.speechRate);
        const normalizedTheme = normalizeReadingTheme(next.readingTheme);
        try {
          window.localStorage.setItem(SPEECH_RATE_STORAGE_KEY, String(normalizedRate));
          if (normalizedRate !== prev.speechRate) {
            window.localStorage.setItem(SPEECH_RATE_MANUAL_STORAGE_KEY, 'true');
          }
        } catch {
          // Ignore storage errors
        }
        writeStoredReadingTheme(normalizedTheme);
        return normalizedRate === next.speechRate && normalizedTheme === next.readingTheme
          ? next
          : { ...next, speechRate: normalizedRate, readingTheme: normalizedTheme };
      });
    },
    [setPreferences]
  );

  const handleChangeSpeechRate = useCallback(
    (nextRate: SpeechSpeedValue) => {
      const normalized = normalizeSpeechRate(nextRate);
      updateActiveArabicPlaybackRate(normalized);
      try {
        window.localStorage.setItem(SPEECH_RATE_STORAGE_KEY, String(normalized));
        window.localStorage.setItem(SPEECH_RATE_MANUAL_STORAGE_KEY, 'true');
      } catch {
        // Ignore storage errors
      }
      setPreferences((prev) =>
        prev.speechRate === normalized ? prev : { ...prev, speechRate: normalized }
      );
    },
    [setPreferences]
  );

  const showVocabToast = useCallback(
    (toast: { wordAr: string; meaning: string; alreadySaved?: boolean }) => {
      setVocabToast(toast);
      if (vocabToastTimerRef.current !== null) {
        window.clearTimeout(vocabToastTimerRef.current);
      }
      vocabToastTimerRef.current = window.setTimeout(() => {
        setVocabToast(null);
        vocabToastTimerRef.current = null;
      }, 4200);
    },
    []
  );

  const showLessonToast = useCallback((ok: boolean, message: string) => {
    setLessonToast({ ok, message });
    if (lessonToastTimerRef.current !== null) {
      window.clearTimeout(lessonToastTimerRef.current);
    }
    lessonToastTimerRef.current = window.setTimeout(() => {
      setLessonToast(null);
      lessonToastTimerRef.current = null;
    }, 6000);
  }, []);

  useEffect(() => {
    const handleTtsNotice = (event: Event) => {
      const custom = event as CustomEvent<{ message?: string }>;
      if (custom.detail?.message) {
        setAudioToast(custom.detail.message);
        if (audioToastTimerRef.current !== null) {
          window.clearTimeout(audioToastTimerRef.current);
        }
        audioToastTimerRef.current = window.setTimeout(() => {
          setAudioToast(null);
          audioToastTimerRef.current = null;
        }, 5500);
      }
    };
    const handleQuotaNotice = (event: Event) => {
      const custom = event as CustomEvent<{ message?: string }>;
      if (custom.detail?.message) {
        setApiNotice(custom.detail.message);
      }
    };

    window.addEventListener('qalam:tts-notice', handleTtsNotice);
    window.addEventListener('qalam:quota-notice', handleQuotaNotice);
    return () => {
      window.removeEventListener('qalam:tts-notice', handleTtsNotice);
      window.removeEventListener('qalam:quota-notice', handleQuotaNotice);
      if (audioToastTimerRef.current !== null) {
        window.clearTimeout(audioToastTimerRef.current);
      }
      if (lessonToastTimerRef.current !== null) {
        window.clearTimeout(lessonToastTimerRef.current);
      }
      if (vocabToastTimerRef.current !== null) {
        window.clearTimeout(vocabToastTimerRef.current);
      }
    };
  }, []);

  // Listen for Supabase Auth email verification & password recovery callbacks
  useEffect(() => {
    if (typeof window === 'undefined' || !isSupabaseConfigured()) return;
    const client = getSupabaseClient();
    if (!client) return;

    // Surface Supabase redirect error messages (e.g., expired confirmation or recovery links)
    const rawParams = `${window.location.hash.replace(/^#/, '')}&${window.location.search.replace(/^\?/, '')}`;
    const urlParams = new URLSearchParams(rawParams);
    const authErrorDesc = urlParams.get('error_description');
    if (authErrorDesc) {
      setAuthModalMode('login');
      setAuthModalEmail('');
      setAuthModalNotice(null);
      setAuthModalError(
        `رابط التحقق غير صالح أو منتهي الصلاحية (${authErrorDesc}). يرجى إعادة الطلب. · Verification or reset link is invalid or expired.`
      );
      setIsAuthModalOpen(true);
      clearUrlHash(true);
    }

    const pendingRecovery = consumePendingRecoveryEvent();
    const hasRecoveryParam =
      urlParams.get('type') === 'recovery' || pendingRecovery.active;
    if (hasRecoveryParam) {
      setAuthModalMode('recovery');
      setAuthModalEmail(pendingRecovery.email || '');
      setAuthModalError(null);
      setAuthModalNotice(
        'تم التحقق من رابط استعادة كلمة المرور. يمكنك الآن تعيين كلمة مرور جديدة لحسابك.'
      );
      setIsAuthModalOpen(true);
    }

    let isMounted = true;
    let lastFocusRefreshAt = 0;

    const applyRefreshedUser = (syncedUser: AuthUser | null, hadCallback = false) => {
      if (!isMounted || !syncedUser) return;
      setCurrentUser((prev) => {
        if (
          prev &&
          !prev.isGuest &&
          (prev.id === syncedUser.id ||
            prev.email.trim().toLowerCase() === syncedUser.email.trim().toLowerCase())
        ) {
          if (
            prev.id === syncedUser.id &&
            prev.name === syncedUser.name &&
            prev.email === syncedUser.email &&
            prev.role === syncedUser.role &&
            prev.isPrimaryOwner === syncedUser.isPrimaryOwner
          ) {
            return prev;
          }
          return syncedUser;
        }
        if (!prev || prev.isGuest || hadCallback) {
          migrateGuestDataToAccount(syncedUser.id);
          return syncedUser;
        }
        return prev;
      });
    };

    // Always hydrate authoritative role/profile from Supabase on initial load & hard page refresh
    void refreshActiveUserFromCloud(getActiveUser()).then((refreshed) => {
      applyRefreshedUser(refreshed, false);
    });

    const handleVisibilityOrFocusRefresh = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusRefreshAt < 5000) return;
      lastFocusRefreshAt = now;
      const active = getActiveUser();
      if (!active || active.isGuest) return;
      void refreshActiveUserFromCloud(active).then((refreshed) => {
        applyRefreshedUser(refreshed, false);
      });
    };

    window.addEventListener('focus', handleVisibilityOrFocusRefresh);
    document.addEventListener('visibilitychange', handleVisibilityOrFocusRefresh);

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setAuthModalMode('recovery');
        setAuthModalEmail(session?.user?.email || '');
        setAuthModalError(null);
        setAuthModalNotice(
          'تم التحقق من رابط استعادة كلمة المرور. يمكنك الآن تعيين كلمة مرور جديدة لحسابك.'
        );
        setIsAuthModalOpen(true);
        clearUrlHash(true);
        return;
      }

      if (
        (event === 'INITIAL_SESSION' ||
          event === 'SIGNED_IN' ||
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED') &&
        session?.user
      ) {
        const hadCallback = event === 'SIGNED_IN' && hasSupabaseAuthRedirectInUrl();
        void syncAuthUserFromSupabaseSession(session.user, session.access_token).then(
          (syncedUser) => {
            if (!isMounted || !syncedUser) return;
            applyRefreshedUser(syncedUser, hadCallback);
            if (hadCallback) {
              clearUrlHash(true);
              setIsAuthModalOpen(false);
              showLessonToast(
                true,
                'تم تأكيد بريدك الإلكتروني وتسجيل الدخول بنجاح! · Email confirmed and signed in.'
              );
            }
          }
        );
      }
    });

    return () => {
      isMounted = false;
      window.removeEventListener('focus', handleVisibilityOrFocusRefresh);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocusRefresh);
      subscription.unsubscribe();
    };
  }, [showLessonToast]);

  // Load public/authorized cloud lessons from Supabase `lessons` table
  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let isMounted = true;

    async function loadCloudLessons() {
      const res = await fetchLessonsFromCloudDetailed(currentUser);
      if (!isMounted) return;
      if (res.resolvedUserId) {
        setResolvedCloudUserId(res.resolvedUserId);
      }
      if (!res.ok) {
        console.warn('[Qalam Lessons] Supabase lessons unavailable, using local lessons:', res.error);
        return;
      }
      if (res.lessons.length === 0) return;

      setCustomLessons((local) => {
        const map = new Map<string, Lesson>();
        for (const item of res.lessons) {
          map.set(item.id, item);
        }
        for (const item of local) {
          if (!map.has(item.id)) {
            map.set(item.id, item);
          }
        }
        return Array.from(map.values()).sort(
          (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
        );
      });
    }

    void loadCloudLessons();
    return () => {
      isMounted = false;
    };
  }, [currentUser?.id, currentUser?.role, setCustomLessons]);

  // Daily Curriculum Agent: generates 1 draft per level (3/day) saved as status='draft', isPublic=false for admin review
  useEffect(() => {
    if (!currentUser || currentUser.isGuest) return;
    let isMounted = true;

    async function checkAndRunDailyCurriculum() {
      try {
        const result = await runDailyCurriculumAgent({
          existingLessons: customLessonsRef.current,
          currentUser,
          force: false,
        });
        if (!isMounted || result.skipped || result.addedLessons.length === 0) return;

        setCustomLessons((prev) => {
          const existingIds = new Set(prev.map((l) => l.id));
          const fresh = result.addedLessons.filter((l) => !existingIds.has(l.id));
          return fresh.length > 0 ? [...fresh, ...prev] : prev;
        });

        if (isAdminUser(currentUser)) {
          setDailyCurriculumNotice(
            `Daily Curriculum Agent generated ${result.addedLessons.length} draft lessons for ${result.date} (awaiting approval in Pending Drafts).`
          );
        }
      } catch (err) {
        console.warn('[Qalam Curriculum Agent] Daily check error:', err);
      }
    }

    const timer = window.setTimeout(() => {
      void checkAndRunDailyCurriculum();
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  const vocabCardsRef = useRef(vocabCards);
  vocabCardsRef.current = vocabCards;
  const studyNotesRef = useRef(studyNotes);
  studyNotesRef.current = studyNotes;
  const cloudHydratedUserIdRef = useRef<string | null>(null);
  const vocabAutoSyncTimerRef = useRef<number | null>(null);
  const notesAutoSyncTimerRef = useRef<number | null>(null);
  const skipNextVocabAutoSyncRef = useRef(false);
  const skipNextNotesAutoSyncRef = useRef(false);

  // Bi-directional Supabase Cloud Data Sync for authenticated users
  useEffect(() => {
    if (!currentUser || currentUser.isGuest || !isSupabaseConfigured()) {
      cloudHydratedUserIdRef.current = null;
      return;
    }
    const userId = currentUser.id;
    const activeAccount = currentUser;
    let isMounted = true;
    cloudHydratedUserIdRef.current = null;

    async function loadInitialCloudData() {
      try {
        const [cloudCards, cloudNotes, cloudProgress] = await Promise.all([
          fetchVocabCardsFromCloud(activeAccount),
          fetchStudyNotesFromCloud(activeAccount),
          fetchUserProgressFromCloud(userId),
        ]);

        if (!isMounted) return;

        // 1. Hydrate Vocabulary Cards without resurrecting deleted cards (local or remote-device deletions)
        if (cloudCards !== null) {
          const deletedVocabIds = readIdSetFromStorage(DELETED_VOCAB_IDS_PREFIX, userId);
          const previouslySyncedVocabIds = readIdSetFromStorage(SYNCED_VOCAB_IDS_PREFIX, userId);
          const hadSavedLocalCardsKey = hasStoredKey(`qalam_vocab_cards_v2::${userId}`);
          const treatStarterAsDeleted =
            previouslySyncedVocabIds.size > 0 ||
            cloudCards.length > 0 ||
            cloudProgress !== null ||
            !hadSavedLocalCardsKey;

          const filteredCloudCards = cloudCards.filter((c) => !deletedVocabIds.has(c.id));
          const cloudCardIds = new Set(filteredCloudCards.map((c) => c.id));
          const localSnapshot = vocabCardsRef.current;

          const unsyncedLocalCards = localSnapshot.filter((c) => {
            if (cloudCardIds.has(c.id)) return false;
            if (deletedVocabIds.has(c.id)) return false;
            // Card was previously synced to Supabase and is now absent in cloud => deleted on another device
            if (previouslySyncedVocabIds.has(c.id)) return false;
            // Do not re-inject default starter cards when user already has cloud state or a fresh device
            if (STARTER_VOCAB_IDS.has(c.id) && treatStarterAsDeleted) return false;
            return true;
          });

          const mergedCards = [...filteredCloudCards, ...unsyncedLocalCards];
          skipNextVocabAutoSyncRef.current = true;
          setVocabCards(mergedCards);
          writeIdSetToStorage(
            SYNCED_VOCAB_IDS_PREFIX,
            userId,
            filteredCloudCards.map((c) => c.id)
          );

          if (unsyncedLocalCards.length > 0) {
            void upsertVocabCardsToCloudWithResult(activeAccount, unsyncedLocalCards).then(
              (syncRes) => {
                if (syncRes.ok) {
                  const nextSynced = readIdSetFromStorage(SYNCED_VOCAB_IDS_PREFIX, userId);
                  for (const c of unsyncedLocalCards) nextSynced.add(c.id);
                  writeIdSetToStorage(SYNCED_VOCAB_IDS_PREFIX, userId, nextSynced);
                }
              }
            );
          }
        }

        // 2. Hydrate Study Notes without resurrecting deleted notes (local or remote-device deletions)
        if (cloudNotes !== null) {
          const deletedNoteIds = readIdSetFromStorage(DELETED_NOTE_IDS_PREFIX, userId);
          const previouslySyncedNoteIds = readIdSetFromStorage(SYNCED_NOTE_IDS_PREFIX, userId);

          const filteredCloudNotes = cloudNotes.filter((n) => !deletedNoteIds.has(n.id));
          const cloudNoteIds = new Set(filteredCloudNotes.map((n) => n.id));
          const localNotesSnapshot = studyNotesRef.current;

          const unsyncedLocalNotes = localNotesSnapshot.filter((n) => {
            if (cloudNoteIds.has(n.id)) return false;
            if (deletedNoteIds.has(n.id)) return false;
            // Note was previously synced to Supabase and is now absent in cloud => deleted on another device
            if (previouslySyncedNoteIds.has(n.id)) return false;
            return (n.body ?? '').trim().length > 0;
          });

          const mergedNotes = [...filteredCloudNotes, ...unsyncedLocalNotes].sort(
            (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)
          );
          skipNextNotesAutoSyncRef.current = true;
          setStudyNotes(mergedNotes);
          writeIdSetToStorage(
            SYNCED_NOTE_IDS_PREFIX,
            userId,
            filteredCloudNotes.map((n) => n.id)
          );

          if (unsyncedLocalNotes.length > 0) {
            void upsertStudyNotesToCloud(activeAccount, unsyncedLocalNotes).then((syncedOk) => {
              if (syncedOk) {
                const nextSynced = readIdSetFromStorage(SYNCED_NOTE_IDS_PREFIX, userId);
                for (const n of unsyncedLocalNotes) nextSynced.add(n.id);
                writeIdSetToStorage(SYNCED_NOTE_IDS_PREFIX, userId, nextSynced);
              }
            });
          }
        }

        if (cloudProgress) {
          if (cloudProgress.selectedLevel) setSelectedLevel(cloudProgress.selectedLevel);
          if (cloudProgress.readingHistory && cloudProgress.readingHistory.length > 0) {
            setReadingHistory(cloudProgress.readingHistory);
          }
          if (cloudProgress.studyStreak) setStudyStreak(cloudProgress.studyStreak);
          if (cloudProgress.dailyLogs && Object.keys(cloudProgress.dailyLogs).length > 0) {
            setDailyLogs((localLogs) => {
              const merged: Record<string, DailyStudyLog> = { ...localLogs };
              for (const [dateKey, cloudEntry] of Object.entries(cloudProgress.dailyLogs!)) {
                const localEntry = merged[dateKey];
                if (!localEntry) {
                  merged[dateKey] = cloudEntry;
                } else {
                  const unionIds = Array.from(
                    new Set([
                      ...(localEntry.wordIds ?? []),
                      ...(cloudEntry.wordIds ?? []),
                    ])
                  );
                  merged[dateKey] = {
                    added: Math.max(localEntry.added ?? 0, cloudEntry.added ?? 0),
                    reviewed: Math.max(localEntry.reviewed ?? 0, cloudEntry.reviewed ?? 0),
                    translated: Math.max(localEntry.translated ?? 0, cloudEntry.translated ?? 0),
                    ...(unionIds.length > 0 ? { wordIds: unionIds } : {}),
                  };
                }
              }
              return merged;
            });
          }
          if (typeof cloudProgress.dailyWordGoal === 'number') {
            setDailyWordGoal(cloudProgress.dailyWordGoal);
          }
          if (cloudProgress.readerPreferences) {
            let isManualRate = false;
            let storedLocalRate: SpeechSpeedValue | null = null;
            try {
              isManualRate =
                window.localStorage.getItem(SPEECH_RATE_MANUAL_STORAGE_KEY) === 'true';
              const rawRate = window.localStorage.getItem(SPEECH_RATE_STORAGE_KEY);
              if (isManualRate && rawRate !== null && Number.isFinite(Number(rawRate))) {
                storedLocalRate = normalizeSpeechRate(Number(rawRate));
              }
            } catch {
              storedLocalRate = null;
            }
            const hydratedLevel = cloudProgress.selectedLevel ?? selectedLevel;
            const nextRate =
              storedLocalRate ?? getDefaultSpeechRateForLevel(hydratedLevel);
            try {
              window.localStorage.setItem(SPEECH_RATE_STORAGE_KEY, String(nextRate));
            } catch {
              // Ignore storage errors
            }
            const storedLocalTheme = readStoredReadingTheme();
            const nextTheme =
              storedLocalTheme ??
              normalizeReadingTheme(
                cloudProgress.readerPreferences.readingTheme ?? preferences.readingTheme
              );
            writeStoredReadingTheme(nextTheme);
            setPreferences({
              ...cloudProgress.readerPreferences,
              speechRate: nextRate,
              readingTheme: nextTheme,
            });
          } else if (cloudProgress.selectedLevel) {
            let isManualRate = false;
            try {
              isManualRate =
                window.localStorage.getItem(SPEECH_RATE_MANUAL_STORAGE_KEY) === 'true';
            } catch {
              isManualRate = false;
            }
            if (!isManualRate) {
              const levelRate = getDefaultSpeechRateForLevel(cloudProgress.selectedLevel);
              try {
                window.localStorage.setItem(SPEECH_RATE_STORAGE_KEY, String(levelRate));
              } catch {
                // Ignore storage errors
              }
              setPreferences((prev) =>
                prev.speechRate === levelRate ? prev : { ...prev, speechRate: levelRate }
              );
            }
          }
          if (cloudProgress.rewardsWallet) {
            const cw = cloudProgress.rewardsWallet;
            setRewardsWallet((localWallet) => {
              if (!localWallet.openingBalanceGranted && cw.openingBalanceGranted) {
                return {
                  ...DEFAULT_REWARDS_WALLET,
                  ...cw,
                  ownedItemIds: Array.isArray(cw.ownedItemIds) ? cw.ownedItemIds : [],
                  claimedAdminGrantIds: Array.isArray(cw.claimedAdminGrantIds)
                    ? cw.claimedAdminGrantIds
                    : [],
                  recentEarnings: Array.isArray(cw.recentEarnings) ? cw.recentEarnings : [],
                };
              }
              const mergedOwnedIds = Array.from(
                new Set([
                  ...(localWallet.ownedItemIds ?? []),
                  ...(Array.isArray(cw.ownedItemIds) ? cw.ownedItemIds : []),
                ])
              );
              const mergedClaimedGrants = Array.from(
                new Set([
                  ...(localWallet.claimedAdminGrantIds ?? []),
                  ...(Array.isArray(cw.claimedAdminGrantIds) ? cw.claimedAdminGrantIds : []),
                ])
              );
              const mergedRewardedLearned = Array.from(
                new Set([
                  ...(localWallet.rewardedLearnedCardIds ?? []),
                  ...(Array.isArray(cw.rewardedLearnedCardIds) ? cw.rewardedLearnedCardIds : []),
                ])
              );
              const mergedRewardedLessons = Array.from(
                new Set([
                  ...(localWallet.rewardedLessonIds ?? []),
                  ...(Array.isArray(cw.rewardedLessonIds) ? cw.rewardedLessonIds : []),
                ])
              );
              const mergedRewardedMilestones = Array.from(
                new Set([
                  ...(localWallet.rewardedMilestones ?? []),
                  ...(Array.isArray(cw.rewardedMilestones) ? cw.rewardedMilestones : []),
                ])
              );
              const mergedRewardedExams = Array.from(
                new Set([
                  ...(localWallet.rewardedExamKeys ?? []),
                  ...(Array.isArray(cw.rewardedExamKeys) ? cw.rewardedExamKeys : []),
                ])
              );
              const mergedRewardedAudio = Array.from(
                new Set([
                  ...(localWallet.rewardedAudioKeys ?? []),
                  ...(Array.isArray(cw.rewardedAudioKeys) ? cw.rewardedAudioKeys : []),
                ])
              );
              const mergedRewardedMissions = Array.from(
                new Set([
                  ...(localWallet.rewardedMissionKeys ?? []),
                  ...(Array.isArray(cw.rewardedMissionKeys) ? cw.rewardedMissionKeys : []),
                ])
              );
              const mergedRewardedPronounce = Array.from(
                new Set([
                  ...(localWallet.rewardedPronounceKeys ?? []),
                  ...(Array.isArray(cw.rewardedPronounceKeys) ? cw.rewardedPronounceKeys : []),
                ])
              ).slice(-60);
              const mergedRewardedGoalDates = Array.from(
                new Set([
                  ...(localWallet.rewardedGoalDates ?? []),
                  ...(Array.isArray(cw.rewardedGoalDates) ? cw.rewardedGoalDates : []),
                ])
              );
              const nextTotalEarned = Math.max(
                Number(localWallet.totalEarned) || 0,
                Number(cw.totalEarned) || 0
              );
              const localHasMoreUnlocks = mergedOwnedIds.length > (cw.ownedItemIds?.length ?? 0);
              const nextBalance = localHasMoreUnlocks
                ? localWallet.balance
                : Math.max(Number(localWallet.balance) || 0, Number(cw.balance) || 0);
              const mergedEarningsMap = new Map<string, PointEarningEntry>();
              for (const entry of [
                ...(localWallet.recentEarnings ?? []),
                ...(Array.isArray(cw.recentEarnings) ? cw.recentEarnings : []),
              ]) {
                if (entry?.id && !mergedEarningsMap.has(entry.id)) {
                  mergedEarningsMap.set(entry.id, entry);
                }
              }
              const mergedEarnings = Array.from(mergedEarningsMap.values())
                .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
                .slice(0, 30);

              const nowDate = new Date();
              const todayLocal = getLocalDateKey(nowDate);
              const todayUtc = nowDate.toISOString().slice(0, 10);
              const cloudClaimDate = cloudProgress.lastDailyClaimDate || cw.lastDailyClaimDate;
              const localClaimDate = localWallet.lastDailyClaimDate;
              const isCloudToday = Boolean(
                cloudClaimDate && (cloudClaimDate === todayLocal || cloudClaimDate === todayUtc)
              );
              const isLocalToday = Boolean(
                localClaimDate && (localClaimDate === todayLocal || localClaimDate === todayUtc)
              );

              const cloudClaimTs = Number(cw.lastDailyLoginClaimTs) || 0;
              const localClaimTs = Number(localWallet.lastDailyLoginClaimTs) || 0;
              const isCloudClaimNewer =
                (isCloudToday && !isLocalToday) ||
                (!isLocalToday && Boolean(cloudClaimDate) && !localClaimDate) ||
                cloudClaimTs >= localClaimTs;

              const resolvedLastClaimTs = Math.max(cloudClaimTs, localClaimTs) || undefined;
              const resolvedStreakDays = isCloudClaimNewer
                ? Math.max(
                    Number(cloudProgress.dailyStreak) || 0,
                    Number(cw.dailyLoginStreakDays) || 0,
                    Number(localWallet.dailyLoginStreakDays) || 0
                  ) || 1
                : localWallet.dailyLoginStreakDays ||
                  cw.dailyLoginStreakDays ||
                  cloudProgress.dailyStreak ||
                  1;
              const resolvedLastClaimDate = isCloudClaimNewer
                ? cloudClaimDate || localClaimDate
                : localClaimDate || cloudClaimDate;

              return {
                ...DEFAULT_REWARDS_WALLET,
                ...cw,
                ...localWallet,
                balance: nextBalance,
                totalEarned: nextTotalEarned,
                openingBalanceGranted: Boolean(
                  localWallet.openingBalanceGranted || cw.openingBalanceGranted
                ),
                openingBalanceAmount: Math.max(
                  Number(localWallet.openingBalanceAmount) || 0,
                  Number(cw.openingBalanceAmount) || 0
                ),
                welcomeGiftClaimed: Boolean(
                  localWallet.welcomeGiftClaimed || cw.welcomeGiftClaimed
                ),
                lastDailyLoginClaimTs: resolvedLastClaimTs,
                lastDailyClaimDate: resolvedLastClaimDate,
                dailyLoginStreakDays: resolvedStreakDays,
                ownedItemIds: mergedOwnedIds,
                equippedShopBadgeId: localWallet.equippedShopBadgeId ?? cw.equippedShopBadgeId ?? null,
                equippedProfileFrameId:
                  localWallet.equippedProfileFrameId ?? cw.equippedProfileFrameId ?? null,
                doublePointsExpiresAt:
                  Math.max(
                    Number(localWallet.doublePointsExpiresAt) || 0,
                    Number(cw.doublePointsExpiresAt) || 0
                  ) || undefined,
                customReadingCredits: Math.max(
                  Number(localWallet.customReadingCredits) || 0,
                  Number(cw.customReadingCredits) || 0
                ),
                extraQuizCredits: Math.max(
                  Number(localWallet.extraQuizCredits) || 0,
                  Number(cw.extraQuizCredits) || 0
                ),
                claimedAdminGrantIds: mergedClaimedGrants,
                rewardedGoalDates: mergedRewardedGoalDates,
                rewardedLearnedCardIds: mergedRewardedLearned,
                rewardedLessonIds: mergedRewardedLessons,
                rewardedMilestones: mergedRewardedMilestones,
                rewardedExamKeys: mergedRewardedExams,
                rewardedAudioKeys: mergedRewardedAudio,
                rewardedMissionKeys: mergedRewardedMissions,
                rewardedPronounceKeys: mergedRewardedPronounce,
                recentEarnings: mergedEarnings,
              };
            });
          }
        } else {
          void upsertUserProgressToCloud(userId, {
            selectedLevel,
            readingHistory,
            studyStreak,
            dailyLogs,
            dailyWordGoal,
            readerPreferences: preferences,
            rewardsWallet,
            lastDailyClaimDate: rewardsWallet.lastDailyClaimDate ?? null,
            dailyStreak: rewardsWallet.dailyLoginStreakDays ?? 0,
          });
        }
      } catch (err) {
        console.warn('[Qalam Supabase] Initial cloud load error:', err);
      } finally {
        if (isMounted) {
          cloudHydratedUserIdRef.current = userId;
        }
      }
    }

    void loadInitialCloudData();

    return () => {
      isMounted = false;
    };
  }, [currentUser?.id]);

  // Cloud auto-sync when cards change
  const prevCardsRef = useRef(vocabCards);
  useEffect(() => {
    if (!currentUser || currentUser.isGuest || !isSupabaseConfigured()) return;
    if (prevCardsRef.current !== vocabCards) {
      prevCardsRef.current = vocabCards;
      if (skipNextVocabAutoSyncRef.current) {
        skipNextVocabAutoSyncRef.current = false;
        return;
      }
      if (cloudHydratedUserIdRef.current !== currentUser.id) {
        return;
      }
      const account = currentUser;
      const cardsSnapshot = vocabCards;
      if (vocabAutoSyncTimerRef.current !== null) {
        window.clearTimeout(vocabAutoSyncTimerRef.current);
      }
      vocabAutoSyncTimerRef.current = window.setTimeout(() => {
        vocabAutoSyncTimerRef.current = null;
        void upsertVocabCardsToCloudWithResult(account, cardsSnapshot).then((res) => {
          if (res.ok) {
            const nextSynced = readIdSetFromStorage(SYNCED_VOCAB_IDS_PREFIX, account.id);
            for (const c of cardsSnapshot) nextSynced.add(c.id);
            writeIdSetToStorage(SYNCED_VOCAB_IDS_PREFIX, account.id, nextSynced);
          }
        });
      }, 700);
      return () => {
        if (vocabAutoSyncTimerRef.current !== null) {
          window.clearTimeout(vocabAutoSyncTimerRef.current);
          vocabAutoSyncTimerRef.current = null;
        }
      };
    }
  }, [vocabCards, currentUser]);

  // Cloud auto-sync when notes change externally
  const prevNotesRef = useRef(studyNotes);
  useEffect(() => {
    if (!currentUser || currentUser.isGuest || !isSupabaseConfigured()) return;
    if (prevNotesRef.current !== studyNotes) {
      prevNotesRef.current = studyNotes;
      if (skipNextNotesAutoSyncRef.current) {
        skipNextNotesAutoSyncRef.current = false;
        return;
      }
      if (cloudHydratedUserIdRef.current !== currentUser.id) {
        return;
      }
      const account = currentUser;
      const notesSnapshot = studyNotes;
      if (notesAutoSyncTimerRef.current !== null) {
        window.clearTimeout(notesAutoSyncTimerRef.current);
      }
      notesAutoSyncTimerRef.current = window.setTimeout(() => {
        notesAutoSyncTimerRef.current = null;
        void upsertStudyNotesToCloud(account, notesSnapshot).then((syncedOk) => {
          if (syncedOk) {
            const nextSynced = readIdSetFromStorage(SYNCED_NOTE_IDS_PREFIX, account.id);
            for (const n of notesSnapshot) nextSynced.add(n.id);
            writeIdSetToStorage(SYNCED_NOTE_IDS_PREFIX, account.id, nextSynced);
          }
        });
      }, 700);
      return () => {
        if (notesAutoSyncTimerRef.current !== null) {
          window.clearTimeout(notesAutoSyncTimerRef.current);
          notesAutoSyncTimerRef.current = null;
        }
      };
    }
  }, [studyNotes, currentUser?.id]);

  // Cloud auto-sync when learning progress or rewards wallet changes
  useEffect(() => {
    if (!currentUser || currentUser.isGuest || !isSupabaseConfigured()) return;
    const timer = window.setTimeout(() => {
      void upsertUserProgressToCloud(currentUser.id, {
        selectedLevel,
        readingHistory,
        studyStreak,
        dailyLogs,
        dailyWordGoal,
        readerPreferences: preferences,
        rewardsWallet,
        lastDailyClaimDate: rewardsWallet.lastDailyClaimDate ?? null,
        dailyStreak: rewardsWallet.dailyLoginStreakDays ?? 0,
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    selectedLevel,
    readingHistory,
    studyStreak,
    dailyLogs,
    dailyWordGoal,
    preferences,
    rewardsWallet,
    currentUser?.id,
  ]);

  const allLessons = useMemo(() => {
    const map = new Map<string, Lesson>();
    const overriddenSampleKeys = new Set<string>();
    for (const lesson of customLessons) {
      if (canUserViewPublishedLesson(lesson, currentUser, resolvedCloudUserId)) {
        map.set(lesson.id, lesson);
        overriddenSampleKeys.add(lesson.id);
        if (lesson.sourceLessonId) {
          overriddenSampleKeys.add(lesson.sourceLessonId);
        }
      }
    }
    for (const sample of SAMPLE_LESSONS) {
      const deterministicSampleUuid = toDeterministicUuid(sample.id);
      if (
        !overriddenSampleKeys.has(sample.id) &&
        !overriddenSampleKeys.has(deterministicSampleUuid)
      ) {
        map.set(sample.id, { ...sample, isPublic: true, status: 'published' });
      }
    }
    return Array.from(map.values());
  }, [customLessons, currentUser, resolvedCloudUserId]);

  const levelCounts = useMemo<Record<ProficiencyLevel, number>>(
    () => ({
      beginner: allLessons.filter((l) => l.level === 'beginner').length,
      intermediate: allLessons.filter((l) => l.level === 'intermediate').length,
      advanced: allLessons.filter((l) => l.level === 'advanced').length,
    }),
    [allLessons]
  );

  const pendingDraftLessons = useMemo(
    () => customLessons.filter((lesson) => lesson.status === 'draft'),
    [customLessons]
  );

  const filteredLessons = useMemo(
    () => allLessons.filter((lesson) => lesson.level === selectedLevel),
    [allLessons, selectedLevel]
  );

  const activeLesson = useMemo(() => {
    if (!activeLessonId) return null;
    const direct = allLessons.find((l) => l.id === activeLessonId);
    if (direct) return direct;
    const deterministicTarget = !isValidUuid(activeLessonId)
      ? toDeterministicUuid(activeLessonId)
      : activeLessonId;
    return (
      allLessons.find(
        (l) => l.sourceLessonId === activeLessonId || l.id === deterministicTarget
      ) ?? null
    );
  }, [allLessons, activeLessonId]);

  const currentFeedbackPageContext = useMemo(() => {
    if (!currentUser) {
      return 'الصفحة الرئيسية · Landing Page';
    }
    if (activeLesson) {
      return `الدرس · Lesson: ${activeLesson.titleAr || activeLesson.titleEn}`;
    }
    if (activeTab === 'vocabulary') {
      return 'كروت الكلمات · Vocabulary';
    }
    if (activeTab === 'exams') {
      return 'الامتحانات · Exams';
    }
    if (activeTab === 'listening') {
      return 'الاستماع والنطق · Listening & Pronunciation';
    }
    if (activeTab === 'history') {
      return 'سجل القراءة · Reading History';
    }
    if (activeNavSection === 'levels') {
      return `الدروس (${LEVEL_LABELS[selectedLevel].ar}) · Lessons`;
    }
    return 'الرئيسية · Dashboard Home';
  }, [currentUser, activeLesson, activeTab, activeNavSection, selectedLevel]);

  // Restore scroll position once after reload layout settles
  useEffect(() => {
    if (!currentUser) {
      hasRestoredInitialScrollRef.current = true;
      pendingInitialScrollRef.current = 0;
      return;
    }

    const targetScrollY = pendingInitialScrollRef.current;
    if (targetScrollY > 0) {
      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetScrollY, behavior: 'auto' });
          pendingInitialScrollRef.current = 0;
          hasRestoredInitialScrollRef.current = true;
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
      };
    }

    hasRestoredInitialScrollRef.current = true;
    if (
      initialNavRef.current?.route.navSection === 'levels' &&
      !initialNavRef.current.route.lessonId
    ) {
      window.requestAnimationFrame(() => {
        levelsSectionRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
      });
    }
  }, []);

  // Persist active view/lesson route + internal section sub-modes to URL hash and sessionStorage; guard against invalid/logged-out routes
  useEffect(() => {
    if (!currentUser) {
      if (!hasSupabaseAuthRedirectInUrl()) {
        clearUrlHash();
      }
      hasInitializedRouteSyncRef.current = false;
      return;
    }

    const validLessonIds = new Set(allLessons.map((l) => l.id));
    const currentRoute: AppNavigationRoute = {
      tab: activeTab,
      navSection: activeNavSection,
      lessonId: activeLessonId,
    };
    const validated = validateRouteAgainstLessons(currentRoute, validLessonIds);

    if (validated.fellBack) {
      setActiveTab(validated.route.tab);
      setActiveNavSection(validated.route.navSection);
      setActiveLessonId(validated.route.lessonId);
      setActiveHeroSwitch(null);
      setWordSelection(null);
    }

    const resolvedRoute = validated.route;
    const targetHash = serializeRouteToHash(resolvedRoute, sectionSubStates);
    saveRouteToSession(sessionScope, resolvedRoute);
    saveSectionSubStatesToSession(sessionScope, sectionSubStates);

    const prevPrimary = lastSyncedPrimaryRouteRef.current;
    const primaryRouteChanged =
      prevPrimary.tab !== resolvedRoute.tab ||
      prevPrimary.navSection !== resolvedRoute.navSection ||
      prevPrimary.lessonId !== resolvedRoute.lessonId;
    lastSyncedPrimaryRouteRef.current = resolvedRoute;

    if (
      !hasInitializedRouteSyncRef.current ||
      validated.fellBack ||
      isSyncingFromHistoryRef.current ||
      !primaryRouteChanged
    ) {
      syncUrlHash(targetHash, 'replace');
      hasInitializedRouteSyncRef.current = true;
      isSyncingFromHistoryRef.current = false;
    } else {
      syncUrlHash(targetHash, 'push');
    }
  }, [
    currentUser,
    sessionScope,
    activeTab,
    activeNavSection,
    activeLessonId,
    sectionSubStates,
    allLessons,
  ]);

  // Sync browser Back/Forward hash navigation cleanly with auth, lesson validation, and internal sub-modes
  useEffect(() => {
    const handleHashChange = () => {
      if (!currentUser) {
        clearUrlHash();
        setActiveTab('lessons');
        setActiveNavSection('home');
        setActiveLessonId(null);
        setActiveHeroSwitch(null);
        setWordSelection(null);
        return;
      }

      const parsed = parseHashToRoute(window.location.hash);
      const validLessonIds = new Set(allLessons.map((l) => l.id));
      let nextRoute: AppNavigationRoute = DEFAULT_NAVIGATION_ROUTE;
      let shouldReplace = false;

      if (!parsed || !parsed.isValid) {
        nextRoute = DEFAULT_NAVIGATION_ROUTE;
        shouldReplace = true;
      } else {
        const validated = validateRouteAgainstLessons(parsed.route, validLessonIds);
        nextRoute = validated.route;
        shouldReplace = validated.fellBack || Boolean(parsed.hadInvalidSubParams);
      }

      const routeChanged =
        nextRoute.tab !== activeTab ||
        nextRoute.navSection !== activeNavSection ||
        nextRoute.lessonId !== activeLessonId;

      const updatedSubStates: SectionSubStates = (() => {
        const next = {
          vocabulary: { ...sectionSubStates.vocabulary },
          listening: { ...sectionSubStates.listening },
          exams: { ...sectionSubStates.exams },
          history: { ...sectionSubStates.history },
        };
        if (nextRoute.tab === 'vocabulary') {
          next.vocabulary = {
            ...DEFAULT_VOCABULARY_SUBSTATE,
            viewMode: readSavedVocabViewMode(),
            ...(parsed?.subStatePatch?.vocabulary ?? {}),
          };
        } else if (nextRoute.tab === 'listening') {
          next.listening = {
            ...DEFAULT_LISTENING_SUBSTATE,
            ...(parsed?.subStatePatch?.listening ?? {}),
          };
        } else if (nextRoute.tab === 'exams') {
          next.exams = {
            ...DEFAULT_EXAMS_SUBSTATE,
            ...(parsed?.subStatePatch?.exams ?? {}),
          };
        } else if (nextRoute.tab === 'history') {
          next.history = {
            ...DEFAULT_HISTORY_SUBSTATE,
            ...(parsed?.subStatePatch?.history ?? {}),
          };
        }
        return next;
      })();

      if (routeChanged) {
        isSyncingFromHistoryRef.current = true;
        setActiveTab(nextRoute.tab);
        setActiveNavSection(nextRoute.navSection);
        setActiveLessonId(nextRoute.lessonId);
        setActiveHeroSwitch(nextRoute.navSection === 'levels' ? 'levels' : null);
        setWordSelection(null);
      }
      setSectionSubStates(updatedSubStates);

      const nextHash = serializeRouteToHash(nextRoute, updatedSubStates);
      if (shouldReplace) {
        syncUrlHash(nextHash, 'replace');
      }

      const savedY =
        readSavedScrollY(sessionScope, nextHash) ||
        readSavedScrollY(sessionScope, serializeRouteToHash(nextRoute));
      window.requestAnimationFrame(() => {
        if (savedY > 0) {
          window.scrollTo({ top: savedY, behavior: 'auto' });
        } else if (nextRoute.navSection === 'levels' && !nextRoute.lessonId) {
          levelsSectionRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
        } else {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      });
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [currentUser, sessionScope, allLessons, activeTab, activeNavSection, activeLessonId, sectionSubStates]);

  // Persist scroll position per view in sessionStorage across reloads
  useEffect(() => {
    if (!currentUser) return;
    const routeHash = serializeRouteToHash(
      {
        tab: activeTab,
        navSection: activeNavSection,
        lessonId: activeLessonId,
      },
      sectionSubStates
    );

    let timer: number | null = null;
    const flushScroll = () => {
      if (!hasRestoredInitialScrollRef.current) return;
      saveScrollY(sessionScope, routeHash, window.scrollY);
    };

    const handleScroll = () => {
      if (!hasRestoredInitialScrollRef.current) return;
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        flushScroll();
      }, 150);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', flushScroll);
    window.addEventListener('beforeunload', flushScroll);
    return () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', flushScroll);
      window.removeEventListener('beforeunload', flushScroll);
    };
  }, [currentUser, sessionScope, activeTab, activeNavSection, activeLessonId, sectionSubStates]);

  const vocabStatusMap = useMemo(() => {
    const map = new Map<string, VocabCard['status']>();
    for (const card of vocabCards) {
      map.set(card.normalizedKey, card.status);
      const wordKey = normalizeArabicWord(card.word);
      const tashkeelKey = normalizeArabicWord(card.wordWithTashkeel);
      const standaloneKey = normalizeStandaloneArabicKey(card.wordWithTashkeel);
      if (wordKey) map.set(wordKey, card.status);
      if (tashkeelKey) map.set(tashkeelKey, card.status);
      if (standaloneKey) map.set(standaloneKey, card.status);
    }
    return map;
  }, [vocabCards]);

  const learnedCount = useMemo(
    () => vocabCards.filter((c) => c.status === 'learned').length,
    [vocabCards]
  );
  const difficultCount = useMemo(
    () => vocabCards.filter((c) => c.srsRating === 'hard').length,
    [vocabCards]
  );
  const quickStudyDueCount = useMemo(
    () => vocabCards.filter((c) => isCardDueForQuickStudy(c)).length,
    [vocabCards]
  );
  const reviewCount = vocabCards.length - learnedCount;

  const todayKey = getLocalDateKey();
  const yesterdayKey = getYesterdayDateKey();
  const twoDaysAgoKey = shiftLocalDateKey(todayKey, -2);

  const wordsToday = useMemo(
    () => computeWordsToday(vocabCards, dailyLogs[todayKey], todayKey),
    [vocabCards, dailyLogs, todayKey]
  );
  const safeDailyGoal = Math.max(1, Math.min(50, dailyWordGoal));
  const isDailyGoalReached = wordsToday >= safeDailyGoal;

  const dailyMissionsStatus = useMemo(() => {
    const todayLogEntry = dailyLogs[todayKey];
    const lessonsReadToday = Math.max(
      todayLogEntry?.readingLessonIds?.length ?? 0,
      todayLogEntry?.lessonsRead ?? 0
    );
    const wordsPracticedToday = Math.max(
      wordsToday,
      (todayLogEntry?.reviewed ?? 0) + (todayLogEntry?.added ?? 0)
    );
    const rewardedMissionSet = new Set(rewardsWallet.rewardedMissionKeys ?? []);
    const quickStudyDoneToday =
      rewardedMissionSet.has(`${todayKey}::quick-study`) ||
      (rewardsWallet.recentEarnings ?? []).some((entry) => {
        if (entry.type !== 'quick_study' || !entry.timestamp) return false;
        return getLocalDateKey(new Date(entry.timestamp)) === todayKey;
      });
    const readMissionDone =
      lessonsReadToday >= 2 || rewardedMissionSet.has(`${todayKey}::read-lessons`);
    const wordsMissionDone =
      wordsPracticedToday >= 10 || rewardedMissionSet.has(`${todayKey}::practice-words`);
    const completedCount =
      (readMissionDone ? 1 : 0) +
      (wordsMissionDone ? 1 : 0) +
      (quickStudyDoneToday ? 1 : 0);

    return {
      lessonsReadToday,
      wordsPracticedToday,
      quickStudyDoneToday,
      readMissionDone,
      wordsMissionDone,
      completedCount,
    };
  }, [
    dailyLogs,
    todayKey,
    wordsToday,
    rewardsWallet.rewardedMissionKeys,
    rewardsWallet.recentEarnings,
  ]);

  // Automatic Streak Freeze protection when user missed 1 day and has >=1 freeze charge
  useEffect(() => {
    if (!currentUser) return;
    if (
      studyStreak.count > 0 &&
      studyStreak.lastActivityDate === twoDaysAgoKey &&
      streakFreezeState.charges > 0 &&
      !streakFreezeState.protectedDates.includes(yesterdayKey)
    ) {
      const preservedCount = studyStreak.count;
      setStreakFreezeState((prev) => {
        if (prev.charges <= 0 || prev.protectedDates.includes(yesterdayKey)) {
          return prev;
        }
        return {
          ...prev,
          charges: Math.max(0, prev.charges - 1),
          protectedDates: [...prev.protectedDates, yesterdayKey].slice(-30),
          lastUsedNotice: {
            dateKey: todayKey,
            missedDateKey: yesterdayKey,
            streakPreserved: preservedCount,
          },
        };
      });
      setStudyStreak((prev) =>
        prev.lastActivityDate === twoDaysAgoKey && prev.count > 0
          ? { count: prev.count, lastActivityDate: yesterdayKey }
          : prev
      );
    }
  }, [
    currentUser,
    studyStreak.count,
    studyStreak.lastActivityDate,
    twoDaysAgoKey,
    yesterdayKey,
    todayKey,
    streakFreezeState.charges,
    streakFreezeState.protectedDates,
    setStreakFreezeState,
    setStudyStreak,
  ]);

  const effectiveStreakCount = useMemo(() => {
    if (!studyStreak.lastActivityDate) return 0;
    if (
      studyStreak.lastActivityDate === todayKey ||
      studyStreak.lastActivityDate === yesterdayKey
    ) {
      return studyStreak.count;
    }
    return 0;
  }, [studyStreak, todayKey, yesterdayKey]);

  const studiedToday = studyStreak.lastActivityDate === todayKey && effectiveStreakCount > 0;

  // Grant 1 free Streak Freeze upon completing a 30-day streak (capped at max 2 charges)
  useEffect(() => {
    if (!currentUser || effectiveStreakCount < 30) return;
    const cycleTarget = 30;
    if (streakFreezeState.awarded30DayTargets.includes(cycleTarget)) return;

    setStreakFreezeState((prev) => {
      if (prev.awarded30DayTargets.includes(cycleTarget)) return prev;
      return {
        ...prev,
        charges: Math.min(MAX_STREAK_FREEZE_CHARGES, prev.charges + 1),
        awarded30DayTargets: [...prev.awarded30DayTargets, cycleTarget],
      };
    });
  }, [
    currentUser,
    effectiveStreakCount,
    streakFreezeState.awarded30DayTargets,
    setStreakFreezeState,
  ]);

  const qalamRankInfo = useMemo(
    () => getQalamRankInfo(rewardsWallet.totalEarned),
    [rewardsWallet.totalEarned]
  );

  const prevRankTrackingRef = useRef<{
    scope: string;
    rankId: QalamRankDefinition['id'];
    settled: boolean;
  }>({
    scope: sessionScope,
    rankId: qalamRankInfo.currentRank.id,
    settled: false,
  });

  useEffect(() => {
    const tracker = prevRankTrackingRef.current;
    if (tracker.scope !== sessionScope || !rewardsWallet.openingBalanceGranted) {
      prevRankTrackingRef.current = {
        scope: sessionScope,
        rankId: qalamRankInfo.currentRank.id,
        settled: Boolean(currentUser && rewardsWallet.openingBalanceGranted),
      };
      return;
    }

    if (!tracker.settled) {
      prevRankTrackingRef.current = {
        scope: sessionScope,
        rankId: qalamRankInfo.currentRank.id,
        settled: true,
      };
      return;
    }

    if (tracker.rankId !== qalamRankInfo.currentRank.id) {
      const prevRank = getQalamRankInfo(0);
      void prevRank;
      if (qalamRankInfo.currentRank.minPoints > 0) {
        setRankUpToast(qalamRankInfo.currentRank);
      }
      prevRankTrackingRef.current = {
        scope: sessionScope,
        rankId: qalamRankInfo.currentRank.id,
        settled: true,
      };
    }
  }, [currentUser, qalamRankInfo.currentRank, rewardsWallet.openingBalanceGranted, sessionScope]);

  useEffect(() => {
    if (!rankUpToast) return;
    const timer = window.setTimeout(() => setRankUpToast(null), 5200);
    return () => window.clearTimeout(timer);
  }, [rankUpToast]);

  const showPointsEarnedToast = useCallback(
    (points: number, labelAr: string, labelEn: string, badgeText?: string) => {
      if (points <= 0) return;
      setPointsToast({ points, labelAr, labelEn, badgeText });
    },
    []
  );

  useEffect(() => {
    if (!pointsToast) return;
    const timer = window.setTimeout(() => setPointsToast(null), 4800);
    return () => window.clearTimeout(timer);
  }, [pointsToast]);

  const claimingAdminGrantIdsRef = useRef<Set<string>>(new Set());
  const claimedAdminGrantIdsRef = useRef<Set<string>>(
    new Set(rewardsWallet.claimedAdminGrantIds ?? [])
  );
  useEffect(() => {
    claimedAdminGrantIdsRef.current = new Set(rewardsWallet.claimedAdminGrantIds ?? []);
  }, [rewardsWallet.claimedAdminGrantIds]);

  useEffect(() => {
    claimingAdminGrantIdsRef.current.clear();
  }, [currentUser?.id]);

  const processPendingAdminGrants = useCallback(async () => {
    if (!currentUser || currentUser.isGuest) return;

    const localPending = consumeLocalPendingAdminGrants(currentUser);
    const cloudPending = isSupabaseConfigured()
      ? await fetchPendingAdminPointGrantsFromCloud(currentUser)
      : [];

    const dedupedById = new Map<string, AdminPointGrantRecord>();
    for (const grant of [...localPending, ...cloudPending]) {
      if (!grant || !grant.id || Number(grant.points) <= 0) continue;
      if (
        claimedAdminGrantIdsRef.current.has(grant.id) ||
        claimingAdminGrantIdsRef.current.has(grant.id)
      ) {
        continue;
      }
      dedupedById.set(grant.id, grant);
    }

    const freshGrants = Array.from(dedupedById.values());
    if (freshGrants.length === 0) return;

    for (const g of freshGrants) {
      claimingAdminGrantIdsRef.current.add(g.id);
      claimedAdminGrantIdsRef.current.add(g.id);
    }

    const freshIds = freshGrants.map((g) => g.id);
    const totalGranted = freshGrants.reduce(
      (sum, g) => sum + Math.max(0, Math.floor(Number(g.points) || 0)),
      0
    );
    const reasonText =
      freshGrants
        .map((g) => g.reason?.trim())
        .filter((r): r is string => Boolean(r))
        .slice(-1)[0] || '';

    setRewardsWallet((prev) => {
      const existingClaimed = new Set(prev.claimedAdminGrantIds ?? []);
      const applicable = freshGrants.filter((g) => !existingClaimed.has(g.id));
      if (applicable.length === 0) return prev;

      const grantSum = applicable.reduce(
        (sum, g) => sum + Math.max(0, Math.floor(Number(g.points) || 0)),
        0
      );
      const newEntries: PointEarningEntry[] = applicable.map((g) => ({
        id: `admin_grant_${g.id}`,
        type: 'admin_grant',
        points: Math.max(0, Math.floor(Number(g.points) || 0)),
        labelAr: g.reason
          ? `منحة نقاط من الإدارة (${g.reason})`
          : 'منحة نقاط قابلة للإنفاق من الإدارة',
        labelEn: g.reason
          ? `Admin Bonus (${g.reason}) · Spendable only`
          : 'Admin Spendable Points Bonus',
        timestamp: g.createdAt || Date.now(),
      }));

      return {
        ...prev,
        // Strictly add ONLY to spendable balance; never modify totalEarned / Qalam Ranks
        balance: prev.balance + grantSum,
        claimedAdminGrantIds: [...existingClaimed, ...applicable.map((g) => g.id)].slice(-200),
        recentEarnings: appendPointEarningEntries(prev.recentEarnings ?? [], newEntries),
      };
    });

    if (isSupabaseConfigured()) {
      void markAdminPointGrantsClaimedInCloud(currentUser, freshIds);
    }

    showPointsEarnedToast(
      totalGranted,
      reasonText
        ? `منحتك الإدارة +${totalGranted} نقطة في رصيدك القابل للإنفاق (${reasonText})`
        : `منحتك الإدارة +${totalGranted} نقطة في رصيدك القابل للإنفاق`,
      reasonText
        ? `Admin granted +${totalGranted} spendable points (${reasonText})`
        : `Admin granted +${totalGranted} bonus spendable points`,
      'رصيد قابل للإنفاق · Spendable pts'
    );
  }, [currentUser, setRewardsWallet, showPointsEarnedToast]);

  useEffect(() => {
    if (!currentUser || currentUser.isGuest) return;
    void processPendingAdminGrants();

    const handleFocus = () => {
      void processPendingAdminGrants();
    };
    const handleAdminGrantEvent = (ev: Event) => {
      const customEv = ev as CustomEvent<{ targetUserId?: string; targetEmail?: string }>;
      const detail = customEv.detail;
      if (
        !detail ||
        detail.targetUserId === currentUser.id ||
        (detail.targetEmail &&
          detail.targetEmail.toLowerCase() === currentUser.email.toLowerCase())
      ) {
        void processPendingAdminGrants();
      }
    };

    window.addEventListener('focus', handleFocus);
    window.addEventListener(ADMIN_GRANT_UPDATED_EVENT, handleAdminGrantEvent as EventListener);
    const intervalId = window.setInterval(() => {
      if (isSupabaseConfigured()) {
        void processPendingAdminGrants();
      }
    }, 45_000);

    return () => {
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener(
        ADMIN_GRANT_UPDATED_EVENT,
        handleAdminGrantEvent as EventListener
      );
      window.clearInterval(intervalId);
    };
  }, [currentUser, processPendingAdminGrants]);

  const streakMilestoneInfo = useMemo(() => {
    let prevTarget = 0;
    let nextTarget = STREAK_MILESTONES[0].target;
    let rewardEn = STREAK_MILESTONES[0].rewardEn;
    let rewardAr = STREAK_MILESTONES[0].rewardAr;

    const matchIdx = STREAK_MILESTONES.findIndex((m) => m.target > effectiveStreakCount);
    if (matchIdx >= 0) {
      prevTarget = matchIdx > 0 ? STREAK_MILESTONES[matchIdx - 1].target : 0;
      nextTarget = STREAK_MILESTONES[matchIdx].target;
      rewardEn = STREAK_MILESTONES[matchIdx].rewardEn;
      rewardAr = STREAK_MILESTONES[matchIdx].rewardAr;
    } else {
      prevTarget = Math.max(365, Math.floor(effectiveStreakCount / 100) * 100);
      nextTarget = Math.ceil((effectiveStreakCount + 1) / 100) * 100;
      if (nextTarget <= prevTarget) nextTarget = prevTarget + 100;
      const diamond = getMilestoneForTarget(nextTarget);
      rewardEn = diamond.rewardEn;
      rewardAr = diamond.rewardAr;
    }

    const exactBase = STREAK_MILESTONES.find((m) => m.target === effectiveStreakCount);
    const exactUnlocked = exactBase
      ? exactBase
      : isDailyStreakMilestoneDay(effectiveStreakCount) ||
          (effectiveStreakCount >= 400 && effectiveStreakCount % 100 === 0)
      ? getMilestoneForTarget(effectiveStreakCount)
      : null;

    let latestEarned: { target: number; rewardEn: string; rewardAr: string } | null = null;
    if (effectiveStreakCount >= 400) {
      latestEarned = getMilestoneForTarget(Math.floor(effectiveStreakCount / 100) * 100);
    } else {
      for (let i = STREAK_MILESTONES.length - 1; i >= 0; i -= 1) {
        if (effectiveStreakCount >= STREAK_MILESTONES[i].target) {
          latestEarned = STREAK_MILESTONES[i];
          break;
        }
      }
    }

    const daysLeft = Math.max(1, nextTarget - effectiveStreakCount);
    const span = Math.max(1, nextTarget - prevTarget);
    const progressPct = Math.min(
      100,
      Math.max(0, Math.round(((effectiveStreakCount - prevTarget) / span) * 100))
    );

    return {
      target: nextTarget,
      daysLeft,
      progressPct,
      rewardEn,
      rewardAr,
      exactUnlocked,
      latestEarned,
    };
  }, [effectiveStreakCount]);

  // Persist every reached streak milestone with its achievement date
  useEffect(() => {
    if (effectiveStreakCount <= 0) return;

    const reachedTargetSet = new Set(
      STREAK_MILESTONES.filter((m) => m.target <= effectiveStreakCount).map((m) => m.target)
    );

    if (effectiveStreakCount > 30) {
      for (let t = 60; t <= effectiveStreakCount; t += 30) {
        reachedTargetSet.add(t);
      }
    }

    if (effectiveStreakCount >= 400) {
      const maxCentury = Math.floor(effectiveStreakCount / 100) * 100;
      for (let t = 400; t <= maxCentury; t += 100) {
        reachedTargetSet.add(t);
      }
    }

    const reachedTargets = Array.from(reachedTargetSet).sort((a, b) => a - b);
    if (reachedTargets.length === 0) return;

    const anchorDate = studyStreak.lastActivityDate || todayKey;

    setUnlockedBadges((prev) => {
      const existingTargets = new Set(prev.map((b) => b.target));
      const missingTargets = reachedTargets.filter((t) => !existingTargets.has(t));
      if (missingTargets.length === 0) return prev;

      const additions: UnlockedStreakBadge[] = missingTargets.map((target) => {
        const def = getMilestoneForTarget(target);
        const daysAgo = Math.max(0, effectiveStreakCount - target);
        const unlockedAtDate =
          daysAgo === 0 ? anchorDate : shiftLocalDateKey(anchorDate, -daysAgo);
        const unlockedAtTs =
          daysAgo === 0 && unlockedAtDate === todayKey
            ? Date.now()
            : parseLocalDateKeyToTs(unlockedAtDate);

        return {
          target: def.target,
          rewardEn: def.rewardEn,
          rewardAr: def.rewardAr,
          tier: def.tier,
          unlockedAtDate,
          unlockedAtTs,
        };
      });

      return [...prev, ...additions].sort((a, b) => a.target - b.target);
    });
  }, [effectiveStreakCount, studyStreak.lastActivityDate, todayKey, setUnlockedBadges]);

  const activeMilestoneUnlock = useMemo(() => {
    if (!studiedToday || !streakMilestoneInfo.exactUnlocked) return null;
    if (
      celebratedMilestone &&
      celebratedMilestone.target === streakMilestoneInfo.exactUnlocked.target
    ) {
      return null;
    }
    return streakMilestoneInfo.exactUnlocked;
  }, [studiedToday, streakMilestoneInfo.exactUnlocked, celebratedMilestone]);

  const dismissMilestoneUnlock = useCallback(() => {
    const targetToDismiss =
      activeMilestoneUnlock?.target ??
      streakUnlockToast?.target ??
      streakMilestoneInfo.exactUnlocked?.target;
    if (targetToDismiss) {
      setCelebratedMilestone({ target: targetToDismiss, date: todayKey });
    }
    setStreakUnlockToast(null);
  }, [
    activeMilestoneUnlock,
    streakUnlockToast,
    streakMilestoneInfo.exactUnlocked,
    setCelebratedMilestone,
    todayKey,
  ]);

  const prevEffectiveStreakRef = useRef<number>(effectiveStreakCount);
  const streakSyncInitRef = useRef(false);

  useEffect(() => {
    if (!streakSyncInitRef.current) {
      streakSyncInitRef.current = true;
      prevEffectiveStreakRef.current = effectiveStreakCount;
      return;
    }

    const prevCount = prevEffectiveStreakRef.current;
    prevEffectiveStreakRef.current = effectiveStreakCount;

    if (
      effectiveStreakCount > prevCount &&
      studiedToday &&
      streakMilestoneInfo.exactUnlocked &&
      celebratedMilestone?.target !== streakMilestoneInfo.exactUnlocked.target
    ) {
      setStreakUnlockToast(streakMilestoneInfo.exactUnlocked);
      triggerStreakSpark();
      playMilestoneOrSuccessSfx();
    }
  }, [
    effectiveStreakCount,
    studiedToday,
    streakMilestoneInfo.exactUnlocked,
    celebratedMilestone,
    triggerStreakSpark,
  ]);

  useEffect(() => {
    if (!streakUnlockToast) return;
    const timer = window.setTimeout(() => {
      setStreakUnlockToast(null);
    }, 8500);
    return () => window.clearTimeout(timer);
  }, [streakUnlockToast]);

  const [timeGreeting, setTimeGreeting] = useState<'صباح الخير' | 'مساء الخير'>(() =>
    getLocalTimeGreeting()
  );

  useEffect(() => {
    const syncGreeting = () => {
      const next = getLocalTimeGreeting();
      setTimeGreeting((prev) => (prev === next ? prev : next));
      setIsAfter8Pm(new Date().getHours() >= 20);
    };
    syncGreeting();
    const intervalId = window.setInterval(syncGreeting, 60_000);
    window.addEventListener('focus', syncGreeting);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', syncGreeting);
    };
  }, []);

  const greetingDisplayName = useMemo(
    () => resolveGreetingDisplayName(currentUser),
    [currentUser]
  );

  // One-time Opening Balance calculation for existing users based on prior learned words & completed lessons
  useEffect(() => {
    if (!currentUser || rewardsWallet.openingBalanceGranted) return;

    const learnedIds = vocabCards
      .filter((c) => c.status === 'learned')
      .map((c) => c.id);
    const completedIds = readingHistory
      .filter((h) => h.progressPercent >= 100 || h.quizCompleted)
      .map((h) => h.lessonId);

    const { amount, seededLearnedCardIds, seededLessonIds, seededMilestones } =
      computeOpeningBalanceFromProgress({
        learnedCardIds: learnedIds,
        completedLessonIds: completedIds,
        reachedStreakCount: effectiveStreakCount,
      });

    // Preserve any pre-existing selected font/theme in owned items
    const preOwnedIds: string[] = [];
    const activeFontItem = getShopItemForFont(preferences.fontStyle);
    if (activeFontItem) preOwnedIds.push(activeFontItem.id);
    const activeThemeItem = getShopItemForTheme(normalizeReadingTheme(preferences.readingTheme));
    if (activeThemeItem) preOwnedIds.push(activeThemeItem.id);

    const seedCandidates: PointEarningEntry[] = [];
    const learnedCards = vocabCards.filter((c) => c.status === 'learned');
    for (const card of learnedCards) {
      const wordLabel = (card.wordWithTashkeel || card.word || '').trim();
      seedCandidates.push({
        id: `seed_word_${card.id}`,
        type: 'word_mastered',
        points: LEARNED_WORD_POINTS,
        labelAr: wordLabel ? `إتقان كلمة: ${wordLabel}` : 'إتقان كلمة جديدة',
        labelEn: 'Word Mastered',
        timestamp: card.lastReviewedAt ?? card.createdAt ?? Date.now(),
      });
    }
    const completedHistory = readingHistory.filter(
      (h) => h.progressPercent >= 100 || h.quizCompleted
    );
    for (const item of completedHistory) {
      seedCandidates.push({
        id: `seed_lesson_${item.lessonId}`,
        type: 'lesson_completed',
        points: LESSON_COMPLETED_POINTS,
        labelAr: item.titleAr ? `إكمال درس: ${item.titleAr}` : 'إكمال درس بنجاح',
        labelEn: item.titleEn ? `Lesson Completed · ${item.titleEn}` : 'Lesson Completed',
        timestamp: item.lastReadAt ?? Date.now(),
      });
    }
    for (const target of seededMilestones) {
      const bonus = MILESTONE_POINTS_BONUS[target] ?? 0;
      if (bonus > 0) {
        seedCandidates.push({
          id: `seed_milestone_${target}`,
          type: 'streak_milestone',
          points: bonus,
          labelAr: `مكافأة سلسلة ${target} يوم`,
          labelEn: `${target}-Day Streak Bonus`,
          timestamp: Date.now(),
        });
      }
    }
    seedCandidates.sort((a, b) => b.timestamp - a.timestamp);
    const initialRecent =
      seedCandidates.length > 0
        ? seedCandidates.slice(0, 20)
        : amount > 0
        ? [
            {
              id: `seed_opening_${Date.now()}`,
              type: 'opening_balance' as const,
              points: amount,
              labelAr: 'رصيد التقدم السابق',
              labelEn: 'Prior Progress Bonus',
              timestamp: Date.now(),
            },
          ]
        : [];

    setRewardsWallet((prev) => {
      if (prev.openingBalanceGranted) return prev;
      return {
        ...prev,
        balance: prev.balance + amount,
        totalEarned: prev.totalEarned + amount,
        openingBalanceGranted: true,
        openingBalanceAmount: amount,
        ownedItemIds: Array.from(new Set([...prev.ownedItemIds, ...preOwnedIds])),
        rewardedLearnedCardIds: Array.from(
          new Set([...prev.rewardedLearnedCardIds, ...seededLearnedCardIds])
        ),
        rewardedLessonIds: Array.from(
          new Set([...prev.rewardedLessonIds, ...seededLessonIds])
        ),
        rewardedMilestones: Array.from(
          new Set([...prev.rewardedMilestones, ...seededMilestones])
        ),
        recentEarnings:
          prev.recentEarnings && prev.recentEarnings.length > 0
            ? prev.recentEarnings
            : initialRecent,
      };
    });
  }, [
    currentUser,
    rewardsWallet.openingBalanceGranted,
    vocabCards,
    readingHistory,
    effectiveStreakCount,
    preferences.fontStyle,
    preferences.readingTheme,
    setRewardsWallet,
  ]);

  // Feature 1: Automatic Welcome Gift (+50 pts) for new users upon first sign-in / registration
  useEffect(() => {
    if (!currentUser) return;
    if (rewardsWallet.welcomeGiftClaimed) return;

    const now = Date.now();
    setRewardsWallet((prev) => {
      if (prev.welcomeGiftClaimed) return prev;
      const entry: PointEarningEntry = {
        id: `welcome_gift_${now}`,
        type: 'welcome_gift',
        points: WELCOME_GIFT_POINTS,
        labelAr: 'هدية ترحيبية: 50 نقطة لفتح ميزات جديدة',
        labelEn: 'Welcome Gift · +50 points',
        timestamp: now,
      };
      return {
        ...prev,
        balance: prev.balance + WELCOME_GIFT_POINTS,
        totalEarned: prev.totalEarned + WELCOME_GIFT_POINTS,
        welcomeGiftClaimed: true,
        recentEarnings: appendPointEarningEntries(prev.recentEarnings, [entry]),
      };
    });

    showPointsEarnedToast(
      WELCOME_GIFT_POINTS,
      'أهلًا بك في قلم! حصلت على 50 نقطة هدية ترحيبية لفتح ميزات جديدة',
      'Welcome! +50 welcome points to unlock new features'
    );
  }, [
    currentUser,
    rewardsWallet.welcomeGiftClaimed,
    setRewardsWallet,
    showPointsEarnedToast,
  ]);

  // Feature 3: Catch ?ref= referral query param and record referral bonus
  useEffect(() => {
    try {
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const refCode = params.get('ref')?.trim().toUpperCase();
      if (refCode) {
        localStorage.setItem('qalam_pending_ref_code', refCode);
      }
    } catch {
      // safe fallback
    }
  }, []);

  const userReferralCode = useMemo(() => {
    if (!currentUser) return 'QALAM7';
    return (
      currentUser.id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase() || 'QALAM7'
    );
  }, [currentUser]);

  // If new user registered with a pending referral code, record it in the ledger
  useEffect(() => {
    if (!currentUser || currentUser.isGuest) return;
    try {
      const pendingRef = localStorage.getItem('qalam_pending_ref_code')?.trim().toUpperCase();
      if (!pendingRef || pendingRef === userReferralCode) return;

      const rawLedger = localStorage.getItem('qalam_referral_ledger_v1');
      const ledger: Record<string, string[]> = rawLedger ? JSON.parse(rawLedger) : {};
      const existing = ledger[pendingRef] || [];
      if (!existing.includes(currentUser.id)) {
        ledger[pendingRef] = [...existing, currentUser.id];
        localStorage.setItem('qalam_referral_ledger_v1', JSON.stringify(ledger));
      }
      localStorage.removeItem('qalam_pending_ref_code');
    } catch {
      // safe fallback
    }
  }, [currentUser, userReferralCode]);

  // Award referrer +50 pts when friends register using their code
  useEffect(() => {
    if (!currentUser) return;
    try {
      const rawLedger = localStorage.getItem('qalam_referral_ledger_v1');
      const ledger: Record<string, string[]> = rawLedger ? JSON.parse(rawLedger) : {};
      const friendsForMyCode = ledger[userReferralCode] || [];
      const alreadyClaimed = new Set(rewardsWallet.claimedReferralBonusUserIds ?? []);
      const newlyClaimable = friendsForMyCode.filter(
        (friendId) => !alreadyClaimed.has(friendId) && friendId !== currentUser.id
      );

      if (newlyClaimable.length === 0) return;

      const bonusToAdd = newlyClaimable.length * REFERRAL_BONUS_POINTS;
      const now = Date.now();
      const entries: PointEarningEntry[] = newlyClaimable.map((friendId, idx) => ({
        id: `ref_bonus_${friendId}_${now}_${idx}`,
        type: 'referral_bonus',
        points: REFERRAL_BONUS_POINTS,
        labelAr: 'مكافأة دعوة صديق جديد: +50 نقطة',
        labelEn: 'Referral Bonus: +50 points',
        timestamp: now + idx,
      }));

      setRewardsWallet((prev) => ({
        ...prev,
        balance: prev.balance + bonusToAdd,
        totalEarned: prev.totalEarned + bonusToAdd,
        invitedUserIds: Array.from(
          new Set([...(prev.invitedUserIds ?? []), ...friendsForMyCode])
        ),
        claimedReferralBonusUserIds: Array.from(
          new Set([...(prev.claimedReferralBonusUserIds ?? []), ...newlyClaimable])
        ),
        recentEarnings: appendPointEarningEntries(prev.recentEarnings, entries),
      }));

      showPointsEarnedToast(
        bonusToAdd,
        `مكافأة دعوة صديق جديد: +${bonusToAdd} نقطة!`,
        `Referral Reward: +${bonusToAdd} points!`
      );
    } catch {
      // safe fallback
    }
  }, [
    currentUser,
    userReferralCode,
    rewardsWallet.claimedReferralBonusUserIds,
    setRewardsWallet,
    showPointsEarnedToast,
  ]);

  const handleSimulateReferral = useCallback(() => {
    if (!currentUser || !isAdminUser(currentUser)) return;
    const dummyFriendId = `friend_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    try {
      const rawLedger = localStorage.getItem('qalam_referral_ledger_v1');
      const ledger: Record<string, string[]> = rawLedger ? JSON.parse(rawLedger) : {};
      const existing = ledger[userReferralCode] || [];
      ledger[userReferralCode] = [...existing, dummyFriendId];
      localStorage.setItem('qalam_referral_ledger_v1', JSON.stringify(ledger));
    } catch {
      // fallback
    }
    const now = Date.now();
    const entry: PointEarningEntry = {
      id: `ref_bonus_${dummyFriendId}_${now}`,
      type: 'referral_bonus',
      points: REFERRAL_BONUS_POINTS,
      labelAr: 'مكافأة دعوة صديق جديد: +50 نقطة (تجربة المدير)',
      labelEn: 'Referral Bonus: +50 points (Admin test)',
      timestamp: now,
    };
    setRewardsWallet((prev) => ({
      ...prev,
      balance: prev.balance + REFERRAL_BONUS_POINTS,
      totalEarned: prev.totalEarned + REFERRAL_BONUS_POINTS,
      invitedUserIds: [...(prev.invitedUserIds ?? []), dummyFriendId],
      claimedReferralBonusUserIds: [
        ...(prev.claimedReferralBonusUserIds ?? []),
        dummyFriendId,
      ],
      recentEarnings: appendPointEarningEntries(prev.recentEarnings, [entry]),
    }));
    showPointsEarnedToast(
      REFERRAL_BONUS_POINTS,
      'تم تسجيل صديق جديد بنجاح! +50 نقطة مكافأة (تجربة المدير)',
      'New friend registered via your link! +50 points bonus (Admin test)'
    );
  }, [currentUser, userReferralCode, setRewardsWallet, showPointsEarnedToast]);

  // Feature 2: Daily Login Streak Status & Claim Callback (5 to 15 pts max, 24h cooldown)
  const dailyLoginBonusStatus = useMemo(() => {
    return canClaimDailyLoginBonus(
      rewardsWallet.lastDailyLoginClaimTs,
      rewardsWallet.dailyLoginStreakDays,
      rewardsWallet.lastDailyClaimDate
    );
  }, [
    rewardsWallet.lastDailyLoginClaimTs,
    rewardsWallet.dailyLoginStreakDays,
    rewardsWallet.lastDailyClaimDate,
  ]);

  const handleClaimDailyLoginBonus = useCallback(() => {
    const status = canClaimDailyLoginBonus(
      rewardsWallet.lastDailyLoginClaimTs,
      rewardsWallet.dailyLoginStreakDays,
      rewardsWallet.lastDailyClaimDate
    );
    if (!status.canClaim) {
      showPointsEarnedToast(
        0,
        `تم استلام مكافأة اليوم · المكافأة القادمة بعد ${status.hoursRemaining} ساعة`,
        `Already claimed today · Next reward in ${status.hoursRemaining}h`
      );
      return;
    }

    const now = Date.now();
    const todayDate = getLocalDateKey();
    const awardedPoints = status.pointsToAward;
    const newStreak = status.nextStreak;

    const entry: PointEarningEntry = {
      id: `daily_login_${now}`,
      type: 'daily_login_bonus',
      points: awardedPoints,
      labelAr: `مكافأة دخول متتالي (اليوم ${newStreak}): +${awardedPoints} نقطة`,
      labelEn: `Daily Login Streak (Day ${newStreak}) · +${awardedPoints} pts`,
      timestamp: now,
    };

    const nextWallet: RewardsWalletState = {
      ...rewardsWallet,
      balance: rewardsWallet.balance + awardedPoints,
      totalEarned: rewardsWallet.totalEarned + awardedPoints,
      lastDailyLoginClaimTs: now,
      lastDailyClaimDate: todayDate,
      dailyLoginStreakDays: newStreak,
      recentEarnings: appendPointEarningEntries(rewardsWallet.recentEarnings, [entry]),
    };

    setRewardsWallet((prev) => {
      const freshStatus = canClaimDailyLoginBonus(
        prev.lastDailyLoginClaimTs,
        prev.dailyLoginStreakDays,
        prev.lastDailyClaimDate
      );
      if (!freshStatus.canClaim) return prev;
      return {
        ...prev,
        balance: prev.balance + freshStatus.pointsToAward,
        totalEarned: prev.totalEarned + freshStatus.pointsToAward,
        lastDailyLoginClaimTs: now,
        lastDailyClaimDate: todayDate,
        dailyLoginStreakDays: freshStatus.nextStreak,
        recentEarnings: appendPointEarningEntries(prev.recentEarnings, [entry]),
      };
    });

    const hitMilestoneOnClaim = isDailyStreakMilestoneDay(newStreak);
    if (hitMilestoneOnClaim) {
      triggerStreakSpark();
      playMilestoneOrSuccessSfx();
    }

    if (currentUser && !currentUser.isGuest && isSupabaseConfigured()) {
      void upsertUserProgressToCloud(currentUser.id, {
        selectedLevel,
        readingHistory,
        studyStreak,
        dailyLogs,
        dailyWordGoal,
        readerPreferences: preferences,
        rewardsWallet: nextWallet,
        lastDailyClaimDate: todayDate,
        dailyStreak: newStreak,
      }).then((syncedToSupabase) => {
        if (syncedToSupabase && !hitMilestoneOnClaim) {
          triggerStreakSpark();
        }
      });
    } else if (!hitMilestoneOnClaim) {
      triggerStreakSpark();
    }

    showPointsEarnedToast(
      awardedPoints,
      `مكافأة الدخول المتتالي (اليوم ${newStreak}): +${awardedPoints} نقطة!`,
      `Daily Login Streak (Day ${newStreak}): +${awardedPoints} points!`
    );
  }, [
    rewardsWallet,
    setRewardsWallet,
    showPointsEarnedToast,
    triggerStreakSpark,
    currentUser,
    selectedLevel,
    readingHistory,
    studyStreak,
    dailyLogs,
    dailyWordGoal,
    preferences,
  ]);

  // One-time backfill of recentEarnings for existing wallets upgraded from earlier builds
  useEffect(() => {
    if (
      !currentUser ||
      !rewardsWallet.openingBalanceGranted ||
      rewardsWallet.recentEarnings !== undefined
    ) {
      return;
    }

    const cardById = new Map(vocabCards.map((c) => [c.id, c]));
    const historyByLessonId = new Map(readingHistory.map((h) => [h.lessonId, h]));
    const backfilled: PointEarningEntry[] = [];

    for (const cardId of rewardsWallet.rewardedLearnedCardIds) {
      const card = cardById.get(cardId);
      const wordLabel = (card?.wordWithTashkeel || card?.word || '').trim();
      backfilled.push({
        id: `hist_word_${cardId}`,
        type: 'word_mastered',
        points: LEARNED_WORD_POINTS,
        labelAr: wordLabel ? `إتقان كلمة: ${wordLabel}` : 'إتقان كلمة جديدة',
        labelEn: 'Word Mastered',
        timestamp: card?.lastReviewedAt ?? card?.createdAt ?? 0,
      });
    }

    for (const lessonId of rewardsWallet.rewardedLessonIds) {
      const h = historyByLessonId.get(lessonId);
      backfilled.push({
        id: `hist_lesson_${lessonId}`,
        type: 'lesson_completed',
        points: LESSON_COMPLETED_POINTS,
        labelAr: h?.titleAr ? `إكمال درس: ${h.titleAr}` : 'إكمال درس بنجاح',
        labelEn: h?.titleEn ? `Lesson Completed · ${h.titleEn}` : 'Lesson Completed',
        timestamp: h?.lastReadAt ?? 0,
      });
    }

    for (const dateKey of rewardsWallet.rewardedGoalDates) {
      const ts = parseLocalDateKeyToTs(dateKey) ?? 0;
      backfilled.push({
        id: `hist_goal_${dateKey}`,
        type: 'daily_goal',
        points: DAILY_GOAL_POINTS,
        labelAr: 'تحقيق الهدف اليومي',
        labelEn: 'Daily Goal Achieved',
        timestamp: ts,
      });
    }

    for (const target of rewardsWallet.rewardedMilestones) {
      const bonus = MILESTONE_POINTS_BONUS[target] ?? 0;
      if (bonus > 0) {
        backfilled.push({
          id: `hist_milestone_${target}`,
          type: 'streak_milestone',
          points: bonus,
          labelAr: `مكافأة سلسلة ${target} يوم`,
          labelEn: `${target}-Day Streak Bonus`,
          timestamp: Date.now() - 1000,
        });
      }
    }

    backfilled.sort((a, b) => b.timestamp - a.timestamp);
    const trimmed = backfilled.slice(0, 20);

    setRewardsWallet((prev) => {
      if (prev.recentEarnings !== undefined) return prev;
      return {
        ...prev,
        recentEarnings: trimmed,
      };
    });
  }, [
    currentUser,
    rewardsWallet.openingBalanceGranted,
    rewardsWallet.recentEarnings,
    rewardsWallet.rewardedLearnedCardIds,
    rewardsWallet.rewardedLessonIds,
    rewardsWallet.rewardedGoalDates,
    rewardsWallet.rewardedMilestones,
    vocabCards,
    readingHistory,
    setRewardsWallet,
  ]);

  // Auto-earn: +2 pts per newly learned word (idempotent per card ID)
  useEffect(() => {
    if (!currentUser || !rewardsWallet.openingBalanceGranted) return;
    const rewardedSet = new Set(rewardsWallet.rewardedLearnedCardIds);
    const newlyLearnedCards = vocabCards.filter(
      (c) => c.status === 'learned' && !rewardedSet.has(c.id)
    );
    const newlyLearned = newlyLearnedCards.map((c) => c.id);
    if (newlyLearned.length === 0) return;

    const cardById = new Map(newlyLearnedCards.map((c) => [c.id, c]));
    const activeMult = isDoublePointsActive(rewardsWallet) ? 2 : 1;
    const earned = newlyLearned.length * LEARNED_WORD_POINTS * activeMult;
    setRewardsWallet((prev) => {
      const existing = new Set(prev.rewardedLearnedCardIds);
      const fresh = newlyLearned.filter((id) => !existing.has(id));
      if (fresh.length === 0) return prev;
      const mult = isDoublePointsActive(prev) ? 2 : 1;
      const unitPts = LEARNED_WORD_POINTS * mult;
      const pts = fresh.length * unitPts;
      const newEntries =
        fresh.length <= 5
          ? fresh.map((id, idx) => {
              const card = cardById.get(id);
              const wordLabel = (card?.wordWithTashkeel || card?.word || '').trim();
              return {
                id: `word_${id}_${Date.now()}`,
                type: 'word_mastered' as const,
                points: unitPts,
                labelAr: wordLabel
                  ? `إتقان كلمة: ${wordLabel}${mult === 2 ? ' (2x)' : ''}`
                  : `إتقان كلمة جديدة${mult === 2 ? ' (2x)' : ''}`,
                labelEn: mult === 2 ? 'Word Mastered (2x)' : 'Word Mastered',
                timestamp: Date.now() + idx,
              };
            })
          : [
              {
                id: `words_batch_${Date.now()}`,
                type: 'word_mastered' as const,
                points: pts,
                labelAr: `إتقان ${fresh.length} كلمات${mult === 2 ? ' (2x)' : ''}`,
                labelEn: `${fresh.length} Words Mastered${mult === 2 ? ' (2x)' : ''}`,
                timestamp: Date.now(),
              },
            ];
      return {
        ...prev,
        balance: prev.balance + pts,
        totalEarned: prev.totalEarned + pts,
        rewardedLearnedCardIds: [...prev.rewardedLearnedCardIds, ...fresh],
        recentEarnings: appendPointEarningEntries(prev.recentEarnings, newEntries),
      };
    });
    showPointsEarnedToast(
      earned,
      newlyLearned.length === 1
        ? `إتقان كلمة جديدة${activeMult === 2 ? ' (2x)' : ''}`
        : `إتقان ${newlyLearned.length} كلمات${activeMult === 2 ? ' (2x)' : ''}`,
      newlyLearned.length === 1
        ? `Word mastered${activeMult === 2 ? ' (2x)' : ''}`
        : `${newlyLearned.length} words mastered${activeMult === 2 ? ' (2x)' : ''}`
    );
  }, [
    currentUser,
    rewardsWallet.openingBalanceGranted,
    rewardsWallet.rewardedLearnedCardIds,
    rewardsWallet.doublePointsExpiresAt,
    vocabCards,
    setRewardsWallet,
    showPointsEarnedToast,
  ]);

  // Auto-earn: +10 pts per completed lesson (idempotent per lesson ID)
  useEffect(() => {
    if (!currentUser || !rewardsWallet.openingBalanceGranted) return;
    const rewardedSet = new Set(rewardsWallet.rewardedLessonIds);
    const newlyCompletedItems = readingHistory.filter(
      (h) => (h.progressPercent >= 100 || h.quizCompleted) && !rewardedSet.has(h.lessonId)
    );
    const newlyCompleted = newlyCompletedItems.map((h) => h.lessonId);
    if (newlyCompleted.length === 0) return;

    const historyById = new Map(newlyCompletedItems.map((h) => [h.lessonId, h]));
    const activeMult = isDoublePointsActive(rewardsWallet) ? 2 : 1;
    const earned = newlyCompleted.length * LESSON_COMPLETED_POINTS * activeMult;
    setRewardsWallet((prev) => {
      const existing = new Set(prev.rewardedLessonIds);
      const fresh = newlyCompleted.filter((id) => !existing.has(id));
      if (fresh.length === 0) return prev;
      const mult = isDoublePointsActive(prev) ? 2 : 1;
      const unitPts = LESSON_COMPLETED_POINTS * mult;
      const pts = fresh.length * unitPts;
      const newEntries = fresh.map((lessonId, idx) => {
        const item = historyById.get(lessonId);
        return {
          id: `lesson_${lessonId}_${Date.now()}`,
          type: 'lesson_completed' as const,
          points: unitPts,
          labelAr: item?.titleAr
            ? `إكمال درس: ${item.titleAr}${mult === 2 ? ' (2x)' : ''}`
            : `إكمال درس بنجاح${mult === 2 ? ' (2x)' : ''}`,
          labelEn: item?.titleEn
            ? `Lesson Completed · ${item.titleEn}${mult === 2 ? ' (2x)' : ''}`
            : `Lesson Completed${mult === 2 ? ' (2x)' : ''}`,
          timestamp: Date.now() + idx,
        };
      });
      return {
        ...prev,
        balance: prev.balance + pts,
        totalEarned: prev.totalEarned + pts,
        rewardedLessonIds: [...prev.rewardedLessonIds, ...fresh],
        recentEarnings: appendPointEarningEntries(prev.recentEarnings, newEntries),
      };
    });
    showPointsEarnedToast(
      earned,
      `إكمال درس بنجاح${activeMult === 2 ? ' (2x)' : ''}`,
      `Lesson completed${activeMult === 2 ? ' (2x)' : ''}`
    );
  }, [
    currentUser,
    rewardsWallet.openingBalanceGranted,
    rewardsWallet.rewardedLessonIds,
    rewardsWallet.doublePointsExpiresAt,
    readingHistory,
    setRewardsWallet,
    showPointsEarnedToast,
  ]);

  // Auto-earn: +15 pts when Daily Goal is achieved (once per day)
  useEffect(() => {
    if (!currentUser || !rewardsWallet.openingBalanceGranted || !isDailyGoalReached) return;
    if (rewardsWallet.rewardedGoalDates.includes(todayKey)) return;

    const activeMult = isDoublePointsActive(rewardsWallet) ? 2 : 1;
    const goalPts = DAILY_GOAL_POINTS * activeMult;
    setRewardsWallet((prev) => {
      if (prev.rewardedGoalDates.includes(todayKey)) return prev;
      const mult = isDoublePointsActive(prev) ? 2 : 1;
      const pts = DAILY_GOAL_POINTS * mult;
      return {
        ...prev,
        balance: prev.balance + pts,
        totalEarned: prev.totalEarned + pts,
        rewardedGoalDates: [...prev.rewardedGoalDates, todayKey].slice(-60),
        recentEarnings: appendPointEarningEntries(prev.recentEarnings, [
          {
            id: `goal_${todayKey}`,
            type: 'daily_goal',
            points: pts,
            labelAr: `تحقيق الهدف اليومي${mult === 2 ? ' (2x)' : ''}`,
            labelEn: `Daily Goal Achieved${mult === 2 ? ' (2x)' : ''}`,
            timestamp: Date.now(),
          },
        ]),
      };
    });
    showPointsEarnedToast(
      goalPts,
      `تحقيق الهدف اليومي${activeMult === 2 ? ' (2x)' : ''}`,
      `Daily Goal achieved${activeMult === 2 ? ' (2x)' : ''}`
    );
  }, [
    currentUser,
    rewardsWallet.openingBalanceGranted,
    rewardsWallet.rewardedGoalDates,
    rewardsWallet.doublePointsExpiresAt,
    isDailyGoalReached,
    todayKey,
    setRewardsWallet,
    showPointsEarnedToast,
  ]);

  // Auto-earn: Milestone bonuses (+30 @ 7d, +60 @ 14d, +150 @ 30d)
  useEffect(() => {
    if (!currentUser || !rewardsWallet.openingBalanceGranted || effectiveStreakCount < 7) return;
    const rewardedSet = new Set(rewardsWallet.rewardedMilestones);
    const eligibleTargets = [7, 14, 30].filter(
      (target) => effectiveStreakCount >= target && !rewardedSet.has(target)
    );
    if (eligibleTargets.length === 0) return;

    const totalBonus = eligibleTargets.reduce(
      (sum, t) => sum + (MILESTONE_POINTS_BONUS[t] ?? 0),
      0
    );
    setRewardsWallet((prev) => {
      const existing = new Set(prev.rewardedMilestones);
      const fresh = eligibleTargets.filter((t) => !existing.has(t));
      if (fresh.length === 0) return prev;
      const bonus = fresh.reduce((sum, t) => sum + (MILESTONE_POINTS_BONUS[t] ?? 0), 0);
      const newEntries = fresh.map((target, idx) => ({
        id: `milestone_${target}_${Date.now()}`,
        type: 'streak_milestone' as const,
        points: MILESTONE_POINTS_BONUS[target] ?? 0,
        labelAr: `مكافأة سلسلة ${target} يوم`,
        labelEn: `${target}-Day Streak Bonus`,
        timestamp: Date.now() + idx,
      }));
      return {
        ...prev,
        balance: prev.balance + bonus,
        totalEarned: prev.totalEarned + bonus,
        rewardedMilestones: [...prev.rewardedMilestones, ...fresh],
        recentEarnings: appendPointEarningEntries(prev.recentEarnings, newEntries),
      };
    });
    showPointsEarnedToast(
      totalBonus,
      `مكافأة سلسلة ${eligibleTargets[eligibleTargets.length - 1]} يوم`,
      `${eligibleTargets[eligibleTargets.length - 1]}-Day Streak Bonus`
    );
  }, [
    currentUser,
    rewardsWallet.openingBalanceGranted,
    rewardsWallet.rewardedMilestones,
    effectiveStreakCount,
    setRewardsWallet,
    showPointsEarnedToast,
  ]);

  // Auto-earn: Daily Missions (+20 Read 2 lessons, +20 Practice 10 words, sync Quick Study 1/1; once per day per mission)
  useEffect(() => {
    if (!currentUser || !rewardsWallet.openingBalanceGranted) return;

    const todayLogEntry = dailyLogs[todayKey];
    const lessonsReadToday = Math.max(
      todayLogEntry?.readingLessonIds?.length ?? 0,
      todayLogEntry?.lessonsRead ?? 0
    );
    const wordsPracticedToday = Math.max(
      wordsToday,
      (todayLogEntry?.reviewed ?? 0) + (todayLogEntry?.added ?? 0)
    );
    const quickStudyDoneEarlierToday = (rewardsWallet.recentEarnings ?? []).some((entry) => {
      if (entry.type !== 'quick_study' || !entry.timestamp) return false;
      return getLocalDateKey(new Date(entry.timestamp)) === todayKey;
    });

    const readKey = `${todayKey}::read-lessons`;
    const wordsKey = `${todayKey}::practice-words`;
    const quickKey = `${todayKey}::quick-study`;
    const existingSet = new Set(rewardsWallet.rewardedMissionKeys ?? []);

    const needsReadAward = lessonsReadToday >= 2 && !existingSet.has(readKey);
    const needsWordsAward = wordsPracticedToday >= 10 && !existingSet.has(wordsKey);
    const needsQuickSync = quickStudyDoneEarlierToday && !existingSet.has(quickKey);

    if (!needsReadAward && !needsWordsAward && !needsQuickSync) return;

    let awardedTotal = 0;
    let lastToastLabelAr = '';
    let lastToastLabelEn = '';
    const activeMult = isDoublePointsActive(rewardsWallet) ? 2 : 1;

    setRewardsWallet((prev) => {
      const prevSet = new Set(prev.rewardedMissionKeys ?? []);
      const freshKeys: string[] = [];
      const mult = isDoublePointsActive(prev) ? 2 : 1;
      const newEntries: Array<{
        id: string;
        type: 'daily_mission';
        points: number;
        labelAr: string;
        labelEn: string;
        timestamp: number;
      }> = [];
      let ptsToAdd = 0;
      const now = Date.now();

      if (lessonsReadToday >= 2 && !prevSet.has(readKey)) {
        freshKeys.push(readKey);
        const pts = MISSION_READ_2_LESSONS_POINTS * mult;
        ptsToAdd += pts;
        newEntries.push({
          id: `mission_read_${todayKey}`,
          type: 'daily_mission',
          points: pts,
          labelAr: `مهمة يومية: قراءة درسين${mult === 2 ? ' (2x)' : ''}`,
          labelEn: `Mission: Read 2 lessons${mult === 2 ? ' (2x)' : ''}`,
          timestamp: now,
        });
      }

      if (wordsPracticedToday >= 10 && !prevSet.has(wordsKey)) {
        freshKeys.push(wordsKey);
        const pts = MISSION_PRACTICE_10_WORDS_POINTS * mult;
        ptsToAdd += pts;
        newEntries.push({
          id: `mission_words_${todayKey}`,
          type: 'daily_mission',
          points: pts,
          labelAr: `مهمة يومية: ممارسة 10 كلمات${mult === 2 ? ' (2x)' : ''}`,
          labelEn: `Mission: Practice 10 words${mult === 2 ? ' (2x)' : ''}`,
          timestamp: now + 1,
        });
      }

      if (quickStudyDoneEarlierToday && !prevSet.has(quickKey)) {
        freshKeys.push(quickKey);
      }

      if (freshKeys.length === 0) return prev;

      return {
        ...prev,
        balance: prev.balance + ptsToAdd,
        totalEarned: prev.totalEarned + ptsToAdd,
        rewardedMissionKeys: [...(prev.rewardedMissionKeys ?? []), ...freshKeys].slice(-90),
        recentEarnings:
          newEntries.length > 0
            ? appendPointEarningEntries(prev.recentEarnings, newEntries)
            : prev.recentEarnings,
      };
    });

    if (needsReadAward) {
      awardedTotal += MISSION_READ_2_LESSONS_POINTS * activeMult;
      lastToastLabelAr = `مهمة يومية: قراءة درسين${activeMult === 2 ? ' (2x)' : ''}`;
      lastToastLabelEn = `Mission: Read 2 lessons${activeMult === 2 ? ' (2x)' : ''}`;
    }
    if (needsWordsAward) {
      awardedTotal += MISSION_PRACTICE_10_WORDS_POINTS * activeMult;
      lastToastLabelAr = needsReadAward
        ? `إتمام مهمتين يوميتين${activeMult === 2 ? ' (2x)' : ''}`
        : `مهمة يومية: ممارسة 10 كلمات${activeMult === 2 ? ' (2x)' : ''}`;
      lastToastLabelEn = needsReadAward
        ? `2 Daily Missions completed${activeMult === 2 ? ' (2x)' : ''}`
        : `Mission: Practice 10 words${activeMult === 2 ? ' (2x)' : ''}`;
    }
    if (awardedTotal > 0) {
      showPointsEarnedToast(awardedTotal, lastToastLabelAr, lastToastLabelEn);
    }
  }, [
    currentUser,
    rewardsWallet.openingBalanceGranted,
    rewardsWallet.rewardedMissionKeys,
    rewardsWallet.recentEarnings,
    rewardsWallet.doublePointsExpiresAt,
    dailyLogs,
    todayKey,
    wordsToday,
    setRewardsWallet,
    showPointsEarnedToast,
  ]);

  const unlockedFonts = useMemo<ArabicFontStyle[]>(() => {
    const owned = REWARDS_SHOP_CATALOG.filter(
      (item) =>
        item.category === 'reader_font' &&
        item.fontValue &&
        rewardsWallet.ownedItemIds.includes(item.id)
    ).map((item) => item.fontValue as ArabicFontStyle);
    return Array.from(new Set([FREE_BASELINE_FONT, ...owned, preferences.fontStyle]));
  }, [rewardsWallet.ownedItemIds, preferences.fontStyle]);

  const unlockedThemes = useMemo<ReaderTheme[]>(() => {
    const currentTheme = normalizeReadingTheme(preferences.readingTheme);
    const owned = REWARDS_SHOP_CATALOG.filter(
      (item) =>
        item.category === 'reader_theme' &&
        item.themeValue &&
        rewardsWallet.ownedItemIds.includes(item.id)
    ).map((item) => item.themeValue as ReaderTheme);
    return Array.from(new Set([FREE_BASELINE_THEME, ...owned, currentTheme]));
  }, [rewardsWallet.ownedItemIds, preferences.readingTheme]);

  const ownedShopBadgeIds = useMemo(
    () =>
      rewardsWallet.ownedItemIds.filter((id) =>
        REWARDS_SHOP_CATALOG.some(
          (item) => item.id === id && item.category === 'achievement_badge'
        )
      ),
    [rewardsWallet.ownedItemIds]
  );

  const handleApplyRewardItem = useCallback(
    (item: RewardShopItem) => {
      if (item.category === 'reader_font' && item.fontValue) {
        handleUpdatePreferences((prev) => ({
          ...prev,
          fontStyle: item.fontValue as ArabicFontStyle,
        }));
      } else if (item.category === 'reader_theme' && item.themeValue) {
        handleUpdatePreferences((prev) => ({
          ...prev,
          readingTheme: item.themeValue as ReaderTheme,
        }));
        writeStoredReadingTheme(item.themeValue);
      } else if (item.category === 'achievement_badge') {
        if (item.badgeKind === 'frame') {
          setRewardsWallet((prev) => ({
            ...prev,
            equippedProfileFrameId: prev.equippedProfileFrameId === item.id ? null : item.id,
          }));
        } else {
          setRewardsWallet((prev) => ({
            ...prev,
            equippedShopBadgeId: prev.equippedShopBadgeId === item.id ? null : item.id,
          }));
        }
      }
    },
    [handleUpdatePreferences, setRewardsWallet]
  );

  const handleEquipShopBadge = useCallback(
    (badgeId: string | null) => {
      setRewardsWallet((prev) => ({
        ...prev,
        equippedShopBadgeId: badgeId,
      }));
    },
    [setRewardsWallet]
  );

  const handleEquipProfileFrame = useCallback(
    (frameId: string | null) => {
      setRewardsWallet((prev) => ({
        ...prev,
        equippedProfileFrameId: frameId,
      }));
    },
    [setRewardsWallet]
  );

  const handleConsumeCustomReadingCredit = useCallback((): boolean => {
    if ((rewardsWallet.customReadingCredits ?? 0) <= 0) return false;
    setRewardsWallet((prev) => {
      const current = prev.customReadingCredits ?? 0;
      if (current <= 0) return prev;
      return {
        ...prev,
        customReadingCredits: current - 1,
      };
    });
    return true;
  }, [rewardsWallet.customReadingCredits, setRewardsWallet]);

  const handleConsumeExtraQuizCredit = useCallback((): boolean => {
    if ((rewardsWallet.extraQuizCredits ?? 0) <= 0) return false;
    setRewardsWallet((prev) => {
      const current = prev.extraQuizCredits ?? 0;
      if (current <= 0) return prev;
      return {
        ...prev,
        extraQuizCredits: current - 1,
      };
    });
    return true;
  }, [rewardsWallet.extraQuizCredits, setRewardsWallet]);

  const handlePurchaseRewardItem = useCallback(
    (item: RewardShopItem): { ok: boolean; message?: string } => {
      if (item.id === 'streak-freeze') {
        if (streakFreezeState.charges >= MAX_STREAK_FREEZE_CHARGES) {
          return {
            ok: false,
            message: 'لديك الحد الأقصى (2/2) من شحنات تجميد السلسلة · Max charges reached.',
          };
        }
        if (rewardsWallet.balance < item.price) {
          return {
            ok: false,
            message: `تحتاج ${item.price - rewardsWallet.balance} نقطة إضافية · Insufficient points.`,
          };
        }
        setRewardsWallet((prev) => ({
          ...prev,
          balance: Math.max(0, prev.balance - item.price),
        }));
        setStreakFreezeState((prev) => ({
          ...prev,
          charges: Math.min(MAX_STREAK_FREEZE_CHARGES, prev.charges + 1),
        }));
        playMilestoneOrSuccessSfx();
        return {
          ok: true,
          message: 'تمت إضافة شحنة تجميد السلسلة بنجاح! · Streak Freeze added.',
        };
      }

      if (item.id === REWARD_2X_POINTS_PASS_ID || item.consumableKey === 'double_points_pass') {
        if (isDoublePointsActive(rewardsWallet)) {
          return {
            ok: false,
            message: 'تذكرة مضاعفة النقاط مفعّلة حالياً لمدة 24 ساعة · 2x Points Pass is already active.',
          };
        }
        if (rewardsWallet.balance < item.price) {
          return {
            ok: false,
            message: `تحتاج ${item.price - rewardsWallet.balance} نقطة إضافية · Insufficient points.`,
          };
        }
        const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
        setRewardsWallet((prev) => {
          if (prev.balance < item.price || isDoublePointsActive(prev)) return prev;
          return {
            ...prev,
            balance: prev.balance - item.price,
            doublePointsExpiresAt: expiresAt,
          };
        });
        playMilestoneOrSuccessSfx();
        return {
          ok: true,
          message: 'تم تفعيل تذكرة مضاعفة النقاط (2x) لمدة 24 ساعة! · 2x Points Pass activated!',
        };
      }

      if (
        item.id === REWARD_CUSTOM_READING_PACK_ID ||
        item.consumableKey === 'custom_reading_pack'
      ) {
        if (rewardsWallet.balance < item.price) {
          return {
            ok: false,
            message: `تحتاج ${item.price - rewardsWallet.balance} نقطة إضافية · Insufficient points.`,
          };
        }
        const grant = item.consumableGrantAmount ?? 3;
        setRewardsWallet((prev) => {
          if (prev.balance < item.price) return prev;
          return {
            ...prev,
            balance: prev.balance - item.price,
            customReadingCredits: (prev.customReadingCredits ?? 0) + grant,
          };
        });
        playMilestoneOrSuccessSfx();
        return {
          ok: true,
          message: `تمت إضافة +${grant} محاولات لتوليد نصوص قراءة مخصصة! · +${grant} Custom Reading credits added.`,
        };
      }

      if (
        item.id === REWARD_EXTRA_QUIZ_CREDITS_ID ||
        item.consumableKey === 'extra_quiz_credits'
      ) {
        if (rewardsWallet.balance < item.price) {
          return {
            ok: false,
            message: `تحتاج ${item.price - rewardsWallet.balance} نقطة إضافية · Insufficient points.`,
          };
        }
        const grant = item.consumableGrantAmount ?? 3;
        setRewardsWallet((prev) => {
          if (prev.balance < item.price) return prev;
          return {
            ...prev,
            balance: prev.balance - item.price,
            extraQuizCredits: (prev.extraQuizCredits ?? 0) + grant,
          };
        });
        playMilestoneOrSuccessSfx();
        return {
          ok: true,
          message: `تمت إضافة +${grant} محاولات لاختبارات الفهم الذكية! · +${grant} Extra Quiz credits added.`,
        };
      }

      if (rewardsWallet.ownedItemIds.includes(item.id)) {
        handleApplyRewardItem(item);
        return { ok: true, message: `تم تحديث تفعيل "${item.titleAr}" · Updated ${item.titleEn}` };
      }

      if (rewardsWallet.balance < item.price) {
        return {
          ok: false,
          message: `تحتاج ${item.price - rewardsWallet.balance} نقطة إضافية · Insufficient points.`,
        };
      }

      setRewardsWallet((prev) => {
        if (prev.balance < item.price || prev.ownedItemIds.includes(item.id)) {
          return prev;
        }
        const isFrame = item.category === 'achievement_badge' && item.badgeKind === 'frame';
        const isBadge = item.category === 'achievement_badge' && item.badgeKind !== 'frame';
        return {
          ...prev,
          balance: prev.balance - item.price,
          ownedItemIds: [...prev.ownedItemIds, item.id],
          equippedProfileFrameId: isFrame ? item.id : prev.equippedProfileFrameId,
          equippedShopBadgeId: isBadge ? item.id : prev.equippedShopBadgeId,
        };
      });

      if (item.category === 'reader_font' || item.category === 'reader_theme') {
        handleApplyRewardItem(item);
      }
      playMilestoneOrSuccessSfx();

      return {
        ok: true,
        message: `تم فتح وتفعيل "${item.titleAr}"! · Unlocked & applied ${item.titleEn}`,
      };
    },
    [
      streakFreezeState.charges,
      rewardsWallet,
      setRewardsWallet,
      setStreakFreezeState,
      handleApplyRewardItem,
    ]
  );

  const handleUnlockRewardInPlace = useCallback(
    (
      itemId: string
    ): {
      ok: boolean;
      missingPoints?: number;
      item?: RewardShopItem;
      message?: string;
    } => {
      const item = REWARDS_SHOP_CATALOG.find((entry) => entry.id === itemId);
      if (!item) {
        return { ok: false, message: 'Feature not found in Rewards catalog.' };
      }

      if (item.consumable) {
        if (rewardsWallet.balance < item.price) {
          const missingPoints = Math.max(1, item.price - rewardsWallet.balance);
          return {
            ok: false,
            missingPoints,
            item,
            message: `You need ${missingPoints} more points`,
          };
        }
        const res = handlePurchaseRewardItem(item);
        return {
          ok: res.ok,
          item,
          message: res.message,
        };
      }

      if (rewardsWallet.ownedItemIds.includes(item.id)) {
        return {
          ok: true,
          item,
          message: `تم فتح "${item.titleAr}" مسبقاً · Unlocked ${item.titleEn}`,
        };
      }
      if (rewardsWallet.balance < item.price) {
        const missingPoints = Math.max(1, item.price - rewardsWallet.balance);
        return {
          ok: false,
          missingPoints,
          item,
          message: `You need ${missingPoints} more points`,
        };
      }
      setRewardsWallet((prev) => {
        if (prev.balance < item.price || prev.ownedItemIds.includes(item.id)) {
          return prev;
        }
        const isFrame = item.category === 'achievement_badge' && item.badgeKind === 'frame';
        const isBadge = item.category === 'achievement_badge' && item.badgeKind !== 'frame';
        return {
          ...prev,
          balance: prev.balance - item.price,
          ownedItemIds: [...prev.ownedItemIds, item.id],
          equippedProfileFrameId: isFrame ? item.id : prev.equippedProfileFrameId,
          equippedShopBadgeId: isBadge ? item.id : prev.equippedShopBadgeId,
        };
      });

      if (item.category === 'reader_font' || item.category === 'reader_theme') {
        handleApplyRewardItem(item);
      }
      playMilestoneOrSuccessSfx();

      return {
        ok: true,
        item,
        message: `تم فتح "${item.titleAr}" وتفعيله! · Unlocked ${item.titleEn}`,
      };
    },
    [
      rewardsWallet.balance,
      rewardsWallet.ownedItemIds,
      setRewardsWallet,
      handleApplyRewardItem,
      handlePurchaseRewardItem,
    ]
  );

  const pronounceKeysToday = useMemo(
    () =>
      (rewardsWallet.rewardedPronounceKeys ?? []).filter((k) =>
        k.startsWith(`${todayKey}::`)
      ),
    [rewardsWallet.rewardedPronounceKeys, todayKey]
  );

  const pronounceDailyCount = Math.min(
    VOCAB_PRONOUNCE_DAILY_MAX_COUNT,
    pronounceKeysToday.length
  );

  const pronounceRewardedCardIdsToday = useMemo(
    () =>
      pronounceKeysToday
        .map((k) => k.split('::').slice(2).join('::'))
        .filter(Boolean),
    [pronounceKeysToday]
  );

  const handleAwardPronouncePoints = useCallback(
    (card: VocabCard): VocabPronounceAwardResult => {
      const today = getLocalDateKey();
      const existingToday = (rewardsWallet.rewardedPronounceKeys ?? []).filter((k) =>
        k.startsWith(`${today}::`)
      );
      if (existingToday.length >= VOCAB_PRONOUNCE_DAILY_MAX_COUNT) {
        return {
          awardedPoints: 0,
          dailyCount: VOCAB_PRONOUNCE_DAILY_MAX_COUNT,
          capped: true,
        };
      }

      const nextCount = existingToday.length + 1;
      const attemptKey = `${today}::${nextCount}::${card.id}`;
      const pts = VOCAB_PRONOUNCE_CHALLENGE_POINTS;

      setRewardsWallet((prev) => {
        const prevToday = (prev.rewardedPronounceKeys ?? []).filter((k) =>
          k.startsWith(`${today}::`)
        );
        if (prevToday.length >= VOCAB_PRONOUNCE_DAILY_MAX_COUNT) return prev;
        const seqKey = `${today}::${prevToday.length + 1}::${card.id}`;
        return {
          ...prev,
          balance: prev.balance + pts,
          totalEarned: prev.totalEarned + pts,
          rewardedPronounceKeys: [...(prev.rewardedPronounceKeys ?? []), seqKey].slice(-60),
          recentEarnings: appendPointEarningEntries(prev.recentEarnings, [
            {
              id: `pronounce_${attemptKey}_${Date.now()}`,
              type: 'pronunciation_challenge',
              points: pts,
              labelAr: `تحدّي النطق (${card.wordWithTashkeel})`,
              labelEn: `Pronunciation Challenge · ${stripTashkeel(card.wordWithTashkeel)}`,
              timestamp: Date.now(),
            },
          ]),
        };
      });

      showPointsEarnedToast(
        pts,
        `تحدّي النطق الناجح (${nextCount}/${VOCAB_PRONOUNCE_DAILY_MAX_COUNT})`,
        `Pronunciation Challenge (${nextCount}/${VOCAB_PRONOUNCE_DAILY_MAX_COUNT})`
      );

      return {
        awardedPoints: pts,
        dailyCount: nextCount,
        capped: false,
      };
    },
    [rewardsWallet.rewardedPronounceKeys, setRewardsWallet, showPointsEarnedToast]
  );

  const rewardedAudioKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    rewardedAudioKeysRef.current = new Set(rewardsWallet.rewardedAudioKeys ?? []);
  }, [rewardsWallet.rewardedAudioKeys]);

  const handleAwardAudioPoints = useCallback(
    ({
      attemptKey,
      labelAr,
      labelEn,
      scorePercent,
    }: {
      attemptKey: string;
      labelAr: string;
      labelEn: string;
      scorePercent?: number;
    }): number => {
      const cleanKey = attemptKey.trim();
      if (!cleanKey || rewardedAudioKeysRef.current.has(cleanKey)) {
        return 0;
      }
      rewardedAudioKeysRef.current.add(cleanKey);
      const baseEarned =
        AUDIO_PRACTICE_POINTS +
        (typeof scorePercent === 'number' && scorePercent >= 85 ? AUDIO_MASTERY_BONUS_POINTS : 0);
      const activeMult = isDoublePointsActive(rewardsWallet) ? 2 : 1;
      const earned = baseEarned * activeMult;

      setRewardsWallet((prev) => {
        const prevKeys = prev.rewardedAudioKeys ?? [];
        if (prevKeys.includes(cleanKey)) return prev;
        const mult = isDoublePointsActive(prev) ? 2 : 1;
        const finalPts = baseEarned * mult;
        return {
          ...prev,
          balance: prev.balance + finalPts,
          totalEarned: prev.totalEarned + finalPts,
          rewardedAudioKeys: [...prevKeys, cleanKey].slice(-150),
          recentEarnings: appendPointEarningEntries(prev.recentEarnings, [
            {
              id: `audio-${cleanKey}-${Date.now()}`,
              type: 'audio_practice',
              labelAr: `${labelAr}${mult === 2 ? ' (2x)' : ''}`,
              labelEn: `${labelEn}${mult === 2 ? ' (2x)' : ''}`,
              points: finalPts,
              timestamp: Date.now(),
            },
          ]),
        };
      });
      showPointsEarnedToast(
        earned,
        `${labelAr}${activeMult === 2 ? ' (2x)' : ''}`,
        `${labelEn}${activeMult === 2 ? ' (2x)' : ''}`
      );
      return earned;
    },
    [rewardsWallet.doublePointsExpiresAt, setRewardsWallet, showPointsEarnedToast]
  );

  const rewardedExamKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    rewardedExamKeysRef.current = new Set(rewardsWallet.rewardedExamKeys ?? []);
  }, [rewardsWallet.rewardedExamKeys]);

  const handleAwardExamPoints = useCallback(
    ({
      examKey,
      correctCount,
      totalCount,
      isChallenge,
    }: {
      examKey: string;
      correctCount: number;
      totalCount: number;
      focus: any;
      isChallenge?: boolean;
    }): { awardedPoints: number; basePoints: number; highScoreBonus: number; challengeBonus: number } => {
      const cleanKey = examKey.trim();
      const accuracyPercent = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
      const challengeMode = Boolean(isChallenge);
      if (!cleanKey || rewardedExamKeysRef.current.has(cleanKey)) {
        return { awardedPoints: 0, basePoints: 0, highScoreBonus: 0, challengeBonus: 0 };
      }
      rewardedExamKeysRef.current.add(cleanKey);
      const activeMult = isDoublePointsActive(rewardsWallet) ? 2 : 1;
      const basePoints = EXAM_COMPLETED_POINTS * activeMult;
      const highScoreBonus = (accuracyPercent >= 80 ? EXAM_HIGH_SCORE_BONUS_POINTS : 0) * activeMult;
      const challengeBonus = (challengeMode ? EXAM_CHALLENGE_BONUS_POINTS : 0) * activeMult;
      const totalPoints = basePoints + highScoreBonus + challengeBonus;

      const baseLabelAr = challengeMode
        ? 'إتمام امتحان التحدي المتقدم'
        : accuracyPercent >= 80
          ? 'إتمام امتحان بنتيجة مميزة'
          : 'إتمام الامتحان بنجاح';
      const baseLabelEn = challengeMode
        ? 'Challenge Exam Completed'
        : accuracyPercent >= 80
          ? 'High-Score Exam Completed'
          : 'Exam Completed';

      setRewardsWallet((prev) => {
        const prevKeys = prev.rewardedExamKeys ?? [];
        if (prevKeys.includes(cleanKey)) return prev;
        const mult = isDoublePointsActive(prev) ? 2 : 1;
        const pts =
          (EXAM_COMPLETED_POINTS +
            (accuracyPercent >= 80 ? EXAM_HIGH_SCORE_BONUS_POINTS : 0) +
            (challengeMode ? EXAM_CHALLENGE_BONUS_POINTS : 0)) *
          mult;
        return {
          ...prev,
          balance: prev.balance + pts,
          totalEarned: prev.totalEarned + pts,
          rewardedExamKeys: [...prevKeys, cleanKey].slice(-100),
          recentEarnings: appendPointEarningEntries(prev.recentEarnings, [
            {
              id: `exam-${cleanKey}-${Date.now()}`,
              type: 'exam_completed',
              labelAr: `${baseLabelAr}${mult === 2 ? ' (2x)' : ''}`,
              labelEn: `${baseLabelEn}${mult === 2 ? ' (2x)' : ''}`,
              points: pts,
              timestamp: Date.now(),
            },
          ]),
        };
      });
      showPointsEarnedToast(
        totalPoints,
        `${baseLabelAr}${activeMult === 2 ? ' (2x)' : ''}`,
        `${baseLabelEn}${activeMult === 2 ? ' (2x)' : ''}`
      );
      return {
        awardedPoints: totalPoints,
        basePoints,
        highScoreBonus,
        challengeBonus,
      };
    },
    [rewardsWallet.doublePointsExpiresAt, setRewardsWallet, showPointsEarnedToast]
  );

  const handleQuickStudyComplete = useCallback(() => {
    const today = getLocalDateKey();
    const missionKey = `${today}::quick-study`;
    const alreadyRewardedToday = (rewardsWallet.rewardedMissionKeys ?? []).includes(missionKey);
    if (alreadyRewardedToday) {
      return;
    }

    const activeMult = isDoublePointsActive(rewardsWallet) ? 2 : 1;
    const toastPts = MISSION_QUICK_STUDY_POINTS * activeMult;

    setRewardsWallet((prev) => {
      const prevKeys = prev.rewardedMissionKeys ?? [];
      if (prevKeys.includes(missionKey)) return prev;
      const mult = isDoublePointsActive(prev) ? 2 : 1;
      const pts = MISSION_QUICK_STUDY_POINTS * mult;
      return {
        ...prev,
        balance: prev.balance + pts,
        totalEarned: prev.totalEarned + pts,
        rewardedMissionKeys: [...prevKeys, missionKey].slice(-90),
        recentEarnings: appendPointEarningEntries(prev.recentEarnings, [
          {
            id: `quick_study_${today}`,
            type: 'quick_study',
            points: pts,
            labelAr: `مهمة يومية: دراسة سريعة${mult === 2 ? ' (2x)' : ''}`,
            labelEn: `Mission: Quick Study${mult === 2 ? ' (2x)' : ''}`,
            timestamp: Date.now(),
          },
        ]),
      };
    });
    showPointsEarnedToast(
      toastPts,
      `مهمة يومية: دراسة سريعة${activeMult === 2 ? ' (2x)' : ''}`,
      `Mission: Quick Study completed${activeMult === 2 ? ' (2x)' : ''}`
    );
  }, [
    rewardsWallet.rewardedMissionKeys,
    rewardsWallet.doublePointsExpiresAt,
    setRewardsWallet,
    showPointsEarnedToast,
  ]);

  const recordStudyActivity = useCallback(
    (actionType?: 'added' | 'reviewed' | 'translated', cardId?: string) => {
      const today = getLocalDateKey();
      const yesterday = getYesterdayDateKey();
      setStudyStreak((prev) => {
        if (prev.lastActivityDate === today) {
          return prev.count > 0 ? prev : { count: 1, lastActivityDate: today };
        }
        if (prev.lastActivityDate === yesterday) {
          return { count: prev.count + 1, lastActivityDate: today };
        }
        return { count: 1, lastActivityDate: today };
      });

      if (actionType) {
        setDailyLogs((prev) => {
          const current = prev[today] ?? { added: 0, reviewed: 0, translated: 0 };
          const existingIds = Array.isArray(current.wordIds) ? current.wordIds : [];
          const shouldRecordWordId =
            Boolean(cardId) && (actionType === 'added' || actionType === 'reviewed');
          const nextWordIds =
            shouldRecordWordId && cardId && !existingIds.includes(cardId)
              ? [...existingIds, cardId]
              : existingIds;
          return {
            ...prev,
            [today]: {
              ...current,
              [actionType]: current[actionType] + 1,
              ...(nextWordIds.length > 0 ? { wordIds: nextWordIds } : {}),
            },
          };
        });
      }
    },
    [setStudyStreak, setDailyLogs]
  );

  const levelInfo = LEVEL_LABELS[selectedLevel];

  const handleSelectLevel = (level: ProficiencyLevel) => {
    setSelectedLevel(level);
    setActiveLessonId(null);
    setWordSelection(null);
    const levelRate = getDefaultSpeechRateForLevel(level);
    updateActiveArabicPlaybackRate(levelRate);
    try {
      window.localStorage.setItem(SPEECH_RATE_STORAGE_KEY, String(levelRate));
      window.localStorage.removeItem(SPEECH_RATE_MANUAL_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    setPreferences((prev) =>
      prev.speechRate === levelRate ? prev : { ...prev, speechRate: levelRate }
    );
  };

  const handleVocabSubStateChange = useCallback((next: VocabularySubState) => {
    setSectionSubStates((prev) => ({ ...prev, vocabulary: next }));
  }, []);

  const handleListeningSubStateChange = useCallback((next: ListeningSubState) => {
    setSectionSubStates((prev) => ({ ...prev, listening: next }));
  }, []);

  const handleExamsSubStateChange = useCallback((next: ExamsSubState) => {
    setSectionSubStates((prev) => ({ ...prev, exams: next }));
  }, []);

  const handleHistorySubStateChange = useCallback((next: HistorySubState) => {
    setSectionSubStates((prev) => ({ ...prev, history: next }));
  }, []);

  const handleSelectTab = (tab: ActiveTab) => {
    if (activeTab !== tab || activeLessonId !== null) {
      stopAllAppAudio();
    }
    if (tab === 'vocabulary') {
      setPracticeScopeRequest((prev) => ({ scope: 'all', seq: prev.seq + 1 }));
      setSectionSubStates((prev) => ({
        ...prev,
        vocabulary: {
          ...prev.vocabulary,
          studyMode: 'cards',
          srsScope: 'all',
        },
      }));
    }
    if (tab === 'lessons') {
      setActiveLessonId(null);
    }
    setActiveHeroSwitch(null);
    setActiveTab(tab);
    setActiveNavSection(tab === 'lessons' ? 'home' : tab);
    setWordSelection(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenDifficultPractice = () => {
    stopAllAppAudio();
    setActiveHeroSwitch('practice');
    setPracticeScopeRequest((prev) => ({ scope: 'hard', seq: prev.seq + 1 }));
    setSectionSubStates((prev) => ({
      ...prev,
      vocabulary: {
        ...prev.vocabulary,
        studyMode: 'srs',
        filter: 'hard',
        srsScope: 'hard',
      },
    }));
    setActiveTab('vocabulary');
    setActiveNavSection('vocabulary');
    setWordSelection(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectHome = () => {
    if (activeTab !== 'lessons' || activeNavSection !== 'home' || activeLessonId !== null) {
      stopAllAppAudio();
    }
    setActiveHeroSwitch(null);
    setActiveTab('lessons');
    setActiveNavSection('home');
    setActiveLessonId(null);
    setWordSelection(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectLevelsNav = () => {
    if (activeTab !== 'lessons' || activeNavSection !== 'levels' || activeLessonId !== null) {
      stopAllAppAudio();
    }
    setActiveHeroSwitch('levels');
    setActiveTab('lessons');
    setActiveNavSection('levels');
    setActiveLessonId(null);
    setWordSelection(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUpdateReadingHistory = useCallback(
    (item: Partial<ReadingHistoryItem> & { lessonId: string; timeSpentDeltaMs?: number }) => {
      const { timeSpentDeltaMs, ...rest } = item;
      const deltaMs =
        typeof timeSpentDeltaMs === 'number' && timeSpentDeltaMs > 0
          ? Math.round(timeSpentDeltaMs)
          : 0;

      const today = getLocalDateKey();
      setDailyLogs((prev) => {
        const current = prev[today] ?? { added: 0, reviewed: 0, translated: 0 };
        const existingLessonIds = Array.isArray(current.readingLessonIds)
          ? current.readingLessonIds
          : [];
        const nextLessonIds =
          rest.lessonId && !existingLessonIds.includes(rest.lessonId)
            ? [...existingLessonIds, rest.lessonId]
            : existingLessonIds;
        const addedMinutes = deltaMs > 0 ? Math.max(0, Math.round(deltaMs / 60000)) : 0;
        return {
          ...prev,
          [today]: {
            ...current,
            lessonsRead: nextLessonIds.length,
            readingLessonIds: nextLessonIds,
            quizCompletedCount: rest.quizCompleted
              ? (current.quizCompletedCount ?? 0) + 1
              : current.quizCompletedCount,
            readingMinutes: Math.max(
              current.readingMinutes ?? 0,
              (current.readingMinutes ?? 0) + addedMinutes
            ),
          },
        };
      });

      setReadingHistory((prev) => {
        const existingIndex = prev.findIndex((h) => h.lessonId === rest.lessonId);
        const targetLesson = allLessons.find((l) => l.id === rest.lessonId);
        const now = Date.now();

        if (existingIndex >= 0) {
          const existing = prev[existingIndex];
          const updated: ReadingHistoryItem = {
            ...existing,
            ...rest,
            titleEn: rest.titleEn || existing.titleEn || targetLesson?.titleEn || 'Lesson',
            titleAr: rest.titleAr || existing.titleAr || targetLesson?.titleAr || '',
            level: rest.level || existing.level || targetLesson?.level || 'beginner',
            lastReadAt: Math.max(existing.lastReadAt, rest.lastReadAt ?? now),
            progressPercent: Math.max(existing.progressPercent, rest.progressPercent ?? 0),
            wordsInteracted: Math.max(existing.wordsInteracted, rest.wordsInteracted ?? 0),
            totalWords: rest.totalWords || existing.totalWords || 1,
            audioListened: Boolean(existing.audioListened || rest.audioListened),
            quizCompleted: Boolean(existing.quizCompleted || rest.quizCompleted),
            quizScore: rest.quizScore ?? existing.quizScore,
            timeSpentMs: Math.max(existing.timeSpentMs ?? 0, rest.timeSpentMs ?? 0) + deltaMs,
          };
          const next = [...prev];
          next.splice(existingIndex, 1);
          return [updated, ...next];
        }

        const newItem: ReadingHistoryItem = {
          lessonId: rest.lessonId,
          titleEn: rest.titleEn || targetLesson?.titleEn || 'Lesson',
          titleAr: rest.titleAr || targetLesson?.titleAr || '',
          level: rest.level || targetLesson?.level || 'beginner',
          lastReadAt: rest.lastReadAt ?? now,
          progressPercent: rest.progressPercent ?? 10,
          wordsInteracted: rest.wordsInteracted ?? 0,
          totalWords: rest.totalWords || 1,
          audioListened: Boolean(rest.audioListened),
          quizCompleted: Boolean(rest.quizCompleted),
          quizScore: rest.quizScore,
          timeSpentMs: (rest.timeSpentMs ?? 0) + deltaMs,
        };
        return [newItem, ...prev];
      });
    },
    [allLessons, setDailyLogs, setReadingHistory]
  );

  const handleClearReadingHistory = useCallback(() => {
    setReadingHistory([]);
  }, [setReadingHistory]);

  const handleRemoveReadingHistoryItem = useCallback(
    (lessonId: string) => {
      setReadingHistory((prev) => prev.filter((item) => item.lessonId !== lessonId));
    },
    [setReadingHistory]
  );

  const handleOpenLesson = (lessonId: string) => {
    recordStudyActivity();
    const today = getLocalDateKey();
    setDailyLogs((prev) => {
      const current = prev[today] ?? { added: 0, reviewed: 0, translated: 0 };
      const existingLessonIds = Array.isArray(current.readingLessonIds)
        ? current.readingLessonIds
        : [];
      const nextLessonIds = existingLessonIds.includes(lessonId)
        ? existingLessonIds
        : [...existingLessonIds, lessonId];
      return {
        ...prev,
        [today]: {
          ...current,
          lessonsRead: nextLessonIds.length,
          readingLessonIds: nextLessonIds,
        },
      };
    });
    setActiveHeroSwitch(null);
    setActiveTab('lessons');
    setActiveNavSection('home');
    setActiveLessonId(lessonId);
    setWordSelection(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddLesson = async (lesson: Lesson) => {
    if (!canAddContent || !currentUser) return;
    const authorRole = currentUser.role ?? lesson.authorRole ?? 'student';
    const isPublic = isPrivilegedLessonRole(authorRole);
    const normalizedLesson: Lesson = {
      ...lesson,
      authorId: resolvedCloudUserId || lesson.authorId || currentUser.id,
      authorName: lesson.authorName ?? currentUser.name ?? 'Contributor',
      authorRole,
      status: 'published',
      isPublic: resolveLessonPublicFlag(authorRole, 'published', isPublic),
    };

    setCustomLessons((prev) => [normalizedLesson, ...prev]);
    setSelectedLevel(normalizedLesson.level);
    setActiveTab('lessons');
    setActiveNavSection('levels');
    setActiveLessonId(null);
    setPublishNotice({
      lessonId: normalizedLesson.id,
      title: normalizedLesson.titleAr || normalizedLesson.titleEn,
      levelEn: LEVEL_LABELS[normalizedLesson.level].en,
      levelAr: LEVEL_LABELS[normalizedLesson.level].ar,
    });

    if (isSupabaseConfigured()) {
      const cloudRes = await upsertLessonToCloudWithResult(currentUser, normalizedLesson);
      if (cloudRes.ok) {
        if (cloudRes.userId) {
          setResolvedCloudUserId(cloudRes.userId);
        }
        if (cloudRes.lesson) {
          const synced = cloudRes.lesson;
          setCustomLessons((prev) =>
            prev.map((item) =>
              item.id === normalizedLesson.id
                ? {
                    ...normalizedLesson,
                    id: synced.id || normalizedLesson.id,
                    authorId: synced.authorId || normalizedLesson.authorId,
                    isPublic: synced.isPublic,
                    status: synced.status,
                  }
                : item
            )
          );
          if (synced.id && synced.id !== normalizedLesson.id) {
            setPublishNotice((prev) =>
              prev && prev.lessonId === normalizedLesson.id
                ? { ...prev, lessonId: synced.id }
                : prev
            );
          }
        }
        showLessonToast(
          true,
          normalizedLesson.isPublic
            ? 'Lesson saved to Supabase (Public for all users · للجميع).'
            : 'Lesson saved to Supabase (Private to your account · خاص بك).'
        );
      } else {
        console.warn('[Qalam Lessons] Failed to save lesson to Supabase:', cloudRes.error);
        showLessonToast(
          false,
          `Saved locally, but Supabase save failed: ${cloudRes.error || 'Unknown error'}`
        );
      }
    } else {
      showLessonToast(true, 'Lesson saved locally (Supabase is not configured).');
    }
  };

  const handleOpenAuth = (mode: 'login' | 'register' | 'forgot' | 'recovery' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalEmail('');
    setAuthModalNotice(null);
    setAuthModalError(null);
    setIsAuthModalOpen(true);
  };

  const handleLogout = () => {
    clearNavigationPersistence(sessionScope);
    logoutUser();
    setCurrentUser(null);
    setResolvedCloudUserId(null);
    setActiveLessonId(null);
    setActiveTab('lessons');
    setActiveNavSection('home');
    setSectionSubStates(DEFAULT_SECTION_SUBSTATES);
    setActiveHeroSwitch(null);
    setIsAddLessonOpen(false);
    setEditingLesson(null);
    setIsNotesOpen(false);
    setIsUserManagementOpen(false);
    setPublishNotice(null);
    setLessonToast(null);
    setVocabToast(null);
    setWordSelection(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEditLesson = useCallback(
    async (
      updatedLesson: Lesson,
      previousLesson: Lesson
    ): Promise<EditLessonSaveResult> => {
      if (!canEditLessons(currentUser)) {
        return {
          ok: false,
          error:
            'صلاحيات المدير أو المشرف مطلوبة لتعديل الدروس · Admin or Moderator privileges are required.',
        };
      }

      const words = countArabicWords(updatedLesson.textAr);
      const readingTimeMinutes = Math.max(1, Math.ceil((words || 30) / 35));
      const inferredSourceId =
        previousLesson.sourceLessonId ||
        (!isValidUuid(previousLesson.id) ? previousLesson.id : undefined);
      const effectiveRole = currentUser?.role ?? previousLesson.authorRole ?? 'moderator';

      const normalizedLesson: Lesson = {
        ...updatedLesson,
        sourceLessonId: inferredSourceId,
        readingTimeMinutes,
        isCustom: true,
        status: previousLesson.status === 'draft' ? 'draft' : 'published',
        isPublic:
          previousLesson.status === 'draft'
            ? false
            : typeof previousLesson.isPublic === 'boolean'
              ? previousLesson.isPublic
              : resolveLessonPublicFlag(effectiveRole, 'published', true),
        authorId: previousLesson.authorId || resolvedCloudUserId || currentUser?.id,
        authorName: previousLesson.authorName || currentUser?.name || 'Instructor',
        authorRole: previousLesson.authorRole || effectiveRole,
        createdAt: previousLesson.createdAt || Date.now(),
      };

      let finalLesson = normalizedLesson;

      if (isSupabaseConfigured()) {
        const cloudRes = await upsertLessonToCloudWithResult(currentUser, normalizedLesson);
        if (!cloudRes.ok) {
          console.warn('[Qalam Lessons] Failed to update lesson in Supabase:', cloudRes.error);
          return {
            ok: false,
            error:
              cloudRes.error ||
              'تعذّر حفظ تعديلات الدرس في Supabase. يرجى المحاولة مرة أخرى.',
          };
        }
        if (cloudRes.userId) {
          setResolvedCloudUserId(cloudRes.userId);
        }
        if (cloudRes.lesson) {
          finalLesson = {
            ...normalizedLesson,
            id: cloudRes.lesson.id || normalizedLesson.id,
            sourceLessonId: cloudRes.lesson.sourceLessonId || normalizedLesson.sourceLessonId,
            authorId: cloudRes.lesson.authorId || normalizedLesson.authorId,
            isPublic: cloudRes.lesson.isPublic ?? normalizedLesson.isPublic,
            status: cloudRes.lesson.status || normalizedLesson.status,
          };
        }
      }

      const prevDeterministicId = !isValidUuid(previousLesson.id)
        ? toDeterministicUuid(previousLesson.id)
        : previousLesson.id;

      setCustomLessons((prev) => {
        const remaining = prev.filter(
          (item) =>
            item.id !== previousLesson.id &&
            item.id !== finalLesson.id &&
            item.id !== prevDeterministicId &&
            (!inferredSourceId ||
              (item.id !== inferredSourceId && item.sourceLessonId !== inferredSourceId))
        );
        return [finalLesson, ...remaining].sort(
          (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
        );
      });

      setReadingHistory((prev) =>
        prev.map((entry) => {
          const matchesEntry =
            entry.lessonId === previousLesson.id ||
            entry.lessonId === finalLesson.id ||
            entry.lessonId === prevDeterministicId ||
            (inferredSourceId && entry.lessonId === inferredSourceId);
          if (!matchesEntry) return entry;
          return {
            ...entry,
            lessonId: finalLesson.id,
            titleAr: finalLesson.titleAr,
            titleEn: finalLesson.titleEn,
            level: finalLesson.level,
            totalWords: Math.max(1, words || entry.totalWords),
          };
        })
      );

      if (
        activeLessonId === previousLesson.id ||
        activeLessonId === prevDeterministicId ||
        (inferredSourceId && activeLessonId === inferredSourceId)
      ) {
        setActiveLessonId(finalLesson.id);
        setWordSelection(null);
      }

      if (previousLesson.level !== finalLesson.level) {
        setSelectedLevel(finalLesson.level);
      }

      showLessonToast(
        true,
        isSupabaseConfigured()
          ? `تم حفظ تعديلات الدرس «${finalLesson.titleAr || finalLesson.titleEn}» في Supabase بنجاح.`
          : `تم حفظ تعديلات الدرس «${finalLesson.titleAr || finalLesson.titleEn}» محلياً بنجاح.`
      );

      return { ok: true, lesson: finalLesson };
    },
    [
      activeLessonId,
      currentUser,
      resolvedCloudUserId,
      setCustomLessons,
      setReadingHistory,
      setSelectedLevel,
      showLessonToast,
    ]
  );

  const handleDeleteCustomLesson = async (lessonId: string) => {
    const target = customLessons.find((l) => l.id === lessonId);
    if (target && !canUserDeleteLesson(target, currentUser, resolvedCloudUserId)) {
      return;
    }
    setCustomLessons((prev) => prev.filter((l) => l.id !== lessonId));
    if (activeLessonId === lessonId) {
      setActiveLessonId(null);
    }
    setPublishNotice((prev) => (prev && prev.lessonId === lessonId ? null : prev));
    if (isSupabaseConfigured()) {
      const res = await deleteLessonFromCloudWithResult(lessonId);
      if (!res.ok) {
        console.warn('[Qalam Lessons] Failed to delete lesson from Supabase:', res.error);
        showLessonToast(
          false,
          `Removed locally, but Supabase delete failed: ${res.error || 'Unknown error'}`
        );
      } else if (res.skippedNonUuid) {
        showLessonToast(
          true,
          'Removed locally — this unpersisted draft had no UUID row in Supabase.'
        );
      } else {
        showLessonToast(true, 'Lesson deleted from Supabase.');
      }
    } else {
      showLessonToast(true, 'Lesson removed locally.');
    }
  };

  const handleApproveDraft = async (lessonId: string) => {
    if (!isAdminUser(currentUser)) return;
    let approvedLesson: Lesson | null = null;
    setCustomLessons((prev) =>
      prev.map((lesson) => {
        if (lesson.id !== lessonId) return lesson;
        approvedLesson = {
          ...lesson,
          status: 'published',
          isPublic: true,
        };
        return approvedLesson;
      })
    );
    if (approvedLesson && isSupabaseConfigured()) {
      const res = await upsertLessonToCloudWithResult(currentUser, approvedLesson);
      if (!res.ok) {
        console.warn('[Qalam Lessons] Failed to publish draft to Supabase:', res.error);
        showLessonToast(
          false,
          `Approved locally, but Supabase publish failed: ${res.error || 'Unknown error'}`
        );
      } else {
        if (res.lesson?.id && res.lesson.id !== lessonId) {
          const synced = res.lesson;
          setCustomLessons((prev) =>
            prev.map((lesson) =>
              lesson.id === lessonId
                ? {
                    ...lesson,
                    id: synced.id,
                    authorId: synced.authorId || lesson.authorId,
                    isPublic: synced.isPublic,
                    status: synced.status,
                  }
                : lesson
            )
          );
        }
        showLessonToast(true, 'Draft approved and published publicly to Supabase.');
      }
    }
  };

  const handleEditDraft = async (updatedLesson: Lesson) => {
    if (!isAdminUser(currentUser)) return;
    const normalized: Lesson = {
      ...updatedLesson,
      isPublic: updatedLesson.status === 'published' ? true : false,
    };
    setCustomLessons((prev) =>
      prev.map((lesson) => (lesson.id === normalized.id ? normalized : lesson))
    );
    if (isSupabaseConfigured()) {
      const res = await upsertLessonToCloudWithResult(currentUser, normalized);
      if (!res.ok) {
        console.warn('[Qalam Lessons] Failed to update draft in Supabase:', res.error);
        showLessonToast(
          false,
          `Updated locally, but Supabase save failed: ${res.error || 'Unknown error'}`
        );
      } else {
        if (res.lesson?.id && res.lesson.id !== normalized.id) {
          const synced = res.lesson;
          setCustomLessons((prev) =>
            prev.map((lesson) =>
              lesson.id === normalized.id
                ? {
                    ...lesson,
                    id: synced.id,
                    authorId: synced.authorId || lesson.authorId,
                    isPublic: synced.isPublic,
                    status: synced.status,
                  }
                : lesson
            )
          );
        }
        showLessonToast(true, 'Draft changes saved to Supabase.');
      }
    }
  };

  const handleDeleteDraft = async (lessonId: string) => {
    if (!isAdminUser(currentUser)) return;
    setCustomLessons((prev) => prev.filter((lesson) => lesson.id !== lessonId));
    if (activeLessonId === lessonId) {
      setActiveLessonId(null);
    }
    if (isSupabaseConfigured()) {
      const res = await deleteLessonFromCloudWithResult(lessonId);
      if (!res.ok) {
        console.warn('[Qalam Lessons] Failed to delete draft from Supabase:', res.error);
        showLessonToast(
          false,
          `Deleted locally, but Supabase delete failed: ${res.error || 'Unknown error'}`
        );
      } else if (res.skippedNonUuid) {
        showLessonToast(
          true,
          'Draft removed locally — it had no saved UUID row in Supabase.'
        );
      } else {
        showLessonToast(true, 'Draft deleted from Supabase.');
      }
    } else {
      showLessonToast(true, 'Draft removed locally.');
    }
  };

  const handleGenerateDailyDrafts = async () => {
    if (!isAdminUser(currentUser) || generatingDailyDrafts) return;
    setGeneratingDailyDrafts(true);
    setDailyCurriculumNotice(null);
    try {
      const result = await runDailyCurriculumAgent({
        existingLessons: customLessonsRef.current,
        currentUser,
        force: true,
      });

      if (result.addedLessons.length > 0) {
        setCustomLessons((prev) => {
          const existingIds = new Set(prev.map((l) => l.id));
          const fresh = result.addedLessons.filter((l) => !existingIds.has(l.id));
          return fresh.length > 0 ? [...fresh, ...prev] : prev;
        });
        setDailyCurriculumNotice(
          `Generated ${result.addedLessons.length} curated draft lesson(s) for ${result.date}${
            result.modelUsed ? ` via ${result.modelUsed}` : ''
          }. Review & approve below to publish to students.`
        );
      } else {
        setDailyCurriculumNotice(
          result.notice ||
            `All 3 curated daily lessons for ${result.date} (1 per level) already exist.`
        );
      }
    } catch (err) {
      setDailyCurriculumNotice(
        err instanceof Error ? err.message : 'Failed to generate daily curriculum drafts.'
      );
    } finally {
      setGeneratingDailyDrafts(false);
    }
  };

  const handleGenerateMoreDrafts = async (options: {
    targetLevel: 'all' | ProficiencyLevel;
    count: number;
  }) => {
    if (!isAdminUser(currentUser) || generatingDailyDrafts) return;
    setGeneratingDailyDrafts(true);
    setDailyCurriculumNotice(null);
    try {
      const result = await runOnDemandCurriculumAgent({
        targetLevel: options.targetLevel,
        count: options.count,
        existingLessons: customLessonsRef.current,
        currentUser,
      });

      if (result.addedLessons.length > 0) {
        setCustomLessons((prev) => {
          const existingIds = new Set(prev.map((l) => l.id));
          const fresh = result.addedLessons.filter((l) => !existingIds.has(l.id));
          return fresh.length > 0 ? [...fresh, ...prev] : prev;
        });
        setDailyCurriculumNotice(
          `تم توليد ${result.addedLessons.length} مسودة إضافية (${result.date})${
            result.modelUsed ? ` via ${result.modelUsed}` : ''
          }. راجعها واعتمدها للنشر.`
        );
      } else {
        setDailyCurriculumNotice(
          result.notice || 'لم يتم توليد نصوص إضافية جديدة؛ جرّب مستوى آخر.'
        );
      }
    } catch (err) {
      setDailyCurriculumNotice(
        err instanceof Error ? err.message : 'تعذر توليد نصوص إضافية.'
      );
    } finally {
      setGeneratingDailyDrafts(false);
    }
  };

  const getCacheKey = (word: string, contextSentence: string, level: ProficiencyLevel) =>
    `v3::${level}::${normalizeArabicWord(word)}::${stripTashkeel(contextSentence).replace(/\s+/g, ' ').trim().slice(0, 80)}`;

  const fetchWordAnalysis = async (selection: ActiveWordSelection): Promise<WordAnalysis> => {
    const targetLevel: ProficiencyLevel =
      selection.lessonLevel ?? activeLesson?.level ?? selectedLevel;
    const cacheKey = getCacheKey(selection.word, selection.contextSentence, targetLevel);

    // 1. Instant 0ms localStorage cache hit (ignoring any legacy fake placeholders)
    const cached = analysisCache[cacheKey];
    if (cached && !isFakePlaceholderTranslation(cached)) {
      return cached;
    }

    // 2. Reuse in-flight request if already running
    const existingPromise = inFlightRequests.current.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    const requestPromise = (async () => {
      const analysis = await analyzeArabicWordClient({
        word: selection.word,
        contextSentence: selection.contextSentence,
        level: targetLevel,
        isPhrase: selection.isPhrase,
        phraseCategory: selection.phraseCategory,
      });

      if (analysis.notice) {
        setApiNotice(analysis.notice);
      }

      if (!isFakePlaceholderTranslation(analysis)) {
        setAnalysisCache((prev) => ({ ...prev, [cacheKey]: analysis }));
      }
      return analysis;
    })();

    inFlightRequests.current.set(cacheKey, requestPromise);
    try {
      return await requestPromise;
    } finally {
      inFlightRequests.current.delete(cacheKey);
    }
  };

  const handleSelectWord = (selection: ActiveWordSelection) => {
    setWordSelection(selection);
    setAnalysisError(null);
    setJustSaved(false);
    setCompareState(INITIAL_COMPARE_STATE);
    setExtraExamplesLoading(false);
    setExtraExamplesNotice(null);

    const targetLevel: ProficiencyLevel =
      selection.lessonLevel ?? activeLesson?.level ?? selectedLevel;
    const isPhraseSelection = Boolean(
      selection.isPhrase || stripTashkeel(selection.word).replace(/\s+/g, ' ').trim().includes(' ')
    );
    const cacheKey = getCacheKey(selection.word, selection.contextSentence, targetLevel);
    const cached = analysisCache[cacheKey];

    if (isPhraseSelection) {
      recordStudyActivity('translated');
      setPopoverMode('translation');
      if (cached && !isFakePlaceholderTranslation(cached)) {
        setWordAnalysis(cached);
        setAnalysisLoading(false);
        return;
      }

      // If we already have rich detectedPhrase data, show it instantaneously and enrich in background if needed
      const dp = selection.detectedPhrase;
      if (dp && dp.meaningEn) {
        const metaCategoryAr = dp.categoryLabelAr;
        const metaCategoryEn = dp.categoryLabelEn;
        const instantDetected: WordAnalysis = {
          word: stripTashkeel(dp.diacritizedAr || selection.word),
          wordWithTashkeel: applySmartPartialTashkeel(dp.diacritizedAr || selection.word),
          vocalizedWord: stripFinalIrabForSpeech(dp.diacritizedAr || selection.word),
          partOfSpeech: metaCategoryEn,
          wordType: metaCategoryAr,
          root: '',
          transliteration: dp.transliteration || '',
          ...(dp.simpleArabicMeaning &&
          (targetLevel === 'intermediate' || targetLevel === 'advanced')
            ? { simpleArabicMeaning: dp.simpleArabicMeaning }
            : {}),
          englishMeaning: dp.meaningEn,
          examples: [
            ...(dp.exampleAr && dp.exampleEn
              ? [
                  {
                    arabic: dp.exampleAr,
                    english: dp.exampleEn,
                    contextLabel: `${metaCategoryEn} · Example`,
                  },
                ]
              : []),
            ...(selection.contextSentence &&
            normalizeArabicWord(selection.contextSentence) !== normalizeArabicWord(dp.exampleAr || '')
              ? [
                  {
                    arabic: applySmartPartialTashkeel(selection.contextSentence),
                    english: 'Original sentence from your lesson passage.',
                    contextLabel: 'Lesson Context',
                  },
                ]
              : []),
          ],
          level: targetLevel,
          source: dp.source === 'gemini' ? 'gemini' : 'lexicon',
          isPhrase: true,
          phraseCategory: dp.category,
        };
        setWordAnalysis(instantDetected);
        setAnalysisLoading(false);
        setAnalysisCache((prev) => ({ ...prev, [cacheKey]: instantDetected }));
        return;
      }

      // Curated phrase check (0ms) or live AI phrase analysis
      const curated = lookupFallbackWord(
        selection.word,
        selection.contextSentence,
        undefined,
        targetLevel
      );
      if (curated) {
        setWordAnalysis(curated);
        setAnalysisLoading(false);
        setAnalysisCache((prev) => ({ ...prev, [cacheKey]: curated }));
        return;
      }

      setWordAnalysis(null);
      setAnalysisLoading(true);
      void fetchWordAnalysis(selection)
        .then((res) => {
          if (
            activeWordSelectionRef.current?.word === selection.word &&
            activeWordSelectionRef.current?.contextSentence === selection.contextSentence
          ) {
            setWordAnalysis(res);
          }
        })
        .catch(() => {
          const fallback = buildResilientWordAnalysis(
            selection.word,
            selection.contextSentence,
            'Showing built-in Arabic phrase analysis.',
            targetLevel
          );
          if (
            activeWordSelectionRef.current?.word === selection.word &&
            activeWordSelectionRef.current?.contextSentence === selection.contextSentence
          ) {
            setWordAnalysis(fallback);
          }
        })
        .finally(() => {
          if (
            activeWordSelectionRef.current?.word === selection.word &&
            activeWordSelectionRef.current?.contextSentence === selection.contextSentence
          ) {
            setAnalysisLoading(false);
          }
        });
      return;
    }

    setPopoverMode('menu');
    if (cached && !isFakePlaceholderTranslation(cached)) {
      setWordAnalysis(cached);
    } else {
      setWordAnalysis(null);
    }
  };

  const handleTranslateWord = async () => {
    if (!wordSelection) return;
    recordStudyActivity('translated');
    setPopoverMode('translation');
    setAnalysisError(null);

    const targetLevel: ProficiencyLevel =
      wordSelection.lessonLevel ?? activeLesson?.level ?? selectedLevel;
    const cacheKey = getCacheKey(
      wordSelection.word,
      wordSelection.contextSentence,
      targetLevel
    );
    const cached = analysisCache[cacheKey];
    if (cached && !isFakePlaceholderTranslation(cached)) {
      setWordAnalysis(cached);
      setAnalysisLoading(false);
      return;
    }

    setAnalysisLoading(true);
    try {
      const result = await fetchWordAnalysis(wordSelection);
      setWordAnalysis(result);
      setAnalysisError(null);
    } catch (err) {
      console.warn('[Qalam Translation] fetchWordAnalysis threw error, using built-in analysis:', err);
      const fallback = buildResilientWordAnalysis(
        wordSelection.word,
        wordSelection.contextSentence,
        'Showing built-in Arabic analysis.',
        targetLevel
      );
      setWordAnalysis(fallback);
      setAnalysisError(null);
    } finally {
      setAnalysisLoading(false);
    }
  };

  const handleCompareWordInLesson = async () => {
    if (!wordSelection) return;
    const capturedSelection = wordSelection;
    const targetLevel: ProficiencyLevel =
      capturedSelection.lessonLevel ?? activeLesson?.level ?? selectedLevel;

    // If opened from translation mode while already open and resolved, toggle closed cleanly
    if (popoverMode === 'translation' && compareState.isOpen && !compareState.loading && !compareState.error) {
      setCompareState(INITIAL_COMPARE_STATE);
      return;
    }

    setPopoverMode('translation');
    setAnalysisError(null);

    // Ensure primary translation for the current context sentence is ready
    const primaryCacheKey = getCacheKey(
      capturedSelection.word,
      capturedSelection.contextSentence,
      targetLevel
    );
    const cachedPrimary = analysisCache[primaryCacheKey];
    if (!wordAnalysis && (!cachedPrimary || isFakePlaceholderTranslation(cachedPrimary))) {
      setAnalysisLoading(true);
      void fetchWordAnalysis(capturedSelection)
        .then((res) => {
          if (
            activeWordSelectionRef.current?.word === capturedSelection.word &&
            activeWordSelectionRef.current?.contextSentence === capturedSelection.contextSentence
          ) {
            setWordAnalysis(res);
          }
        })
        .catch(() => {
          const fallback = buildResilientWordAnalysis(
            capturedSelection.word,
            capturedSelection.contextSentence,
            'Showing built-in Arabic analysis.',
            targetLevel
          );
          if (
            activeWordSelectionRef.current?.word === capturedSelection.word &&
            activeWordSelectionRef.current?.contextSentence === capturedSelection.contextSentence
          ) {
            setWordAnalysis(fallback);
          }
        })
        .finally(() => {
          if (
            activeWordSelectionRef.current?.word === capturedSelection.word &&
            activeWordSelectionRef.current?.contextSentence === capturedSelection.contextSentence
          ) {
            setAnalysisLoading(false);
          }
        });
    } else if (!wordAnalysis && cachedPrimary && !isFakePlaceholderTranslation(cachedPrimary)) {
      setWordAnalysis(cachedPrimary);
      setAnalysisLoading(false);
    }

    const altSentence = findAlternateContextInLesson(
      activeLesson?.textAr || '',
      capturedSelection.word,
      capturedSelection.contextSentence
    );

    if (!altSentence) {
      setCompareState({
        isOpen: true,
        loading: false,
        sentence: null,
        analysis: null,
        notFoundInLesson: true,
        error: null,
      });
      return;
    }

    setCompareState({
      isOpen: true,
      loading: true,
      sentence: altSentence,
      analysis: null,
      notFoundInLesson: false,
      error: null,
    });

    try {
      const altAnalysis = await fetchWordAnalysis({
        ...capturedSelection,
        contextSentence: altSentence,
        lessonLevel: targetLevel,
      });
      if (
        activeWordSelectionRef.current?.word === capturedSelection.word &&
        activeWordSelectionRef.current?.contextSentence === capturedSelection.contextSentence
      ) {
        setCompareState({
          isOpen: true,
          loading: false,
          sentence: altSentence,
          analysis: altAnalysis,
          notFoundInLesson: false,
          error: null,
        });
      }
    } catch (err) {
      if (
        activeWordSelectionRef.current?.word === capturedSelection.word &&
        activeWordSelectionRef.current?.contextSentence === capturedSelection.contextSentence
      ) {
        setCompareState({
          isOpen: true,
          loading: false,
          sentence: altSentence,
          analysis: null,
          notFoundInLesson: false,
          error:
            err instanceof Error
              ? err.message
              : 'Unable to analyze the alternate lesson sentence right now.',
        });
      }
    }
  };

  const handleFetchMoreExamples = async () => {
    if (!wordSelection || extraExamplesLoading) return;
    let justUnlockedNotice: string | null = null;
    if (!rewardsWallet.ownedItemIds.includes(REWARD_VOCAB_MORE_EXAMPLES_ID)) {
      const unlockRes = handleUnlockRewardInPlace(REWARD_VOCAB_MORE_EXAMPLES_ID);
      if (!unlockRes.ok) {
        const missing = Math.max(1, unlockRes.missingPoints ?? 1);
        setExtraExamplesNotice(
          `You need ${missing} more points — تحتاج ${missing} نقطة إضافية لفتح ميزة الأمثلة الإضافية.`
        );
        return;
      }
      justUnlockedNotice =
        unlockRes.message || 'تم فتح ميزة الأمثلة الإضافية وتفعيلها! · Unlocked Extra Examples';
    }

    const capturedSelection = wordSelection;
    const targetLevel: ProficiencyLevel =
      capturedSelection.lessonLevel ?? activeLesson?.level ?? selectedLevel;
    const cacheKey = getCacheKey(
      capturedSelection.word,
      capturedSelection.contextSentence,
      targetLevel
    );

    setExtraExamplesLoading(true);
    setExtraExamplesNotice(justUnlockedNotice);

    try {
      let baseline =
        wordAnalysis && !isFakePlaceholderTranslation(wordAnalysis)
          ? wordAnalysis
          : analysisCache[cacheKey] && !isFakePlaceholderTranslation(analysisCache[cacheKey])
            ? analysisCache[cacheKey]
            : null;

      if (!baseline) {
        baseline = await fetchWordAnalysis(capturedSelection);
      }

      const fetched = await fetchMoreWordExamplesClient({
        word: baseline.wordWithTashkeel || capturedSelection.word,
        englishMeaning: baseline.englishMeaning,
        partOfSpeech: baseline.partOfSpeech,
        level: targetLevel,
        existingExamples: baseline.examples || [],
        count: 3,
      });

      const mergedExamples = mergeUniqueExamples(baseline.examples || [], fetched.examples);
      const updatedAnalysis: WordAnalysis = {
        ...baseline,
        examples: mergedExamples,
      };

      if (
        activeWordSelectionRef.current?.word === capturedSelection.word &&
        activeWordSelectionRef.current?.contextSentence === capturedSelection.contextSentence
      ) {
        setWordAnalysis(updatedAnalysis);
      }
      setAnalysisCache((prev) => ({ ...prev, [cacheKey]: updatedAnalysis }));

      // Also enrich an already-saved flashcard so saved cards gain these new examples immediately
      const rawNorm = normalizeArabicWord(capturedSelection.word);
      const standKey = normalizeStandaloneArabicKey(capturedSelection.word) || rawNorm;
      setVocabCards((prev) =>
        prev.map((card) => {
          const matches =
            card.normalizedKey === standKey ||
            card.normalizedKey === rawNorm ||
            normalizeArabicWord(card.wordWithTashkeel) === rawNorm ||
            normalizeStandaloneArabicKey(card.wordWithTashkeel) === standKey;
          if (!matches) return card;
          return {
            ...card,
            examples: mergeUniqueExamples(card.examples || [], fetched.examples),
          };
        })
      );

      if (fetched.examples.length > 0) {
        setExtraExamplesNotice(
          fetched.notice ||
            `Added ${fetched.examples.length} more usage example${fetched.examples.length === 1 ? '' : 's'} — ready for your flashcard.`
        );
      } else {
        setExtraExamplesNotice('No additional distinct examples were returned right now.');
      }
    } catch (err) {
      setExtraExamplesNotice(
        err instanceof Error ? err.message : 'Could not fetch more usage examples.'
      );
    } finally {
      setExtraExamplesLoading(false);
    }
  };

  const handleAddToVocabulary = () => {
    if (!wordSelection) return;
    recordStudyActivity();
    const rawNormalized = normalizeArabicWord(wordSelection.word);
    const normalizedKey = normalizeStandaloneArabicKey(wordSelection.word) || rawNormalized;
    const sourceLevel: ProficiencyLevel =
      wordSelection.lessonLevel ?? activeLesson?.level ?? selectedLevel;
    const cacheKey = getCacheKey(
      wordSelection.word,
      wordSelection.contextSentence,
      sourceLevel
    );

    if (vocabStatusMap.has(normalizedKey) || vocabStatusMap.has(rawNormalized)) {
      const existing = vocabCards.find(
        (c) =>
          c.normalizedKey === normalizedKey ||
          c.normalizedKey === rawNormalized ||
          normalizeStandaloneArabicKey(c.wordWithTashkeel) === normalizedKey
      );
      setWordSelection(null);
      setJustSaved(false);
      setCompareState(INITIAL_COMPARE_STATE);
      setExtraExamplesNotice(null);
      showVocabToast({
        wordAr: existing?.wordWithTashkeel || applySmartPartialTashkeel(wordSelection.word),
        meaning: existing?.englishMeaning || 'Saved in your flashcards',
        alreadySaved: true,
      });
      return;
    }

    const validCached =
      analysisCache[cacheKey] && !isFakePlaceholderTranslation(analysisCache[cacheKey])
        ? analysisCache[cacheKey]
        : null;
    const validCurrent =
      wordAnalysis && !isFakePlaceholderTranslation(wordAnalysis) ? wordAnalysis : null;
    const curatedBaseline = lookupFallbackWord(
      wordSelection.word,
      wordSelection.contextSentence,
      undefined,
      sourceLevel
    );

    const resolvedBase = validCurrent ?? validCached ?? curatedBaseline;
    const combinedExamples = resolvedBase
      ? mergeUniqueExamples(validCurrent?.examples || [], validCached?.examples || [])
      : [];
    const resolvedBaseline = resolvedBase
      ? {
          ...resolvedBase,
          examples: combinedExamples.length > 0 ? combinedExamples : resolvedBase.examples,
        }
      : null;
    const standaloneRaw = normalizeStandaloneVocabWord(
      resolvedBaseline?.wordWithTashkeel || wordSelection.word,
      {
        wordType: resolvedBaseline?.wordType,
        partOfSpeech: resolvedBaseline?.partOfSpeech,
      }
    );
    const standaloneWordAr = applySmartPartialTashkeel(
      standaloneRaw || resolvedBaseline?.wordWithTashkeel || wordSelection.word
    );
    const standaloneKey = normalizeStandaloneArabicKey(standaloneWordAr) || normalizedKey;

    const isPhraseCard = Boolean(
      wordSelection.isPhrase ||
        resolvedBaseline?.isPhrase ||
        stripTashkeel(wordSelection.word).replace(/\s+/g, ' ').trim().includes(' ')
    );
    const resolvedPhraseCategory =
      resolvedBaseline?.phraseCategory ??
      wordSelection.phraseCategory ??
      (isPhraseCard ? 'collocation' : undefined);
    const defaultPhraseLabelAr =
      resolvedPhraseCategory === 'idiom'
        ? 'تعبير اصطلاحي'
        : resolvedPhraseCategory === 'connector'
          ? 'أداة ربط'
          : 'تركيب شائع';
    const defaultPhraseLabelEn =
      resolvedPhraseCategory === 'idiom'
        ? 'Idiom'
        : resolvedPhraseCategory === 'connector'
          ? 'Connector'
          : 'Phrase';

    const instantAnalysis: WordAnalysis = resolvedBaseline ?? {
      word: stripTashkeel(standaloneWordAr) || stripTashkeel(wordSelection.word),
      wordWithTashkeel: standaloneWordAr,
      vocalizedWord: stripFinalIrabForSpeech(standaloneWordAr, {
        wordType: isPhraseCard ? defaultPhraseLabelAr : 'اسم',
        partOfSpeech: isPhraseCard ? defaultPhraseLabelEn : 'Vocabulary',
      }),
      partOfSpeech: isPhraseCard ? defaultPhraseLabelEn : 'Vocabulary',
      wordType: isPhraseCard ? defaultPhraseLabelAr : 'اسم',
      root: '',
      transliteration: '',
      englishMeaning: 'Translation pending — tap Translate or Edit to retry',
      examples: [],
      level: sourceLevel,
      ...(isPhraseCard ? { isPhrase: true, phraseCategory: resolvedPhraseCategory } : {}),
    };

    const newCardId = `vocab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const resolvedCardLevel = instantAnalysis.level ?? sourceLevel;
    const resolvedSimpleArMeaning =
      (resolvedCardLevel === 'intermediate' || resolvedCardLevel === 'advanced') &&
      instantAnalysis.simpleArabicMeaning?.trim()
        ? instantAnalysis.simpleArabicMeaning.trim()
        : undefined;
    const newCard: VocabCard = {
      ...instantAnalysis,
      id: newCardId,
      userId:
        currentUser && !currentUser.isGuest
          ? resolvedCloudUserId || currentUser.id
          : undefined,
      word: stripTashkeel(standaloneWordAr) || instantAnalysis.word,
      wordWithTashkeel: standaloneWordAr,
      normalizedKey: standaloneKey,
      lessonId: activeLesson?.id,
      lessonTitle: activeLesson?.titleEn,
      level: resolvedCardLevel,
      simpleArabicMeaning: resolvedSimpleArMeaning,
      isPhrase: isPhraseCard,
      ...(isPhraseCard && resolvedPhraseCategory
        ? { phraseCategory: resolvedPhraseCategory }
        : {}),
      root: isPhraseCard ? '' : instantAnalysis.root,
      vocalizedWord:
        instantAnalysis.vocalizedWord ||
        stripFinalIrabForSpeech(standaloneWordAr, {
          wordType: instantAnalysis.wordType,
          partOfSpeech: instantAnalysis.partOfSpeech,
        }),
      status: 'needs_review',
      createdAt: Date.now(),
    };

    setVocabCards((prev) => [newCard, ...prev]);
    setAnalysisError(null);
    setSavingVocab(false);
    recordStudyActivity('added', newCardId);
    setWordSelection(null);
    setJustSaved(false);
    setCompareState(INITIAL_COMPARE_STATE);
    setExtraExamplesNotice(null);
    playWordSavedSfx();
    showVocabToast({
      wordAr: newCard.wordWithTashkeel,
      meaning:
        newCard.englishMeaning && !newCard.englishMeaning.includes('Translation pending')
          ? newCard.englishMeaning
          : 'Added to Flashcards',
      alreadySaved: false,
    });

    // Background AI enrichment: upgrades the saved card seamlessly if Gemini responds with real translation data
    if (instantAnalysis.source !== 'gemini' && instantAnalysis.source !== 'cache') {
      const capturedSelection = wordSelection;
      void fetchWordAnalysis(capturedSelection)
        .then((enriched) => {
          if (enriched.source === 'gemini') {
            const enrichedStandaloneAr = applySmartPartialTashkeel(
              normalizeStandaloneVocabWord(enriched.wordWithTashkeel, {
                wordType: enriched.wordType,
                partOfSpeech: enriched.partOfSpeech,
              }) || enriched.wordWithTashkeel
            );
            setVocabCards((prev) =>
              prev.map((card) => {
                if (card.id !== newCardId || card.hasCustomEdits) return card;
                const finalLevel = enriched.level ?? card.level;
                const finalIsPhrase = Boolean(card.isPhrase || enriched.isPhrase);
                const finalPhraseCategory = enriched.phraseCategory ?? card.phraseCategory;
                const finalSimpleAr =
                  finalLevel === 'intermediate' || finalLevel === 'advanced'
                    ? enriched.simpleArabicMeaning?.trim() || card.simpleArabicMeaning?.trim() || undefined
                    : undefined;
                return {
                  ...card,
                  ...enriched,
                  word: stripTashkeel(enrichedStandaloneAr) || enriched.word,
                  wordWithTashkeel: enrichedStandaloneAr,
                  id: card.id,
                  normalizedKey:
                    normalizeStandaloneArabicKey(enrichedStandaloneAr) || card.normalizedKey,
                  lessonId: card.lessonId,
                  lessonTitle: card.lessonTitle,
                  level: finalLevel,
                  isPhrase: finalIsPhrase,
                  ...(finalIsPhrase && finalPhraseCategory
                    ? { phraseCategory: finalPhraseCategory }
                    : {}),
                  root: finalIsPhrase ? '' : enriched.root,
                  simpleArabicMeaning: finalSimpleAr,
                  examples: mergeUniqueExamples(card.examples || [], enriched.examples || []),
                  status: card.status,
                  createdAt: card.createdAt,
                };
              })
            );
            setWordAnalysis((curr) =>
              curr &&
              (normalizeStandaloneArabicKey(curr.word) === standaloneKey ||
                normalizeArabicWord(curr.word) === rawNormalized)
                ? {
                    ...enriched,
                    word: stripTashkeel(enrichedStandaloneAr) || enriched.word,
                    wordWithTashkeel: enrichedStandaloneAr,
                    isPhrase: Boolean(curr.isPhrase || enriched.isPhrase),
                    phraseCategory: enriched.phraseCategory ?? curr.phraseCategory,
                    root: curr.isPhrase || enriched.isPhrase ? '' : enriched.root,
                  }
                : curr
            );
          }
        })
        .catch((err) => {
          console.error('[Qalam Translation] Background vocabulary enrichment failed:', err);
          if (err instanceof Error && err.message && !curatedBaseline) {
            setWordAnalysis((curr) =>
              curr &&
              (normalizeStandaloneArabicKey(curr.word) === standaloneKey ||
                normalizeArabicWord(curr.word) === rawNormalized)
                ? {
                    ...curr,
                    notice: `Saved to vocabulary locally. ${err.message}`,
                  }
                : curr
            );
          }
        });
    }
  };

  const handleQuickSavePhrase = (
    phraseAr: string,
    contextSentence: string,
    detectedPhrase?: DetectedArabicPhrase
  ): boolean => {
    const cleanPhrase = phraseAr.trim();
    if (!cleanPhrase) return false;

    recordStudyActivity();
    const rawNormalized = normalizeArabicWord(cleanPhrase);
    const normalizedKey = normalizeStandaloneArabicKey(cleanPhrase) || rawNormalized;
    const sourceLevel: ProficiencyLevel = activeLesson?.level ?? selectedLevel;
    const cacheKey = getCacheKey(cleanPhrase, contextSentence, sourceLevel);

    if (vocabStatusMap.has(normalizedKey) || vocabStatusMap.has(rawNormalized)) {
      const existing = vocabCards.find(
        (c) =>
          c.normalizedKey === normalizedKey ||
          c.normalizedKey === rawNormalized ||
          normalizeStandaloneArabicKey(c.wordWithTashkeel) === normalizedKey
      );
      showVocabToast({
        wordAr: existing?.wordWithTashkeel || applySmartPartialTashkeel(cleanPhrase),
        meaning: existing?.englishMeaning || 'Saved in your flashcards',
        alreadySaved: true,
      });
      return true;
    }

    const validCached =
      analysisCache[cacheKey] && !isFakePlaceholderTranslation(analysisCache[cacheKey])
        ? analysisCache[cacheKey]
        : null;
    const curatedBaseline = lookupFallbackWord(
      cleanPhrase,
      contextSentence,
      undefined,
      sourceLevel
    );

    let resolvedBase: WordAnalysis | null = validCached ?? curatedBaseline;
    if (!resolvedBase && detectedPhrase?.meaningEn) {
      const metaCategoryAr = detectedPhrase.categoryLabelAr || 'تركيب شائع';
      const metaCategoryEn = detectedPhrase.categoryLabelEn || 'Phrase';
      resolvedBase = {
        word: stripTashkeel(detectedPhrase.diacritizedAr || cleanPhrase),
        wordWithTashkeel: applySmartPartialTashkeel(detectedPhrase.diacritizedAr || cleanPhrase),
        vocalizedWord: stripFinalIrabForSpeech(detectedPhrase.diacritizedAr || cleanPhrase),
        partOfSpeech: metaCategoryEn,
        wordType: metaCategoryAr,
        root: '',
        transliteration: detectedPhrase.transliteration || '',
        ...(detectedPhrase.simpleArabicMeaning &&
        (sourceLevel === 'intermediate' || sourceLevel === 'advanced')
          ? { simpleArabicMeaning: detectedPhrase.simpleArabicMeaning }
          : {}),
        englishMeaning: detectedPhrase.meaningEn,
        examples: [
          ...(detectedPhrase.exampleAr && detectedPhrase.exampleEn
            ? [
                {
                  arabic: detectedPhrase.exampleAr,
                  english: detectedPhrase.exampleEn,
                  contextLabel: `${metaCategoryEn} · Example`,
                },
              ]
            : []),
          ...(contextSentence
            ? [
                {
                  arabic: applySmartPartialTashkeel(contextSentence),
                  english: 'Original sentence from your lesson passage.',
                  contextLabel: 'Lesson Context',
                },
              ]
            : []),
        ],
        level: sourceLevel,
        source: detectedPhrase.source === 'gemini' ? 'gemini' : 'lexicon',
        isPhrase: true,
        phraseCategory: detectedPhrase.category,
      };
    }

    const standaloneRaw = normalizeStandaloneVocabWord(
      resolvedBase?.wordWithTashkeel || cleanPhrase,
      {
        wordType: resolvedBase?.wordType,
        partOfSpeech: resolvedBase?.partOfSpeech,
      }
    );
    const standaloneWordAr = applySmartPartialTashkeel(
      standaloneRaw || resolvedBase?.wordWithTashkeel || cleanPhrase
    );
    const standaloneKey = normalizeStandaloneArabicKey(standaloneWordAr) || normalizedKey;
    const resolvedPhraseCategory =
      resolvedBase?.phraseCategory ?? detectedPhrase?.category ?? 'collocation';
    const defaultPhraseLabelAr =
      resolvedPhraseCategory === 'idiom'
        ? 'تعبير اصطلاحي'
        : resolvedPhraseCategory === 'connector'
          ? 'أداة ربط'
          : 'تركيب شائع';
    const defaultPhraseLabelEn =
      resolvedPhraseCategory === 'idiom'
        ? 'Idiom'
        : resolvedPhraseCategory === 'connector'
          ? 'Connector'
          : 'Phrase';

    const instantAnalysis: WordAnalysis = resolvedBase ?? {
      word: stripTashkeel(standaloneWordAr) || stripTashkeel(cleanPhrase),
      wordWithTashkeel: standaloneWordAr,
      vocalizedWord: stripFinalIrabForSpeech(standaloneWordAr, {
        wordType: defaultPhraseLabelAr,
        partOfSpeech: defaultPhraseLabelEn,
      }),
      partOfSpeech: defaultPhraseLabelEn,
      wordType: defaultPhraseLabelAr,
      root: '',
      transliteration: '',
      englishMeaning: 'Translation pending — tap Translate or Edit to retry',
      examples: contextSentence
        ? [
            {
              arabic: applySmartPartialTashkeel(contextSentence),
              english: 'Original sentence from your lesson passage.',
              contextLabel: 'Lesson Context',
            },
          ]
        : [],
      level: sourceLevel,
      isPhrase: true,
      phraseCategory: resolvedPhraseCategory,
    };

    const newCardId = `vocab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const resolvedCardLevel = instantAnalysis.level ?? sourceLevel;
    const resolvedSimpleArMeaning =
      (resolvedCardLevel === 'intermediate' || resolvedCardLevel === 'advanced') &&
      instantAnalysis.simpleArabicMeaning?.trim()
        ? instantAnalysis.simpleArabicMeaning.trim()
        : undefined;

    const newCard: VocabCard = {
      ...instantAnalysis,
      id: newCardId,
      userId:
        currentUser && !currentUser.isGuest
          ? resolvedCloudUserId || currentUser.id
          : undefined,
      word: stripTashkeel(standaloneWordAr) || instantAnalysis.word,
      wordWithTashkeel: standaloneWordAr,
      normalizedKey: standaloneKey,
      lessonId: activeLesson?.id,
      lessonTitle: activeLesson?.titleEn,
      level: resolvedCardLevel,
      simpleArabicMeaning: resolvedSimpleArMeaning,
      isPhrase: true,
      phraseCategory: resolvedPhraseCategory,
      root: '',
      vocalizedWord:
        instantAnalysis.vocalizedWord ||
        stripFinalIrabForSpeech(standaloneWordAr, {
          wordType: instantAnalysis.wordType,
          partOfSpeech: instantAnalysis.partOfSpeech,
        }),
      status: 'needs_review',
      createdAt: Date.now(),
    };

    setVocabCards((prev) => [newCard, ...prev]);
    recordStudyActivity('added', newCardId);
    playWordSavedSfx();
    showVocabToast({
      wordAr: newCard.wordWithTashkeel,
      meaning:
        newCard.englishMeaning && !newCard.englishMeaning.includes('Translation pending')
          ? newCard.englishMeaning
          : 'Added to Flashcards',
      alreadySaved: false,
    });

    if (instantAnalysis.source !== 'gemini' && instantAnalysis.source !== 'cache') {
      void fetchWordAnalysis({
        word: cleanPhrase,
        contextSentence,
        lessonLevel: sourceLevel,
        isPhrase: true,
        phraseCategory: resolvedPhraseCategory,
        detectedPhrase,
        anchorRect: { top: 0, left: 0, bottom: 0, right: 0, width: 0 },
      })
        .then((enriched) => {
          if (enriched.source === 'gemini') {
            const enrichedStandaloneAr = applySmartPartialTashkeel(
              normalizeStandaloneVocabWord(enriched.wordWithTashkeel, {
                wordType: enriched.wordType,
                partOfSpeech: enriched.partOfSpeech,
              }) || enriched.wordWithTashkeel
            );
            setVocabCards((prev) =>
              prev.map((card) => {
                if (card.id !== newCardId || card.hasCustomEdits) return card;
                const finalLevel = enriched.level ?? card.level;
                const finalPhraseCategory = enriched.phraseCategory ?? card.phraseCategory;
                const finalSimpleAr =
                  finalLevel === 'intermediate' || finalLevel === 'advanced'
                    ? enriched.simpleArabicMeaning?.trim() || card.simpleArabicMeaning?.trim() || undefined
                    : undefined;
                return {
                  ...card,
                  ...enriched,
                  word: stripTashkeel(enrichedStandaloneAr) || enriched.word,
                  wordWithTashkeel: enrichedStandaloneAr,
                  id: card.id,
                  normalizedKey:
                    normalizeStandaloneArabicKey(enrichedStandaloneAr) || card.normalizedKey,
                  lessonId: card.lessonId,
                  lessonTitle: card.lessonTitle,
                  level: finalLevel,
                  isPhrase: true,
                  ...(finalPhraseCategory ? { phraseCategory: finalPhraseCategory } : {}),
                  root: '',
                  simpleArabicMeaning: finalSimpleAr,
                  examples: mergeUniqueExamples(card.examples || [], enriched.examples || []),
                  status: card.status,
                  createdAt: card.createdAt,
                };
              })
            );
          }
        })
        .catch(() => {
          // Keep locally saved baseline silently
        });
    }

    return true;
  };

  const handleUpdateVocabStatus = (id: string, status: PracticeStatus) => {
    recordStudyActivity('reviewed', id);
    setVocabCards((prev) =>
      prev.map((card) =>
        card.id === id ? { ...card, status, lastReviewedAt: Date.now() } : card
      )
    );
  };

  const handleRateVocabCard = (id: string, rating: SrsRating) => {
    recordStudyActivity('reviewed', id);
    const now = Date.now();
    const intervalDays = rating === 'hard' ? 0 : rating === 'good' ? 2 : 7;
    const nextReviewAt =
      rating === 'hard' ? now : now + intervalDays * 24 * 60 * 60 * 1000;
    const nextStatus: PracticeStatus =
      rating === 'hard' ? 'needs_review' : 'learned';

    setVocabCards((prev) =>
      prev.map((card) =>
        card.id === id
          ? {
              ...card,
              status: nextStatus,
              srsRating: rating,
              intervalDays,
              nextReviewAt,
              lastReviewedAt: now,
              reviewCount: (card.reviewCount ?? 0) + 1,
            }
          : card
      )
    );
  };

  const handleAddVocabCard = useCallback(
    async (newCard: VocabCard) => {
      const normalizedKey =
        newCard.normalizedKey ||
        normalizeStandaloneArabicKey(newCard.wordWithTashkeel) ||
        normalizeArabicWord(newCard.wordWithTashkeel || newCard.word);
      const rawNormalized = normalizeArabicWord(newCard.wordWithTashkeel || newCard.word);

      const existing = vocabCardsRef.current.find((c) => {
        const cNorm = c.normalizedKey || normalizeStandaloneArabicKey(c.wordWithTashkeel);
        const cRaw = normalizeArabicWord(c.wordWithTashkeel || c.word);
        return (
          (normalizedKey && (cNorm === normalizedKey || cRaw === normalizedKey)) ||
          (rawNormalized && (cNorm === rawNormalized || cRaw === rawNormalized))
        );
      });

      if (existing) {
        showVocabToast({
          wordAr: existing.wordWithTashkeel,
          meaning: existing.englishMeaning || 'Saved in your flashcards',
          alreadySaved: true,
        });
        throw new Error(
          `هذه الكلمة موجودة بالفعل في بطاقاتك (${existing.wordWithTashkeel}) · Word already exists in your deck.`
        );
      }

      const cardId =
        newCard.id ||
        `vocab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const resolvedLevel = newCard.level ?? selectedLevel;
      const resolvedSimpleArabicMeaning =
        (resolvedLevel === 'intermediate' || resolvedLevel === 'advanced') &&
        newCard.simpleArabicMeaning?.trim()
          ? newCard.simpleArabicMeaning.trim()
          : undefined;
      const cardToSave: VocabCard = {
        ...newCard,
        id: cardId,
        userId:
          currentUser && !currentUser.isGuest
            ? resolvedCloudUserId || currentUser.id
            : undefined,
        normalizedKey: normalizedKey || newCard.normalizedKey,
        level: resolvedLevel,
        simpleArabicMeaning: resolvedSimpleArabicMeaning,
        createdAt: newCard.createdAt || Date.now(),
        status: newCard.status || 'needs_review',
      };

      setVocabCards((prev) => [cardToSave, ...prev]);
      recordStudyActivity('added', cardToSave.id);

      if (
        cardToSave.englishMeaning &&
        !isFakePlaceholderTranslation({ englishMeaning: cardToSave.englishMeaning })
      ) {
        const level = cardToSave.level ?? selectedLevel;
        const cacheKey = getCacheKey(
          cardToSave.wordWithTashkeel,
          cardToSave.examples[0]?.arabic || cardToSave.wordWithTashkeel,
          level
        );
        setAnalysisCache((prev) => ({
          ...prev,
          [cacheKey]: {
            word: cardToSave.word,
            wordWithTashkeel: cardToSave.wordWithTashkeel,
            vocalizedWord: cardToSave.vocalizedWord,
            partOfSpeech: cardToSave.partOfSpeech,
            wordType: cardToSave.wordType,
            root: cardToSave.root,
            transliteration: cardToSave.transliteration,
            englishMeaning: cardToSave.englishMeaning,
            simpleArabicMeaning: cardToSave.simpleArabicMeaning,
            examples: cardToSave.examples,
            level,
            source: cardToSave.source ?? 'cache',
          },
        }));
      }

      playWordSavedSfx();
      showVocabToast({
        wordAr: cardToSave.wordWithTashkeel,
        meaning: cardToSave.englishMeaning || 'Added to Flashcards',
        alreadySaved: false,
      });
    },
    [
      currentUser,
      recordStudyActivity,
      resolvedCloudUserId,
      selectedLevel,
      setAnalysisCache,
      setVocabCards,
      showVocabToast,
    ]
  );

  const handleEditVocabCard = (updatedCard: VocabCard, previousCard: VocabCard) => {
    // Invalidate cached TTS audio for both previous and updated word & example sentences
    invalidateCachedArabicAudio(previousCard.wordWithTashkeel, 'word');
    if (previousCard.vocalizedWord) {
      invalidateCachedArabicAudio(previousCard.vocalizedWord, 'word');
    }
    invalidateCachedArabicAudio(updatedCard.wordWithTashkeel, 'word');
    if (updatedCard.vocalizedWord) {
      invalidateCachedArabicAudio(updatedCard.vocalizedWord, 'word');
    }

    for (const ex of previousCard.examples) {
      invalidateCachedArabicAudio(ex.arabic);
    }
    for (const ex of updatedCard.examples) {
      invalidateCachedArabicAudio(ex.arabic);
    }

    // Invalidate stale cached translations for previous/updated standalone word keys
    const prevRawKey = normalizeArabicWord(previousCard.wordWithTashkeel);
    const prevStandaloneKey = normalizeStandaloneArabicKey(previousCard.wordWithTashkeel);
    const nextRawKey = normalizeArabicWord(updatedCard.wordWithTashkeel);
    const nextStandaloneKey = normalizeStandaloneArabicKey(updatedCard.wordWithTashkeel);
    setAnalysisCache((prev) => {
      let changed = false;
      const next: Record<string, WordAnalysis> = {};
      for (const [k, val] of Object.entries(prev)) {
        const valRaw = normalizeArabicWord(val.wordWithTashkeel || val.word);
        const valStandalone = normalizeStandaloneArabicKey(val.wordWithTashkeel || val.word);
        const matchesEdited =
          valRaw === prevRawKey ||
          valRaw === nextRawKey ||
          valStandalone === prevStandaloneKey ||
          valStandalone === nextStandaloneKey;
        if (matchesEdited) {
          changed = true;
        } else {
          next[k] = val;
        }
      }
      return changed ? next : prev;
    });

    setVocabCards((prev) =>
      prev.map((card) => (card.id === updatedCard.id ? updatedCard : card))
    );
  };

  const handleDeleteVocabCard = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      // Cancel any pending debounced upsert so stale state cannot overwrite cloud deletion
      if (vocabAutoSyncTimerRef.current !== null) {
        window.clearTimeout(vocabAutoSyncTimerRef.current);
        vocabAutoSyncTimerRef.current = null;
      }

      if (currentUser && !currentUser.isGuest && isSupabaseConfigured()) {
        const cloudResult = await deleteVocabCardFromCloud(currentUser, id);
        if (!cloudResult.ok) {
          const message =
            cloudResult.error ||
            'Failed to delete flashcard from Supabase · تعذر حذف البطاقة من قاعدة البيانات.';
          console.error('[Qalam Vocab] Supabase delete failed:', {
            cardId: id,
            userId: currentUser.id,
            error: message,
          });
          setVocabDeleteError(message);
          showLessonToast(false, message);
          return { ok: false, error: message };
        }
      }

      setVocabDeleteError(null);
      addIdToStorageSet(DELETED_VOCAB_IDS_PREFIX, sessionScope, id);
      removeIdFromStorageSet(SYNCED_VOCAB_IDS_PREFIX, sessionScope, id);
      skipNextVocabAutoSyncRef.current = true;
      setVocabCards((prev) => prev.filter((card) => card.id !== id));
      return { ok: true };
    },
    [currentUser, sessionScope, setVocabCards, showLessonToast]
  );

  const handleBatchUpdateVocabStatus = useCallback(
    (ids: string[], status: PracticeStatus) => {
      const idSet = new Set(ids.filter(Boolean));
      if (idSet.size === 0) return;
      const now = Date.now();
      for (const id of idSet) {
        recordStudyActivity('reviewed', id);
      }
      setVocabCards((prev) =>
        prev.map((card) =>
          idSet.has(card.id) ? { ...card, status, lastReviewedAt: now } : card
        )
      );
    },
    [recordStudyActivity, setVocabCards]
  );

  const handleBatchDeleteVocabCards = useCallback(
    async (ids: string[]): Promise<{ ok: boolean; error?: string }> => {
      const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
      if (uniqueIds.length === 0) {
        return { ok: true };
      }

      if (vocabAutoSyncTimerRef.current !== null) {
        window.clearTimeout(vocabAutoSyncTimerRef.current);
        vocabAutoSyncTimerRef.current = null;
      }

      if (currentUser && !currentUser.isGuest && isSupabaseConfigured()) {
        const cloudResult = await deleteVocabCardsFromCloud(currentUser, uniqueIds);
        if (!cloudResult.ok) {
          const message =
            cloudResult.error ||
            'Failed to delete selected flashcards from Supabase · تعذر حذف البطاقات المحددة من قاعدة البيانات.';
          setVocabDeleteError(message);
          showLessonToast(false, message);
          return { ok: false, error: message };
        }
      }

      const idSet = new Set(uniqueIds);
      setVocabDeleteError(null);
      for (const id of uniqueIds) {
        addIdToStorageSet(DELETED_VOCAB_IDS_PREFIX, sessionScope, id);
        removeIdFromStorageSet(SYNCED_VOCAB_IDS_PREFIX, sessionScope, id);
      }
      skipNextVocabAutoSyncRef.current = true;
      setVocabCards((prev) => prev.filter((card) => !idSet.has(card.id)));
      return { ok: true };
    },
    [currentUser, sessionScope, setVocabCards, showLessonToast]
  );

  const handleToggleDifficultCard = (id: string) => {
    recordStudyActivity('reviewed', id);
    const now = Date.now();
    setVocabCards((prev) =>
      prev.map((card) => {
        if (card.id !== id) return card;
        if (card.srsRating === 'hard') {
          return {
            ...card,
            srsRating: undefined,
            lastReviewedAt: now,
          };
        }
        return {
          ...card,
          status: 'needs_review',
          srsRating: 'hard',
          intervalDays: 0,
          nextReviewAt: now,
          lastReviewedAt: now,
        };
      })
    );
  };

  const getDefaultNoteContext = useCallback((): NoteContextTag | null => {
    if (activeTab === 'lessons' && activeLesson) {
      return {
        type: 'lesson',
        label: activeLesson.titleAr || activeLesson.titleEn,
        refId: activeLesson.id,
      };
    }
    if (activeTab === 'vocabulary') {
      return {
        type: 'vocab',
        label: 'مفرداتي · My Vocabulary',
      };
    }
    if (activeTab === 'exams') {
      return {
        type: 'exam',
        label: 'الامتحانات · Exams',
      };
    }
    if (activeTab === 'listening') {
      return {
        type: 'listening',
        label: 'الاستماع والنطق · Listening & Pronunciation',
      };
    }
    return null;
  }, [activeLesson, activeTab]);

  const handleOpenNotes = useCallback(
    (explicitContext?: NoteContextTag) => {
      setActiveHeroSwitch('notes');
      setNotesContext(explicitContext ?? getDefaultNoteContext());
      setIsNotesOpen(true);
    },
    [getDefaultNoteContext]
  );

  const handleSaveNote = useCallback(
    async (input: {
      id?: string;
      title?: string;
      body: string;
      context?: NoteContextTag;
    }): Promise<SaveNoteResult> => {
      const trimmedBody = (input.body ?? '').trim();
      const trimmedTitle = (input.title ?? '').trim();

      if (!trimmedBody) {
        const message = 'Please write your note before saving · يرجى كتابة الملاحظة قبل الحفظ.';
        console.warn('[Qalam Notes] Note save rejected: empty body.');
        return { ok: false, error: message };
      }

      if (!currentUser) {
        const message = 'Please sign in before saving notes · يرجى تسجيل الدخول قبل حفظ الملاحظات.';
        console.warn('[Qalam Notes] Note save rejected: no active user.');
        return { ok: false, error: message };
      }

      const now = Date.now();
      const existingNote = input.id
        ? studyNotes.find((note) => note.id === input.id)
        : undefined;

      const targetNote: StudyNote = existingNote
        ? {
            ...existingNote,
            title: trimmedTitle || undefined,
            body: trimmedBody,
            context: input.context,
            updatedAt: now,
          }
        : {
            id: input.id || `note-${now}-${Math.random().toString(36).slice(2, 7)}`,
            title: trimmedTitle || undefined,
            body: trimmedBody,
            context: input.context,
            createdAt: now,
            updatedAt: now,
          };

      if (!currentUser.isGuest && isSupabaseConfigured()) {
        const cloudResult = await upsertStudyNoteToCloud(currentUser, targetNote);
        if (!cloudResult.ok) {
          const message =
            cloudResult.error ||
            'Failed to save note to Supabase · تعذر حفظ الملاحظة في قاعدة البيانات.';
          console.error('[Qalam Notes] Supabase save failed:', {
            noteId: targetNote.id,
            userId: currentUser.id,
            error: message,
          });
          return { ok: false, syncedToCloud: false, error: message };
        }
      }

      removeIdFromStorageSet(DELETED_NOTE_IDS_PREFIX, sessionScope, targetNote.id);
      if (!currentUser.isGuest && isSupabaseConfigured()) {
        addIdToStorageSet(SYNCED_NOTE_IDS_PREFIX, sessionScope, targetNote.id);
      }

      skipNextNotesAutoSyncRef.current = true;
      setStudyNotes((prev) => {
        if (input.id && prev.some((n) => n.id === input.id)) {
          return prev.map((note) => (note.id === input.id ? targetNote : note));
        }
        return [targetNote, ...prev];
      });

      if (currentUser.isGuest) {
        return {
          ok: true,
          syncedToCloud: false,
          message: 'Saved locally (Guest mode) · تم الحفظ محليًا',
          note: targetNote,
        };
      }

      if (!isSupabaseConfigured()) {
        return {
          ok: true,
          syncedToCloud: false,
          message: 'Saved locally (Supabase not configured) · تم الحفظ محليًا',
          note: targetNote,
        };
      }

      return {
        ok: true,
        syncedToCloud: true,
        message: 'Saved to cloud · تم الحفظ في السحابة',
        note: targetNote,
      };
    },
    [currentUser, sessionScope, studyNotes, setStudyNotes]
  );

  const handleDeleteNote = useCallback(
    async (id: string): Promise<SaveNoteResult> => {
      // Cancel any pending debounced upsert so stale state cannot race with cloud deletion
      if (notesAutoSyncTimerRef.current !== null) {
        window.clearTimeout(notesAutoSyncTimerRef.current);
        notesAutoSyncTimerRef.current = null;
      }

      if (currentUser && !currentUser.isGuest && isSupabaseConfigured()) {
        const cloudResult = await deleteStudyNoteFromCloud(currentUser, id);
        if (!cloudResult.ok) {
          const message =
            cloudResult.error ||
            'Failed to delete note from Supabase · تعذر حذف الملاحظة.';
          console.error('[Qalam Notes] Supabase delete failed:', {
            noteId: id,
            userId: currentUser.id,
            error: message,
          });
          return { ok: false, error: message };
        }
      }

      addIdToStorageSet(DELETED_NOTE_IDS_PREFIX, sessionScope, id);
      removeIdFromStorageSet(SYNCED_NOTE_IDS_PREFIX, sessionScope, id);
      skipNextNotesAutoSyncRef.current = true;
      setStudyNotes((prev) => prev.filter((note) => note.id !== id));
      return { ok: true };
    },
    [currentUser, sessionScope, setStudyNotes]
  );

  const completedLessonsCount = useMemo(
    () => readingHistory.filter((item) => item.progressPercent >= 100).length,
    [readingHistory]
  );

  const activeWordKey = wordSelection ? normalizeArabicWord(wordSelection.word) : null;
  const activeStandaloneWordKey = wordSelection
    ? normalizeStandaloneArabicKey(wordSelection.word)
    : null;
  const currentWordSavedCard = useMemo(() => {
    if (!wordSelection) return null;
    return (
      vocabCards.find(
        (c) =>
          (activeStandaloneWordKey && c.normalizedKey === activeStandaloneWordKey) ||
          (activeWordKey && c.normalizedKey === activeWordKey) ||
          (activeWordKey && normalizeArabicWord(c.wordWithTashkeel) === activeWordKey) ||
          (activeStandaloneWordKey &&
            normalizeStandaloneArabicKey(c.wordWithTashkeel) === activeStandaloneWordKey)
      ) ?? null
    );
  }, [wordSelection, vocabCards, activeWordKey, activeStandaloneWordKey]);
  const isCurrentWordSaved = activeWordKey ? vocabStatusMap.has(activeWordKey) : false;
  const isViewingLesson = Boolean(currentUser && activeTab === 'lessons' && activeLesson);
  const isHomeStreakVisible = Boolean(
    currentUser && activeTab === 'lessons' && activeNavSection === 'home' && !isViewingLesson
  );

  useEffect(() => {
    if (!isHomeStreakVisible) {
      setStreakConfettiKey(0);
      return;
    }
    if (!activeMilestoneUnlock) return;
    if (
      confettiPlayedMilestone &&
      confettiPlayedMilestone.target === activeMilestoneUnlock.target &&
      confettiPlayedMilestone.date === todayKey
    ) {
      return;
    }

    setConfettiPlayedMilestone({
      target: activeMilestoneUnlock.target,
      date: todayKey,
    });
    streakConfettiCounterRef.current += 1;
    setStreakConfettiKey(streakConfettiCounterRef.current);
  }, [
    isHomeStreakVisible,
    activeMilestoneUnlock,
    confettiPlayedMilestone,
    todayKey,
    setConfettiPlayedMilestone,
  ]);

  useEffect(() => {
    if (streakConfettiKey <= 0) return;
    const timer = window.setTimeout(() => {
      setStreakConfettiKey(0);
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [streakConfettiKey]);

  return (
    <div
      className="min-h-screen flex flex-col overflow-x-clip bg-[#FAFBF8] text-[#1F2718]"
      onDragStart={(e) => {
        if (e.target instanceof HTMLImageElement || e.target instanceof SVGElement) {
          e.preventDefault();
        }
      }}
    >
      {showSplash && <SplashOverlay onComplete={handleSplashComplete} />}
      <Navbar
        activeTab={activeTab}
        activeNavSection={activeNavSection}
        selectedLevel={selectedLevel}
        onSelectLevel={handleSelectLevel}
        levelCounts={levelCounts}
        pendingDraftsCount={pendingDraftLessons.length}
        onSelectHome={handleSelectHome}
        onSelectHistory={() => handleSelectTab('history')}
        onSelectLevels={handleSelectLevelsNav}
        onSelectTab={handleSelectTab}
        vocabCount={vocabCards.length}
        historyCount={readingHistory.length}
        currentUser={currentUser}
        canAddContent={canAddContent}
        onOpenAuth={handleOpenAuth}
        onOpenAddLesson={() => {
          if (canAddContent) {
            setActiveHeroSwitch('addText');
            setIsAddLessonOpen(true);
          }
        }}
        onOpenUserManagement={() => {
          if (isAdminUser(currentUser)) setIsUserManagementOpen(true);
        }}
        onLogout={handleLogout}
        notesCount={studyNotes.length}
        onOpenNotes={() => handleOpenNotes()}
        dailyWordGoal={dailyWordGoal}
        onChangeDailyGoal={setDailyWordGoal}
        vocabCards={vocabCards}
        todayLog={dailyLogs[todayKey]}
        todayKey={todayKey}
        isViewingLesson={isViewingLesson}
        rewardPoints={rewardsWallet.balance}
        totalEarnedPoints={rewardsWallet.totalEarned}
        qalamRank={qalamRankInfo.currentRank}
        recentPointEarnings={rewardsWallet.recentEarnings ?? []}
        rewardedMissionKeys={rewardsWallet.rewardedMissionKeys ?? []}
        streakFreezeCharges={streakFreezeState.charges}
        canClaimDailyBonus={dailyLoginBonusStatus.canClaim}
        dailyBonusPoints={dailyLoginBonusStatus.pointsToAward}
        dailyLoginStreakDays={dailyLoginBonusStatus.nextStreak}
        dailyBonusHoursRemaining={dailyLoginBonusStatus.hoursRemaining}
        onClaimDailyBonus={handleClaimDailyLoginBonus}
        onOpenRewardsShop={() => setIsRewardsShopOpen(true)}
        onOpenDailyMissions={() => setIsDailyMissionsOpen(true)}
        onStartQuickStudy={() => {
          if (vocabCards.length > 0) {
            setIsQuickStudyOpen(true);
          } else {
            handleSelectTab('vocabulary');
          }
        }}
        eveningReminderMuted={eveningReminderMuted}
        onToggleEveningReminderMute={() => setEveningReminderMuted((prev) => !prev)}
        ownedCollectibleIds={ownedShopBadgeIds}
        equippedShopBadgeId={rewardsWallet.equippedShopBadgeId}
        equippedProfileFrameId={rewardsWallet.equippedProfileFrameId}
        onEquipShopBadge={handleEquipShopBadge}
        onEquipProfileFrame={handleEquipProfileFrame}
        onOpenBadgesDrawer={() => setIsBadgesOpen(true)}
        onOpenFeedback={() => setIsFeedbackOpen(true)}
        onExitLesson={() => {
          setActiveLessonId(null);
          setActiveNavSection('levels');
          setActiveHeroSwitch('levels');
          setWordSelection(null);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {!currentUser ? (
        <>
          <LandingPage onGetStarted={(mode) => handleOpenAuth(mode)} />

          <footer className="border-t border-[#DCE5D3] bg-white/95 py-6">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#5A6552] sm:px-6 lg:px-8">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span dir="rtl" lang="ar" className="font-arabic-scheherazade text-lg font-bold text-[#2D3B22] select-none">
                    قَلَم
                  </span>
                  <span className="font-medium text-[#1F2718]">
                    Qalam — Contextual Arabic Reading &amp; Smart Flashcard Studio
                  </span>
                </div>
                <p className="text-[11px] text-[#6B7861]">
                  &copy; {new Date().getFullYear()} Qalam (قَلَم). Original Arabic lessons, exercises, and study prompts. All rights reserved.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => setIsFeedbackOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 font-semibold text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC]/60 transition-colors cursor-pointer"
                >
                  <MessageSquareHeart className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                  <span className="font-arabic-cairo">إرسال اقتراح أو بلاغ · Feedback</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAuth('login')}
                  className="font-semibold text-[#2D3B22] hover:underline cursor-pointer"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => handleOpenAuth('register')}
                  className="font-semibold text-[#9A6F14] hover:underline cursor-pointer"
                >
                  Create Free Account
                </button>
              </div>
            </div>
          </footer>

          <AuthModal
            isOpen={isAuthModalOpen}
            initialMode={authModalMode}
            initialEmail={authModalEmail}
            initialNotice={authModalNotice}
            initialError={authModalError}
            onClose={() => {
              setIsAuthModalOpen(false);
              setAuthModalNotice(null);
              setAuthModalError(null);
            }}
            onAuthenticated={(user) => {
              clearNavigationPersistence('guest-demo');
              migrateGuestDataToAccount(user.id);
              setCurrentUser(user);
              setActiveTab('lessons');
              setActiveNavSection('home');
              setSectionSubStates(DEFAULT_SECTION_SUBSTATES);
              setActiveHeroSwitch(null);
              setActiveLessonId(null);
              setWordSelection(null);
              setAuthModalNotice(null);
              setAuthModalError(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        </>
      ) : (
        <>
          {/* Friendly Non-Blocking API Notice Banner */}
          {apiNotice && (
            <div className="border-b border-[#E8B948]/40 bg-[#FEF9EC]">
              <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 text-xs text-[#5C4107] sm:px-6 lg:px-8">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="h-4 w-4 shrink-0 text-[#D4A338]" aria-hidden="true" />
                  <span dir="auto" className="leading-relaxed">{apiNotice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setApiNotice(null)}
                  aria-label="Dismiss notification"
                  className="rounded-md p-1 text-[#9A6F14] hover:bg-[#FBF3DC] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-1 w-full min-w-0">
            <DesktopSidebar
              activeTab={activeTab}
              activeNavSection={activeNavSection}
              selectedLevel={selectedLevel}
              onSelectLevel={handleSelectLevel}
              levelCounts={levelCounts}
              pendingDraftsCount={pendingDraftLessons.length}
              onSelectHome={handleSelectHome}
              onSelectHistory={() => handleSelectTab('history')}
              onSelectLevels={handleSelectLevelsNav}
              onSelectTab={handleSelectTab}
              vocabCount={vocabCards.length}
              vocabCards={vocabCards}
              historyCount={readingHistory.length}
              notesCount={studyNotes.length}
              onOpenNotes={() => handleOpenNotes()}
              badgesCount={unlockedBadges.length}
              onOpenBadges={() => setIsBadgesOpen(true)}
              canAddContent={canAddContent}
              onOpenAddLesson={() => {
                if (canAddContent) {
                  setActiveHeroSwitch('addText');
                  setIsAddLessonOpen(true);
                }
              }}
              isAdmin={isAdminUser(currentUser)}
              onOpenUserManagement={() => {
                if (isAdminUser(currentUser)) setIsUserManagementOpen(true);
              }}
              isViewingLesson={isViewingLesson}
              rewardPoints={rewardsWallet.balance}
              onOpenRewardsShop={() => setIsRewardsShopOpen(true)}
              onOpenFeedback={() => setIsFeedbackOpen(true)}
            />

            <div className="flex min-w-0 flex-1 flex-col">
              <main
                className={`mx-auto w-full max-w-6xl min-w-0 flex-1 ${
                  isViewingLesson
                    ? 'px-3 py-4 sm:px-6 sm:py-8 lg:px-8'
                    : 'px-4 py-6 sm:px-6 sm:py-8 lg:px-8'
                }`}
              >
        {activeTab === 'lessons' && (
          <>
            {activeLesson ? (
              <LessonReader
                lesson={activeLesson}
                preferences={preferences}
                onUpdatePreferences={handleUpdatePreferences}
                vocabStatusMap={vocabStatusMap}
                activeWordKey={activeWordKey}
                onSelectWord={handleSelectWord}
                onQuickSavePhrase={handleQuickSavePhrase}
                onBackToList={() => {
                  setActiveLessonId(null);
                  setActiveNavSection('levels');
                  setActiveHeroSwitch('levels');
                  setWordSelection(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onUpdateReadingHistory={handleUpdateReadingHistory}
                notesCount={studyNotes.length}
                onOpenNotes={(ctx) => handleOpenNotes(ctx)}
                canEditLesson={canEditAnyLesson}
                onEditLesson={(lessonToEdit) => setEditingLesson(lessonToEdit)}
                unlockedFonts={unlockedFonts}
                unlockedThemes={unlockedThemes}
                ownedRewardIds={rewardsWallet.ownedItemIds}
                rewardBalance={rewardsWallet.balance}
                onUnlockFeatureInPlace={handleUnlockRewardInPlace}
                onOpenDailyMissions={() => setIsDailyMissionsOpen(true)}
                onOpenRewardsShop={() => setIsRewardsShopOpen(true)}
                extraQuizCredits={rewardsWallet.extraQuizCredits ?? 0}
                onConsumeExtraQuizCredit={handleConsumeExtraQuizCredit}
              />
            ) : activeNavSection === 'levels' ? (
              <div className="space-y-6">
                {/* Dedicated Level Lessons Top Bar: Back to Home + Level Switcher */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleSelectHome}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-xs sm:text-sm font-semibold text-[#2D3B22] hover:border-[#3E522D]/60 hover:bg-[#EEF2E9] shadow-2xs transition-colors cursor-pointer touch-manipulation"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0 text-[#3E522D]" aria-hidden="true" />
                    <span className="font-arabic-cairo">الرئيسية</span>
                    <span className="text-[#5A6552] font-normal">· Home</span>
                  </button>

                  <div
                    role="group"
                    aria-label="Switch lesson level"
                    className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-white p-1 shadow-2xs"
                  >
                    {(['beginner', 'intermediate', 'advanced'] as ProficiencyLevel[]).map((lvl) => {
                      const info = LEVEL_LABELS[lvl];
                      const active = selectedLevel === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleSelectLevel(lvl)}
                          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer touch-manipulation ${
                            active
                              ? 'bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                              : 'text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718]'
                          }`}
                        >
                          <span dir="rtl" lang="ar" className="font-arabic-cairo">
                            {info.ar}
                          </span>
                          <span className="hidden sm:inline">{info.en}</span>
                          <span
                            className={`font-mono text-[10px] tabular-nums ${
                              active ? 'text-[#FAFBF8]/90' : 'text-[#6B7861]'
                            }`}
                          >
                            ({levelCounts[lvl]})
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Dedicated Filtered Lessons Section */}
                <section
                  id="lessons-list-section"
                  ref={levelsSectionRef}
                  className="scroll-mt-20 space-y-5 animate-fade-slide-up"
                >
                  <div className="rounded-3xl bg-gradient-to-br from-[#24301B] via-[#2D3B22] to-[#3B4D2B] p-5 sm:p-7 text-[#FAFBF8] shadow-lg">
                    <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                      <div className="space-y-1.5 min-w-[280px] flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#FEF08A]">
                          <BookOpen className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                          <span>Reading Curriculum</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[#DCE5D3]">
                            {filteredLessons.length} {filteredLessons.length === 1 ? 'lesson' : 'lessons'}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-baseline gap-2.5 sm:gap-3 min-w-0">
                          <h1
                            dir="rtl"
                            lang="ar"
                            className="font-arabic-cairo text-[clamp(1.3rem,2.8vw,1.875rem)] font-bold text-[#FACC15] leading-[1.35]"
                          >
                            دروس المستوى {levelInfo.ar}
                          </h1>
                          <span className="font-display text-[clamp(1rem,1.9vw,1.3rem)] font-semibold text-white">
                            {levelInfo.en} Lessons
                          </span>
                        </div>

                        <p className="text-xs sm:text-sm text-[#DCE5D3] leading-relaxed">
                          Read authentic Arabic texts, click any word for contextual translation, and save flashcards with audio.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSelectTab('history')}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <History className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                          <span className="font-arabic-cairo">سجل القراءة</span>
                          <span className="text-[11px] font-normal text-[#DCE5D3]">· History</span>
                          {readingHistory.length > 0 && (
                            <span className="font-mono text-[11px] font-bold text-[#FACC15] tabular-nums">
                              ({readingHistory.length})
                            </span>
                          )}
                        </button>

                        {canAddContent && (
                          <button
                            type="button"
                            onClick={() => setIsAddLessonOpen(true)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#1F2718] hover:brightness-105 shadow-sm transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="font-arabic-cairo">إضافة نص</span>
                            <span className="text-[11px] font-semibold">· Add Text</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {publishNotice && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] px-4 py-3 text-xs text-[#1F2718]">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3E522D]" aria-hidden="true" />
                        <span>
                          Added <span className="font-bold">{publishNotice.title}</span> to{' '}
                          <span className="font-semibold">
                            {publishNotice.levelEn} ({publishNotice.levelAr})
                          </span>
                          .
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => {
                            const id = publishNotice.lessonId;
                            setPublishNotice(null);
                            handleOpenLesson(id);
                          }}
                          className="font-semibold text-[#2D3B22] hover:underline cursor-pointer"
                        >
                          اقرأ · Read
                        </button>
                        <button
                          type="button"
                          onClick={() => setPublishNotice(null)}
                          aria-label="Dismiss added notice"
                          className="text-[#5A6552] hover:text-[#1F2718] cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    {filteredLessons.map((lesson) => {
                      const words = countArabicWords(lesson.textAr);
                      const firstLine = lesson.textAr.split('\n')[0]?.slice(0, 145) ?? '';
                      const readerFontClass = getArabicFontClass(preferences.fontStyle);

                      return (
                        <article
                          key={lesson.id}
                          className="group flex flex-col justify-between rounded-2xl border border-[#DCE5D3] bg-white p-6 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-[#3E522D]/60 hover:shadow-md"
                        >
                          <div className="space-y-4">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2E9] text-[#2D3B22] border border-[#DCE5D3]">
                                  {lesson.contentType !== 'text' && lesson.youtubeUrl ? (
                                    <Video className="h-5 w-5 text-[#9A6F14]" aria-hidden="true" />
                                  ) : (
                                    <BookOpen className="h-5 w-5 text-[#2D3B22]" aria-hidden="true" />
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6552] font-mono tabular-nums">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="h-3 w-3 text-[#6B7861]" aria-hidden="true" />
                                    <span>{lesson.readingTimeMinutes} min</span>
                                  </span>
                                  {words > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{words} words</span>
                                    </>
                                  )}
                                  {lesson.contentType !== 'text' && lesson.youtubeUrl && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="inline-flex items-center gap-1 text-[#9A6F14] font-semibold">
                                        <Video className="h-3 w-3" aria-hidden="true" />
                                        <span>Video</span>
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              {(canEditAnyLesson ||
                                canUserDeleteLesson(lesson, currentUser, resolvedCloudUserId)) && (
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {canEditAnyLesson && (
                                    <button
                                      type="button"
                                      onClick={() => setEditingLesson(lesson)}
                                      aria-label={`تعديل الدرس ${lesson.titleAr || lesson.titleEn}`}
                                      className="inline-flex items-center gap-1 rounded-lg border border-[#D4A338]/60 bg-[#FBF3DC] px-2.5 py-1 text-[11px] font-bold text-[#1F2718] hover:bg-[#F5E7BC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                    >
                                      <Pencil className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                                      <span className="font-arabic-cairo">تعديل</span>
                                      <span className="font-normal text-[#5A6552]">· Edit</span>
                                    </button>
                                  )}
                                  {canUserDeleteLesson(lesson, currentUser, resolvedCloudUserId) && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteCustomLesson(lesson.id)}
                                      aria-label={`Delete custom lesson ${lesson.titleEn}`}
                                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#6B7861] hover:bg-[#FEF2E8] hover:text-amber-800 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="space-y-1.5 min-w-0">
                              <h3
                                dir="rtl"
                                lang="ar"
                                className={`${readerFontClass} text-[clamp(1.25rem,2.6vw,1.75rem)] font-bold text-[#2D3B22] text-right leading-[1.75] break-words`}
                              >
                                {applySmartPartialTashkeel(lesson.titleAr)}
                              </h3>
                              {stripTashkeel(lesson.titleEn).trim() !==
                                stripTashkeel(lesson.titleAr).trim() && (
                                <h4 className="font-display text-[clamp(1.05rem,1.9vw,1.25rem)] font-bold text-[#1F2718] leading-snug">
                                  {lesson.titleEn}
                                </h4>
                              )}
                              <p className="text-sm text-[#5A6552] leading-relaxed">
                                {lesson.description}
                              </p>
                            </div>

                            {firstLine ? (
                              <p
                                dir="rtl"
                                lang="ar"
                                className={`rounded-xl bg-[#FAFBF8] border border-[#DCE5D3] px-4 py-3 ${readerFontClass} text-lg leading-[2.15] text-[#1F2718] line-clamp-2`}
                              >
                                {applySmartPartialTashkeel(firstLine)}...
                              </p>
                            ) : (
                              <div className="rounded-xl bg-[#FAFBF8] border border-[#DCE5D3] px-4 py-3 text-xs text-[#5A6552] flex items-center gap-2">
                                <Video className="h-4 w-4 text-[#D4A338] shrink-0" aria-hidden="true" />
                                <span>YouTube video lesson — open reader to watch the embedded clip.</span>
                              </div>
                            )}
                          </div>

                          <div className="mt-6 pt-4 border-t border-[#EEF2E9] flex flex-wrap items-center justify-between gap-2.5">
                            <span className="inline-flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs font-medium text-[#5A6552]">
                              <span>
                                {lesson.isDailyCurriculum
                                  ? 'Daily Curated Lesson'
                                  : lesson.isCustom
                                    ? `Uploaded by ${lesson.authorName || 'Contributor'}`
                                    : 'Curated Reading'}
                              </span>
                              {lesson.isCustom && (
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                    lesson.isPublic
                                      ? 'bg-[#EEF2E9] text-[#2D3B22]'
                                      : 'bg-[#FBF3DC] text-[#7A560B]'
                                  }`}
                                >
                                  {lesson.isPublic ? 'Public' : 'Private'}
                                </span>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleOpenLesson(lesson.id)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 shadow-sm transition-all active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <span className="font-arabic-cairo">اقرأ</span>
                              <span className="text-[#DCE5D3]">· Read</span>
                              <ArrowRight className="h-3.5 w-3.5 text-[#E8B948]" aria-hidden="true" />
                            </button>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              </div>
            ) : (
              <div className="space-y-8">
                {/* Unified Dark Olive Home Hero Card (No Direct Lessons List Below) */}
                <section
                  aria-label="Qalam study dashboard hero"
                  className="animate-fade-slide-up relative overflow-hidden rounded-2xl border border-[#3E522D] bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] text-[#FAFBF8] shadow-md"
                >
                  <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-40" />
                  <div className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[#D4A338]/15 blur-3xl" />
                  <div className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-[#DCE5D3]/10 blur-3xl" />

                  <div className="relative mx-auto max-w-4xl px-4 py-7 sm:px-8 sm:py-9 lg:px-10 lg:py-10 text-center space-y-5">
                    <div className="space-y-2.5">
                      {currentUser &&
                        (rewardsWallet.equippedProfileFrameId ||
                          rewardsWallet.equippedShopBadgeId) && (
                          <div className="flex items-center justify-center gap-2.5 pb-1">
                            {rewardsWallet.equippedProfileFrameId && (
                              <FramedUserAvatar
                                initials={getUserInitials(currentUser.name)}
                                equippedFrameId={rewardsWallet.equippedProfileFrameId}
                                size="md"
                                surface="dark"
                              />
                            )}
                            {rewardsWallet.equippedShopBadgeId && (
                              <CompactShopBadgeEmblem
                                equippedBadgeId={rewardsWallet.equippedShopBadgeId}
                                equippedFrameId={rewardsWallet.equippedProfileFrameId}
                                rankTitleAr={qalamRankInfo.currentRank.titleAr}
                                rankTitleEn={qalamRankInfo.currentRank.titleEn}
                                tooltipAlign="center"
                                size="md"
                              />
                            )}
                          </div>
                        )}
                      <h1
                        dir="rtl"
                        lang="ar"
                        className="font-arabic-cairo text-[clamp(1.5rem,3.9vw,2.5rem)] font-bold text-white leading-[1.45] max-w-full break-words"
                      >
                        <span>
                          {greetingDisplayName ? (
                            <>
                              {timeGreeting} يا <bdi>{greetingDisplayName}</bdi>
                            </>
                          ) : (
                            timeGreeting
                          )}
                        </span>
                        <span
                          aria-hidden="true"
                          className="qalam-wave-hand mr-2 select-none align-middle"
                        >
                          👋
                        </span>
                      </h1>

                      <div className="mx-auto max-w-2xl space-y-1.5">
                        <p
                          dir="rtl"
                          lang="ar"
                          className="font-arabic-cairo text-sm sm:text-base font-medium text-[#FAFBF8] leading-relaxed"
                        >
                          رحلتك في تعلم العربية مستمرة. خطوة صغيرة اليوم، تقدم كبير غدا.
                        </p>
                        <p className="text-xs sm:text-[13px] text-[#DCE5D3]/85 leading-relaxed">
                          Your Arabic learning journey continues. A small step today, big progress tomorrow.
                        </p>
                      </div>
                    </div>

                    {/* Non-duplicated Quick Study Actions Inside Hero */}
                    <div
                      role="group"
                      aria-label="Quick study actions"
                      className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 pt-1"
                    >
                      <button
                        type="button"
                        onClick={() => setIsQuickStudyOpen(true)}
                        className="qalam-switch-btn text-xs sm:text-sm font-bold"
                        title="مراجعة فورية لـ 5 بطاقات مستحقة · Instant 5-card review"
                      >
                        <Zap
                          className="h-4 w-4 shrink-0 text-[#FACC15]"
                          aria-hidden="true"
                        />
                        <span className="font-arabic-cairo">دراسة سريعة</span>
                        <span className="text-[11px] font-semibold text-[#DCE5D3]">
                          · Quick Study
                        </span>
                        {quickStudyDueCount > 0 && (
                          <span className="rounded-md bg-[#FACC15] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#1F2718]">
                            {Math.min(5, quickStudyDueCount)}
                            {quickStudyDueCount > 5 ? `/${quickStudyDueCount}` : ''}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        aria-pressed={activeHeroSwitch === 'practice'}
                        onClick={handleOpenDifficultPractice}
                        className={`qalam-switch-btn text-xs sm:text-sm font-semibold ${
                          activeHeroSwitch === 'practice' ? 'is-active font-bold' : ''
                        }`}
                      >
                        <Flame
                          className={`h-4 w-4 shrink-0 transition-colors duration-[180ms] ${
                            activeHeroSwitch === 'practice' ? 'text-[#2D3B22]' : 'text-[#FACC15]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-arabic-cairo">بطاقات التدريب</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            activeHeroSwitch === 'practice' ? 'text-[#3E522D]' : 'text-[#DCE5D3]'
                          }`}
                        >
                          · Practice Cards
                        </span>
                        {difficultCount > 0 && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums transition-colors duration-[180ms] ${
                              activeHeroSwitch === 'practice'
                                ? 'bg-[#2D3B22]/15 text-[#1F2718]'
                                : 'bg-[#182111]/60 text-[#FACC15]'
                            }`}
                          >
                            {difficultCount}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsDailyMissionsOpen(true)}
                        aria-pressed={isDailyMissionsOpen}
                        title="عرض المهام اليومية وكسب النقاط تلقائياً · View daily missions"
                        className={`qalam-switch-btn text-xs sm:text-sm font-semibold ${
                          isDailyMissionsOpen ? 'is-active font-bold' : ''
                        }`}
                      >
                        <Compass
                          className={`h-4 w-4 shrink-0 transition-colors duration-[180ms] ${
                            isDailyMissionsOpen ? 'text-[#2D3B22]' : 'text-[#FACC15]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-arabic-cairo">المهام اليومية</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            isDailyMissionsOpen ? 'text-[#3E522D]' : 'text-[#DCE5D3]'
                          }`}
                        >
                          · Daily Missions
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums transition-colors duration-[180ms] ${
                            dailyMissionsStatus.completedCount === 3
                              ? 'bg-[#FACC15] text-[#1F2718]'
                              : isDailyMissionsOpen
                              ? 'bg-[#2D3B22]/15 text-[#1F2718]'
                              : 'bg-[#182111]/60 text-[#FACC15]'
                          }`}
                        >
                          {dailyMissionsStatus.completedCount}/3
                        </span>
                      </button>
                    </div>

                    {/* Clean Daily Login Bonus & Badges Strip Inside Hero (No Duplicated Stat Counters) */}
                    <div className="mx-auto max-w-3xl border-t border-white/15 pt-4 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
                      {streakConfettiKey > 0 && (
                        <StreakConfettiCanvas triggerKey={streakConfettiKey} palette="dark" />
                      )}

                      <button
                        type="button"
                        onClick={handleClaimDailyLoginBonus}
                        title={
                          dailyLoginBonusStatus.canClaim
                            ? `مكافأة الدخول المتتالي (اليوم ${dailyLoginBonusStatus.nextStreak}): +${dailyLoginBonusStatus.pointsToAward} نقطة`
                            : `تم استلام مكافأة اليوم · المكافأة القادمة بعد ${dailyLoginBonusStatus.hoursRemaining} ساعة`
                        }
                        className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all whitespace-nowrap cursor-pointer shadow-xs ${
                          dailyLoginBonusStatus.canClaim
                            ? 'border border-[#FACC15] bg-gradient-to-r from-[#D4A338] to-[#FACC15] text-[#1F2718] hover:brightness-105 active:scale-[0.98]'
                            : 'border border-white/15 bg-white/[0.06] text-[#DCE5D3] hover:bg-white/[0.12]'
                        }`}
                      >
                        <span>{dailyLoginBonusStatus.canClaim ? '🎁' : '✓'}</span>
                        <span className="font-arabic-cairo">
                          {dailyLoginBonusStatus.canClaim
                            ? `استلام مكافأة الدخول (اليوم ${dailyLoginBonusStatus.nextStreak})`
                            : `تم الاستلام اليوم · Claimed (اليوم ${rewardsWallet.dailyLoginStreakDays || 1})`}
                        </span>
                        <span
                          className={`font-mono text-[11px] font-extrabold tabular-nums ${
                            dailyLoginBonusStatus.canClaim ? 'text-[#1F2718]' : 'text-[#FACC15]'
                          }`}
                        >
                          {dailyLoginBonusStatus.canClaim
                            ? `+${dailyLoginBonusStatus.pointsToAward} pts`
                            : `${dailyLoginBonusStatus.hoursRemaining}h left`}
                        </span>
                      </button>

                      {activeMilestoneUnlock ? (
                        <div className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-[#FACC15]/70 bg-[#FACC15]/15 px-3 py-1.5 text-xs font-bold text-[#FEF08A]">
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FACC15]" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() => setIsBadgesOpen(true)}
                            className="hover:underline cursor-pointer"
                          >
                            {activeMilestoneUnlock.rewardEn} Unlocked! · View Badges
                          </button>
                          <button
                            type="button"
                            onClick={dismissMilestoneUnlock}
                            aria-label="Acknowledge milestone reward"
                            className="rounded p-0.5 text-[#FEF08A]/85 hover:bg-white/15 hover:text-white cursor-pointer"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setIsBadgesOpen(true)}
                          title={`View streak badges (${unlockedBadges.length} unlocked)`}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs font-semibold text-[#FEF08A] hover:border-[#FACC15]/60 hover:bg-white/[0.12] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Award className="h-3.5 w-3.5 shrink-0 text-[#FACC15]" aria-hidden="true" />
                          <span className="font-arabic-cairo">الشارات</span>
                          <span className="text-[#DCE5D3]">·</span>
                          <span className="truncate max-w-[140px]">
                            {streakMilestoneInfo.latestEarned
                              ? streakMilestoneInfo.latestEarned.rewardEn
                              : `Badges (${unlockedBadges.length})`}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                </section>

                {/* Unified Sleek Statistics & Weekly Vocabulary Progress Section */}
                <section
                  id="home-learning-overview"
                  aria-label="Learning statistics and weekly progress"
                  className="scroll-mt-20 animate-fade-slide-up animate-delay-150 space-y-5"
                >
                  {/* Clean Unboxed Section Heading */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <GraduationCap className="h-5 w-5 shrink-0 text-[#3E522D]" aria-hidden="true" />
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
                        <h2 className="font-display text-lg sm:text-xl font-bold text-[#1F2718] leading-snug">
                          Learning Overview
                        </h2>
                        <span
                          dir="rtl"
                          lang="ar"
                          className="font-arabic-cairo text-sm font-bold text-[#3B4D2B]"
                        >
                          ملخص التعلّم والإحصاءات
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-[#5A6552]">
                      {levelInfo.en} · <span dir="rtl" lang="ar" className="font-arabic-cairo">{levelInfo.ar}</span>
                    </p>
                  </div>

                  {/* Automatic Streak Freeze Notice Banner */}
                  {streakFreezeState.lastUsedNotice &&
                    streakFreezeState.lastUsedNotice.dateKey === todayKey &&
                    freezeNoticeDismissedDate !== todayKey && (
                      <div
                        role="status"
                        aria-live="polite"
                        className="rounded-xl border border-[#E8B948]/70 bg-[#FBF3DC] px-4 py-3 flex items-start justify-between gap-3 text-xs text-[#1F2718]"
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <ShieldCheck
                            className="mt-0.5 h-4.5 w-4.5 shrink-0 text-[#9A6F14]"
                            aria-hidden="true"
                          />
                          <div className="min-w-0 space-y-0.5">
                            <p
                              dir="rtl"
                              lang="ar"
                              className="font-arabic-cairo font-bold text-[#2D3B22]"
                            >
                              تم استخدام شحنة تجميد السلسلة تلقائياً وحماية سلسلتك ({streakFreezeState.lastUsedNotice.streakPreserved} يوماً)!
                            </p>
                            <p className="text-[11px] text-[#5A6552]">
                              Streak Freeze automatically protected your{' '}
                              <strong>{streakFreezeState.lastUsedNotice.streakPreserved}-day</strong>{' '}
                              streak after missing yesterday. Remaining charges:{' '}
                              <span className="font-mono font-bold text-[#1F2718]">
                                {streakFreezeState.charges}/{MAX_STREAK_FREEZE_CHARGES}
                              </span>
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFreezeNoticeDismissedDate(todayKey)}
                          aria-label="Dismiss Streak Freeze notice"
                          className="rounded-md p-1 text-[#7A5B10] hover:bg-[#E8B948]/25 cursor-pointer shrink-0"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}

                  {/* 4 Symmetrical Balanced Summary Cards Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {/* 1. Daily Streak */}
                    <div
                      id="home-streak-card"
                      className={`relative min-w-0 overflow-hidden rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-3.5 transition-all bg-white shadow-xs ${
                        activeMilestoneUnlock
                          ? 'animate-streak-unlock border-[#E8B948] bg-gradient-to-br from-[#FFFDF4] via-white to-[#FBF3DC]/70'
                          : isDailyGoalReached
                          ? 'animate-daily-goal-streak-glow border-[#E8B948]/85 bg-gradient-to-br from-[#FFFDF7] via-white to-[#FBF3DC]/45'
                          : 'border-[#DCE5D3] hover:border-[#3E522D]/50'
                      }`}
                    >
                      {activeMilestoneUnlock && (
                        <div className="streak-shimmer-overlay" aria-hidden="true" />
                      )}
                      {streakConfettiKey > 0 && (
                        <StreakConfettiCanvas triggerKey={streakConfettiKey} palette="light" />
                      )}
                      <div className="relative flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#5A6552]">
                            Daily Streak{' '}
                            <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] text-[#6B7861]">
                              · السلسلة
                            </span>
                          </p>
                          <div className="mt-1 flex items-baseline gap-1.5">
                            <span className="font-mono text-2xl font-bold tabular-nums text-[#1F2718]">
                              <AnimatedStatNumber value={effectiveStreakCount} />
                            </span>
                            <span className="text-[11px] font-medium text-[#5A6552]">
                              {effectiveStreakCount === 1 ? 'day' : 'days'}
                            </span>
                          </div>
                          <p
                            className={`mt-0.5 text-[11px] font-semibold leading-snug ${
                              studiedToday ? 'text-[#9A6F14]' : 'text-[#6B7861]'
                            }`}
                          >
                            {studiedToday ? 'Active today · نشط اليوم' : 'Read to extend · اقرأ اليوم'}
                          </p>
                        </div>
                        <div
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                            activeMilestoneUnlock
                              ? 'animate-streak-badge-pop bg-gradient-to-br from-[#FACC15] to-[#D4A338] text-[#1F2718] border-[#B4831D]/40 shadow-xs'
                              : studiedToday
                              ? 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8B948]/50'
                              : 'bg-[#EEF2E9] text-[#5A6552] border-[#DCE5D3]'
                          }`}
                          aria-hidden="true"
                        >
                          {activeMilestoneUnlock ? (
                            <Award className="h-4.5 w-4.5" />
                          ) : (
                            <Flame className="h-4.5 w-4.5" />
                          )}
                        </div>
                      </div>

                      <div className="relative pt-3 border-t border-[#EEF2E9] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] leading-tight">
                          <span
                            className="truncate font-medium text-[#5A6552]"
                            title={`${streakMilestoneInfo.rewardEn} · ${streakMilestoneInfo.rewardAr} (${streakMilestoneInfo.target} days)`}
                          >
                            Next: <strong className="text-[#2D3B22]">{streakMilestoneInfo.rewardEn}</strong>
                          </span>
                          <span className="font-mono font-semibold tabular-nums text-[#9A6F14] shrink-0">
                            {streakMilestoneInfo.daysLeft}d · Freeze {streakFreezeState.charges}/{MAX_STREAK_FREEZE_CHARGES}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2E9]" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#D4A338] to-[#3E522D] transition-all duration-500 ease-out"
                            style={{ width: `${streakMilestoneInfo.progressPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* 2. Words Learned */}
                    <div className="min-w-0 rounded-2xl border border-[#DCE5D3] bg-white p-4 sm:p-5 flex flex-col justify-between gap-3.5 shadow-xs transition-all hover:border-[#3E522D]/50">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#5A6552]">
                            Words Learned{' '}
                            <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] text-[#6B7861]">
                              · المتقنة
                            </span>
                          </p>
                          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#2D3B22]">
                            <AnimatedStatNumber value={learnedCount} />
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium text-[#6B7861] font-mono tabular-nums">
                            of {vocabCards.length} saved cards
                          </p>
                        </div>
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2E9] text-[#2D3B22] border border-[#DCE5D3]"
                          aria-hidden="true"
                        >
                          <Layers className="h-4.5 w-4.5" />
                        </div>
                      </div>
                      <div className="pt-3 border-t border-[#EEF2E9] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] leading-tight text-[#5A6552]">
                          <span className="font-arabic-cairo">نسبة الإتقان · Mastery</span>
                          <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                            {vocabCards.length > 0 ? Math.round((learnedCount / vocabCards.length) * 100) : 0}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2E9]" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#3E522D] to-[#24301B] transition-all duration-500 ease-out"
                            style={{
                              width: `${
                                vocabCards.length > 0 ? Math.round((learnedCount / vocabCards.length) * 100) : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* 3. Needs Review */}
                    <div className="min-w-0 rounded-2xl border border-[#DCE5D3] bg-white p-4 sm:p-5 flex flex-col justify-between gap-3.5 shadow-xs transition-all hover:border-[#D4A338]/70">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#5A6552]">
                            Needs Review{' '}
                            <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] text-[#6B7861]">
                              · للمراجعة
                            </span>
                          </p>
                          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#9A6F14]">
                            <AnimatedStatNumber value={reviewCount} />
                          </p>
                          <p className="mt-0.5 text-[11px] font-medium text-[#6B7861] leading-snug">
                            {quickStudyDueCount > 0
                              ? `${quickStudyDueCount} due for SRS`
                              : 'All caught up · جاهز'}
                          </p>
                        </div>
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FBF3DC] text-[#9A6F14] border border-[#E8B948]/50"
                          aria-hidden="true"
                        >
                          <Award className="h-4.5 w-4.5" />
                        </div>
                      </div>
                      <div className="pt-3 border-t border-[#EEF2E9] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] leading-tight text-[#5A6552]">
                          <span className="font-arabic-cairo">قائمة المراجعة</span>
                          <button
                            type="button"
                            onClick={() => handleSelectTab('vocabulary')}
                            className="inline-flex items-center gap-1 font-semibold text-[#2D3B22] hover:text-[#9A6F14] hover:underline cursor-pointer"
                          >
                            <span>Open Cards</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2E9]" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#D4A338] to-[#E8B948] transition-all duration-500 ease-out"
                            style={{
                              width: `${
                                vocabCards.length > 0 ? Math.round((reviewCount / vocabCards.length) * 100) : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* 4. Lessons Completed */}
                    <div className="min-w-0 rounded-2xl border border-[#DCE5D3] bg-white p-4 sm:p-5 flex flex-col justify-between gap-3.5 shadow-xs transition-all hover:border-[#3E522D]/50">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#5A6552]">
                            Lessons Completed{' '}
                            <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] text-[#6B7861]">
                              · الدروس
                            </span>
                          </p>
                          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1F2718]">
                            <AnimatedStatNumber value={completedLessonsCount} />
                          </p>
                          <p className="mt-0.5 text-[11px] font-semibold text-[#3B4D2B] leading-snug">
                            {levelInfo.en} · <span dir="rtl" lang="ar" className="font-arabic-cairo">{levelInfo.ar}</span>
                          </p>
                        </div>
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2E9] text-[#2D3B22] border border-[#DCE5D3]"
                          aria-hidden="true"
                        >
                          <BookOpen className="h-4.5 w-4.5" />
                        </div>
                      </div>
                      <div className="pt-3 border-t border-[#EEF2E9] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px] leading-tight text-[#5A6552]">
                          <span className="font-arabic-cairo">التقدم بالمنهج</span>
                          <span className="font-mono font-bold tabular-nums text-[#1F2718]">
                            {completedLessonsCount} / {allLessons.length}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2E9]" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#3E522D] to-[#24301B] transition-all duration-500 ease-out"
                            style={{
                              width: `${
                                allLessons.length > 0 ? Math.round((completedLessonsCount / allLessons.length) * 100) : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Two Independent Equal-Height Statistical Cards */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                    {/* Card 1: Weekly Vocabulary Progress */}
                    <div className="h-full rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-6 shadow-xs">
                      <WeeklyVocabChart
                        vocabCards={vocabCards}
                        dailyLogs={dailyLogs}
                        embedded
                      />
                    </div>

                    {/* Card 2: 7-Day Study Activity Calendar (standalone white card, no outer double border) */}
                    <ActivityCalendar7Days
                      vocabCards={vocabCards}
                      dailyLogs={dailyLogs}
                      readingHistory={readingHistory}
                      streakFreezeProtectedDates={streakFreezeState.protectedDates}
                      onQuickStudy={() => setIsQuickStudyOpen(true)}
                      onGoToLessons={handleSelectLevelsNav}
                    />
                  </div>

                  {/* Referral Link & Sharing Card */}
                  <ReferralShareCard
                    currentUser={currentUser}
                    referralCode={userReferralCode}
                    invitedCount={rewardsWallet.invitedUserIds?.length ?? 0}
                    onSimulateInvite={isAdminUser(currentUser) ? handleSimulateReferral : undefined}
                  />
                </section>
              </div>
            )}
          </>
        )}

        {activeTab === 'history' && (
          <ReadingHistoryView
            history={readingHistory}
            persistedState={sectionSubStates.history}
            onPersistedStateChange={handleHistorySubStateChange}
            onOpenLesson={handleOpenLesson}
            onClearHistory={handleClearReadingHistory}
            onRemoveHistoryItem={handleRemoveReadingHistoryItem}
            onGoToLessons={handleSelectLevelsNav}
          />
        )}

        {activeTab === 'vocabulary' && (
          <div className="space-y-6">
            {vocabDeleteError && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-2xl border border-orange-300 bg-[#FEF2E8] px-4 py-3 text-xs font-medium text-[#9A3412] shadow-sm"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C2410C]" aria-hidden="true" />
                  <span dir="auto" className="leading-relaxed">
                    {vocabDeleteError}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setVocabDeleteError(null)}
                  aria-label="Dismiss error"
                  className="rounded-lg p-1 text-[#9A3412] hover:bg-orange-200/50 cursor-pointer shrink-0"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}

            {currentUser?.isGuest && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE5D3] bg-white px-5 py-3.5 text-xs text-[#5A6552] shadow-sm">
                <span className="min-w-0 flex-1 leading-relaxed">
                  You are studying in Guest Demo mode. Sign in or register to create a dedicated personal account and add custom lessons.
                </span>
                <button
                  type="button"
                  onClick={() => handleOpenAuth('register')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-3.5 py-2 font-bold text-[#1F2718] hover:brightness-105 transition-all whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign In / Register</span>
                </button>
              </div>
            )}

            <VocabularyView
              cards={vocabCards}
              speechRate={preferences.speechRate}
              onChangeSpeechRate={handleChangeSpeechRate}
              currentUser={currentUser}
              selectedLevel={selectedLevel}
              analysisCache={analysisCache}
              initialScope={practiceScopeRequest.scope}
              scopeRequestSeq={practiceScopeRequest.seq}
              persistedState={sectionSubStates.vocabulary}
              onPersistedStateChange={handleVocabSubStateChange}
              onUpdateStatus={handleUpdateVocabStatus}
              onBatchUpdateStatus={handleBatchUpdateVocabStatus}
              onToggleDifficult={handleToggleDifficultCard}
              onRateSrs={handleRateVocabCard}
              onAddCard={handleAddVocabCard}
              onEditCard={handleEditVocabCard}
              onCardsRepaired={setVocabCards}
              onAnalysisCacheRepaired={setAnalysisCache}
              onDeleteCard={handleDeleteVocabCard}
              onBatchDeleteCards={handleBatchDeleteVocabCards}
              onGoToLessons={handleSelectLevelsNav}
              onRecordReview={() => recordStudyActivity('reviewed')}
              notesCount={studyNotes.length}
              onOpenNotes={(ctx) => handleOpenNotes(ctx)}
              ownedRewardIds={rewardsWallet.ownedItemIds}
              rewardBalance={rewardsWallet.balance}
              onUnlockFeatureInPlace={handleUnlockRewardInPlace}
              onOpenDailyMissions={() => setIsDailyMissionsOpen(true)}
              pronounceDailyCount={pronounceDailyCount}
              pronounceRewardedCardIdsToday={pronounceRewardedCardIdsToday}
              onAwardPronouncePoints={handleAwardPronouncePoints}
            />
          </div>
        )}

        {activeTab === 'exams' && (
          <ExamsView
            cards={vocabCards}
            selectedLevel={selectedLevel}
            speechRate={preferences.speechRate}
            onChangeSpeechRate={handleChangeSpeechRate}
            persistedState={sectionSubStates.exams}
            onPersistedStateChange={handleExamsSubStateChange}
            onRateSrs={handleRateVocabCard}
            onRecordReview={() => recordStudyActivity('reviewed')}
            onGoToLessons={handleSelectLevelsNav}
            notesCount={studyNotes.length}
            onOpenNotes={(ctx) => handleOpenNotes(ctx)}
            ownedRewardIds={rewardsWallet.ownedItemIds}
            rewardBalance={rewardsWallet.balance}
            onUnlockFeatureInPlace={handleUnlockRewardInPlace}
            onOpenDailyMissions={() => setIsDailyMissionsOpen(true)}
            onAwardExamPoints={handleAwardExamPoints}
          />
        )}

        {activeTab === 'listening' && (
          <ListeningPronunciationView
            cards={vocabCards}
            lessons={allLessons}
            selectedLevel={selectedLevel}
            speechRate={preferences.speechRate}
            onChangeSpeechRate={handleChangeSpeechRate}
            persistedState={sectionSubStates.listening}
            onPersistedStateChange={handleListeningSubStateChange}
            notesCount={studyNotes.length}
            onOpenNotes={(ctx) => handleOpenNotes(ctx)}
            ownedRewardIds={rewardsWallet.ownedItemIds}
            rewardBalance={rewardsWallet.balance}
            onUnlockFeatureInPlace={handleUnlockRewardInPlace}
            onOpenDailyMissions={() => setIsDailyMissionsOpen(true)}
            onAwardAudioPoints={handleAwardAudioPoints}
          />
        )}
              </main>

              <footer className="border-t border-[#DCE5D3] bg-white/95 py-5 mt-12 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:pb-5">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#5A6552] sm:px-6 lg:px-8">
                  <div className="space-y-0.5">
                    <p className="font-medium text-[#1F2718]">
                      Qalam — Contextual Arabic Reading &amp; Smart Flashcard Studio
                    </p>
                    <p className="text-[11px] text-[#6B7861]">
                      &copy; {new Date().getFullYear()} Qalam (قلم). Original Arabic learning content, exercises, and study prompts. All rights reserved.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <span>Click or right-click any Arabic word in a lesson to translate or save</span>
                    <button
                      type="button"
                      onClick={() => setIsFeedbackOpen(true)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-1.5 text-xs font-bold text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC]/65 transition-colors cursor-pointer touch-manipulation"
                    >
                      <MessageSquareHeart className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                      <span className="font-arabic-cairo">إرسال اقتراح أو بلاغ · Feedback</span>
                    </button>
                  </div>
                </div>
              </footer>
            </div>
          </div>

          <MobileBottomNav
            activeTab={activeTab}
            activeNavSection={activeNavSection}
            selectedLevel={selectedLevel}
            onSelectLevel={handleSelectLevel}
            levelCounts={levelCounts}
            pendingDraftsCount={pendingDraftLessons.length}
            onSelectHome={handleSelectHome}
            onSelectHistory={() => handleSelectTab('history')}
            onSelectLevels={handleSelectLevelsNav}
            onSelectTab={handleSelectTab}
            vocabCount={vocabCards.length}
            vocabCards={vocabCards}
            historyCount={readingHistory.length}
            notesCount={studyNotes.length}
            onOpenNotes={() => handleOpenNotes()}
            badgesCount={unlockedBadges.length + ownedShopBadgeIds.length}
            onOpenBadges={() => setIsBadgesOpen(true)}
            rewardPoints={rewardsWallet.balance}
            onOpenRewardsShop={() => setIsRewardsShopOpen(true)}
            onOpenFeedback={() => setIsFeedbackOpen(true)}
            canAddContent={canAddContent}
            onOpenAddLesson={() => {
              if (canAddContent) {
                setActiveHeroSwitch('addText');
                setIsAddLessonOpen(true);
              }
            }}
            isAdmin={isAdminUser(currentUser)}
            onOpenUserManagement={() => {
              if (isAdminUser(currentUser)) setIsUserManagementOpen(true);
            }}
            isViewingLesson={isViewingLesson}
            onExitLesson={() => {
              stopAllAppAudio();
              setActiveLessonId(null);
              setActiveNavSection('levels');
              setActiveHeroSwitch('levels');
              setWordSelection(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />

      <WordContextMenu
        selection={wordSelection}
        mode={popoverMode}
        loading={analysisLoading}
        savingVocab={savingVocab}
        error={analysisError}
        analysis={wordAnalysis}
        savedCard={currentWordSavedCard}
        isAlreadySaved={isCurrentWordSaved}
        justSaved={justSaved}
        speechRate={preferences.speechRate}
        onChangeSpeechRate={handleChangeSpeechRate}
        onTranslate={handleTranslateWord}
        compareState={compareState}
        onCompare={handleCompareWordInLesson}
        onCloseCompare={() => setCompareState(INITIAL_COMPARE_STATE)}
        extraExamplesLoading={extraExamplesLoading}
        extraExamplesNotice={extraExamplesNotice}
        moreExamplesLocked={!rewardsWallet.ownedItemIds.includes(REWARD_VOCAB_MORE_EXAMPLES_ID)}
        moreExamplesPrice={
          REWARDS_SHOP_CATALOG.find((item) => item.id === REWARD_VOCAB_MORE_EXAMPLES_ID)?.price ?? 25
        }
        onFetchMoreExamples={handleFetchMoreExamples}
        onOpenDailyMissions={() => {
          setWordSelection(null);
          setIsDailyMissionsOpen(true);
        }}
        onAddToVocabulary={handleAddToVocabulary}
        onOpenVocabulary={() => {
          setWordSelection(null);
          setCompareState(INITIAL_COMPARE_STATE);
          setExtraExamplesNotice(null);
          handleSelectTab('vocabulary');
        }}
        onClose={() => {
          setWordSelection(null);
          setCompareState(INITIAL_COMPARE_STATE);
          setExtraExamplesNotice(null);
        }}
      />

      {canAddContent && (
        <AddLessonModal
          isOpen={isAddLessonOpen}
          defaultLevel={selectedLevel}
          currentUser={currentUser}
          onClose={() => setIsAddLessonOpen(false)}
          onAddLesson={handleAddLesson}
          onOpenAuth={() => handleOpenAuth('login')}
          customReadingCredits={rewardsWallet.customReadingCredits ?? 0}
          onConsumeCustomReadingCredit={handleConsumeCustomReadingCredit}
          onUnlockCustomReadingPack={() =>
            handleUnlockRewardInPlace(REWARD_CUSTOM_READING_PACK_ID)
          }
        />
      )}

      {canEditAnyLesson && (
        <EditLessonModal
          isOpen={Boolean(editingLesson)}
          lesson={editingLesson}
          onClose={() => setEditingLesson(null)}
          onSaveLesson={handleEditLesson}
        />
      )}

          <AuthModal
            isOpen={isAuthModalOpen}
            initialMode={authModalMode}
            initialEmail={authModalEmail}
            initialNotice={authModalNotice}
            initialError={authModalError}
            onClose={() => {
              setIsAuthModalOpen(false);
              setAuthModalNotice(null);
              setAuthModalError(null);
            }}
            onAuthenticated={(user) => {
              migrateGuestDataToAccount(user.id);
              setCurrentUser(user);
              setWordSelection(null);
              setAuthModalNotice(null);
              setAuthModalError(null);
            }}
          />

          {isAdminUser(currentUser) && (
            <UserManagementModal
              isOpen={isUserManagementOpen}
              currentUser={currentUser}
              vocabCards={vocabCards}
              analysisCache={analysisCache}
              pendingDrafts={pendingDraftLessons}
              onApproveDraft={handleApproveDraft}
              onEditDraft={handleEditDraft}
              onDeleteDraft={handleDeleteDraft}
              onGenerateDailyDrafts={handleGenerateDailyDrafts}
              onGenerateMoreDrafts={handleGenerateMoreDrafts}
              generatingDailyDrafts={generatingDailyDrafts}
              dailyCurriculumNotice={dailyCurriculumNotice}
              onVocabRepaired={setVocabCards}
              onAnalysisCacheRepaired={setAnalysisCache}
              onClose={() => setIsUserManagementOpen(false)}
              onCurrentUserSynced={(updated) => {
                if (updated) setCurrentUser(updated);
              }}
            />
          )}

          <NotesDrawer
            isOpen={isNotesOpen}
            notes={studyNotes}
            activeContext={notesContext}
            onClose={() => setIsNotesOpen(false)}
            onSaveNote={handleSaveNote}
            onDeleteNote={handleDeleteNote}
          />

          <BadgesDrawer
            isOpen={isBadgesOpen}
            onClose={() => setIsBadgesOpen(false)}
            effectiveStreakCount={effectiveStreakCount}
            studiedToday={studiedToday}
            todayKey={todayKey}
            unlockedBadges={unlockedBadges}
            nextMilestone={{
              target: streakMilestoneInfo.target,
              daysLeft: streakMilestoneInfo.daysLeft,
              progressPct: streakMilestoneInfo.progressPct,
              rewardEn: streakMilestoneInfo.rewardEn,
              rewardAr: streakMilestoneInfo.rewardAr,
            }}
            onStartStudying={() => setIsQuickStudyOpen(true)}
            ownedShopBadgeIds={ownedShopBadgeIds}
            equippedShopBadgeId={rewardsWallet.equippedShopBadgeId}
            equippedProfileFrameId={rewardsWallet.equippedProfileFrameId}
            onEquipShopBadge={handleEquipShopBadge}
            onEquipProfileFrame={handleEquipProfileFrame}
            userName={currentUser?.name}
            rewardPoints={rewardsWallet.balance}
            totalEarnedPoints={rewardsWallet.totalEarned}
            onOpenRewardsShop={() => setIsRewardsShopOpen(true)}
          />

          <RewardsShopModal
            isOpen={isRewardsShopOpen}
            onClose={() => setIsRewardsShopOpen(false)}
            wallet={rewardsWallet}
            streakFreeze={streakFreezeState}
            preferences={preferences}
            onPurchaseItem={handlePurchaseRewardItem}
            onApplyItem={handleApplyRewardItem}
          />

          <DailyMissionsModal
            isOpen={isDailyMissionsOpen}
            onClose={() => setIsDailyMissionsOpen(false)}
            rewardPoints={rewardsWallet.balance}
            lessonsReadToday={dailyMissionsStatus.lessonsReadToday}
            wordsPracticedToday={dailyMissionsStatus.wordsPracticedToday}
            quickStudyDoneToday={dailyMissionsStatus.quickStudyDoneToday}
            readMissionDone={dailyMissionsStatus.readMissionDone}
            wordsMissionDone={dailyMissionsStatus.wordsMissionDone}
            onGoToLessons={handleSelectLevelsNav}
            onGoToVocabulary={() => handleSelectTab('vocabulary')}
            onStartQuickStudy={() => {
              if (vocabCards.length > 0) {
                setIsQuickStudyOpen(true);
              } else {
                handleSelectTab('vocabulary');
              }
            }}
            onOpenRewardsShop={() => setIsRewardsShopOpen(true)}
          />

          <QuickStudyModal
            isOpen={isQuickStudyOpen}
            cards={vocabCards}
            selectedLevel={selectedLevel}
            speechRate={preferences.speechRate}
            onChangeSpeechRate={handleChangeSpeechRate}
            onRateSrs={(id, rating) => {
              handleRateVocabCard(id, rating);
            }}
            dailyWordGoal={safeDailyGoal}
            wordsToday={wordsToday}
            onSessionComplete={handleQuickStudyComplete}
            onGoToLessons={handleSelectLevelsNav}
            onGoToVocabulary={() => handleSelectTab('vocabulary')}
            onClose={() => setIsQuickStudyOpen(false)}
          />

          {vocabToast && (
            <div
              role="status"
              aria-live="polite"
              className="animate-fade-slide-up fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-40 flex items-center justify-between gap-3 sm:max-w-sm rounded-2xl border border-[#FACC15]/55 bg-[#24301B]/95 px-3.5 py-2.5 text-xs text-[#FAFBF8] shadow-xl backdrop-blur-md"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span dir="rtl" lang="ar" className="font-arabic-scheherazade text-base font-bold text-[#FACC15] leading-none truncate">
                      {vocabToast.wordAr}
                    </span>
                    <span className="text-[11px] font-semibold text-[#FAFBF8] truncate">
                      {vocabToast.alreadySaved ? '· موجود بالبطاقات' : '· أضيفت للبطاقات'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#DCE5D3] truncate mt-0.5">
                    {vocabToast.meaning}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setVocabToast(null);
                    handleSelectTab('vocabulary');
                  }}
                  className="rounded-lg border border-[#FACC15]/45 bg-[#3B4D2B] px-2.5 py-1.5 text-[11px] font-bold text-[#FACC15] hover:bg-[#495E36] transition-colors whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  عرض · View
                </button>
                <button
                  type="button"
                  onClick={() => setVocabToast(null)}
                  aria-label="Dismiss vocabulary notification"
                  className="rounded-md p-1 text-[#DCE5D3] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {lessonToast && (
            <div
              role={lessonToast.ok ? 'status' : 'alert'}
              aria-live="polite"
              className={`animate-fade-slide-up fixed top-20 right-4 sm:right-6 z-50 flex max-w-sm items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs shadow-xl backdrop-blur-md ${
                lessonToast.ok
                  ? 'border-[#FACC15]/60 bg-[#2D3B22]/95 text-[#FAFBF8]'
                  : 'border-rose-400/70 bg-[#451A1A]/95 text-rose-50'
              }`}
            >
              {lessonToast.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" aria-hidden="true" />
              )}
              <span dir="auto" className="leading-relaxed">
                {lessonToast.message}
              </span>
              <button
                type="button"
                onClick={() => setLessonToast(null)}
                aria-label="Dismiss lesson notification"
                className="ml-1 rounded-md p-0.5 text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {streakSparkKey > 0 && <StreakSparkBurst triggerKey={streakSparkKey} />}

          {streakUnlockToast && (
            <div
              role="status"
              aria-live="polite"
              className="animate-fade-slide-up animate-streak-unlock fixed top-20 right-4 sm:right-6 z-50 flex max-w-sm items-center justify-between gap-3 rounded-2xl border border-[#FACC15]/75 bg-[#24301B]/95 px-4 py-3 text-xs text-[#FAFBF8] shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="animate-streak-badge-pop mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FACC15] to-[#D4A338] text-[#1F2718] shadow-xs">
                  <Award className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-3 w-3 shrink-0 text-[#FACC15]" aria-hidden="true" />
                    <span className="font-bold text-[#FACC15]">Milestone Unlocked!</span>
                  </div>
                  <p className="mt-0.5 font-semibold text-white leading-snug">
                    {streakUnlockToast.target}-Day Streak · {streakUnlockToast.rewardEn}
                  </p>
                  <p
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-cairo text-[11px] text-[#DCE5D3]"
                  >
                    تم فتح {streakUnlockToast.rewardAr}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setStreakUnlockToast(null);
                    setIsBadgesOpen(true);
                  }}
                  className="rounded-lg border border-[#FACC15]/50 bg-[#3B4D2B] px-2.5 py-1.5 text-[11px] font-bold text-[#FACC15] hover:bg-[#495E36] transition-colors whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  الأوسمة · Badges
                </button>
                <button
                  type="button"
                  onClick={() => setStreakUnlockToast(null)}
                  aria-label="Dismiss milestone notification"
                  className="rounded-md p-1 text-[#DCE5D3] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {audioToast && (
            <div
              role="status"
              aria-live="polite"
              className="animate-fade-slide-up fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-5 left-4 z-50 flex max-w-sm items-start gap-2.5 rounded-2xl border border-[#D4A338]/55 bg-[#24301B]/95 px-4 py-3 text-xs text-[#FAFBF8] shadow-xl backdrop-blur-md"
            >
              <Volume2 className="mt-0.5 h-4 w-4 shrink-0 text-[#E8B948]" aria-hidden="true" />
              <span dir="auto" className="leading-relaxed">
                {audioToast}
              </span>
              <button
                type="button"
                onClick={() => setAudioToast(null)}
                aria-label="Dismiss audio notification"
                className="ml-1 rounded-md p-0.5 text-[#DCE5D3] hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {rankUpToast && (
            <div
              role="status"
              aria-live="polite"
              className={`animate-fade-slide-up fixed right-4 sm:right-6 z-50 flex items-center gap-3 rounded-2xl border border-[#FACC15] bg-gradient-to-r from-[#24301B] via-[#2D3B22] to-[#3B4D2B] px-4 py-3 text-xs text-[#FAFBF8] shadow-2xl ${
                pointsToast
                  ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom))] md:bottom-20'
                  : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6'
              }`}
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FACC15] text-[#1F2718]">
                <Award className="h-4.5 w-4.5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#FACC15]">
                  ترقية رتبة قلم! · Qalam Rank Up!
                </p>
                <p className="text-xs font-bold text-white leading-snug">
                  <span dir="rtl" lang="ar" className="font-arabic-cairo">
                    {rankUpToast.titleAr}
                  </span>{' '}
                  · {rankUpToast.titleEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRankUpToast(null)}
                aria-label="Dismiss rank notification"
                className="ml-1 rounded-md p-1 text-[#DCE5D3] hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {pointsToast && (
            <div
              role="status"
              aria-live="polite"
              className="animate-fade-slide-up fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 right-4 sm:right-6 z-50 flex items-center gap-2.5 rounded-2xl border border-[#FACC15]/70 bg-[#24301B]/95 px-4 py-2.5 text-xs text-[#FAFBF8] shadow-xl backdrop-blur-md"
            >
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FACC15] text-[#1F2718]">
                <Coins className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="font-mono font-bold text-[#FACC15]">
                  +{pointsToast.points} {pointsToast.badgeText ?? 'نقاط الإنجاز · pts'}
                </p>
                <p className="text-[11px] text-[#DCE5D3] leading-snug">
                  <span className="font-arabic-cairo">{pointsToast.labelAr}</span> ·{' '}
                  {pointsToast.labelEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPointsToast(null)}
                aria-label="Dismiss points notification"
                className="ml-1 rounded-md p-1 text-[#DCE5D3] hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {isAfter8Pm &&
            !isDailyGoalReached &&
            !eveningReminderMuted &&
            eveningReminderDismissedDate !== todayKey && (
              <div
                role="status"
                aria-live="polite"
                className="animate-fade-slide-up fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 left-4 right-4 sm:right-auto sm:left-6 z-40 sm:max-w-sm rounded-2xl border border-[#E8B948]/70 bg-[#FAFBF8] p-3.5 text-xs text-[#1F2718] shadow-xl space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FBF3DC] border border-[#E8B948]/60 text-[#9A6F14]">
                      <Bell className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#2D3B22]">
                        تذكير المساء · تبقى {Math.max(1, safeDailyGoal - wordsToday)} كلمات لهدف اليوم
                      </p>
                      <p className="text-[11px] text-[#5A6552] leading-snug">
                        Just {Math.max(1, safeDailyGoal - wordsToday)} more{' '}
                        {safeDailyGoal - wordsToday === 1 ? 'word' : 'words'} tonight to hit your
                        daily goal &amp; earn +{DAILY_GOAL_POINTS} pts.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEveningReminderDismissedDate(todayKey)}
                    aria-label="Dismiss evening reminder"
                    className="rounded-md p-1 text-[#5A6552] hover:bg-[#EEF2E9] cursor-pointer shrink-0"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setEveningReminderDismissedDate(todayKey);
                      setIsQuickStudyOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2D3B22] px-3 py-1.5 text-[11px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Zap className="h-3 w-3" aria-hidden="true" />
                    <span className="font-arabic-cairo">دراسة سريعة · Study</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEveningReminderDismissedDate(todayKey)}
                    className="inline-flex items-center rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#5A6552] hover:bg-[#EEF2E9] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    لاحقاً · Dismiss
                  </button>
                  <button
                    type="button"
                    onClick={() => setEveningReminderMuted(true)}
                    className="inline-flex items-center rounded-lg px-2 py-1.5 text-[11px] font-medium text-[#6B7861] hover:text-[#1F2718] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    إيقاف التذكير · Mute
                  </button>
                </div>
              </div>
            )}

        </>
      )}

      <FeedbackModal
        isOpen={isFeedbackOpen}
        currentUser={currentUser}
        pageContext={currentFeedbackPageContext}
        onClose={() => setIsFeedbackOpen(false)}
      />
    </div>
  );
}

function AnimatedStatNumber({
  value,
  durationMs = 750,
}: {
  value: number;
  durationMs?: number;
}) {
  const safeTarget = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  const [displayValue, setDisplayValue] = useState<number>(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return safeTarget;
    }
    return 0;
  });
  const currentRef = useRef<number>(displayValue);
  currentRef.current = displayValue;

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      currentRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    const startValue = currentRef.current;
    if (startValue === safeTarget) {
      return;
    }

    let frameId = 0;
    let startTime: number | null = null;
    const diff = safeTarget - startValue;

    const tick = (timestamp: number) => {
      if (startTime === null) startTime = timestamp;
      const elapsed = timestamp - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const nextVal =
        progress >= 1 ? safeTarget : Math.round(startValue + diff * eased);
      if (nextVal !== currentRef.current) {
        currentRef.current = nextVal;
        setDisplayValue(nextVal);
      }
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [safeTarget, durationMs]);

  return <>{displayValue}</>;
}

function SparklesIconFallback() {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
    </svg>
  );
}
