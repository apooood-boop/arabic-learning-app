import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BellOff,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Coins,
  Compass,
  Crown,
  Feather,
  Flame,
  History,
  LogIn,
  LogOut,
  MessageSquareHeart,
  Minus,
  NotebookPen,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Target,
  Volume2,
  VolumeX,
  WifiOff,
  Zap,
} from 'lucide-react';
import { useUiSoundEnabled } from '../utils/uiSounds';
import {
  ActiveTab,
  AuthUser,
  PointEarningEntry,
  ProficiencyLevel,
  VocabCard,
} from '../types/arabic';
import {
  DAILY_MISSIONS_TOTAL_POINTS,
  getShopCollectibleVisual,
  MISSION_PRACTICE_10_WORDS_POINTS,
  MISSION_QUICK_STUDY_POINTS,
  MISSION_READ_2_LESSONS_POINTS,
  REWARDS_SHOP_CATALOG,
} from '../data/rewardsCatalog';
import { getQalamRankInfo, type QalamRankDefinition } from '../data/qalamRanks';
import { getUserInitials, isAdminUser, isPrimaryOwnerEmail } from '../utils/auth';
import { computeWordsToday, GOAL_PRESETS } from './DailyGoalCard';
import {
  CollectibleEmblemGlyph,
  CompactShopBadgeEmblem,
  FramedUserAvatar,
} from './ProfileBadgeVisual';
import { PWAInstallButton } from './PWAInstallButton';
import type { DailyStudyLog } from './WeeklyVocabChart';

interface NavbarProps {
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
  historyCount: number;
  currentUser: AuthUser | null;
  canAddContent: boolean;
  onOpenAuth: (mode?: 'login' | 'register') => void;
  onOpenAddLesson: () => void;
  onOpenUserManagement?: () => void;
  onLogout: () => void;
  notesCount: number;
  onOpenNotes: () => void;
  dailyWordGoal: number;
  onChangeDailyGoal: (nextGoal: number) => void;
  vocabCards: VocabCard[];
  todayLog?: DailyStudyLog;
  todayKey: string;
  isViewingLesson?: boolean;
  onExitLesson?: () => void;
  rewardPoints?: number;
  totalEarnedPoints?: number;
  qalamRank?: QalamRankDefinition;
  recentPointEarnings?: PointEarningEntry[];
  rewardedMissionKeys?: string[];
  streakFreezeCharges?: number;
  canClaimDailyBonus?: boolean;
  dailyBonusPoints?: number;
  dailyLoginStreakDays?: number;
  dailyBonusHoursRemaining?: number;
  onClaimDailyBonus?: () => void;
  onOpenRewardsShop?: () => void;
  onOpenDailyMissions?: () => void;
  onStartQuickStudy?: () => void;
  eveningReminderMuted?: boolean;
  onToggleEveningReminderMute?: () => void;
  ownedCollectibleIds?: string[];
  equippedShopBadgeId?: string | null;
  equippedProfileFrameId?: string | null;
  onEquipShopBadge?: (badgeId: string | null) => void;
  onEquipProfileFrame?: (frameId: string | null) => void;
  onOpenBadgesDrawer?: () => void;
  onOpenFeedback?: () => void;
}

export function Navbar({
  pendingDraftsCount = 0,
  onSelectHome,
  onSelectHistory,
  onSelectLevels,
  currentUser,
  canAddContent,
  onOpenAuth,
  onOpenAddLesson,
  onOpenUserManagement,
  onLogout,
  notesCount,
  onOpenNotes,
  dailyWordGoal,
  onChangeDailyGoal,
  vocabCards,
  todayLog,
  todayKey,
  rewardPoints = 0,
  totalEarnedPoints,
  qalamRank,
  recentPointEarnings = [],
  rewardedMissionKeys = [],
  streakFreezeCharges = 0,
  canClaimDailyBonus = false,
  dailyBonusPoints = 5,
  dailyLoginStreakDays = 1,
  dailyBonusHoursRemaining = 0,
  onClaimDailyBonus,
  onOpenRewardsShop,
  onOpenDailyMissions,
  eveningReminderMuted = false,
  onToggleEveningReminderMute,
  ownedCollectibleIds = [],
  equippedShopBadgeId = null,
  equippedProfileFrameId = null,
  onEquipShopBadge,
  onEquipProfileFrame,
  onOpenBadgesDrawer,
  onOpenFeedback,
}: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [goalPopoverOpen, setGoalPopoverOpen] = useState(false);
  const [pointsPopoverOpen, setPointsPopoverOpen] = useState(false);
  const [pointsPulseAnimating, setPointsPulseAnimating] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [statusNoteOpen, setStatusNoteOpen] = useState(false);
  const [uiSoundEnabled, toggleUiSound] = useUiSoundEnabled();

  const menuRef = useRef<HTMLDivElement>(null);
  const goalRef = useRef<HTMLDivElement>(null);
  const pointsRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const prevPointsRef = useRef<number>(rewardPoints);

  const safeGoal = Math.max(1, Math.min(50, dailyWordGoal));
  const wordsToday = useMemo(
    () => computeWordsToday(vocabCards, todayLog, todayKey),
    [vocabCards, todayLog, todayKey]
  );
  const goalRatio = Math.min(1, wordsToday / safeGoal);
  const goalPct = Math.round(goalRatio * 100);
  const goalRemaining = Math.max(0, safeGoal - wordsToday);
  const isGoalReached = wordsToday >= safeGoal;
  const resolvedRank = useMemo(
    () => qalamRank ?? getQalamRankInfo(totalEarnedPoints ?? rewardPoints).currentRank,
    [qalamRank, totalEarnedPoints, rewardPoints]
  );

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setStatusNoteOpen(false);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setStatusNoteOpen(true);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    const prev = prevPointsRef.current;
    prevPointsRef.current = rewardPoints;
    if (rewardPoints > prev) {
      setPointsPulseAnimating(true);
      const timer = window.setTimeout(() => setPointsPulseAnimating(false), 1100);
      return () => window.clearTimeout(timer);
    }
  }, [rewardPoints]);

  useEffect(() => {
    if (!menuOpen && !statusNoteOpen && !goalPopoverOpen && !pointsPopoverOpen) {
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
      if (goalRef.current && !goalRef.current.contains(target)) {
        setGoalPopoverOpen(false);
      }
      if (pointsRef.current && !pointsRef.current.contains(target)) {
        setPointsPopoverOpen(false);
      }
      if (statusRef.current && !statusRef.current.contains(target)) {
        setStatusNoteOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setGoalPopoverOpen(false);
        setPointsPopoverOpen(false);
        setStatusNoteOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen, statusNoteOpen, goalPopoverOpen, pointsPopoverOpen]);

  if (!currentUser) {
    return (
      <header
        dir="ltr"
        className="sticky top-0 z-40 pt-[env(safe-area-inset-top)] border-b border-[#3E522D]/80 bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] text-[#FAFBF8] shadow-[0_4px_20px_-6px_rgba(36,48,27,0.45)]"
      >
        <div className="mx-auto flex min-h-[3.5rem] sm:min-h-[4rem] max-w-6xl flex-wrap sm:flex-nowrap items-center justify-between gap-x-3 gap-y-2 sm:gap-6 px-3 sm:px-6 lg:px-8 py-2">
          {/* Left: Auth Actions + Optional PWA Install */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => onOpenAuth('register')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#D4A338] to-[#E8B948] px-3.5 py-1.5 text-xs sm:text-sm font-bold text-[#1F2718] transition-all hover:brightness-105 shadow-xs whitespace-nowrap shrink-0 cursor-pointer touch-manipulation active:scale-[0.98]"
            >
              <span>ابدأ · Get Started</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs sm:text-sm font-medium text-[#FAFBF8] hover:bg-white/15 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation active:scale-[0.98]"
            >
              <LogIn className="h-3.5 w-3.5 text-[#E8B948]" aria-hidden="true" />
              <span>دخول · Sign In</span>
            </button>

            <PWAInstallButton variant="header" />
          </div>

          {/* Middle: Clean Landing Section Links */}
          <nav
            aria-label="Landing navigation"
            className="hidden md:flex items-center justify-center gap-7 text-sm font-medium"
          >
            <a
              href="#features"
              className="text-[#DCE5D3]/90 hover:text-[#E8B948] transition-colors whitespace-nowrap shrink-0"
            >
              Features
            </a>
            <a
              href="#how-it-works"
              className="text-[#DCE5D3]/90 hover:text-[#E8B948] transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
          </nav>

          {/* Right: Brand Wordmark */}
          <button
            type="button"
            onClick={onSelectHome}
            aria-label="Qalam Arabic Home"
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E8B948] rounded-xl px-1.5 py-1"
          >
            <span
              dir="rtl"
              lang="ar"
              className="hidden sm:inline font-arabic-scheherazade text-2xl font-bold text-[#E8B948] leading-none"
            >
              قلم
            </span>
            <span className="font-display text-lg sm:text-xl font-bold tracking-tight text-white">
              Qalam
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#D4A338] to-[#E8B948] text-[#1F2718] shadow-xs">
              <Feather className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
        </div>
      </header>
    );
  }

  return (
    <>
      <header
        dir="ltr"
        className="sticky top-0 z-40 pt-[env(safe-area-inset-top)] border-b border-[#3E522D]/80 bg-[linear-gradient(135deg,#24301B_0%,#3E522D_100%)] text-[#FAFBF8] shadow-[0_4px_20px_-6px_rgba(36,48,27,0.45)]"
      >
        {/* Single-Row Sticky Header on Large Desktop, Clean Multi-Row Wrap on Smaller Viewports */}
        <div className="mx-auto flex min-h-[3.5rem] sm:min-h-[4rem] max-w-full flex-wrap xl:flex-nowrap items-center justify-between gap-x-3 gap-y-1.5 px-3 sm:px-5 lg:px-8 py-1.5">
          {/* Left Zone: Account Menu + "الهدف اليومي" + Points + Rank + "الإدارة" + PWA + Connection */}
          <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5 sm:gap-2 min-w-0">
            {/* Account Menu */}
            <div className="relative flex items-center gap-1.5 shrink-0" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                title={currentUser.name}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-2 py-1 text-sm font-medium text-[#FAFBF8] hover:bg-white/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
              >
                <FramedUserAvatar
                  initials={getUserInitials(currentUser.name)}
                  equippedFrameId={equippedProfileFrameId}
                  size="sm"
                  surface="dark"
                  showFrameTooltip={!menuOpen}
                  rankTitleAr={resolvedRank.titleAr}
                  rankTitleEn={resolvedRank.titleEn}
                  tooltipAlign="left"
                />
                <span className="hidden md:inline xl:hidden max-w-[110px] truncate text-xs font-semibold text-white">
                  {currentUser.name}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-[#DCE5D3]" aria-hidden="true" />
              </button>

              <CompactShopBadgeEmblem
                equippedBadgeId={equippedShopBadgeId}
                equippedFrameId={equippedProfileFrameId}
                rankTitleAr={resolvedRank.titleAr}
                rankTitleEn={resolvedRank.titleEn}
                tooltipAlign="left"
                size="sm"
              />

              {menuOpen && (
                <div
                  role="menu"
                  className="animate-popover-in absolute left-0 top-full mt-2 z-50 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border border-[#DCE5D3] bg-white p-2 text-[#1F2718] shadow-xl"
                >
                  <div className="border-b border-[#DCE5D3] px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <FramedUserAvatar
                        initials={getUserInitials(currentUser.name)}
                        equippedFrameId={equippedProfileFrameId}
                        size="md"
                        surface="light"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-sm font-bold text-[#1F2718] truncate">
                            {currentUser.name}
                          </p>
                          <CompactShopBadgeEmblem
                            equippedBadgeId={equippedShopBadgeId}
                            equippedFrameId={equippedProfileFrameId}
                            rankTitleAr={resolvedRank.titleAr}
                            rankTitleEn={resolvedRank.titleEn}
                            tooltipAlign="center"
                            size="sm"
                          />
                        </div>
                        <p className="text-xs text-[#5A6552] truncate">{currentUser.email}</p>
                      </div>
                    </div>
                    {isPrimaryOwnerEmail(currentUser.email) ? (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full border border-[#FACC15]/60 bg-[#16200F] px-2 py-0.5 text-[10px] font-bold text-[#FACC15]">
                        <Crown className="h-3 w-3" aria-hidden="true" />
                        <span>المالك الرئيسي / Primary Admin</span>
                      </span>
                    ) : isAdminUser(currentUser) ? (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#EEF2E9] px-2 py-0.5 text-[10px] font-bold text-[#2D3B22]">
                        <ShieldCheck className="h-3 w-3 text-[#3B4D2B]" aria-hidden="true" />
                        <span>أدمن · Admin</span>
                      </span>
                    ) : currentUser.role === 'moderator' ? (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#FBF3DC] px-2 py-0.5 text-[10px] font-bold text-[#9A6F14]">
                        <span>مشرف · Moderator</span>
                      </span>
                    ) : (
                      <p className="mt-1.5 font-arabic-cairo text-[11px] font-semibold text-[#9A6F14]">
                        {currentUser.isGuest
                          ? 'Guest Demo Session · جلسة تجريبية'
                          : 'طالب · Student Account'}
                      </p>
                    )}
                  </div>

                  {/* Quick Profile Collectibles Switcher */}
                  {(() => {
                    const ownedCollectibles = REWARDS_SHOP_CATALOG.filter(
                      (item) =>
                        item.category === 'achievement_badge' &&
                        ownedCollectibleIds.includes(item.id)
                    );
                    if (ownedCollectibles.length === 0 && !onOpenBadgesDrawer) return null;
                    return (
                      <div className="border-b border-[#EEF2E9] px-2.5 py-2 space-y-1.5">
                        <div className="flex items-center justify-between text-[10.5px] font-bold text-[#5A6552]">
                          <span className="font-arabic-cairo">أوسمتي وإطاري · Collectibles</span>
                          {onOpenBadgesDrawer && (
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpen(false);
                                onOpenBadgesDrawer();
                              }}
                              className="text-[#2D3B22] hover:underline cursor-pointer"
                            >
                              الملف الكامل · View All
                            </button>
                          )}
                        </div>
                        {ownedCollectibles.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {ownedCollectibles.map((col) => {
                              const visual = getShopCollectibleVisual(col.id);
                              if (!visual) return null;
                              const isFrame = col.badgeKind === 'frame';
                              const isEquipped = isFrame
                                ? equippedProfileFrameId === col.id
                                : equippedShopBadgeId === col.id;
                              return (
                                <button
                                  key={col.id}
                                  type="button"
                                  title={`${col.titleAr} · ${col.titleEn} (${
                                    isEquipped ? 'مفعّل — انقر للإزالة' : 'انقر للتفعيل'
                                  })`}
                                  aria-pressed={isEquipped}
                                  onClick={() => {
                                    if (isFrame) {
                                      onEquipProfileFrame?.(isEquipped ? null : col.id);
                                    } else {
                                      onEquipShopBadge?.(isEquipped ? null : col.id);
                                    }
                                  }}
                                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-all cursor-pointer ${
                                    isEquipped
                                      ? 'ring-2 ring-[#2D3B22] ring-offset-1 shadow-xs'
                                      : 'opacity-75 hover:opacity-100'
                                  } ${visual.badgeBgClass} ${visual.badgeBorderClass} ${visual.badgeTextClass}`}
                                >
                                  <CollectibleEmblemGlyph visual={visual} iconClassName="h-4 w-4" />
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-[10.5px] text-[#6B7861]">
                            افتح أوسمة وإطارات من المتجر لتظهر هنا · Unlock badges in Store
                          </p>
                        )}
                      </div>
                    );
                  })()}

                  <div className="pt-1.5 space-y-1">
                    {canAddContent && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenAddLesson();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#FBF3DC] text-[#9A6F14]">
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <span>إضافة نص · Add Text</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onSelectHistory();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#1F2718] hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#EEF2E9] text-[#2D3B22]">
                        <History className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <span>سجل القراءة · History</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenNotes();
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#1F2718] hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#EEF2E9] text-[#2D3B22]">
                          <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <span>ملاحظاتي · Notes</span>
                      </span>
                      {notesCount > 0 && (
                        <span className="font-mono text-[11px] font-bold text-[#9A6F14] tabular-nums">
                          {notesCount}
                        </span>
                      )}
                    </button>

                    {onOpenFeedback && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenFeedback();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#1F2718] hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#FBF3DC] text-[#9A6F14]">
                          <MessageSquareHeart className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        <span>إرسال اقتراح أو بلاغ · Feedback</span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenAuth('login');
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#1F2718] hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#EEF2E9] text-[#2D3B22]">
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <span>تبديل الحساب · Switch</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onLogout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-semibold text-amber-800 hover:bg-[#FEF7E6] transition-colors cursor-pointer"
                    >
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#FEF7E6] text-amber-800">
                        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <span>خروج · Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* High-Contrast "الهدف اليومي | Daily Goal" Dark Olive & Bright Lemon-Gold Pill */}
            <div className="relative flex items-center shrink-0" ref={goalRef}>
              <button
                type="button"
                onClick={() => setGoalPopoverOpen((prev) => !prev)}
                aria-expanded={goalPopoverOpen}
                aria-label={`الهدف اليومي Daily Goal: ${wordsToday} of ${safeGoal} words today (${goalPct}%). Click to customize target.`}
                title="الهدف اليومي · My Daily Goal"
                className={`group relative overflow-hidden inline-flex items-center gap-1.5 rounded-full border bg-[#16200F] px-2.5 sm:px-3 pt-1.5 pb-2 text-xs font-semibold text-[#FAFBF8] shadow-[0_2px_10px_rgba(0,0,0,0.28)] transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                  isGoalReached
                    ? 'border-[#FACC15] animate-goal-celebrate hover:bg-[#233018]'
                    : 'border-[#FACC15]/55 hover:border-[#FEF08A] hover:bg-[#233018] hover:shadow-[0_4px_16px_-4px_rgba(250,204,21,0.4)]'
                }`}
              >
                <span
                  className={`flex h-5 w-5 sm:h-6 sm:w-6 shrink-0 items-center justify-center rounded-full border transition-transform duration-200 group-hover:scale-105 ${
                    isGoalReached
                      ? 'border-[#FEF08A]/80 bg-[#FACC15]/30 text-[#FEF08A]'
                      : 'border-[#FACC15]/55 bg-[#FACC15]/20 text-[#FACC15]'
                  }`}
                >
                  <Flame className="h-3 w-3 sm:h-3.5 sm:w-3.5 fill-[#FACC15]/35 text-[#FACC15]" aria-hidden="true" />
                </span>

                <span
                  dir="rtl"
                  lang="ar"
                  className="hidden sm:inline font-arabic-cairo text-xs font-bold leading-none text-[#FEF08A]"
                >
                  الهدف اليومي
                </span>

                <span className="font-mono text-[11px] font-bold tabular-nums text-[#FACC15]">
                  {wordsToday}/{safeGoal}
                </span>

                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 bottom-0.5 h-[2.5px] overflow-hidden rounded-full bg-white/15"
                >
                  <span
                    className="block h-full rounded-full bg-gradient-to-r from-[#FACC15] to-[#FEF08A] transition-all duration-500 ease-out"
                    style={{ width: `${goalPct}%` }}
                  />
                </span>
              </button>

              {goalPopoverOpen && (
                <div
                  role="dialog"
                  aria-label="Customize My Daily Goal"
                  className="animate-popover-in fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-[4.5rem] sm:top-full sm:mt-2 z-50 sm:w-80 rounded-2xl border border-[#DCE5D3] bg-white p-4 text-[#1F2718] shadow-2xl space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3 border-b border-[#EEF2E9] pb-3">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          isGoalReached
                            ? 'bg-[#FACC15] text-[#16200F]'
                            : 'bg-[#16200F] text-[#FACC15] border border-[#FACC15]/60'
                        }`}
                      >
                        <Target className="h-4.5 w-4.5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <p className="font-display text-sm font-bold text-[#1F2718]">
                            Daily Goal
                          </p>
                          <span
                            dir="rtl"
                            lang="ar"
                            className="font-arabic-cairo text-xs font-bold text-[#2D3B22]"
                          >
                            الهدف اليومي
                          </span>
                        </div>
                        <p className="text-[11px] text-[#5A6552]">
                          {isGoalReached ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#2D3B22]">
                              <CheckCircle2 className="h-3 w-3 text-[#D4A338]" aria-hidden="true" />
                              <span>أحسنت! أنجزت هدفك اليومي</span>
                            </span>
                          ) : (
                            <span>
                              <strong className="font-mono text-[#9A6F14]">{goalRemaining}</strong>{' '}
                              {goalRemaining === 1 ? 'word' : 'words'} left today
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-xs font-bold tabular-nums rounded-lg bg-[#EEF2E9] px-2 py-1 text-[#2D3B22]">
                      {goalPct}%
                    </span>
                  </div>

                  {/* Progress bar */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#5A6552]">
                      <span>Today&apos;s words</span>
                      <span className="font-bold text-[#1F2718]">
                        {wordsToday} / {safeGoal}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2E9]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#FACC15] to-[#3B4D2B] transition-all duration-500 ease-out"
                        style={{ width: `${goalPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Stepper & Presets */}
                  <div className="space-y-2 border-t border-[#EEF2E9] pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#2D3B22]">Daily word target</span>
                      <div className="inline-flex items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] p-0.5">
                        <button
                          type="button"
                          onClick={() => onChangeDailyGoal(Math.max(1, safeGoal - 1))}
                          aria-label="Decrease daily word target"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#2D3B22] hover:bg-white cursor-pointer"
                        >
                          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <span className="w-8 text-center font-mono text-xs font-bold tabular-nums text-[#1F2718]">
                          {safeGoal}
                        </span>
                        <button
                          type="button"
                          onClick={() => onChangeDailyGoal(Math.min(50, safeGoal + 1))}
                          aria-label="Increase daily word target"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[#2D3B22] hover:bg-white cursor-pointer"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {GOAL_PRESETS.map((preset) => {
                        const selected = safeGoal === preset;
                        return (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => onChangeDailyGoal(preset)}
                            className={`rounded-xl border py-1.5 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                              selected
                                ? 'border-[#2D3B22] bg-[#2D3B22] text-white shadow-xs'
                                : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC]/60'
                            }`}
                          >
                            {preset}/d
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {(onToggleEveningReminderMute || onOpenRewardsShop) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF2E9] pt-2.5 text-[11px]">
                      {onToggleEveningReminderMute && (
                        <button
                          type="button"
                          onClick={onToggleEveningReminderMute}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] transition-colors cursor-pointer"
                        >
                          {eveningReminderMuted ? (
                            <>
                              <BellOff className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                              <span>تذكير المساء: متوقف</span>
                            </>
                          ) : (
                            <>
                              <Bell className="h-3.5 w-3.5 text-[#3E522D]" aria-hidden="true" />
                              <span>تذكير 8 م: مفعّل</span>
                            </>
                          )}
                        </button>
                      )}
                      {onOpenRewardsShop && (
                        <button
                          type="button"
                          onClick={() => {
                            setGoalPopoverOpen(false);
                            onOpenRewardsShop();
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8B948]/60 bg-[#FBF3DC] px-2.5 py-1.5 font-bold text-[#8A610C] hover:brightness-95 transition-all cursor-pointer"
                        >
                          <Coins className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="font-mono tabular-nums">{rewardPoints} pts</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Compact Rewards Points Indicator + Popover */}
            {onOpenRewardsShop && (
              <div className="relative flex items-center shrink-0" ref={pointsRef}>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setGoalPopoverOpen(false);
                    setStatusNoteOpen(false);
                    setPointsPopoverOpen((prev) => !prev);
                  }}
                  aria-expanded={pointsPopoverOpen}
                  aria-label={`رصيد نقاط الإنجاز: ${rewardPoints} نقطة. اضغط لعرض التفاصيل والانتقال إلى متجر المكافآت`}
                  title="نقاط الإنجاز · Achievement Points"
                  className={`group inline-flex items-center gap-1.5 rounded-xl border border-[#FACC15]/55 bg-[#16200F] px-2 sm:px-2.5 py-1.5 text-xs font-bold text-[#FEF08A] shadow-[0_2px_10px_rgba(0,0,0,0.24)] transition-all duration-200 hover:border-[#FEF08A] hover:bg-[#233018] whitespace-nowrap shrink-0 cursor-pointer touch-manipulation active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                    pointsPulseAnimating ? 'animate-points-bump border-[#FEF08A]' : ''
                  }`}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-lg border border-[#FACC15]/50 bg-[#FACC15]/20 text-[#FACC15] transition-transform duration-200 group-hover:scale-105">
                    <Coins className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                  </span>
                  <span className="font-mono text-[11px] font-bold tabular-nums text-[#FACC15]">
                    {rewardPoints}
                  </span>
                </button>

                {/* Daily Login Streak Claim Button in Top Bar */}
                {canClaimDailyBonus && onClaimDailyBonus && (
                  <button
                    type="button"
                    onClick={onClaimDailyBonus}
                    title={`مكافأة الدخول المتتالي (اليوم ${dailyLoginStreakDays}): +${dailyBonusPoints} نقطة · Claim daily bonus`}
                    aria-label={`استلام مكافأة الدخول المتتالي: +${dailyBonusPoints} نقطة`}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#FACC15] bg-gradient-to-r from-[#D4A338] via-[#E8B948] to-[#D4A338] px-2 sm:px-2.5 py-1.5 text-xs font-bold text-[#1F2718] shadow-md hover:brightness-105 active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer animate-pulse"
                  >
                    <span className="text-xs">🎁</span>
                    <span className="font-arabic-cairo">مكافأة اليوم</span>
                    <span className="font-mono text-[11px] font-extrabold tabular-nums">
                      +{dailyBonusPoints}
                    </span>
                  </button>
                )}

                {pointsPopoverOpen && (() => {
                  const rewardedMissionSet = new Set(rewardedMissionKeys);
                  const lessonsReadToday = Math.max(
                    todayLog?.readingLessonIds?.length ?? 0,
                    todayLog?.lessonsRead ?? 0
                  );
                  const wordsPracticedToday = Math.max(
                    wordsToday,
                    (todayLog?.reviewed ?? 0) + (todayLog?.added ?? 0)
                  );
                  const quickStudyDoneToday =
                    rewardedMissionSet.has(`${todayKey}::quick-study`) ||
                    recentPointEarnings.some((entry) => {
                      if (entry.type !== 'quick_study' || !entry.timestamp) return false;
                      const d = new Date(entry.timestamp);
                      const y = d.getFullYear();
                      const m = String(d.getMonth() + 1).padStart(2, '0');
                      const day = String(d.getDate()).padStart(2, '0');
                      return `${y}-${m}-${day}` === todayKey;
                    });

                  const readDone =
                    lessonsReadToday >= 2 || rewardedMissionSet.has(`${todayKey}::read-lessons`);
                  const wordsDone =
                    wordsPracticedToday >= 10 ||
                    rewardedMissionSet.has(`${todayKey}::practice-words`);

                  const dailyMissions = [
                    {
                      id: 'read-lessons',
                      labelAr: 'قراءة درسين',
                      labelEn: '2 lessons',
                      current: readDone ? 2 : Math.min(2, lessonsReadToday),
                      target: 2,
                      points: MISSION_READ_2_LESSONS_POINTS,
                      done: readDone,
                      icon: BookOpen,
                    },
                    {
                      id: 'practice-words',
                      labelAr: 'ممارسة 10 كلمات',
                      labelEn: '10 words',
                      current: wordsDone ? 10 : Math.min(10, wordsPracticedToday),
                      target: 10,
                      points: MISSION_PRACTICE_10_WORDS_POINTS,
                      done: wordsDone,
                      icon: Target,
                    },
                    {
                      id: 'quick-study',
                      labelAr: 'دراسة سريعة',
                      labelEn: 'Quick Study',
                      current: quickStudyDoneToday ? 1 : 0,
                      target: 1,
                      points: MISSION_QUICK_STUDY_POINTS,
                      done: quickStudyDoneToday,
                      icon: Zap,
                    },
                  ];
                  const completedMissionsCount = dailyMissions.filter((m) => m.done).length;
                  const earnedMissionPointsToday = dailyMissions.reduce(
                    (sum, m) => sum + (m.done ? m.points : 0),
                    0
                  );
                  const missionProgressPct = Math.round(
                    (earnedMissionPointsToday / DAILY_MISSIONS_TOTAL_POINTS) * 100
                  );

                  return (
                    <div
                      role="dialog"
                      aria-label="Achievement Points Balance"
                      className="animate-popover-in fixed sm:absolute left-3 right-3 sm:left-0 sm:right-auto top-[4.5rem] sm:top-full sm:mt-2 z-50 max-w-[calc(100vw-1.5rem)] sm:w-96 rounded-2xl border border-[#DCE5D3] bg-white p-4 text-[#1F2718] shadow-2xl space-y-3"
                    >
                      {/* Header: Total Balance + Today's Mission Points */}
                      <div className="space-y-2 border-b border-[#EEF2E9] pb-3">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E8B948]/60 bg-gradient-to-br from-[#FBF3DC] to-[#F5E0A3] text-[#8A610C]">
                              <Coins className="h-4.5 w-4.5" aria-hidden="true" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p
                                dir="rtl"
                                lang="ar"
                                className="font-arabic-cairo text-xs font-bold text-[#2D3B22] leading-tight truncate text-right sm:text-left"
                              >
                                رصيدي · Points
                              </p>
                              <p className="text-[10.5px] font-medium text-[#5A6552] truncate">
                                مكاسب اليوم: {earnedMissionPointsToday}/{DAILY_MISSIONS_TOTAL_POINTS} pts
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="font-mono text-xl font-bold tabular-nums text-[#1F2718]">
                              {rewardPoints}
                            </span>
                            <span className="ml-1 text-[11px] font-semibold text-[#9A6F14]">pts</span>
                          </div>
                        </div>
                      </div>

                      {/* Daily Login Streak Status & Claim inside Popover */}
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E8B948]/55 bg-gradient-to-br from-[#FBF3DC] to-[#F5E7BC] px-3 py-2 text-[11px]">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 font-bold text-[#2D3B22]">
                            <span className="text-xs">🎁</span>
                            <span className="font-arabic-cairo">مكافأة الدخول · اليوم {dailyLoginStreakDays}</span>
                          </div>
                          <p className="text-[10px] text-[#7A560B] truncate">
                            {canClaimDailyBonus
                              ? `متاحة للاستلام (+${dailyBonusPoints} نقطة)`
                              : dailyBonusHoursRemaining > 0
                              ? `تم الاستلام اليوم · القادمة بعد ${dailyBonusHoursRemaining} س`
                              : 'تم استلام مكافأة اليوم · Claimed'}
                          </p>
                        </div>
                        {canClaimDailyBonus && onClaimDailyBonus ? (
                          <button
                            type="button"
                            onClick={() => {
                              onClaimDailyBonus();
                            }}
                            className="shrink-0 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[10.5px] font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors cursor-pointer"
                          >
                            استلام · +{dailyBonusPoints}
                          </button>
                        ) : (
                          <span className="shrink-0 rounded-md border border-[#B5D4A4] bg-white/70 px-2 py-0.5 text-[9.5px] font-bold text-[#2F6B2E]">
                            تم الاستلام اليوم ✓
                          </span>
                        )}
                      </div>

                      {/* Streak Freeze Status */}
                      <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3 py-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-medium text-[#2D3B22]">
                          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#3E522D]" aria-hidden="true" />
                          <span className="font-arabic-cairo">تجميد السلسلة · Freeze</span>
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#1F2718]">
                          {streakFreezeCharges}/2
                        </span>
                      </div>

                      {/* Concise Daily Missions Summary */}
                      <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#2D3B22] min-w-0">
                            <Compass className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                            <span className="font-arabic-cairo truncate">المهام اليومية · Daily Missions</span>
                          </span>
                          <span className="font-mono text-[10.5px] font-bold tabular-nums text-[#8A610C] shrink-0">
                            {completedMissionsCount}/3
                          </span>
                        </div>

                        <div className="h-1 w-full overflow-hidden rounded-full bg-[#E5ECE0]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#D4A338] to-[#3B7A39] transition-all duration-300"
                            style={{ width: `${missionProgressPct}%` }}
                          />
                        </div>

                        <ul className="space-y-1.5 pt-0.5">
                          {dailyMissions.map((mission) => {
                            const MissionIcon = mission.icon;
                            return (
                              <li
                                key={mission.id}
                                className="flex items-center justify-between gap-2 text-[11px]"
                              >
                                <span className="inline-flex items-center gap-1.5 min-w-0 flex-1">
                                  {mission.done ? (
                                    <CheckCircle2
                                      className="h-3.5 w-3.5 shrink-0 text-[#2F6B2E]"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <MissionIcon
                                      className="h-3.5 w-3.5 shrink-0 text-[#5A6552]"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span
                                    dir="rtl"
                                    lang="ar"
                                    className={`font-arabic-cairo truncate ${
                                      mission.done
                                        ? 'font-semibold text-[#2F6B2E]'
                                        : 'font-medium text-[#1F2718]'
                                    }`}
                                  >
                                    {mission.labelAr}
                                  </span>
                                  <span className="hidden min-[380px]:inline text-[10px] text-[#6B7861] shrink-0">
                                    · {mission.labelEn}
                                  </span>
                                </span>
                                <span className="inline-flex items-center gap-1.5 shrink-0">
                                  <span className="font-mono text-[10px] font-semibold tabular-nums text-[#5A6552]">
                                    {mission.current}/{mission.target}
                                  </span>
                                  <span
                                    className={`rounded-md border px-1.5 py-0.5 text-[9.5px] font-bold whitespace-nowrap ${
                                      mission.done
                                        ? 'border-[#B5D4A4] bg-[#F2F8EE] text-[#2F6B2E] font-arabic-cairo'
                                        : 'border-[#E8B948]/55 bg-[#FBF3DC] text-[#8A610C] font-mono tabular-nums'
                                    }`}
                                  >
                                    {mission.done ? 'مكتملة · Done' : `+${mission.points}`}
                                  </span>
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>

                      {/* Bottom Actions Row: Store + Get More */}
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPointsPopoverOpen(false);
                            onOpenRewardsShop();
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2D3B22] px-3 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="font-arabic-cairo">المتجر · Store</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPointsPopoverOpen(false);
                            if (onOpenDailyMissions) {
                              onOpenDailyMissions();
                            } else {
                              onSelectLevels();
                            }
                          }}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D4A338]/70 bg-[#FBF3DC] px-3 py-2 text-xs font-bold text-[#7A560B] hover:bg-[#F5E7BC] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                          <span className="font-arabic-cairo">الحصول على المزيد · Get More</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Compact Qalam Rank Pill (visible cleanly on desktop & mobile without overflowing) */}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setGoalPopoverOpen(false);
                setPointsPopoverOpen(false);
                onOpenRewardsShop?.();
              }}
              title={`رتبة قلم: ${resolvedRank.titleAr} · ${resolvedRank.titleEn}`}
              aria-label={`رتبة قلم الحالية: ${resolvedRank.titleAr} · ${resolvedRank.titleEn}`}
              className="inline-flex max-w-full items-center gap-1 sm:gap-1.5 rounded-xl border border-[#FACC15]/45 bg-[#16200F]/90 px-2 sm:px-2.5 py-1.5 text-[11px] sm:text-xs font-bold text-[#FEF08A] hover:border-[#FEF08A] hover:bg-[#233018] shadow-xs transition-colors whitespace-nowrap cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
            >
              <Award className="h-3.5 w-3.5 shrink-0 text-[#FACC15]" aria-hidden="true" />
              <span dir="rtl" lang="ar" className="font-arabic-cairo leading-none">
                {resolvedRank.titleAr}
              </span>
              <span className="hidden min-[420px]:inline text-[#DCE5D3] opacity-75" aria-hidden="true">
                ·
              </span>
              <span className="hidden min-[420px]:inline font-semibold leading-none text-[#FEF08A]">
                {resolvedRank.titleEn}
              </span>
            </button>

            {isAdminUser(currentUser) && onOpenUserManagement && (
              <button
                type="button"
                onClick={onOpenUserManagement}
                title="الإدارة · Admin"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#FACC15]/55 bg-[#16200F] px-2.5 py-1.5 text-[11px] font-bold text-[#FEF08A] hover:bg-[#233018] hover:border-[#FACC15] shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                <span dir="rtl" lang="ar" className="font-arabic-cairo">
                  الإدارة
                </span>
                <span className="hidden min-[460px]:inline text-[10px] font-semibold text-[#DCE5D3]">
                  · Admin
                </span>
                {pendingDraftsCount > 0 && (
                  <span className="rounded bg-[#FACC15] px-1 py-0.5 font-mono text-[9px] font-bold leading-none tabular-nums text-[#1F2718]">
                    {pendingDraftsCount}
                  </span>
                )}
              </button>
            )}

            <div className="shrink-0">
              <PWAInstallButton variant="header" />
            </div>

            {/* Subtle Connection Status Dot */}
            <div className="relative hidden md:flex items-center shrink-0" ref={statusRef}>
              <button
                type="button"
                onClick={() => setStatusNoteOpen((prev) => !prev)}
                aria-label={
                  isOnline
                    ? 'Connection online: AI features available'
                    : 'Connection lost: AI features are currently unavailable (cached mode active)'
                }
                aria-expanded={statusNoteOpen}
                title={
                  isOnline
                    ? 'Online · Study workspace active'
                    : 'Offline · Cached study mode active'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                  isOnline
                    ? 'text-[#DCE5D3] hover:bg-white/10'
                    : 'bg-[#FACC15]/20 text-[#FEF08A] border border-[#FACC15]/60 hover:bg-[#FACC15]/30'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    isOnline
                      ? 'bg-[#A7C48B]'
                      : 'bg-[#FACC15] ring-2 ring-[#FACC15]/35 animate-pulse'
                  }`}
                />
                {!isOnline && (
                  <span className="hidden lg:inline whitespace-nowrap font-semibold text-[#FEF08A]">
                    Offline
                  </span>
                )}
              </button>

              {statusNoteOpen && (
                <div
                  role="status"
                  aria-live="polite"
                  className={`animate-popover-in absolute left-0 top-full mt-2 z-50 w-72 rounded-xl border p-3.5 text-xs shadow-xl ${
                    isOnline
                      ? 'border-[#DCE5D3] bg-white text-[#1F2718]'
                      : 'border-[#E8B948] bg-[#FEF9EC] text-[#5C4107]'
                  }`}
                >
                  {isOnline ? (
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-[#3E522D] shrink-0" aria-hidden="true" />
                      <span>Connected — Live translations, audio &amp; AI exams ready.</span>
                    </div>
                  ) : (
                    <div className="flex items-start gap-2.5">
                      <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-[#D4A338]" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="font-bold text-[#2D3B22]">Offline Cache Active</p>
                        <p className="text-[11px] leading-relaxed text-[#5A6552]">
                          Static assets, saved vocabulary, and built-in reading lessons are cached
                          and ready to study offline.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Zone: SFX Toggle + Standalone Pinned Notes Icon + Hairline Divider + Brand Wordmark */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 ml-auto">
            <div className="relative group/sfx flex items-center shrink-0">
              <button
                type="button"
                onClick={() => toggleUiSound()}
                aria-pressed={uiSoundEnabled}
                aria-label={
                  uiSoundEnabled
                    ? 'كتم المؤثرات الصوتية · Mute sound effects'
                    : 'تشغيل المؤثرات الصوتية · Unmute sound effects'
                }
                title={
                  uiSoundEnabled
                    ? 'المؤثرات الصوتية: مفعّلة · Sound Effects On'
                    : 'المؤثرات الصوتية: مكتومة · Sound Effects Muted'
                }
                className={`relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors shrink-0 cursor-pointer touch-manipulation active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${
                  uiSoundEnabled
                    ? 'border-white/20 bg-white/10 text-[#FEF08A] hover:border-[#FACC15]/60 hover:bg-[#233018]'
                    : 'border-white/15 bg-[#16200F]/75 text-[#DCE5D3]/65 hover:border-white/30 hover:text-white'
                }`}
              >
                {uiSoundEnabled ? (
                  <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
              </button>
              <span
                role="tooltip"
                className="pointer-events-none hidden md:block absolute right-0 top-full mt-2 z-50 whitespace-nowrap rounded-lg border border-[#3E522D] bg-[#16200F] px-2.5 py-1 text-[11px] font-bold text-[#FEF08A] shadow-lg opacity-0 translate-y-0.5 transition-all duration-150 group-hover/sfx:opacity-100 group-hover/sfx:translate-y-0 group-focus-within/sfx:opacity-100 group-focus-within/sfx:translate-y-0"
              >
                {uiSoundEnabled ? 'صوت التنبيهات: تشغيل · SFX On' : 'صوت التنبيهات: صامت · SFX Off'}
              </span>
            </div>

            <div className="relative group/notes flex items-center shrink-0">
              <button
                type="button"
                onClick={onOpenNotes}
                aria-label={`ملاحظاتي · Notes${notesCount > 0 ? ` (${notesCount})` : ''}`}
                title="ملاحظاتي · Notes"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#FACC15]/55 bg-[#16200F] text-[#FACC15] hover:border-[#FEF08A] hover:bg-[#233018] shadow-xs transition-colors shrink-0 cursor-pointer touch-manipulation active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]"
              >
                <NotebookPen className="h-4 w-4 shrink-0" aria-hidden="true" />
                {notesCount > 0 && (
                  <span className="pointer-events-none absolute -top-1.5 -right-1.5 inline-flex min-w-[16px] h-[16px] items-center justify-center rounded-full border border-[#16200F] bg-[#FACC15] px-1 font-mono text-[9.5px] font-extrabold leading-none tabular-nums text-[#16200F]">
                    {notesCount > 99 ? '99+' : notesCount}
                  </span>
                )}
              </button>
              <span
                role="tooltip"
                className="pointer-events-none hidden md:block absolute right-0 top-full mt-2 z-50 whitespace-nowrap rounded-lg border border-[#3E522D] bg-[#16200F] px-2.5 py-1 text-[11px] font-bold text-[#FEF08A] shadow-lg opacity-0 translate-y-0.5 transition-all duration-150 group-hover/notes:opacity-100 group-hover/notes:translate-y-0 group-focus-within/notes:opacity-100 group-focus-within/notes:translate-y-0"
              >
                ملاحظاتي · Notes
              </span>
            </div>

            <span aria-hidden="true" className="h-5 w-px bg-white/20 shrink-0" />

            <button
              type="button"
              onClick={onSelectHome}
              aria-label="Qalam Arabic Home"
              className="inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] rounded-xl px-1.5 py-1"
            >
              <span
                dir="rtl"
                lang="ar"
                className="font-arabic-scheherazade text-xl sm:text-2xl font-bold text-[#FACC15] leading-none"
              >
                قلم
              </span>
              <span className="hidden sm:inline font-display text-lg font-bold tracking-tight text-white">
                Qalam
              </span>
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#D4A338] to-[#E8B948] text-[#1F2718] shadow-xs">
                <Feather className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
