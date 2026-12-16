import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Languages,
  Loader2,
  Pencil,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { Lesson, ProficiencyLevel, WordAnalysis } from '../../types/arabic';
import {
  applySmartPartialTashkeel,
  countArabicWords,
  formatMinimalArabicRoot,
  inferArabicWordType,
  normalizeArabicWord,
  normalizeStandaloneArabicKey,
  normalizeStandaloneVocabWord,
  speakArabic,
  tokenizeArabicParagraph,
} from '../../utils/arabic';
import { stopAllAppAudio } from '../../utils/audioManager';
import { analyzeArabicWordClient, hasInstantLexiconMatch } from '../../utils/geminiClient';
import { getDefaultSpeechRateForLevel } from '../SpeechSpeedControl';

const DRAFT_LEVEL_LABELS: Record<ProficiencyLevel, { ar: string; en: string }> = {
  beginner: { ar: 'مبتدئ', en: 'Beginner' },
  intermediate: { ar: 'متوسط', en: 'Intermediate' },
  advanced: { ar: 'متقدم', en: 'Advanced' },
};

interface AdminDraftsTabProps {
  pendingDrafts: Lesson[];
  analysisCache: Record<string, WordAnalysis>;
  resetSignal: number;
  externalSearchQuery?: string;
  externalLevelFilter?: 'all' | ProficiencyLevel;
  hideInlineLevelFilter?: boolean;
  hideInlineTopStrip?: boolean;
  externalToolsExpanded?: boolean;
  onExternalToolsExpandedChange?: (open: boolean) => void;
  generatingDailyDrafts?: boolean;
  dailyCurriculumNotice?: string | null;
  onApproveDraft?: (lessonId: string) => void;
  onEditDraft?: (updatedLesson: Lesson) => void;
  onDeleteDraft?: (lessonId: string) => void;
  onGenerateDailyDrafts?: () => Promise<void>;
  onGenerateMoreDrafts?: (options: {
    targetLevel: 'all' | ProficiencyLevel;
    count: number;
  }) => Promise<void>;
  onNotice: (message: string | null) => void;
}

export function AdminDraftsTab({
  pendingDrafts,
  analysisCache,
  resetSignal,
  externalSearchQuery = '',
  externalLevelFilter,
  hideInlineLevelFilter = false,
  hideInlineTopStrip = false,
  externalToolsExpanded,
  onExternalToolsExpandedChange,
  generatingDailyDrafts = false,
  dailyCurriculumNotice,
  onApproveDraft,
  onEditDraft,
  onDeleteDraft,
  onGenerateDailyDrafts,
  onGenerateMoreDrafts,
  onNotice,
}: AdminDraftsTabProps) {
  const [draftLevelFilter, setDraftLevelFilter] = useState<'all' | ProficiencyLevel>('all');
  const [moreTargetLevel, setMoreTargetLevel] = useState<'all' | ProficiencyLevel>('all');
  const [moreCount, setMoreCount] = useState<number>(1);
  const [generationControlsExpanded, setGenerationControlsExpanded] = useState(false);
  const [wordInspectionExpanded, setWordInspectionExpanded] = useState(false);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [inspectedWordRaw, setInspectedWordRaw] = useState<string | null>(null);
  const [localWordAnalyses, setLocalWordAnalyses] = useState<Record<string, WordAnalysis>>({});
  const [inspectingWordLoading, setInspectingWordLoading] = useState(false);
  const [isSpeakingDraft, setIsSpeakingDraft] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftTitleArInput, setDraftTitleArInput] = useState('');
  const [draftTitleEnInput, setDraftTitleEnInput] = useState('');
  const [draftLevelInput, setDraftLevelInput] = useState<ProficiencyLevel>('beginner');
  const [draftDescriptionInput, setDraftDescriptionInput] = useState('');
  const [draftTextArInput, setDraftTextArInput] = useState('');
  const [draftDeleteConfirmId, setDraftDeleteConfirmId] = useState<string | null>(null);

  const isToolsExpanded = externalToolsExpanded ?? generationControlsExpanded;
  const setToolsExpanded = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(isToolsExpanded) : next;
    if (onExternalToolsExpandedChange) {
      onExternalToolsExpandedChange(resolved);
    } else {
      setGenerationControlsExpanded(resolved);
    }
  };

  useEffect(() => {
    setEditingDraftId(null);
    setDraftDeleteConfirmId(null);
    setGenerationControlsExpanded(false);
    setWordInspectionExpanded(false);
    setIsSpeakingDraft(false);
  }, [resetSignal]);

  useEffect(() => {
    return () => {
      stopAllAppAudio();
    };
  }, []);

  const activeLevelFilter = externalLevelFilter ?? draftLevelFilter;

  const filteredDrafts = useMemo(() => {
    const q = externalSearchQuery.trim().toLowerCase();
    return pendingDrafts.filter((d) => {
      if (activeLevelFilter !== 'all' && d.level !== activeLevelFilter) {
        return false;
      }
      if (!q) return true;
      return (
        d.titleAr.toLowerCase().includes(q) ||
        d.titleEn.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.textAr.toLowerCase().includes(q) ||
        d.id.toLowerCase().includes(q) ||
        (d.curriculumDate || '').toLowerCase().includes(q)
      );
    });
  }, [pendingDrafts, activeLevelFilter, externalSearchQuery]);

  const activeDraft = useMemo(() => {
    if (filteredDrafts.length === 0) return null;
    if (selectedDraftId) {
      const match = filteredDrafts.find((d) => d.id === selectedDraftId);
      if (match) return match;
    }
    return filteredDrafts[0];
  }, [filteredDrafts, selectedDraftId]);

  const activeDraftIndex = useMemo(() => {
    if (!activeDraft) return -1;
    return filteredDrafts.findIndex((d) => d.id === activeDraft.id);
  }, [filteredDrafts, activeDraft]);

  const extractedDraftWords = useMemo(() => {
    if (!activeDraft) return [] as Array<{ raw: string; normalized: string; key: string }>;
    const seen = new Set<string>();
    const results: Array<{ raw: string; normalized: string; key: string }> = [];
    const formatted = applySmartPartialTashkeel(activeDraft.textAr);
    const paragraphs = formatted.split(/\n+/);
    paragraphs.forEach((p, pIdx) => {
      const tokens = tokenizeArabicParagraph(p, pIdx);
      for (const tok of tokens) {
        if (!tok.isArabicWord || !tok.core) continue;
        const standalone = normalizeStandaloneVocabWord(tok.core) || tok.core;
        const bareKey = normalizeStandaloneArabicKey(standalone);
        if (!bareKey || seen.has(bareKey)) continue;
        if (bareKey.length <= 2 && results.length >= 4) continue;
        seen.add(bareKey);
        results.push({
          raw: tok.core,
          normalized: standalone,
          key: bareKey,
        });
        if (results.length >= 16) return;
      }
    });
    return results;
  }, [activeDraft]);

  const activeInspectedWord = useMemo(() => {
    if (!activeDraft) return null;
    if (inspectedWordRaw) {
      const standalone = normalizeStandaloneVocabWord(inspectedWordRaw) || inspectedWordRaw;
      return {
        raw: inspectedWordRaw,
        normalized: standalone,
        key: normalizeStandaloneArabicKey(standalone),
      };
    }
    return extractedDraftWords[0] ?? null;
  }, [activeDraft, inspectedWordRaw, extractedDraftWords]);

  const findCachedWordAnalysis = (rawWord: string): WordAnalysis | null => {
    const standalone = normalizeStandaloneVocabWord(rawWord) || rawWord;
    const keysToTry = [
      rawWord,
      standalone,
      normalizeArabicWord(rawWord),
      normalizeStandaloneArabicKey(rawWord),
      normalizeStandaloneArabicKey(standalone),
    ].filter(Boolean);

    for (const k of keysToTry) {
      if (localWordAnalyses[k]) return localWordAnalyses[k];
      if (analysisCache[k]) return analysisCache[k];
    }

    const bareTarget = normalizeStandaloneArabicKey(standalone);
    for (const entry of Object.values(localWordAnalyses)) {
      if (normalizeStandaloneArabicKey(entry.word) === bareTarget) return entry;
    }
    for (const entry of Object.values(analysisCache)) {
      if (normalizeStandaloneArabicKey(entry.word) === bareTarget) return entry;
    }
    return null;
  };

  const activeInspectedAnalysis = activeInspectedWord
    ? findCachedWordAnalysis(activeInspectedWord.raw)
    : null;

  const handleInspectDraftWord = async (rawCore: string, forceLookup = false) => {
    setInspectedWordRaw(rawCore);
    if (forceLookup) {
      setWordInspectionExpanded(true);
    }
    if (!activeDraft) return;
    const existing = findCachedWordAnalysis(rawCore);
    if (existing) return;
    if (!forceLookup && !hasInstantLexiconMatch(rawCore)) return;

    setInspectingWordLoading(true);
    try {
      const result = await analyzeArabicWordClient({
        word: rawCore,
        contextSentence: activeDraft.textAr,
        level: activeDraft.level,
      });
      const bareKey = normalizeStandaloneArabicKey(
        normalizeStandaloneVocabWord(rawCore) || rawCore
      );
      setLocalWordAnalyses((prev) => ({
        ...prev,
        [bareKey]: result,
        [rawCore]: result,
      }));
    } finally {
      setInspectingWordLoading(false);
    }
  };

  useEffect(() => {
    setInspectedWordRaw(null);
    setDraftDeleteConfirmId(null);
    stopAllAppAudio();
    setIsSpeakingDraft(false);
  }, [activeDraft?.id]);

  const startEditDraft = (draft: Lesson) => {
    stopAllAppAudio();
    setIsSpeakingDraft(false);
    setDraftDeleteConfirmId(null);
    setEditingDraftId(draft.id);
    setDraftTitleArInput(draft.titleAr);
    setDraftTitleEnInput(draft.titleEn);
    setDraftLevelInput(draft.level);
    setDraftDescriptionInput(draft.description);
    setDraftTextArInput(draft.textAr);
  };

  const handleSaveEditedDraft = (draft: Lesson, publishImmediately: boolean) => {
    stopAllAppAudio();
    setIsSpeakingDraft(false);
    const cleanTextAr = applySmartPartialTashkeel(draftTextArInput.trim() || draft.textAr);
    const cleanTitleAr = applySmartPartialTashkeel(draftTitleArInput.trim() || draft.titleAr);
    const cleanTitleEn = draftTitleEnInput.trim() || draft.titleEn;
    const cleanDesc = draftDescriptionInput.trim() || draft.description;
    const words = countArabicWords(cleanTextAr);

    const updated: Lesson = {
      ...draft,
      titleAr: cleanTitleAr,
      titleEn: cleanTitleEn,
      level: draftLevelInput,
      description: cleanDesc,
      textAr: cleanTextAr,
      readingTimeMinutes: Math.max(1, Math.ceil((words || 45) / 35)),
      status: publishImmediately ? 'published' : 'draft',
      isPublic: publishImmediately ? true : false,
    };

    onEditDraft?.(updated);
    setEditingDraftId(null);
    onNotice(
      publishImmediately
        ? `تم اعتماد ونشر الدرس «${cleanTitleAr}» للجميع · Approved and published "${cleanTitleEn}".`
        : `تم تحديث المسودة «${cleanTitleAr}» · Updated draft "${cleanTitleEn}".`
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Sleek Top Strip / Collapsible Generation Drawer */}
      {(!hideInlineTopStrip || isToolsExpanded || Boolean(dailyCurriculumNotice)) && (
        <div className="border-b border-[#DCE5D3] bg-white shrink-0">
          {!hideInlineTopStrip && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-2">
              {!hideInlineLevelFilter ? (
                <div
                  role="group"
                  aria-label="Filter drafts by level"
                  className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-0.5"
                >
                  {(
                    [
                      { key: 'all', label: 'الكل', count: pendingDrafts.length },
                      {
                        key: 'beginner',
                        label: 'مبتدئ',
                        count: pendingDrafts.filter((d) => d.level === 'beginner').length,
                      },
                      {
                        key: 'intermediate',
                        label: 'متوسط',
                        count: pendingDrafts.filter((d) => d.level === 'intermediate').length,
                      },
                      {
                        key: 'advanced',
                        label: 'متقدم',
                        count: pendingDrafts.filter((d) => d.level === 'advanced').length,
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      aria-pressed={draftLevelFilter === item.key}
                      onClick={() => setDraftLevelFilter(item.key)}
                      className={`min-h-[30px] rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer tabular-nums touch-manipulation ${
                        draftLevelFilter === item.key
                          ? 'bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                          : 'text-[#4A5543] hover:text-[#1F2718]'
                      }`}
                    >
                      <span dir="rtl" lang="ar" className="font-arabic-cairo">
                        {item.label}
                      </span>{' '}
                      <span className="font-mono text-[10px] opacity-85">({item.count})</span>
                    </button>
                  ))}
                </div>
              ) : (
                <span className="text-[11px] font-semibold text-[#4A5543] tabular-nums">
                  المسودات المطابقة: <strong className="font-mono text-[#1F2718]">{filteredDrafts.length}</strong> / {pendingDrafts.length}
                </span>
              )}

              {/* Generation Tools Toggle Button (Collapsed by Default) */}
              <div className="flex items-center gap-2 ms-auto">
                {generatingDailyDrafts && (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#9A6F14]" aria-hidden="true" />
                )}
                <button
                  type="button"
                  aria-expanded={isToolsExpanded}
                  title={
                    isToolsExpanded
                      ? 'إخفاء أدوات التوليد اليومي · Hide Generation Controls'
                      : 'إظهار أدوات التوليد اليومي · Show Generation Controls'
                  }
                  onClick={() => setToolsExpanded((prev) => !prev)}
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer touch-manipulation ${
                    isToolsExpanded
                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                      : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]'
                  }`}
                >
                  <Sparkles
                    className={`h-3 w-3 ${
                      isToolsExpanded ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                    }`}
                    aria-hidden="true"
                  />
                  <span dir="rtl" lang="ar" className="font-arabic-cairo">
                    {isToolsExpanded ? 'إخفاء · Hide' : 'أدوات التوليد · Tools'}
                  </span>
                  {isToolsExpanded ? (
                    <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Collapsible Generation Drawer (Daily + Generate More) */}
          {isToolsExpanded && (
            <div
              className={`${
                hideInlineTopStrip ? '' : 'border-t border-[#EEF2E9] '
              }bg-[#FAFBF8] px-3.5 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2`}
            >
            {onGenerateDailyDrafts && (
              <button
                type="button"
                disabled={generatingDailyDrafts}
                title="توليد مسودات اليوم (نص واحد لكل مستوى) · Generate Today's 3 Drafts"
                onClick={() => void onGenerateDailyDrafts()}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3 py-1 text-[11px] font-bold text-white hover:brightness-110 disabled:opacity-60 shadow-2xs cursor-pointer whitespace-nowrap touch-manipulation"
              >
                {generatingDailyDrafts ? (
                  <Loader2 className="h-3 w-3 animate-spin text-[#FACC15]" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                )}
                <span dir="rtl" lang="ar" className="font-arabic-cairo">
                  {generatingDailyDrafts ? 'جاري التوليد... · Generating' : 'توليد اليوم (3) · Daily (3)'}
                </span>
              </button>
            )}

            {onGenerateMoreDrafts && (
              <div className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-2.5 py-1">
                <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] font-bold text-[#2D3B22]">
                  توليد نصوص أكثر:
                </span>
                <div
                  role="group"
                  aria-label="Target level for additional drafts"
                  className="inline-flex flex-wrap items-center gap-0.5"
                >
                  {(
                    [
                      { key: 'all', label: 'الكل' },
                      { key: 'beginner', label: 'مبتدئ' },
                      { key: 'intermediate', label: 'متوسط' },
                      { key: 'advanced', label: 'متقدم' },
                    ] as const
                  ).map((lvl) => (
                    <button
                      key={lvl.key}
                      type="button"
                      aria-pressed={moreTargetLevel === lvl.key}
                      disabled={generatingDailyDrafts}
                      onClick={() => setMoreTargetLevel(lvl.key)}
                      className={`min-h-[28px] rounded-md px-2 py-1 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 ${
                        moreTargetLevel === lvl.key
                          ? 'bg-[#2D3B22] text-[#FACC15]'
                          : 'text-[#4A5543] hover:text-[#1F2718]'
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
                <span className="h-3.5 w-px bg-[#DCE5D3]" aria-hidden="true" />
                <div
                  role="group"
                  aria-label="Additional drafts count"
                  className="inline-flex flex-wrap items-center gap-0.5"
                >
                  {[1, 2, 3, 5].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      aria-pressed={moreCount === cnt}
                      disabled={generatingDailyDrafts}
                      onClick={() => setMoreCount(cnt)}
                      className={`min-h-[28px] rounded-md px-2 py-1 font-mono text-[11px] font-bold tabular-nums transition-colors cursor-pointer disabled:opacity-60 ${
                        moreCount === cnt
                          ? 'bg-[#FACC15] text-[#1F2718]'
                          : 'text-[#4A5543] hover:text-[#1F2718]'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={generatingDailyDrafts}
                  onClick={() =>
                    void onGenerateMoreDrafts({
                      targetLevel: moreTargetLevel,
                      count: moreCount,
                    })
                  }
                  className="inline-flex min-h-[30px] items-center gap-1 rounded-lg bg-[#EEF2E9] px-2.5 py-1 text-[11px] font-bold text-[#2D3B22] hover:bg-[#DCE5D3] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {generatingDailyDrafts ? (
                    <Loader2 className="h-3 w-3 animate-spin text-[#9A6F14]" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                  )}
                  <span dir="rtl" lang="ar" className="font-arabic-cairo">
                    توليد · Generate
                  </span>
                  <span className="font-mono text-[10px] text-[#4A5543] tabular-nums">
                    ({moreTargetLevel === 'all' ? moreCount * 3 : moreCount})
                  </span>
                </button>
              </div>
            )}
            </div>
          )}

          {dailyCurriculumNotice && (
            <div className="border-t border-[#EEF2E9] bg-[#EEF2E9]/70 px-4 sm:px-5 py-1.5 text-[11px] font-medium text-[#2D3B22]">
              {dailyCurriculumNotice}
            </div>
          )}
        </div>
      )}

      {/* Preview-First Workspace */}
      {filteredDrafts.length === 0 || !activeDraft ? (
        <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-8 flex items-center justify-center">
          <div className="rounded-2xl border border-dashed border-[#DCE5D3] bg-white p-6 sm:p-8 text-center space-y-3 max-w-md w-full">
            <CheckCircle2 className="mx-auto h-7 w-7 text-[#3B4D2B]" aria-hidden="true" />
            <p className="text-sm font-bold text-[#1F2718]">
              لا توجد مسودات معلقة حاليًا · No Pending Drafts
            </p>
            <p className="text-xs text-[#4A5543]">
              Open the generation tools to create new daily drafts or custom texts for any level.
            </p>
            {!isToolsExpanded && (onGenerateDailyDrafts || onGenerateMoreDrafts) && (
              <button
                type="button"
                onClick={() => setToolsExpanded(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-3.5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors cursor-pointer touch-manipulation"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span dir="rtl" lang="ar" className="font-arabic-cairo">
                  أدوات التوليد · Show Tools
                </span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Mobile Draft Switcher Strip */}
          {filteredDrafts.length > 1 && (
            <div className="md:hidden shrink-0 border-b border-[#DCE5D3] bg-[#FAFBF8] px-3 py-1.5 flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous draft"
                onClick={() => {
                  const prevIdx =
                    (activeDraftIndex - 1 + filteredDrafts.length) % filteredDrafts.length;
                  setSelectedDraftId(filteredDrafts[prevIdx].id);
                  setEditingDraftId(null);
                }}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer touch-manipulation"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {filteredDrafts.map((d, idx) => {
                  const selected = d.id === activeDraft.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      aria-current={selected ? 'true' : undefined}
                      onClick={() => {
                        setSelectedDraftId(d.id);
                        setEditingDraftId(null);
                      }}
                      className={`min-h-[32px] shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer max-w-[175px] truncate touch-manipulation ${
                        selected
                          ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                          : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9]'
                      }`}
                    >
                      <span className="font-mono opacity-80 me-1 tabular-nums">{idx + 1}.</span>
                      <span dir="rtl" lang="ar" className="font-arabic-cairo">
                        {d.titleAr}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                aria-label="Next draft"
                onClick={() => {
                  const nextIdx = (activeDraftIndex + 1) % filteredDrafts.length;
                  setSelectedDraftId(filteredDrafts[nextIdx].id);
                  setEditingDraftId(null);
                }}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer touch-manipulation"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Slim Desktop Draft List Rail */}
          <aside className="hidden md:flex md:w-52 lg:w-56 xl:w-60 shrink-0 flex-col border-e border-[#DCE5D3] bg-[#FAFBF8] min-h-0">
            <div className="px-3 py-2 border-b border-[#EEF2E9] text-[11px] font-bold text-[#4A5543] flex items-center justify-between gap-2">
              <span className="truncate">قائمة المسودات · Queue</span>
              <span className="font-mono tabular-nums shrink-0">
                {activeDraftIndex + 1}/{filteredDrafts.length}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-1.5">
              {filteredDrafts.map((draft, idx) => {
                const isSelected = draft.id === activeDraft.id;
                const lvlMeta = DRAFT_LEVEL_LABELS[draft.level];
                const wc = countArabicWords(draft.textAr);
                return (
                  <button
                    key={draft.id}
                    type="button"
                    aria-current={isSelected ? 'true' : undefined}
                    onClick={() => {
                      setSelectedDraftId(draft.id);
                      setEditingDraftId(null);
                    }}
                    className={`w-full rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer space-y-0.5 ${
                      isSelected
                        ? 'border-[#FACC15] bg-[#2D3B22] text-white shadow-xs'
                        : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:border-[#3B4D2B]/40 hover:bg-[#FAFBF8]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 text-[10px]">
                      <span
                        className={`font-bold truncate ${
                          isSelected ? 'text-[#FACC15]' : 'text-[#3B4D2B]'
                        }`}
                      >
                        <span className="font-mono me-1 tabular-nums">#{idx + 1}</span>
                        {lvlMeta.ar}
                      </span>
                      <span
                        className={`font-mono tabular-nums shrink-0 ${
                          isSelected ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                        }`}
                      >
                        {wc}w
                      </span>
                    </div>
                    <p
                      dir="rtl"
                      lang="ar"
                      className={`font-arabic-scheherazade text-[15px] font-bold text-right leading-snug line-clamp-1 ${
                        isSelected ? 'text-white' : 'text-[#2D3B22]'
                      }`}
                    >
                      {applySmartPartialTashkeel(draft.titleAr)}
                    </p>
                    <p
                      className={`text-[10px] leading-snug line-clamp-1 ${
                        isSelected ? 'text-[#DCE5D3]' : 'text-[#4A5543]'
                      }`}
                    >
                      {draft.titleEn}
                    </p>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Spacious Preview & Word Inspection Pane */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-white">
            {editingDraftId === activeDraft.id ? (
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5">
                <div className="space-y-3 rounded-2xl border border-[#3B4D2B]/30 bg-[#FAFBF8] p-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                        العنوان بالعربية
                      </label>
                      <input
                        type="text"
                        dir="rtl"
                        lang="ar"
                        value={draftTitleArInput}
                        onChange={(e) => setDraftTitleArInput(e.target.value)}
                        className="min-h-[38px] w-full rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 font-arabic-scheherazade text-lg text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                        English Title
                      </label>
                      <input
                        type="text"
                        value={draftTitleEnInput}
                        onChange={(e) => setDraftTitleEnInput(e.target.value)}
                        className="min-h-[38px] w-full rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                        Level · المستوى
                      </label>
                      <select
                        value={draftLevelInput}
                        onChange={(e) =>
                          setDraftLevelInput(e.target.value as ProficiencyLevel)
                        }
                        className="min-h-[38px] w-full rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs font-semibold text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                      >
                        <option value="beginner">مبتدئ · Beginner</option>
                        <option value="intermediate">متوسط · Intermediate</option>
                        <option value="advanced">متقدم · Advanced</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                      Description
                    </label>
                    <input
                      type="text"
                      value={draftDescriptionInput}
                      onChange={(e) => setDraftDescriptionInput(e.target.value)}
                      className="min-h-[38px] w-full rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                      Arabic Content · النص العربي
                    </label>
                    <textarea
                      rows={8}
                      dir="rtl"
                      lang="ar"
                      value={draftTextArInput}
                      onChange={(e) => setDraftTextArInput(e.target.value)}
                      className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 font-arabic-scheherazade text-xl leading-[2.1] text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingDraftId(null)}
                      className="min-h-[36px] rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs font-semibold text-[#4A5543] hover:bg-[#EEF2E9] cursor-pointer touch-manipulation"
                    >
                      إلغاء · Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEditedDraft(activeDraft, false)}
                      className="min-h-[36px] rounded-xl border border-[#3B4D2B]/40 bg-[#EEF2E9] px-3.5 py-2 text-xs font-bold text-[#2D3B22] hover:bg-[#DCE5D3]/80 cursor-pointer touch-manipulation"
                    >
                      حفظ كمسودة · Save Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEditedDraft(activeDraft, true)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3.5 py-2 text-xs font-bold text-white hover:brightness-110 cursor-pointer touch-manipulation"
                    >
                      <Send className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                      <span>حفظ ونشر · Save &amp; Publish</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Spacious Scrollable Preview Body */}
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 space-y-3.5">
                  {/* Crisp Preview Header */}
                  <div className="space-y-1.5 border-b border-[#EEF2E9] pb-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#4A5543]">
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#2D3B22] px-2 py-0.5 font-bold text-[#FACC15]">
                          <span dir="rtl" lang="ar" className="font-arabic-cairo">
                            {DRAFT_LEVEL_LABELS[activeDraft.level].ar}
                          </span>
                          <span>· {DRAFT_LEVEL_LABELS[activeDraft.level].en}</span>
                        </span>
                        <span className="font-mono tabular-nums">
                          · {countArabicWords(activeDraft.textAr)} كلمة
                        </span>
                        {activeDraft.curriculumDate && (
                          <span className="font-mono tabular-nums">
                            · {activeDraft.curriculumDate}
                          </span>
                        )}
                        <span className="hidden lg:inline">
                          · {activeDraft.authorName || 'Qalam Curriculum Agent'}
                        </span>
                      </div>

                      <button
                        type="button"
                        aria-pressed={isSpeakingDraft}
                        aria-label={isSpeakingDraft ? 'Stop reading draft' : 'Listen to draft'}
                        onClick={() => {
                          if (isSpeakingDraft) {
                            stopAllAppAudio();
                            setIsSpeakingDraft(false);
                          } else {
                            stopAllAppAudio();
                            setIsSpeakingDraft(true);
                            void speakArabic(activeDraft.textAr, {
                              mode: 'sentence',
                              level: activeDraft.level,
                              naturalPace: activeDraft.level === 'advanced',
                              rate: getDefaultSpeechRateForLevel(activeDraft.level),
                              onEnd: () => setIsSpeakingDraft(false),
                              onError: () => setIsSpeakingDraft(false),
                            });
                          }
                        }}
                        className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-3 py-1 text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                          isSpeakingDraft
                            ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                            : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:bg-[#EEF2E9]'
                        }`}
                      >
                        {isSpeakingDraft ? (
                          <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                        )}
                        <span dir="rtl" lang="ar" className="font-arabic-cairo">
                          {isSpeakingDraft ? 'إيقاف · Stop' : 'استمع · Listen'}
                        </span>
                      </button>
                    </div>

                    <div className="flex flex-col gap-0.5">
                      <h4
                        dir="rtl"
                        lang="ar"
                        className="font-arabic-scheherazade text-xl sm:text-2xl font-bold text-[#2D3B22] text-right leading-[1.55]"
                      >
                        {applySmartPartialTashkeel(activeDraft.titleAr)}
                      </h4>
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <p className="text-xs sm:text-sm font-bold text-[#1F2718]">
                          {activeDraft.titleEn}
                        </p>
                        {activeDraft.description && (
                          <p className="text-[11px] text-[#4A5543]">
                            · {activeDraft.description}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Hero Spacious Readable Arabic Text Area (Interactive Words) */}
                  <div
                    dir="rtl"
                    lang="ar"
                    className="min-h-[220px] sm:min-h-[260px] rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] px-4 sm:px-6 py-4 sm:py-5 font-arabic-scheherazade text-[21px] sm:text-[24px] leading-[2.25] text-[#1F2718] space-y-3.5"
                  >
                    {applySmartPartialTashkeel(activeDraft.textAr)
                      .split(/\n+/)
                      .filter((p) => p.trim().length > 0)
                      .map((paragraph, pIdx) => (
                        <p key={pIdx} className="text-right">
                          {tokenizeArabicParagraph(paragraph, pIdx).map((tok) => {
                            if (tok.isWhitespace) {
                              return <span key={tok.id}>{tok.raw}</span>;
                            }
                            if (!tok.isArabicWord) {
                              return <span key={tok.id}>{tok.raw}</span>;
                            }
                            const tokKey = normalizeStandaloneArabicKey(
                              normalizeStandaloneVocabWord(tok.core) || tok.core
                            );
                            const isWordSelected = activeInspectedWord?.key === tokKey;
                            return (
                              <span key={tok.id}>
                                {tok.leading}
                                <button
                                  type="button"
                                  onClick={() => void handleInspectDraftWord(tok.core, true)}
                                  className={`inline rounded-md px-0.5 transition-colors cursor-pointer ${
                                    isWordSelected
                                      ? 'bg-[#FACC15]/45 text-[#1F2718] ring-1 ring-[#D4A338]'
                                      : 'hover:bg-[#EEF2E9]'
                                  }`}
                                >
                                  {tok.core}
                                </button>
                                {tok.trailing}
                              </span>
                            );
                          })}
                        </p>
                      ))}
                  </div>

                  {/* Streamlined Collapsible Word & Vocabulary Inspection Panel */}
                  <div className="rounded-2xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 sm:px-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-expanded={wordInspectionExpanded}
                        onClick={() => setWordInspectionExpanded((prev) => !prev)}
                        className="inline-flex items-center gap-2 text-xs font-bold text-[#2D3B22] hover:text-[#3B4D2B] cursor-pointer touch-manipulation"
                      >
                        <Languages className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                        <span dir="rtl" lang="ar" className="font-arabic-cairo">
                          فحص المفردات
                        </span>
                        <span className="text-[#4A5543] font-medium">· Word Inspection</span>
                        {extractedDraftWords.length > 0 && (
                          <span className="font-mono text-[10px] text-[#5A6552] tabular-nums">
                            ({extractedDraftWords.length})
                          </span>
                        )}
                        {wordInspectionExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5 text-[#5A6552]" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-[#5A6552]" aria-hidden="true" />
                        )}
                      </button>

                      {activeInspectedWord && (
                        <div className="flex items-center gap-2 text-[11px] text-[#4A5543]">
                          <span
                            dir="rtl"
                            lang="ar"
                            className="font-arabic-scheherazade text-base font-bold text-[#2D3B22]"
                          >
                            {applySmartPartialTashkeel(
                              activeInspectedAnalysis?.wordWithTashkeel ||
                                activeInspectedWord.normalized
                            )}
                          </span>
                          {activeInspectedAnalysis && (
                            <span className="hidden sm:inline truncate max-w-[200px]">
                              — {activeInspectedAnalysis.englishMeaning}
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label="Listen to selected word"
                            onClick={() => {
                              stopAllAppAudio();
                              setIsSpeakingDraft(false);
                              void speakArabic(activeInspectedWord.normalized, {
                                mode: 'word',
                                level: activeDraft.level,
                                naturalPace: activeDraft.level === 'advanced',
                                rate: getDefaultSpeechRateForLevel(activeDraft.level),
                              });
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer touch-manipulation"
                          >
                            <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                          </button>
                        </div>
                      )}
                    </div>

                    {wordInspectionExpanded && (
                      <div className="mt-3 pt-3 border-t border-[#EEF2E9] space-y-2.5">
                        {extractedDraftWords.length > 0 && (
                          <div dir="rtl" className="flex flex-wrap gap-1.5">
                            {extractedDraftWords.map((w) => {
                              const selected = activeInspectedWord?.key === w.key;
                              return (
                                <button
                                  key={w.key}
                                  type="button"
                                  aria-pressed={selected}
                                  onClick={() => void handleInspectDraftWord(w.raw, true)}
                                  className={`min-h-[30px] rounded-lg border px-2.5 py-0.5 font-arabic-scheherazade text-base leading-snug transition-colors cursor-pointer touch-manipulation ${
                                    selected
                                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] font-bold'
                                      : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#1F2718] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]'
                                  }`}
                                >
                                  {applySmartPartialTashkeel(w.normalized)}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {activeInspectedWord && (
                          <div className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="space-y-1 min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  dir="rtl"
                                  lang="ar"
                                  className="font-arabic-scheherazade text-2xl font-bold text-[#2D3B22]"
                                >
                                  {applySmartPartialTashkeel(
                                    activeInspectedAnalysis?.wordWithTashkeel ||
                                      activeInspectedWord.normalized
                                  )}
                                </span>
                                {activeInspectedAnalysis && (
                                  <span className="text-[11px] font-semibold text-[#4A5543]">
                                    · {inferArabicWordType(activeInspectedAnalysis.wordType || activeInspectedAnalysis.partOfSpeech)}
                                    {activeInspectedAnalysis.root
                                      ? ` · الجذر: ${formatMinimalArabicRoot(activeInspectedAnalysis.root)}`
                                      : ''}
                                  </span>
                                )}
                              </div>

                              {activeInspectedAnalysis ? (
                                <p className="text-xs font-semibold text-[#1F2718]">
                                  {activeInspectedAnalysis.englishMeaning}
                                  {activeInspectedAnalysis.transliteration && (
                                    <span className="font-normal text-[#4A5543] ms-2">
                                      ({activeInspectedAnalysis.transliteration})
                                    </span>
                                  )}
                                </p>
                              ) : (
                                <p className="text-[11px] text-[#4A5543]">
                                  Standalone key:{' '}
                                  <span dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#2D3B22]">
                                    {activeInspectedWord.normalized}
                                  </span>
                                </p>
                              )}
                            </div>

                            {!activeInspectedAnalysis && (
                              <button
                                type="button"
                                disabled={inspectingWordLoading}
                                onClick={() =>
                                  void handleInspectDraftWord(activeInspectedWord.raw, true)
                                }
                                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-xl border border-[#3B4D2B]/35 bg-white px-3 py-1.5 text-[11px] font-bold text-[#2D3B22] hover:bg-[#EEF2E9] disabled:opacity-60 whitespace-nowrap cursor-pointer touch-manipulation"
                              >
                                {inspectingWordLoading ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                                ) : (
                                  <Search className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                                )}
                                <span>فحص المعنى · Lookup Meaning</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Always-Reachable Action Footer */}
                <div className="shrink-0 border-t border-[#DCE5D3] bg-[#FAFBF8] px-4 sm:px-5 py-2.5 space-y-2">
                  {draftDeleteConfirmId === activeDraft.id && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs">
                      <span className="font-semibold text-rose-900">
                        Delete this draft permanently?
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setDraftDeleteConfirmId(null)}
                          className="min-h-[34px] rounded-lg border border-[#DCE5D3] bg-white px-3 py-1 font-semibold text-[#4A5543] hover:bg-[#FAFBF8] whitespace-nowrap cursor-pointer touch-manipulation"
                        >
                          إلغاء · Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            stopAllAppAudio();
                            setIsSpeakingDraft(false);
                            onDeleteDraft?.(activeDraft.id);
                            setDraftDeleteConfirmId(null);
                            onNotice(
                              `تم حذف المسودة «${activeDraft.titleAr}» · Draft deleted.`
                            );
                          }}
                          className="min-h-[34px] rounded-lg bg-rose-700 px-3 py-1 font-semibold text-white hover:bg-rose-800 whitespace-nowrap cursor-pointer touch-manipulation"
                        >
                          تأكيد الحذف · Delete
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-[#5A6552] tabular-nums shrink-0">
                      Draft {activeDraftIndex + 1} of {filteredDrafts.length}
                    </span>

                    <div className="flex flex-wrap items-center justify-end gap-1.5 ms-auto">
                      <button
                        type="button"
                        aria-expanded={draftDeleteConfirmId === activeDraft.id}
                        title="حذف المسودة · Delete Draft"
                        onClick={() => {
                          setEditingDraftId(null);
                          setDraftDeleteConfirmId((prev) =>
                            prev === activeDraft.id ? null : activeDraft.id
                          );
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/80 px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>حذف · Delete</span>
                      </button>

                      <button
                        type="button"
                        title="تعديل المسودة · Edit Draft"
                        onClick={() => startEditDraft(activeDraft)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        <Pencil className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                        <span>تعديل · Edit</span>
                      </button>

                      <button
                        type="button"
                        title="اعتماد ونشر الدرس للطلاب · Approve & Publish"
                        onClick={() => {
                          stopAllAppAudio();
                          setIsSpeakingDraft(false);
                          onApproveDraft?.(activeDraft.id);
                          onNotice(
                            `تم اعتماد ونشر الدرس «${activeDraft.titleAr}» للطلاب · Published "${activeDraft.titleEn}".`
                          );
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3 py-1 text-[11px] sm:text-xs font-bold text-[#FEF08A] hover:brightness-110 shadow-xs whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                        <span>اعتماد ونشر · Publish</span>
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
