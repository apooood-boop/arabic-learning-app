import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  ChevronRight,
  Coins,
  GraduationCap,
  Headphones,
  History,
  Home,
  Layers,
  MessageSquareHeart,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
} from 'lucide-react';
import { useLocalStorage } from '../hooks/useLocalStorage';
import { ActiveTab, ProficiencyLevel, VocabCard } from '../types/arabic';

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'qalam_desktop_sidebar_collapsed_v1';

const SIDEBAR_LEVELS: Array<{
  level: ProficiencyLevel;
  ar: string;
  en: string;
}> = [
  { level: 'beginner', ar: 'مبتدئ', en: 'Beginner' },
  { level: 'intermediate', ar: 'متوسط', en: 'Intermediate' },
  { level: 'advanced', ar: 'متقدم', en: 'Advanced' },
];

export interface DesktopSidebarProps {
  activeTab: ActiveTab;
  activeNavSection: 'home' | 'history' | 'levels' | 'vocabulary' | 'exams' | 'listening';
  selectedLevel: ProficiencyLevel;
  onSelectLevel: (level: ProficiencyLevel) => void;
  levelCounts?: Record<ProficiencyLevel, number>;
  pendingDraftsCount?: number;
  onSelectHome: () => void;
  onSelectHistory: () => void;
  onSelectLevels: () => void;
  onSelectTab: (tab: ActiveTab) => void;
  vocabCount: number;
  vocabCards: VocabCard[];
  historyCount: number;
  notesCount: number;
  onOpenNotes: () => void;
  badgesCount?: number;
  onOpenBadges?: () => void;
  canAddContent: boolean;
  onOpenAddLesson: () => void;
  isAdmin: boolean;
  onOpenUserManagement?: () => void;
  isViewingLesson?: boolean;
  rewardPoints?: number;
  onOpenRewardsShop?: () => void;
  onOpenFeedback?: () => void;
}

export function DesktopSidebar({
  activeTab,
  activeNavSection,
  selectedLevel,
  onSelectLevel,
  levelCounts,
  onSelectHome,
  onSelectHistory,
  onSelectLevels,
  onSelectTab,
  vocabCount,
  vocabCards,
  historyCount,
  notesCount,
  onOpenNotes,
  badgesCount = 0,
  onOpenBadges,
  canAddContent,
  onOpenAddLesson,
  isViewingLesson = false,
  rewardPoints = 0,
  onOpenRewardsShop,
  onOpenFeedback,
}: DesktopSidebarProps) {
  const [isCollapsed, setIsCollapsed] = useLocalStorage<boolean>(
    SIDEBAR_COLLAPSED_STORAGE_KEY,
    false
  );

  const [reviewNow, setReviewNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setReviewNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const dueCardsCount = useMemo(
    () =>
      vocabCards.filter((card) =>
        typeof card.nextReviewAt === 'number'
          ? card.nextReviewAt <= reviewNow
          : card.status !== 'learned'
      ).length,
    [vocabCards, reviewNow]
  );
  const hasDueAlert = dueCardsCount > 5;
  const prevDueCountRef = useRef<number>(dueCardsCount);
  const [dueAlertAnimating, setDueAlertAnimating] = useState(false);

  useEffect(() => {
    const prev = prevDueCountRef.current;
    prevDueCountRef.current = dueCardsCount;

    if (prev <= 5 && dueCardsCount > 5) {
      setDueAlertAnimating(true);
      const timer = window.setTimeout(() => setDueAlertAnimating(false), 3000);
      return () => window.clearTimeout(timer);
    }

    if (dueCardsCount <= 5) {
      setDueAlertAnimating(false);
    }
  }, [dueCardsCount]);

  const isHomeActive =
    activeTab === 'lessons' && activeNavSection === 'home' && !isViewingLesson;
  const isLessonsActive =
    (activeTab === 'lessons' && activeNavSection === 'levels') || isViewingLesson;
  const isVocabActive = activeTab === 'vocabulary';
  const isExamsActive = activeTab === 'exams';
  const isListeningActive = activeTab === 'listening';
  const isHistoryActive = activeTab === 'history';

  const activeLevelInfo =
    SIDEBAR_LEVELS.find((l) => l.level === selectedLevel) ?? SIDEBAR_LEVELS[0];

  return (
    <aside
      dir="ltr"
      aria-label="Primary sections sidebar"
      className={`hidden md:flex shrink-0 flex-col border-r border-[#DCE5D3] bg-[#F4F6F0]/95 backdrop-blur-xs sticky top-[calc(4rem+env(safe-area-inset-top))] h-[calc(100dvh-4rem-env(safe-area-inset-top))] transition-[width] duration-200 ease-out z-20 ${
        isCollapsed ? 'w-[74px]' : 'w-64'
      }`}
    >
      {/* Top Collapse / Expand Control */}
      <div
        className={`flex items-center border-b border-[#DCE5D3] px-3 py-2.5 ${
          isCollapsed ? 'justify-center' : 'justify-between gap-2'
        }`}
      >
        {!isCollapsed && (
          <div className="min-w-0">
            <p
              dir="rtl"
              lang="ar"
              className="font-arabic-cairo text-xs font-bold text-[#2D3B22] truncate"
            >
              الأقسام الرئيسية
            </p>
            <p className="text-[10px] font-medium text-[#5A6552] truncate">
              Main Sections
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => setIsCollapsed((prev) => !prev)}
          aria-expanded={!isCollapsed}
          aria-label={
            isCollapsed
              ? 'توسيع القائمة الجانبية · Expand sidebar'
              : 'طي القائمة الجانبية · Collapse sidebar'
          }
          title={
            isCollapsed
              ? 'توسيع القائمة الجانبية · Expand sidebar'
              : 'طي القائمة الجانبية · Collapse sidebar'
          }
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCE5D3] bg-white text-[#2D3B22] shadow-2xs hover:border-[#3E522D]/50 hover:bg-[#EEF2E9] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338]"
        >
          {isCollapsed ? (
            <PanelLeftOpen className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Scrollable Navigation Links */}
      <nav
        aria-label="Workspace sections"
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-2.5 py-3 space-y-1.5"
      >
        {/* Home */}
        <button
          type="button"
          onClick={onSelectHome}
          aria-current={isHomeActive ? 'page' : undefined}
          title="الرئيسية · Home"
          className={`group flex w-full items-center rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
            isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
          } ${
            isHomeActive
              ? 'bg-[#2D3B22] text-[#FAFBF8] shadow-xs'
              : 'text-[#2D3B22] hover:bg-[#E7EDE0]'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Home
              className={`h-4.5 w-4.5 shrink-0 ${
                isHomeActive ? 'text-[#FACC15]' : 'text-[#3E522D]'
              }`}
              aria-hidden="true"
            />
            {!isCollapsed && (
              <span className="flex flex-col items-start min-w-0">
                <span
                  dir="rtl"
                  lang="ar"
                  className={`font-arabic-cairo text-[13px] font-bold leading-tight truncate ${
                    isHomeActive ? 'text-[#FEF08A]' : 'text-[#1F2718]'
                  }`}
                >
                  الرئيسية
                </span>
                <span
                  className={`text-[10px] leading-tight truncate ${
                    isHomeActive ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                  }`}
                >
                  Home Overview
                </span>
              </span>
            )}
          </span>
          {!isCollapsed && isHomeActive && (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#FACC15]" aria-hidden="true" />
          )}
        </button>

        {/* Lessons + Quick Level Switcher */}
        <div
          className={`rounded-xl transition-colors ${
            isLessonsActive && !isCollapsed
              ? 'bg-[#E9EFE2]/80 border border-[#CFE0C3] p-1 space-y-1'
              : ''
          }`}
        >
          <button
            type="button"
            onClick={onSelectLevels}
            aria-current={isLessonsActive ? 'page' : undefined}
            title={`الدروس · Lessons (${activeLevelInfo.ar})`}
            className={`group relative flex w-full items-center rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
              isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
            } ${
              isLessonsActive
                ? 'bg-[#2D3B22] text-[#FAFBF8] shadow-xs'
                : 'text-[#2D3B22] hover:bg-[#E7EDE0]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <BookOpen
                className={`h-4.5 w-4.5 shrink-0 ${
                  isLessonsActive ? 'text-[#FACC15]' : 'text-[#3E522D]'
                }`}
                aria-hidden="true"
              />
              {!isCollapsed && (
                <span className="flex flex-col items-start min-w-0">
                  <span
                    dir="rtl"
                    lang="ar"
                    className={`font-arabic-cairo text-[13px] font-bold leading-tight truncate ${
                      isLessonsActive ? 'text-[#FEF08A]' : 'text-[#1F2718]'
                    }`}
                  >
                    الدروس
                  </span>
                  <span
                    className={`text-[10px] leading-tight truncate ${
                      isLessonsActive ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                    }`}
                  >
                    Lessons · {activeLevelInfo.ar}
                  </span>
                </span>
              )}
            </span>

            {!isCollapsed && (
              <span
                dir="rtl"
                lang="ar"
                className={`rounded-md px-1.5 py-0.5 font-arabic-cairo text-[10px] font-bold shrink-0 ${
                  isLessonsActive
                    ? 'bg-[#16200F] text-[#FACC15] border border-[#FACC15]/40'
                    : 'bg-white border border-[#DCE5D3] text-[#2D3B22]'
                }`}
              >
                {activeLevelInfo.ar}
              </span>
            )}
          </button>

          {!isCollapsed && (
            <div
              role="group"
              aria-label="تبديل مستوى الدروس · Switch lesson level"
              className="grid grid-cols-3 gap-1 px-0.5 pt-0.5"
            >
              {SIDEBAR_LEVELS.map((lvl) => {
                const selected = selectedLevel === lvl.level;
                const count = levelCounts?.[lvl.level];
                return (
                  <button
                    key={lvl.level}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      onSelectLevel(lvl.level);
                      onSelectLevels();
                    }}
                    title={`${lvl.ar} · ${lvl.en}${typeof count === 'number' ? ` (${count})` : ''}`}
                    className={`flex flex-col items-center justify-center rounded-lg border px-1 py-1 text-center transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#3E522D] bg-white text-[#2D3B22] font-bold shadow-2xs'
                        : 'border-transparent bg-transparent text-[#5A6552] hover:bg-white/70 hover:text-[#1F2718]'
                    }`}
                  >
                    <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] leading-tight">
                      {lvl.ar}
                    </span>
                    {typeof count === 'number' && (
                      <span className="font-mono text-[9px] tabular-nums opacity-75">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Vocabulary */}
        <button
          type="button"
          onClick={() => onSelectTab('vocabulary')}
          aria-current={isVocabActive ? 'page' : undefined}
          title={
            hasDueAlert
              ? `مفرداتي · Vocabulary (${dueCardsCount} due for review)`
              : `مفرداتي · Vocabulary (${vocabCount})`
          }
          className={`group relative flex w-full items-center rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
            isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
          } ${
            isVocabActive
              ? 'bg-[#2D3B22] text-[#FAFBF8] shadow-xs'
              : 'text-[#2D3B22] hover:bg-[#E7EDE0]'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Layers
              className={`h-4.5 w-4.5 shrink-0 ${
                isVocabActive ? 'text-[#FACC15]' : 'text-[#3E522D]'
              }`}
              aria-hidden="true"
            />
            {!isCollapsed && (
              <span className="flex flex-col items-start min-w-0">
                <span
                  dir="rtl"
                  lang="ar"
                  className={`font-arabic-cairo text-[13px] font-bold leading-tight truncate ${
                    isVocabActive ? 'text-[#FEF08A]' : 'text-[#1F2718]'
                  }`}
                >
                  مفرداتي
                </span>
                <span
                  className={`text-[10px] leading-tight truncate ${
                    isVocabActive ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                  }`}
                >
                  Vocabulary &amp; SRS
                </span>
              </span>
            )}
          </span>

          {isCollapsed ? (
            hasDueAlert && (
              <span
                aria-label={`${dueCardsCount} cards due`}
                className="absolute top-1.5 right-1.5 h-2.5 w-2.5 rounded-full bg-[#D4A338] ring-2 ring-[#F4F6F0]"
              />
            )
          ) : (
            <span className="flex items-center gap-1 shrink-0">
              {hasDueAlert && (
                <span
                  aria-label={`${dueCardsCount} flashcards due for review`}
                  className={`inline-flex items-center gap-0.5 rounded-full bg-[#FACC15] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-[#1F2718] ${
                    dueAlertAnimating ? 'animate-due-badge-attention' : ''
                  }`}
                >
                  <Bell
                    className={`h-2.5 w-2.5 fill-[#1F2718]/15 ${
                      dueAlertAnimating ? 'animate-due-bell-ring' : ''
                    }`}
                    aria-hidden="true"
                  />
                  <span>{dueCardsCount}</span>
                </span>
              )}
              {vocabCount > 0 && (
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                    isVocabActive
                      ? 'bg-[#16200F] text-[#FACC15]'
                      : 'bg-white border border-[#DCE5D3] text-[#2D3B22]'
                  }`}
                >
                  {vocabCount}
                </span>
              )}
            </span>
          )}
        </button>

        {/* Exams */}
        <button
          type="button"
          onClick={() => onSelectTab('exams')}
          aria-current={isExamsActive ? 'page' : undefined}
          title="الامتحانات · Exams"
          className={`group flex w-full items-center rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
            isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
          } ${
            isExamsActive
              ? 'bg-[#2D3B22] text-[#FAFBF8] shadow-xs'
              : 'text-[#2D3B22] hover:bg-[#E7EDE0]'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <GraduationCap
              className={`h-4.5 w-4.5 shrink-0 ${
                isExamsActive ? 'text-[#FACC15]' : 'text-[#3E522D]'
              }`}
              aria-hidden="true"
            />
            {!isCollapsed && (
              <span className="flex flex-col items-start min-w-0">
                <span
                  dir="rtl"
                  lang="ar"
                  className={`font-arabic-cairo text-[13px] font-bold leading-tight truncate ${
                    isExamsActive ? 'text-[#FEF08A]' : 'text-[#1F2718]'
                  }`}
                >
                  الامتحانات
                </span>
                <span
                  className={`text-[10px] leading-tight truncate ${
                    isExamsActive ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                  }`}
                >
                  Adaptive Exams
                </span>
              </span>
            )}
          </span>
        </button>

        {/* Listening & Pronunciation */}
        <button
          type="button"
          onClick={() => onSelectTab('listening')}
          aria-current={isListeningActive ? 'page' : undefined}
          title="الاستماع والنطق · Listening & Pronunciation"
          className={`group flex w-full items-center rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
            isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
          } ${
            isListeningActive
              ? 'bg-[#2D3B22] text-[#FAFBF8] shadow-xs'
              : 'text-[#2D3B22] hover:bg-[#E7EDE0]'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Headphones
              className={`h-4.5 w-4.5 shrink-0 ${
                isListeningActive ? 'text-[#FACC15]' : 'text-[#3E522D]'
              }`}
              aria-hidden="true"
            />
            {!isCollapsed && (
              <span className="flex flex-col items-start min-w-0">
                <span
                  dir="rtl"
                  lang="ar"
                  className={`font-arabic-cairo text-[13px] font-bold leading-tight truncate ${
                    isListeningActive ? 'text-[#FEF08A]' : 'text-[#1F2718]'
                  }`}
                >
                  الاستماع والنطق
                </span>
                <span
                  className={`text-[10px] leading-tight truncate ${
                    isListeningActive ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                  }`}
                >
                  Audio Studio
                </span>
              </span>
            )}
          </span>
        </button>

        <div className="my-2 border-t border-[#DCE5D3]" aria-hidden="true" />

        {/* Reading History */}
        <button
          type="button"
          onClick={onSelectHistory}
          aria-current={isHistoryActive ? 'page' : undefined}
          title={`سجل القراءة · Reading History${historyCount > 0 ? ` (${historyCount})` : ''}`}
          className={`group flex w-full items-center rounded-xl transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
            isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
          } ${
            isHistoryActive
              ? 'bg-[#2D3B22] text-[#FAFBF8] shadow-xs'
              : 'text-[#2D3B22] hover:bg-[#E7EDE0]'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <History
              className={`h-4.5 w-4.5 shrink-0 ${
                isHistoryActive ? 'text-[#FACC15]' : 'text-[#3E522D]'
              }`}
              aria-hidden="true"
            />
            {!isCollapsed && (
              <span className="flex flex-col items-start min-w-0">
                <span
                  dir="rtl"
                  lang="ar"
                  className={`font-arabic-cairo text-[13px] font-bold leading-tight truncate ${
                    isHistoryActive ? 'text-[#FEF08A]' : 'text-[#1F2718]'
                  }`}
                >
                  سجل القراءة
                </span>
                <span
                  className={`text-[10px] leading-tight truncate ${
                    isHistoryActive ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                  }`}
                >
                  Reading History
                </span>
              </span>
            )}
          </span>

          {!isCollapsed && historyCount > 0 && (
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                isHistoryActive
                  ? 'bg-[#16200F] text-[#FACC15]'
                  : 'bg-white border border-[#DCE5D3] text-[#2D3B22]'
              }`}
            >
              {historyCount}
            </span>
          )}
        </button>

        {/* My Notes */}
        <button
          type="button"
          onClick={onOpenNotes}
          title={`ملاحظاتي · My Notes${notesCount > 0 ? ` (${notesCount})` : ''}`}
          className={`group relative flex w-full items-center rounded-xl transition-all cursor-pointer text-[#2D3B22] hover:bg-[#E7EDE0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
            isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
          }`}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <NotebookPen className="h-4.5 w-4.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
            {!isCollapsed && (
              <span className="flex flex-col items-start min-w-0">
                <span
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-[13px] font-bold leading-tight text-[#1F2718] truncate"
                >
                  ملاحظاتي
                </span>
                <span className="text-[10px] leading-tight text-[#5A6552] truncate">
                  Study Notes
                </span>
              </span>
            )}
          </span>

          {!isCollapsed && notesCount > 0 && (
            <span className="rounded-md border border-[#E5CE8F] bg-[#FBF3DC] px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#7A5B10]">
              {notesCount}
            </span>
          )}
        </button>

        {/* Streak Badges */}
        {onOpenBadges && (
          <button
            type="button"
            onClick={onOpenBadges}
            title={`الأوسمة · Streak Badges${badgesCount > 0 ? ` (${badgesCount})` : ''}`}
            className={`group relative flex w-full items-center rounded-xl transition-all cursor-pointer text-[#2D3B22] hover:bg-[#E7EDE0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
              isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Award className="h-4.5 w-4.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              {!isCollapsed && (
                <span className="flex flex-col items-start min-w-0">
                  <span
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-cairo text-[13px] font-bold leading-tight text-[#1F2718] truncate"
                  >
                    الأوسمة
                  </span>
                  <span className="text-[10px] leading-tight text-[#5A6552] truncate">
                    Streak Badges
                  </span>
                </span>
              )}
            </span>

            {!isCollapsed && badgesCount > 0 && (
              <span className="rounded-md border border-[#E5CE8F] bg-[#FBF3DC] px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#7A5B10]">
                {badgesCount}
              </span>
            )}
          </button>
        )}

        {/* Rewards Shop */}
        {onOpenRewardsShop && (
          <button
            type="button"
            onClick={onOpenRewardsShop}
            title={`متجر المكافآت · Rewards (${rewardPoints} pts)`}
            className={`group relative flex w-full items-center rounded-xl transition-all cursor-pointer text-[#2D3B22] hover:bg-[#FBF3DC]/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
              isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Coins className="h-4.5 w-4.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              {!isCollapsed && (
                <span className="flex flex-col items-start min-w-0">
                  <span
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-cairo text-[13px] font-bold leading-tight text-[#1F2718] truncate"
                  >
                    متجر المكافآت
                  </span>
                  <span className="text-[10px] leading-tight text-[#5A6552] truncate">
                    Rewards Shop
                  </span>
                </span>
              )}
            </span>

            {!isCollapsed && (
              <span className="rounded-md border border-[#E5CE8F] bg-[#FBF3DC] px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#7A5B10]">
                {rewardPoints}
              </span>
            )}
          </button>
        )}

        {/* Feedback / Suggestions */}
        {onOpenFeedback && (
          <button
            type="button"
            onClick={onOpenFeedback}
            title="إرسال اقتراح أو بلاغ · Feedback"
            className={`group relative flex w-full items-center rounded-xl transition-all cursor-pointer text-[#2D3B22] hover:bg-[#E7EDE0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A338] ${
              isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <MessageSquareHeart className="h-4.5 w-4.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
              {!isCollapsed && (
                <span className="flex flex-col items-start min-w-0">
                  <span
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-cairo text-[13px] font-bold leading-tight text-[#1F2718] truncate"
                  >
                    اقتراح أو بلاغ
                  </span>
                  <span className="text-[10px] leading-tight text-[#5A6552] truncate">
                    Feedback &amp; Report
                  </span>
                </span>
              )}
            </span>
          </button>
        )}
      </nav>

      {/* Bottom Compact Utility Action */}
      {canAddContent && (
        <div className="border-t border-[#DCE5D3] p-2.5 bg-[#EEF2E9]/70">
          <button
            type="button"
            onClick={onOpenAddLesson}
            title="إضافة نص · Add Text"
            className={`flex w-full items-center rounded-xl border border-[#D4A338]/55 bg-gradient-to-r from-[#D4A338] to-[#E8B948] font-bold text-[#1F2718] shadow-2xs hover:brightness-105 transition-all cursor-pointer ${
              isCollapsed ? 'justify-center px-2 py-2.5' : 'justify-center gap-1.5 px-3 py-2 text-xs'
            }`}
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!isCollapsed && (
              <span className="truncate">
                <span className="font-arabic-cairo">إضافة نص</span>{' '}
                <span className="font-semibold text-[#3B4D2B]">· Add Text</span>
              </span>
            )}
          </button>
        </div>
      )}
    </aside>
  );
}
