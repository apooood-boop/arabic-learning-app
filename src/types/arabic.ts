export type ProficiencyLevel = 'beginner' | 'intermediate' | 'advanced';

export type ArabicFontStyle = 'scheherazade' | 'amiri' | 'naskh' | 'heritage';

export type PracticeStatus = 'needs_review' | 'learned';

export type SrsRating = 'hard' | 'good' | 'easy';

export type ActiveTab = 'lessons' | 'vocabulary' | 'exams' | 'listening' | 'history';

export type LessonContentType = 'text' | 'video';

export type UserRole = 'student' | 'moderator' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role?: UserRole;
  isPrimaryOwner?: boolean;
  isGuest?: boolean;
  createdAt: number;
}

export interface AdminManagedAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isPrimaryOwner: boolean;
  createdAt: number;
  spendableBalance?: number;
}

export type PhraseCategory = 'idiom' | 'connector' | 'collocation';

export interface DetectedArabicPhrase {
  id?: string;
  phraseAr: string;
  diacritizedAr: string;
  normalizedKey: string;
  category: PhraseCategory;
  categoryLabelAr: string;
  categoryLabelEn: string;
  meaningEn: string;
  simpleArabicMeaning?: string;
  transliteration?: string;
  exampleAr?: string;
  exampleEn?: string;
  source?: 'curated' | 'gemini' | 'cache';
}

export interface SentencePair {
  arabic: string;
  english: string;
  contextLabel?: string;
}

export interface WordAnalysis {
  word: string;
  wordWithTashkeel: string;
  vocalizedWord?: string;
  partOfSpeech: string;
  wordType?: string;
  root?: string;
  transliteration: string;
  simpleArabicMeaning?: string;
  englishMeaning: string;
  examples: SentencePair[];
  level?: ProficiencyLevel;
  source?: 'gemini' | 'lexicon' | 'cache';
  notice?: string;
  isPhrase?: boolean;
  phraseCategory?: PhraseCategory;
}

export interface VocabCard extends WordAnalysis {
  id: string;
  userId?: string;
  normalizedKey: string;
  lessonId?: string;
  lessonTitle?: string;
  level?: ProficiencyLevel;
  status: PracticeStatus;
  createdAt: number;
  lastReviewedAt?: number;
  srsRating?: SrsRating;
  nextReviewAt?: number;
  intervalDays?: number;
  reviewCount?: number;
  hasCustomEdits?: boolean;
  tags?: string[];
}

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  textAr: string;
}

export type LessonStatus = 'published' | 'draft';

export type ReaderTheme =
  | 'light'
  | 'sepia'
  | 'dark'
  | 'olive'
  | 'andalusian'
  | 'midnight_gold';

export interface Lesson {
  id: string;
  sourceLessonId?: string;
  titleEn: string;
  titleAr: string;
  level: ProficiencyLevel;
  description: string;
  contentType?: LessonContentType;
  youtubeUrl?: string;
  videoDurationSeconds?: number;
  transcriptSegments?: TranscriptSegment[];
  readingTimeMinutes: number;
  textAr: string;
  isCustom?: boolean;
  authorName?: string;
  authorId?: string;
  authorRole?: UserRole;
  isPublic?: boolean;
  status?: LessonStatus;
  isDailyCurriculum?: boolean;
  curriculumDate?: string;
  topicKey?: string;
  createdAt?: number;
}

export interface ReaderPreferences {
  showTashkeel: boolean;
  fontSize: number; // px, e.g. 24 to 46
  fontStyle: ArabicFontStyle;
  speechRate: number; // 0.75, 0.8, 0.85, 0.9, 1.0, 1.05, or 1.1
  readingTheme?: ReaderTheme;
}

export interface StudyStreak {
  count: number;
  lastActivityDate: string | null; // Local YYYY-MM-DD
}

export interface LessonQuizQuestion {
  id: string;
  questionEn: string;
  questionAr: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface LessonQuizResponse {
  questions: LessonQuizQuestion[];
  source: 'gemini' | 'fallback';
  notice?: string;
}

export interface ExamQuestion {
  id: string;
  type: 'meaning' | 'fill_blank' | 'usage';
  targetCardId?: string;
  targetWordAr: string;
  promptAr: string;
  promptEn: string;
  contextSentenceAr?: string;
  options: string[];
  correctIndex: number;
  explanationEn: string;
  explanationAr: string;
}

export interface GeneratedExam {
  titleEn: string;
  titleAr: string;
  level: ProficiencyLevel;
  questions: ExamQuestion[];
  source: 'gemini' | 'fallback';
  notice?: string;
}

export interface ConversationDialogueTurn {
  id: string;
  speakerAr: string;
  speakerEn: string;
  role: 'learner' | 'partner';
  arabic: string;
  transliteration: string;
  english: string;
  usedWords: string[];
}

export interface ConversationPracticeSentence {
  id: string;
  arabic: string;
  english: string;
  focusWordAr: string;
  tipEn: string;
}

export interface GeneratedConversation {
  scenarioId: string;
  titleAr: string;
  titleEn: string;
  settingAr: string;
  settingEn: string;
  level: ProficiencyLevel;
  targetWords: string[];
  turns: ConversationDialogueTurn[];
  practiceSentences: ConversationPracticeSentence[];
  source: 'gemini' | 'fallback';
  notice?: string;
}

export interface FreeSpeechPronunciationIssue {
  spokenWordAr: string;
  targetWordAr: string;
  noteAr: string;
  noteEn: string;
}

export interface FreeSpeechSentenceSuggestion {
  originalAr: string;
  naturalAlternativeAr: string;
  explanationAr: string;
  explanationEn: string;
}

export interface FreeSpeechIrabAdvisory {
  phraseAr: string;
  suggestedFormAr: string;
  noteAr: string;
  noteEn: string;
  affectedScore: boolean;
}

export interface FreeSpeechEvaluation {
  transcriptAr: string;
  clarityScore: number;
  evaluationLevel?: ProficiencyLevel;
  strengthsAr?: string[];
  strengthsEn?: string[];
  encouragementAr: string;
  encouragementEn: string;
  pronunciationIssues: FreeSpeechPronunciationIssue[];
  sentenceSuggestions: FreeSpeechSentenceSuggestion[];
  irabAdvisoryNotes?: FreeSpeechIrabAdvisory[];
  nextStepTipAr?: string;
  nextStepTipEn?: string;
  source: 'gemini' | 'fallback';
  notice?: string;
}

export interface ReadingHistoryItem {
  lessonId: string;
  titleEn: string;
  titleAr: string;
  level: ProficiencyLevel;
  lastReadAt: number;
  progressPercent: number;
  wordsInteracted: number;
  totalWords: number;
  audioListened?: boolean;
  quizCompleted?: boolean;
  quizScore?: { correct: number; total: number };
  timeSpentMs?: number;
}

export interface NoteContextTag {
  type: 'lesson' | 'vocab' | 'exam' | 'listening' | 'conversation' | 'general';
  label: string;
  refId?: string;
}

export interface StudyNote {
  id: string;
  title?: string;
  body: string;
  context?: NoteContextTag;
  createdAt: number;
  updatedAt: number;
}

export type StreakBadgeTier =
  | 'ember'
  | 'ribbon'
  | 'crest'
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'emerald'
  | 'crown'
  | 'diamond';

export interface StreakMilestoneDefinition {
  target: number;
  rewardEn: string;
  rewardAr: string;
  descriptionEn: string;
  tier: StreakBadgeTier;
}

export interface UnlockedStreakBadge {
  target: number;
  rewardEn: string;
  rewardAr: string;
  tier: StreakBadgeTier;
  unlockedAtDate: string; // Local YYYY-MM-DD
  unlockedAtTs: number;
}

export type RewardCategory =
  | 'streak_protection'
  | 'reader_font'
  | 'reader_theme'
  | 'achievement_badge'
  | 'audio_studio'
  | 'exam_tools'
  | 'study_tools';

export type RewardBadgeKind = 'badge' | 'frame';

export type RewardConsumableKey =
  | 'streak_freeze'
  | 'double_points_pass'
  | 'custom_reading_pack'
  | 'extra_quiz_credits';

export interface RewardShopItem {
  id: string;
  category: RewardCategory;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  price: number;
  consumable?: boolean;
  consumableKey?: RewardConsumableKey;
  consumableGrantAmount?: number;
  durationHours?: number;
  maxStack?: number;
  badgeKind?: RewardBadgeKind;
  fontValue?: ArabicFontStyle;
  themeValue?: ReaderTheme;
  previewSampleAr?: string;
}

export interface StreakFreezeUsageNotice {
  dateKey: string;
  missedDateKey: string;
  streakPreserved: number;
}

export interface StreakFreezeState {
  charges: number;
  awarded30DayTargets: number[];
  protectedDates: string[];
  lastUsedNotice: StreakFreezeUsageNotice | null;
}

export type PointEarningActionType =
  | 'word_mastered'
  | 'lesson_completed'
  | 'daily_goal'
  | 'daily_mission'
  | 'streak_milestone'
  | 'quick_study'
  | 'audio_practice'
  | 'pronunciation_challenge'
  | 'exam_completed'
  | 'welcome_gift'
  | 'daily_login_bonus'
  | 'referral_bonus'
  | 'feature_unlock'
  | 'opening_balance'
  | 'admin_grant';

export interface PointEarningEntry {
  id: string;
  type: PointEarningActionType;
  points: number;
  labelAr: string;
  labelEn: string;
  timestamp: number;
}

export interface AdminPointGrantRecord {
  id: string;
  targetUserId: string;
  targetEmail: string;
  grantedById?: string;
  grantedByEmail: string;
  points: number;
  reason?: string;
  balanceType: 'spendable';
  claimedAt?: number | null;
  createdAt: number;
}

export interface RewardsWalletState {
  balance: number;
  totalEarned: number;
  openingBalanceGranted: boolean;
  openingBalanceAmount: number;
  welcomeGiftClaimed?: boolean;
  lastDailyLoginClaimTs?: number;
  lastDailyClaimDate?: string;
  dailyLoginStreakDays?: number;
  referralCode?: string;
  invitedUserIds?: string[];
  claimedReferralBonusUserIds?: string[];
  claimedAdminGrantIds?: string[];
  referredByCode?: string;
  ownedItemIds: string[];
  equippedShopBadgeId: string | null;
  equippedProfileFrameId?: string | null;
  doublePointsExpiresAt?: number;
  customReadingCredits?: number;
  extraQuizCredits?: number;
  rewardedGoalDates: string[];
  rewardedLearnedCardIds: string[];
  rewardedLessonIds: string[];
  rewardedMilestones: number[];
  rewardedMissionKeys?: string[];
  rewardedAudioKeys?: string[];
  rewardedPronounceKeys?: string[];
  rewardedExamKeys?: string[];
  recentEarnings?: PointEarningEntry[];
}

export type FeedbackType = 'suggestion' | 'bug' | 'note';
export type FeedbackStatus = 'new' | 'resolved';

export interface UserFeedbackItem {
  id: string;
  userId?: string | null;
  userName: string;
  userEmail?: string | null;
  userRole?: UserRole | 'visitor';
  type: FeedbackType;
  message: string;
  pageContext: string;
  status: FeedbackStatus;
  createdAt: number;
  updatedAt: number;
}

