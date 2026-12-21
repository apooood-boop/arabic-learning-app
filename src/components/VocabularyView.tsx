import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  Compass,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  Flame,
  HelpCircle,
  Languages,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Mic,
  Pencil,
  PlayCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  SquareStack,
  Tag,
  Trash2,
  Volume2,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { enrichWordMeta, getLexiconSpeechText } from '../data/fallbackLexicon';
import {
  REWARD_VOCAB_ADVANCED_FILTER_ID,
  REWARDS_SHOP_CATALOG,
} from '../data/rewardsCatalog';
import {
  AuthUser,
  NoteContextTag,
  PracticeStatus,
  ProficiencyLevel,
  RewardShopItem,
  SrsRating,
  VocabCard,
  WordAnalysis,
} from '../types/arabic';
import {
  applySmartPartialTashkeel,
  getCardPhraseMeta,
  LEVEL_LABELS,
  speakArabic,
  stripTashkeel,
  unlockArabicAudioContext,
} from '../utils/arabic';
import { speakEnglishSpeech, stopAllAppAudio } from '../utils/audioManager';
import {
  hasActiveModalDialog,
  hasSystemModifierKey,
  isEditableKeyboardTarget,
} from '../utils/keyboard';
import { exportVocabularyAsCsv, exportVocabularyAsJson } from '../utils/exportVocab';
import {
  cardHasTag,
  collectDeckTags,
  normalizeVocabTags,
  parseTagInput,
  SUGGESTED_VOCAB_TAGS,
} from '../utils/vocabTags';
import {
  filterCardsOwnedByUser,
  isCardNeedingRepair,
  repairMissingCardTranslations,
  type TranslationRepairProgress,
  type TranslationRepairSummary,
} from '../utils/vocabTranslationRepair';
import {
  readExplicitSavedVocabViewMode,
  readSavedVocabViewMode,
  sanitizeVocabularySubState,
  saveVocabViewMode,
  validateVocabularySubStateForData,
  type VocabCardsViewMode,
  VocabularySubState,
  VocabSortMode,
  VocabSrsScope,
  type VocabStudyMode,
} from '../utils/navigationState';
import { AddVocabCardModal } from './AddVocabCardModal';
import { EditVocabCardModal } from './EditVocabCardModal';
import { Flashcard3D } from './Flashcard3D';
import { PracticeMode, PracticeScope } from './PracticeMode';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';
import { computeSrsMastery, SrsMasteryRing, VocabStatusBadge } from './SrsMasteryRing';
import { QuizMode, SpeedMatchGame } from './VocabGames';
import { VocabPronounceChallenge, type VocabPronounceAwardResult } from './VocabPronounceChallenge';
import { VocabQuickPracticeModal } from './VocabQuickPracticeModal';
import { VocabSortDropdown } from './VocabSortDropdown';

type CardsViewMode = VocabCardsViewMode;

function isSameVocabSubState(a: VocabularySubState, b: VocabularySubState): boolean {
  return (
    a.studyMode === b.studyMode &&
    a.viewMode === b.viewMode &&
    a.filter === b.filter &&
    a.sortBy === b.sortBy &&
    a.srsScope === b.srsScope
  );
}

interface VocabularyViewProps {
  cards: VocabCard[];
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  currentUser?: AuthUser | null;
  selectedLevel?: ProficiencyLevel;
  analysisCache?: Record<string, WordAnalysis>;
  initialScope?: PracticeScope;
  scopeRequestSeq?: number;
  initialMode?: VocabStudyMode;
  persistedState?: Partial<VocabularySubState>;
  onPersistedStateChange?: (next: VocabularySubState) => void;
  onUpdateStatus: (id: string, status: PracticeStatus) => void;
  onBatchUpdateStatus?: (ids: string[], status: PracticeStatus) => void | Promise<void>;
  onToggleDifficult?: (id: string) => void;
  onRateSrs?: (id: string, rating: SrsRating) => void;
  onAddCard?: (newCard: VocabCard) => void | Promise<void>;
  onEditCard?: (updatedCard: VocabCard, previousCard: VocabCard) => void;
  onCardsRepaired?: (nextCards: VocabCard[]) => void;
  onAnalysisCacheRepaired?: (nextCache: Record<string, WordAnalysis>) => void;
  onDeleteCard: (id: string) => void;
  onBatchDeleteCards?: (
    ids: string[]
  ) => Promise<{ ok: boolean; error?: string } | void> | { ok: boolean; error?: string } | void;
  onGoToLessons: () => void;
  onRecordReview: () => void;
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
  pronounceDailyCount?: number;
  pronounceRewardedCardIdsToday?: string[];
  onAwardPronouncePoints?: (card: VocabCard) => VocabPronounceAwardResult;
}

export function VocabularyView({
  cards,
  speechRate,
  onChangeSpeechRate,
  currentUser = null,
  selectedLevel = 'intermediate',
  analysisCache,
  initialScope = 'all',
  scopeRequestSeq = 0,
  initialMode = 'cards',
  persistedState,
  onPersistedStateChange,
  onUpdateStatus,
  onBatchUpdateStatus,
  onToggleDifficult,
  onRateSrs,
  onAddCard,
  onEditCard,
  onCardsRepaired,
  onAnalysisCacheRepaired,
  onDeleteCard,
  onBatchDeleteCards,
  onGoToLessons,
  onRecordReview,
  notesCount = 0,
  onOpenNotes,
  ownedRewardIds = [],
  rewardBalance,
  onUnlockFeatureInPlace,
  onOpenDailyMissions,
  pronounceDailyCount = 0,
  pronounceRewardedCardIdsToday = [],
  onAwardPronouncePoints,
}: VocabularyViewProps) {
  const initialResolvedRef = useRef<VocabularySubState | null>(null);
  if (initialResolvedRef.current === null) {
    const counts = {
      totalCards: cards.length,
      hardCount: cards.filter((c) => c.srsRating === 'hard').length,
      mediumCount: cards.filter((c) => c.srsRating === 'good').length,
      easyCount: cards.filter((c) => c.srsRating === 'easy').length,
    };
    const storedViewMode = readExplicitSavedVocabViewMode();
    const baseSub = sanitizeVocabularySubState({
      ...(persistedState ?? {}),
      viewMode: persistedState?.viewMode ?? storedViewMode ?? readSavedVocabViewMode(),
      ...(initialScope === 'hard' && scopeRequestSeq > 0
        ? { studyMode: 'srs', filter: 'hard', srsScope: 'hard' }
        : initialMode !== 'cards' && !persistedState?.studyMode
          ? { studyMode: initialMode }
          : {}),
    }).state;
    initialResolvedRef.current = validateVocabularySubStateForData(baseSub, counts).state;
  }

  const [studyMode, setStudyMode] = useState<VocabStudyMode>(initialResolvedRef.current.studyMode);
  const [viewMode, setViewMode] = useState<CardsViewMode>(initialResolvedRef.current.viewMode);
  const handleSelectViewMode = useCallback((nextViewMode: CardsViewMode) => {
    setViewMode(nextViewMode);
    saveVocabViewMode(nextViewMode);
  }, []);
  const [filter, setFilter] = useState<'all' | 'hard' | 'medium' | 'easy' | PracticeStatus>(
    initialResolvedRef.current.filter
  );
  const [srsScope, setSrsScope] = useState<VocabSrsScope>(initialResolvedRef.current.srsScope);
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('all');
  const [levelFilter, setLevelFilter] = useState<'all' | ProficiencyLevel>('all');
  const [statusDropdownOpen, setStatusDropdownOpen] = useState(false);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [advancedUnlockFeedback, setAdvancedUnlockFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [sortBy, setSortBy] = useState<VocabSortMode>(initialResolvedRef.current.sortBy);
  const [tagPopoverCardId, setTagPopoverCardId] = useState<string | null>(null);
  const [quickTagInput, setQuickTagInput] = useState('');
  const [query, setQuery] = useState('');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportedFormat, setExportedFormat] = useState<'csv' | 'json' | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<VocabCard | null>(null);
  const [practicingCardId, setPracticingCardId] = useState<string | null>(null);
  const [deletingCardId, setDeletingCardId] = useState<string | null>(null);
  const [selectedCardIds, setSelectedCardIds] = useState<Set<string>>(() => new Set());
  const [batchActionLoading, setBatchActionLoading] = useState<'learn' | 'delete' | null>(null);
  const [batchActionError, setBatchActionError] = useState<string | null>(null);

  // Compact Airy Grid & List: track expanded example/details drawer, flipped translation visibility, & audio state
  const [expandedGridCardId, setExpandedGridCardId] = useState<string | null>(null);
  const [expandedListCardId, setExpandedListCardId] = useState<string | null>(null);
  const [revealedTranslationIds, setRevealedTranslationIds] = useState<Record<string, boolean>>({});
  const [gridAudioState, setGridAudioState] = useState<{
    cardId: string;
    phase: 'loading' | 'playing';
  } | null>(null);
  const [speakingTranslationId, setSpeakingTranslationId] = useState<string | null>(null);
  const [translationSpeechNotice, setTranslationSpeechNotice] = useState<string | null>(null);
  const [repairingTranslations, setRepairingTranslations] = useState(false);
  const [repairProgress, setRepairProgress] = useState<TranslationRepairProgress | null>(null);
  const [repairSummary, setRepairSummary] = useState<TranslationRepairSummary | null>(null);

  // Interactive Focus Card navigation state + slide animation direction
  const [focusIndex, setFocusIndex] = useState(0);
  const [focusFlipped, setFocusFlipped] = useState(false);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [slideKey, setSlideKey] = useState(0);

  const exportMenuRef = useRef<HTMLDivElement>(null);
  const tagPopoverRef = useRef<HTMLDivElement>(null);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const advancedFiltersRef = useRef<HTMLDivElement>(null);
  const prevReqSeqRef = useRef(scopeRequestSeq);
  const translationNoticeTimerRef = useRef<number | null>(null);
  const lastEmittedSubStateRef = useRef<VocabularySubState>(initialResolvedRef.current);

  useEffect(() => {
    if (prevReqSeqRef.current !== scopeRequestSeq) {
      prevReqSeqRef.current = scopeRequestSeq;
      if (initialScope === 'hard') {
        setStudyMode('srs');
        setFilter('hard');
        setSrsScope('hard');
      } else {
        setStudyMode(initialMode);
        setSrsScope(initialScope);
      }
    }
  }, [scopeRequestSeq, initialScope, initialMode]);

  // Sync incoming persistedState updates (e.g. browser Back/Forward hashchange)
  useEffect(() => {
    if (!persistedState) return;
    const counts = {
      totalCards: cards.length,
      hardCount: cards.filter((c) => c.srsRating === 'hard').length,
      mediumCount: cards.filter((c) => c.srsRating === 'good').length,
      easyCount: cards.filter((c) => c.srsRating === 'easy').length,
    };
    const incoming = validateVocabularySubStateForData(
      sanitizeVocabularySubState(persistedState).state,
      counts
    ).state;
    if (!isSameVocabSubState(incoming, lastEmittedSubStateRef.current)) {
      lastEmittedSubStateRef.current = incoming;
      setStudyMode(incoming.studyMode);
      setViewMode(incoming.viewMode);
      setFilter(incoming.filter);
      setSortBy(incoming.sortBy);
      setSrsScope(incoming.srsScope);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    persistedState?.studyMode,
    persistedState?.viewMode,
    persistedState?.filter,
    persistedState?.sortBy,
    persistedState?.srsScope,
  ]);

  // Safeguard if deck becomes empty or selected difficulty bucket becomes empty
  useEffect(() => {
    const counts = {
      totalCards: cards.length,
      hardCount: cards.filter((c) => c.srsRating === 'hard').length,
      mediumCount: cards.filter((c) => c.srsRating === 'good').length,
      easyCount: cards.filter((c) => c.srsRating === 'easy').length,
    };
    const validated = validateVocabularySubStateForData(
      { studyMode, viewMode, filter, sortBy, srsScope },
      counts
    );
    if (validated.fellBack) {
      setStudyMode(validated.state.studyMode);
      setViewMode(validated.state.viewMode);
      setFilter(validated.state.filter);
      setSrsScope(validated.state.srsScope);
    }
  }, [cards, filter, sortBy, srsScope, studyMode, viewMode]);

  // Emit validated internal state changes upstream for refresh & hash persistence
  useEffect(() => {
    const nextState: VocabularySubState = {
      studyMode,
      viewMode,
      filter,
      sortBy,
      srsScope,
    };
    if (!isSameVocabSubState(nextState, lastEmittedSubStateRef.current)) {
      lastEmittedSubStateRef.current = nextState;
      onPersistedStateChange?.(nextState);
    }
  }, [filter, onPersistedStateChange, sortBy, srsScope, studyMode, viewMode]);

  useEffect(() => {
    if (!exportMenuOpen && !tagPopoverCardId && !statusDropdownOpen && !advancedFiltersOpen) {
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (exportMenuOpen && exportMenuRef.current && !exportMenuRef.current.contains(target)) {
        setExportMenuOpen(false);
      }
      if (tagPopoverCardId && tagPopoverRef.current && !tagPopoverRef.current.contains(target)) {
        setTagPopoverCardId(null);
        setQuickTagInput('');
      }
      if (
        statusDropdownOpen &&
        statusDropdownRef.current &&
        !statusDropdownRef.current.contains(target)
      ) {
        setStatusDropdownOpen(false);
      }
      if (
        advancedFiltersOpen &&
        advancedFiltersRef.current &&
        !advancedFiltersRef.current.contains(target)
      ) {
        setAdvancedFiltersOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportMenuOpen(false);
        setTagPopoverCardId(null);
        setQuickTagInput('');
        setStatusDropdownOpen(false);
        setAdvancedFiltersOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [exportMenuOpen, tagPopoverCardId, statusDropdownOpen, advancedFiltersOpen]);

  const handleExport = (format: 'csv' | 'json') => {
    if (cards.length === 0) return;
    if (format === 'csv') {
      exportVocabularyAsCsv(cards);
    } else {
      exportVocabularyAsJson(cards);
    }
    setExportMenuOpen(false);
    setExportedFormat(format);
    window.setTimeout(() => setExportedFormat(null), 2200);
  };

  const learnedCount = useMemo(
    () => cards.filter((c) => c.status === 'learned').length,
    [cards]
  );
  const hardCount = useMemo(
    () => cards.filter((c) => c.srsRating === 'hard').length,
    [cards]
  );
  const mediumCount = useMemo(
    () => cards.filter((c) => c.srsRating === 'good').length,
    [cards]
  );
  const easyCount = useMemo(
    () => cards.filter((c) => c.srsRating === 'easy').length,
    [cards]
  );
  const levelCounts = useMemo(
    () => ({
      beginner: cards.filter((c) => c.level === 'beginner').length,
      intermediate: cards.filter((c) => c.level === 'intermediate').length,
      advanced: cards.filter((c) => c.level === 'advanced').length,
    }),
    [cards]
  );
  const reviewCount = cards.length - learnedCount;
  const [reviewNow, setReviewNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setReviewNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const dueReviewCount = useMemo(
    () =>
      cards.filter((card) =>
        typeof card.nextReviewAt === 'number'
          ? card.nextReviewAt <= reviewNow
          : card.status !== 'learned'
      ).length,
    [cards, reviewNow]
  );
  const hasDueAlert = dueReviewCount > 5;
  const prevDueReviewCountRef = useRef<number>(dueReviewCount);
  const [dueAlertAnimating, setDueAlertAnimating] = useState(false);

  useEffect(() => {
    const prev = prevDueReviewCountRef.current;
    prevDueReviewCountRef.current = dueReviewCount;

    if (prev <= 5 && dueReviewCount > 5) {
      setDueAlertAnimating(true);
      const timer = window.setTimeout(() => setDueAlertAnimating(false), 3000);
      return () => window.clearTimeout(timer);
    }

    if (dueReviewCount <= 5) {
      setDueAlertAnimating(false);
    }
  }, [dueReviewCount]);
  const canRepairOwnCards = Boolean(currentUser && !currentUser.isGuest && onCardsRepaired);
  const userOwnedCards = useMemo(
    () => (canRepairOwnCards ? filterCardsOwnedByUser(cards, currentUser) : []),
    [canRepairOwnCards, cards, currentUser]
  );
  const cardsNeedingTranslationFix = useMemo(
    () => userOwnedCards.filter((c) => isCardNeedingRepair(c)),
    [userOwnedCards]
  );

  const repairInFlightRef = useRef(false);

  const handleRepairMissingTranslations = useCallback(async () => {
    if (
      repairInFlightRef.current ||
      repairingTranslations ||
      !onCardsRepaired ||
      !currentUser ||
      currentUser.isGuest
    ) {
      return;
    }
    repairInFlightRef.current = true;
    setRepairingTranslations(true);
    setRepairProgress(null);
    try {
      const { summary } = await repairMissingCardTranslations({
        activeUser: currentUser,
        cards,
        enforceUserOwnership: true,
        analysisCache,
        onCardsRepaired,
        onAnalysisCacheRepaired,
        onProgress: (progress) => setRepairProgress(progress),
      });
      setRepairSummary(summary);
    } finally {
      repairInFlightRef.current = false;
      setRepairingTranslations(false);
      setRepairProgress(null);
    }
  }, [analysisCache, cards, currentUser, onAnalysisCacheRepaired, onCardsRepaired, repairingTranslations]);

  const deckTags = useMemo(() => collectDeckTags(cards), [cards]);
  const allTagNames = useMemo(() => deckTags.map((t) => t.tag), [deckTags]);
  const untaggedCount = useMemo(
    () => cards.filter((c) => normalizeVocabTags(c.tags).length === 0).length,
    [cards]
  );

  useEffect(() => {
    if (selectedTagFilter === 'all' || selectedTagFilter === '__untagged__') return;
    const stillExists = deckTags.some(
      (item) => item.tag.toLowerCase() === selectedTagFilter.toLowerCase()
    );
    if (!stillExists) {
      setSelectedTagFilter('all');
    }
  }, [deckTags, selectedTagFilter]);

  const handleToggleCardTag = useCallback(
    (card: VocabCard, tagName: string) => {
      if (!onEditCard) return;
      const existing = normalizeVocabTags(card.tags);
      const targetKey = tagName.toLowerCase();
      const exists = existing.some((t) => t.toLowerCase() === targetKey);
      const nextTags = exists
        ? existing.filter((t) => t.toLowerCase() !== targetKey)
        : normalizeVocabTags([...existing, tagName]);

      onEditCard(
        {
          ...card,
          tags: nextTags.length > 0 ? nextTags : undefined,
        },
        card
      );
    },
    [onEditCard]
  );

  const handleAddQuickTagsToCard = useCallback(
    (card: VocabCard, rawInput: string) => {
      if (!onEditCard) return;
      const parsed = parseTagInput(rawInput);
      if (parsed.length === 0) return;
      const nextTags = normalizeVocabTags([...(card.tags ?? []), ...parsed]);
      onEditCard(
        {
          ...card,
          tags: nextTags.length > 0 ? nextTags : undefined,
        },
        card
      );
      setQuickTagInput('');
    },
    [onEditCard]
  );

  const isAdvancedFilterUnlocked = ownedRewardIds.includes(REWARD_VOCAB_ADVANCED_FILTER_ID);
  const advancedFilterPrice = useMemo(
    () =>
      REWARDS_SHOP_CATALOG.find((item) => item.id === REWARD_VOCAB_ADVANCED_FILTER_ID)?.price ?? 25,
    []
  );

  useEffect(() => {
    if (!isAdvancedFilterUnlocked && advancedFiltersOpen) {
      setAdvancedFiltersOpen(false);
    }
  }, [isAdvancedFilterUnlocked, advancedFiltersOpen]);

  useEffect(() => {
    if (!advancedUnlockFeedback?.ok) return;
    const timer = window.setTimeout(() => setAdvancedUnlockFeedback(null), 4500);
    return () => window.clearTimeout(timer);
  }, [advancedUnlockFeedback]);

  const handleUnlockAdvancedFilter = useCallback(() => {
    setStatusDropdownOpen(false);
    if (isAdvancedFilterUnlocked) {
      setAdvancedFiltersOpen(true);
      return;
    }
    if (!onUnlockFeatureInPlace) {
      const missing = Math.max(1, advancedFilterPrice - (rewardBalance ?? 0));
      setAdvancedUnlockFeedback({
        ok: false,
        text: `You need ${missing} more points — keep practicing, reading lessons, or completing Daily Missions to earn them!`,
      });
      return;
    }
    const res = onUnlockFeatureInPlace(REWARD_VOCAB_ADVANCED_FILTER_ID);
    if (res.ok) {
      setAdvancedUnlockFeedback({
        ok: true,
        text:
          res.message ||
          `تم فتح "${res.item?.titleAr ?? 'تصفية متقدمة'}" وتفعيله! · Unlocked Advanced Filtering`,
      });
      setAdvancedFiltersOpen(true);
    } else {
      const missing = Math.max(
        1,
        res.missingPoints ?? Math.max(1, advancedFilterPrice - (rewardBalance ?? 0))
      );
      setAdvancedUnlockFeedback({
        ok: false,
        text: `You need ${missing} more points — keep practicing, reading lessons, or completing Daily Missions to earn them!`,
      });
    }
  }, [advancedFilterPrice, isAdvancedFilterUnlocked, onUnlockFeatureInPlace, rewardBalance]);

  const advancedActiveFilterCount =
    (selectedTagFilter !== 'all' ? 1 : 0) +
    (levelFilter !== 'all' ? 1 : 0) +
    (filter === 'hard' || filter === 'medium' || filter === 'easy' ? 1 : 0);

  const hasActiveFilters =
    filter !== 'all' ||
    selectedTagFilter !== 'all' ||
    levelFilter !== 'all' ||
    query.trim() !== '' ||
    sortBy !== 'newest';

  const handleResetFilters = useCallback(() => {
    setFilter('all');
    setSelectedTagFilter('all');
    setLevelFilter('all');
    setQuery('');
    setSortBy('newest');
  }, []);

  const handleClearAdvancedFilters = useCallback(() => {
    setSelectedTagFilter('all');
    setLevelFilter('all');
    setFilter((prev) =>
      prev === 'hard' || prev === 'medium' || prev === 'easy' ? 'all' : prev
    );
  }, []);

  const handleDeleteGridCard = useCallback(
    async (cardId: string) => {
      if (deletingCardId === cardId) return;
      setDeletingCardId(cardId);
      try {
        await Promise.resolve(onDeleteCard(cardId));
      } finally {
        setDeletingCardId((curr) => (curr === cardId ? null : curr));
      }
    },
    [deletingCardId, onDeleteCard]
  );

  const filteredCards = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qStripped = stripTashkeel(q);
    const matches = cards.filter((card) => {
      if (filter === 'hard' && card.srsRating !== 'hard') return false;
      if (filter === 'medium' && card.srsRating !== 'good') return false;
      if (filter === 'easy' && card.srsRating !== 'easy') return false;
      if (
        filter !== 'all' &&
        filter !== 'hard' &&
        filter !== 'medium' &&
        filter !== 'easy' &&
        card.status !== filter
      ) {
        return false;
      }
      if (levelFilter !== 'all' && card.level !== levelFilter) {
        return false;
      }
      if (selectedTagFilter === '__untagged__') {
        if (normalizeVocabTags(card.tags).length > 0) return false;
      } else if (selectedTagFilter !== 'all') {
        if (!cardHasTag(card, selectedTagFilter)) return false;
      }
      if (!q) return true;
      return (
        card.englishMeaning.toLowerCase().includes(q) ||
        (card.simpleArabicMeaning?.toLowerCase().includes(q) ?? false) ||
        (card.simpleArabicMeaning
          ? stripTashkeel(card.simpleArabicMeaning).includes(qStripped)
          : false) ||
        card.transliteration.toLowerCase().includes(q) ||
        stripTashkeel(card.wordWithTashkeel).includes(qStripped) ||
        card.wordWithTashkeel.includes(q) ||
        normalizeVocabTags(card.tags).some((tag) => tag.toLowerCase().includes(q))
      );
    });

    const sorted = [...matches];
    if (sortBy === 'newest') {
      sorted.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } else if (sortBy === 'oldest') {
      sorted.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    } else if (sortBy === 'alphabetical_ar') {
      const normalizeForArabicSort = (card: VocabCard) =>
        stripTashkeel(card.wordWithTashkeel || card.word || '')
          .replace(/[\u0640\s]+/g, ' ')
          .trim();
      sorted.sort((a, b) => {
        const cmp = normalizeForArabicSort(a).localeCompare(
          normalizeForArabicSort(b),
          'ar',
          { sensitivity: 'base' }
        );
        if (cmp !== 0) return cmp;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
    } else if (sortBy === 'proficiency_level') {
      const LEVEL_RANK: Record<string, number> = {
        beginner: 0,
        intermediate: 1,
        advanced: 2,
      };
      const getLevelRank = (card: VocabCard) =>
        card.level && card.level in LEVEL_RANK ? LEVEL_RANK[card.level] : 3;
      sorted.sort((a, b) => {
        const levelDiff = getLevelRank(a) - getLevelRank(b);
        if (levelDiff !== 0) return levelDiff;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
    } else if (sortBy === 'hardest') {
      sorted.sort((a, b) => {
        const aHard = a.srsRating === 'hard' ? 0 : 1;
        const bHard = b.srsRating === 'hard' ? 0 : 1;
        if (aHard !== bHard) return aHard - bHard;
        const aMastery = computeSrsMastery(a).percent;
        const bMastery = computeSrsMastery(b).percent;
        if (aMastery !== bMastery) return aMastery - bMastery;
        const aStatusRank = a.status === 'learned' ? 1 : 0;
        const bStatusRank = b.status === 'learned' ? 1 : 0;
        if (aStatusRank !== bStatusRank) return aStatusRank - bStatusRank;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
    } else if (sortBy === 'due_soon') {
      const getDueTimestamp = (card: VocabCard) =>
        typeof card.nextReviewAt === 'number'
          ? card.nextReviewAt
          : card.status === 'learned'
            ? Number.MAX_SAFE_INTEGER
            : 0;
      sorted.sort((a, b) => {
        const diff = getDueTimestamp(a) - getDueTimestamp(b);
        if (diff !== 0) return diff;
        const aHard = a.srsRating === 'hard' ? 0 : 1;
        const bHard = b.srsRating === 'hard' ? 0 : 1;
        if (aHard !== bHard) return aHard - bHard;
        return (b.createdAt || 0) - (a.createdAt || 0);
      });
    }

    return sorted;
  }, [cards, filter, levelFilter, query, selectedTagFilter, sortBy]);

  // Clamp focusIndex when filters change
  useEffect(() => {
    if (filteredCards.length === 0) {
      setFocusIndex(0);
    } else if (focusIndex >= filteredCards.length) {
      setFocusIndex(filteredCards.length - 1);
    }
    setFocusFlipped(false);
  }, [filteredCards.length, focusIndex]);

  // Keep selectedCardIds pruned to cards that still exist in the deck
  useEffect(() => {
    setSelectedCardIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(cards.map((c) => c.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [cards]);

  const allVisibleSelected =
    filteredCards.length > 0 &&
    filteredCards.every((card) => selectedCardIds.has(card.id));

  const toggleCardSelection = useCallback((cardId: string) => {
    setBatchActionError(null);
    setSelectedCardIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  }, []);

  const handleToggleSelectAllVisible = useCallback(() => {
    setBatchActionError(null);
    setSelectedCardIds((prev) => {
      const next = new Set(prev);
      const currentlyAllVisible =
        filteredCards.length > 0 && filteredCards.every((c) => prev.has(c.id));
      if (currentlyAllVisible) {
        for (const c of filteredCards) {
          next.delete(c.id);
        }
      } else {
        for (const c of filteredCards) {
          next.add(c.id);
        }
      }
      return next;
    });
  }, [filteredCards]);

  const handleClearSelection = useCallback(() => {
    setSelectedCardIds(new Set());
    setBatchActionError(null);
  }, []);

  const handleBatchMarkLearned = useCallback(async () => {
    if (selectedCardIds.size === 0 || batchActionLoading !== null) return;
    const ids = Array.from(selectedCardIds);
    setBatchActionLoading('learn');
    setBatchActionError(null);
    try {
      if (onBatchUpdateStatus) {
        await Promise.resolve(onBatchUpdateStatus(ids, 'learned'));
      } else {
        for (const id of ids) {
          onUpdateStatus(id, 'learned');
        }
      }
      setSelectedCardIds(new Set());
    } finally {
      setBatchActionLoading(null);
    }
  }, [batchActionLoading, onBatchUpdateStatus, onUpdateStatus, selectedCardIds]);

  const handleBatchDeleteSelected = useCallback(async () => {
    if (selectedCardIds.size === 0 || batchActionLoading !== null) return;
    const ids = Array.from(selectedCardIds);
    stopAllAppAudio();
    setGridAudioState(null);
    setSpeakingTranslationId(null);
    setBatchActionLoading('delete');
    setBatchActionError(null);
    try {
      if (onBatchDeleteCards) {
        const res = await Promise.resolve(onBatchDeleteCards(ids));
        if (res && typeof res === 'object' && 'ok' in res && res.ok === false) {
          setBatchActionError(
            res.error || 'تعذر حذف البطاقات المحددة · Could not delete selected cards.'
          );
          return;
        }
      } else {
        for (const id of ids) {
          await Promise.resolve(onDeleteCard(id));
        }
      }
      setSelectedCardIds(new Set());
    } catch (err) {
      setBatchActionError(
        err instanceof Error && err.message
          ? err.message
          : 'تعذر حذف البطاقات المحددة · Could not delete selected cards.'
      );
    } finally {
      setBatchActionLoading(null);
    }
  }, [batchActionLoading, onBatchDeleteCards, onDeleteCard, selectedCardIds]);

  // Stop any playing audio when switching study mode, card view mode, or opening the card editor
  useEffect(() => {
    stopAllAppAudio();
    setGridAudioState(null);
    setSpeakingTranslationId(null);
  }, [studyMode, viewMode]);

  const jumpToFocusCard = useCallback(
    (nextIdx: number) => {
      if (filteredCards.length === 0) return;
      stopAllAppAudio();
      setGridAudioState(null);
      setSpeakingTranslationId(null);
      const clamped =
        ((nextIdx % filteredCards.length) + filteredCards.length) % filteredCards.length;
      setSlideDir(clamped >= focusIndex ? 'next' : 'prev');
      setSlideKey((k) => k + 1);
      setFocusFlipped(false);
      setFocusIndex(clamped);
    },
    [filteredCards.length, focusIndex]
  );

  // Keyboard navigation in Focus Card view (guarded against inputs, modifiers, and open popovers/modals)
  useEffect(() => {
    if (studyMode !== 'cards' || viewMode !== 'focus' || filteredCards.length === 0) return;
    const handleKey = (e: KeyboardEvent) => {
      if (
        hasSystemModifierKey(e) ||
        isEditableKeyboardTarget(e.target) ||
        isAddModalOpen ||
        editingCard !== null ||
        practicingCardId !== null ||
        tagPopoverCardId !== null ||
        hasActiveModalDialog()
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        jumpToFocusCard(focusIndex + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        jumpToFocusCard(focusIndex - 1);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    studyMode,
    viewMode,
    filteredCards.length,
    focusIndex,
    jumpToFocusCard,
    isAddModalOpen,
    editingCard,
    practicingCardId,
    tagPopoverCardId,
  ]);

  const showTranslationNotice = useCallback((message: string) => {
    setTranslationSpeechNotice(message);
    if (translationNoticeTimerRef.current !== null) {
      window.clearTimeout(translationNoticeTimerRef.current);
    }
    translationNoticeTimerRef.current = window.setTimeout(() => {
      setTranslationSpeechNotice(null);
      translationNoticeTimerRef.current = null;
    }, 4200);
  }, []);

  const stopTranslationSpeech = useCallback(() => {
    stopAllAppAudio();
    setSpeakingTranslationId(null);
  }, []);

  useEffect(() => {
    return () => {
      if (translationNoticeTimerRef.current !== null) {
        window.clearTimeout(translationNoticeTimerRef.current);
      }
      stopAllAppAudio();
    };
  }, []);

  const handleSpeakTranslation = useCallback(
    (card: VocabCard) => {
      const cleanMeaning = card.englishMeaning?.trim();
      if (!cleanMeaning) return;

      if (speakingTranslationId === card.id) {
        stopTranslationSpeech();
        return;
      }

      setGridAudioState(null);
      setSpeakingTranslationId(card.id);

      speakEnglishSpeech(cleanMeaning, {
        rate: speechRate,
        onStart: () => {
          setSpeakingTranslationId(card.id);
        },
        onEnd: () => {
          setSpeakingTranslationId((curr) => (curr === card.id ? null : curr));
        },
        onError: (msg) => {
          setSpeakingTranslationId((curr) => (curr === card.id ? null : curr));
          showTranslationNotice(msg);
        },
      });
    },
    [showTranslationNotice, speakingTranslationId, speechRate, stopTranslationSpeech]
  );

  const handlePlayGridWord = (card: VocabCard) => {
    unlockArabicAudioContext();
    setSpeakingTranslationId(null);
    if (gridAudioState?.cardId === card.id) {
      stopAllAppAudio();
      setGridAudioState(null);
      return;
    }
    const phraseMeta = getCardPhraseMeta(card);
    const { wordType } = enrichWordMeta(
      card.wordWithTashkeel,
      card.partOfSpeech,
      card.wordType,
      card.root
    );
    const resolvedWordType = wordType || (phraseMeta.isPhrase ? phraseMeta.labelAr : '');
    const vocalizedText = card.hasCustomEdits
      ? card.wordWithTashkeel
      : phraseMeta.isPhrase
        ? card.vocalizedWord || card.wordWithTashkeel
        : card.vocalizedWord ||
          getLexiconSpeechText(
            card.word,
            card.wordWithTashkeel,
            resolvedWordType,
            card.partOfSpeech
          );

    const cardLevel = card.level ?? selectedLevel;
    speakArabic(card.wordWithTashkeel, {
      rate: speechRate,
      level: cardLevel,
      naturalPace: cardLevel === 'advanced',
      mode: phraseMeta.isPhrase ? 'example' : 'word',
      vocalizedText,
      meaningHint: card.englishMeaning,
      wordType: resolvedWordType,
      partOfSpeech: card.partOfSpeech,
      onLoading: () => setGridAudioState({ cardId: card.id, phase: 'loading' }),
      onStart: () => setGridAudioState({ cardId: card.id, phase: 'playing' }),
      onEnd: () =>
        setGridAudioState((curr) => (curr?.cardId === card.id ? null : curr)),
      onError: () => setGridAudioState(null),
    });
  };

  const handlePlayGridExample = (
    card: VocabCard,
    arabicSentence: string,
    suffix = 'ex'
  ) => {
    unlockArabicAudioContext();
    setSpeakingTranslationId(null);
    const audioKey = `${card.id}::${suffix}`;
    if (gridAudioState?.cardId === audioKey) {
      stopAllAppAudio();
      setGridAudioState(null);
      return;
    }
    const cardLevel = card.level ?? selectedLevel;
    speakArabic(arabicSentence, {
      rate: speechRate,
      level: cardLevel,
      naturalPace: cardLevel === 'advanced',
      mode: 'example',
      vocalizedText: arabicSentence,
      onLoading: () => setGridAudioState({ cardId: audioKey, phase: 'loading' }),
      onStart: () => setGridAudioState({ cardId: audioKey, phase: 'playing' }),
      onEnd: () =>
        setGridAudioState((curr) => (curr?.cardId === audioKey ? null : curr)),
      onError: () => setGridAudioState(null),
    });
  };

  const activeFocusCard = filteredCards[focusIndex] ?? null;
  const practicingCard = useMemo(
    () => (practicingCardId ? cards.find((c) => c.id === practicingCardId) ?? null : null),
    [cards, practicingCardId]
  );

  return (
    <section className="space-y-8 animate-fade-slide-up">
      {/* Studio Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-[#24301B] via-[#2D3B22] to-[#3B4D2B] p-6 sm:p-8 text-[#FAFBF8] shadow-xl">
        <div className="flex flex-col gap-4">
          <div className="w-full space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#FEF08A]">
              <Layers className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
              <span>Vocabulary Studio</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-[#DCE5D3]">
                {cards.length} Total · {learnedCount} Learned · {reviewCount} Review
                {hardCount > 0 ? ` · ${hardCount} Hard` : ''}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5 sm:gap-3 min-w-0">
              <h1
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-[clamp(1.375rem,3vw,2rem)] font-bold text-[#FACC15] leading-[1.35]"
              >
                مفرداتي الجديدة
              </h1>
              <span className="font-display text-[clamp(1.05rem,2vw,1.35rem)] font-semibold text-white">
                My Vocabulary
              </span>
            </div>

            <p className="text-xs sm:text-sm text-[#DCE5D3] leading-relaxed">
              Review saved Arabic words with spaced repetition flashcards, contextual audio, quizzes, and speed match games.
            </p>
          </div>

          <div className="w-full flex flex-wrap items-center gap-2.5">
            {onAddCard && (
              <button
                type="button"
                onClick={() => {
                  stopAllAppAudio();
                  setIsAddModalOpen(true);
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-3.5 py-2 text-xs font-bold text-[#1F2718] shadow-xs hover:brightness-105 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
              >
                <Plus className="h-4 w-4 text-[#1F2718]" aria-hidden="true" />
                <span className="font-arabic-cairo">إضافة كلمة · New Card</span>
              </button>
            )}

            {cards.length > 0 && (
              <>
                <div className="relative" ref={exportMenuRef}>
                  <button
                    type="button"
                    onClick={() => setExportMenuOpen((prev) => !prev)}
                    aria-expanded={exportMenuOpen}
                    aria-haspopup="menu"
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                  >
                    {exportedFormat ? (
                      <>
                        <Check className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                        <span className="text-[#FEF08A]">
                          تم التصدير · {exportedFormat.toUpperCase()}
                        </span>
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                        <span className="font-arabic-cairo">تصدير · Export</span>
                        <ChevronDown className="h-3.5 w-3.5 text-[#DCE5D3]" aria-hidden="true" />
                      </>
                    )}
                  </button>

                  {exportMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Export vocabulary format"
                      className="animate-popover-in absolute left-0 sm:left-auto sm:right-0 top-12 z-30 w-64 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-[#DCE5D3] bg-white p-2 text-[#1F2718] shadow-xl overscroll-contain"
                    >
                      <p className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5A6552]">
                        Offline Study Export ({cards.length} words)
                      </p>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleExport('csv')}
                        className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                      >
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FBF3DC] text-[#9A6F14]">
                          <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-[#1F2718]">Export as CSV (.csv)</p>
                          <p className="text-[11px] text-[#5A6552]">
                            Spreadsheet &amp; Anki ready with Arabic context sentences
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleExport('json')}
                        className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                      >
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EEF2E9] text-[#2D3B22]">
                          <FileJson className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-[#1F2718]">Export as JSON (.json)</p>
                          <p className="text-[11px] text-[#5A6552]">
                            Structured word entries &amp; context pairs
                          </p>
                        </div>
                      </button>
                    </div>
                  )}
                </div>

                {canRepairOwnCards && userOwnedCards.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRepairMissingTranslations}
                    disabled={repairingTranslations}
                    title="إصلاح الترجمة والأمثلة والجذر ونوع الكلمة لكروتك فقط ومزامنتها مع السحابة"
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#FACC15]/45 bg-[#16200F]/80 px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#16200F] disabled:opacity-65 shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.98]"
                  >
                    {repairingTranslations ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" aria-hidden="true" />
                    ) : (
                      <Wrench className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                    )}
                    <span className="font-arabic-cairo">
                      {repairingTranslations ? 'جاري الإصلاح... · Repairing' : 'إصلاح الكروت · Repair'}
                    </span>
                    {cardsNeedingTranslationFix.length > 0 && !repairingTranslations && (
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FACC15] px-1.5 font-mono text-[11px] font-bold text-[#1F2718]">
                        {cardsNeedingTranslationFix.length}
                      </span>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {cards.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE5D3] bg-white px-6 py-16 text-center max-w-2xl mx-auto shadow-2xs">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2E9] text-[#2D3B22]">
            <BookOpen className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#1F2718]">
            Your vocabulary deck is empty
          </h2>
          <p className="mt-2 text-sm text-[#5A6552] max-w-md mx-auto leading-relaxed">
            Open any Arabic reading lesson, tap or right-click a word, and choose{' '}
            <span className="font-semibold text-[#1F2718]">Add to My Vocabulary</span> to build
            contextual flashcards, SRS decks, quizzes, and speed match games.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {onAddCard && (
              <button
                type="button"
                onClick={() => {
                  stopAllAppAudio();
                  setIsAddModalOpen(true);
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-5 py-2.5 text-sm font-bold text-[#1F2718] shadow-xs hover:brightness-105 transition-all cursor-pointer"
              >
                <Plus className="h-4 w-4 text-[#1F2718]" aria-hidden="true" />
                <span className="font-arabic-cairo">إضافة كلمة · New Card</span>
              </button>
            )}
            <button
              type="button"
              onClick={onGoToLessons}
              className="inline-flex items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3E522D] transition-colors cursor-pointer"
            >
              <span className="font-arabic-cairo">تصفح الدروس · Lessons</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Unified Study & Mini-Game Switcher */}
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between rounded-2xl border border-[#DCE5D3] bg-white px-4 py-3 shadow-2xs">
            <div className="flex flex-wrap items-baseline gap-2.5 min-w-[200px] flex-1">
              <span className="text-sm font-bold text-[#1F2718]">Study &amp; Practice</span>
              <span
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-base font-bold text-[#2D3B22]"
              >
                المراجعة والألعاب
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Vocabulary study and game modes"
              className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9]/80 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={studyMode === 'cards'}
                onClick={() => setStudyMode('cards')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  studyMode === 'cards'
                    ? 'bg-white text-[#2D3B22] shadow-xs'
                    : 'text-[#5A6552] hover:text-[#1F2718]'
                }`}
              >
                <Layers className="h-3.5 w-3.5 text-[#2D3B22]" aria-hidden="true" />
                <span className="font-arabic-cairo">البطاقات · Cards</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={studyMode === 'srs'}
                onClick={() => setStudyMode('srs')}
                title={
                  hasDueAlert
                    ? `${dueReviewCount} flashcards due for review`
                    : 'تكرار متباعد · SRS Practice'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  studyMode === 'srs'
                    ? 'bg-white text-[#2D3B22] shadow-xs'
                    : 'text-[#5A6552] hover:text-[#1F2718]'
                }`}
              >
                <SquareStack className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                <span className="font-arabic-cairo">تكرار متباعد · SRS</span>
                {hasDueAlert && (
                  <span
                    aria-label={`${dueReviewCount} flashcards due for review`}
                    className={`inline-flex items-center gap-1 rounded-full bg-[#FACC15] px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#1F2718] ring-1 ring-[#D4A338]/40 ${
                      dueAlertAnimating ? 'animate-due-badge-attention' : ''
                    }`}
                  >
                    <Bell
                      className={`h-2.5 w-2.5 fill-[#1F2718]/15 ${
                        dueAlertAnimating ? 'animate-due-bell-ring' : ''
                      }`}
                      aria-hidden="true"
                    />
                    <span>{dueReviewCount}</span>
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={studyMode === 'quiz'}
                onClick={() => setStudyMode('quiz')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  studyMode === 'quiz'
                    ? 'bg-white text-[#9A6F14] shadow-xs'
                    : 'text-[#5A6552] hover:text-[#1F2718]'
                }`}
              >
                <HelpCircle className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                <span className="font-arabic-cairo">اختبار · Quiz</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={studyMode === 'match'}
                onClick={() => setStudyMode('match')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  studyMode === 'match'
                    ? 'bg-white text-[#2D3B22] shadow-xs'
                    : 'text-[#5A6552] hover:text-[#1F2718]'
                }`}
              >
                <Zap className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                <span className="font-arabic-cairo">مطابقة · Match</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={studyMode === 'pronounce'}
                onClick={() => setStudyMode('pronounce')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  studyMode === 'pronounce'
                    ? 'bg-white text-[#2D3B22] shadow-xs'
                    : 'text-[#5A6552] hover:text-[#1F2718]'
                }`}
              >
                <Mic className="h-3.5 w-3.5 text-[#2D3B22]" aria-hidden="true" />
                <span className="font-arabic-cairo">تحدّي النطق · Speak</span>
              </button>
            </div>
          </div>

          {studyMode === 'cards' && (
            <div className="space-y-5">
              {/* Single Unified Search, Status, Sort, Anchored Advanced Filters, Layout Switcher & Selection Row */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3 sm:p-3.5 shadow-2xs">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {/* Search Input */}
                  <div className="relative w-full sm:w-52 md:w-56 lg:flex-1 lg:min-w-[180px] lg:max-w-xs">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7861]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search Arabic, English, tag..."
                      aria-label="Search saved vocabulary"
                      className="w-full min-h-[38px] rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] py-1.5 pl-9 pr-8 text-base sm:text-xs text-[#1F2718] placeholder:text-[#6B7861] focus:border-[#2D3B22] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
                    />
                    {query.trim().length > 0 && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Clear search query"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-[#6B7861] hover:bg-[#EEF2E9] hover:text-[#1F2718] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {/* Status Dropdown (All / Needs Review / Learned) */}
                  <div className="relative" ref={statusDropdownRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setAdvancedFiltersOpen(false);
                        setStatusDropdownOpen((prev) => !prev);
                      }}
                      aria-expanded={statusDropdownOpen}
                      aria-haspopup="listbox"
                      aria-label="Filter vocabulary by status"
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap cursor-pointer ${
                        filter === 'needs_review'
                          ? 'border-[#D4A338] bg-[#FBF3DC] text-[#1F2718] hover:bg-[#F7E8BD]'
                          : filter === 'learned' || filter === 'hard' || filter === 'medium' || filter === 'easy'
                            ? 'border-[#3B4D2B] bg-[#2D3B22] text-white hover:bg-[#3B4D2B]'
                            : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:bg-[#EEF2E9]'
                      }`}
                    >
                      <span className="font-arabic-cairo text-[11px] opacity-80">الحالة:</span>
                      <span className="font-arabic-cairo font-bold">
                        {filter === 'needs_review'
                          ? `مراجعة · Review (${reviewCount})`
                          : filter === 'learned'
                            ? `متعلّمة · Learned (${learnedCount})`
                            : filter === 'hard'
                              ? `صعب · Hard (${hardCount})`
                              : filter === 'medium'
                                ? `متوسط · Med (${mediumCount})`
                                : filter === 'easy'
                                  ? `سهل · Easy (${easyCount})`
                                  : `الكل · All (${cards.length})`}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          statusDropdownOpen ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {statusDropdownOpen && (
                      <div
                        role="listbox"
                        aria-label="Vocabulary status filter"
                        className="animate-popover-in absolute left-0 top-11 z-40 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border border-[#DCE5D3] bg-white p-2 shadow-xl space-y-1"
                      >
                        <div className="px-2.5 py-1 border-b border-[#EEF2E9]">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#5A6552]">
                            الحالة · Card Status
                          </span>
                        </div>

                        {(
                          [
                            { id: 'all', ar: 'الكل', en: 'All', count: cards.length },
                            {
                              id: 'needs_review',
                              ar: 'مراجعة',
                              en: 'Needs Review',
                              count: reviewCount,
                            },
                            { id: 'learned', ar: 'متعلّمة', en: 'Learned', count: learnedCount },
                          ] as const
                        ).map((opt) => {
                          const isSelected = filter === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                setFilter(opt.id);
                                setStatusDropdownOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                                isSelected
                                  ? opt.id === 'needs_review'
                                    ? 'bg-[#D4A338] text-[#1F2718]'
                                    : 'bg-[#2D3B22] text-white'
                                  : 'text-[#1F2718] hover:bg-[#EEF2E9]'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <Check
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    isSelected
                                      ? opt.id === 'needs_review'
                                        ? 'text-[#1F2718]'
                                        : 'text-[#FACC15]'
                                      : 'opacity-0'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="font-arabic-cairo truncate">
                                  {opt.ar} · {opt.en}
                                </span>
                              </span>
                              <span
                                className={`font-mono text-[11px] tabular-nums shrink-0 ${
                                  isSelected
                                    ? opt.id === 'needs_review'
                                      ? 'text-[#1F2718]'
                                      : 'text-[#FEF08A]'
                                    : 'text-[#5A6552]'
                                }`}
                              >
                                {opt.count}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Sort Dropdown */}
                  <VocabSortDropdown
                    value={sortBy}
                    onChange={setSortBy}
                    onBeforeOpen={() => {
                      setStatusDropdownOpen(false);
                      setAdvancedFiltersOpen(false);
                    }}
                  />

                  {/* Anchored Advanced Filters Dropdown (25-pt Unlockable) */}
                  <div className="relative" ref={advancedFiltersRef}>
                    <button
                      type="button"
                      onClick={() => {
                        setStatusDropdownOpen(false);
                        if (!isAdvancedFilterUnlocked) {
                          handleUnlockAdvancedFilter();
                          return;
                        }
                        setAdvancedUnlockFeedback(null);
                        setAdvancedFiltersOpen((prev) => !prev);
                      }}
                      aria-expanded={isAdvancedFilterUnlocked ? advancedFiltersOpen : false}
                      aria-controls={
                        isAdvancedFilterUnlocked ? 'vocab-advanced-filters-panel' : undefined
                      }
                      title={
                        isAdvancedFilterUnlocked
                          ? 'تصفية متقدمة · Advanced Filters (Tags, Level & Difficulty)'
                          : `فتح التصفية المتقدمة مقابل ${advancedFilterPrice} نقطة · Unlock Advanced Filters (${advancedFilterPrice} pts)`
                      }
                      className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap cursor-pointer ${
                        isAdvancedFilterUnlocked &&
                        (advancedFiltersOpen || advancedActiveFilterCount > 0)
                          ? 'border-[#3B4D2B] bg-[#2D3B22] text-white hover:bg-[#3B4D2B]'
                          : !isAdvancedFilterUnlocked
                            ? 'border-[#E5CE8F] bg-[#FFFDF7] text-[#1F2718] hover:border-[#D4A338] hover:bg-[#FBF3DC]/60'
                            : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:bg-[#EEF2E9]'
                      }`}
                    >
                      <SlidersHorizontal
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isAdvancedFilterUnlocked &&
                          (advancedFiltersOpen || advancedActiveFilterCount > 0)
                            ? 'text-[#FACC15]'
                            : 'text-[#9A6F14]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-arabic-cairo">تصفية متقدمة · Advanced</span>
                      {!isAdvancedFilterUnlocked ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#E5CE8F] bg-[#FBF3DC] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-[#7A5B10]">
                          <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                          <span>{advancedFilterPrice} · Unlock</span>
                        </span>
                      ) : (
                        <>
                          {advancedActiveFilterCount > 0 && (
                            <span className="rounded-full bg-[#FACC15] px-1.5 py-0.2 font-mono text-[10px] font-bold text-[#1F2718]">
                              {advancedActiveFilterCount}
                            </span>
                          )}
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${
                              advancedFiltersOpen ? 'rotate-180' : ''
                            } ${
                              advancedFiltersOpen || advancedActiveFilterCount > 0
                                ? 'text-[#FEF08A]'
                                : 'text-[#5A6552]'
                            }`}
                            aria-hidden="true"
                          />
                        </>
                      )}
                    </button>

                    {isAdvancedFilterUnlocked && advancedFiltersOpen && (
                      <div
                        id="vocab-advanced-filters-panel"
                        className="animate-popover-in absolute left-0 sm:right-0 sm:left-auto top-11 z-40 w-[min(92vw,30rem)] max-h-[75dvh] overflow-y-auto overscroll-contain rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-3.5 shadow-xl space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#2D3B22] flex items-center gap-1.5">
                            <SlidersHorizontal className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                            <span className="font-arabic-cairo">خيارات التصفية المتقدمة</span>
                            <span className="text-[#5A6552] font-normal">
                              · Tags, Level &amp; Difficulty
                            </span>
                          </span>

                          {advancedActiveFilterCount > 0 && (
                            <button
                              type="button"
                              onClick={handleClearAdvancedFilters}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5CE8F] bg-[#FBF3DC] px-2.5 py-1 text-[11px] font-bold text-[#6B4E0C] hover:bg-[#F7E8BD] cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              <span className="font-arabic-cairo">مسح · Clear</span>
                            </button>
                          )}
                        </div>

                        <div className="space-y-3">
                          {/* 1. Direct Clickable Tags Filter Chips */}
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-[11px] font-bold text-[#5A6552] flex items-center gap-1.5">
                                <Tag className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                                <span className="font-arabic-cairo text-[#2D3B22]">التصنيفات</span>
                                <span>· Tags</span>
                                {deckTags.length > 0 && (
                                  <span className="font-mono text-[10px] font-semibold text-[#6B7861] tabular-nums">
                                    ({deckTags.length})
                                  </span>
                                )}
                              </p>
                              {selectedTagFilter !== 'all' && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedTagFilter('all')}
                                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold text-[#9A6F14] hover:bg-[#FBF3DC] cursor-pointer"
                                >
                                  <X className="h-3 w-3" aria-hidden="true" />
                                  <span>مسح الوسم · Clear Tag</span>
                                </button>
                              )}
                            </div>

                            <div
                              role="listbox"
                              aria-label="Filter by Tags"
                              className="flex flex-wrap items-center gap-1.5 max-h-36 overflow-y-auto overscroll-contain rounded-xl border border-[#DCE5D3] bg-white p-2"
                            >
                              <button
                                type="button"
                                role="option"
                                aria-selected={selectedTagFilter === 'all'}
                                onClick={() => setSelectedTagFilter('all')}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                  selectedTagFilter === 'all'
                                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                    : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#1F2718] hover:bg-[#EEF2E9]'
                                }`}
                              >
                                <span>كل التصنيفات · All</span>
                                <span className="font-mono text-[10px] opacity-85 tabular-nums">
                                  {cards.length}
                                </span>
                              </button>

                              {untaggedCount > 0 && (
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={selectedTagFilter === '__untagged__'}
                                  onClick={() =>
                                    setSelectedTagFilter((prev) =>
                                      prev === '__untagged__' ? 'all' : '__untagged__'
                                    )
                                  }
                                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                    selectedTagFilter === '__untagged__'
                                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                      : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718]'
                                  }`}
                                >
                                  <span>بدون وسم · Untagged</span>
                                  <span className="font-mono text-[10px] opacity-85 tabular-nums">
                                    {untaggedCount}
                                  </span>
                                </button>
                              )}

                              {deckTags.length > 0 ? (
                                deckTags.map(({ tag, count }) => {
                                  const isSelected =
                                    selectedTagFilter.toLowerCase() === tag.toLowerCase();
                                  return (
                                    <button
                                      key={tag}
                                      type="button"
                                      role="option"
                                      aria-selected={isSelected}
                                      onClick={() =>
                                        setSelectedTagFilter((prev) =>
                                          prev.toLowerCase() === tag.toLowerCase() ? 'all' : tag
                                        )
                                      }
                                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                        isSelected
                                          ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                          : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#1F2718] hover:border-[#2D3B22] hover:bg-[#EEF2E9]'
                                      }`}
                                    >
                                      <Tag
                                        className={`h-3 w-3 shrink-0 ${
                                          isSelected ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                                        }`}
                                        aria-hidden="true"
                                      />
                                      <span>{tag}</span>
                                      <span className="font-mono text-[10px] opacity-85 tabular-nums">
                                        {count}
                                      </span>
                                    </button>
                                  );
                                })
                              ) : (
                                <span className="px-1.5 py-0.5 text-[11px] text-[#5A6552]">
                                  لا توجد تصنيفات بعد — أضف وسماً عند إنشاء بطاقة أو اضغط <strong className="text-[#2D3B22]">+ Tag</strong> على أي كلمة.
                                </span>
                              )}
                            </div>
                          </div>

                          {/* 2. Proficiency Level Filter */}
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-bold text-[#5A6552]">
                              <span className="font-arabic-cairo text-[#2D3B22]">المستوى</span> · Level
                            </p>
                            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-white p-1">
                              {(
                                [
                                  { id: 'all', label: 'الكل · All', count: cards.length },
                                  { id: 'beginner', label: 'مبتدئ · Beg', count: levelCounts.beginner },
                                  {
                                    id: 'intermediate',
                                    label: 'متوسط · Int',
                                    count: levelCounts.intermediate,
                                  },
                                  { id: 'advanced', label: 'متقدم · Adv', count: levelCounts.advanced },
                                ] as const
                              ).map((lvl) => (
                                <button
                                  key={lvl.id}
                                  type="button"
                                  onClick={() => setLevelFilter(lvl.id)}
                                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                    levelFilter === lvl.id
                                      ? 'bg-[#2D3B22] text-[#FEF08A]'
                                      : 'text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718]'
                                  }`}
                                >
                                  <span className="font-arabic-cairo">{lvl.label}</span>{' '}
                                  <span className="font-mono text-[10px] opacity-80">({lvl.count})</span>
                                </button>
                              ))}
                            </div>
                          </div>

                          {/* 3. SRS Difficulty Rating Filter */}
                          <div className="space-y-1.5">
                            <p className="text-[11px] font-bold text-[#5A6552]">
                              <span className="font-arabic-cairo text-[#2D3B22]">تقييم الصعوبة</span> ·
                              Difficulty
                            </p>
                            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-white p-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setFilter((prev) => (prev === 'hard' ? 'all' : 'hard'))
                                }
                                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                  filter === 'hard'
                                    ? 'bg-[#C2410C] text-white'
                                    : 'text-[#5A6552] hover:bg-[#FEF2E8] hover:text-[#9A3412]'
                                }`}
                              >
                                <Flame
                                  className={`h-3 w-3 ${
                                    filter === 'hard' ? 'text-white' : 'text-[#C2410C]'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="font-arabic-cairo">صعب · Hard ({hardCount})</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setFilter((prev) => (prev === 'medium' ? 'all' : 'medium'))
                                }
                                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                  filter === 'medium'
                                    ? 'bg-[#D4A338] text-[#1F2718]'
                                    : 'text-[#5A6552] hover:bg-[#FBF3DC] hover:text-[#1F2718]'
                                }`}
                              >
                                <span className="font-arabic-cairo">متوسط · Med ({mediumCount})</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setFilter((prev) => (prev === 'easy' ? 'all' : 'easy'))
                                }
                                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                  filter === 'easy'
                                    ? 'bg-[#2D3B22] text-[#FACC15]'
                                    : 'text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#2D3B22]'
                                }`}
                              >
                                <span className="font-arabic-cairo">سهل · Easy ({easyCount})</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* View Mode Switcher: List | Grid | Focus */}
                  <div
                    role="group"
                    aria-label="Vocabulary card layout view mode"
                    className="inline-flex max-w-full min-h-[38px] flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9]/90 p-1 shadow-2xs"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectViewMode('list')}
                      aria-pressed={viewMode === 'list'}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        viewMode === 'list'
                          ? 'bg-[#2D3B22] text-[#FEF08A] shadow-xs ring-1 ring-[#D4A338]/40'
                          : 'text-[#5A6552] hover:bg-white/60 hover:text-[#1F2718]'
                      }`}
                    >
                      <List className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">قائمة · List</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectViewMode('grid')}
                      aria-pressed={viewMode === 'grid'}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        viewMode === 'grid'
                          ? 'bg-[#2D3B22] text-[#FEF08A] shadow-xs ring-1 ring-[#D4A338]/40'
                          : 'text-[#5A6552] hover:bg-white/60 hover:text-[#1F2718]'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">شبكة · Grid</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectViewMode('focus')}
                      aria-pressed={viewMode === 'focus'}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                        viewMode === 'focus'
                          ? 'bg-[#2D3B22] text-[#FEF08A] shadow-xs ring-1 ring-[#D4A338]/40'
                          : 'text-[#5A6552] hover:bg-white/60 hover:text-[#1F2718]'
                      }`}
                    >
                      <SquareStack className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">تركيز · Focus</span>
                    </button>
                  </div>

                  {/* Compact Inline Selection + Count + Reset */}
                  <div className="flex flex-wrap items-center gap-2 ml-auto shrink-0">
                    {filteredCards.length > 0 && (
                      <button
                        type="button"
                        onClick={handleToggleSelectAllVisible}
                        aria-pressed={allVisibleSelected}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          allVisibleSelected
                            ? 'border-[#3B4D2B] bg-[#2D3B22] text-[#FEF08A]'
                            : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:bg-[#EEF2E9]'
                        }`}
                      >
                        <CheckSquare
                          className={`h-3.5 w-3.5 ${
                            allVisibleSelected ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="font-arabic-cairo">
                          {allVisibleSelected
                            ? 'إلغاء · None'
                            : `تحديد · All (${filteredCards.length})`}
                        </span>
                      </button>
                    )}

                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[#5A6552] whitespace-nowrap">
                      {filteredCards.length === cards.length
                        ? `${cards.length} cards`
                        : `${filteredCards.length}/${cards.length}`}
                    </span>

                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#D4A338]/70 bg-[#FEF9C3]/80 px-2.5 py-1 text-xs font-bold text-[#2D3B22] hover:bg-[#FEF08A] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                        <span className="font-arabic-cairo">ضبط · Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                {advancedUnlockFeedback && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                      advancedUnlockFeedback.ok
                        ? 'border-[#CFE0C3] bg-[#EEF2E9] text-[#2D3B22] font-semibold'
                        : 'border-[#E8B948] bg-[#FBF3DC] text-[#7A540E] font-medium'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {advancedUnlockFeedback.ok ? (
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-[#3E522D]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Lock
                          className="h-4 w-4 shrink-0 text-[#9A6F14]"
                          aria-hidden="true"
                        />
                      )}
                      <span className="min-w-0">{advancedUnlockFeedback.text}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!advancedUnlockFeedback.ok && onOpenDailyMissions && (
                        <button
                          type="button"
                          onClick={() => {
                            setAdvancedUnlockFeedback(null);
                            onOpenDailyMissions();
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer whitespace-nowrap"
                        >
                          <Compass className="h-3 w-3" aria-hidden="true" />
                          <span>Daily Missions</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setAdvancedUnlockFeedback(null)}
                        aria-label="Dismiss notice"
                        className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {selectedCardIds.size > 0 && (
                <div
                  role="region"
                  aria-label="Batch card actions"
                  className="sticky top-3 z-20 rounded-2xl border border-[#3B4D2B] bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] px-4 py-3 text-white shadow-lg animate-fade-slide-down space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2.5 min-w-0 flex-1">
                      <span className="inline-flex items-center gap-1.5 rounded-xl bg-[#16200F]/75 border border-[#FACC15]/35 px-3 py-1 text-xs font-bold text-[#FEF08A] whitespace-nowrap">
                        <CheckSquare className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                        <span className="font-mono tabular-nums">{selectedCardIds.size}</span>
                        <span>selected</span>
                        <span className="text-white/40" aria-hidden="true">·</span>
                        <span className="font-arabic-cairo">تم تحديد {selectedCardIds.size}</span>
                      </span>

                      {filteredCards.length > 0 && (
                        <button
                          type="button"
                          onClick={handleToggleSelectAllVisible}
                          disabled={batchActionLoading !== null}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span className="font-arabic-cairo">
                            {allVisibleSelected
                              ? 'إلغاء · None'
                              : `تحديد الكل · All (${filteredCards.length})`}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleClearSelection}
                        disabled={batchActionLoading !== null}
                        aria-label="Clear selection"
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-semibold text-[#DCE5D3] hover:bg-white/10 hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="font-arabic-cairo">مسح · Clear</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleBatchMarkLearned()}
                        disabled={batchActionLoading !== null}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-3.5 py-1.5 text-xs font-bold text-[#1F2718] shadow-xs hover:brightness-105 disabled:opacity-55 transition-all whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                      >
                        {batchActionLoading === 'learn' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span className="font-arabic-cairo">تعيين كمُتقَن · Learned</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleBatchDeleteSelected()}
                        disabled={batchActionLoading !== null}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-300/45 bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-rose-700 disabled:opacity-55 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                      >
                        {batchActionLoading === 'delete' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span className="font-arabic-cairo">حذف المحدد · Delete</span>
                      </button>
                    </div>
                  </div>

                  {batchActionError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-800"
                    >
                      {batchActionError}
                    </div>
                  )}
                </div>
              )}

              {translationSpeechNotice && (
                <div
                  role="status"
                  className="rounded-xl border border-amber-200 bg-[#FBF3DC] px-4 py-2 text-xs font-medium text-[#7A560B] flex items-center justify-between gap-2"
                >
                  <span>{translationSpeechNotice}</span>
                  <button
                    type="button"
                    onClick={() => setTranslationSpeechNotice(null)}
                    className="font-bold text-[#7A560B] hover:underline cursor-pointer"
                  >
                    إغلاق · Dismiss
                  </button>
                </div>
              )}

              {canRepairOwnCards &&
                (cardsNeedingTranslationFix.length > 0 ||
                  repairingTranslations ||
                  repairSummary !== null) && (
                  <div className="rounded-2xl border border-[#3B4D2B]/35 bg-white px-4 py-3.5 shadow-2xs space-y-2.5">
                    <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-[260px] flex-1">
                        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#2D3B22] text-[#FACC15] border border-[#3B4D2B]">
                          <Languages className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#1F2718]">
                            <span className="font-arabic-cairo text-[#2D3B22]">
                              إصلاح الكروت
                            </span>
                            <span className="mx-1.5 text-[#DCE5D3]" aria-hidden="true">
                              ·
                            </span>
                            <span>
                              {cardsNeedingTranslationFix.length > 0
                                ? `${cardsNeedingTranslationFix.length} of your card${
                                    cardsNeedingTranslationFix.length === 1 ? '' : 's'
                                  } can be completed`
                                : 'Repair My Cards'}
                            </span>
                          </p>
                          <p dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] text-[#5A6552]">
                            يفحص كروتك الخاصة فقط ويصلح الترجمة الإنجليزية، الأمثلة السياقية، الجذر، ونوع الكلمة ثم يزامنها مع قاعدة البيانات.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {repairSummary &&
                          !repairingTranslations &&
                          cardsNeedingTranslationFix.length === 0 && (
                            <button
                              type="button"
                              onClick={() => setRepairSummary(null)}
                              className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#5A6552] hover:bg-[#EEF2E9] whitespace-nowrap cursor-pointer"
                            >
                              إغلاق · Dismiss
                            </button>
                          )}
                        <button
                          type="button"
                          onClick={handleRepairMissingTranslations}
                          disabled={repairingTranslations || userOwnedCards.length === 0}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D3B22] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#3B4D2B] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {repairingTranslations ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin text-[#FACC15]"
                              aria-hidden="true"
                            />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                          )}
                          <span className="font-arabic-cairo">
                            {repairingTranslations
                              ? 'جاري الإصلاح... · Repairing'
                              : cardsNeedingTranslationFix.length > 0
                                ? `إصلاح · Repair (${cardsNeedingTranslationFix.length})`
                                : 'فحص كروتي · Scan'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {repairingTranslations && repairProgress && (
                      <div
                        className={`rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
                          repairProgress.phase === 'retrying'
                            ? 'border-amber-300 bg-amber-50/90 text-[#4A3405]'
                            : 'border-[#E5CE8F] bg-[#FBF3DC]/70 text-[#2D3B22]'
                        }`}
                      >
                        <span className="font-semibold">
                          {repairProgress.phase === 'syncing'
                            ? 'جاري مزامنة الكروت المحدّثة مع Supabase...'
                            : repairProgress.phase === 'waiting'
                              ? `انتظار آمن (${repairProgress.waitSecondsRemaining ?? 0}ث) قبل الكرت ${repairProgress.completed + 1} / ${repairProgress.total}: `
                              : repairProgress.phase === 'retrying'
                                ? `تجاوز مؤقت للحصة — إعادة المحاولة بعد (${repairProgress.waitSecondsRemaining ?? 0}ث) للكرت: `
                                : `إصلاح ${repairProgress.completed + 1} / ${repairProgress.total}: `}
                          {repairProgress.phase !== 'syncing' && repairProgress.currentWord && (
                            <span
                              dir="rtl"
                              lang="ar"
                              className="font-arabic-scheherazade text-base font-bold text-[#1F2718] ml-1"
                            >
                              {repairProgress.currentWord}
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-[11px] text-[#5A6552]">
                          Fixed: {repairProgress.fixedCount} · Retry: {repairProgress.retryCount}
                        </span>
                      </div>
                    )}

                    {repairSummary && !repairingTranslations && (
                      <div
                        className={`rounded-xl border px-3 py-2.5 text-xs space-y-1.5 ${
                          repairSummary.retryItems.length > 0 && repairSummary.fixedCount === 0
                            ? 'border-rose-300 bg-rose-50/90 text-rose-950'
                            : repairSummary.retryItems.length > 0
                              ? 'border-amber-300 bg-amber-50/90 text-[#4A3405]'
                              : 'border-[#CDE0C4] bg-[#EEF2E9]/70 text-[#1F2718]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`font-bold flex items-center gap-1.5 ${
                              repairSummary.retryItems.length > 0 && repairSummary.fixedCount === 0
                                ? 'text-rose-800'
                                : repairSummary.retryItems.length > 0
                                  ? 'text-[#7A560B]'
                                  : 'text-[#2D3B22]'
                            }`}
                          >
                            {repairSummary.retryItems.length > 0 ? (
                              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
                            )}
                            <span>
                              {repairSummary.affectedCount === 0
                                ? `تم فحص ${repairSummary.scannedCount} كرت — جميع الترجمات والأمثلة والجذور وأنواع الكلمات مكتملة!`
                                : `تم إصلاح ${repairSummary.fixedCount} كرت${
                                    repairSummary.retryCount > 0
                                      ? ` · تعذّر إكمال ${repairSummary.retryCount} كرت (بانتظار إعادة المحاولة)`
                                      : ''
                                  }`}
                            </span>
                          </span>
                          {repairSummary.supabaseAttempted && (
                            <span
                              className={`text-[11px] font-semibold ${
                                repairSummary.supabaseSynced
                                  ? 'text-[#2D3B22]'
                                  : 'text-rose-700'
                              }`}
                            >
                              {repairSummary.supabaseSynced
                                ? `تمت مزامنة ${repairSummary.supabaseSyncedCount} كرت إلى Supabase`
                                : `خطأ مزامنة Supabase: ${repairSummary.supabaseError || 'يرجى إعادة المحاولة'}`}
                            </span>
                          )}
                        </div>

                        {repairSummary.fixedBreakdown && repairSummary.fixedCount > 0 && (
                          <p dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] text-[#3B4D2B]">
                            التفاصيل: ترجمة ({repairSummary.fixedBreakdown.translations}) · أمثلة ({repairSummary.fixedBreakdown.examples}) · الجذر ({repairSummary.fixedBreakdown.roots}) · نوع الكلمة ({repairSummary.fixedBreakdown.wordTypes ?? repairSummary.fixedBreakdown.partsOfSpeech})
                          </p>
                        )}

                        {repairSummary.retryItems.length > 0 && (
                          <div className="space-y-1.5 border-t border-amber-200/80 pt-1.5 text-[11px]">
                            {(repairSummary.geminiFailureReason ||
                              repairSummary.retryItems[0]?.reason) && (
                              <p className="font-medium text-rose-800">
                                سبب التعذّر · Reason:{' '}
                                {repairSummary.geminiFailureReason ||
                                  repairSummary.retryItems[0]?.reason}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[#7A560B]">
                              <span>
                                تحتاج إعادة محاولة:{' '}
                                {repairSummary.retryItems.map((item) => item.word).join('، ')}
                              </span>
                              <button
                                type="button"
                                onClick={handleRepairMissingTranslations}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 font-bold text-white hover:bg-[#3B4D2B] cursor-pointer"
                              >
                                <RefreshCw className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                                <span>إعادة المحاولة · Retry</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

              {filteredCards.length === 0 ? (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-10 text-center text-sm text-[#5A6552] space-y-3">
                  <p>
                    {filter === 'needs_review' &&
                    !query &&
                    selectedTagFilter === 'all' &&
                    levelFilter === 'all'
                      ? 'All caught up! Every card in your deck is marked Learned — switch back to view all cards.'
                      : filter === 'hard' &&
                          !query &&
                          selectedTagFilter === 'all' &&
                          levelFilter === 'all'
                        ? 'No flashcards are rated Hard yet. Tap the flame icon or rate a card صعب / Hard during review.'
                        : filter === 'medium' &&
                            !query &&
                            selectedTagFilter === 'all' &&
                            levelFilter === 'all'
                          ? 'No flashcards are rated Medium (Good) yet. Rate a card جيد / Good during flashcard review to see it here.'
                          : filter === 'easy' &&
                              !query &&
                              selectedTagFilter === 'all' &&
                              levelFilter === 'all'
                            ? 'No flashcards are rated Easy yet. Rate a card سهل / Easy during flashcard review to see it here.'
                            : 'No flashcards match your current search or filter.'}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] px-3.5 py-1.5 text-xs font-semibold text-[#2D3B22] hover:bg-[#DCE5D3] cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                      <span className="font-arabic-cairo">
                        {filter === 'needs_review' &&
                        !query &&
                        selectedTagFilter === 'all' &&
                        levelFilter === 'all'
                          ? 'عرض الكل · Show All'
                          : 'ضبط · Reset'}
                      </span>
                    </button>
                  )}
                </div>
              ) : viewMode === 'grid' ? (
                /* VIEW MODE 1: شبكة مريحة (Compact Airy Grid) */
                <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 pt-1">
                  {filteredCards.map((card, idx) => {
                    const isAudioLoading =
                      gridAudioState?.cardId === card.id && gridAudioState.phase === 'loading';
                    const isAudioPlaying =
                      gridAudioState?.cardId === card.id && gridAudioState.phase === 'playing';
                    const isExpanded = expandedGridCardId === card.id;
                    const cardTags = normalizeVocabTags(card.tags);
                    const isTagPopoverOpen = tagPopoverCardId === card.id;
                    const quickSuggestions = normalizeVocabTags([
                      ...allTagNames,
                      ...SUGGESTED_VOCAB_TAGS,
                    ]).filter(
                      (candidate) =>
                        !cardTags.some((t) => t.toLowerCase() === candidate.toLowerCase())
                    );
                    const phraseMeta = getCardPhraseMeta(card);
                    const { wordType, root } = enrichWordMeta(
                      card.wordWithTashkeel,
                      card.partOfSpeech,
                      card.wordType,
                      card.root
                    );
                    const displayWordType = wordType || (phraseMeta.isPhrase ? phraseMeta.labelAr : '');
                    const effectiveRoot = phraseMeta.isPhrase ? '' : root;

                    const masteryInfo = computeSrsMastery(card);
                    const isSelected = selectedCardIds.has(card.id);
                    return (
                      <article
                        key={card.id}
                        style={{ animationDelay: `${Math.min(idx, 8) * 35}ms` }}
                        className={`animate-fade-slide-up group relative min-w-0 flex flex-col justify-between rounded-2xl border p-4 sm:p-5 shadow-2xs transition-all duration-200 hover:-translate-y-1 hover:shadow-md ${
                          isSelected
                            ? 'border-[#2D3B22] bg-[#F4F8EF] ring-2 ring-[#2D3B22]/30 hover:border-[#2D3B22]'
                            : masteryInfo.isMastered
                              ? 'border-[#3B4D2B]/55 bg-[#FCFDFB] ring-1 ring-[#FACC15]/50 hover:border-[#3B4D2B]/70'
                              : card.status === 'learned'
                                ? 'border-[#A7C496] bg-[#FCFDFB] hover:border-[#3B4D2B]/65'
                                : 'border-[#DCE5D3] bg-white hover:border-[#D4A338]/75'
                        } ${isTagPopoverOpen ? 'z-20' : 'overflow-hidden'}`}
                      >
                        {/* Top row: selection checkbox + SRS mastery progress ring + word type + quick actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2E9] pb-3 min-w-0">
                          <div className="flex items-center gap-2 min-w-0">
                            <label
                              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer touch-manipulation ${
                                isSelected
                                  ? 'border-[#2D3B22] bg-[#2D3B22]/10'
                                  : 'border-[#DCE5D3] bg-[#FAFBF8] hover:border-[#3B4D2B]/50'
                              }`}
                              title={isSelected ? 'Deselect card' : 'Select card'}
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleCardSelection(card.id)}
                                aria-label={`Select ${card.wordWithTashkeel}`}
                                className="h-4 w-4 rounded border-[#B7C7AA] accent-[#2D3B22] cursor-pointer"
                              />
                            </label>
                            <SrsMasteryRing card={card} size="sm" showLabel showDetail />
                            {displayWordType && (
                              <span className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5A6552] shrink-0">
                                <span aria-hidden="true" className="text-[#DCE5D3]">
                                  ·
                                </span>
                                <span className="font-arabic-cairo">{displayWordType}</span>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handlePlayGridWord(card)}
                              aria-label={
                                gridAudioState?.cardId === card.id
                                  ? `Stop pronunciation for ${card.wordWithTashkeel}`
                                  : `Pronounce ${card.wordWithTashkeel}`
                              }
                              title={gridAudioState?.cardId === card.id ? 'Stop audio' : 'Pronounce word'}
                              className={`inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg border transition-all cursor-pointer touch-manipulation ${
                                gridAudioState?.cardId === card.id
                                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A] ring-2 ring-[#DCE5D3]'
                                  : 'border-[#DCE5D3] bg-[#FBF3DC]/70 text-[#9A6F14] hover:bg-[#FBF3DC]'
                              }`}
                            >
                              {isAudioLoading ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Volume2
                                  className={`h-3.5 w-3.5 ${isAudioPlaying ? 'animate-pulse' : ''}`}
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                            {onChangeSpeechRate && (
                              <SpeechSpeedControl
                                rate={speechRate}
                                onChange={onChangeSpeechRate}
                                variant="compact"
                              />
                            )}

                            {onToggleDifficult && (
                              <button
                                type="button"
                                onClick={() => onToggleDifficult(card.id)}
                                aria-pressed={card.srsRating === 'hard'}
                                title={
                                  card.srsRating === 'hard'
                                    ? 'Remove Difficult/Hard mark'
                                    : 'Mark as Difficult / Hard'
                                }
                                aria-label="Toggle difficult"
                                className={`inline-flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer touch-manipulation ${
                                  card.srsRating === 'hard'
                                    ? 'border-orange-300 bg-[#FEF2E8] text-[#C2410C]'
                                    : 'border-[#DCE5D3] bg-white text-[#4A5543] hover:border-orange-200 hover:text-[#C2410C]'
                                }`}
                              >
                                <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Visual Proficiency Status Badge & Level Strip */}
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <VocabStatusBadge
                              status={card.status}
                              srsRating={card.srsRating}
                            />
                            {phraseMeta.isPhrase && (
                              <span className="rounded-md border border-[#E5CE8F] bg-[#FBF3DC] px-2 py-0.5 text-[10px] font-bold text-[#7A5B10]">
                                عبارة · Phrase
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            {displayWordType && (
                              <span className="xl:hidden rounded-md border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-0.5 font-arabic-cairo text-[10px] font-semibold text-[#5A6552]">
                                {displayWordType}
                              </span>
                            )}
                            {card.level && (
                              <span className="rounded-md border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-0.5 text-[10px] font-semibold text-[#5A6552]">
                                {LEVEL_LABELS[card.level].en}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Center concise Arabic + Root/POS chips + English + Translation Audio */}
                        <div className="py-4 text-center space-y-2.5 min-w-0">
                          <p
                            dir="rtl"
                            lang="ar"
                            className={`font-arabic-scheherazade font-bold text-[#1F2718] break-words ${
                              phraseMeta.isPhrase
                                ? 'text-2xl sm:text-3xl leading-[1.7]'
                                : 'text-4xl leading-[1.75]'
                            }`}
                          >
                            {card.hasCustomEdits
                              ? card.wordWithTashkeel
                              : applySmartPartialTashkeel(card.wordWithTashkeel)}
                          </p>

                          {(effectiveRoot || card.partOfSpeech) && (
                            <div className="flex flex-wrap items-center justify-center gap-1.5">
                              {effectiveRoot && (
                                <span
                                  dir="rtl"
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5CE8F] bg-[#FBF3DC] px-2.5 py-0.5 text-[11px] font-bold text-[#1F2718]"
                                >
                                  <span className="font-arabic-cairo font-extrabold text-[#7A5B10]">
                                    الجذر:
                                  </span>
                                  <span className="font-mono tracking-wider font-bold">
                                    {effectiveRoot}
                                  </span>
                                </span>
                              )}
                              {card.partOfSpeech && (
                                <span className="rounded-lg border border-[#CDE0C4] bg-[#EEF2E9] px-2.5 py-0.5 text-[11px] font-bold text-[#2D3B22]">
                                  {card.partOfSpeech}
                                </span>
                              )}
                            </div>
                          )}

                          {card.transliteration && (
                            <p className="font-mono text-[11px] text-[#5A6552] break-words">
                              {card.transliteration}
                            </p>
                          )}

                          {/* Translation row with toggle + Web Speech API listen button */}
                          {(() => {
                            const isTranslationVisible =
                              revealedTranslationIds[card.id] !== false;
                            const isSpeakingEn = speakingTranslationId === card.id;
                            return (
                              <div className="pt-1 flex flex-col items-center gap-1.5 min-w-0">
                                {isTranslationVisible ? (
                                  <div className="animate-card-reveal inline-flex items-center justify-center gap-1.5 max-w-full min-w-0 rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3 py-1.5">
                                    <p className="text-sm font-bold text-[#2D3B22] leading-snug min-w-0 break-words">
                                      {card.englishMeaning}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => handleSpeakTranslation(card)}
                                      aria-label={
                                        isSpeakingEn
                                          ? `Stop English translation for ${card.wordWithTashkeel}`
                                          : `Listen to English translation for ${card.wordWithTashkeel}`
                                      }
                                      title={isSpeakingEn ? 'Stop translation audio' : 'Listen to English translation'}
                                      className={`inline-flex h-8 w-8 sm:h-7 sm:w-7 shrink-0 items-center justify-center rounded-lg border transition-all cursor-pointer touch-manipulation ${
                                        isSpeakingEn
                                          ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A] ring-2 ring-[#DCE5D3]'
                                          : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9]'
                                      }`}
                                    >
                                      <Volume2
                                        className={`h-3.5 w-3.5 ${isSpeakingEn ? 'animate-pulse' : 'text-[#9A6F14]'}`}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRevealedTranslationIds((prev) => ({
                                        ...prev,
                                        [card.id]: true,
                                      }))
                                    }
                                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-dashed border-[#D4A338]/70 bg-[#FBF3DC]/50 px-3 py-1.5 text-xs font-semibold text-[#7A5B10] hover:bg-[#FBF3DC] transition-colors cursor-pointer touch-manipulation"
                                  >
                                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span className="font-arabic-cairo">إظهار · Reveal</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedTranslationIds((prev) => ({
                                      ...prev,
                                      [card.id]: !isTranslationVisible,
                                    }))
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4A5543] hover:text-[#2D3B22] cursor-pointer"
                                >
                                  {isTranslationVisible ? (
                                    <>
                                      <EyeOff className="h-3 w-3" aria-hidden="true" />
                                      <span className="font-arabic-cairo">إخفاء · Hide</span>
                                    </>
                                  ) : null}
                                </button>
                              </div>
                            );
                          })()}
                        </div>

                        {/* Expandable concise example & Arabic meaning drawer */}
                        {isExpanded &&
                          (card.examples[0] ||
                            ((card.level === 'intermediate' || card.level === 'advanced') &&
                              card.simpleArabicMeaning?.trim())) && (
                            <div className="mb-3 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-3 space-y-2 animate-card-reveal">
                              {(card.level === 'intermediate' || card.level === 'advanced') &&
                                card.simpleArabicMeaning?.trim() && (
                                  <div
                                    dir="rtl"
                                    lang="ar"
                                    className="rounded-lg border border-[#E5CE8F] bg-[#FBF3DC]/70 px-2.5 py-1.5 text-right space-y-0.5"
                                  >
                                    <p className="font-arabic-cairo text-[10px] font-bold text-[#7A5B10]">
                                      معنى الكلمة
                                    </p>
                                    <p className="font-arabic-cairo text-xs font-semibold text-[#1F2718] leading-relaxed">
                                      {card.simpleArabicMeaning.trim()}
                                    </p>
                                  </div>
                                )}

                              {card.examples[0] && (
                                <div className="space-y-2">
                                  <p
                                    dir="rtl"
                                    lang="ar"
                                    className="w-full font-arabic-scheherazade text-lg text-[#1F2718] leading-[1.9] text-right break-words"
                                  >
                                    {card.hasCustomEdits
                                      ? card.examples[0].arabic
                                      : applySmartPartialTashkeel(card.examples[0].arabic)}
                                  </p>
                                  <p className="text-xs text-[#4A5543] leading-relaxed border-t border-[#EEF2E9] pt-1.5">
                                    {card.examples[0].english}
                                  </p>
                                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handlePlayGridExample(card, card.examples[0].arabic)
                                      }
                                      aria-label={
                                        gridAudioState?.cardId === `${card.id}::ex`
                                          ? 'Stop example sentence audio'
                                          : 'Pronounce example sentence'
                                      }
                                      className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-all cursor-pointer touch-manipulation ${
                                        gridAudioState?.cardId === `${card.id}::ex`
                                          ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A]'
                                          : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#FBF3DC]'
                                      }`}
                                    >
                                      {gridAudioState?.cardId === `${card.id}::ex` &&
                                      gridAudioState.phase === 'loading' ? (
                                        <Loader2
                                          className="h-3.5 w-3.5 animate-spin"
                                          aria-hidden="true"
                                        />
                                      ) : (
                                        <Volume2
                                          className={`h-3.5 w-3.5 text-[#9A6F14] ${
                                            gridAudioState?.cardId === `${card.id}::ex`
                                              ? 'animate-pulse'
                                              : ''
                                          }`}
                                          aria-hidden="true"
                                        />
                                      )}
                                      <span className="font-arabic-cairo">اسمع · Listen</span>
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
                              )}
                            </div>
                          )}

                        {/* Custom User Tags Row + Quick Tag Popover */}
                        {(cardTags.length > 0 || onEditCard) && (
                          <div className="relative mb-3 flex flex-wrap items-center gap-1.5">
                            {cardTags.map((tag) => {
                              const isTagActive =
                                selectedTagFilter.toLowerCase() === tag.toLowerCase();
                              return (
                                <button
                                  key={tag}
                                  type="button"
                                  onClick={() =>
                                    setSelectedTagFilter((prev) =>
                                      prev.toLowerCase() === tag.toLowerCase() ? 'all' : tag
                                    )
                                  }
                                  title={
                                    isTagActive
                                      ? `Clear tag filter (${tag})`
                                      : `Filter cards by "${tag}"`
                                  }
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                                    isTagActive
                                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                      : 'border-[#FACC15]/55 bg-[#FEF9C3]/55 text-[#2D3B22] hover:bg-[#FEF08A]/70'
                                  }`}
                                >
                                  <Tag
                                    className={`h-2.5 w-2.5 ${
                                      isTagActive ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span>{tag}</span>
                                </button>
                              );
                            })}

                            {onEditCard && (
                              <button
                                type="button"
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={() => {
                                  if (isTagPopoverOpen) {
                                    setTagPopoverCardId(null);
                                    setQuickTagInput('');
                                  } else {
                                    setTagPopoverCardId(card.id);
                                    setQuickTagInput('');
                                  }
                                }}
                                aria-expanded={isTagPopoverOpen}
                                title="Add or remove custom tags"
                                className={`inline-flex items-center gap-1 rounded-lg border border-dashed px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                                  isTagPopoverOpen
                                    ? 'border-[#2D3B22] bg-[#EEF2E9] text-[#2D3B22]'
                                    : 'border-[#CDE0C4] bg-[#FAFBF8] text-[#5A6552] hover:border-[#2D3B22] hover:text-[#2D3B22]'
                                }`}
                              >
                                <Plus className="h-2.5 w-2.5 text-[#9A6F14]" aria-hidden="true" />
                                <span className="font-arabic-cairo">{cardTags.length > 0 ? 'وسم · Tag' : 'وسم · Add Tag'}</span>
                              </button>
                            )}

                            {isTagPopoverOpen && (
                              <div
                                ref={tagPopoverRef}
                                className="animate-popover-in absolute bottom-8 left-0 z-40 w-64 max-w-[calc(100vw-2.5rem)] max-h-72 overflow-y-auto overscroll-contain rounded-2xl border border-[#DCE5D3] bg-white p-3 shadow-xl space-y-2.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold text-[#2D3B22] flex items-center gap-1">
                                    <Tag className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                                    <span>إدارة الوسوم · Tags</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTagPopoverCardId(null);
                                      setQuickTagInput('');
                                    }}
                                    aria-label="Close tag manager"
                                    className="rounded p-0.5 text-[#5A6552] hover:bg-[#EEF2E9] cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>

                                {cardTags.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {cardTags.map((t) => (
                                      <span
                                        key={t}
                                        className="inline-flex items-center gap-1 rounded-md border border-[#3B4D2B]/30 bg-[#EEF2E9] px-2 py-0.5 text-[11px] font-semibold text-[#2D3B22]"
                                      >
                                        <span>{t}</span>
                                        <button
                                          type="button"
                                          onClick={() => handleToggleCardTag(card, t)}
                                          aria-label={`Remove ${t}`}
                                          className="hover:text-[#C2410C] cursor-pointer"
                                        >
                                          <X className="h-2.5 w-2.5" aria-hidden="true" />
                                        </button>
                                      </span>
                                    ))}
                                  </div>
                                )}

                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    handleAddQuickTagsToCard(card, quickTagInput);
                                  }}
                                  className="flex items-center gap-1.5"
                                >
                                  <input
                                    type="text"
                                    value={quickTagInput}
                                    onChange={(e) => setQuickTagInput(e.target.value)}
                                    placeholder="New tag..."
                                    autoFocus
                                    className="min-w-0 flex-1 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-xs text-[#1F2718] focus:border-[#2D3B22] focus:bg-white focus:outline-none"
                                  />
                                  <button
                                    type="submit"
                                    disabled={!quickTagInput.trim()}
                                    className="rounded-lg bg-[#2D3B22] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#3B4D2B] disabled:opacity-45 cursor-pointer"
                                  >
                                    إضافة · Add
                                  </button>
                                </form>

                                {quickSuggestions.length > 0 && (
                                  <div className="flex flex-wrap gap-1 border-t border-[#EEF2E9] pt-2">
                                    {quickSuggestions.slice(0, 6).map((suggestion) => (
                                      <button
                                        key={suggestion}
                                        type="button"
                                        onClick={() => handleToggleCardTag(card, suggestion)}
                                        className="inline-flex items-center gap-1 rounded-md border border-dashed border-[#CDE0C4] bg-[#FAFBF8] px-1.5 py-0.5 text-[10px] font-medium text-[#4A5543] hover:border-[#2D3B22] hover:bg-[#FBF3DC]/70 hover:text-[#2D3B22] cursor-pointer"
                                      >
                                        <Plus className="h-2.5 w-2.5 text-[#9A6F14]" aria-hidden="true" />
                                        <span>{suggestion}</span>
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Footer actions */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-[#EEF2E9] pt-3 text-xs min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateStatus(
                                  card.id,
                                  card.status === 'learned' ? 'needs_review' : 'learned'
                                )
                              }
                              className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                card.status === 'learned'
                                  ? 'bg-[#EEF2E9] text-[#2D3B22] hover:bg-[#DCE5D3]'
                                  : 'bg-[#2D3B22] text-white hover:bg-[#3E522D]'
                              }`}
                            >
                              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="font-arabic-cairo">
                                {card.status === 'learned' ? 'مُتقَن · Learned' : 'إتقان · Learn'}
                              </span>
                            </button>

                            {(card.examples.length > 0 ||
                              ((card.level === 'intermediate' || card.level === 'advanced') &&
                                card.simpleArabicMeaning?.trim())) && (
                              <button
                                type="button"
                                aria-expanded={isExpanded}
                                onClick={() =>
                                  setExpandedGridCardId(isExpanded ? null : card.id)
                                }
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2 py-1 text-[11px] font-semibold text-[#4A5543] hover:text-[#1F2718] whitespace-nowrap cursor-pointer touch-manipulation"
                              >
                                <RotateCw className="h-3 w-3 shrink-0 text-[#D4A338]" aria-hidden="true" />
                                <span className="font-arabic-cairo">
                                  {isExpanded ? 'إخفاء · Hide' : 'سياق · Context'}
                                </span>
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1 min-w-0 ml-auto">
                            {onEditCard && (
                              <button
                                type="button"
                                onClick={() => {
                                  stopAllAppAudio();
                                  setGridAudioState(null);
                                  setSpeakingTranslationId(null);
                                  setEditingCard(card);
                                }}
                                title="تعديل · Edit Arabic word & diacritics"
                                aria-label={`تعديل · Edit ${card.wordWithTashkeel}`}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#2D3B22] transition-colors whitespace-nowrap cursor-pointer touch-manipulation"
                              >
                                <Pencil className="h-3 w-3 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                                <span className="font-arabic-cairo">تعديل · Edit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setViewMode('focus');
                                jumpToFocusCard(idx);
                              }}
                              title="تركيز · Open in Focus Card"
                              className="inline-flex min-h-[32px] items-center rounded-lg px-2 py-1 text-[11px] font-semibold text-[#9A6F14] hover:bg-[#FBF3DC] whitespace-nowrap cursor-pointer touch-manipulation font-arabic-cairo"
                            >
                              تركيز · Focus
                            </button>
                            <button
                              type="button"
                              disabled={deletingCardId === card.id}
                              onClick={() => void handleDeleteGridCard(card.id)}
                              aria-label={`Remove ${card.wordWithTashkeel}`}
                              title="حذف البطاقة · Delete card"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#4A5543] hover:bg-[#FEF2E8] hover:text-[#C2410C] disabled:opacity-55 cursor-pointer touch-manipulation"
                            >
                              {deletingCardId === card.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : viewMode === 'list' ? (
                /* VIEW MODE 2: قائمة (Structured Horizontal List View) */
                <div className="space-y-3 pt-1">
                  {filteredCards.map((card, idx) => {
                    const isAudioLoading =
                      gridAudioState?.cardId === card.id && gridAudioState.phase === 'loading';
                    const isAudioPlaying =
                      gridAudioState?.cardId === card.id && gridAudioState.phase === 'playing';
                    const isDetailsOpen = expandedListCardId === card.id;
                    const cardTags = normalizeVocabTags(card.tags);
                    const phraseMeta = getCardPhraseMeta(card);
                    const { wordType, root } = enrichWordMeta(
                      card.wordWithTashkeel,
                      card.partOfSpeech,
                      card.wordType,
                      card.root
                    );
                    const displayWordType = wordType || (phraseMeta.isPhrase ? phraseMeta.labelAr : '');
                    const effectiveRoot = phraseMeta.isPhrase ? '' : root;
                    const masteryInfo = computeSrsMastery(card);
                    const isSelected = selectedCardIds.has(card.id);
                    const isSpeakingEn = speakingTranslationId === card.id;
                    const firstExample = card.examples[0] ?? null;
                    const isFirstExAudioLoading =
                      gridAudioState?.cardId === `${card.id}::list-ex-0` &&
                      gridAudioState.phase === 'loading';
                    const isFirstExAudioPlaying =
                      gridAudioState?.cardId === `${card.id}::list-ex-0` &&
                      gridAudioState.phase === 'playing';
                    const hasSimpleArabicMeaning =
                      (card.level === 'intermediate' || card.level === 'advanced') &&
                      Boolean(card.simpleArabicMeaning?.trim());

                    return (
                      <article
                        key={card.id}
                        style={{ animationDelay: `${Math.min(idx, 10) * 25}ms` }}
                        className={`animate-fade-slide-up rounded-2xl border p-4 sm:p-5 shadow-2xs transition-colors ${
                          isSelected
                            ? 'border-[#2D3B22] bg-[#F4F8EF] ring-2 ring-[#2D3B22]/25'
                            : masteryInfo.isMastered
                              ? 'border-[#3B4D2B]/55 bg-[#FCFDFB] ring-1 ring-[#FACC15]/40'
                              : card.status === 'learned'
                                ? 'border-[#A7C496] bg-[#FCFDFB]'
                                : 'border-[#DCE5D3] bg-white hover:border-[#D4A338]/75'
                        }`}
                      >
                        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                          {/* Left/Main Content Column */}
                          <div className="min-w-0 flex-1 space-y-3">
                            {/* Top Meta Row: Checkbox + Status Badge + Mastery Ring + Word Type / Level / Root */}
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <label
                                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer touch-manipulation ${
                                  isSelected
                                    ? 'border-[#2D3B22] bg-[#2D3B22]/10'
                                    : 'border-[#DCE5D3] bg-[#FAFBF8] hover:border-[#3B4D2B]/50'
                                }`}
                                title={isSelected ? 'Deselect card' : 'Select card'}
                              >
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => toggleCardSelection(card.id)}
                                  aria-label={`Select ${card.wordWithTashkeel}`}
                                  className="h-4 w-4 rounded border-[#B7C7AA] accent-[#2D3B22] cursor-pointer"
                                />
                              </label>

                              <VocabStatusBadge
                                status={card.status}
                                srsRating={card.srsRating}
                              />

                              <SrsMasteryRing card={card} size="sm" showLabel />

                              {phraseMeta.isPhrase && (
                                <span className="rounded-md border border-[#E5CE8F] bg-[#FBF3DC] px-2 py-0.5 text-[11px] font-bold text-[#7A5B10]">
                                  عبارة · Phrase
                                </span>
                              )}
                              {displayWordType && (
                                <span className="rounded-md border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-0.5 font-arabic-cairo text-[11px] font-semibold text-[#2D3B22]">
                                  {displayWordType}
                                </span>
                              )}
                              {card.partOfSpeech && (
                                <span className="rounded-md border border-[#CDE0C4] bg-[#EEF2E9] px-2 py-0.5 text-[11px] font-semibold text-[#2D3B22]">
                                  {card.partOfSpeech}
                                </span>
                              )}
                              {card.level && (
                                <span className="rounded-md border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-0.5 text-[11px] font-semibold text-[#5A6552]">
                                  {LEVEL_LABELS[card.level].en}
                                </span>
                              )}
                              {effectiveRoot && (
                                <span
                                  dir="rtl"
                                  className="inline-flex items-center gap-1 rounded-md border border-[#E5CE8F] bg-[#FBF3DC] px-2 py-0.5 text-[11px] font-bold text-[#1F2718]"
                                >
                                  <span className="font-arabic-cairo text-[#7A5B10]">الجذر:</span>
                                  <span className="font-mono tracking-wider">{effectiveRoot}</span>
                                </span>
                              )}
                            </div>

                            {/* Word + Audio + Meaning Grid */}
                            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-center">
                              {/* Arabic Word & Audio Button */}
                              <div className="lg:col-span-5 flex items-center gap-3 min-w-0">
                                <button
                                  type="button"
                                  onClick={() => handlePlayGridWord(card)}
                                  aria-label={
                                    gridAudioState?.cardId === card.id
                                      ? `Stop pronunciation for ${card.wordWithTashkeel}`
                                      : `Pronounce ${card.wordWithTashkeel}`
                                  }
                                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-all cursor-pointer touch-manipulation ${
                                    gridAudioState?.cardId === card.id
                                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A] ring-2 ring-[#DCE5D3]'
                                      : 'border-[#DCE5D3] bg-[#FBF3DC]/75 text-[#9A6F14] hover:bg-[#FBF3DC]'
                                  }`}
                                >
                                  {isAudioLoading ? (
                                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Volume2
                                      className={`h-4 w-4 ${isAudioPlaying ? 'animate-pulse' : ''}`}
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>

                                <div className="min-w-0">
                                  <p
                                    dir="rtl"
                                    lang="ar"
                                    className={`font-arabic-scheherazade font-bold text-[#1F2718] break-words ${
                                      phraseMeta.isPhrase
                                        ? 'text-2xl sm:text-[26px] leading-[1.6]'
                                        : 'text-3xl sm:text-[34px] leading-[1.45]'
                                    }`}
                                  >
                                    {card.hasCustomEdits
                                      ? card.wordWithTashkeel
                                      : applySmartPartialTashkeel(card.wordWithTashkeel)}
                                  </p>
                                  {card.transliteration && (
                                    <p className="font-mono text-xs text-[#5A6552] break-words">
                                      {card.transliteration}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Meaning */}
                              <div className="lg:col-span-7 flex items-center justify-between gap-2 rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3.5 py-2.5 min-w-0">
                                <div className="min-w-0 space-y-0.5">
                                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#5A6552]">
                                    Meaning
                                  </p>
                                  <p className="text-sm sm:text-base font-bold text-[#1F2718] leading-snug break-words">
                                    {card.englishMeaning}
                                  </p>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleSpeakTranslation(card)}
                                  aria-label={
                                    isSpeakingEn
                                      ? `Stop English translation for ${card.wordWithTashkeel}`
                                      : `Listen to English translation for ${card.wordWithTashkeel}`
                                  }
                                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-all cursor-pointer touch-manipulation ${
                                    isSpeakingEn
                                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A]'
                                      : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9]'
                                  }`}
                                >
                                  <Volume2
                                    className={`h-3.5 w-3.5 ${
                                      isSpeakingEn ? 'animate-pulse' : 'text-[#9A6F14]'
                                    }`}
                                    aria-hidden="true"
                                  />
                                </button>
                              </div>
                            </div>

                            {/* Contextual Example Row */}
                            {firstExample && (
                              <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8]/80 px-3.5 py-2.5 space-y-1">
                                <div className="flex items-start justify-between gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handlePlayGridExample(
                                        card,
                                        firstExample.arabic,
                                        'list-ex-0'
                                      )
                                    }
                                    aria-label="Pronounce example sentence"
                                    className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer touch-manipulation ${
                                      isFirstExAudioLoading || isFirstExAudioPlaying
                                        ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A]'
                                        : 'border-[#DCE5D3] bg-white text-[#9A6F14] hover:bg-[#FBF3DC]'
                                    }`}
                                  >
                                    {isFirstExAudioLoading ? (
                                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                                    ) : (
                                      <Volume2
                                        className={`h-3 w-3 ${
                                          isFirstExAudioPlaying ? 'animate-pulse' : ''
                                        }`}
                                        aria-hidden="true"
                                      />
                                    )}
                                  </button>

                                  <p
                                    dir="rtl"
                                    lang="ar"
                                    className="font-arabic-scheherazade flex-1 text-lg sm:text-xl leading-[1.8] text-[#1F2718] text-right"
                                  >
                                    {card.hasCustomEdits
                                      ? firstExample.arabic
                                      : applySmartPartialTashkeel(firstExample.arabic)}
                                  </p>
                                </div>
                                {firstExample.english && (
                                  <p className="text-xs text-[#4A5543] leading-relaxed border-t border-[#EEF2E9] pt-1">
                                    {firstExample.english}
                                  </p>
                                )}
                              </div>
                            )}

                            {cardTags.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {cardTags.map((tag) => (
                                  <button
                                    key={tag}
                                    type="button"
                                    onClick={() =>
                                      setSelectedTagFilter((prev) =>
                                        prev.toLowerCase() === tag.toLowerCase() ? 'all' : tag
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg border border-[#FACC15]/55 bg-[#FEF9C3]/55 px-2 py-0.5 text-[11px] font-semibold text-[#2D3B22] hover:bg-[#FEF08A]/70 cursor-pointer"
                                  >
                                    <Tag className="h-2.5 w-2.5 text-[#9A6F14]" aria-hidden="true" />
                                    <span>{tag}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Right Action Cluster */}
                          <div className="flex flex-wrap items-center gap-2 border-t border-[#EEF2E9] pt-3 lg:w-52 lg:shrink-0 lg:flex-col lg:items-stretch lg:border-t-0 lg:border-l lg:pt-0 lg:pl-4">
                            <button
                              type="button"
                              onClick={() => {
                                stopAllAppAudio();
                                setGridAudioState(null);
                                setSpeakingTranslationId(null);
                                setPracticingCardId(card.id);
                              }}
                              className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:brightness-110 transition-all whitespace-nowrap cursor-pointer touch-manipulation"
                            >
                              <PlayCircle className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                              <span className="font-arabic-cairo">تدرّب</span>
                              <span className="text-white/50" aria-hidden="true">·</span>
                              <span>Practice</span>
                            </button>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                aria-expanded={isDetailsOpen}
                                onClick={() =>
                                  setExpandedListCardId(isDetailsOpen ? null : card.id)
                                }
                                className={`inline-flex flex-1 min-h-[34px] items-center justify-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                                  isDetailsOpen
                                    ? 'border-[#2D3B22] bg-[#EEF2E9] text-[#2D3B22]'
                                    : 'border-[#DCE5D3] bg-white text-[#4A5543] hover:text-[#1F2718] hover:bg-[#FAFBF8]'
                                }`}
                              >
                                <ChevronDown
                                  className={`h-3.5 w-3.5 text-[#9A6F14] transition-transform ${
                                    isDetailsOpen ? 'rotate-180' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="font-arabic-cairo">
                                  {isDetailsOpen ? 'إخفاء · Hide' : 'التفاصيل · Details'}
                                </span>
                              </button>

                              {onEditCard && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    stopAllAppAudio();
                                    setGridAudioState(null);
                                    setSpeakingTranslationId(null);
                                    setEditingCard(card);
                                  }}
                                  title="تعديل · Edit"
                                  aria-label={`تعديل · Edit ${card.wordWithTashkeel}`}
                                  className="inline-flex h-[34px] items-center justify-center gap-1 rounded-xl border border-[#DCE5D3] bg-white px-2.5 text-xs font-semibold text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#2D3B22] transition-colors whitespace-nowrap cursor-pointer touch-manipulation"
                                >
                                  <Pencil className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                                  <span className="font-arabic-cairo">تعديل · Edit</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={deletingCardId === card.id}
                                onClick={() => void handleDeleteGridCard(card.id)}
                                aria-label={`Remove ${card.wordWithTashkeel}`}
                                title="حذف البطاقة · Delete card"
                                className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-xl border border-[#DCE5D3] bg-white text-[#4A5543] hover:border-rose-200 hover:bg-[#FEF2E8] hover:text-[#C2410C] disabled:opacity-55 cursor-pointer touch-manipulation"
                              >
                                {deletingCardId === card.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>

                        {/* Expandable Details Drawer */}
                        {isDetailsOpen && (
                          <div className="mt-4 border-t border-[#EEF2E9] pt-3.5 space-y-3 animate-card-reveal">
                            {/* Simple Arabic Meaning BEFORE English/Examples (Intermediate & Advanced Only) */}
                            {hasSimpleArabicMeaning && card.simpleArabicMeaning && (
                              <div
                                dir="rtl"
                                lang="ar"
                                className="rounded-xl border border-[#E5CE8F] bg-[#FBF3DC]/65 px-3.5 py-2.5 text-right space-y-1"
                              >
                                <p className="font-arabic-cairo text-[11px] font-bold text-[#7A5B10]">
                                  معنى الكلمة
                                </p>
                                <p className="font-arabic-cairo text-sm font-semibold text-[#1F2718] leading-relaxed">
                                  {card.simpleArabicMeaning.trim()}
                                </p>
                              </div>
                            )}

                            {/* All Contextual Examples */}
                            {card.examples.length > 0 && (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#3B4D2B]">
                                    All Contextual Examples ({card.examples.length})
                                  </span>
                                  {onChangeSpeechRate && (
                                    <SpeechSpeedControl
                                      rate={speechRate}
                                      onChange={onChangeSpeechRate}
                                      variant="compact"
                                    />
                                  )}
                                </div>
                                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                                  {card.examples.map((ex, exIdx) => {
                                    const exKey = `${card.id}::list-det-${exIdx}`;
                                    const exActive = gridAudioState?.cardId === exKey;
                                    return (
                                      <div
                                        key={`${exKey}-${ex.arabic.slice(0, 12)}`}
                                        className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-3 space-y-1"
                                      >
                                        <div className="flex items-start justify-between gap-2">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handlePlayGridExample(
                                                card,
                                                ex.arabic,
                                                `list-det-${exIdx}`
                                              )
                                            }
                                            aria-label={`Pronounce example ${exIdx + 1}`}
                                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                                              exActive
                                                ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A]'
                                                : 'border-[#DCE5D3] bg-white text-[#9A6F14] hover:bg-[#FBF3DC]'
                                            }`}
                                          >
                                            {exActive && gridAudioState.phase === 'loading' ? (
                                              <Loader2
                                                className="h-3 w-3 animate-spin"
                                                aria-hidden="true"
                                              />
                                            ) : (
                                              <Volume2
                                                className={`h-3 w-3 ${
                                                  exActive ? 'animate-pulse' : ''
                                                }`}
                                                aria-hidden="true"
                                              />
                                            )}
                                          </button>
                                          <p
                                            dir="rtl"
                                            lang="ar"
                                            className="font-arabic-scheherazade flex-1 text-lg leading-[1.85] text-[#1F2718] text-right"
                                          >
                                            {card.hasCustomEdits
                                              ? ex.arabic
                                              : applySmartPartialTashkeel(ex.arabic)}
                                          </p>
                                        </div>
                                        {ex.english && (
                                          <p className="text-xs text-[#4A5543] border-t border-[#EEF2E9] pt-1">
                                            {ex.english}
                                          </p>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Quick Status Toggle & Focus Shortcut */}
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateStatus(
                                    card.id,
                                    card.status === 'learned' ? 'needs_review' : 'learned'
                                  )
                                }
                                className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                  card.status === 'learned'
                                    ? 'bg-[#EEF2E9] text-[#2D3B22] hover:bg-[#DCE5D3]'
                                    : 'bg-[#2D3B22] text-white hover:bg-[#3E522D]'
                                }`}
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="font-arabic-cairo">
                                  {card.status === 'learned' ? 'مُتقَن · Learned' : 'إتقان · Learn'}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setViewMode('focus');
                                  jumpToFocusCard(idx);
                                }}
                                className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-[#DCE5D3] bg-white px-3 py-1 text-xs font-semibold text-[#9A6F14] hover:bg-[#FBF3DC] cursor-pointer font-arabic-cairo"
                              >
                                <span>تركيز · Focus</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                /* VIEW MODE 3: بطاقة التركيز (Interactive Focus Card with Smooth Slide Transitions + Quick-Jump Strip) */
                <div className="mx-auto max-w-2xl space-y-5 py-2">
                  {/* Top progress & Prev/Next header */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => jumpToFocusCard(focusIndex - 1)}
                      disabled={filteredCards.length <= 1}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-xs font-semibold text-[#1F2718] hover:bg-[#EEF2E9] disabled:opacity-45 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">السابق · Prev</span>
                    </button>

                    <div className="flex flex-wrap items-center justify-center gap-2.5 text-center">
                      {activeFocusCard && (
                        <label
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                            selectedCardIds.has(activeFocusCard.id)
                              ? 'border-[#2D3B22] bg-[#EEF2E9] text-[#2D3B22]'
                              : 'border-[#DCE5D3] bg-white text-[#5A6552] hover:border-[#3B4D2B]/50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={selectedCardIds.has(activeFocusCard.id)}
                            onChange={() => toggleCardSelection(activeFocusCard.id)}
                            aria-label={`Select ${activeFocusCard.wordWithTashkeel}`}
                            className="h-3.5 w-3.5 rounded border-[#B7C7AA] accent-[#2D3B22] cursor-pointer"
                          />
                          <span className="font-arabic-cairo">تحديد · Select</span>
                        </label>
                      )}
                      <div>
                        <span className="font-mono text-xs font-bold tabular-nums text-[#2D3B22]">
                          Card {focusIndex + 1} of {filteredCards.length}
                        </span>
                        <span className="mx-2 text-[#DCE5D3]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-arabic-cairo text-xs font-semibold text-[#9A6F14]">
                          بطاقة التركيز
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => jumpToFocusCard(focusIndex + 1)}
                      disabled={filteredCards.length <= 1}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D3B22] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3E522D] disabled:opacity-45 transition-all active:scale-95 whitespace-nowrap cursor-pointer"
                    >
                      <span className="font-arabic-cairo">التالي · Next</span>
                      <ArrowRight className="h-3.5 w-3.5 text-[#E8B948]" aria-hidden="true" />
                    </button>
                  </div>

                  {/* Animated Focus 3D Card */}
                  {activeFocusCard && (
                    <div
                      key={`${activeFocusCard.id}-${slideKey}`}
                      className={slideDir === 'next' ? 'animate-card-next' : 'animate-card-prev'}
                    >
                      <Flashcard3D
                        card={activeFocusCard}
                        selectedLevel={selectedLevel}
                        speechRate={speechRate}
                        onChangeSpeechRate={onChangeSpeechRate}
                        large
                        controlledFlipped={focusFlipped}
                        onFlipChange={setFocusFlipped}
                        onRateSrs={
                          onRateSrs
                            ? (id, rating) => {
                                onRateSrs(id, rating);
                                if (filteredCards.length > 1) {
                                  jumpToFocusCard(focusIndex + 1);
                                } else {
                                  setFocusFlipped(false);
                                }
                              }
                            : undefined
                        }
                        onEdit={onEditCard ? (c) => setEditingCard(c) : undefined}
                        onDelete={onDeleteCard}
                        onSpeakTranslation={handleSpeakTranslation}
                        isSpeakingTranslation={speakingTranslationId === activeFocusCard.id}
                        onPrevCard={() => jumpToFocusCard(focusIndex - 1)}
                        onNextCard={() => jumpToFocusCard(focusIndex + 1)}
                        canGoPrev={filteredCards.length > 1}
                        canGoNext={filteredCards.length > 1}
                        cardPositionLabel={`${focusIndex + 1}/${filteredCards.length}`}
                      />
                    </div>
                  )}

                  {/* Quick-Jump Strip */}
                  {filteredCards.length > 1 && (
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between text-[11px] text-[#5A6552]">
                        <span>Quick jump across saved words</span>
                        <span className="font-mono">← / → navigate · Space flip</span>
                      </div>
                      <div
                        dir="rtl"
                        className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar touch-pan-x"
                      >
                        {filteredCards.map((c, i) => {
                          const isCurrent = i === focusIndex;
                          const isLearnedCard = c.status === 'learned';
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => jumpToFocusCard(i)}
                              title={`${c.wordWithTashkeel} · ${isLearnedCard ? 'Learned' : 'Needs Review'}`}
                              className={`inline-flex items-center gap-1.5 font-arabic-scheherazade rounded-xl border px-3.5 py-1.5 text-lg font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                                isCurrent
                                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FEF08A] shadow-xs scale-[1.03]'
                                  : isLearnedCard
                                    ? 'border-[#A7C496] bg-[#EEF5E8]/60 text-[#1F2718] hover:border-[#2D3B22] hover:bg-[#EEF2E9]'
                                    : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:border-[#D4A338] hover:bg-[#FBF3DC]/60'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`h-2 w-2 rounded-full shrink-0 ${
                                  isLearnedCard
                                    ? isCurrent
                                      ? 'bg-[#86EFAC]'
                                      : 'bg-[#2D3B22]'
                                    : 'bg-[#D4A338]'
                                }`}
                              />
                              <span>
                                {c.hasCustomEdits
                                  ? c.wordWithTashkeel
                                  : applySmartPartialTashkeel(c.wordWithTashkeel)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {studyMode === 'srs' && (
            <PracticeMode
              cards={cards}
              selectedLevel={selectedLevel}
              speechRate={speechRate}
              onChangeSpeechRate={onChangeSpeechRate}
              initialScope={srsScope}
              scopeRequestSeq={scopeRequestSeq}
              onScopeChange={setSrsScope}
              onUpdateStatus={onUpdateStatus}
              onToggleDifficult={onToggleDifficult}
              onEditCard={onEditCard ? (c) => setEditingCard(c) : undefined}
              onRateSrs={onRateSrs ?? (() => {})}
              onGoToLessons={onGoToLessons}
              onGoToVocabulary={() => setStudyMode('cards')}
              onRecordReview={onRecordReview}
              notesCount={notesCount}
              onOpenNotes={onOpenNotes}
              embeddedInVocab
            />
          )}

          {studyMode === 'quiz' && (
            <QuizMode
              cards={cards}
              selectedLevel={selectedLevel}
              speechRate={speechRate}
              onChangeSpeechRate={onChangeSpeechRate}
              initialTagFilter={selectedTagFilter}
              onUpdateStatus={onUpdateStatus}
              onRateSrs={onRateSrs}
              onRecordReview={onRecordReview}
            />
          )}

          {studyMode === 'match' && (
            <SpeedMatchGame
              cards={cards}
              selectedLevel={selectedLevel}
              speechRate={speechRate}
              onChangeSpeechRate={onChangeSpeechRate}
              onRecordMatchComplete={onRecordReview}
            />
          )}

          {studyMode === 'pronounce' && (
            <VocabPronounceChallenge
              cards={cards}
              speechRate={speechRate}
              onChangeSpeechRate={onChangeSpeechRate}
              selectedLevel={selectedLevel}
              dailyCompletedCount={pronounceDailyCount}
              rewardedTodayCardIds={pronounceRewardedCardIdsToday}
              onAwardPronouncePoints={onAwardPronouncePoints}
              onRecordReview={onRecordReview}
              onRateSrs={onRateSrs}
            />
          )}
        </>
      )}

      {onAddCard && (
        <AddVocabCardModal
          isOpen={isAddModalOpen}
          existingCards={cards}
          speechRate={speechRate}
          onChangeSpeechRate={onChangeSpeechRate}
          availableTags={allTagNames}
          defaultLevel={selectedLevel}
          onClose={() => setIsAddModalOpen(false)}
          onAddCard={async (newCard) => {
            await Promise.resolve(onAddCard(newCard));
            setIsAddModalOpen(false);
          }}
        />
      )}

      {practicingCard && (
        <VocabQuickPracticeModal
          card={practicingCard}
          speechRate={speechRate}
          onChangeSpeechRate={onChangeSpeechRate}
          onUpdateStatus={onUpdateStatus}
          onRateSrs={onRateSrs}
          onEditCard={onEditCard ? (c) => setEditingCard(c) : undefined}
          ownedRewardIds={ownedRewardIds}
          onUnlockFeatureInPlace={onUnlockFeatureInPlace}
          onOpenDailyMissions={onOpenDailyMissions}
          onClose={() => setPracticingCardId(null)}
        />
      )}

      {editingCard && onEditCard && (
        <EditVocabCardModal
          card={editingCard}
          speechRate={speechRate}
          onChangeSpeechRate={onChangeSpeechRate}
          availableTags={allTagNames}
          onClose={() => setEditingCard(null)}
          onSave={(updatedCard, previousCard) => {
            onEditCard(updatedCard, previousCard);
            setEditingCard(null);
          }}
        />
      )}
    </section>
  );
}
