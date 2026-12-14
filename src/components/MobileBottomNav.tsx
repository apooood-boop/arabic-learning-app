import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  CheckCircle2,
  Coins,
  GraduationCap,
  Headphones,
  History,
  Home,
  Layers,
  LayoutGrid,
  MessageSquareHeart,
  NotebookPen,
  Plus,
  X,
} from 'lucide-react';
import { ActiveTab, ProficiencyLevel, VocabCard } from '../types/arabic';

const MOBILE_LEVEL_META: Array<{
  level: ProficiencyLevel;
  ar: string;
  en: string;
}> = [
  { level: 'beginner', ar: 'مبتدئ', en: 'Beginner' },
  { level: 'intermediate', ar: 'متوسط', en: 'Intermediate' },
  { level: 'advanced', ar: 'متقدم', en: 'Advanced' },
];

export interface MobileBottomNavProps {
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
  onExitLesson?: () => void;
  rewardPoints?: number;
  onOpenRewardsShop?: () => void;
  onOpenFeedback?: () => void;
}

export function MobileBottomNav({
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
  onExitLesson,
  rewardPoints = 0,
  onOpenRewardsShop,
  onOpenFeedback,
}: MobileBottomNavProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);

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

  useEffect(() => {
    setMoreOpen(false);
  }, [activeTab, activeNavSection, isViewingLesson]);

  useEffect(() => {
    if (!moreOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        sheetRef.current &&
        !sheetRef.current.contains(target) &&
        navRef.current &&
        !navRef.current.contains(target)
      ) {
        setMoreOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [moreOpen]);

  const isHomeActive =
    activeTab === 'lessons' && activeNavSection === 'home' && !isViewingLesson;
  const isLessonsActive =
    (activeTab === 'lessons' && activeNavSection === 'levels') || isViewingLesson;
  const isVocabActive = activeTab === 'vocabulary';
  const isExamsActive = activeTab === 'exams';
  const isMoreSectionActive =
    moreOpen || activeTab === 'listening' || activeTab === 'history';

  return (
    <>
      {moreOpen && (
        <div
          aria-hidden="true"
          onClick={() => setMoreOpen(false)}
          className="fixed inset-0 z-30 bg-[#182111]/45 backdrop-blur-[1px] md:hidden"
        />
      )}

      {moreOpen && (
        <div
          ref={sheetRef}
          role="dialog"
          aria-label="المزيد من الأقسام والخيارات"
          dir="ltr"
          className="animate-popover-in fixed inset-x-3 bottom-[calc(4.15rem+env(safe-area-inset-bottom))] z-40 md:hidden rounded-2xl border border-[#3E522D] bg-[#24301B] p-3 text-[#FAFBF8] shadow-2xl space-y-3"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-2 px-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#FEF08A]">
              <LayoutGrid className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
              <span className="font-arabic-cairo">أقسام إضافية</span>
              <span className="text-[#DCE5D3]/75 font-sans">· More</span>
            </div>
            <button
              type="button"
              onClick={() => setMoreOpen(false)}
              aria-label="إغلاق القائمة"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#DCE5D3] hover:bg-white/10 hover:text-white cursor-pointer touch-manipulation"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onSelectTab('listening');
              }}
              className={`flex min-h-[44px] items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer touch-manipulation ${
                activeTab === 'listening'
                  ? 'border-[#FACC15] bg-[#3B4D2B] text-[#FEF08A]'
                  : 'border-white/12 bg-[#16200F]/70 text-[#FAFBF8] hover:border-[#FACC15]/60'
              }`}
            >
              <Headphones className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
              <span className="font-arabic-cairo leading-tight">الاستماع · Audio</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onSelectHistory();
              }}
              className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer touch-manipulation ${
                activeTab === 'history'
                  ? 'border-[#FACC15] bg-[#3B4D2B] text-[#FEF08A]'
                  : 'border-white/12 bg-[#16200F]/70 text-[#FAFBF8] hover:border-[#FACC15]/60'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <History className="h-4 w-4 shrink-0 text-[#DCE5D3]" aria-hidden="true" />
                <span className="font-arabic-cairo leading-tight">سجل القراءة · History</span>
              </span>
              {historyCount > 0 && (
                <span className="font-mono text-[11px] font-bold text-[#FACC15] tabular-nums shrink-0">
                  {historyCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                onOpenNotes();
              }}
              className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-white/12 bg-[#16200F]/70 px-3 py-2 text-left text-xs font-semibold text-[#FAFBF8] hover:border-[#FACC15]/60 transition-colors cursor-pointer touch-manipulation"
            >
              <span className="flex items-center gap-2 min-w-0">
                <NotebookPen className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
                <span className="font-arabic-cairo leading-tight">ملاحظاتي · Notes</span>
              </span>
              {notesCount > 0 && (
                <span className="font-mono text-[11px] font-bold text-[#FACC15] tabular-nums shrink-0">
                  {notesCount}
                </span>
              )}
            </button>

            {onOpenBadges && (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenBadges();
                }}
                className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-white/12 bg-[#16200F]/70 px-3 py-2 text-left text-xs font-semibold text-[#FAFBF8] hover:border-[#FACC15]/60 transition-colors cursor-pointer touch-manipulation"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Award className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
                  <span className="font-arabic-cairo leading-tight">الأوسمة · Badges</span>
                </span>
                {badgesCount > 0 && (
                  <span className="font-mono text-[11px] font-bold text-[#FACC15] tabular-nums shrink-0">
                    {badgesCount}
                  </span>
                )}
              </button>
            )}

            {onOpenRewardsShop && (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenRewardsShop();
                }}
                className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-[#FACC15]/40 bg-[#16200F]/85 px-3 py-2 text-left text-xs font-semibold text-[#FEF08A] hover:border-[#FACC15] transition-colors cursor-pointer touch-manipulation"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Coins className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
                  <span className="font-arabic-cairo leading-tight">المكافآت · Rewards</span>
                </span>
                <span className="font-mono text-[11px] font-bold text-[#FACC15] tabular-nums shrink-0">
                  {rewardPoints}
                </span>
              </button>
            )}

            {canAddContent && (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenAddLesson();
                }}
                className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#D4A338]/55 bg-[#D4A338]/20 px-3 py-2 text-left text-xs font-bold text-[#FEF08A] hover:bg-[#D4A338]/30 transition-colors cursor-pointer touch-manipulation"
              >
                <Plus className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
                <span className="font-arabic-cairo leading-tight">إضافة نص · Add</span>
              </button>
            )}

            {onOpenFeedback && (
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenFeedback();
                }}
                className="flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-[#16200F]/80 px-3 py-2 text-left text-xs font-semibold text-[#FAFBF8] hover:border-[#FACC15]/60 transition-colors cursor-pointer touch-manipulation col-span-full"
              >
                <MessageSquareHeart className="h-4 w-4 shrink-0 text-[#FACC15]" aria-hidden="true" />
                <span className="font-arabic-cairo leading-tight">
                  إرسال اقتراح أو بلاغ · Feedback
                </span>
              </button>
            )}
          </div>

          <div className="border-t border-white/10 pt-2.5 space-y-1.5">
            <p className="px-1 text-[11px] font-medium text-[#DCE5D3]/85">
              المستوى · Lesson Level
            </p>
            <div className="grid grid-cols-3 gap-2">
              {MOBILE_LEVEL_META.map((item) => {
                const isSelected = selectedLevel === item.level;
                const count = levelCounts?.[item.level];
                return (
                  <button
                    key={item.level}
                    type="button"
                    onClick={() => {
                      onSelectLevel(item.level);
                      onSelectLevels();
                      setMoreOpen(false);
                    }}
                    className={`flex min-h-[44px] flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition-colors cursor-pointer touch-manipulation ${
                      isSelected
                        ? 'border-[#FACC15] bg-[#3B4D2B] text-white'
                        : 'border-white/15 bg-[#16200F]/60 text-[#DCE5D3] hover:bg-white/10'
                    }`}
                  >
                    <span
                      dir="rtl"
                      lang="ar"
                      className={`font-arabic-cairo text-xs font-bold flex items-center gap-1 ${
                        isSelected ? 'text-[#FACC15]' : 'text-white'
                      }`}
                    >
                      <span>{item.ar}</span>
                      {isSelected && (
                        <CheckCircle2 className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                      )}
                    </span>
                    <span className="text-[10px] font-medium opacity-85">
                      {item.en}
                      {typeof count === 'number' ? ` (${count})` : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <nav
        ref={navRef}
        dir="ltr"
        aria-label="Mobile bottom navigation"
        className="fixed bottom-0 inset-x-0 z-30 md:hidden border-t border-[#3E522D]/90 bg-[#16200F]/95 backdrop-blur-md text-[#FAFBF8] pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_-8px_rgba(16,24,10,0.55)]"
      >
        <div className="mx-auto grid h-[58px] max-w-lg grid-cols-5 items-stretch px-1.5">
          {/* 1. Home */}
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              onSelectHome();
            }}
            aria-current={isHomeActive ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors cursor-pointer touch-manipulation ${
              isHomeActive
                ? 'text-[#FACC15]'
                : 'text-[#DCE5D3] hover:text-white'
            }`}
          >
            {isHomeActive && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#FACC15]"
              />
            )}
            <Home className="h-4.5 w-4.5" aria-hidden="true" />
            <span className="font-arabic-cairo text-[10px] font-bold leading-none">
              الرئيسية
            </span>
          </button>

          {/* 2. Lessons */}
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              if (isViewingLesson && onExitLesson) {
                onExitLesson();
              } else {
                onSelectLevels();
              }
            }}
            aria-current={isLessonsActive ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors cursor-pointer touch-manipulation ${
              isLessonsActive
                ? 'text-[#FACC15]'
                : 'text-[#DCE5D3] hover:text-white'
            }`}
          >
            {isLessonsActive && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#FACC15]"
              />
            )}
            <BookOpen className="h-4.5 w-4.5" aria-hidden="true" />
            <span className="font-arabic-cairo text-[10px] font-bold leading-none">
              الدروس
            </span>
          </button>

          {/* 3. Vocabulary */}
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              onSelectTab('vocabulary');
            }}
            aria-current={isVocabActive ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors cursor-pointer touch-manipulation ${
              isVocabActive
                ? 'text-[#FACC15]'
                : 'text-[#DCE5D3] hover:text-white'
            }`}
          >
            {isVocabActive && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#FACC15]"
              />
            )}
            <div className="relative">
              <Layers className="h-4.5 w-4.5" aria-hidden="true" />
              {hasDueAlert ? (
                <span
                  aria-label={`${dueCardsCount} flashcards due`}
                  className="absolute -top-1.5 -right-2.5 inline-flex items-center gap-0.5 rounded-full bg-[#FACC15] px-1 py-0.2 font-mono text-[8px] font-bold leading-tight tabular-nums text-[#1F2718]"
                >
                  <Bell className="h-2 w-2 fill-[#1F2718]/20" aria-hidden="true" />
                  {dueCardsCount}
                </span>
              ) : (
                vocabCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 rounded-full bg-[#3B4D2B] border border-[#FACC15]/40 px-1 font-mono text-[8px] font-bold leading-tight tabular-nums text-[#FEF08A]">
                    {vocabCount}
                  </span>
                )
              )}
            </div>
            <span className="font-arabic-cairo text-[10px] font-bold leading-none">
              مفرداتي
            </span>
          </button>

          {/* 4. Exams */}
          <button
            type="button"
            onClick={() => {
              setMoreOpen(false);
              onSelectTab('exams');
            }}
            aria-current={isExamsActive ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors cursor-pointer touch-manipulation ${
              isExamsActive
                ? 'text-[#FACC15]'
                : 'text-[#DCE5D3] hover:text-white'
            }`}
          >
            {isExamsActive && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#FACC15]"
              />
            )}
            <GraduationCap className="h-4.5 w-4.5" aria-hidden="true" />
            <span className="font-arabic-cairo text-[10px] font-bold leading-none">
              الامتحانات
            </span>
          </button>

          {/* 5. More (Listening, Notes, History, Level Switcher, Admin) */}
          <button
            type="button"
            onClick={() => setMoreOpen((prev) => !prev)}
            aria-expanded={moreOpen}
            aria-label="المزيد من الأقسام والخيارات"
            className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors cursor-pointer touch-manipulation ${
              isMoreSectionActive
                ? 'text-[#FACC15]'
                : 'text-[#DCE5D3] hover:text-white'
            }`}
          >
            {isMoreSectionActive && !moreOpen && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-3 h-0.5 rounded-full bg-[#FACC15]"
              />
            )}
            <div className="relative">
              <LayoutGrid className="h-4.5 w-4.5" aria-hidden="true" />
              {notesCount > 0 && (
                <span className="absolute -top-1.5 -right-2 rounded-full bg-[#FACC15] px-1 font-mono text-[8px] font-bold leading-tight tabular-nums text-[#1F2718]">
                  {notesCount}
                </span>
              )}
            </div>
            <span className="font-arabic-cairo text-[10px] font-bold leading-none">
              المزيد
            </span>
          </button>
        </div>
      </nav>
    </>
  );
}
