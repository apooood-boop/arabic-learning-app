import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BookmarkPlus,
  CheckCircle2,
  Languages,
  Loader2,
  Lock,
  Plus,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { getLexiconSpeechText } from '../data/fallbackLexicon';
import { getPhraseCategoryMeta } from '../data/arabicPhrases';
import {
  DetectedArabicPhrase,
  PhraseCategory,
  ProficiencyLevel,
  VocabCard,
  WordAnalysis,
} from '../types/arabic';
import {
  applySmartPartialTashkeel,
  getCardPhraseMeta,
  speakArabic,
  stopArabicSpeech,
  stripTashkeel,
  unlockArabicAudioContext,
} from '../utils/arabic';
import { stopAllAppAudio } from '../utils/audioManager';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';
import { SrsMasteryRing } from './SrsMasteryRing';

export interface ActiveWordSelection {
  word: string;
  contextSentence: string;
  lessonLevel?: ProficiencyLevel;
  isPhrase?: boolean;
  phraseCategory?: PhraseCategory;
  detectedPhrase?: DetectedArabicPhrase;
  anchorRect: {
    top: number;
    left: number;
    bottom: number;
    right: number;
    width: number;
  };
}

export interface WordCompareState {
  isOpen: boolean;
  loading: boolean;
  sentence: string | null;
  analysis: WordAnalysis | null;
  notFoundInLesson: boolean;
  error: string | null;
}

interface WordContextMenuProps {
  selection: ActiveWordSelection | null;
  mode: 'menu' | 'translation';
  loading: boolean;
  savingVocab: boolean;
  error: string | null;
  analysis: WordAnalysis | null;
  savedCard?: VocabCard | null;
  isAlreadySaved: boolean;
  justSaved: boolean;
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  onTranslate: () => void;
  compareState?: WordCompareState;
  onCompare?: () => void;
  onCloseCompare?: () => void;
  extraExamplesLoading?: boolean;
  extraExamplesNotice?: string | null;
  moreExamplesLocked?: boolean;
  moreExamplesPrice?: number;
  onFetchMoreExamples?: () => void;
  onOpenDailyMissions?: () => void;
  onAddToVocabulary: () => void;
  onOpenVocabulary: () => void;
  onClose: () => void;
}

export function WordContextMenu({
  selection,
  mode,
  loading,
  savingVocab,
  error,
  analysis,
  savedCard = null,
  isAlreadySaved,
  justSaved,
  speechRate,
  onChangeSpeechRate,
  onTranslate,
  compareState,
  onCompare,
  onCloseCompare,
  extraExamplesLoading = false,
  extraExamplesNotice = null,
  moreExamplesLocked = false,
  moreExamplesPrice = 25,
  onFetchMoreExamples,
  onOpenDailyMissions,
  onAddToVocabulary,
  onOpenVocabulary,
  onClose,
}: WordContextMenuProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [speakingTarget, setSpeakingTarget] = useState<string | null>(null);
  const [audioPhase, setAudioPhase] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [audioError, setAudioError] = useState<string | null>(null);

  useEffect(() => {
    stopAllAppAudio();
    setSpeakingTarget(null);
    setAudioPhase('idle');
    setAudioError(null);
  }, [selection?.word, selection?.contextSentence, mode]);

  useEffect(() => {
    return () => {
      stopAllAppAudio();
    };
  }, []);

  const [viewport, setViewport] = useState<{ width: number; height: number }>(() =>
    typeof window !== 'undefined'
      ? { width: window.innerWidth, height: window.innerHeight }
      : { width: 1200, height: 800 }
  );

  useEffect(() => {
    const handleResize = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isMobileSheet = viewport.width < 640;

  useEffect(() => {
    if (!selection) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAllAppAudio();
        onClose();
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (isMobileSheet) return;
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        const target = e.target as HTMLElement | null;
        if (target?.dataset?.arabicWord === 'true') return;
        stopAllAppAudio();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handleClickOutside);
    };
  }, [selection, isMobileSheet, onClose]);

  if (!selection) return null;

  const viewportW = viewport.width;
  const viewportH = viewport.height;
  const edgePadding = 16;
  const popoverWidth = Math.min(viewportW - edgePadding * 2, mode === 'translation' ? 430 : 324);

  let left = selection.anchorRect.left + selection.anchorRect.width / 2 - popoverWidth / 2;
  left = Math.max(edgePadding, Math.min(left, viewportW - popoverWidth - edgePadding));

  const preferredHeight = mode === 'translation' ? 460 : 258;
  const spaceBelow = Math.max(0, viewportH - selection.anchorRect.bottom - edgePadding);
  const spaceAbove = Math.max(0, selection.anchorRect.top - edgePadding);
  const placeAbove = spaceBelow < Math.min(preferredHeight, 340) && spaceAbove > spaceBelow;

  const desktopPositionStyle = placeAbove
    ? {
        position: 'fixed' as const,
        bottom: `${Math.max(edgePadding, viewportH - selection.anchorRect.top + 10)}px`,
        left: `${left}px`,
        width: `${popoverWidth}px`,
        maxHeight: `${Math.max(240, Math.min(Math.round(viewportH * 0.84), spaceAbove - 10))}px`,
      }
    : (() => {
        const computedTop = Math.max(
          edgePadding,
          Math.min(selection.anchorRect.bottom + 10, viewportH - 266)
        );
        return {
          position: 'fixed' as const,
          top: `${computedTop}px`,
          left: `${left}px`,
          width: `${popoverWidth}px`,
          maxHeight: `${Math.max(240, Math.min(Math.round(viewportH * 0.84), viewportH - computedTop - edgePadding))}px`,
        };
      })();

  const handleCloseMenu = () => {
    stopAllAppAudio();
    onClose();
  };

  const isPhraseSelection = Boolean(
    selection.isPhrase ||
      analysis?.isPhrase ||
      stripTashkeel(selection.word).replace(/\s+/g, ' ').trim().includes(' ')
  );

  const phraseDisplayMeta = isPhraseSelection
    ? selection.phraseCategory || analysis?.phraseCategory
      ? getPhraseCategoryMeta(
          (analysis?.phraseCategory || selection.phraseCategory) as PhraseCategory
        )
      : (() => {
          const meta = getCardPhraseMeta({
            word: selection.word,
            wordWithTashkeel: analysis?.wordWithTashkeel,
            wordType: analysis?.wordType,
            partOfSpeech: analysis?.partOfSpeech,
            isPhrase: true,
          });
          return {
            category: meta.category,
            labelAr: meta.labelAr,
            labelEn: meta.labelEn,
            partOfSpeech: meta.labelEn,
          };
        })()
    : null;

  const handlePlayAudio = (text: string, target: string) => {
    unlockArabicAudioContext();
    setAudioError(null);

    if (speakingTarget === target && audioPhase !== 'idle') {
      stopArabicSpeech();
      setSpeakingTarget(null);
      setAudioPhase('idle');
      return;
    }
    if (target === 'word') {
      const vocalizedText = isPhraseSelection
        ? analysis?.vocalizedWord || analysis?.wordWithTashkeel || selection.word
        : analysis?.vocalizedWord ||
          getLexiconSpeechText(
            analysis?.word || selection.word,
            analysis?.wordWithTashkeel || selection.word,
            analysis?.wordType,
            analysis?.partOfSpeech
          );
      speakArabic(text, {
        rate: speechRate,
        level: selection.lessonLevel,
        naturalPace: selection.lessonLevel === 'advanced',
        mode: isPhraseSelection ? 'example' : 'word',
        vocalizedText,
        meaningHint: analysis?.englishMeaning,
        wordType: analysis?.wordType,
        partOfSpeech: analysis?.partOfSpeech,
        onLoading: () => {
          setSpeakingTarget(target);
          setAudioPhase('loading');
        },
        onStart: () => {
          setSpeakingTarget(target);
          setAudioPhase('playing');
        },
        onEnd: () => {
          setSpeakingTarget((curr) => {
            if (curr === target) {
              setAudioPhase('idle');
              return null;
            }
            return curr;
          });
        },
        onError: (msg) => {
          setSpeakingTarget(null);
          setAudioPhase('idle');
          setAudioError(msg);
        },
      });
    } else {
      speakArabic(text, {
        rate: speechRate,
        level: selection.lessonLevel,
        naturalPace: selection.lessonLevel === 'advanced',
        mode: 'example',
        onLoading: () => {
          setSpeakingTarget(target);
          setAudioPhase('loading');
        },
        onStart: () => {
          setSpeakingTarget(target);
          setAudioPhase('playing');
        },
        onEnd: () => {
          setSpeakingTarget((curr) => {
            if (curr === target) {
              setAudioPhase('idle');
              return null;
            }
            return curr;
          });
        },
        onError: (msg) => {
          setSpeakingTarget(null);
          setAudioPhase('idle');
          setAudioError(msg);
        },
      });
    }
  };

  const examplesList = analysis?.examples ?? [];

  return (
    <>
      {isMobileSheet && (
        <div
          aria-hidden="true"
          onClick={handleCloseMenu}
          className="fixed inset-0 z-40 bg-[#182111]/45 backdrop-blur-[1px] cursor-pointer touch-manipulation"
        />
      )}
      <div
        ref={popoverRef}
        role="dialog"
        aria-modal={isMobileSheet ? true : undefined}
        aria-label="Arabic word actions"
        style={isMobileSheet ? undefined : desktopPositionStyle}
        className={
          isMobileSheet
            ? 'animate-popover-in fixed inset-x-0 bottom-0 z-50 rounded-t-3xl border-t border-[#DCE5D3] bg-[#FAFBF8]/98 backdrop-blur-md shadow-2xl shadow-[#182111]/25 max-h-[78vh] supports-[height:78dvh]:max-h-[78dvh] flex flex-col overflow-hidden'
            : 'animate-popover-in z-50 rounded-2xl border border-[#DCE5D3] bg-white/98 backdrop-blur-md shadow-2xl shadow-[#182111]/18 flex flex-col overflow-hidden'
        }
      >
        {isMobileSheet && (
          <div className="flex justify-center pt-2.5 pb-0.5 shrink-0" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-[#DCE5D3]" />
          </div>
        )}

        {/* Header row */}
        <div className="flex items-start justify-between gap-3 border-b border-[#DCE5D3] px-4 py-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span
              dir="rtl"
              lang="ar"
              className={`font-arabic-scheherazade font-bold text-[#1F2718] ${
                isPhraseSelection
                  ? 'text-xl sm:text-2xl leading-[1.7] break-words'
                  : 'text-2xl leading-normal truncate'
              }`}
            >
              {applySmartPartialTashkeel(analysis?.wordWithTashkeel || selection.word)}
            </span>
            <button
              type="button"
              onClick={() => handlePlayAudio(analysis?.wordWithTashkeel || selection.word, 'word')}
              title={
                speakingTarget === 'word' && audioPhase === 'loading'
                  ? 'Cancel loading audio'
                  : speakingTarget === 'word' && audioPhase === 'playing'
                    ? 'Stop pronunciation'
                    : 'Listen to pronunciation'
              }
              aria-label={
                speakingTarget === 'word' ? 'Stop pronunciation' : 'Listen to pronunciation'
              }
              className={`inline-flex h-10 w-10 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg transition-all cursor-pointer touch-manipulation ${
                speakingTarget === 'word'
                  ? 'bg-[#2D3B22] text-[#E8B948] ring-4 ring-[#DCE5D3]'
                  : 'bg-[#FBF3DC] text-[#9A6F14] hover:bg-[#E8B948]/30'
              }`}
            >
              {speakingTarget === 'word' && audioPhase === 'loading' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Volume2
                  className={`h-4 w-4 ${speakingTarget === 'word' ? 'animate-pulse' : ''}`}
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
          </div>

          <button
            type="button"
            onClick={handleCloseMenu}
            aria-label="Close word menu"
            className="inline-flex h-10 w-10 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#1F2718] transition-colors cursor-pointer touch-manipulation"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {audioError && (
          <p className="mx-4 mt-2 rounded-lg border border-orange-200 bg-[#FEF2E8] px-3 py-1.5 text-[11px] font-medium text-amber-950">
            {audioError}
          </p>
        )}

        {/* Menu mode */}
        {mode === 'menu' && (
          <div className={`p-2.5 sm:p-2 space-y-1.5 sm:space-y-1 ${isMobileSheet ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))]' : ''}`}>
            <button
              type="button"
              onClick={onTranslate}
              className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-[#1F2718] hover:bg-[#EEF2E9] transition-colors cursor-pointer touch-manipulation"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FBF3DC] text-[#9A6F14]">
                  <Languages className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="truncate">Translate</span>
              </span>
              <span dir="rtl" lang="ar" className="font-arabic-cairo shrink-0 text-xs font-semibold text-[#5A6552]">
                ترجمة
              </span>
            </button>

            {onCompare && (
              <button
                type="button"
                onClick={onCompare}
                className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-[#1F2718] hover:bg-[#EEF2E9] transition-colors cursor-pointer touch-manipulation"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FBF3DC] text-[#9A6F14]">
                    <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="truncate">Compare</span>
                </span>
                <span dir="rtl" lang="ar" className="font-arabic-cairo shrink-0 text-xs font-semibold text-[#5A6552]">
                  مقارنة في السياق
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onAddToVocabulary}
              disabled={savingVocab}
              className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-[#1F2718] hover:bg-[#EEF2E9] disabled:opacity-60 transition-colors cursor-pointer touch-manipulation"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EEF2E9] text-[#2D3B22]">
                  {savingVocab ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#D4A338]" aria-hidden="true" />
                  ) : isAlreadySaved ? (
                    <CheckCircle2 className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
                  ) : (
                    <BookmarkPlus className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
                  )}
                </span>
                <span className="truncate">
                  {isAlreadySaved ? 'Saved in Flashcards' : 'Add to Flashcards'}
                </span>
              </span>
              <span dir="rtl" lang="ar" className="font-arabic-cairo shrink-0 text-xs font-semibold text-[#5A6552]">
                أضف للبطاقات
              </span>
            </button>

            {error && (
              <p className="px-3 py-2 text-xs text-amber-950 bg-[#FEF2E8] border border-orange-200 rounded-lg">{error}</p>
            )}
          </div>
        )}

        {/* Translation & Examples mode with scrollable body and always-visible sticky footer */}
        {mode === 'translation' && (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 space-y-3.5">
              {loading ? (
                <div className="space-y-3 py-1" aria-busy="true" aria-label="Loading translation">
                  <div className="flex items-center gap-2">
                    <div className="h-3 w-16 rounded bg-[#EEF2E9] animate-pulse" />
                    <div className="h-3 w-20 rounded bg-[#EEF2E9] animate-pulse" />
                  </div>
                  <div className="h-5 w-3/4 rounded bg-[#DCE5D3] animate-pulse" />
                  <div className="h-9 w-full rounded-lg bg-[#EEF2E9] animate-pulse" />
                </div>
              ) : error ? (
                <div className="space-y-2.5">
                  <p className="text-xs text-amber-950 bg-[#FEF2E8] border border-orange-200 rounded-lg p-2.5">{error}</p>
                  <button
                    type="button"
                    onClick={onTranslate}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] px-3 py-1.5 text-xs font-semibold text-[#2D3B22] hover:bg-[#DCE5D3]/70 cursor-pointer touch-manipulation"
                  >
                    Try again · إعادة المحاولة
                  </button>
                </div>
              ) : analysis ? (
                <>
                  {analysis.notice && (
                    <p className="rounded-lg border border-amber-200 bg-[#FBF3DC]/70 px-3 py-1.5 text-[11px] font-medium text-[#7A560B]">
                      {analysis.notice}
                    </p>
                  )}

                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6552]">
                      {phraseDisplayMeta ? (
                        <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5CE8F] bg-[#FBF3DC] px-2.5 py-0.5 text-[11px] font-bold text-[#7A5B10]">
                          <span className="font-arabic-cairo">{phraseDisplayMeta.labelAr}</span>
                          <span aria-hidden="true">·</span>
                          <span>{phraseDisplayMeta.labelEn}</span>
                        </span>
                      ) : (
                        <span className="font-semibold text-[#2D3B22]">{analysis.partOfSpeech}</span>
                      )}
                      {analysis.transliteration && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{analysis.transliteration}</span>
                        </>
                      )}
                    </div>

                    {analysis.simpleArabicMeaning &&
                      (analysis.level === 'intermediate' || analysis.level === 'advanced') && (
                        <p
                          dir="rtl"
                          lang="ar"
                          className="font-arabic-cairo rounded-lg border border-[#E5CE8F]/70 bg-[#FBF3DC]/55 px-2.5 py-1.5 text-xs font-semibold text-[#2D3B22] text-right leading-relaxed"
                        >
                          {applySmartPartialTashkeel(analysis.simpleArabicMeaning)}
                        </p>
                      )}

                    <p className="text-base font-bold text-[#1F2718] leading-snug">
                      {analysis.englishMeaning}
                    </p>

                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-2">
                      <SrsMasteryRing card={savedCard} size="sm" showLabel showDetail />
                      <span className="text-[10px] font-semibold text-[#5A6552] shrink-0">
                        {savedCard
                          ? isPhraseSelection
                            ? 'Saved Phrase Card'
                            : 'In SRS Deck'
                          : isPhraseSelection
                            ? 'Single Phrase Unit'
                            : 'SRS Progress'}
                      </span>
                    </div>
                  </div>

                  {/* Quick Context Tools Row: Compare Polysemy + More AI Examples */}
                  {(onCompare || onFetchMoreExamples) && (
                    <div className="flex flex-wrap items-center gap-2">
                      {onCompare && (
                        <button
                          type="button"
                          onClick={onCompare}
                          disabled={compareState?.loading}
                          aria-pressed={Boolean(compareState?.isOpen)}
                          className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer touch-manipulation disabled:opacity-60 ${
                            compareState?.isOpen
                              ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                              : 'border-[#DCE5D3] bg-[#EEF2E9]/70 text-[#2D3B22] hover:bg-[#EEF2E9]'
                          }`}
                        >
                          {compareState?.loading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Compare</span>
                          <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] opacity-90">
                            مقارنة
                          </span>
                        </button>
                      )}

                      {onFetchMoreExamples && (
                        <button
                          type="button"
                          onClick={onFetchMoreExamples}
                          disabled={extraExamplesLoading}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#E8D7A7] bg-[#FBF3DC]/75 px-3 py-1.5 text-xs font-semibold text-[#7A560B] hover:bg-[#FBF3DC] transition-colors cursor-pointer touch-manipulation disabled:opacity-60"
                        >
                          {extraExamplesLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                          ) : moreExamplesLocked ? (
                            <Lock className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                          )}
                          <span>
                            {extraExamplesLoading ? 'جاري الجلب... · Loading' : 'أمثلة إضافية · More'}
                          </span>
                          {!extraExamplesLoading && moreExamplesLocked && (
                            <span className="rounded-md bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                              {moreExamplesPrice} · Unlock
                            </span>
                          )}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Polysemy & Same-Lesson Context Comparison Panel */}
                  {compareState?.isOpen && (
                    <div className="rounded-xl border border-[#3B4D2B]/30 bg-gradient-to-br from-[#EEF2E9]/85 via-[#FAFBF8] to-[#FBF3DC]/60 p-3 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                          <span className="text-[11px] font-bold uppercase tracking-wide text-[#2D3B22] truncate">
                            Same-Lesson Context Compare
                          </span>
                        </div>
                        {onCloseCompare && (
                          <button
                            type="button"
                            onClick={onCloseCompare}
                            aria-label="Hide context comparison"
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#5A6552] hover:bg-white hover:text-[#1F2718] cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {/* Current sentence */}
                      <div className="rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-2 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#3B4D2B]">
                            Current Sentence · السياق الحالي
                          </span>
                          <button
                            type="button"
                            onClick={() => handlePlayAudio(selection.contextSentence, 'current-ctx')}
                            aria-label={
                              speakingTarget === 'current-ctx'
                                ? 'Stop current sentence audio'
                                : 'Listen to current sentence'
                            }
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
                              speakingTarget === 'current-ctx'
                                ? 'bg-[#2D3B22] text-[#E8B948]'
                                : 'text-[#9A6F14] hover:bg-[#FBF3DC]'
                            }`}
                          >
                            {speakingTarget === 'current-ctx' && audioPhase === 'loading' ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Volume2 className="h-3 w-3" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-base text-[#1F2718] leading-[1.9]">
                          {applySmartPartialTashkeel(selection.contextSentence)}
                        </p>
                        <p className="text-[11px] font-semibold text-[#2D3B22]">
                          Meaning here: {analysis.englishMeaning}
                        </p>
                      </div>

                      {/* Alternate sentence in same lesson */}
                      {compareState.loading ? (
                        <div className="rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-2.5 space-y-1.5" aria-busy="true">
                          <div className="h-3 w-28 rounded bg-[#EEF2E9] animate-pulse" />
                          <div className="h-4 w-full rounded bg-[#DCE5D3] animate-pulse" />
                          <div className="h-3 w-2/3 rounded bg-[#EEF2E9] animate-pulse" />
                        </div>
                      ) : compareState.notFoundInLesson ? (
                        <div className="rounded-lg border border-dashed border-[#D4A338]/60 bg-white/80 px-3 py-2 text-[11px] text-[#5A6552] space-y-0.5">
                          <p className="font-semibold text-[#2D3B22]">
                            This word appears only in this sentence in the current lesson.
                          </p>
                          <p dir="rtl" lang="ar" className="font-arabic-cairo text-right text-[#5A6552]">
                            لم ترد هذه الكلمة في جملة أخرى ضمن هذا الدرس؛ يمكنك استخدام «أمثلة إضافية» لرؤية سياقات جديدة.
                          </p>
                        </div>
                      ) : compareState.error ? (
                        <p className="rounded-lg border border-orange-200 bg-[#FEF2E8] px-2.5 py-2 text-[11px] text-amber-950">
                          {compareState.error}
                        </p>
                      ) : compareState.sentence ? (
                        <div className="rounded-lg border border-[#D4A338]/55 bg-white px-2.5 py-2 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A6F14]">
                              Elsewhere in Lesson · موضع آخر بالدرس
                            </span>
                            <button
                              type="button"
                              onClick={() => handlePlayAudio(compareState.sentence!, 'compare-ctx')}
                              aria-label={
                                speakingTarget === 'compare-ctx'
                                  ? 'Stop alternate sentence audio'
                                  : 'Listen to alternate sentence'
                              }
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors cursor-pointer ${
                                speakingTarget === 'compare-ctx'
                                  ? 'bg-[#2D3B22] text-[#E8B948]'
                                  : 'text-[#9A6F14] hover:bg-[#FBF3DC]'
                              }`}
                            >
                              {speakingTarget === 'compare-ctx' && audioPhase === 'loading' ? (
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <Volume2 className="h-3 w-3" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                          <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-base text-[#1F2718] leading-[1.9]">
                            {applySmartPartialTashkeel(compareState.sentence)}
                          </p>
                          {compareState.analysis && (
                            <div className="space-y-0.5 pt-0.5">
                              <p className="text-[11px] font-semibold text-[#9A6F14]">
                                Meaning there: {compareState.analysis.englishMeaning}
                              </p>
                              {compareState.analysis.partOfSpeech && (
                                <p className="text-[10px] text-[#5A6552]">
                                  Usage: {compareState.analysis.partOfSpeech}
                                  {compareState.analysis.englishMeaning.trim().toLowerCase() !==
                                  analysis.englishMeaning.trim().toLowerCase()
                                    ? ' · Notice how context nuances the translation'
                                    : ' · Consistent meaning across both lesson contexts'}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}

                  {/* Contextual & Polysemous Real-Life Sentences */}
                  {examplesList.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#3B4D2B]">
                          Usage Examples ({examplesList.length})
                        </span>
                        {examplesList.length > 2 && (
                          <span className="text-[10px] font-semibold text-[#9A6F14]">
                            {isAlreadySaved || justSaved
                              ? 'Synced to flashcard'
                              : 'Included in flashcard'}
                          </span>
                        )}
                      </div>

                      {examplesList.map((ex, idx) => {
                        const targetId = `ex-${idx}`;
                        const isPlaying = speakingTarget === targetId;
                        return (
                          <div
                            key={`${idx}-${ex.arabic.slice(0, 16)}`}
                            className="rounded-xl bg-[#FAFBF8] border border-[#DCE5D3] px-3 py-2.5 space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[#9A6F14]">
                                {ex.contextLabel || (idx === 0 ? 'Everyday Context' : 'Alternate Meaning')}
                              </span>
                              <div className="flex items-center gap-1 shrink-0">
                                {onChangeSpeechRate && (
                                  <SpeechSpeedControl
                                    rate={speechRate}
                                    onChange={onChangeSpeechRate}
                                    variant="compact"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => handlePlayAudio(ex.arabic, targetId)}
                                  aria-label={
                                    isPlaying
                                      ? `Stop example ${idx + 1}`
                                      : `Listen to example ${idx + 1}`
                                  }
                                  className={`inline-flex h-10 w-10 sm:h-7 sm:w-7 items-center justify-center rounded-md transition-all cursor-pointer touch-manipulation ${
                                    isPlaying
                                      ? 'bg-[#2D3B22] text-[#E8B948] ring-2 ring-[#DCE5D3]'
                                      : 'text-[#9A6F14] hover:bg-[#FBF3DC]'
                                  }`}
                                >
                                  {isPlaying && audioPhase === 'loading' ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Volume2
                                      className={`h-3.5 w-3.5 ${isPlaying ? 'animate-pulse' : ''}`}
                                      aria-hidden="true"
                                    />
                                  )}
                                </button>
                              </div>
                            </div>
                            <p dir="rtl" lang="ar" className="font-arabic-scheherazade text-lg text-[#1F2718] leading-[2.0]">
                              {applySmartPartialTashkeel(ex.arabic)}
                            </p>
                            <p className="text-xs text-[#5A6552] leading-relaxed">{ex.english}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {extraExamplesNotice && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-[11px] font-medium flex flex-wrap items-center justify-between gap-2 ${
                        extraExamplesNotice.includes('You need')
                          ? 'border-[#E8C97A] bg-[#FEF9EC] text-[#7A540E]'
                          : 'border-[#DCE5D3] bg-[#EEF2E9]/70 text-[#2D3B22]'
                      }`}
                    >
                      <span>{extraExamplesNotice}</span>
                      {extraExamplesNotice.includes('You need') && onOpenDailyMissions && (
                        <button
                          type="button"
                          onClick={onOpenDailyMissions}
                          className="rounded-md bg-[#2D3B22] px-2 py-1 text-[10px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer whitespace-nowrap"
                        >
                          اكسب نقاط · Earn Points
                        </button>
                      )}
                    </div>
                  )}

                  {onFetchMoreExamples && (
                    <button
                      type="button"
                      onClick={onFetchMoreExamples}
                      disabled={extraExamplesLoading}
                      className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#D4A338]/70 bg-[#FBF3DC]/45 px-3 py-2 text-xs font-semibold text-[#7A560B] hover:bg-[#FBF3DC]/80 transition-colors cursor-pointer touch-manipulation disabled:opacity-60"
                    >
                      {extraExamplesLoading ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                          <span>Fetching additional AI contexts...</span>
                        </>
                      ) : (
                        <>
                          {moreExamplesLocked ? (
                            <Lock className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                          ) : (
                            <Plus className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                          )}
                          <span>Fetch More AI Usage Examples</span>
                          <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px]">
                            · أمثلة إضافية
                          </span>
                          {moreExamplesLocked && (
                            <span className="rounded-md bg-[#2D3B22] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FACC15]">
                              {moreExamplesPrice} pts · Unlock
                            </span>
                          )}
                        </>
                      )}
                    </button>
                  )}
                </>
              ) : null}
            </div>

            {/* Sticky Footer: always accessible & visible while scrolling translation or examples */}
            <div
              className={`shrink-0 border-t border-[#DCE5D3] bg-[#FAFBF8]/95 px-4 pt-3 ${
                isMobileSheet ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))]' : 'pb-3'
              }`}
            >
              {isAlreadySaved || justSaved ? (
                <button
                  type="button"
                  onClick={onOpenVocabulary}
                  className="inline-flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9]/70 px-3.5 py-2 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] transition-colors cursor-pointer touch-manipulation"
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#D4A338]" aria-hidden="true" />
                    <span className="truncate">
                      Saved{examplesList.length > 2 ? ` (${examplesList.length} examples)` : ''} · Open 3D Flashcard
                    </span>
                  </span>
                  <span dir="rtl" lang="ar" className="font-arabic-cairo shrink-0 text-[11px] font-bold text-[#3E522D]">
                    عرض البطاقة
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onAddToVocabulary}
                  disabled={savingVocab}
                  className="inline-flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl bg-[#2D3B22] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#3E522D] disabled:opacity-60 transition-colors cursor-pointer touch-manipulation active:scale-[0.98]"
                >
                  {savingVocab ? (
                    <span className="inline-flex w-full items-center justify-center gap-2">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E8B948]" aria-hidden="true" />
                      <span>Building 3D Flashcard...</span>
                    </span>
                  ) : (
                    <>
                      <span dir="ltr" className="inline-flex items-center gap-2 min-w-0">
                        <BookmarkPlus className="h-3.5 w-3.5 shrink-0 text-[#E8B948]" aria-hidden="true" />
                        <span className="truncate">
                          {isPhraseSelection ? 'Add Phrase' : 'Add to Flashcards'}
                          {examplesList.length > 2 ? ` (${examplesList.length} examples)` : ''}
                        </span>
                      </span>
                      <span dir="rtl" lang="ar" className="font-arabic-cairo shrink-0 text-[11px] font-semibold text-[#FEF08A]">
                        {isPhraseSelection ? 'إضافة للكروت' : 'أضف للبطاقات'}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}

