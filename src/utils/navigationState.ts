import { ActiveTab, ProficiencyLevel } from '../types/arabic';

export type NavSection =
  | 'home'
  | 'history'
  | 'levels'
  | 'vocabulary'
  | 'exams'
  | 'listening';

export type VocabStudyMode = 'cards' | 'srs' | 'quiz' | 'match' | 'pronounce';
export type VocabCardsViewMode = 'grid' | 'list' | 'focus';
export type VocabFilterMode =
  | 'all'
  | 'needs_review'
  | 'hard'
  | 'medium'
  | 'easy'
  | 'learned';
export type VocabSortMode =
  | 'newest'
  | 'oldest'
  | 'alphabetical_ar'
  | 'proficiency_level'
  | 'hardest'
  | 'due_soon';
export type VocabSrsScope = 'all' | 'hard' | 'needs_review';

export interface VocabularySubState {
  studyMode: VocabStudyMode;
  viewMode: VocabCardsViewMode;
  filter: VocabFilterMode;
  sortBy: VocabSortMode;
  srsScope: VocabSrsScope;
}

export type ListeningStudioMode = 'repeat' | 'dictation' | 'pairs' | 'drills' | 'free';
export type ListeningDrillSubTab = 'listen_choose' | 'sentence_reading';
export type ListeningRepeatSource = 'all' | 'words' | 'sentences' | 'vocab';
export type ListeningDictationKind = 'word' | 'sentence';
export type ListeningPairsLevelScope = 'all' | ProficiencyLevel;

export interface ListeningSubState {
  activeMode: ListeningStudioMode;
  drillSubTab: ListeningDrillSubTab;
  repeatSource: ListeningRepeatSource;
  dictationKind: ListeningDictationKind;
  pairsLevelScope: ListeningPairsLevelScope;
  practiceLevel?: ProficiencyLevel;
}

export type ExamsFocusMode = 'saved' | 'hard' | 'level';
export type ExamsQuestionCount = 5 | 8 | 10;

export interface ExamsSubState {
  focus: ExamsFocusMode;
  examLevel?: ProficiencyLevel;
  questionCount: ExamsQuestionCount;
}

export interface HistorySubState {
  filterLevel: 'all' | ProficiencyLevel;
}

export interface SectionSubStates {
  vocabulary: VocabularySubState;
  listening: ListeningSubState;
  exams: ExamsSubState;
  history: HistorySubState;
}

export interface AppNavigationRoute {
  tab: ActiveTab;
  navSection: NavSection;
  lessonId: string | null;
}

export interface ParsedHashResult {
  route: AppNavigationRoute;
  subStatePatch?: Partial<{
    vocabulary: Partial<VocabularySubState>;
    listening: Partial<ListeningSubState>;
    exams: Partial<ExamsSubState>;
    history: Partial<HistorySubState>;
  }>;
  isValid: boolean;
  hadInvalidSubParams?: boolean;
}

export const DEFAULT_NAVIGATION_ROUTE: AppNavigationRoute = {
  tab: 'lessons',
  navSection: 'home',
  lessonId: null,
};

export const VOCAB_VIEW_MODE_STORAGE_KEY = 'qalam_vocab_view_mode_v1';

export const DEFAULT_VOCABULARY_SUBSTATE: VocabularySubState = {
  studyMode: 'cards',
  viewMode: 'list',
  filter: 'all',
  sortBy: 'newest',
  srsScope: 'all',
};

export const DEFAULT_LISTENING_SUBSTATE: ListeningSubState = {
  activeMode: 'repeat',
  drillSubTab: 'listen_choose',
  repeatSource: 'all',
  dictationKind: 'word',
  pairsLevelScope: 'all',
};

export const DEFAULT_EXAMS_SUBSTATE: ExamsSubState = {
  focus: 'saved',
  questionCount: 8,
};

export const DEFAULT_HISTORY_SUBSTATE: HistorySubState = {
  filterLevel: 'all',
};

export const DEFAULT_SECTION_SUBSTATES: SectionSubStates = {
  vocabulary: { ...DEFAULT_VOCABULARY_SUBSTATE },
  listening: { ...DEFAULT_LISTENING_SUBSTATE },
  exams: { ...DEFAULT_EXAMS_SUBSTATE },
  history: { ...DEFAULT_HISTORY_SUBSTATE },
};

const VALID_TABS = new Set<ActiveTab>([
  'lessons',
  'vocabulary',
  'history',
  'exams',
  'listening',
]);

const VALID_LEVELS = new Set<ProficiencyLevel>(['beginner', 'intermediate', 'advanced']);
const VALID_VOCAB_STUDY_MODES = new Set<VocabStudyMode>([
  'cards',
  'srs',
  'quiz',
  'match',
  'pronounce',
]);
const VALID_VOCAB_VIEW_MODES = new Set<VocabCardsViewMode>(['grid', 'list', 'focus']);
const VALID_VOCAB_FILTERS = new Set<VocabFilterMode>([
  'all',
  'needs_review',
  'hard',
  'medium',
  'easy',
  'learned',
]);
const VALID_VOCAB_SORTS = new Set<VocabSortMode>([
  'newest',
  'oldest',
  'alphabetical_ar',
  'proficiency_level',
  'hardest',
  'due_soon',
]);
const VALID_VOCAB_SRS_SCOPES = new Set<VocabSrsScope>(['all', 'hard', 'needs_review']);

const VALID_LISTENING_MODES = new Set<ListeningStudioMode>([
  'repeat',
  'dictation',
  'pairs',
  'drills',
  'free',
]);
const VALID_LISTENING_DRILLS = new Set<ListeningDrillSubTab>([
  'listen_choose',
  'sentence_reading',
]);
const VALID_LISTENING_REPEAT_SOURCES = new Set<ListeningRepeatSource>([
  'all',
  'words',
  'sentences',
  'vocab',
]);
const VALID_LISTENING_DICTATION_KINDS = new Set<ListeningDictationKind>(['word', 'sentence']);
const VALID_LISTENING_PAIRS_SCOPES = new Set<ListeningPairsLevelScope>([
  'all',
  'beginner',
  'intermediate',
  'advanced',
]);

const VALID_EXAM_FOCUS = new Set<ExamsFocusMode>(['saved', 'hard', 'level']);
const VALID_EXAM_COUNTS = new Set<ExamsQuestionCount>([5, 8, 10]);
const VALID_HISTORY_LEVELS = new Set<'all' | ProficiencyLevel>([
  'all',
  'beginner',
  'intermediate',
  'advanced',
]);

const NAV_ROUTE_STORAGE_PREFIX = 'qalam_nav_route_v1::';
const NAV_SUBSTATE_STORAGE_PREFIX = 'qalam_nav_substate_v1::';
const NAV_SCROLL_STORAGE_PREFIX = 'qalam_nav_scroll_v1::';
const MAX_STORED_SCROLL_ENTRIES = 24;

export function readExplicitSavedVocabViewMode(): VocabCardsViewMode | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VOCAB_VIEW_MODE_STORAGE_KEY);
    if (!raw) return null;
    const normalized = raw.trim() as VocabCardsViewMode;
    return VALID_VOCAB_VIEW_MODES.has(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function readSavedVocabViewMode(): VocabCardsViewMode {
  return readExplicitSavedVocabViewMode() ?? DEFAULT_VOCABULARY_SUBSTATE.viewMode;
}

export function saveVocabViewMode(viewMode: VocabCardsViewMode): void {
  if (typeof window === 'undefined') return;
  if (!VALID_VOCAB_VIEW_MODES.has(viewMode)) return;
  try {
    window.localStorage.setItem(VOCAB_VIEW_MODE_STORAGE_KEY, viewMode);
  } catch {
    // Ignore storage errors (private browsing / quota)
  }
}

export function sanitizeVocabularySubState(
  raw?: Partial<VocabularySubState> | null
): { state: VocabularySubState; fellBack: boolean } {
  let fellBack = false;
  if (!raw || typeof raw !== 'object') {
    return { state: { ...DEFAULT_VOCABULARY_SUBSTATE }, fellBack: false };
  }

  let studyMode: VocabStudyMode = DEFAULT_VOCABULARY_SUBSTATE.studyMode;
  if (raw.studyMode !== undefined) {
    if (VALID_VOCAB_STUDY_MODES.has(raw.studyMode)) {
      studyMode = raw.studyMode;
    } else {
      fellBack = true;
    }
  }

  let viewMode: VocabCardsViewMode = DEFAULT_VOCABULARY_SUBSTATE.viewMode;
  if (raw.viewMode !== undefined) {
    if (VALID_VOCAB_VIEW_MODES.has(raw.viewMode)) {
      viewMode = raw.viewMode;
    } else {
      fellBack = true;
    }
  }

  let filter: VocabFilterMode = DEFAULT_VOCABULARY_SUBSTATE.filter;
  if (raw.filter !== undefined) {
    if (VALID_VOCAB_FILTERS.has(raw.filter)) {
      filter = raw.filter;
    } else {
      fellBack = true;
    }
  }

  let sortBy: VocabSortMode = DEFAULT_VOCABULARY_SUBSTATE.sortBy;
  if (raw.sortBy !== undefined) {
    if (VALID_VOCAB_SORTS.has(raw.sortBy)) {
      sortBy = raw.sortBy;
    } else {
      fellBack = true;
    }
  }

  let srsScope: VocabSrsScope = DEFAULT_VOCABULARY_SUBSTATE.srsScope;
  if (raw.srsScope !== undefined) {
    if (VALID_VOCAB_SRS_SCOPES.has(raw.srsScope)) {
      srsScope = raw.srsScope;
    } else {
      fellBack = true;
    }
  }

  return {
    state: { studyMode, viewMode, filter, sortBy, srsScope },
    fellBack,
  };
}

export function sanitizeListeningSubState(
  raw?: Partial<ListeningSubState> | null
): { state: ListeningSubState; fellBack: boolean } {
  let fellBack = false;
  if (!raw || typeof raw !== 'object') {
    return { state: { ...DEFAULT_LISTENING_SUBSTATE }, fellBack: false };
  }

  let activeMode: ListeningStudioMode = DEFAULT_LISTENING_SUBSTATE.activeMode;
  if (raw.activeMode !== undefined) {
    if (VALID_LISTENING_MODES.has(raw.activeMode)) {
      activeMode = raw.activeMode;
    } else {
      fellBack = true;
    }
  }

  let drillSubTab: ListeningDrillSubTab = DEFAULT_LISTENING_SUBSTATE.drillSubTab;
  if (raw.drillSubTab !== undefined) {
    if (VALID_LISTENING_DRILLS.has(raw.drillSubTab)) {
      drillSubTab = raw.drillSubTab;
    } else {
      fellBack = true;
    }
  }

  let repeatSource: ListeningRepeatSource = DEFAULT_LISTENING_SUBSTATE.repeatSource;
  if (raw.repeatSource !== undefined) {
    if (VALID_LISTENING_REPEAT_SOURCES.has(raw.repeatSource)) {
      repeatSource = raw.repeatSource;
    } else {
      fellBack = true;
    }
  }

  let dictationKind: ListeningDictationKind = DEFAULT_LISTENING_SUBSTATE.dictationKind;
  if (raw.dictationKind !== undefined) {
    if (VALID_LISTENING_DICTATION_KINDS.has(raw.dictationKind)) {
      dictationKind = raw.dictationKind;
    } else {
      fellBack = true;
    }
  }

  let pairsLevelScope: ListeningPairsLevelScope = DEFAULT_LISTENING_SUBSTATE.pairsLevelScope;
  if (raw.pairsLevelScope !== undefined) {
    if (VALID_LISTENING_PAIRS_SCOPES.has(raw.pairsLevelScope)) {
      pairsLevelScope = raw.pairsLevelScope;
    } else {
      fellBack = true;
    }
  }

  let practiceLevel: ProficiencyLevel | undefined;
  if (raw.practiceLevel !== undefined) {
    if (VALID_LEVELS.has(raw.practiceLevel)) {
      practiceLevel = raw.practiceLevel;
    } else {
      fellBack = true;
    }
  }

  return {
    state: {
      activeMode,
      drillSubTab,
      repeatSource,
      dictationKind,
      pairsLevelScope,
      ...(practiceLevel ? { practiceLevel } : {}),
    },
    fellBack,
  };
}

export function sanitizeExamsSubState(
  raw?: Partial<ExamsSubState> | null
): { state: ExamsSubState; fellBack: boolean } {
  let fellBack = false;
  if (!raw || typeof raw !== 'object') {
    return { state: { ...DEFAULT_EXAMS_SUBSTATE }, fellBack: false };
  }

  let focus: ExamsFocusMode = DEFAULT_EXAMS_SUBSTATE.focus;
  if (raw.focus !== undefined) {
    if (VALID_EXAM_FOCUS.has(raw.focus)) {
      focus = raw.focus;
    } else {
      fellBack = true;
    }
  }

  let examLevel: ProficiencyLevel | undefined;
  if (raw.examLevel !== undefined) {
    if (VALID_LEVELS.has(raw.examLevel)) {
      examLevel = raw.examLevel;
    } else {
      fellBack = true;
    }
  }

  let questionCount: ExamsQuestionCount = DEFAULT_EXAMS_SUBSTATE.questionCount;
  if (raw.questionCount !== undefined) {
    const num = Number(raw.questionCount) as ExamsQuestionCount;
    if (VALID_EXAM_COUNTS.has(num)) {
      questionCount = num;
    } else {
      fellBack = true;
    }
  }

  return {
    state: {
      focus,
      questionCount,
      ...(examLevel ? { examLevel } : {}),
    },
    fellBack,
  };
}

export function sanitizeHistorySubState(
  raw?: Partial<HistorySubState> | null
): { state: HistorySubState; fellBack: boolean } {
  let fellBack = false;
  if (!raw || typeof raw !== 'object') {
    return { state: { ...DEFAULT_HISTORY_SUBSTATE }, fellBack: false };
  }

  let filterLevel: 'all' | ProficiencyLevel = DEFAULT_HISTORY_SUBSTATE.filterLevel;
  if (raw.filterLevel !== undefined) {
    if (VALID_HISTORY_LEVELS.has(raw.filterLevel)) {
      filterLevel = raw.filterLevel;
    } else {
      fellBack = true;
    }
  }

  return {
    state: { filterLevel },
    fellBack,
  };
}

export function sanitizeSectionSubStates(
  raw?: Partial<SectionSubStates> | null
): { states: SectionSubStates; fellBack: boolean } {
  const vocab = sanitizeVocabularySubState(raw?.vocabulary);
  const listening = sanitizeListeningSubState(raw?.listening);
  const exams = sanitizeExamsSubState(raw?.exams);
  const history = sanitizeHistorySubState(raw?.history);

  return {
    states: {
      vocabulary: vocab.state,
      listening: listening.state,
      exams: exams.state,
      history: history.state,
    },
    fellBack: vocab.fellBack || listening.fellBack || exams.fellBack || history.fellBack,
  };
}

export function validateVocabularySubStateForData(
  state: VocabularySubState,
  data: { totalCards: number; hardCount: number; mediumCount?: number; easyCount?: number }
): { state: VocabularySubState; fellBack: boolean } {
  const sanitized = sanitizeVocabularySubState(state);
  const next = { ...sanitized.state };
  let fellBack = sanitized.fellBack;

  if (data.totalCards <= 0) {
    if (
      next.studyMode !== 'cards' ||
      next.viewMode !== 'list' ||
      next.filter !== 'all' ||
      next.srsScope !== 'all'
    ) {
      fellBack = true;
    }
    next.studyMode = 'cards';
    next.viewMode = 'list';
    next.filter = 'all';
    next.srsScope = 'all';
    return { state: next, fellBack };
  }

  if (next.filter === 'hard' && data.hardCount === 0) {
    next.filter = 'all';
    fellBack = true;
  } else if (next.filter === 'medium' && data.mediumCount === 0) {
    next.filter = 'all';
    fellBack = true;
  } else if (next.filter === 'easy' && data.easyCount === 0) {
    next.filter = 'all';
    fellBack = true;
  }

  if (next.srsScope === 'hard' && data.hardCount === 0) {
    next.srsScope = 'all';
    fellBack = true;
  }

  return { state: next, fellBack };
}

export function serializeRouteToHash(
  route: AppNavigationRoute,
  subStates?: Partial<SectionSubStates>
): string {
  if (route.tab === 'lessons') {
    if (route.lessonId) {
      return `#/lesson/${encodeURIComponent(route.lessonId)}`;
    }
    if (route.navSection === 'levels') {
      return '#/levels';
    }
    return '#/lessons';
  }

  if (route.tab === 'vocabulary') {
    const vocab = sanitizeVocabularySubState(subStates?.vocabulary).state;
    const params = new URLSearchParams();
    if (vocab.studyMode !== DEFAULT_VOCABULARY_SUBSTATE.studyMode) {
      params.set('mode', vocab.studyMode);
    }
    if (vocab.studyMode === 'cards') {
      if (vocab.viewMode !== DEFAULT_VOCABULARY_SUBSTATE.viewMode) {
        params.set('view', vocab.viewMode);
      }
      if (vocab.filter !== DEFAULT_VOCABULARY_SUBSTATE.filter) {
        params.set('filter', vocab.filter);
      }
      if (vocab.sortBy !== DEFAULT_VOCABULARY_SUBSTATE.sortBy) {
        params.set('sort', vocab.sortBy);
      }
    } else if (vocab.studyMode === 'srs') {
      if (vocab.srsScope !== DEFAULT_VOCABULARY_SUBSTATE.srsScope) {
        params.set('scope', vocab.srsScope);
      }
    }
    const qs = params.toString();
    return qs ? `#/vocabulary?${qs}` : '#/vocabulary';
  }

  if (route.tab === 'listening') {
    const listening = sanitizeListeningSubState(subStates?.listening).state;
    const params = new URLSearchParams();
    if (listening.activeMode !== DEFAULT_LISTENING_SUBSTATE.activeMode) {
      params.set('mode', listening.activeMode);
    }
    if (
      listening.activeMode === 'drills' &&
      listening.drillSubTab !== DEFAULT_LISTENING_SUBSTATE.drillSubTab
    ) {
      params.set('drill', listening.drillSubTab);
    }
    if (
      listening.activeMode === 'repeat' &&
      listening.repeatSource !== DEFAULT_LISTENING_SUBSTATE.repeatSource
    ) {
      params.set('source', listening.repeatSource);
    }
    if (
      listening.activeMode === 'dictation' &&
      listening.dictationKind !== DEFAULT_LISTENING_SUBSTATE.dictationKind
    ) {
      params.set('kind', listening.dictationKind);
    }
    if (
      listening.activeMode === 'pairs' &&
      listening.pairsLevelScope !== DEFAULT_LISTENING_SUBSTATE.pairsLevelScope
    ) {
      params.set('pairsLevel', listening.pairsLevelScope);
    }
    if (listening.practiceLevel) {
      params.set('level', listening.practiceLevel);
    }
    const qs = params.toString();
    return qs ? `#/listening?${qs}` : '#/listening';
  }

  if (route.tab === 'exams') {
    const exams = sanitizeExamsSubState(subStates?.exams).state;
    const params = new URLSearchParams();
    if (exams.focus !== DEFAULT_EXAMS_SUBSTATE.focus) {
      params.set('focus', exams.focus);
    }
    if (exams.examLevel) {
      params.set('level', exams.examLevel);
    }
    if (exams.questionCount !== DEFAULT_EXAMS_SUBSTATE.questionCount) {
      params.set('count', String(exams.questionCount));
    }
    const qs = params.toString();
    return qs ? `#/exams?${qs}` : '#/exams';
  }

  if (route.tab === 'history') {
    const history = sanitizeHistorySubState(subStates?.history).state;
    const params = new URLSearchParams();
    if (history.filterLevel !== DEFAULT_HISTORY_SUBSTATE.filterLevel) {
      params.set('level', history.filterLevel);
    }
    const qs = params.toString();
    return qs ? `#/history?${qs}` : '#/history';
  }

  return '#/lessons';
}

export function isSupabaseAuthHash(rawHash: string): boolean {
  const trimmed = (rawHash || '').trim();
  if (!trimmed) return false;
  return /(?:access_token|refresh_token|token_hash|type=recovery|type=signup|type=email|type=magiclink|error_description)=/.test(
    trimmed
  );
}

export function parseHashToRoute(rawHash: string): ParsedHashResult | null {
  const trimmed = rawHash.trim();
  if (!trimmed || trimmed === '#' || trimmed === '#/' || isSupabaseAuthHash(trimmed)) {
    return null;
  }

  const withoutPrefix = trimmed.replace(/^#\/?/, '');
  const qIndex = withoutPrefix.indexOf('?');
  const normalized = (qIndex >= 0 ? withoutPrefix.slice(0, qIndex) : withoutPrefix).trim();
  const queryString = qIndex >= 0 ? withoutPrefix.slice(qIndex + 1) : '';
  const params = new URLSearchParams(queryString);

  if (!normalized) {
    return null;
  }

  if (normalized === 'lessons' || normalized === 'home') {
    return {
      route: { tab: 'lessons', navSection: 'home', lessonId: null },
      isValid: true,
    };
  }
  if (normalized === 'levels') {
    return {
      route: { tab: 'lessons', navSection: 'levels', lessonId: null },
      isValid: true,
    };
  }
  if (normalized === 'vocabulary') {
    let hadInvalidSubParams = false;
    const patch: Partial<VocabularySubState> = {};
    const modeParam = params.get('mode');
    if (modeParam !== null) {
      if (VALID_VOCAB_STUDY_MODES.has(modeParam as VocabStudyMode)) {
        patch.studyMode = modeParam as VocabStudyMode;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const viewParam = params.get('view');
    if (viewParam !== null) {
      if (VALID_VOCAB_VIEW_MODES.has(viewParam as VocabCardsViewMode)) {
        patch.viewMode = viewParam as VocabCardsViewMode;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const filterParam = params.get('filter');
    if (filterParam !== null) {
      if (VALID_VOCAB_FILTERS.has(filterParam as VocabFilterMode)) {
        patch.filter = filterParam as VocabFilterMode;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const sortParam = params.get('sort');
    if (sortParam !== null) {
      if (VALID_VOCAB_SORTS.has(sortParam as VocabSortMode)) {
        patch.sortBy = sortParam as VocabSortMode;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const scopeParam = params.get('scope');
    if (scopeParam !== null) {
      if (VALID_VOCAB_SRS_SCOPES.has(scopeParam as VocabSrsScope)) {
        patch.srsScope = scopeParam as VocabSrsScope;
      } else {
        hadInvalidSubParams = true;
      }
    }

    return {
      route: { tab: 'vocabulary', navSection: 'vocabulary', lessonId: null },
      ...(Object.keys(patch).length > 0 ? { subStatePatch: { vocabulary: patch } } : {}),
      isValid: true,
      hadInvalidSubParams,
    };
  }
  if (normalized === 'history') {
    let hadInvalidSubParams = false;
    const patch: Partial<HistorySubState> = {};
    const levelParam = params.get('level');
    if (levelParam !== null) {
      if (VALID_HISTORY_LEVELS.has(levelParam as 'all' | ProficiencyLevel)) {
        patch.filterLevel = levelParam as 'all' | ProficiencyLevel;
      } else {
        hadInvalidSubParams = true;
      }
    }
    return {
      route: { tab: 'history', navSection: 'history', lessonId: null },
      ...(Object.keys(patch).length > 0 ? { subStatePatch: { history: patch } } : {}),
      isValid: true,
      hadInvalidSubParams,
    };
  }
  if (normalized === 'exams') {
    let hadInvalidSubParams = false;
    const patch: Partial<ExamsSubState> = {};
    const focusParam = params.get('focus');
    if (focusParam !== null) {
      if (VALID_EXAM_FOCUS.has(focusParam as ExamsFocusMode)) {
        patch.focus = focusParam as ExamsFocusMode;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const levelParam = params.get('level');
    if (levelParam !== null) {
      if (VALID_LEVELS.has(levelParam as ProficiencyLevel)) {
        patch.examLevel = levelParam as ProficiencyLevel;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const countParam = params.get('count');
    if (countParam !== null) {
      const num = Number(countParam) as ExamsQuestionCount;
      if (VALID_EXAM_COUNTS.has(num)) {
        patch.questionCount = num;
      } else {
        hadInvalidSubParams = true;
      }
    }
    return {
      route: { tab: 'exams', navSection: 'exams', lessonId: null },
      ...(Object.keys(patch).length > 0 ? { subStatePatch: { exams: patch } } : {}),
      isValid: true,
      hadInvalidSubParams,
    };
  }
  if (normalized === 'listening' || normalized === 'conversation') {
    let hadInvalidSubParams = false;
    const patch: Partial<ListeningSubState> = {};
    const modeParam = params.get('mode');
    if (modeParam !== null) {
      if (VALID_LISTENING_MODES.has(modeParam as ListeningStudioMode)) {
        patch.activeMode = modeParam as ListeningStudioMode;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const drillParam = params.get('drill');
    if (drillParam !== null) {
      if (VALID_LISTENING_DRILLS.has(drillParam as ListeningDrillSubTab)) {
        patch.drillSubTab = drillParam as ListeningDrillSubTab;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const sourceParam = params.get('source');
    if (sourceParam !== null) {
      if (VALID_LISTENING_REPEAT_SOURCES.has(sourceParam as ListeningRepeatSource)) {
        patch.repeatSource = sourceParam as ListeningRepeatSource;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const kindParam = params.get('kind');
    if (kindParam !== null) {
      if (VALID_LISTENING_DICTATION_KINDS.has(kindParam as ListeningDictationKind)) {
        patch.dictationKind = kindParam as ListeningDictationKind;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const pairsLevelParam = params.get('pairsLevel');
    if (pairsLevelParam !== null) {
      if (VALID_LISTENING_PAIRS_SCOPES.has(pairsLevelParam as ListeningPairsLevelScope)) {
        patch.pairsLevelScope = pairsLevelParam as ListeningPairsLevelScope;
      } else {
        hadInvalidSubParams = true;
      }
    }
    const levelParam = params.get('level');
    if (levelParam !== null) {
      if (VALID_LEVELS.has(levelParam as ProficiencyLevel)) {
        patch.practiceLevel = levelParam as ProficiencyLevel;
      } else {
        hadInvalidSubParams = true;
      }
    }

    return {
      route: { tab: 'listening', navSection: 'listening', lessonId: null },
      ...(Object.keys(patch).length > 0 ? { subStatePatch: { listening: patch } } : {}),
      isValid: true,
      hadInvalidSubParams,
    };
  }

  if (normalized.startsWith('lesson/')) {
    const encodedId = normalized.slice('lesson/'.length);
    if (!encodedId) {
      return { route: DEFAULT_NAVIGATION_ROUTE, isValid: false };
    }
    try {
      const lessonId = decodeURIComponent(encodedId).trim();
      if (!lessonId) {
        return { route: DEFAULT_NAVIGATION_ROUTE, isValid: false };
      }
      return {
        route: { tab: 'lessons', navSection: 'home', lessonId },
        isValid: true,
      };
    } catch {
      return { route: DEFAULT_NAVIGATION_ROUTE, isValid: false };
    }
  }

  return { route: DEFAULT_NAVIGATION_ROUTE, isValid: false };
}

export function validateRouteAgainstLessons(
  route: AppNavigationRoute,
  validLessonIds: Set<string>
): { route: AppNavigationRoute; fellBack: boolean } {
  if (!VALID_TABS.has(route.tab)) {
    return { route: DEFAULT_NAVIGATION_ROUTE, fellBack: true };
  }

  if (route.tab === 'lessons') {
    if (route.lessonId) {
      if (validLessonIds.has(route.lessonId)) {
        return {
          route: { tab: 'lessons', navSection: 'home', lessonId: route.lessonId },
          fellBack: false,
        };
      }
      return { route: DEFAULT_NAVIGATION_ROUTE, fellBack: true };
    }

    const navSection: NavSection = route.navSection === 'levels' ? 'levels' : 'home';
    return {
      route: { tab: 'lessons', navSection, lessonId: null },
      fellBack: false,
    };
  }

  const navSection: NavSection = route.tab;
  return {
    route: { tab: route.tab, navSection, lessonId: null },
    fellBack: false,
  };
}

export function readSavedRoute(scope: string): AppNavigationRoute | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`${NAV_ROUTE_STORAGE_PREFIX}${scope}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      tab?: ActiveTab | 'conversation';
      navSection?: NavSection | 'conversation';
      lessonId?: string | null;
    };
    const normalizedTab: ActiveTab | undefined =
      parsed?.tab === 'conversation' ? 'listening' : parsed?.tab;
    if (!parsed || typeof parsed !== 'object' || !normalizedTab || !VALID_TABS.has(normalizedTab)) {
      return null;
    }
    const lessonId =
      normalizedTab === 'lessons' && typeof parsed.lessonId === 'string' && parsed.lessonId.trim()
        ? parsed.lessonId.trim()
        : null;
    const navSection: NavSection =
      normalizedTab === 'lessons'
        ? parsed.navSection === 'levels' && !lessonId
          ? 'levels'
          : 'home'
        : normalizedTab;
    return {
      tab: normalizedTab,
      navSection,
      lessonId,
    };
  } catch {
    return null;
  }
}

export function saveRouteToSession(scope: string, route: AppNavigationRoute): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(
      `${NAV_ROUTE_STORAGE_PREFIX}${scope}`,
      JSON.stringify({
        tab: route.tab,
        navSection: route.navSection,
        lessonId: route.lessonId,
      })
    );
  } catch {
    // Ignore storage errors (private browsing / quota)
  }
}

export function readSavedSectionSubStates(scope: string): {
  states: SectionSubStates;
  fellBack: boolean;
} {
  const preferredViewMode = readSavedVocabViewMode();
  if (typeof window === 'undefined') {
    return {
      states: sanitizeSectionSubStates({
        vocabulary: { ...DEFAULT_VOCABULARY_SUBSTATE, viewMode: preferredViewMode },
      }).states,
      fellBack: false,
    };
  }
  try {
    const raw = window.sessionStorage.getItem(`${NAV_SUBSTATE_STORAGE_PREFIX}${scope}`);
    if (!raw) {
      return {
        states: sanitizeSectionSubStates({
          vocabulary: { ...DEFAULT_VOCABULARY_SUBSTATE, viewMode: preferredViewMode },
        }).states,
        fellBack: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<SectionSubStates>;
    const sanitized = sanitizeSectionSubStates(parsed);
    sanitized.states.vocabulary.viewMode = preferredViewMode;
    return sanitized;
  } catch {
    return {
      states: sanitizeSectionSubStates({
        vocabulary: { ...DEFAULT_VOCABULARY_SUBSTATE, viewMode: preferredViewMode },
      }).states,
      fellBack: true,
    };
  }
}

export function saveSectionSubStatesToSession(
  scope: string,
  subStates: SectionSubStates
): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = sanitizeSectionSubStates(subStates).states;
    window.sessionStorage.setItem(
      `${NAV_SUBSTATE_STORAGE_PREFIX}${scope}`,
      JSON.stringify(clean)
    );
  } catch {
    // Ignore storage errors (private browsing / quota)
  }
}

export function mergeSubStatePatch(
  base: SectionSubStates,
  patch?: ParsedHashResult['subStatePatch']
): SectionSubStates {
  if (!patch) return base;
  return sanitizeSectionSubStates({
    vocabulary: patch.vocabulary ? { ...base.vocabulary, ...patch.vocabulary } : base.vocabulary,
    listening: patch.listening ? { ...base.listening, ...patch.listening } : base.listening,
    exams: patch.exams ? { ...base.exams, ...patch.exams } : base.exams,
    history: patch.history ? { ...base.history, ...patch.history } : base.history,
  }).states;
}

export function readSavedScrollY(scope: string, routeHash: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.sessionStorage.getItem(`${NAV_SCROLL_STORAGE_PREFIX}${scope}`);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return 0;
    const val = parsed[routeHash];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      return Math.round(val);
    }
    return 0;
  } catch {
    return 0;
  }
}

export function saveScrollY(scope: string, routeHash: string, scrollY: number): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${NAV_SCROLL_STORAGE_PREFIX}${scope}`;
    const raw = window.sessionStorage.getItem(key);
    let existing: Record<string, number> = {};
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
              existing[k] = v;
            }
          }
        }
      } catch {
        existing = {};
      }
    }

    const normalizedY = Math.max(0, Math.round(scrollY));
    delete existing[routeHash];
    existing[routeHash] = normalizedY;

    const entries = Object.entries(existing);
    if (entries.length > MAX_STORED_SCROLL_ENTRIES) {
      existing = Object.fromEntries(entries.slice(entries.length - MAX_STORED_SCROLL_ENTRIES));
    }

    window.sessionStorage.setItem(key, JSON.stringify(existing));
  } catch {
    // Ignore storage errors
  }
}

export function clearUrlHash(force = false): void {
  if (typeof window === 'undefined') return;
  if (!window.location.hash) return;
  if (!force && isSupabaseAuthHash(window.location.hash)) return;
  try {
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`
    );
  } catch {
    window.location.hash = '';
  }
}

export function syncUrlHash(targetHash: string, mode: 'push' | 'replace' = 'push'): void {
  if (typeof window === 'undefined') return;
  if (window.location.hash === targetHash) return;
  try {
    const nextUrl = `${window.location.pathname}${window.location.search}${targetHash}`;
    if (mode === 'replace') {
      window.history.replaceState(window.history.state, '', nextUrl);
    } else {
      window.history.pushState(window.history.state, '', nextUrl);
    }
  } catch {
    window.location.hash = targetHash;
  }
}

export function clearNavigationPersistence(scope?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (scope) {
      window.sessionStorage.removeItem(`${NAV_ROUTE_STORAGE_PREFIX}${scope}`);
      window.sessionStorage.removeItem(`${NAV_SUBSTATE_STORAGE_PREFIX}${scope}`);
      window.sessionStorage.removeItem(`${NAV_SCROLL_STORAGE_PREFIX}${scope}`);
    } else {
      for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
        const key = window.sessionStorage.key(i);
        if (
          key &&
          (key.startsWith(NAV_ROUTE_STORAGE_PREFIX) ||
            key.startsWith(NAV_SUBSTATE_STORAGE_PREFIX) ||
            key.startsWith(NAV_SCROLL_STORAGE_PREFIX))
        ) {
          window.sessionStorage.removeItem(key);
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
  clearUrlHash();
}

export function resolveInitialNavigation(
  isAuthenticated: boolean,
  scope: string,
  validLessonIds: Set<string>
): {
  route: AppNavigationRoute;
  subStates: SectionSubStates;
  restoreScrollY: number;
  shouldReplaceHash: boolean;
  shouldClearHash: boolean;
} {
  if (typeof window === 'undefined' || !isAuthenticated) {
    const hasAuthHash =
      typeof window !== 'undefined' &&
      Boolean(window.location.hash) &&
      !isSupabaseAuthHash(window.location.hash);
    const defaultSubStates = sanitizeSectionSubStates(null).states;
    defaultSubStates.vocabulary.viewMode = readSavedVocabViewMode();
    return {
      route: DEFAULT_NAVIGATION_ROUTE,
      subStates: defaultSubStates,
      restoreScrollY: 0,
      shouldReplaceHash: false,
      shouldClearHash: hasAuthHash,
    };
  }

  const savedSub = readSavedSectionSubStates(scope);
  const parsedHash = parseHashToRoute(window.location.hash);
  if (parsedHash) {
    if (!parsedHash.isValid) {
      return {
        route: DEFAULT_NAVIGATION_ROUTE,
        subStates: savedSub.states,
        restoreScrollY: 0,
        shouldReplaceHash: true,
        shouldClearHash: false,
      };
    }
    const validated = validateRouteAgainstLessons(parsedHash.route, validLessonIds);
    const mergedSubStates = mergeSubStatePatch(savedSub.states, parsedHash.subStatePatch);
    const routeHash = serializeRouteToHash(validated.route, mergedSubStates);
    const scrollFallbackHash = serializeRouteToHash(validated.route);
    const savedScroll =
      readSavedScrollY(scope, routeHash) || readSavedScrollY(scope, scrollFallbackHash);
    return {
      route: validated.route,
      subStates: mergedSubStates,
      restoreScrollY: validated.fellBack ? 0 : savedScroll,
      shouldReplaceHash:
        validated.fellBack || Boolean(parsedHash.hadInvalidSubParams) || savedSub.fellBack,
      shouldClearHash: false,
    };
  }

  const savedRoute = readSavedRoute(scope);
  if (savedRoute) {
    const validated = validateRouteAgainstLessons(savedRoute, validLessonIds);
    const routeHash = serializeRouteToHash(validated.route, savedSub.states);
    const scrollFallbackHash = serializeRouteToHash(validated.route);
    const savedScroll =
      readSavedScrollY(scope, routeHash) || readSavedScrollY(scope, scrollFallbackHash);
    return {
      route: validated.route,
      subStates: savedSub.states,
      restoreScrollY: validated.fellBack ? 0 : savedScroll,
      shouldReplaceHash: true,
      shouldClearHash: false,
    };
  }

  const defaultHash = serializeRouteToHash(DEFAULT_NAVIGATION_ROUTE, savedSub.states);
  return {
    route: DEFAULT_NAVIGATION_ROUTE,
    subStates: savedSub.states,
    restoreScrollY: readSavedScrollY(scope, defaultHash),
    shouldReplaceHash: false,
    shouldClearHash: false,
  };
}

