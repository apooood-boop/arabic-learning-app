import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type TouchEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  BookOpen,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Crown,
  Feather,
  Highlighter,
  Loader2,
  Lock,
  Minus,
  Moon,
  Pencil,
  Play,
  Plus,
  Radio,
  RotateCcw,
  ScrollText,
  Sparkles,
  Square,
  Sun,
  Type,
  Video,
  Volume2,
  X,
  XCircle,
} from 'lucide-react';
import {
  ArabicFontStyle,
  DetectedArabicPhrase,
  Lesson,
  LessonQuizQuestion,
  NoteContextTag,
  ReaderPreferences,
  ReaderTheme,
  ReadingHistoryItem,
  RewardShopItem,
  TranscriptSegment,
  VocabCard,
} from '../types/arabic';
import {
  getShopItemForFont,
  getShopItemForTheme,
  REWARD_READER_EXTRA_QUIZ_ID,
  REWARDS_SHOP_CATALOG,
} from '../data/rewardsCatalog';
import {
  CURATED_ARABIC_PHRASES,
  extractCuratedPhrasesFromText,
  toDetectedPhrase,
} from '../data/arabicPhrases';
import {
  applySmartPartialTashkeel,
  countArabicWords,
  extractYouTubeVideoId,
  formatTimestamp,
  getArabicFontClass,
  LEVEL_LABELS,
  normalizeArabicWord,
  speakArabic,
  stopArabicSpeech,
  stripTashkeel,
  TextToken,
  tokenizeArabicParagraph,
  unlockArabicAudioContext,
  updateActiveArabicPlaybackRate,
} from '../utils/arabic';
import { extractLessonPhrasesClient, generateLessonQuizClient } from '../utils/geminiClient';
import { ActiveWordSelection } from './WordContextMenu';
import {
  getDefaultSpeechRateForLevel,
  normalizeSpeechRate,
  SPEECH_RATE_MANUAL_STORAGE_KEY,
  SPEECH_RATE_STORAGE_KEY,
  SpeechSpeedControl,
  type SpeechSpeedValue,
} from './SpeechSpeedControl';
import { YouTubePlayer, VideoTimeSyncInfo } from './YouTubePlayer';
import { normalizeReadingTheme } from '../utils/readerTheme';
import { playCorrectSfx, playWrongSfx } from '../utils/uiSounds';
import { AudioWaveform } from './AudioWaveform';

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const ARABIC_INVISIBLE_REGEX = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const ARABIC_PUNCT_REGEX = /[.,،؛:؟!«»"'()[\]{}<>…\-–—_/\\|@#$%^&*+=~`]/g;

function normalizeArabicPhraseText(input: string): string {
  return (input || '')
    .normalize('NFC')
    .replace(ARABIC_INVISIBLE_REGEX, '')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(ARABIC_PUNCT_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeNormalizedArabicPhrase(input: string): string[] {
  const normalized = normalizeArabicPhraseText(input);
  if (!normalized) return [];
  return normalized.split(' ').filter(Boolean);
}

function doesNormalizedPhraseMatchAt(
  sentenceNormalizedWords: string[],
  startIndex: number,
  phraseNormalizedWords: string[]
): boolean {
  if (phraseNormalizedWords.length < 2) return false;
  if (startIndex + phraseNormalizedWords.length > sentenceNormalizedWords.length) return false;

  for (let offset = 0; offset < phraseNormalizedWords.length; offset += 1) {
    const textTok = sentenceNormalizedWords[startIndex + offset];
    const targetTok = phraseNormalizedWords[offset];
    if (textTok === targetTok) continue;
    if (
      offset === 0 &&
      targetTok.length >= 2 &&
      (textTok === `و${targetTok}` ||
        textTok === `ف${targetTok}` ||
        textTok === `ب${targetTok}` ||
        textTok === `ل${targetTok}` ||
        textTok === `ك${targetTok}`)
    ) {
      continue;
    }
    return false;
  }
  return true;
}

function extractUnifiedCuratedPhrases(textAr: string): DetectedArabicPhrase[] {
  const foundMap = new Map<string, DetectedArabicPhrase>();
  const sentences = (textAr || '')
    .split(/[.؟!؛\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sentence of sentences) {
    const tokens = tokenizeNormalizedArabicPhrase(sentence);
    if (tokens.length < 2) continue;

    for (const seed of CURATED_ARABIC_PHRASES) {
      const targetTokens = tokenizeNormalizedArabicPhrase(seed.phraseAr);
      if (targetTokens.length < 2 || targetTokens.length > tokens.length) continue;

      for (let idx = 0; idx <= tokens.length - targetTokens.length; idx += 1) {
        if (doesNormalizedPhraseMatchAt(tokens, idx, targetTokens)) {
          const detected = toDetectedPhrase(seed, 'curated');
          const unifiedKey = normalizeArabicPhraseText(
            detected.phraseAr || detected.diacritizedAr || detected.normalizedKey
          );
          if (unifiedKey && !foundMap.has(unifiedKey)) {
            foundMap.set(unifiedKey, {
              ...detected,
              normalizedKey: unifiedKey,
            });
          }
          break;
        }
      }
    }
  }

  for (const legacy of extractCuratedPhrasesFromText(textAr)) {
    const unifiedKey = normalizeArabicPhraseText(
      legacy.phraseAr || legacy.diacritizedAr || legacy.normalizedKey
    );
    if (unifiedKey && !foundMap.has(unifiedKey)) {
      foundMap.set(unifiedKey, {
        ...legacy,
        normalizedKey: unifiedKey,
      });
    }
  }

  return Array.from(foundMap.values());
}

interface LessonReaderProps {
  lesson: Lesson;
  preferences: ReaderPreferences;
  onUpdatePreferences: (prefs: ReaderPreferences) => void;
  vocabStatusMap: Map<string, VocabCard['status']>;
  activeWordKey: string | null;
  onSelectWord: (selection: ActiveWordSelection) => void;
  onQuickSavePhrase?: (
    phraseAr: string,
    contextSentence: string,
    detectedPhrase?: DetectedArabicPhrase
  ) => boolean;
  onBackToList: () => void;
  onUpdateReadingHistory?: (
    item: Partial<ReadingHistoryItem> & { lessonId: string; timeSpentDeltaMs?: number }
  ) => void;
  notesCount?: number;
  onOpenNotes?: (context?: NoteContextTag) => void;
  canEditLesson?: boolean;
  onEditLesson?: (lesson: Lesson) => void;
  unlockedFonts?: ArabicFontStyle[];
  unlockedThemes?: ReaderTheme[];
  ownedRewardIds?: string[];
  rewardBalance?: number;
  onUnlockFeatureInPlace?: (itemId: string) => {
    ok: boolean;
    missingPoints?: number;
    item?: RewardShopItem;
    message?: string;
  };
  onOpenDailyMissions?: () => void;
  onOpenRewardsShop?: () => void;
  extraQuizCredits?: number;
  onConsumeExtraQuizCredit?: () => boolean;
}

interface ReaderThemeStyles {
  article: string;
  banner: string;
  titleAr: string;
  titleEn: string;
  description: string;
  toolbar: string;
  toolbarBtn: string;
  toolbarBtnActive: string;
  toolbarGroup: string;
  toolbarGroupIdle: string;
  toolbarGroupActive: string;
  fontSizeText: string;
  fontSizeBtn: string;
  canvasEmpty: string;
  hintText: string;
  videoSyncBadge: string;
  legendReviewText: string;
  legendReviewDot: string;
  legendLearnedText: string;
  legendLearnedDot: string;
  prose: string;
  videoSegActive: string;
  videoSegIdle: string;
  videoSegBtnActive: string;
  videoSegBtnIdle: string;
  activeSentence: string;
  wordHover: string;
  wordKaraoke: string;
  wordSelected: string;
  wordVideoSpoken: string;
  wordLearned: string;
  wordReview: string;
  completionBar: string;
  completedBadge: string;
  completedSub: string;
  quizSection: string;
  quizIconBox: string;
  quizHeadingEn: string;
  quizHeadingAr: string;
  quizCard: string;
  quizQuestionNum: string;
  quizCorrectText: string;
  quizQuestionAr: string;
  quizQuestionEn: string;
  quizOptionIdle: string;
  quizOptionCorrect: string;
  quizOptionWrong: string;
  quizOptionDim: string;
  quizExplanation: string;
  quizExplanationBold: string;
  quizSummaryTitle: string;
}

const READER_THEME_PALETTES: Record<ReaderTheme, ReaderThemeStyles> = {
  light: {
    article: 'border-[#DCE5D3] bg-white',
    banner: 'border-[#DCE5D3] bg-gradient-to-br from-white via-[#FAFBF8] to-[#EEF2E9]/70',
    titleAr: 'text-[#2D3B22]',
    titleEn: 'text-[#1F2718]',
    description: 'text-[#5A6552]',
    toolbar: 'border-[#DCE5D3] bg-[#EEF2E9]/70',
    toolbarBtn: 'border-[#DCE5D3] bg-white text-[#1F2718] hover:bg-[#FBF3DC]/70 hover:border-[#D4A338]',
    toolbarBtnActive: 'bg-[#2D3B22] text-[#E8B948] shadow-xs ring-4 ring-[#DCE5D3]',
    toolbarGroup: 'border-[#DCE5D3] bg-white',
    toolbarGroupIdle: 'text-[#5A6552] hover:text-[#1F2718]',
    toolbarGroupActive: 'bg-[#2D3B22] text-white',
    fontSizeText: 'text-[#1F2718]',
    fontSizeBtn: 'text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718]',
    canvasEmpty: 'border-[#DCE5D3] bg-[#EEF2E9]/70 text-[#5A6552]',
    hintText: 'text-[#5A6552]',
    videoSyncBadge: 'border-[#DCE5D3] bg-[#EEF2E9] text-[#2D3B22]',
    legendReviewText: 'text-[#9A6F14]',
    legendReviewDot: 'bg-[#D4A338]',
    legendLearnedText: 'text-[#2D3B22]',
    legendLearnedDot: 'bg-[#2D3B22]',
    prose: 'text-[#1F2718]',
    videoSegActive:
      'border-r-4 border-[#D4A338] bg-gradient-to-l from-[#FBF3DC]/75 via-[#FAFBF8] to-[#EEF2E9]/75 px-4 py-3.5 shadow-2xs ring-1 ring-[#D4A338]/40',
    videoSegIdle:
      'border-r-2 border-[#DCE5D3] px-4 py-2 hover:border-[#3E522D]/50 hover:bg-[#FAFBF8]',
    videoSegBtnActive: 'bg-[#2D3B22] text-[#E8B948] shadow-2xs',
    videoSegBtnIdle:
      'border border-[#DCE5D3] bg-[#EEF2E9] text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC] hover:text-[#9A6F14]',
    activeSentence: 'bg-[#FBF3DC]/80 ring-1 ring-[#D4A338]/60 px-2 py-0.5',
    wordHover: 'hover:bg-[#FBF3DC]/90 hover:text-[#2D3B22]',
    wordKaraoke: 'bg-[#D4A338] text-[#1F2718] shadow-sm ring-2 ring-[#E8B948] scale-[1.03]',
    wordSelected: 'bg-[#2D3B22] text-[#E8B948] ring-2 ring-[#D4A338]/60',
    wordVideoSpoken: 'bg-[#EEF2E9] text-[#2D3B22] hover:bg-[#FBF3DC]/90 hover:text-[#9A6F14]',
    wordLearned:
      'bg-[#EEF2E9]/90 text-[#2D3B22] underline decoration-[#2D3B22]/50 decoration-dotted underline-offset-[10px] hover:bg-[#DCE5D3]/80',
    wordReview:
      'bg-[#FBF3DC]/90 text-[#9A6F14] underline decoration-[#D4A338]/80 decoration-dotted underline-offset-[10px] hover:bg-[#FBF3DC]',
    completionBar: 'border-[#EEF2E9]',
    completedBadge: 'border-[#DCE5D3] bg-[#EEF2E9] text-[#2D3B22]',
    completedSub: 'text-[#5A6552]',
    quizSection: 'border-[#DCE5D3] bg-gradient-to-br from-[#EEF2E9]/70 via-[#FAFBF8] to-[#FBF3DC]/40',
    quizIconBox: 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8D7A7]/60',
    quizHeadingEn: 'text-[#1F2718]',
    quizHeadingAr: 'text-[#2D3B22]',
    quizCard: 'border-[#DCE5D3] bg-white',
    quizQuestionNum: 'text-[#9A6F14]',
    quizCorrectText: 'text-[#2D3B22]',
    quizQuestionAr: 'text-[#1F2718]',
    quizQuestionEn: 'text-[#3F4A37]',
    quizOptionIdle: 'border-[#DCE5D3] bg-[#FAFBF8] text-[#1F2718] hover:border-[#D4A338] hover:bg-white',
    quizOptionCorrect: 'border-[#2D3B22] bg-[#EEF2E9] text-[#2D3B22] font-semibold',
    quizOptionWrong: 'border-[#C2410C] bg-[#FEF2E8] text-[#9A3412]',
    quizOptionDim: 'border-[#DCE5D3] bg-white text-[#6B7861] opacity-75',
    quizExplanation: 'bg-[#FAFBF8] border-[#DCE5D3] text-[#3F4A37]',
    quizExplanationBold: 'text-[#1F2718]',
    quizSummaryTitle: 'text-[#2D3B22]',
  },
  sepia: {
    article: 'border-[#DFCFAF] bg-[#FBF4E4]',
    banner: 'border-[#DFCFAF] bg-gradient-to-br from-[#FDF8EC] via-[#F7EED8] to-[#EFE2C4]/80',
    titleAr: 'text-[#4A3219]',
    titleEn: 'text-[#2F2114]',
    description: 'text-[#6B543D]',
    toolbar: 'border-[#DFCFAF] bg-[#F2E6CB]/90',
    toolbarBtn: 'border-[#D9C7A3] bg-[#FDF8EC] text-[#3B2A1A] hover:bg-[#F3DFB6] hover:border-[#C58E2B]',
    toolbarBtnActive: 'bg-[#5A3E24] text-[#FDE68A] shadow-xs ring-4 ring-[#E5D3AE]',
    toolbarGroup: 'border-[#D9C7A3] bg-[#FDF8EC]',
    toolbarGroupIdle: 'text-[#6B543D] hover:text-[#2F2114]',
    toolbarGroupActive: 'bg-[#5A3E24] text-[#FDF8EC]',
    fontSizeText: 'text-[#2F2114]',
    fontSizeBtn: 'text-[#6B543D] hover:bg-[#EFE2C4] hover:text-[#2F2114]',
    canvasEmpty: 'border-[#DFCFAF] bg-[#F3E7CC]/80 text-[#6B543D]',
    hintText: 'text-[#6B543D]',
    videoSyncBadge: 'border-[#D9C7A3] bg-[#F2E5C8] text-[#4A3219]',
    legendReviewText: 'text-[#92400E]',
    legendReviewDot: 'bg-[#C58E2B]',
    legendLearnedText: 'text-[#3F5329]',
    legendLearnedDot: 'bg-[#3F5329]',
    prose: 'text-[#2F2114]',
    videoSegActive:
      'border-r-4 border-[#C58E2B] bg-gradient-to-l from-[#F3DEB3]/85 via-[#FDF8EC] to-[#EFE3C5]/80 px-4 py-3.5 shadow-2xs ring-1 ring-[#C58E2B]/45',
    videoSegIdle:
      'border-r-2 border-[#DFCFAF] px-4 py-2 hover:border-[#7B5934]/60 hover:bg-[#FDF8EC]/70',
    videoSegBtnActive: 'bg-[#5A3E24] text-[#FDE68A] shadow-2xs',
    videoSegBtnIdle:
      'border border-[#D9C7A3] bg-[#F2E6CB] text-[#4A3219] hover:border-[#C58E2B] hover:bg-[#F7E5BE]',
    activeSentence: 'bg-[#F3DFB6]/90 ring-1 ring-[#C58E2B]/65 px-2 py-0.5',
    wordHover: 'hover:bg-[#EED9AE]/90 hover:text-[#2F2114]',
    wordKaraoke: 'bg-[#D49A2A] text-[#1F150B] shadow-sm ring-2 ring-[#E8B948] scale-[1.03]',
    wordSelected: 'bg-[#5A3E24] text-[#FDE68A] ring-2 ring-[#C58E2B]/75',
    wordVideoSpoken: 'bg-[#EBE0C4] text-[#3B2A1A] hover:bg-[#F3DFB6] hover:text-[#92400E]',
    wordLearned:
      'bg-[#EAE5C9]/90 text-[#2E3F1E] underline decoration-[#3F5329]/55 decoration-dotted underline-offset-[10px] hover:bg-[#DFD9B8]',
    wordReview:
      'bg-[#F5E0B0]/95 text-[#854D0E] underline decoration-[#B45309]/80 decoration-dotted underline-offset-[10px] hover:bg-[#F1D596]',
    completionBar: 'border-[#E6D6B5]',
    completedBadge: 'border-[#D9C7A3] bg-[#F2E6CB] text-[#4A3219]',
    completedSub: 'text-[#6B543D]',
    quizSection: 'border-[#DFCFAF] bg-gradient-to-br from-[#F3E7CD]/85 via-[#FBF4E4] to-[#EFE0BC]/60',
    quizIconBox: 'bg-[#F4DFB1] text-[#92400E] border-[#DFC48C]',
    quizHeadingEn: 'text-[#2F2114]',
    quizHeadingAr: 'text-[#4A3219]',
    quizCard: 'border-[#DFCFAF] bg-[#FDF8EC]',
    quizQuestionNum: 'text-[#92400E]',
    quizCorrectText: 'text-[#3F5329]',
    quizQuestionAr: 'text-[#2F2114]',
    quizQuestionEn: 'text-[#4A3219]',
    quizOptionIdle: 'border-[#DFCFAF] bg-[#FBF4E4] text-[#2F2114] hover:border-[#C58E2B] hover:bg-[#FDF8EC]',
    quizOptionCorrect: 'border-[#3F5329] bg-[#E8E7CD] text-[#2E3F1E] font-semibold',
    quizOptionWrong: 'border-[#C2410C] bg-[#FCE8DF] text-[#9A3412]',
    quizOptionDim: 'border-[#E6D6B5] bg-[#FDF8EC] text-[#7D664D] opacity-75',
    quizExplanation: 'bg-[#FBF4E4] border-[#DFCFAF] text-[#4A3219]',
    quizExplanationBold: 'text-[#2F2114]',
    quizSummaryTitle: 'text-[#4A3219]',
  },
  dark: {
    article: 'border-[#2E3C23] bg-[#161D12]',
    banner: 'border-[#2E3C23] bg-gradient-to-br from-[#1C2517] via-[#161D12] to-[#212C1A]',
    titleAr: 'text-[#FACC15]',
    titleEn: 'text-[#F3F6EE]',
    description: 'text-[#B8C4AE]',
    toolbar: 'border-[#2E3C23] bg-[#1E2719]',
    toolbarBtn: 'border-[#38492D] bg-[#25301F] text-[#E6ECE0] hover:bg-[#2F3E27] hover:border-[#D4A338]',
    toolbarBtnActive: 'bg-[#FACC15] text-[#182012] shadow-xs ring-4 ring-[#FACC15]/25',
    toolbarGroup: 'border-[#38492D] bg-[#25301F]',
    toolbarGroupIdle: 'text-[#B8C4AE] hover:text-white',
    toolbarGroupActive: 'bg-[#FACC15] text-[#182012]',
    fontSizeText: 'text-[#F3F6EE]',
    fontSizeBtn: 'text-[#B8C4AE] hover:bg-[#324129] hover:text-white',
    canvasEmpty: 'border-[#2E3C23] bg-[#1E2719] text-[#B8C4AE]',
    hintText: 'text-[#A6B39B]',
    videoSyncBadge: 'border-[#38492D] bg-[#24301D] text-[#FACC15]',
    legendReviewText: 'text-[#FCD34D]',
    legendReviewDot: 'bg-[#F59E0B]',
    legendLearnedText: 'text-[#B7D69C]',
    legendLearnedDot: 'bg-[#84A96C]',
    prose: 'text-[#ECEFE6]',
    videoSegActive:
      'border-r-4 border-[#FACC15] bg-gradient-to-l from-[#332B15]/80 via-[#1E2719] to-[#24301D]/85 px-4 py-3.5 shadow-2xs ring-1 ring-[#FACC15]/40',
    videoSegIdle:
      'border-r-2 border-[#2E3C23] px-4 py-2 hover:border-[#4D633C] hover:bg-[#1C2517]',
    videoSegBtnActive: 'bg-[#FACC15] text-[#182012] shadow-2xs',
    videoSegBtnIdle:
      'border border-[#38492D] bg-[#24301D] text-[#E6ECE0] hover:border-[#FACC15] hover:bg-[#2E3D25] hover:text-[#FACC15]',
    activeSentence: 'bg-[#26321E] ring-1 ring-[#D4A338]/70 px-2 py-0.5',
    wordHover: 'hover:bg-[#2B3923] hover:text-[#FEF08A]',
    wordKaraoke: 'bg-[#FACC15] text-[#182012] shadow-sm ring-2 ring-[#FEF08A] scale-[1.03]',
    wordSelected: 'bg-[#3B4D2B] text-[#FEF08A] ring-2 ring-[#FACC15]/85',
    wordVideoSpoken: 'bg-[#24321D] text-[#DCE5D3] hover:bg-[#2F3F26] hover:text-[#FACC15]',
    wordLearned:
      'bg-[#23321C] text-[#CFE2B8] underline decoration-[#84A96C]/70 decoration-dotted underline-offset-[10px] hover:bg-[#2C3F23]',
    wordReview:
      'bg-[#3A2D14] text-[#FDE68A] underline decoration-[#F59E0B]/80 decoration-dotted underline-offset-[10px] hover:bg-[#493818]',
    completionBar: 'border-[#2E3C23]',
    completedBadge: 'border-[#38492D] bg-[#24321D] text-[#CFE2B8]',
    completedSub: 'text-[#A6B39B]',
    quizSection: 'border-[#2E3C23] bg-gradient-to-br from-[#1B2416] via-[#161D12] to-[#222B1B]',
    quizIconBox: 'bg-[#3A2D14] text-[#FACC15] border-[#D4A338]/40',
    quizHeadingEn: 'text-[#F3F6EE]',
    quizHeadingAr: 'text-[#FACC15]',
    quizCard: 'border-[#334329] bg-[#1E2719]',
    quizQuestionNum: 'text-[#FACC15]',
    quizCorrectText: 'text-[#B7D69C]',
    quizQuestionAr: 'text-[#F3F6EE]',
    quizQuestionEn: 'text-[#DCE5D3]',
    quizOptionIdle: 'border-[#38492D] bg-[#25301F] text-[#ECEFE6] hover:border-[#FACC15] hover:bg-[#2D3B25]',
    quizOptionCorrect: 'border-[#84A96C] bg-[#23351C] text-[#D9F2C2] font-semibold',
    quizOptionWrong: 'border-[#EA580C] bg-[#3E1F16] text-[#FED7AA]',
    quizOptionDim: 'border-[#2E3C23] bg-[#1A2215] text-[#8E9B84] opacity-75',
    quizExplanation: 'bg-[#171F13] border-[#334329] text-[#DCE5D3]',
    quizExplanationBold: 'text-[#FACC15]',
    quizSummaryTitle: 'text-[#FACC15]',
  },
  olive: {
    article: 'border-[#4A5E37] bg-[#1F2A17]',
    banner: 'border-[#4A5E37] bg-gradient-to-br from-[#28361E] via-[#202C18] to-[#1A2413]',
    titleAr: 'text-[#FACC15]',
    titleEn: 'text-[#FAFBF8]',
    description: 'text-[#D4DEC9]',
    toolbar: 'border-[#435632] bg-[#25331B]',
    toolbarBtn: 'border-[#50663C] bg-[#2C3C20] text-[#FAFBF8] hover:bg-[#364A28] hover:border-[#E8B948]',
    toolbarBtnActive: 'bg-[#E8B948] text-[#1A2413] shadow-xs ring-4 ring-[#E8B948]/25',
    toolbarGroup: 'border-[#50663C] bg-[#2C3C20]',
    toolbarGroupIdle: 'text-[#D4DEC9] hover:text-white',
    toolbarGroupActive: 'bg-[#E8B948] text-[#1A2413]',
    fontSizeText: 'text-[#FAFBF8]',
    fontSizeBtn: 'text-[#D4DEC9] hover:bg-[#3A4E2A] hover:text-white',
    canvasEmpty: 'border-[#4A5E37] bg-[#25331B] text-[#D4DEC9]',
    hintText: 'text-[#C4D1B7]',
    videoSyncBadge: 'border-[#50663C] bg-[#2C3C20] text-[#FACC15]',
    legendReviewText: 'text-[#FDE047]',
    legendReviewDot: 'bg-[#E8B948]',
    legendLearnedText: 'text-[#CBE4B1]',
    legendLearnedDot: 'bg-[#94B876]',
    prose: 'text-[#F6F8F2]',
    videoSegActive:
      'border-r-4 border-[#E8B948] bg-gradient-to-l from-[#3D3518]/80 via-[#25331B] to-[#2C3C20]/90 px-4 py-3.5 shadow-2xs ring-1 ring-[#E8B948]/45',
    videoSegIdle:
      'border-r-2 border-[#435632] px-4 py-2 hover:border-[#6A8350] hover:bg-[#23301A]',
    videoSegBtnActive: 'bg-[#E8B948] text-[#1A2413] shadow-2xs',
    videoSegBtnIdle:
      'border border-[#50663C] bg-[#2C3C20] text-[#FAFBF8] hover:border-[#E8B948] hover:bg-[#384C29] hover:text-[#FACC15]',
    activeSentence: 'bg-[#314124] ring-1 ring-[#E8B948]/75 px-2 py-0.5',
    wordHover: 'hover:bg-[#364827] hover:text-[#FEF08A]',
    wordKaraoke: 'bg-[#FACC15] text-[#1A2413] shadow-sm ring-2 ring-[#FEF08A] scale-[1.03]',
    wordSelected: 'bg-[#465C33] text-[#FEF08A] ring-2 ring-[#E8B948]/85',
    wordVideoSpoken: 'bg-[#2E3F22] text-[#DCE5D3] hover:bg-[#394D2B] hover:text-[#FACC15]',
    wordLearned:
      'bg-[#2C4020] text-[#D9ECC5] underline decoration-[#94B876]/75 decoration-dotted underline-offset-[10px] hover:bg-[#374F28]',
    wordReview:
      'bg-[#413414] text-[#FDE68A] underline decoration-[#E8B948]/85 decoration-dotted underline-offset-[10px] hover:bg-[#504019]',
    completionBar: 'border-[#435632]',
    completedBadge: 'border-[#50663C] bg-[#2C3C20] text-[#D9ECC5]',
    completedSub: 'text-[#C4D1B7]',
    quizSection: 'border-[#4A5E37] bg-gradient-to-br from-[#25331B] via-[#1F2A17] to-[#2B3B20]',
    quizIconBox: 'bg-[#413414] text-[#FACC15] border-[#E8B948]/45',
    quizHeadingEn: 'text-[#FAFBF8]',
    quizHeadingAr: 'text-[#FACC15]',
    quizCard: 'border-[#4A5E37] bg-[#25331B]',
    quizQuestionNum: 'text-[#FACC15]',
    quizCorrectText: 'text-[#CBE4B1]',
    quizQuestionAr: 'text-[#FAFBF8]',
    quizQuestionEn: 'text-[#DCE5D3]',
    quizOptionIdle: 'border-[#50663C] bg-[#2C3C20] text-[#F6F8F2] hover:border-[#E8B948] hover:bg-[#364A28]',
    quizOptionCorrect: 'border-[#94B876] bg-[#2C4020] text-[#E2F4CF] font-semibold',
    quizOptionWrong: 'border-[#EA580C] bg-[#442317] text-[#FED7AA]',
    quizOptionDim: 'border-[#435632] bg-[#212D19] text-[#9EAD90] opacity-75',
    quizExplanation: 'bg-[#1B2514] border-[#4A5E37] text-[#DCE5D3]',
    quizExplanationBold: 'text-[#FACC15]',
    quizSummaryTitle: 'text-[#FACC15]',
  },
  andalusian: {
    article: 'border-[#D9C28B] bg-[#FBF5E4]',
    banner: 'border-[#D9C28B] bg-gradient-to-br from-[#FDF9EE] via-[#F7EDD4] to-[#EFE0BC]/80',
    titleAr: 'text-[#5C3D0E]',
    titleEn: 'text-[#2D2412]',
    description: 'text-[#6D5A36]',
    toolbar: 'border-[#D9C28B] bg-[#F4E9CC]/90',
    toolbarBtn: 'border-[#D4BA7E] bg-[#FDF9EE] text-[#3B2E16] hover:bg-[#F5E4B8] hover:border-[#B47B1B]',
    toolbarBtnActive: 'bg-[#5C3D0E] text-[#FDE68A] shadow-xs ring-4 ring-[#E5CFA0]',
    toolbarGroup: 'border-[#D4BA7E] bg-[#FDF9EE]',
    toolbarGroupIdle: 'text-[#6D5A36] hover:text-[#2D2412]',
    toolbarGroupActive: 'bg-[#5C3D0E] text-[#FDF9EE]',
    fontSizeText: 'text-[#2D2412]',
    fontSizeBtn: 'text-[#6D5A36] hover:bg-[#EFE0BC] hover:text-[#2D2412]',
    canvasEmpty: 'border-[#D9C28B] bg-[#F4E9CC]/80 text-[#6D5A36]',
    hintText: 'text-[#6D5A36]',
    videoSyncBadge: 'border-[#D4BA7E] bg-[#F3E5C3] text-[#5C3D0E]',
    legendReviewText: 'text-[#9A5B0A]',
    legendReviewDot: 'bg-[#C48216]',
    legendLearnedText: 'text-[#3A5224]',
    legendLearnedDot: 'bg-[#3A5224]',
    prose: 'text-[#282214]',
    videoSegActive:
      'border-r-4 border-[#B47B1B] bg-gradient-to-l from-[#F5E0AC]/85 via-[#FDF9EE] to-[#EFE0BC]/85 px-4 py-3.5 shadow-2xs ring-1 ring-[#B47B1B]/45',
    videoSegIdle:
      'border-r-2 border-[#D9C28B] px-4 py-2 hover:border-[#8C6423]/60 hover:bg-[#FDF9EE]/70',
    videoSegBtnActive: 'bg-[#5C3D0E] text-[#FDE68A] shadow-2xs',
    videoSegBtnIdle:
      'border border-[#D4BA7E] bg-[#F3E5C3] text-[#5C3D0E] hover:border-[#B47B1B] hover:bg-[#F7E5B9]',
    activeSentence: 'bg-[#F5E2B3]/90 ring-1 ring-[#B47B1B]/65 px-2 py-0.5',
    wordHover: 'hover:bg-[#F1D9A0]/90 hover:text-[#282214]',
    wordKaraoke: 'bg-[#C48216] text-[#FFFDF7] shadow-sm ring-2 ring-[#E8B948] scale-[1.03]',
    wordSelected: 'bg-[#5C3D0E] text-[#FDE68A] ring-2 ring-[#B47B1B]/80',
    wordVideoSpoken: 'bg-[#ECE0BE] text-[#3B2E16] hover:bg-[#F5E2B3] hover:text-[#9A5B0A]',
    wordLearned:
      'bg-[#E7E5C4]/90 text-[#2E421B] underline decoration-[#3A5224]/55 decoration-dotted underline-offset-[10px] hover:bg-[#DBD8B2]',
    wordReview:
      'bg-[#F7E0A3]/95 text-[#854D0E] underline decoration-[#B45309]/80 decoration-dotted underline-offset-[10px] hover:bg-[#F2D384]',
    completionBar: 'border-[#E5CFA0]',
    completedBadge: 'border-[#D4BA7E] bg-[#F3E5C3] text-[#5C3D0E]',
    completedSub: 'text-[#6D5A36]',
    quizSection: 'border-[#D9C28B] bg-gradient-to-br from-[#F4E8CA]/90 via-[#FBF5E4] to-[#EEDEB8]/70',
    quizIconBox: 'bg-[#F5DFAA] text-[#854D0E] border-[#DFC07D]',
    quizHeadingEn: 'text-[#2D2412]',
    quizHeadingAr: 'text-[#5C3D0E]',
    quizCard: 'border-[#D9C28B] bg-[#FDF9EE]',
    quizQuestionNum: 'text-[#854D0E]',
    quizCorrectText: 'text-[#3A5224]',
    quizQuestionAr: 'text-[#282214]',
    quizQuestionEn: 'text-[#4D3B19]',
    quizOptionIdle: 'border-[#D9C28B] bg-[#FBF5E4] text-[#282214] hover:border-[#B47B1B] hover:bg-[#FDF9EE]',
    quizOptionCorrect: 'border-[#3A5224] bg-[#E6E8C7] text-[#2B3E1A] font-semibold',
    quizOptionWrong: 'border-[#C2410C] bg-[#FCE8DF] text-[#9A3412]',
    quizOptionDim: 'border-[#E5CFA0] bg-[#FDF9EE] text-[#7D664D] opacity-75',
    quizExplanation: 'bg-[#FBF5E4] border-[#D9C28B] text-[#4D3B19]',
    quizExplanationBold: 'text-[#2D2412]',
    quizSummaryTitle: 'text-[#5C3D0E]',
  },
  midnight_gold: {
    article: 'border-[#3B331E] bg-[#0F131B]',
    banner: 'border-[#3B331E] bg-gradient-to-br from-[#161B26] via-[#0F131B] to-[#1D1B14]',
    titleAr: 'text-[#FDE047]',
    titleEn: 'text-[#F8F5EC]',
    description: 'text-[#C9C2B2]',
    toolbar: 'border-[#3B331E] bg-[#151A24]',
    toolbarBtn: 'border-[#4A4024] bg-[#1C222F] text-[#F3EFE4] hover:bg-[#252C3B] hover:border-[#FACC15]',
    toolbarBtnActive: 'bg-[#FACC15] text-[#11151E] shadow-xs ring-4 ring-[#FACC15]/25',
    toolbarGroup: 'border-[#4A4024] bg-[#1C222F]',
    toolbarGroupIdle: 'text-[#C9C2B2] hover:text-[#FEF08A]',
    toolbarGroupActive: 'bg-[#FACC15] text-[#11151E]',
    fontSizeText: 'text-[#F8F5EC]',
    fontSizeBtn: 'text-[#C9C2B2] hover:bg-[#262E3E] hover:text-[#FEF08A]',
    canvasEmpty: 'border-[#3B331E] bg-[#151A24] text-[#C9C2B2]',
    hintText: 'text-[#B8B09E]',
    videoSyncBadge: 'border-[#4A4024] bg-[#1C222F] text-[#FDE047]',
    legendReviewText: 'text-[#FCD34D]',
    legendReviewDot: 'bg-[#FACC15]',
    legendLearnedText: 'text-[#CBE4B1]',
    legendLearnedDot: 'bg-[#84A96C]',
    prose: 'text-[#F4EFE4]',
    videoSegActive:
      'border-r-4 border-[#FACC15] bg-gradient-to-l from-[#322912]/80 via-[#151A24] to-[#1D2432]/90 px-4 py-3.5 shadow-2xs ring-1 ring-[#FACC15]/45',
    videoSegIdle:
      'border-r-2 border-[#2D3342] px-4 py-2 hover:border-[#78652B] hover:bg-[#141923]',
    videoSegBtnActive: 'bg-[#FACC15] text-[#11151E] shadow-2xs',
    videoSegBtnIdle:
      'border border-[#4A4024] bg-[#1C222F] text-[#F4EFE4] hover:border-[#FACC15] hover:bg-[#262E3F] hover:text-[#FACC15]',
    activeSentence: 'bg-[#222836] ring-1 ring-[#FACC15]/70 px-2 py-0.5',
    wordHover: 'hover:bg-[#262C3B] hover:text-[#FEF08A]',
    wordKaraoke: 'bg-[#FACC15] text-[#11151E] shadow-sm ring-2 ring-[#FEF08A] scale-[1.03]',
    wordSelected: 'bg-[#3A3016] text-[#FEF08A] ring-2 ring-[#FACC15]/85',
    wordVideoSpoken: 'bg-[#1D2330] text-[#E6E0D0] hover:bg-[#283042] hover:text-[#FACC15]',
    wordLearned:
      'bg-[#1D2A1E] text-[#D7E9C4] underline decoration-[#84A96C]/70 decoration-dotted underline-offset-[10px] hover:bg-[#253626]',
    wordReview:
      'bg-[#352A11] text-[#FDE68A] underline decoration-[#FACC15]/80 decoration-dotted underline-offset-[10px] hover:bg-[#443515]',
    completionBar: 'border-[#2D3342]',
    completedBadge: 'border-[#4A4024] bg-[#1C222F] text-[#FDE68A]',
    completedSub: 'text-[#B8B09E]',
    quizSection: 'border-[#3B331E] bg-gradient-to-br from-[#141923] via-[#0F131B] to-[#1B1912]',
    quizIconBox: 'bg-[#352A11] text-[#FACC15] border-[#D4A338]/45',
    quizHeadingEn: 'text-[#F8F5EC]',
    quizHeadingAr: 'text-[#FDE047]',
    quizCard: 'border-[#3B331E] bg-[#151A24]',
    quizQuestionNum: 'text-[#FACC15]',
    quizCorrectText: 'text-[#CBE4B1]',
    quizQuestionAr: 'text-[#F8F5EC]',
    quizQuestionEn: 'text-[#E3DDD0]',
    quizOptionIdle: 'border-[#353B4B] bg-[#1C222F] text-[#F4EFE4] hover:border-[#FACC15] hover:bg-[#252C3B]',
    quizOptionCorrect: 'border-[#84A96C] bg-[#1F311D] text-[#DCF2C6] font-semibold',
    quizOptionWrong: 'border-[#EA580C] bg-[#3E1F16] text-[#FED7AA]',
    quizOptionDim: 'border-[#2B3140] bg-[#131822] text-[#8E939E] opacity-75',
    quizExplanation: 'bg-[#10141D] border-[#353B4B] text-[#E3DDD0]',
    quizExplanationBold: 'text-[#FACC15]',
    quizSummaryTitle: 'text-[#FDE047]',
  },
};

interface SentenceWordRange {
  wordIndex: number;
  startChar: number;
  endChar: number;
  charLength: number;
}

interface ParsedSentence {
  sentenceIndex: number;
  rawText: string;
  spokenText: string;
  tokens: Array<TextToken & { spokenWordIndex: number | null }>;
  wordRanges: SentenceWordRange[];
}

interface ParsedParagraph {
  paragraphIndex: number;
  rawText: string;
  sentences: ParsedSentence[];
}

function splitParagraphIntoSentences(paragraph: string): string[] {
  const matches = paragraph.match(/[^.؟!؛]+(?:[.؟!؛]+|$)/g);
  if (!matches) return [paragraph];
  return matches.map((s) => s.trim()).filter((s) => s.length > 0);
}

function buildLessonStructure(paragraphs: string[]): {
  parsedParagraphs: ParsedParagraph[];
  allSentences: ParsedSentence[];
} {
  const allSentences: ParsedSentence[] = [];
  const parsedParagraphs: ParsedParagraph[] = paragraphs.map((paragraph, pIndex) => {
    const rawSentences = splitParagraphIntoSentences(paragraph);
    const sentences: ParsedSentence[] = rawSentences.map((sentenceText) => {
      const sentenceIndex = allSentences.length;
      const baseTokens = tokenizeArabicParagraph(sentenceText, pIndex * 100 + sentenceIndex);

      let spokenCursor = 0;
      const spokenPieces: string[] = [];
      const wordRanges: SentenceWordRange[] = [];

      const tokens = baseTokens.map((tok) => {
        if (tok.isArabicWord) {
          const wordIndex = wordRanges.length;
          const cleanWord = tok.core;
          const ttsWord = stripTashkeel(cleanWord);
          const startChar = spokenCursor;
          const endChar = startChar + ttsWord.length;
          wordRanges.push({
            wordIndex,
            startChar,
            endChar,
            charLength: Math.max(2, ttsWord.length),
          });
          spokenPieces.push(cleanWord);
          spokenCursor = endChar + 1;
          return { ...tok, spokenWordIndex: wordIndex };
        }
        return { ...tok, spokenWordIndex: null };
      });

      const parsed: ParsedSentence = {
        sentenceIndex,
        rawText: sentenceText,
        spokenText: spokenPieces.length > 0 ? spokenPieces.join(' ') : sentenceText,
        tokens,
        wordRanges,
      };
      allSentences.push(parsed);
      return parsed;
    });

    return {
      paragraphIndex: pIndex,
      rawText: paragraph,
      sentences,
    };
  });

  return { parsedParagraphs, allSentences };
}

export function LessonReader({
  lesson,
  preferences,
  onUpdatePreferences,
  vocabStatusMap,
  activeWordKey,
  onSelectWord,
  onQuickSavePhrase,
  onBackToList,
  onUpdateReadingHistory,
  notesCount: _notesCount = 0,
  onOpenNotes: _onOpenNotes,
  canEditLesson = false,
  onEditLesson,
  unlockedFonts,
  unlockedThemes,
  ownedRewardIds = [],
  onUnlockFeatureInPlace,
  onOpenDailyMissions,
  onOpenRewardsShop,
  extraQuizCredits = 0,
  onConsumeExtraQuizCredit,
}: LessonReaderProps) {
  const activeReadingTheme = normalizeReadingTheme(preferences.readingTheme);
  const themeStyles = READER_THEME_PALETTES[activeReadingTheme];
  const [showVideo, setShowVideo] = useState(Boolean(lesson.youtubeUrl));

  // Karaoke synchronized audio state
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isLoadingSpeech, setIsLoadingSpeech] = useState(false);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number | null>(null);
  const [activeWordIdx, setActiveWordIdx] = useState<number | null>(null);
  const [hasListenedAudio, setHasListenedAudio] = useState(false);

  // Interacted words tracker for reading history progress
  const [interactedWordKeys, setInteractedWordKeys] = useState<Set<string>>(new Set());

  // AI Comprehension Quiz state
  const [quizQuestions, setQuizQuestions] = useState<LessonQuizQuestion[] | null>(null);
  const [quizSource, setQuizSource] = useState<'gemini' | 'fallback' | null>(null);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [quizAttempt, setQuizAttempt] = useState(0);
  const [quizUnlockNotice, setQuizUnlockNotice] = useState<{
    ok: boolean;
    text: string;
    missingPoints?: number;
  } | null>(null);
  const [toolbarUnlockNotice, setToolbarUnlockNotice] = useState<{
    ok: boolean;
    text: string;
    missingPoints?: number;
  } | null>(null);
  const askedQuizQuestionsRef = useRef<string[]>([]);

  const hasExtraQuizUnlocked = ownedRewardIds.includes(REWARD_READER_EXTRA_QUIZ_ID);
  const extraQuizPrice =
    REWARDS_SHOP_CATALOG.find((item) => item.id === REWARD_READER_EXTRA_QUIZ_ID)?.price ?? 25;

  // Subtle reading completion celebration (>25 words)
  const [isLessonCompleted, setIsLessonCompleted] = useState(false);
  const [lessonConfettiBurst, setLessonConfettiBurst] = useState<{ key: number } | null>(null);
  const hasCelebratedLessonRef = useRef(false);
  const confettiSeqRef = useRef(0);
  const confettiTimerRef = useRef<number | null>(null);

  // Video timeline synchronization state
  const [videoSync, setVideoSync] = useState<VideoTimeSyncInfo>({
    currentTime: 0,
    duration: lesson.videoDurationSeconds || 240,
    isPlaying: false,
    playerState: 'unstarted',
    wasSeek: false,
  });
  const [autoScrollSync, setAutoScrollSync] = useState(true);
  const [seekRequest, setSeekRequest] = useState<{ seconds: number; nonce: number } | null>(null);

  const playbackSessionRef = useRef(0);
  const fallbackTimerRef = useRef<number | null>(null);
  const lastBoundaryAtRef = useRef<number>(0);
  const segmentRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const lastScrolledSegRef = useRef<number | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const toolbarMenusRef = useRef<HTMLDivElement>(null);
  const proseContainerRef = useRef<HTMLDivElement>(null);
  const selectionTimerRef = useRef<number | null>(null);

  // Reader organized toolbar dropdown state ('font' | 'size' | 'theme' | null)
  const [openToolbarMenu, setOpenToolbarMenu] = useState<'font' | 'size' | 'theme' | null>(null);

  // Highlighting multi-word expressions, idioms & connectors (OFF by default until toggled)
  const [showPhrases, setShowPhrases] = useState(false);
  const [detectedPhrases, setDetectedPhrases] = useState<DetectedArabicPhrase[]>(() =>
    extractUnifiedCuratedPhrases(lesson.textAr)
  );
  const [phrasesLoading, setPhrasesLoading] = useState(false);
  const [phrasesFetchedKey, setPhrasesFetchedKey] = useState<string | null>(null);
  const [hoveredPhraseSpanId, setHoveredPhraseSpanId] = useState<string | null>(null);
  const [floatingSelection, setFloatingSelection] = useState<{
    phraseAr: string;
    contextSentence: string;
    wordCount: number;
    detectedPhrase?: DetectedArabicPhrase;
    spanId?: string;
    startFlatIdx?: number;
    endFlatIdx?: number;
    isProgrammatic?: boolean;
    rect: { top: number; left: number; bottom: number; right: number; width: number };
  } | null>(null);
  const [floatingSpeechPhase, setFloatingSpeechPhase] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [floatingSavedFeedback, setFloatingSavedFeedback] = useState(false);
  const [extendByTapMode, setExtendByTapMode] = useState(false);
  const [tapRangeSelectMode, setTapRangeSelectMode] = useState(false);
  const [tapRangeStartIdx, setTapRangeStartIdx] = useState<number | null>(null);
  const isTapRangeActiveRef = useRef(false);
  isTapRangeActiveRef.current = tapRangeSelectMode || extendByTapMode;
  const floatingBarRef = useRef<HTMLDivElement>(null);

  const youtubeVideoId = extractYouTubeVideoId(lesson.youtubeUrl);
  const hasVideoUrl = lesson.contentType !== 'text' && Boolean(youtubeVideoId);

  const rawParagraphs = useMemo(
    () => lesson.textAr.split(/\n\s*\n/).filter((p) => p.trim().length > 0),
    [lesson.textAr]
  );

  const effectiveSegments = useMemo<TranscriptSegment[]>(() => {
    if (!hasVideoUrl) return [];
    if (lesson.transcriptSegments && lesson.transcriptSegments.length > 0) {
      return lesson.transcriptSegments;
    }
    if (rawParagraphs.length === 0) {
      return [];
    }

    const totalDur = Math.max(
      lesson.videoDurationSeconds || 0,
      videoSync.duration || 0,
      rawParagraphs.length * 15,
      180
    );
    const weights = rawParagraphs.map((p) => Math.max(12, stripTashkeel(p).length));
    const totalWeight = weights.reduce((acc, w) => acc + w, 0);

    let cursor = 0;
    return rawParagraphs.map((textAr, idx) => {
      const span = (weights[idx] / Math.max(1, totalWeight)) * totalDur;
      const startSec = Number(cursor.toFixed(1));
      const endSec =
        idx === rawParagraphs.length - 1
          ? Number(totalDur.toFixed(1))
          : Number((cursor + span).toFixed(1));
      cursor += span;
      return {
        id: `seg-${idx + 1}`,
        startSec,
        endSec: Math.max(startSec + 1, endSec),
        textAr,
      };
    });
  }, [hasVideoUrl, lesson.transcriptSegments, lesson.videoDurationSeconds, rawParagraphs, videoSync.duration]);

  const paragraphs = useMemo(
    () =>
      effectiveSegments.length > 0
        ? effectiveSegments.map((seg) => seg.textAr)
        : rawParagraphs,
    [effectiveSegments, rawParagraphs]
  );

  const wordCount = useMemo(
    () => countArabicWords(lesson.textAr || paragraphs.join('\n\n')),
    [lesson.textAr, paragraphs]
  );

  const { parsedParagraphs, allSentences } = useMemo(
    () => buildLessonStructure(paragraphs),
    [paragraphs]
  );

  const { flatArabicTokens, tokenFlatIdxMap } = useMemo(() => {
    const list: Array<{
      flatIdx: number;
      tokenId: string;
      core: string;
      sentenceIndex: number;
      sentenceRawText: string;
      paragraphIndex: number;
      paragraphRawText: string;
    }> = [];
    const idxMap = new Map<string, number>();

    for (const paragraph of parsedParagraphs) {
      for (const sentence of paragraph.sentences) {
        for (const token of sentence.tokens) {
          if (token.isWhitespace || !token.isArabicWord) continue;
          const flatIdx = list.length;
          idxMap.set(token.id, flatIdx);
          list.push({
            flatIdx,
            tokenId: token.id,
            core: token.core,
            sentenceIndex: sentence.sentenceIndex,
            sentenceRawText: sentence.rawText,
            paragraphIndex: paragraph.paragraphIndex,
            paragraphRawText: paragraph.rawText,
          });
        }
      }
    }

    return { flatArabicTokens: list, tokenFlatIdxMap: idxMap };
  }, [parsedParagraphs]);

  // Build non-overlapping multi-word phrase spans per sentence when detectedPhrases are available
  const { sentencePhraseTokenMap, matchedPhraseCount } = useMemo(() => {
    const tokenMap = new Map<
      string,
      { spanId: string; phrase: DetectedArabicPhrase; contextSentence: string }
    >();
    const uniqueSpans = new Set<string>();

    if (detectedPhrases.length === 0) {
      return { sentencePhraseTokenMap: tokenMap, matchedPhraseCount: 0 };
    }

    const sortedPhrases = [...detectedPhrases]
      .map((phrase) => {
        const tokens = tokenizeNormalizedArabicPhrase(
          phrase.phraseAr || phrase.diacritizedAr || phrase.normalizedKey
        );
        const unifiedKey =
          tokens.join(' ') ||
          normalizeArabicPhraseText(phrase.normalizedKey || phrase.phraseAr || '');
        return {
          phrase: { ...phrase, normalizedKey: unifiedKey },
          tokens,
          unifiedKey,
        };
      })
      .filter((entry) => entry.tokens.length >= 2)
      .sort((a, b) => b.tokens.length - a.tokens.length);

    for (const sentence of allSentences) {
      const arabicTokens = sentence.tokens.filter((t) => t.isArabicWord);
      if (arabicTokens.length < 2) continue;
      const normalizedSentWords = arabicTokens.map((t) => normalizeArabicPhraseText(t.core));
      const occupiedIndices = new Set<number>();

      for (const candidate of sortedPhrases) {
        const len = candidate.tokens.length;
        if (len > normalizedSentWords.length) continue;
        for (let start = 0; start <= normalizedSentWords.length - len; start += 1) {
          let overlaps = false;
          for (let offset = 0; offset < len; offset += 1) {
            if (occupiedIndices.has(start + offset)) {
              overlaps = true;
              break;
            }
          }
          if (overlaps) continue;
          if (!doesNormalizedPhraseMatchAt(normalizedSentWords, start, candidate.tokens)) continue;

          const spanId = `s${sentence.sentenceIndex}-p${start}-${candidate.unifiedKey.replace(/\s+/g, '_')}`;
          uniqueSpans.add(candidate.unifiedKey);
          for (let offset = 0; offset < len; offset += 1) {
            occupiedIndices.add(start + offset);
            const tok = arabicTokens[start + offset];
            tokenMap.set(tok.id, {
              spanId,
              phrase: candidate.phrase,
              contextSentence: sentence.rawText,
            });
          }
        }
      }
    }

    return {
      sentencePhraseTokenMap: tokenMap,
      matchedPhraseCount: uniqueSpans.size,
    };
  }, [allSentences, detectedPhrases]);

  const isVideoSyncActive = Boolean(
    hasVideoUrl &&
      showVideo &&
      effectiveSegments.length > 0 &&
      !isSpeaking &&
      (videoSync.isPlaying ||
        videoSync.playerState === 'paused' ||
        videoSync.playerState === 'buffering' ||
        videoSync.currentTime > 0)
  );

  const activeVideoSegmentIdx = useMemo<number | null>(() => {
    if (!isVideoSyncActive || effectiveSegments.length === 0) return null;
    const t = videoSync.currentTime;
    const exact = effectiveSegments.findIndex(
      (seg) => t >= seg.startSec && t < seg.endSec
    );
    if (exact !== -1) return exact;
    if (t < effectiveSegments[0].startSec) return 0;
    return effectiveSegments.length - 1;
  }, [isVideoSyncActive, effectiveSegments, videoSync.currentTime]);

  const activeVideoWordTarget = useMemo<{
    segmentIdx: number;
    sentenceIndex: number;
    wordIndex: number;
    flatWordOrder: number;
  } | null>(() => {
    if (activeVideoSegmentIdx === null) return null;
    const seg = effectiveSegments[activeVideoSegmentIdx];
    const paragraph = parsedParagraphs[activeVideoSegmentIdx];
    if (!seg || !paragraph) return null;

    const flatWords: Array<{
      sentenceIndex: number;
      wordIndex: number;
      weight: number;
    }> = [];

    for (const sentence of paragraph.sentences) {
      for (const range of sentence.wordRanges) {
        flatWords.push({
          sentenceIndex: sentence.sentenceIndex,
          wordIndex: range.wordIndex,
          weight: range.charLength + 2,
        });
      }
    }

    if (flatWords.length === 0) return null;

    const span = Math.max(0.5, seg.endSec - seg.startSec);
    const progress = Math.max(
      0,
      Math.min(0.9999, (videoSync.currentTime - seg.startSec) / span)
    );
    const totalWeight = flatWords.reduce((acc, w) => acc + w.weight, 0);
    const targetWeight = progress * totalWeight;

    let acc = 0;
    let chosenIdx = flatWords.length - 1;
    for (let i = 0; i < flatWords.length; i += 1) {
      acc += flatWords[i].weight;
      if (targetWeight <= acc) {
        chosenIdx = i;
        break;
      }
    }

    return {
      segmentIdx: activeVideoSegmentIdx,
      sentenceIndex: flatWords[chosenIdx].sentenceIndex,
      wordIndex: flatWords[chosenIdx].wordIndex,
      flatWordOrder: chosenIdx,
    };
  }, [activeVideoSegmentIdx, effectiveSegments, parsedParagraphs, videoSync.currentTime]);

  const levelMeta = LEVEL_LABELS[lesson.level];
  let isManualRateOverride = false;
  try {
    isManualRateOverride =
      typeof window !== 'undefined' &&
      window.localStorage.getItem(SPEECH_RATE_MANUAL_STORAGE_KEY) === 'true';
  } catch {
    isManualRateOverride = false;
  }
  const currentRate = isManualRateOverride
    ? normalizeSpeechRate(preferences.speechRate)
    : getDefaultSpeechRateForLevel(lesson.level);
  const currentRateRef = useRef<SpeechSpeedValue>(currentRate);
  currentRateRef.current = currentRate;

  // Sync initial reading history on open
  useEffect(() => {
    onUpdateReadingHistory?.({
      lessonId: lesson.id,
      titleEn: lesson.titleEn,
      titleAr: lesson.titleAr,
      level: lesson.level,
      lastReadAt: Date.now(),
      totalWords: wordCount,
      wordsInteracted: 0,
      progressPercent: 10,
    });
  }, [lesson.id, lesson.level, lesson.titleAr, lesson.titleEn, onUpdateReadingHistory, wordCount]);

  // Track active foreground time spent in the reader for WPM calculation
  const onUpdateReadingHistoryRef = useRef(onUpdateReadingHistory);
  onUpdateReadingHistoryRef.current = onUpdateReadingHistory;
  const lessonMetaRef = useRef({
    lessonId: lesson.id,
    titleEn: lesson.titleEn,
    titleAr: lesson.titleAr,
    level: lesson.level,
    wordCount,
  });
  lessonMetaRef.current = {
    lessonId: lesson.id,
    titleEn: lesson.titleEn,
    titleAr: lesson.titleAr,
    level: lesson.level,
    wordCount,
  };

  useEffect(() => {
    let activeStartAt: number | null =
      typeof document === 'undefined' || document.visibilityState === 'visible'
        ? Date.now()
        : null;

    const flushActiveTime = (keepRunning: boolean) => {
      if (activeStartAt === null) return;
      const now = Date.now();
      const rawDelta = now - activeStartAt;
      const clampedDelta = Math.max(0, Math.min(rawDelta, 5 * 60_000));
      activeStartAt = keepRunning ? now : null;
      if (clampedDelta >= 500) {
        const meta = lessonMetaRef.current;
        onUpdateReadingHistoryRef.current?.({
          lessonId: meta.lessonId,
          titleEn: meta.titleEn,
          titleAr: meta.titleAr,
          level: meta.level,
          totalWords: meta.wordCount,
          lastReadAt: now,
          timeSpentDeltaMs: clampedDelta,
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushActiveTime(false);
      } else if (document.visibilityState === 'visible') {
        activeStartAt = Date.now();
      }
    };

    const handlePageHide = () => {
      flushActiveTime(false);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        flushActiveTime(true);
      }
    }, 10_000);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      flushActiveTime(false);
    };
  }, [lesson.id]);

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const stopKaraoke = useCallback(() => {
    playbackSessionRef.current += 1;
    clearFallbackTimer();
    stopArabicSpeech();
    setIsSpeaking(false);
    setIsLoadingSpeech(false);
    setActiveSentenceIdx(null);
    setActiveWordIdx(null);
  }, [clearFallbackTimer]);

  useEffect(() => {
    setShowVideo(lesson.contentType !== 'text' && Boolean(extractYouTubeVideoId(lesson.youtubeUrl)));
    stopKaraoke();
    setVideoSync({
      currentTime: 0,
      duration: lesson.videoDurationSeconds || 240,
      isPlaying: false,
      playerState: 'unstarted',
      wasSeek: false,
    });
    setSeekRequest(null);
    lastScrolledSegRef.current = null;
    setQuizQuestions(null);
    setQuizSource(null);
    setQuizError(null);
    setQuizUnlockNotice(null);
    setSelectedAnswers({});
    setQuizAttempt(0);
    askedQuizQuestionsRef.current = [];
    setInteractedWordKeys(new Set());
    setHasListenedAudio(false);
    setIsLessonCompleted(false);
    hasCelebratedLessonRef.current = false;
    setLessonConfettiBurst(null);
    setOpenToolbarMenu(null);
    setShowPhrases(false);
    setDetectedPhrases(extractUnifiedCuratedPhrases(lesson.textAr));
    setPhrasesLoading(false);
    setPhrasesFetchedKey(null);
    setHoveredPhraseSpanId(null);
    setFloatingSelection(null);
    setFloatingSpeechPhase('idle');
    setFloatingSavedFeedback(false);
    setExtendByTapMode(false);
    setTapRangeSelectMode(false);
    setTapRangeStartIdx(null);
    if (confettiTimerRef.current !== null) {
      window.clearTimeout(confettiTimerRef.current);
      confettiTimerRef.current = null;
    }
    return () => {
      playbackSessionRef.current += 1;
      clearFallbackTimer();
      stopArabicSpeech();
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (confettiTimerRef.current !== null) {
        window.clearTimeout(confettiTimerRef.current);
        confettiTimerRef.current = null;
      }
      if (selectionTimerRef.current !== null) {
        window.clearTimeout(selectionTimerRef.current);
        selectionTimerRef.current = null;
      }
    };
  }, [
    lesson.id,
    lesson.textAr,
    lesson.youtubeUrl,
    lesson.videoDurationSeconds,
    stopKaraoke,
    clearFallbackTimer,
  ]);

  // Close open toolbar dropdowns on outside click / touch or Escape key
  useEffect(() => {
    if (!openToolbarMenu) return;
    const handleOutside = (e: globalThis.MouseEvent | globalThis.TouchEvent) => {
      if (toolbarMenusRef.current && !toolbarMenusRef.current.contains(e.target as Node)) {
        setOpenToolbarMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenToolbarMenu(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [openToolbarMenu]);

  const computeFlatRangeRect = useCallback((startIdx: number, endIdx: number) => {
    const container = proseContainerRef.current;
    if (!container) return null;
    const rects: DOMRect[] = [];
    for (let idx = startIdx; idx <= endIdx; idx += 1) {
      const btn = container.querySelector(
        `[data-flat-word-idx="${idx}"]`
      ) as HTMLElement | null;
      if (btn) {
        rects.push(btn.getBoundingClientRect());
      }
    }
    if (rects.length === 0) return null;
    const top = Math.min(...rects.map((r) => r.top));
    const left = Math.min(...rects.map((r) => r.left));
    const bottom = Math.max(...rects.map((r) => r.bottom));
    const right = Math.max(...rects.map((r) => r.right));
    return {
      top,
      left,
      bottom,
      right,
      width: Math.max(1, right - left),
    };
  }, []);

  const selectFlatWordRange = useCallback(
    (
      rawStartIdx: number,
      rawEndIdx: number,
      opts?: {
        detectedPhrase?: DetectedArabicPhrase;
        spanId?: string;
        clearNativeSelection?: boolean;
      }
    ) => {
      if (flatArabicTokens.length === 0) return;
      const startIdx = Math.max(0, Math.min(rawStartIdx, rawEndIdx));
      const clampedEnd = Math.min(flatArabicTokens.length - 1, Math.max(rawStartIdx, rawEndIdx));
      const endIdx =
        clampedEnd - startIdx + 1 > 8 ? startIdx + 7 : clampedEnd;

      const slice = flatArabicTokens.slice(startIdx, endIdx + 1);
      if (slice.length === 0) return;

      const rect = computeFlatRangeRect(startIdx, endIdx);
      if (!rect) return;

      const rawCombined = slice.map((t) => t.core).join(' ');
      const sameSentence = slice.every(
        (t) => t.sentenceIndex === slice[0].sentenceIndex
      );
      const contextSentence = sameSentence
        ? slice[0].sentenceRawText
        : slice[0].paragraphRawText;

      let matchedPhrase = opts?.detectedPhrase;
      if (!matchedPhrase) {
        const normalizedCombined = normalizeArabicPhraseText(rawCombined);
        matchedPhrase = detectedPhrases.find(
          (p) =>
            normalizeArabicPhraseText(p.phraseAr || p.diacritizedAr || p.normalizedKey) ===
            normalizedCombined
        );
      }

      if (opts?.clearNativeSelection !== false) {
        window.getSelection()?.removeAllRanges();
      }
      stopArabicSpeech();
      setFloatingSpeechPhase('idle');
      setFloatingSavedFeedback(false);
      setFloatingSelection({
        phraseAr: matchedPhrase?.diacritizedAr || rawCombined,
        contextSentence,
        wordCount: slice.length,
        detectedPhrase: matchedPhrase,
        spanId: opts?.spanId,
        startFlatIdx: startIdx,
        endFlatIdx: endIdx,
        isProgrammatic: true,
        rect,
      });
    },
    [computeFlatRangeRect, detectedPhrases, flatArabicTokens]
  );

  const inspectProseTextSelection = useCallback(() => {
    // Never interrupt active two-tap / extend-range selection with native selection inspection
    if (isTapRangeActiveRef.current) {
      return;
    }
    const container = proseContainerRef.current;
    const sel = window.getSelection();
    if (!container || !sel || sel.rangeCount === 0 || sel.isCollapsed) {
      setFloatingSelection((prev) => (prev?.isProgrammatic ? prev : null));
      return;
    }
    const range = sel.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) {
      setFloatingSelection((prev) => (prev?.isProgrammatic ? prev : null));
      return;
    }

    const rawSelected = sel
      .toString()
      .replace(/\s+/g, ' ')
      .replace(/^[«»"'()[\]{}.,،؛:؟!\-—\s]+|[«»"'()[\]{}.,،؛:؟!\-—\s]+$/g, '')
      .trim();

    if (!rawSelected) {
      setFloatingSelection(null);
      return;
    }

    const numWords = countArabicWords(rawSelected);
    if (numWords < 2 || numWords > 8) {
      setFloatingSelection(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      setFloatingSelection(null);
      return;
    }

    // Resolve exact flat word token indices covered by the selection range
    let minFlatIdx: number | undefined;
    let maxFlatIdx: number | undefined;
    const wordButtons = container.querySelectorAll('[data-flat-word-idx]');
    const probeRange = document.createRange();
    wordButtons.forEach((node) => {
      const btn = node as HTMLElement;
      probeRange.selectNodeContents(btn);
      const overlaps =
        range.compareBoundaryPoints(Range.END_TO_START, probeRange) < 0 &&
        range.compareBoundaryPoints(Range.START_TO_END, probeRange) > 0;
      if (overlaps) {
        const idxVal = Number(btn.dataset.flatWordIdx);
        if (!Number.isNaN(idxVal)) {
          minFlatIdx = minFlatIdx === undefined ? idxVal : Math.min(minFlatIdx, idxVal);
          maxFlatIdx = maxFlatIdx === undefined ? idxVal : Math.max(maxFlatIdx, idxVal);
        }
      }
    });

    const anchorEl =
      range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentElement
        : (range.startContainer as HTMLElement | null);
    const sentenceHost = anchorEl?.closest('[data-sentence-text]') as HTMLElement | null;
    const paragraphHost = anchorEl?.closest('[data-paragraph-text]') as HTMLElement | null;
    const contextSentence =
      sentenceHost?.dataset.sentenceText ||
      paragraphHost?.dataset.paragraphText ||
      rawSelected;

    const normalizedSel = normalizeArabicPhraseText(rawSelected);
    const matchedPhrase = detectedPhrases.find(
      (p) =>
        normalizeArabicPhraseText(p.phraseAr || p.diacritizedAr || p.normalizedKey) ===
        normalizedSel
    );

    setExtendByTapMode(false);
    setFloatingSavedFeedback(false);
    setFloatingSpeechPhase('idle');
    setFloatingSelection({
      phraseAr: rawSelected,
      contextSentence,
      wordCount: numWords,
      detectedPhrase: matchedPhrase,
      startFlatIdx: minFlatIdx,
      endFlatIdx: maxFlatIdx,
      isProgrammatic: false,
      rect: {
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        right: rect.right,
        width: rect.width,
      },
    });
  }, [detectedPhrases]);

  useEffect(() => {
    const handleSelectionChange = () => {
      if (isTapRangeActiveRef.current) return;
      if (selectionTimerRef.current !== null) {
        window.clearTimeout(selectionTimerRef.current);
      }
      selectionTimerRef.current = window.setTimeout(() => {
        inspectProseTextSelection();
      }, 140);
    };
    const handleKeyCancelRange = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      setTapRangeStartIdx(null);
      setTapRangeSelectMode(false);
      setExtendByTapMode(false);
      setFloatingSelection(null);
    };
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('keydown', handleKeyCancelRange);
    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('keydown', handleKeyCancelRange);
      if (selectionTimerRef.current !== null) {
        window.clearTimeout(selectionTimerRef.current);
        selectionTimerRef.current = null;
      }
    };
  }, [inspectProseTextSelection]);

  // Keep floating phrase bar glued to selected tokens on scroll/resize & close cleanly on Escape/outside tap
  useEffect(() => {
    if (!floatingSelection) return;

    let rafId: number | null = null;
    const syncRect = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (
          floatingSelection.startFlatIdx !== undefined &&
          floatingSelection.endFlatIdx !== undefined
        ) {
          const nextRect = computeFlatRangeRect(
            floatingSelection.startFlatIdx,
            floatingSelection.endFlatIdx
          );
          if (nextRect) {
            setFloatingSelection((prev) => (prev ? { ...prev, rect: nextRect } : null));
          }
        } else {
          const sel = window.getSelection();
          if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
            const nextRect = sel.getRangeAt(0).getBoundingClientRect();
            if (nextRect.width > 0 || nextRect.height > 0) {
              setFloatingSelection((prev) =>
                prev
                  ? {
                      ...prev,
                      rect: {
                        top: nextRect.top,
                        left: nextRect.left,
                        bottom: nextRect.bottom,
                        right: nextRect.right,
                        width: nextRect.width,
                      },
                    }
                  : null
              );
            }
          }
        }
      });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFloatingSelection(null);
        setExtendByTapMode(false);
        stopArabicSpeech();
        setFloatingSpeechPhase('idle');
      }
    };

    const handlePointerDownOutside = (e: globalThis.MouseEvent | globalThis.TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (floatingBarRef.current?.contains(target)) return;
      if (proseContainerRef.current?.contains(target)) return;
      setFloatingSelection(null);
      setExtendByTapMode(false);
      setFloatingSpeechPhase('idle');
    };

    window.addEventListener('scroll', syncRect, { capture: true, passive: true });
    window.addEventListener('resize', syncRect, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('touchstart', handlePointerDownOutside, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', syncRect, { capture: true });
      window.removeEventListener('resize', syncRect);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('touchstart', handlePointerDownOutside);
    };
  }, [computeFlatRangeRect, floatingSelection]);

  const triggerLessonCelebration = useCallback(
    (progressPercent: number) => {
      if (progressPercent < 100) return;
      setIsLessonCompleted(true);
      if (wordCount <= 25 || hasCelebratedLessonRef.current) return;
      hasCelebratedLessonRef.current = true;
      confettiSeqRef.current += 1;
      setLessonConfettiBurst({ key: confettiSeqRef.current });
      if (confettiTimerRef.current !== null) {
        window.clearTimeout(confettiTimerRef.current);
      }
      confettiTimerRef.current = window.setTimeout(() => {
        setLessonConfettiBurst(null);
        confettiTimerRef.current = null;
      }, 2100);
    },
    [wordCount]
  );

  // Auto-scroll smoothly when active video transcript segment changes or user scrubs timeline
  useEffect(() => {
    if (!autoScrollSync || !isVideoSyncActive || activeVideoSegmentIdx === null) return;
    if (lastScrolledSegRef.current !== activeVideoSegmentIdx || videoSync.wasSeek) {
      lastScrolledSegRef.current = activeVideoSegmentIdx;
      segmentRefs.current[activeVideoSegmentIdx]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [autoScrollSync, isVideoSyncActive, activeVideoSegmentIdx, videoSync.wasSeek]);

  const handleVideoTimeSync = useCallback(
    (info: VideoTimeSyncInfo) => {
      if (info.isPlaying && isSpeaking) {
        stopKaraoke();
      }
      setVideoSync(info);
    },
    [isSpeaking, stopKaraoke]
  );

  const handleJumpToSegment = useCallback((startSec: number) => {
    if (isSpeaking) {
      stopKaraoke();
    }
    setShowVideo(true);
    setSeekRequest({ seconds: startSec, nonce: Date.now() });
    setVideoSync((prev) => ({
      ...prev,
      currentTime: startSec,
      wasSeek: true,
    }));
  }, [isSpeaking, stopKaraoke]);

  const speakSentenceAt = useCallback(
    (sentenceIdx: number, rate: number, sessionId: number) => {
      if (playbackSessionRef.current !== sessionId) return;

      if (sentenceIdx >= allSentences.length) {
        stopKaraoke();
        setHasListenedAudio(true);
        const targetPercent = Math.min(
          100,
          Math.max(70, Math.round((interactedWordKeys.size / Math.max(1, wordCount)) * 100) + 40)
        );
        onUpdateReadingHistory?.({
          lessonId: lesson.id,
          lastReadAt: Date.now(),
          audioListened: true,
          progressPercent: targetPercent,
          wordsInteracted: interactedWordKeys.size,
          totalWords: wordCount,
        });
        triggerLessonCelebration(targetPercent);
        return;
      }

      const sentence = allSentences[sentenceIdx];
      clearFallbackTimer();

      setIsSpeaking(true);
      setActiveSentenceIdx(sentenceIdx);
      setActiveWordIdx(sentence.wordRanges.length > 0 ? 0 : null);
      lastBoundaryAtRef.current = 0;

      const scheduleWordAdvance = (wordPos: number) => {
        clearFallbackTimer();
        if (playbackSessionRef.current !== sessionId) return;
        if (wordPos + 1 >= sentence.wordRanges.length) return;

        const currentWordLen = sentence.wordRanges[wordPos]?.charLength ?? 4;
        const msPerWord = Math.round((320 + currentWordLen * 48) / rate);

        fallbackTimerRef.current = window.setTimeout(() => {
          if (playbackSessionRef.current !== sessionId) return;
          if (Date.now() - lastBoundaryAtRef.current > 350) {
            setActiveWordIdx(wordPos + 1);
          }
          scheduleWordAdvance(wordPos + 1);
        }, msPerWord);
      };

      let sentenceEnded = false;
      speakArabic(sentence.spokenText, {
        rate,
        level: lesson.level,
        naturalPace: lesson.level === 'advanced',
        mode: 'sentence',
        vocalizedText: sentence.spokenText,
        onLoading: () => {
          if (playbackSessionRef.current !== sessionId) return;
          setIsLoadingSpeech(true);
        },
        onStart: () => {
          if (playbackSessionRef.current !== sessionId) return;
          setIsLoadingSpeech(false);
          if (sentence.wordRanges.length > 1) {
            scheduleWordAdvance(0);
          }
        },
        onBoundary: (charIndex) => {
          if (playbackSessionRef.current !== sessionId) return;
          lastBoundaryAtRef.current = Date.now();
          const match = sentence.wordRanges.find(
            (r) => charIndex >= r.startChar && charIndex <= r.endChar + 1
          );
          if (match) {
            setActiveWordIdx(match.wordIndex);
          }
        },
        onEnd: () => {
          clearFallbackTimer();
          if (sentenceEnded || playbackSessionRef.current !== sessionId) return;
          sentenceEnded = true;
          speakSentenceAt(sentenceIdx + 1, currentRateRef.current, sessionId);
        },
        onError: () => {
          clearFallbackTimer();
          if (playbackSessionRef.current !== sessionId) return;
          sentenceEnded = true;
          stopKaraoke();
        },
      });
    },
    [allSentences, clearFallbackTimer, interactedWordKeys.size, lesson.id, lesson.level, onUpdateReadingHistory, stopKaraoke, triggerLessonCelebration, wordCount]
  );

  const handleToggleSpeech = () => {
    unlockArabicAudioContext();
    if (isSpeaking || isLoadingSpeech) {
      stopKaraoke();
      return;
    }
    if (allSentences.length === 0) return;
    const sessionId = ++playbackSessionRef.current;
    speakSentenceAt(0, currentRate, sessionId);
  };

  const handleChangeSpeed = (nextRate: SpeechSpeedValue) => {
    currentRateRef.current = nextRate;
    updateActiveArabicPlaybackRate(nextRate);
    try {
      window.localStorage.setItem(SPEECH_RATE_STORAGE_KEY, String(nextRate));
      window.localStorage.setItem(SPEECH_RATE_MANUAL_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
    onUpdatePreferences({
      ...preferences,
      speechRate: nextRate,
    });
  };

  const triggerWordFromElement = useCallback(
    (el: HTMLElement, coreWord: string, paragraphText: string) => {
      if (isSpeaking) {
        stopKaraoke();
      }
      const rect = el.getBoundingClientRect();

      const normalized = normalizeArabicWord(coreWord);
      const nextInteracted = new Set(interactedWordKeys);
      nextInteracted.add(normalized);
      setInteractedWordKeys(nextInteracted);

      // Calculate reading progress percent based on word interactions & audio
      const rawRatio =
        (nextInteracted.size + (hasListenedAudio ? wordCount * 0.4 : 0)) / Math.max(1, wordCount);
      const progressPercent = Math.min(100, Math.max(15, Math.round(rawRatio * 100)));

      onUpdateReadingHistory?.({
        lessonId: lesson.id,
        titleEn: lesson.titleEn,
        titleAr: lesson.titleAr,
        level: lesson.level,
        lastReadAt: Date.now(),
        progressPercent,
        wordsInteracted: nextInteracted.size,
        totalWords: wordCount,
        audioListened: hasListenedAudio,
      });
      triggerLessonCelebration(progressPercent);

      const sentences = paragraphText.split(/(?<=[.؟!؛])\s+/);
      const matchingSentence =
        sentences.find((s) => s.includes(coreWord)) ?? paragraphText.slice(0, 220);

      onSelectWord({
        word: coreWord,
        contextSentence: matchingSentence,
        lessonLevel: lesson.level,
        anchorRect: {
          top: rect.top,
          left: rect.left,
          bottom: rect.bottom,
          right: rect.right,
          width: rect.width,
        },
      });
    },
    [
      hasListenedAudio,
      interactedWordKeys,
      isSpeaking,
      lesson.id,
      lesson.level,
      lesson.titleAr,
      lesson.titleEn,
      onSelectWord,
      onUpdateReadingHistory,
      stopKaraoke,
      triggerLessonCelebration,
      wordCount,
    ]
  );

  const handleWordTrigger = (
    e: MouseEvent<HTMLButtonElement>,
    coreWord: string,
    paragraphText: string,
    flatIdx?: number
  ) => {
    const rangeInteractionActive = tapRangeSelectMode || extendByTapMode;
    if (!rangeInteractionActive && e.type === 'click') {
      const selected = window.getSelection()?.toString().trim();
      if (selected && selected.length > 0) {
        return;
      }
    }
    e.preventDefault();
    e.stopPropagation();
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    // Two-tap custom start -> end word selection
    if (tapRangeSelectMode && flatIdx !== undefined) {
      window.getSelection()?.removeAllRanges();
      if (floatingSelection) {
        setFloatingSelection(null);
      }
      if (tapRangeStartIdx === null) {
        setTapRangeStartIdx(flatIdx);
        return;
      }
      if (tapRangeStartIdx === flatIdx) {
        setTapRangeStartIdx(null);
        return;
      }
      let nextStart = Math.min(tapRangeStartIdx, flatIdx);
      let nextEnd = Math.max(tapRangeStartIdx, flatIdx);
      if (nextEnd - nextStart + 1 > 8) {
        if (flatIdx > tapRangeStartIdx) {
          nextStart = Math.max(tapRangeStartIdx, flatIdx - 7);
        } else {
          nextEnd = Math.min(tapRangeStartIdx, flatIdx + 7);
        }
      }
      selectFlatWordRange(nextStart, nextEnd);
      setTapRangeStartIdx(null);
      setTapRangeSelectMode(false);
      return;
    }

    // Effortless two-tap / touch expansion when extend mode is active
    if (
      extendByTapMode &&
      flatIdx !== undefined &&
      floatingSelection?.startFlatIdx !== undefined &&
      floatingSelection?.endFlatIdx !== undefined
    ) {
      window.getSelection()?.removeAllRanges();
      let nextStart = Math.min(floatingSelection.startFlatIdx, flatIdx);
      let nextEnd = Math.max(floatingSelection.endFlatIdx, flatIdx);
      if (nextEnd - nextStart + 1 > 8) {
        if (flatIdx > floatingSelection.endFlatIdx) {
          nextStart = Math.max(floatingSelection.startFlatIdx, flatIdx - 7);
        } else {
          nextEnd = Math.min(floatingSelection.endFlatIdx, flatIdx + 7);
        }
      }
      selectFlatWordRange(nextStart, nextEnd);
      setExtendByTapMode(false);
      return;
    }

    if (floatingSelection) {
      setFloatingSelection(null);
      setExtendByTapMode(false);
      setFloatingSpeechPhase('idle');
    }

    triggerWordFromElement(e.currentTarget, coreWord, paragraphText);
  };

  const clearWordLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleWordTouchStart = (
    e: TouchEvent<HTMLButtonElement>,
    coreWord: string,
    paragraphText: string
  ) => {
    const touch = e.touches[0];
    if (!touch) return;
    if (isTapRangeActiveRef.current) {
      clearWordLongPressTimer();
      return;
    }
    const targetEl = e.currentTarget;
    touchStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    clearWordLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      if (isTapRangeActiveRef.current) {
        return;
      }
      const activeSelection = window.getSelection()?.toString().trim();
      if (activeSelection && activeSelection.length > 0) {
        return;
      }
      suppressNextClickRef.current = true;
      triggerWordFromElement(targetEl, coreWord, paragraphText);
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 400);
    }, 450);
  };

  const handleWordTouchMove = (e: TouchEvent<HTMLButtonElement>) => {
    const start = touchStartPosRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;
    if (Math.abs(touch.clientX - start.x) > 10 || Math.abs(touch.clientY - start.y) > 10) {
      clearWordLongPressTimer();
      touchStartPosRef.current = null;
    }
  };

  const handleWordTouchEnd = () => {
    clearWordLongPressTimer();
    touchStartPosRef.current = null;
  };

  const handleSelectOrUnlockFont = (fontValue: ArabicFontStyle, isLocked: boolean) => {
    if (!isLocked) {
      setToolbarUnlockNotice(null);
      onUpdatePreferences({ ...preferences, fontStyle: fontValue });
      setOpenToolbarMenu(null);
      return;
    }

    const shopItem = getShopItemForFont(fontValue);
    if (!shopItem) {
      setOpenToolbarMenu(null);
      onOpenRewardsShop?.();
      return;
    }

    if (onUnlockFeatureInPlace) {
      const res = onUnlockFeatureInPlace(shopItem.id);
      if (res.ok) {
        onUpdatePreferences({ ...preferences, fontStyle: fontValue });
        setOpenToolbarMenu(null);
        setToolbarUnlockNotice({
          ok: true,
          text:
            res.message ||
            `تم فتح وتفعيل خط "${shopItem.titleAr}" فوراً! · ${shopItem.titleEn} unlocked & applied`,
        });
        return;
      }
      const missing = Math.max(1, res.missingPoints ?? shopItem.price);
      setToolbarUnlockNotice({
        ok: false,
        missingPoints: missing,
        text: `ينقصك ${missing} نقطة لفتح "${shopItem.titleAr}" · You need ${missing} more points to unlock ${shopItem.titleEn}.`,
      });
      return;
    }

    setOpenToolbarMenu(null);
    onOpenRewardsShop?.();
  };

  const handleSelectOrUnlockTheme = (themeValue: ReaderTheme, isLocked: boolean) => {
    if (!isLocked) {
      setToolbarUnlockNotice(null);
      onUpdatePreferences({ ...preferences, readingTheme: themeValue });
      setOpenToolbarMenu(null);
      return;
    }

    const shopItem = getShopItemForTheme(themeValue);
    if (!shopItem) {
      setOpenToolbarMenu(null);
      onOpenRewardsShop?.();
      return;
    }

    if (onUnlockFeatureInPlace) {
      const res = onUnlockFeatureInPlace(shopItem.id);
      if (res.ok) {
        onUpdatePreferences({ ...preferences, readingTheme: themeValue });
        setOpenToolbarMenu(null);
        setToolbarUnlockNotice({
          ok: true,
          text:
            res.message ||
            `تم فتح وتطبيق سمة "${shopItem.titleAr}" فوراً! · ${shopItem.titleEn} unlocked & applied`,
        });
        return;
      }
      const missing = Math.max(1, res.missingPoints ?? shopItem.price);
      setToolbarUnlockNotice({
        ok: false,
        missingPoints: missing,
        text: `ينقصك ${missing} نقطة لفتح "${shopItem.titleAr}" · You need ${missing} more points to unlock ${shopItem.titleEn}.`,
      });
      return;
    }

    setOpenToolbarMenu(null);
    onOpenRewardsShop?.();
  };

  const handleTogglePhrasesHighlight = () => {
    const nextState = !showPhrases;
    setShowPhrases(nextState);
    if (!nextState) {
      setTapRangeSelectMode(false);
      setTapRangeStartIdx(null);
      return;
    }

    const baseCurated = extractUnifiedCuratedPhrases(lesson.textAr);
    setDetectedPhrases((prev) => {
      const mergedMap = new Map<string, DetectedArabicPhrase>();
      baseCurated.forEach((p) => mergedMap.set(p.normalizedKey, p));
      prev.forEach((p) => {
        const key = normalizeArabicPhraseText(p.phraseAr || p.diacritizedAr || p.normalizedKey);
        if (key && !mergedMap.has(key)) {
          mergedMap.set(key, { ...p, normalizedKey: key });
        }
      });
      return Array.from(mergedMap.values());
    });

    const lessonSig = `${lesson.id}::${lesson.level}::${lesson.textAr.length}`;
    if (phrasesFetchedKey === lessonSig || phrasesLoading) return;

    setPhrasesLoading(true);
    void extractLessonPhrasesClient({
      lessonId: lesson.id,
      textAr: lesson.textAr,
      level: lesson.level,
    })
      .then((phrases) => {
        if (Array.isArray(phrases) && phrases.length > 0) {
          const curated = extractUnifiedCuratedPhrases(lesson.textAr);
          const mergedMap = new Map<string, DetectedArabicPhrase>();
          curated.forEach((p) => mergedMap.set(p.normalizedKey, p));
          phrases.forEach((p) => {
            const unifiedKey = normalizeArabicPhraseText(
              p.phraseAr || p.diacritizedAr || p.normalizedKey
            );
            if (unifiedKey && !mergedMap.has(unifiedKey)) {
              mergedMap.set(unifiedKey, { ...p, normalizedKey: unifiedKey });
            }
          });
          setDetectedPhrases(Array.from(mergedMap.values()));
        }
        setPhrasesFetchedKey(lessonSig);
      })
      .catch(() => {
        setPhrasesFetchedKey(lessonSig);
      })
      .finally(() => {
        setPhrasesLoading(false);
      });
  };

  const handleTriggerPhraseSpan = (
    el: HTMLElement,
    spanId: string,
    phrase: DetectedArabicPhrase,
    contextSentence: string,
    clickedFlatIdx?: number
  ) => {
    if (isSpeaking) {
      stopKaraoke();
    }
    const spanNodes = Array.from(
      document.querySelectorAll(`[data-phrase-span="${spanId}"]`)
    ) as HTMLElement[];

    const flatIndices = spanNodes
      .map((n) => Number(n.dataset.flatWordIdx))
      .filter((v) => !Number.isNaN(v));
    const spanStartIdx = flatIndices.length > 0 ? Math.min(...flatIndices) : undefined;
    const spanEndIdx = flatIndices.length > 0 ? Math.max(...flatIndices) : undefined;

    // If user is currently in tap-to-extend mode from an existing selection, merge this span into it
    if (
      extendByTapMode &&
      spanStartIdx !== undefined &&
      spanEndIdx !== undefined &&
      floatingSelection?.startFlatIdx !== undefined &&
      floatingSelection?.endFlatIdx !== undefined
    ) {
      window.getSelection()?.removeAllRanges();
      const targetStart = clickedFlatIdx ?? spanStartIdx;
      const targetEnd = clickedFlatIdx ?? spanEndIdx;
      const nextStart = Math.min(floatingSelection.startFlatIdx, targetStart);
      const nextEnd = Math.max(floatingSelection.endFlatIdx, targetEnd);
      selectFlatWordRange(nextStart, nextEnd);
      setExtendByTapMode(false);
      return;
    }

    // Two-tap selection must work seamlessly even when first or second tap lands inside a highlighted phrase
    if (tapRangeSelectMode) {
      const targetIdx = clickedFlatIdx ?? spanStartIdx;
      if (targetIdx !== undefined) {
        window.getSelection()?.removeAllRanges();
        if (floatingSelection) {
          setFloatingSelection(null);
        }
        if (tapRangeStartIdx === null) {
          setTapRangeStartIdx(targetIdx);
          return;
        }
        if (tapRangeStartIdx === targetIdx) {
          setTapRangeStartIdx(null);
          return;
        }
        let nextStart = Math.min(tapRangeStartIdx, targetIdx);
        let nextEnd = Math.max(tapRangeStartIdx, targetIdx);
        if (nextEnd - nextStart + 1 > 8) {
          if (targetIdx > tapRangeStartIdx) {
            nextStart = Math.max(tapRangeStartIdx, targetIdx - 7);
          } else {
            nextEnd = Math.min(tapRangeStartIdx, targetIdx + 7);
          }
        }
        selectFlatWordRange(nextStart, nextEnd);
        setTapRangeStartIdx(null);
        setTapRangeSelectMode(false);
        return;
      }
    }

    let rect = el.getBoundingClientRect();
    if (spanNodes.length > 0) {
      const rects = spanNodes.map((n) => n.getBoundingClientRect());
      const top = Math.min(...rects.map((r) => r.top));
      const left = Math.min(...rects.map((r) => r.left));
      const bottom = Math.max(...rects.map((r) => r.bottom));
      const right = Math.max(...rects.map((r) => r.right));
      rect = new DOMRect(left, top, Math.max(1, right - left), Math.max(1, bottom - top));
    }

    // When "إبراز العبارات" is active, tapping a highlighted phrase auto-selects the full phrase
    // and reveals the floating bar directly next to it for instant explanation, audio & saving.
    window.getSelection()?.removeAllRanges();
    stopArabicSpeech();
    setFloatingSpeechPhase('idle');
    setFloatingSavedFeedback(false);
    setExtendByTapMode(false);

    const displayPhraseAr = phrase.diacritizedAr || phrase.phraseAr;
    const phraseWordCount =
      spanStartIdx !== undefined && spanEndIdx !== undefined
        ? spanEndIdx - spanStartIdx + 1
        : Math.max(2, countArabicWords(displayPhraseAr));

    setFloatingSelection({
      phraseAr: displayPhraseAr,
      contextSentence,
      wordCount: phraseWordCount,
      detectedPhrase: phrase,
      spanId,
      startFlatIdx: spanStartIdx,
      endFlatIdx: spanEndIdx,
      isProgrammatic: true,
      rect: {
        top: rect.top,
        left: rect.left,
        bottom: rect.bottom,
        right: rect.right,
        width: rect.width,
      },
    });
  };

  const handleAnalyzeFloatingSelection = () => {
    if (!floatingSelection) return;
    if (isSpeaking) {
      stopKaraoke();
    }
    stopArabicSpeech();
    setFloatingSpeechPhase('idle');
    const selData = floatingSelection;
    window.getSelection()?.removeAllRanges();
    setFloatingSelection(null);
    setExtendByTapMode(false);
    onSelectWord({
      word: selData.phraseAr,
      contextSentence: selData.contextSentence,
      lessonLevel: lesson.level,
      isPhrase: true,
      phraseCategory: selData.detectedPhrase?.category,
      detectedPhrase: selData.detectedPhrase,
      anchorRect: selData.rect,
    });
  };

  const handleSpeakFloatingSelection = () => {
    if (!floatingSelection) return;
    unlockArabicAudioContext();
    if (floatingSpeechPhase !== 'idle') {
      stopArabicSpeech();
      setFloatingSpeechPhase('idle');
      return;
    }
    if (isSpeaking) {
      stopKaraoke();
    }
    speakArabic(floatingSelection.phraseAr, {
      mode: 'example',
      rate: currentRate,
      level: lesson.level,
      naturalPace: lesson.level === 'advanced',
      onLoading: () => setFloatingSpeechPhase('loading'),
      onStart: () => setFloatingSpeechPhase('playing'),
      onEnd: () => setFloatingSpeechPhase('idle'),
      onError: () => setFloatingSpeechPhase('idle'),
    });
  };

  const handleSaveFloatingSelection = () => {
    if (!floatingSelection) return;
    if (onQuickSavePhrase) {
      const saved = onQuickSavePhrase(
        floatingSelection.phraseAr,
        floatingSelection.contextSentence,
        floatingSelection.detectedPhrase
      );
      if (saved) {
        setFloatingSavedFeedback(true);
      }
      return;
    }
    handleAnalyzeFloatingSelection();
  };

  const handleGenerateQuiz = async () => {
    const nextAttempt = quizAttempt + 1;
    if (nextAttempt > 1 && !hasExtraQuizUnlocked) {
      if (extraQuizCredits > 0 && onConsumeExtraQuizCredit?.()) {
        const remaining = Math.max(0, extraQuizCredits - 1);
        setQuizUnlockNotice({
          ok: true,
          text: `تم استخدام رصيد من حزمة الاختبارات الإضافية (${remaining} متبقٍ) · Used 1 Extra Quiz Credit`,
        });
      } else if (onUnlockFeatureInPlace) {
        const res = onUnlockFeatureInPlace(REWARD_READER_EXTRA_QUIZ_ID);
        if (!res.ok) {
          const missing = Math.max(1, res.missingPoints ?? extraQuizPrice);
          setQuizUnlockNotice({
            ok: false,
            missingPoints: missing,
            text: `You need ${missing} more points — تحتاج ${missing} نقطة إضافية لفتح توليد الاختبارات الإضافية.`,
          });
          return;
        }
        setQuizUnlockNotice({
          ok: true,
          text:
            res.message ||
            'تم فتح توليد الاختبارات الإضافية وتفعيله! · Extra quizzes unlocked',
        });
      } else {
        setQuizUnlockNotice({
          ok: false,
          missingPoints: extraQuizPrice,
          text: `You need ${extraQuizPrice} more points`,
        });
        return;
      }
    }
    const previousQuestions = askedQuizQuestionsRef.current.slice(-18);
    setQuizLoading(true);
    setQuizError(null);
    setSelectedAnswers({});
    try {
      const typed = await generateLessonQuizClient({
        lessonId: lesson.id,
        titleEn: lesson.titleEn,
        textAr: lesson.textAr,
        level: lesson.level,
        attemptNumber: nextAttempt,
        previousQuestions,
        bypassCache: nextAttempt > 1,
      });
      setQuizQuestions(typed.questions);
      setQuizSource(typed.source);
      setQuizAttempt(nextAttempt);
      const newlyAsked = typed.questions.flatMap((q) => [q.questionEn, q.questionAr]).filter(Boolean);
      askedQuizQuestionsRef.current = [...askedQuizQuestionsRef.current, ...newlyAsked].slice(-24);
    } catch (err) {
      setQuizError(
        err instanceof Error ? err.message : 'Unable to generate comprehension quiz.'
      );
    } finally {
      setQuizLoading(false);
    }
  };

  const handleSelectQuizAnswer = (questionId: string, optionIdx: number) => {
    const alreadyAnswered = selectedAnswers[questionId] !== undefined;
    const targetQ = quizQuestions?.find((q) => q.id === questionId);
    if (!alreadyAnswered && targetQ) {
      if (optionIdx === targetQ.correctIndex) {
        playCorrectSfx();
      } else {
        playWrongSfx();
      }
    }

    const updatedAnswers = { ...selectedAnswers, [questionId]: optionIdx };
    setSelectedAnswers(updatedAnswers);

    if (quizQuestions) {
      const answered = quizQuestions.filter((q) => updatedAnswers[q.id] !== undefined).length;
      if (answered === quizQuestions.length) {
        const correct = quizQuestions.filter((q) => updatedAnswers[q.id] === q.correctIndex).length;
        onUpdateReadingHistory?.({
          lessonId: lesson.id,
          lastReadAt: Date.now(),
          progressPercent: 100,
          quizCompleted: true,
          quizScore: { correct, total: quizQuestions.length },
          wordsInteracted: Math.max(interactedWordKeys.size, Math.round(wordCount * 0.6)),
          totalWords: wordCount,
        });
        triggerLessonCelebration(100);
      }
    }
  };

  const handleMarkLessonComplete = () => {
    onUpdateReadingHistory?.({
      lessonId: lesson.id,
      titleEn: lesson.titleEn,
      titleAr: lesson.titleAr,
      level: lesson.level,
      lastReadAt: Date.now(),
      progressPercent: 100,
      wordsInteracted: Math.max(interactedWordKeys.size, wordCount),
      totalWords: wordCount,
      audioListened: hasListenedAudio,
    });
    triggerLessonCelebration(100);
  };

  const arabicFontClass = getArabicFontClass(preferences.fontStyle);

  const answeredCount = quizQuestions
    ? quizQuestions.filter((q) => selectedAnswers[q.id] !== undefined).length
    : 0;
  const correctCount = quizQuestions
    ? quizQuestions.filter((q) => selectedAnswers[q.id] === q.correctIndex).length
    : 0;
  const quizCompleted = Boolean(quizQuestions && answeredCount === quizQuestions.length);

  return (
    <div className="space-y-6 animate-fade-slide-up">
      {/* Subtle Non-Blocking Viewport Confetti Overlay (>25-word lesson completion) */}
      {lessonConfettiBurst && (
        <div
          key={lessonConfettiBurst.key}
          aria-hidden="true"
          className="lesson-confetti-layer pointer-events-none fixed inset-x-0 top-0 z-50 h-64 overflow-hidden"
        >
          {Array.from({ length: 24 }, (_, idx) => (
            <span key={idx} className="quiz-confetti-piece" />
          ))}
        </div>
      )}

      {/* Top breadcrumb & unboxed metadata */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBackToList}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#2D3B22] hover:text-[#9A6F14] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>العودة للدروس · Back to {levelMeta.en}</span>
        </button>

        <div className="flex items-center gap-2 text-xs text-[#5A6552] font-mono tabular-nums">
          <span className="font-semibold text-[#1F2718]">
            {levelMeta.en} ({levelMeta.ar})
          </span>
          <span aria-hidden="true">·</span>
          <span>{wordCount} words</span>
          <span aria-hidden="true">·</span>
          <span>{lesson.readingTimeMinutes} min read</span>
        </div>
      </div>

      {/* Main Reading Card with Light / Sepia / Dark Theme Support */}
      <article className={`rounded-2xl border shadow-2xs transition-colors duration-200 ${themeStyles.article}`}>
        {/* Lesson Title Banner */}
        <div className={`rounded-t-2xl border-b px-4 py-5 sm:px-10 sm:py-8 transition-colors duration-200 ${themeStyles.banner}`}>
          {(() => {
            const cleanEn = stripTashkeel(lesson.titleEn || '').trim();
            const cleanAr = stripTashkeel(lesson.titleAr || '').trim();
            const hasDistinctDualTitles = Boolean(cleanEn && cleanAr && cleanEn !== cleanAr);
            const displayArTitle = preferences.showTashkeel
              ? applySmartPartialTashkeel(lesson.titleAr || lesson.titleEn)
              : stripTashkeel(lesson.titleAr || lesson.titleEn);
            const singleTitleIsArabic = /[\u0600-\u06FF]/.test(lesson.titleAr || lesson.titleEn);

            if (!hasDistinctDualTitles) {
              return (
                <div className="space-y-2.5 min-w-0">
                  <h1
                    dir={singleTitleIsArabic ? 'rtl' : 'ltr'}
                    lang={singleTitleIsArabic ? 'ar' : 'en'}
                    className={
                      singleTitleIsArabic
                        ? `${arabicFontClass} text-[clamp(1.35rem,3vw,2.1rem)] font-bold ${themeStyles.titleAr} leading-[1.65] text-right break-words`
                        : `font-display text-[clamp(1.25rem,2.4vw,1.875rem)] font-bold tracking-tight ${themeStyles.titleEn} leading-snug [text-wrap:balance]`
                    }
                  >
                    {singleTitleIsArabic ? displayArTitle : lesson.titleEn || lesson.titleAr}
                  </h1>
                  <p className={`text-sm leading-relaxed max-w-3xl ${themeStyles.description}`}>
                    {lesson.description}
                  </p>
                </div>
              );
            }

            return (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-7">
                <div
                  dir="rtl"
                  lang="ar"
                  className="order-1 lg:order-2 lg:col-span-5 xl:col-span-5 min-w-0 text-right"
                >
                  <h2
                    className={`${arabicFontClass} text-[clamp(1.25rem,2.5vw,1.9rem)] font-bold ${themeStyles.titleAr} leading-[1.65] break-words`}
                  >
                    {displayArTitle}
                  </h2>
                </div>
                <div className="order-2 lg:order-1 lg:col-span-7 xl:col-span-7 space-y-2 min-w-0">
                  <h1 className={`font-display text-[clamp(1.2rem,2.2vw,1.75rem)] font-bold tracking-tight ${themeStyles.titleEn} leading-snug [text-wrap:balance]`}>
                    {lesson.titleEn}
                  </h1>
                  <p className={`text-sm leading-relaxed ${themeStyles.description}`}>{lesson.description}</p>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Organized Reader Toolbar (Audio + Clean Dropdown Menus z-40 + Actions) */}
        <div className={`border-b px-4 py-3 sm:px-10 sm:py-3.5 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 transition-colors duration-200 relative z-30 ${themeStyles.toolbar}`}>
          <div className="flex flex-wrap items-center gap-2">
            {wordCount > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleToggleSpeech}
                  className={`inline-flex min-h-[38px] items-center gap-2 rounded-xl px-4 py-1.5 text-xs font-semibold transition-all cursor-pointer touch-manipulation ${
                    isSpeaking
                      ? themeStyles.toolbarBtnActive
                      : `border ${themeStyles.toolbarBtn}`
                  }`}
                >
                  {isSpeaking && isLoadingSpeech ? (
                    <>
                      <AudioWaveform size="xs" state="loading" className="text-[#E8B948]" />
                      <span>تحميل الصوت... · Loading</span>
                    </>
                  ) : isSpeaking ? (
                    <>
                      <AudioWaveform size="xs" state="playing" />
                      <span>يعمل · Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                      <span>استمع وتابع · Listen</span>
                    </>
                  )}
                </button>

                {isSpeaking && (
                  <button
                    type="button"
                    onClick={stopKaraoke}
                    aria-label="Stop audio"
                    className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer touch-manipulation ${themeStyles.toolbarBtn}`}
                  >
                    <Square className="h-3 w-3" aria-hidden="true" />
                    <span>إيقاف · Stop</span>
                  </button>
                )}

                <SpeechSpeedControl rate={currentRate} onChange={handleChangeSpeed} />
              </>
            )}
          </div>

          <div ref={toolbarMenusRef} className="relative sm:static flex flex-wrap items-center gap-2">
            {(() => {
              const fontOptions = [
                { value: 'scheherazade', label: 'Scheherazade', sample: 'نسخ واضح' },
                { value: 'naskh', label: 'Naskh', sample: 'خط النسخ' },
                { value: 'amiri', label: 'Amiri', sample: 'خط أميري' },
                { value: 'heritage', label: 'Heritage', sample: 'تراثي' },
              ] as const;
              const activeFontObj =
                fontOptions.find(
                  (opt) =>
                    preferences.fontStyle === opt.value ||
                    (opt.value === 'scheherazade' && (preferences.fontStyle as string) === 'cairo')
                ) || fontOptions[0];

              const themeOptions = [
                { value: 'light', label: 'Light', ar: 'نهاري', icon: Sun, dot: 'bg-white border-[#DCE5D3]' },
                { value: 'sepia', label: 'Warm Cream', ar: 'كريمي', icon: BookOpen, dot: 'bg-[#FBF4E4] border-[#C58E2B]' },
                { value: 'dark', label: 'Calm Night', ar: 'ليلي', icon: Moon, dot: 'bg-[#161D12] border-[#FACC15]' },
                { value: 'olive', label: 'Royal Olive', ar: 'زيتوني', icon: Crown, dot: 'bg-[#1F2A17] border-[#E8B948]' },
                { value: 'andalusian', label: 'Andalusian', ar: 'أندلسي', icon: ScrollText, dot: 'bg-[#FBF5E4] border-[#B47B1B]' },
                { value: 'midnight_gold', label: 'Midnight Gold', ar: 'حبر ذهبي', icon: Feather, dot: 'bg-[#0F131B] border-[#FACC15]' },
              ] as const;
              const activeThemeObj =
                themeOptions.find((t) => t.value === activeReadingTheme) || themeOptions[0];
              const ActiveThemeIcon = activeThemeObj.icon;

              const dropdownSurfaceClass =
                activeReadingTheme === 'dark' ||
                activeReadingTheme === 'olive' ||
                activeReadingTheme === 'midnight_gold'
                  ? 'border-[#3D4E31] bg-[#192114] text-[#F3F6EE] shadow-2xl shadow-black/50'
                  : 'border-[#DCE5D3] bg-white text-[#1F2718] shadow-xl shadow-[#182111]/12';

              return (
                <>
                  {/* 1. Arabic Fonts Dropdown */}
                  <div className="static sm:relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={openToolbarMenu === 'font'}
                      onClick={() =>
                        setOpenToolbarMenu((prev) => (prev === 'font' ? null : 'font'))
                      }
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                        openToolbarMenu === 'font'
                          ? themeStyles.toolbarBtnActive
                          : themeStyles.toolbarBtn
                      }`}
                    >
                      <Type className="h-3.5 w-3.5 text-[#D4A338] shrink-0" aria-hidden="true" />
                      <span className="font-arabic-cairo hidden sm:inline">الخط:</span>
                      <span>{activeFontObj.label}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          openToolbarMenu === 'font' ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {openToolbarMenu === 'font' && (
                      <div
                        role="menu"
                        aria-label="Arabic textbook font family"
                        className={`absolute left-0 right-0 mx-auto sm:left-auto sm:right-0 sm:mx-0 top-full mt-2 z-40 w-[min(17rem,calc(100vw-2rem))] sm:w-64 rounded-2xl border p-2 space-y-1 animate-popover-in ${dropdownSurfaceClass}`}
                      >
                        <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider opacity-70">
                          الخطوط العربية · Arabic Font
                        </p>
                        {fontOptions.map((fontOpt) => {
                          const isSelected =
                            preferences.fontStyle === fontOpt.value ||
                            (fontOpt.value === 'scheherazade' &&
                              (preferences.fontStyle as string) === 'cairo');
                          const isLocked =
                            Boolean(unlockedFonts) && !unlockedFonts?.includes(fontOpt.value);
                          const shopItem = isLocked ? getShopItemForFont(fontOpt.value) : undefined;

                          return (
                            <button
                              key={fontOpt.value}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isSelected}
                              onClick={() => handleSelectOrUnlockFont(fontOpt.value, isLocked)}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer touch-manipulation ${
                                isSelected
                                  ? themeStyles.toolbarGroupActive
                                  : `${themeStyles.toolbarGroupIdle} hover:bg-black/5`
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                {isSelected && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                                <span className="truncate">{fontOpt.label}</span>
                              </span>
                              {isLocked && shopItem ? (
                                <span className="inline-flex items-center gap-0.5 rounded-md bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15] shrink-0">
                                  <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                  <span>{shopItem.price} · Unlock</span>
                                </span>
                              ) : (
                                <span
                                  dir="rtl"
                                  lang="ar"
                                  className={`${getArabicFontClass(fontOpt.value)} text-sm opacity-80 shrink-0`}
                                >
                                  {fontOpt.sample}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 2. Font Size Dropdown (A- / A+) */}
                  <div className="static sm:relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={openToolbarMenu === 'size'}
                      onClick={() =>
                        setOpenToolbarMenu((prev) => (prev === 'size' ? null : 'size'))
                      }
                      aria-label={`Arabic font size ${preferences.fontSize}px`}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                        openToolbarMenu === 'size'
                          ? themeStyles.toolbarBtnActive
                          : themeStyles.toolbarBtn
                      }`}
                    >
                      <span className="font-bold text-[#D4A338]">A- / A+</span>
                      <span className="font-mono tabular-nums">{preferences.fontSize}px</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          openToolbarMenu === 'size' ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {openToolbarMenu === 'size' && (
                      <div
                        role="dialog"
                        aria-label="Arabic font size controls"
                        className={`absolute left-0 right-0 mx-auto sm:left-auto sm:right-0 sm:mx-0 top-full mt-2 z-40 w-[min(16rem,calc(100vw-2rem))] sm:w-56 rounded-2xl border p-3 space-y-2.5 animate-popover-in ${dropdownSurfaceClass}`}
                      >
                        <p className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                          حجم الخط · Font Size
                        </p>
                        <div className={`flex items-center justify-between gap-2 rounded-xl border px-2 py-1.5 ${themeStyles.toolbarGroup}`}>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePreferences({
                                ...preferences,
                                fontSize: Math.max(24, preferences.fontSize - 2),
                              })
                            }
                            aria-label="Decrease Arabic font size"
                            className={`inline-flex h-8 w-9 items-center justify-center gap-0.5 rounded-lg text-xs font-bold cursor-pointer ${themeStyles.fontSizeBtn}`}
                          >
                            <span>A</span>
                            <Minus className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <span className={`font-mono text-sm font-bold tabular-nums px-1.5 ${themeStyles.fontSizeText}`}>
                            {preferences.fontSize}px
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdatePreferences({
                                ...preferences,
                                fontSize: Math.min(46, preferences.fontSize + 2),
                              })
                            }
                            aria-label="Increase Arabic font size"
                            className={`inline-flex h-8 w-9 items-center justify-center gap-0.5 rounded-lg text-xs font-bold cursor-pointer ${themeStyles.fontSizeBtn}`}
                          >
                            <span>A</span>
                            <Plus className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {[26, 30, 34, 40].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                onUpdatePreferences({ ...preferences, fontSize: preset });
                                setOpenToolbarMenu(null);
                              }}
                              className={`rounded-lg py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                                preferences.fontSize === preset
                                  ? themeStyles.toolbarGroupActive
                                  : `${themeStyles.toolbarGroupIdle} border border-black/10`
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 3. Reading Theme Dropdown */}
                  <div className="static sm:relative">
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={openToolbarMenu === 'theme'}
                      onClick={() =>
                        setOpenToolbarMenu((prev) => (prev === 'theme' ? null : 'theme'))
                      }
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                        openToolbarMenu === 'theme'
                          ? themeStyles.toolbarBtnActive
                          : themeStyles.toolbarBtn
                      }`}
                    >
                      <ActiveThemeIcon className="h-3.5 w-3.5 text-[#D4A338] shrink-0" aria-hidden="true" />
                      <span className="font-arabic-cairo">{activeThemeObj.ar}</span>
                      <span className="hidden md:inline opacity-75">· {activeThemeObj.label}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          openToolbarMenu === 'theme' ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {openToolbarMenu === 'theme' && (
                      <div
                        role="menu"
                        aria-label="Reading theme mode"
                        className={`absolute left-0 right-0 mx-auto sm:left-auto sm:right-0 sm:mx-0 top-full mt-2 z-40 w-[min(17.5rem,calc(100vw-2rem))] sm:w-68 rounded-2xl border p-2 space-y-1 animate-popover-in ${dropdownSurfaceClass}`}
                      >
                        <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider opacity-70">
                          ثيم القراءة · Reading Theme
                        </p>
                        {themeOptions.map((opt) => {
                          const Icon = opt.icon;
                          const isSelected = activeReadingTheme === opt.value;
                          const isLocked =
                            Boolean(unlockedThemes) && !unlockedThemes?.includes(opt.value);
                          const shopItem = isLocked ? getShopItemForTheme(opt.value) : undefined;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="menuitemradio"
                              aria-checked={isSelected}
                              onClick={() => handleSelectOrUnlockTheme(opt.value, isLocked)}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors cursor-pointer touch-manipulation ${
                                isSelected
                                  ? themeStyles.toolbarGroupActive
                                  : `${themeStyles.toolbarGroupIdle} hover:bg-black/5`
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`h-3 w-3 rounded-full border shrink-0 ${opt.dot}`}
                                  aria-hidden="true"
                                />
                                <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden="true" />
                                <span className="truncate font-arabic-cairo">
                                  {opt.ar} · {opt.label}
                                </span>
                              </span>
                              {isLocked && shopItem ? (
                                <span className="inline-flex items-center gap-0.5 rounded-md bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15] shrink-0">
                                  <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                  <span>{shopItem.price} · Unlock</span>
                                </span>
                              ) : isSelected ? (
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}

            {hasVideoUrl && (
              <button
                type="button"
                onClick={() => setShowVideo((prev) => !prev)}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${themeStyles.toolbarBtn}`}
              >
                <Video className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                <span>{showVideo ? 'إخفاء الفيديو' : 'الفيديو · Video'}</span>
              </button>
            )}

            {canEditLesson && onEditLesson && (
              <button
                type="button"
                onClick={() => onEditLesson(lesson)}
                aria-label="تعديل الدرس"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D4A338]/70 bg-[#FBF3DC] px-3 py-1.5 text-xs font-bold text-[#1F2718] hover:bg-[#F5E7BC] transition-colors whitespace-nowrap cursor-pointer touch-manipulation"
              >
                <Pencil className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                <span className="font-arabic-cairo">تعديل · Edit</span>
              </button>
            )}
          </div>
        </div>

        {toolbarUnlockNotice && (
          <div
            role="status"
            className={`border-b px-4 py-2.5 sm:px-10 flex flex-wrap items-center justify-between gap-2 text-xs ${
              toolbarUnlockNotice.ok
                ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                : 'border-[#E8C97A] bg-[#FEF9EC] text-[#6E4F0E]'
            }`}
          >
            <span className="font-semibold min-w-0 flex-1">{toolbarUnlockNotice.text}</span>
            <div className="flex items-center gap-2 shrink-0">
              {!toolbarUnlockNotice.ok && (onOpenDailyMissions || onOpenRewardsShop) && (
                <button
                  type="button"
                  onClick={() => {
                    setToolbarUnlockNotice(null);
                    if (onOpenDailyMissions) {
                      onOpenDailyMissions();
                    } else {
                      onOpenRewardsShop?.();
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>اكسب نقاطاً · Earn Points</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setToolbarUnlockNotice(null)}
                aria-label="Dismiss appearance notice"
                className="rounded p-1 hover:bg-black/5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Synchronized YouTube Video Player (completely hidden for text-only lessons) */}
        {hasVideoUrl && showVideo && lesson.youtubeUrl && (
          <YouTubePlayer
            youtubeUrl={lesson.youtubeUrl}
            title={lesson.titleEn || lesson.titleAr}
            fallbackDurationSeconds={lesson.videoDurationSeconds || 240}
            seekRequest={seekRequest}
            autoScroll={autoScrollSync}
            onToggleAutoScroll={() => setAutoScrollSync((prev) => !prev)}
            onTimeSync={handleVideoTimeSync}
          />
        )}

        {/* Interactive LingQ-Style Arabic Reading Canvas with Karaoke Highlighting */}
        <div className={`px-4 py-6 sm:px-12 sm:py-10 ${wordCount === 0 ? 'rounded-b-2xl' : ''}`}>
          {parsedParagraphs.length === 0 ? (
            <div className={`rounded-xl border px-6 py-10 text-center text-sm ${themeStyles.canvasEmpty}`}>
              {hasVideoUrl
                ? 'This video lesson has no transcript attached. Watch the YouTube lesson above to practice listening comprehension.'
                : 'This reading lesson currently has no Arabic text content.'}
            </div>
          ) : (
            <>
              {/* Promoted Adjacent Reading Toggles Directly Above Text: Tashkeel + Highlight Phrases */}
              <div
                dir="rtl"
                className={`mb-5 pb-3.5 border-b flex flex-wrap items-center justify-between gap-2.5 ${themeStyles.completionBar}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    aria-pressed={preferences.showTashkeel}
                    onClick={() =>
                      onUpdatePreferences({
                        ...preferences,
                        showTashkeel: !preferences.showTashkeel,
                      })
                    }
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-all whitespace-nowrap cursor-pointer touch-manipulation ${
                      preferences.showTashkeel
                        ? activeReadingTheme === 'dark' ||
                          activeReadingTheme === 'olive' ||
                          activeReadingTheme === 'midnight_gold'
                          ? 'border-[#FACC15]/80 bg-[#3A2D14] text-[#FDE68A] shadow-2xs'
                          : 'border-[#D4A338] bg-[#FBF3DC] text-[#85580A] shadow-2xs'
                        : themeStyles.toolbarBtn
                    }`}
                  >
                    <span className="font-arabic-cairo">التشكيل</span>
                    <span className="opacity-65">·</span>
                    <span>Tashkeel</span>
                    <span className="opacity-65">·</span>
                    <span className="font-arabic-cairo text-[11px] font-semibold">
                      {preferences.showTashkeel ? 'مفعّل' : 'متوقف'}
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={showPhrases}
                    onClick={handleTogglePhrasesHighlight}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-all whitespace-nowrap cursor-pointer touch-manipulation ${
                      showPhrases
                        ? activeReadingTheme === 'dark' ||
                          activeReadingTheme === 'olive' ||
                          activeReadingTheme === 'midnight_gold'
                          ? 'border-[#84A96C] bg-[#24381D] text-[#D9F2C2] shadow-2xs ring-1 ring-[#FACC15]/40'
                          : 'border-[#2D3B22] bg-[#EEF5E8] text-[#2D3B22] shadow-2xs ring-1 ring-[#D4A338]/40'
                        : themeStyles.toolbarBtn
                    }`}
                  >
                    {phrasesLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4A338] shrink-0" aria-hidden="true" />
                    ) : (
                      <Highlighter
                        className={`h-3.5 w-3.5 shrink-0 ${
                          showPhrases ? 'text-[#D4A338]' : 'opacity-75'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span className="font-arabic-cairo">إبراز العبارات</span>
                    <span className="opacity-65">·</span>
                    <span>Phrases</span>
                    <span className="opacity-65">·</span>
                    <span className="font-arabic-cairo text-[11px] font-semibold tabular-nums">
                      {showPhrases
                        ? phrasesLoading
                          ? 'جاري الفحص...'
                          : matchedPhraseCount > 0
                            ? `مفعّل (${matchedPhraseCount})`
                            : 'لا توجد عبارات (0)'
                        : 'غير مفعّل'}
                    </span>
                  </button>
                </div>

                {showPhrases && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={tapRangeSelectMode}
                      onClick={() => {
                        setTapRangeSelectMode((prev) => {
                          const next = !prev;
                          setTapRangeStartIdx(null);
                          if (next) {
                            window.getSelection()?.removeAllRanges();
                            setFloatingSelection(null);
                            setExtendByTapMode(false);
                          }
                          return next;
                        });
                      }}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 py-1 text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap touch-manipulation ${
                        tapRangeSelectMode
                          ? 'border-[#D4A338] bg-[#FACC15] text-[#1F2718] shadow-xs'
                          : themeStyles.toolbarBtn
                      }`}
                    >
                      <span className="font-arabic-cairo">
                        {tapRangeSelectMode
                          ? tapRangeStartIdx !== null
                            ? `البداية: «${stripTashkeel(flatArabicTokens[tapRangeStartIdx]?.core || '')}» · انقر النهاية`
                            : 'انقر أول كلمة · Tap start'
                          : 'تحديد بنقرتين · 2-Tap Select'}
                      </span>
                    </button>

                    {tapRangeSelectMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setTapRangeStartIdx(null);
                          setTapRangeSelectMode(false);
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-500/20 transition-colors cursor-pointer whitespace-nowrap touch-manipulation"
                      >
                        <X className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="font-arabic-cairo">إلغاء</span>
                      </button>
                    )}

                    <p className={`text-[11px] font-medium ${themeStyles.hintText}`}>
                      {tapRangeSelectMode
                        ? tapRangeStartIdx !== null
                          ? 'الآن انقر الكلمة الثانية لتحديد العبارة بينهما (أو انقر البداية لإلغائها)'
                          : 'انقر الكلمة الأولى لتعيين بداية التحديد'
                        : phrasesLoading
                          ? 'جاري تحليل التراكيب والتعبيرات... · Detecting phrases'
                          : matchedPhraseCount > 0
                            ? 'انقر أي عبارة مبرزة لتحديدها فوراً · أو استخدم التحديد بنقرتين'
                            : 'لا توجد عبارات أو تراكيب مطابقة في هذا النص · يمكنك استخدام التحديد بنقرتين لاختيار أي عبارة'}
                    </p>
                  </div>
                )}
              </div>

              <div className={`mb-6 sm:mb-7 flex flex-wrap items-center justify-between gap-3 text-xs ${themeStyles.hintText}`}>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span>
                    Tap any word or select 2+ words together for instant translation and flashcards.
                  </span>
                  {hasVideoUrl && effectiveSegments.length > 0 && (
                    <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${themeStyles.videoSyncBadge}`}>
                      <Radio
                        className={`h-3 w-3 ${
                          isVideoSyncActive && videoSync.isPlaying
                            ? 'text-[#D4A338] animate-pulse'
                            : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span>
                        {isVideoSyncActive
                          ? `Synced at ${formatTimestamp(videoSync.currentTime)}`
                          : 'Click any timestamp to jump'}
                      </span>
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                  <span className={`inline-flex items-center gap-1.5 font-semibold ${themeStyles.legendReviewText}`}>
                    <span className={`h-2 w-2 rounded-full ${themeStyles.legendReviewDot}`} aria-hidden="true" />
                    Amber: Reviewing
                  </span>
                  <span className={`inline-flex items-center gap-1.5 font-semibold ${themeStyles.legendLearnedText}`}>
                    <span className={`h-2 w-2 rounded-full ${themeStyles.legendLearnedDot}`} aria-hidden="true" />
                    Olive: Learned
                  </span>
                </div>
              </div>

              <div
                ref={proseContainerRef}
                dir="rtl"
                lang="ar"
                onMouseUp={() => {
                  if (!isTapRangeActiveRef.current) {
                    inspectProseTextSelection();
                  }
                }}
                onTouchEnd={() => {
                  if (!isTapRangeActiveRef.current) {
                    window.setTimeout(inspectProseTextSelection, 60);
                  }
                }}
                className={`${arabicFontClass} ${themeStyles.prose} space-y-6 ${
                  tapRangeSelectMode || extendByTapMode ? 'select-none!' : 'select-text'
                }`}
                style={{
                  fontSize: `${preferences.fontSize}px`,
                  lineHeight: 2.25,
                }}
              >
                {parsedParagraphs.map((paragraph) => {
                  const segment = effectiveSegments[paragraph.paragraphIndex];
                  const isActiveVideoSegment =
                    isVideoSyncActive && activeVideoSegmentIdx === paragraph.paragraphIndex;

                  let runningWordCursor = 0;

                  return (
                    <div
                      key={paragraph.paragraphIndex}
                      data-paragraph-text={paragraph.rawText}
                      ref={(el) => {
                        segmentRefs.current[paragraph.paragraphIndex] = el;
                      }}
                      className={`rounded-2xl transition-all duration-200 ${
                        segment
                          ? isActiveVideoSegment
                            ? themeStyles.videoSegActive
                            : themeStyles.videoSegIdle
                          : ''
                      }`}
                    >
                      {segment && (
                        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-sans">
                          <button
                            type="button"
                            onClick={() => handleJumpToSegment(segment.startSec)}
                            dir="ltr"
                            title={`Jump video to ${formatTimestamp(segment.startSec)}`}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors cursor-pointer ${
                              isActiveVideoSegment
                                ? themeStyles.videoSegBtnActive
                                : themeStyles.videoSegBtnIdle
                            }`}
                          >
                            <Play className="h-2.5 w-2.5" aria-hidden="true" />
                            <span>
                              {formatTimestamp(segment.startSec)} – {formatTimestamp(segment.endSec)}
                            </span>
                          </button>
                          {isActiveVideoSegment && (
                            <span className={`font-arabic-cairo text-[11px] font-semibold ${themeStyles.legendReviewText}`}>
                              {videoSync.isPlaying ? 'يُعرَض الآن · Syncing' : 'المقطع الحالي'}
                            </span>
                          )}
                        </div>
                      )}

                      <p className="text-right">
                        {paragraph.sentences.map((sentence, sIdx) => {
                          const isActiveSentence =
                            isSpeaking && activeSentenceIdx === sentence.sentenceIndex;

                          return (
                            <span
                              key={sentence.sentenceIndex}
                              data-sentence-text={sentence.rawText}
                              className={`transition-colors duration-200 rounded-xl ${
                                isActiveSentence ? themeStyles.activeSentence : ''
                              }`}
                            >
                              {(() => {
                                const isDarkReaderTheme =
                                  activeReadingTheme === 'dark' ||
                                  activeReadingTheme === 'olive' ||
                                  activeReadingTheme === 'midnight_gold';

                                type SentenceToken = ParsedSentence['tokens'][number];

                                const getTokenMatch = (t: SentenceToken) =>
                                  showPhrases && !t.isWhitespace && t.isArabicWord
                                    ? sentencePhraseTokenMap.get(t.id)
                                    : undefined;

                                type RenderSegment =
                                  | { kind: 'single'; token: SentenceToken }
                                  | {
                                      kind: 'phrase';
                                      spanId: string;
                                      phrase: DetectedArabicPhrase;
                                      contextSentence: string;
                                      tokens: SentenceToken[];
                                    };

                                const segments: RenderSegment[] = [];
                                const tokens = sentence.tokens;
                                let idx = 0;

                                while (idx < tokens.length) {
                                  const tok = tokens[idx];
                                  const match = getTokenMatch(tok);
                                  if (!match) {
                                    segments.push({ kind: 'single', token: tok });
                                    idx += 1;
                                    continue;
                                  }

                                  const groupTokens: SentenceToken[] = [tok];
                                  let lookahead = idx + 1;
                                  while (lookahead < tokens.length) {
                                    const nextTok = tokens[lookahead];
                                    const nextMatch = getTokenMatch(nextTok);
                                    if (nextMatch && nextMatch.spanId === match.spanId) {
                                      groupTokens.push(nextTok);
                                      lookahead += 1;
                                      continue;
                                    }
                                    if (
                                      nextTok.isWhitespace &&
                                      lookahead + 1 < tokens.length
                                    ) {
                                      const afterSpace = tokens[lookahead + 1];
                                      const afterMatch = getTokenMatch(afterSpace);
                                      if (afterMatch && afterMatch.spanId === match.spanId) {
                                        groupTokens.push(nextTok);
                                        groupTokens.push(afterSpace);
                                        lookahead += 2;
                                        continue;
                                      }
                                    }
                                    break;
                                  }

                                  segments.push({
                                    kind: 'phrase',
                                    spanId: match.spanId,
                                    phrase: match.phrase,
                                    contextSentence: match.contextSentence,
                                    tokens: groupTokens,
                                  });
                                  idx = lookahead;
                                }

                                const renderArabicTokenButton = (
                                  token: SentenceToken,
                                  phraseMatch?: {
                                    spanId: string;
                                    phrase: DetectedArabicPhrase;
                                    contextSentence: string;
                                  }
                                ) => {
                                  const currentWordOrder = runningWordCursor;
                                  runningWordCursor += 1;

                                  const displayWord = preferences.showTashkeel
                                    ? applySmartPartialTashkeel(token.core)
                                    : stripTashkeel(token.core);
                                  const normalizedKey = normalizeArabicWord(token.core);
                                  const status = vocabStatusMap.get(normalizedKey);
                                  const isWordSelected = activeWordKey === normalizedKey;
                                  const isKaraokeWord =
                                    isActiveSentence &&
                                    activeWordIdx !== null &&
                                    token.spokenWordIndex === activeWordIdx;

                                  const isVideoActiveWord =
                                    isActiveVideoSegment &&
                                    activeVideoWordTarget !== null &&
                                    activeVideoWordTarget.sentenceIndex === sentence.sentenceIndex &&
                                    activeVideoWordTarget.wordIndex === token.spokenWordIndex;

                                  const isVideoSpokenWord =
                                    isActiveVideoSegment &&
                                    activeVideoWordTarget !== null &&
                                    currentWordOrder < activeVideoWordTarget.flatWordOrder;

                                  const flatWordIdx = tokenFlatIdxMap.get(token.id);
                                  const isTapRangeAnchor =
                                    tapRangeSelectMode &&
                                    tapRangeStartIdx !== null &&
                                    flatWordIdx === tapRangeStartIdx;
                                  const isFloatingWord =
                                    floatingSelection?.startFlatIdx !== undefined &&
                                    floatingSelection?.endFlatIdx !== undefined &&
                                    flatWordIdx !== undefined &&
                                    flatWordIdx >= floatingSelection.startFlatIdx &&
                                    flatWordIdx <= floatingSelection.endFlatIdx;

                                  let wordHighlightClass = phraseMatch ? '' : themeStyles.wordHover;
                                  if (isKaraokeWord || isVideoActiveWord) {
                                    wordHighlightClass = themeStyles.wordKaraoke;
                                  } else if (isFloatingWord || isTapRangeAnchor) {
                                    wordHighlightClass = isDarkReaderTheme
                                      ? 'bg-[#3B3014] text-[#FEF08A] ring-2 ring-[#FACC15]/90'
                                      : 'bg-[#FEF3C7] text-[#1F2718] ring-2 ring-[#D4A338]';
                                  } else if (isWordSelected) {
                                    wordHighlightClass = themeStyles.wordSelected;
                                  } else if (isVideoSpokenWord) {
                                    wordHighlightClass = themeStyles.wordVideoSpoken;
                                  } else if (status === 'learned') {
                                    wordHighlightClass = themeStyles.wordLearned;
                                  } else if (status === 'needs_review') {
                                    wordHighlightClass = themeStyles.wordReview;
                                  }

                                  return (
                                    <span key={token.id}>
                                      {token.leading}
                                      <button
                                        type="button"
                                        data-arabic-word="true"
                                        data-flat-word-idx={flatWordIdx}
                                        data-phrase-span={phraseMatch ? phraseMatch.spanId : undefined}
                                        title={
                                          phraseMatch
                                            ? `${phraseMatch.phrase.categoryLabelAr} · ${phraseMatch.phrase.meaningEn}`
                                            : undefined
                                        }
                                        onClick={(e) => {
                                          const rangeModeOn =
                                            tapRangeSelectMode || extendByTapMode;
                                          if (!rangeModeOn) {
                                            const selected = window.getSelection()?.toString().trim();
                                            if (selected && selected.length > 0) {
                                              return;
                                            }
                                          }
                                          if (phraseMatch) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            if (suppressNextClickRef.current) {
                                              suppressNextClickRef.current = false;
                                              return;
                                            }
                                            handleTriggerPhraseSpan(
                                              e.currentTarget,
                                              phraseMatch.spanId,
                                              phraseMatch.phrase,
                                              phraseMatch.contextSentence,
                                              flatWordIdx
                                            );
                                            return;
                                          }
                                          handleWordTrigger(e, token.core, paragraph.rawText, flatWordIdx);
                                        }}
                                        onContextMenu={(e) => {
                                          if (phraseMatch) {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            handleTriggerPhraseSpan(
                                              e.currentTarget,
                                              phraseMatch.spanId,
                                              phraseMatch.phrase,
                                              phraseMatch.contextSentence,
                                              flatWordIdx
                                            );
                                            return;
                                          }
                                          handleWordTrigger(e, token.core, paragraph.rawText, flatWordIdx);
                                        }}
                                        onTouchStart={(e) =>
                                          handleWordTouchStart(e, token.core, paragraph.rawText)
                                        }
                                        onTouchMove={handleWordTouchMove}
                                        onTouchEnd={handleWordTouchEnd}
                                        onTouchCancel={handleWordTouchEnd}
                                        className={`${
                                          tapRangeSelectMode || extendByTapMode
                                            ? 'select-none! touch-manipulation'
                                            : 'touch-word-btn'
                                        } inline rounded-lg transition-all duration-150 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
                                          phraseMatch ? 'px-0.5 py-0' : 'px-1.5 py-0.5'
                                        } ${wordHighlightClass}`}
                                      >
                                        {displayWord}
                                      </button>
                                      {token.trailing}
                                    </span>
                                  );
                                };

                                return segments.map((seg) => {
                                  if (seg.kind === 'single') {
                                    if (seg.token.isWhitespace || !seg.token.isArabicWord) {
                                      return <span key={seg.token.id}>{seg.token.raw}</span>;
                                    }
                                    return renderArabicTokenButton(seg.token);
                                  }

                                  const isPhraseHovered =
                                    hoveredPhraseSpanId === seg.spanId ||
                                    floatingSelection?.spanId === seg.spanId;
                                  const groupUnderlineClass = isDarkReaderTheme
                                    ? `border-b-2 border-dotted border-[#FACC15]/85 pb-0.5 rounded-md px-1 transition-colors duration-150 ${
                                        isPhraseHovered
                                          ? 'bg-[#2C3F23] text-[#FEF08A]'
                                          : 'bg-[#24321D]/60'
                                      }`
                                    : `border-b-2 border-dotted border-[#D4A338] pb-0.5 rounded-md px-1 transition-colors duration-150 ${
                                        isPhraseHovered
                                          ? 'bg-[#FBF3DC] text-[#2D3B22]'
                                          : 'bg-[#FBF3DC]/45'
                                      }`;

                                  return (
                                    <span
                                      key={seg.spanId}
                                      data-phrase-group={seg.spanId}
                                      onMouseEnter={() => setHoveredPhraseSpanId(seg.spanId)}
                                      onMouseLeave={() =>
                                        setHoveredPhraseSpanId((curr) =>
                                          curr === seg.spanId ? null : curr
                                        )
                                      }
                                      onClick={(e) => {
                                        const rangeModeOn =
                                          tapRangeSelectMode || extendByTapMode;
                                        if (!rangeModeOn) {
                                          const selected = window.getSelection()?.toString().trim();
                                          if (selected && selected.length > 0) {
                                            return;
                                          }
                                        }
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (suppressNextClickRef.current) {
                                          suppressNextClickRef.current = false;
                                          return;
                                        }
                                        handleTriggerPhraseSpan(
                                          e.currentTarget,
                                          seg.spanId,
                                          seg.phrase,
                                          seg.contextSentence
                                        );
                                      }}
                                      className={`inline cursor-pointer ${
                                        tapRangeSelectMode || extendByTapMode ? 'select-none!' : ''
                                      } ${groupUnderlineClass}`}
                                    >
                                      {seg.tokens.map((gtok) => {
                                        if (gtok.isWhitespace || !gtok.isArabicWord) {
                                          return <span key={gtok.id}>{gtok.raw}</span>;
                                        }
                                        return renderArabicTokenButton(gtok, {
                                          spanId: seg.spanId,
                                          phrase: seg.phrase,
                                          contextSentence: seg.contextSentence,
                                        });
                                      })}
                                    </span>
                                  );
                                });
                              })()}
                              {sIdx < paragraph.sentences.length - 1 ? ' ' : ''}
                            </span>
                          );
                        })}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Floating Multi-Word Phrase Action Bar rendered via document.body Portal for true viewport positioning */}
              {floatingSelection &&
                typeof document !== 'undefined' &&
                createPortal(
                  (() => {
                    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
                    const vh = typeof window !== 'undefined' ? window.innerHeight : 760;
                    const hasRangeSteps =
                      floatingSelection.startFlatIdx !== undefined &&
                      floatingSelection.endFlatIdx !== undefined;
                    const estBarWidth = Math.min(vw - 20, hasRangeSteps ? 360 : 290);
                    const estBarHeight = hasRangeSteps ? 92 : 52;
                    const placeAbove = floatingSelection.rect.top > estBarHeight + 18;
                    const topPos = placeAbove
                      ? Math.max(10, floatingSelection.rect.top - estBarHeight - 10)
                      : Math.min(
                          vh - estBarHeight - 12,
                          Math.max(10, floatingSelection.rect.bottom + 10)
                        );
                    const leftPos = Math.max(
                      10,
                      Math.min(
                        floatingSelection.rect.left +
                          floatingSelection.rect.width / 2 -
                          estBarWidth / 2,
                        vw - estBarWidth - 10
                      )
                    );
                    const isPhraseSaved =
                      floatingSavedFeedback ||
                      vocabStatusMap.has(normalizeArabicWord(floatingSelection.phraseAr));
                    const canExtendPrev =
                      hasRangeSteps &&
                      floatingSelection.startFlatIdx! > 0 &&
                      floatingSelection.endFlatIdx! - floatingSelection.startFlatIdx! + 1 < 8;
                    const canExtendNext =
                      hasRangeSteps &&
                      floatingSelection.endFlatIdx! < flatArabicTokens.length - 1 &&
                      floatingSelection.endFlatIdx! - floatingSelection.startFlatIdx! + 1 < 8;

                    return (
                      <div
                        ref={floatingBarRef}
                        dir="rtl"
                        role="dialog"
                        aria-label="إجراءات العبارة المحددة"
                        style={{
                          position: 'fixed',
                          top: `${topPos}px`,
                          left: `${leftPos}px`,
                          width: `${estBarWidth}px`,
                        }}
                        className="z-[65] rounded-2xl border border-[#D4A338] bg-[#2D3B22]/98 backdrop-blur-md p-2 text-xs font-bold text-white shadow-2xl shadow-black/35 animate-popover-in"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={handleAnalyzeFloatingSelection}
                            className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#3E522D] hover:bg-[#4B6337] px-2.5 py-1.5 text-xs font-bold text-[#FEF08A] transition-colors cursor-pointer whitespace-nowrap touch-manipulation"
                          >
                            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FACC15]" aria-hidden="true" />
                            <span className="font-arabic-cairo">شرح العبارة</span>
                            <span className="rounded bg-black/25 px-1.5 py-0.5 font-mono text-[10px] text-[#E8B948] tabular-nums">
                              {floatingSelection.wordCount}
                            </span>
                          </button>

                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={handleSpeakFloatingSelection}
                            aria-label="نطق العبارة"
                            className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap touch-manipulation ${
                              floatingSpeechPhase !== 'idle'
                                ? 'border-[#FACC15] bg-[#FACC15] text-[#1F2718]'
                                : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                            }`}
                          >
                            {floatingSpeechPhase === 'loading' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : floatingSpeechPhase === 'playing' ? (
                              <Square className="h-3 w-3" aria-hidden="true" />
                            ) : (
                              <Volume2 className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                            )}
                            <span className="font-arabic-cairo">نطق</span>
                          </button>

                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={handleSaveFloatingSelection}
                            aria-label="حفظ العبارة في المفردات"
                            className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap touch-manipulation ${
                              isPhraseSaved
                                ? 'border-[#84A96C] bg-[#3E522D] text-[#D9F2C2]'
                                : 'border-[#D4A338]/70 bg-[#D4A338] text-[#1F2718] hover:bg-[#E8B948]'
                            }`}
                          >
                            {isPhraseSaved ? (
                              <>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="font-arabic-cairo">محفوظة</span>
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="font-arabic-cairo">حفظ</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              stopArabicSpeech();
                              setFloatingSpeechPhase('idle');
                              setFloatingSelection(null);
                              setExtendByTapMode(false);
                            }}
                            aria-label="إغلاق شريط العبارة"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white/75 hover:bg-white/15 hover:text-white cursor-pointer touch-manipulation"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>

                        {hasRangeSteps && (
                          <div className="mt-1.5 flex items-center justify-between gap-1.5 border-t border-white/15 pt-1.5 text-[11px]">
                            <button
                              type="button"
                              disabled={!canExtendPrev}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() =>
                                selectFlatWordRange(
                                  floatingSelection.startFlatIdx! - 1,
                                  floatingSelection.endFlatIdx!
                                )
                              }
                              className="inline-flex min-h-[28px] items-center gap-0.5 rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 font-arabic-cairo font-semibold text-[#FAFBF8] hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer touch-manipulation"
                            >
                              <ChevronRight className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                              <span>+ سابقة</span>
                            </button>

                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => setExtendByTapMode((prev) => !prev)}
                              className={`inline-flex min-h-[28px] flex-1 items-center justify-center gap-1 rounded-lg px-2 py-0.5 font-arabic-cairo font-semibold transition-colors cursor-pointer touch-manipulation ${
                                extendByTapMode
                                  ? 'bg-[#FACC15] text-[#1F2718]'
                                  : 'bg-white/10 text-[#FEF08A] hover:bg-white/20'
                              }`}
                            >
                              <span>
                                {extendByTapMode ? 'انقر كلمة لتوسيع التحديد' : 'تمديد بالنقر'}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={!canExtendNext}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() =>
                                selectFlatWordRange(
                                  floatingSelection.startFlatIdx!,
                                  floatingSelection.endFlatIdx! + 1
                                )
                              }
                              className="inline-flex min-h-[28px] items-center gap-0.5 rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 font-arabic-cairo font-semibold text-[#FAFBF8] hover:bg-white/20 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer touch-manipulation"
                            >
                              <span>+ تالية</span>
                              <ChevronLeft className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })(),
                  document.body
                )}
              {wordCount > 0 && (
                <div className={`mt-8 pt-5 border-t flex flex-wrap items-center justify-between gap-3 ${themeStyles.completionBar}`}>
                  {isLessonCompleted ? (
                    <div className={`inline-flex flex-wrap items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-semibold ${themeStyles.completedBadge}`}>
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#3E522D]" aria-hidden="true" />
                      <span className="font-arabic-cairo">أحسنت! أتممت قراءة الدرس</span>
                      <span className={`font-normal ${themeStyles.completedSub}`}>· Lesson Completed</span>
                    </div>
                  ) : (
                    <p className={`text-xs min-w-0 flex-1 ${themeStyles.hintText}`}>
                      Finished reading this passage? Mark it complete to record your progress.
                    </p>
                  )}

                  {!isLessonCompleted && (
                    <button
                      type="button"
                      onClick={handleMarkLessonComplete}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#3E522D]/25 bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-[#FAFBF8] hover:bg-[#3E522D] shadow-2xs transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                    >
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
                      <span className="font-arabic-cairo">أتممت القراءة</span>
                      <span className="text-[#DCE5D3]">· Finish Lesson</span>
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* AI Comprehension Quiz (اختبر فهمك) Section */}
        {wordCount > 0 && (
          <div className={`rounded-b-2xl border-t px-4 py-6 sm:px-12 sm:py-8 transition-colors duration-200 ${themeStyles.quizSection}`}>
            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
              <div className="space-y-1 min-w-[260px] flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${themeStyles.quizIconBox}`}>
                    <ClipboardCheck className="h-5 w-5 text-[#D4A338]" aria-hidden="true" />
                  </div>
                  <h2 className={`font-display text-xl font-bold ${themeStyles.quizHeadingEn}`}>
                    Reading Comprehension Check
                  </h2>
                  <span
                    dir="rtl"
                    lang="ar"
                    className={`font-arabic-scheherazade text-2xl font-bold ${themeStyles.quizHeadingAr}`}
                  >
                    اختبارُ الفهمِ
                  </span>
                </div>
                <p className={`text-xs ${themeStyles.hintText}`}>
                  Test your understanding of this passage with 3 targeted multiple-choice questions.
                </p>
              </div>

              {!quizQuestions && (
                <button
                  type="button"
                  onClick={handleGenerateQuiz}
                  disabled={quizLoading}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-3 text-sm font-semibold text-white hover:bg-[#3E522D] disabled:opacity-60 shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="h-4 w-4 text-[#E8B948]" aria-hidden="true" />
                  <span>
                    {quizLoading
                      ? quizAttempt > 0
                        ? 'جاري التوليد... · Generating'
                        : 'جاري التوليد... · Generating'
                      : 'اختبر فهمك · Quiz'}
                  </span>
                </button>
              )}
            </div>

            {quizError && (
              <div className="mt-4 rounded-xl border border-orange-200 bg-[#FEF2E8] px-4 py-3 text-xs text-[#9A3412] flex flex-wrap items-center justify-between gap-3">
                <span className="min-w-0 flex-1 leading-relaxed">{quizError}</span>
                <button
                  type="button"
                  onClick={handleGenerateQuiz}
                  className="font-semibold text-[#9A3412] underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  إعادة المحاولة · Retry
                </button>
              </div>
            )}

            {quizLoading && (
              <div className="mt-6 space-y-4" aria-busy="true" aria-label="Generating comprehension quiz">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className={`rounded-2xl border p-5 space-y-3 ${themeStyles.quizCard}`}
                  >
                    <div className="h-4 w-2/3 rounded bg-[#DCE5D3]/40 animate-pulse" />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="h-10 rounded-xl bg-[#EEF2E9]/40 animate-pulse" />
                      <div className="h-10 rounded-xl bg-[#EEF2E9]/40 animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {quizQuestions && !quizLoading && (
              <div className="mt-6 space-y-5">
                {quizQuestions.map((q, qIdx) => {
                  const chosen = selectedAnswers[q.id];
                  const isAnswered = chosen !== undefined;
                  const isCorrect = chosen === q.correctIndex;

                  return (
                    <div
                      key={q.id}
                      className={`rounded-2xl border p-5 sm:p-6 shadow-2xs space-y-4 ${themeStyles.quizCard}`}
                    >
                      <div className="space-y-1.5">
                        <div className={`flex items-center justify-between gap-2 text-xs ${themeStyles.hintText}`}>
                          <span className={`font-mono font-bold ${themeStyles.quizQuestionNum}`}>
                            Question 0{qIdx + 1} / 0{quizQuestions.length}
                          </span>
                          {isAnswered && (
                            <span
                              className={`inline-flex items-center gap-1 font-semibold ${
                                isCorrect ? themeStyles.quizCorrectText : 'text-[#EA580C]'
                              }`}
                            >
                              {isCorrect ? (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Correct</span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Incorrect</span>
                                </>
                              )}
                            </span>
                          )}
                        </div>

                        <p
                          dir="rtl"
                          lang="ar"
                          className={`${arabicFontClass} text-xl sm:text-2xl font-bold ${themeStyles.quizQuestionAr} text-right leading-[2.0]`}
                        >
                          {applySmartPartialTashkeel(q.questionAr)}
                        </p>
                        <p className={`text-sm font-semibold ${themeStyles.quizQuestionEn}`}>{q.questionEn}</p>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {q.options.map((opt, optIdx) => {
                          const isSelected = chosen === optIdx;
                          const isRightOption = q.correctIndex === optIdx;

                          let btnStyle = themeStyles.quizOptionIdle;
                          if (isAnswered) {
                            if (isRightOption) {
                              btnStyle = themeStyles.quizOptionCorrect;
                            } else if (isSelected) {
                              btnStyle = themeStyles.quizOptionWrong;
                            } else {
                              btnStyle = themeStyles.quizOptionDim;
                            }
                          }

                          return (
                            <button
                              key={optIdx}
                              type="button"
                              disabled={isAnswered}
                              onClick={() => handleSelectQuizAnswer(q.id, optIdx)}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-4 py-3 text-left text-xs sm:text-sm transition-colors cursor-pointer disabled:cursor-default ${btnStyle}`}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <span className="font-mono text-xs font-bold opacity-70 shrink-0">
                                  {String.fromCharCode(65 + optIdx)}.
                                </span>
                                <span className="leading-snug">{opt}</span>
                              </span>
                              {isAnswered && isRightOption && (
                                <CheckCircle2
                                  className={`h-4 w-4 shrink-0 ${themeStyles.quizCorrectText}`}
                                  aria-hidden="true"
                                />
                              )}
                              {isAnswered && isSelected && !isRightOption && (
                                <XCircle
                                  className="h-4 w-4 shrink-0 text-[#EA580C]"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {isAnswered && q.explanation && (
                        <p className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${themeStyles.quizExplanation}`}>
                          <span className={`font-semibold ${themeStyles.quizExplanationBold}`}>Passage Note: </span>
                          {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}

                {quizCompleted && (
                  <div className="space-y-3">
                    {quizUnlockNotice && (
                      <div
                        role="status"
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                          quizUnlockNotice.ok
                            ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                            : 'border-[#E8C97A] bg-[#FEF9EC] text-[#6E4F0E]'
                        }`}
                      >
                        <span className="font-semibold min-w-0 flex-1">{quizUnlockNotice.text}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          {!quizUnlockNotice.ok && (onOpenDailyMissions || onOpenRewardsShop) && (
                            <button
                              type="button"
                              onClick={() => {
                                setQuizUnlockNotice(null);
                                if (onOpenDailyMissions) {
                                  onOpenDailyMissions();
                                } else {
                                  onOpenRewardsShop?.();
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] whitespace-nowrap cursor-pointer"
                            >
                              <Sparkles className="h-3 w-3" aria-hidden="true" />
                              <span>اكسب نقاطاً · Earn Points</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setQuizUnlockNotice(null)}
                            aria-label="Dismiss quiz notice"
                            className="rounded p-1 hover:bg-black/5 cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    )}

                    <div className={`rounded-2xl border p-5 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between shadow-2xs ${themeStyles.quizCard}`}>
                      <div className="space-y-1 min-w-[240px] flex-1">
                        <p className={`font-display text-lg font-bold ${themeStyles.quizSummaryTitle}`}>
                          Score: {correctCount} / {quizQuestions.length} Correct
                        </p>
                        <p className={`text-xs ${themeStyles.hintText}`}>
                          {correctCount === quizQuestions.length
                            ? 'ممتاز! Excellent comprehension of the Arabic passage. Recorded to reading history.'
                            : 'جيد جداً! Review the highlighted passage notes above and try again anytime.'}
                          {quizSource === 'fallback' && ' (Study check generated offline)'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleGenerateQuiz}
                        disabled={quizLoading}
                        className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${
                          hasExtraQuizUnlocked || extraQuizCredits > 0
                            ? 'bg-[#2D3B22] text-white hover:bg-[#3E522D]'
                            : 'border border-[#E8B948]/70 bg-[#FBF3DC] text-[#7A560B] hover:bg-[#F7E8BD]'
                        }`}
                      >
                        {hasExtraQuizUnlocked || extraQuizCredits > 0 ? (
                          <RotateCcw className="h-3.5 w-3.5 text-[#E8B948]" aria-hidden="true" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                        )}
                        <span>اختبار جديد · New Quiz</span>
                        {!hasExtraQuizUnlocked && extraQuizCredits > 0 && (
                          <span className="rounded-md bg-[#3E522D] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                            {extraQuizCredits} رصيد · Credit
                          </span>
                        )}
                        {!hasExtraQuizUnlocked && extraQuizCredits <= 0 && (
                          <span className="rounded-md bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                            {extraQuizPrice} · Unlock
                          </span>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </article>
    </div>
  );
}
