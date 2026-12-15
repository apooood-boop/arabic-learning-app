import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle2,
  Crown,
  Flame,
  Gem,
  Lock,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import {
  formatBadgeAchievementDate,
  getStreakMilestoneTargetsForDisplay,
} from '../data/streakMilestones';
import { getShopCollectibleVisual, REWARDS_SHOP_CATALOG } from '../data/rewardsCatalog';
import { getQalamRankInfo } from '../data/qalamRanks';
import type {
  StreakBadgeTier,
  StreakMilestoneDefinition,
  UnlockedStreakBadge,
} from '../types/arabic';
import { getUserInitials } from '../utils/auth';
import {
  CollectibleEmblemGlyph,
  CompactShopBadgeEmblem,
  FramedUserAvatar,
} from './ProfileBadgeVisual';

export interface BadgesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  effectiveStreakCount: number;
  studiedToday: boolean;
  todayKey: string;
  unlockedBadges: UnlockedStreakBadge[];
  nextMilestone: {
    target: number;
    daysLeft: number;
    progressPct: number;
    rewardEn: string;
    rewardAr: string;
  };
  onStartStudying?: () => void;
  ownedShopBadgeIds?: string[];
  equippedShopBadgeId?: string | null;
  equippedProfileFrameId?: string | null;
  onEquipShopBadge?: (badgeId: string | null) => void;
  onEquipProfileFrame?: (frameId: string | null) => void;
  userName?: string;
  rewardPoints?: number;
  totalEarnedPoints?: number;
  onOpenRewardsShop?: () => void;
}

type BadgeFilterMode = 'all' | 'unlocked' | 'upcoming';

function getTierVisualStyle(tier: StreakBadgeTier) {
  switch (tier) {
    case 'ember':
      return {
        medallionBg: 'bg-gradient-to-br from-[#FEF08A] to-[#F59E0B]',
        medallionBorder: 'border-[#D97706]/45',
        medallionIcon: 'text-[#451A03]',
        cardBorder: 'border-[#E8B948]/55',
        cardBg: 'bg-gradient-to-br from-[#FFFDF5] via-white to-[#FEF9E7]/65',
        accentText: 'text-[#9A6F14]',
      };
    case 'ribbon':
      return {
        medallionBg: 'bg-gradient-to-br from-[#DCE5D3] to-[#7C9A5E]',
        medallionBorder: 'border-[#3E522D]/40',
        medallionIcon: 'text-[#1F2718]',
        cardBorder: 'border-[#BFD1AE]',
        cardBg: 'bg-gradient-to-br from-[#F9FBF7] via-white to-[#EEF2E9]/70',
        accentText: 'text-[#3B4D2B]',
      };
    case 'crest':
      return {
        medallionBg: 'bg-gradient-to-br from-[#3B4D2B] to-[#24301B]',
        medallionBorder: 'border-[#D4A338]/60',
        medallionIcon: 'text-[#FACC15]',
        cardBorder: 'border-[#B8CCA6]',
        cardBg: 'bg-gradient-to-br from-[#F7FAF3] via-white to-[#EDF3E6]/70',
        accentText: 'text-[#2D3B22]',
      };
    case 'bronze':
      return {
        medallionBg: 'bg-gradient-to-br from-[#E7B587] via-[#C67D3B] to-[#8C4F19]',
        medallionBorder: 'border-[#7C4111]/45',
        medallionIcon: 'text-[#FFF8F0]',
        cardBorder: 'border-[#D49B6A]/65',
        cardBg: 'bg-gradient-to-br from-[#FFF9F3] via-white to-[#FBF0E4]/75',
        accentText: 'text-[#8C4F19]',
      };
    case 'silver':
      return {
        medallionBg: 'bg-gradient-to-br from-[#F1F5F9] via-[#CBD5E1] to-[#64748B]',
        medallionBorder: 'border-[#475569]/40',
        medallionIcon: 'text-[#0F172A]',
        cardBorder: 'border-[#CBD5E1]',
        cardBg: 'bg-gradient-to-br from-[#F8FAFC] via-white to-[#F1F5F9]/75',
        accentText: 'text-[#475569]',
      };
    case 'gold':
      return {
        medallionBg: 'bg-gradient-to-br from-[#FEF08A] via-[#FACC15] to-[#B4831D]',
        medallionBorder: 'border-[#9A6F14]/50',
        medallionIcon: 'text-[#1F2718]',
        cardBorder: 'border-[#E8B948]/80',
        cardBg: 'bg-gradient-to-br from-[#FFFDF2] via-white to-[#FBF3DC]/80',
        accentText: 'text-[#8A610C]',
      };
    case 'emerald':
      return {
        medallionBg: 'bg-gradient-to-br from-[#6EE7B7] via-[#10B981] to-[#047857]',
        medallionBorder: 'border-[#065F46]/45',
        medallionIcon: 'text-white',
        cardBorder: 'border-[#6EE7B7]/70',
        cardBg: 'bg-gradient-to-br from-[#F2FDF9] via-white to-[#E6FBF2]/75',
        accentText: 'text-[#047857]',
      };
    case 'crown':
      return {
        medallionBg: 'bg-gradient-to-br from-[#FDE047] via-[#D4A338] to-[#2D3B22]',
        medallionBorder: 'border-[#D4A338]/75',
        medallionIcon: 'text-[#FFFDF5]',
        cardBorder: 'border-[#D4A338]/85',
        cardBg: 'bg-gradient-to-br from-[#FFFDF4] via-white to-[#F6EBC8]/75',
        accentText: 'text-[#7A540C]',
      };
    case 'diamond':
    default:
      return {
        medallionBg: 'bg-gradient-to-br from-[#E0F2FE] via-[#7DD3FC] to-[#1E3A5F]',
        medallionBorder: 'border-[#0369A1]/45',
        medallionIcon: 'text-white',
        cardBorder: 'border-[#7DD3FC]/80',
        cardBg: 'bg-gradient-to-br from-[#F4FAFF] via-white to-[#E6F4FE]/75',
        accentText: 'text-[#0369A1]',
      };
  }
}

function TierEmblemIcon({ tier, className }: { tier: StreakBadgeTier; className?: string }) {
  switch (tier) {
    case 'ember':
      return <Flame className={className} aria-hidden="true" />;
    case 'crest':
      return <ShieldCheck className={className} aria-hidden="true" />;
    case 'emerald':
      return <Trophy className={className} aria-hidden="true" />;
    case 'crown':
      return <Crown className={className} aria-hidden="true" />;
    case 'diamond':
      return <Gem className={className} aria-hidden="true" />;
    case 'ribbon':
    case 'bronze':
    case 'silver':
    case 'gold':
    default:
      return <Award className={className} aria-hidden="true" />;
  }
}

export function BadgesDrawer({
  isOpen,
  onClose,
  effectiveStreakCount,
  studiedToday,
  todayKey,
  unlockedBadges,
  nextMilestone,
  onStartStudying,
  ownedShopBadgeIds = [],
  equippedShopBadgeId = null,
  equippedProfileFrameId = null,
  onEquipShopBadge,
  onEquipProfileFrame,
  userName = 'Learner',
  rewardPoints = 0,
  totalEarnedPoints = 0,
  onOpenRewardsShop,
}: BadgesDrawerProps) {
  const [filterMode, setFilterMode] = useState<BadgeFilterMode>('all');
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);

  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);

  useEffect(() => {
    if (!isOpen) {
      setDragOffsetY(0);
      setIsDraggingSheet(false);
      dragStartYRef.current = null;
      return;
    }

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  const unlockedMap = useMemo(() => {
    const map = new Map<number, UnlockedStreakBadge>();
    for (const badge of unlockedBadges) {
      map.set(badge.target, badge);
    }
    return map;
  }, [unlockedBadges]);

  const qalamRankInfo = useMemo(
    () => getQalamRankInfo(totalEarnedPoints),
    [totalEarnedPoints]
  );

  const allDisplayMilestones = useMemo<StreakMilestoneDefinition[]>(
    () => getStreakMilestoneTargetsForDisplay(effectiveStreakCount, unlockedBadges),
    [effectiveStreakCount, unlockedBadges]
  );

  const unlockedItems = useMemo(
    () =>
      allDisplayMilestones
        .map((milestone) => {
          const record = unlockedMap.get(milestone.target);
          return record ? { milestone, record } : null;
        })
        .filter(
          (
            item
          ): item is {
            milestone: StreakMilestoneDefinition;
            record: UnlockedStreakBadge;
          } => item !== null
        ),
    [allDisplayMilestones, unlockedMap]
  );

  const upcomingItems = useMemo(
    () => allDisplayMilestones.filter((milestone) => !unlockedMap.has(milestone.target)),
    [allDisplayMilestones, unlockedMap]
  );

  if (!isOpen) return null;

  const handleSheetTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    dragStartYRef.current = e.touches[0].clientY;
    dragStartTimeRef.current = Date.now();
    setIsDraggingSheet(true);
  };

  const handleSheetTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : 0);
  };

  const handleSheetTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    const elapsed = Math.max(1, Date.now() - dragStartTimeRef.current);
    const velocity = dragOffsetY / elapsed;
    const shouldClose = dragOffsetY > 90 || (dragOffsetY > 40 && velocity > 0.45);
    dragStartYRef.current = null;
    setIsDraggingSheet(false);
    setDragOffsetY(0);
    if (shouldClose) {
      onClose();
    }
  };

  const showUnlockedSection = filterMode === 'all' || filterMode === 'unlocked';
  const showUpcomingSection = filterMode === 'all' || filterMode === 'upcoming';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#182111]/55 backdrop-blur-[2px] p-3 pt-10 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="badges-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        style={
          dragOffsetY > 0 || isDraggingSheet
            ? {
                transform: `translateY(${dragOffsetY}px)`,
                transition: isDraggingSheet
                  ? 'none'
                  : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : undefined
        }
        className="flex h-[min(86dvh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-3xl md:rounded-2xl border border-[#2D3B22]/25 bg-[#FAFBF8] shadow-2xl transition-transform duration-200"
      >
        {/* Mobile Swipe-Down Handle */}
        <div
          onTouchStart={handleSheetTouchStart}
          onTouchMove={handleSheetTouchMove}
          onTouchEnd={handleSheetTouchEnd}
          onTouchCancel={handleSheetTouchEnd}
          className="md:hidden flex flex-col items-center justify-center bg-[#24301B] pt-2.5 pb-1 cursor-grab active:cursor-grabbing touch-none shrink-0"
          aria-hidden="true"
        >
          <span className="h-1.5 w-11 rounded-full bg-[#DCE5D3]/50" />
        </div>

        {/* Top Olive Bar */}
        <header
          onTouchStart={handleSheetTouchStart}
          onTouchMove={handleSheetTouchMove}
          onTouchEnd={handleSheetTouchEnd}
          onTouchCancel={handleSheetTouchEnd}
          className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#24301B] via-[#2D3B22] to-[#3B4D2B] px-4 sm:px-6 py-3 md:py-3.5 text-[#FAFBF8] shrink-0 touch-pan-x"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#16200F]/80 border border-[#FACC15]/35 text-[#FACC15]">
              <Award className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <h2
                  id="badges-drawer-title"
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-xl font-bold text-[#FACC15] leading-none"
                >
                  الأوسمة والإنجازات
                </h2>
                <span className="font-display text-base font-semibold text-white">
                  Streak Badges
                </span>
                <span className="font-mono text-xs font-semibold text-[#FEF08A] tabular-nums">
                  ({unlockedItems.length}/{allDisplayMilestones.length})
                </span>
              </div>
              <p className="text-xs text-[#DCE5D3] mt-0.5 leading-snug">
                Milestone rewards unlocked through your daily Arabic study consistency
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Streak Badges"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer touch-manipulation"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-6">
          {/* Learner Profile & Active Frame/Badge Identity */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <FramedUserAvatar
                initials={getUserInitials(userName)}
                equippedFrameId={equippedProfileFrameId}
                size="lg"
                surface="light"
                showFrameTooltip
                rankTitleAr={qalamRankInfo.currentRank.titleAr}
                rankTitleEn={qalamRankInfo.currentRank.titleEn}
                tooltipAlign="left"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <p className="font-display text-base font-bold text-[#1F2718] truncate">
                    {userName}
                  </p>
                  <CompactShopBadgeEmblem
                    equippedBadgeId={equippedShopBadgeId}
                    equippedFrameId={equippedProfileFrameId}
                    rankTitleAr={qalamRankInfo.currentRank.titleAr}
                    rankTitleEn={qalamRankInfo.currentRank.titleEn}
                    tooltipAlign="center"
                    size="md"
                  />
                </div>
                <p className="text-xs font-semibold text-[#5A6552]">
                  <span dir="rtl" lang="ar" className="font-arabic-cairo text-[#2D3B22]">
                    {qalamRankInfo.currentRank.titleAr}
                  </span>
                  {' · '}
                  {qalamRankInfo.currentRank.titleEn}
                </p>
              </div>
            </div>
            {onOpenRewardsShop && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenRewardsShop();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D3B22] px-3 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>المتجر · {rewardPoints} pts</span>
              </button>
            )}
          </div>

          {/* Consistency Summary & Filter Toolbar */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:divide-x sm:divide-[#EEF2E9]">
              <div className="min-w-0 sm:pr-4">
                <p className="text-xs font-medium text-[#5A6552]">Current Streak</p>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-bold tabular-nums text-[#1F2718]">
                    {effectiveStreakCount}
                  </span>
                  <span className="text-xs font-medium text-[#5A6552]">
                    {effectiveStreakCount === 1 ? 'day' : 'days'}
                  </span>
                  <span className="text-xs text-[#6B7861]" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      studiedToday ? 'text-[#9A6F14]' : 'text-[#5A6552]'
                    }`}
                  >
                    {studiedToday ? 'Active today' : 'Study today to keep going'}
                  </span>
                </div>
              </div>

              <div className="min-w-0 sm:px-4">
                <p className="text-xs font-medium text-[#5A6552]">Unlocked Rewards</p>
                <div className="mt-1 flex items-baseline gap-1.5">
                  <span className="font-mono text-2xl font-bold tabular-nums text-[#2D3B22]">
                    {unlockedItems.length}
                  </span>
                  <span className="font-mono text-xs font-medium tabular-nums text-[#6B7861]">
                    of {allDisplayMilestones.length} milestones
                  </span>
                </div>
              </div>

              <div className="min-w-0 sm:pl-4 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <p className="text-xs font-medium text-[#5A6552]">Next Milestone</p>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#9A6F14]">
                    {nextMilestone.daysLeft}{' '}
                    {nextMilestone.daysLeft === 1 ? 'day' : 'days'} left
                  </span>
                </div>
                <p className="text-sm font-bold text-[#1F2718] truncate">
                  {nextMilestone.rewardEn}{' '}
                  <span className="font-mono text-xs font-medium text-[#5A6552]">
                    ({nextMilestone.target}d)
                  </span>
                </p>
                <div
                  role="progressbar"
                  aria-label={`Progress toward ${nextMilestone.rewardEn}`}
                  aria-valuenow={effectiveStreakCount}
                  aria-valuemin={0}
                  aria-valuemax={nextMilestone.target}
                  className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2E9]"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#D4A338] to-[#3E522D] transition-all duration-500 ease-out"
                    style={{ width: `${nextMilestone.progressPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Qalam Rank Summary Banner */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#E8C97A]/70 bg-gradient-to-r from-[#FFFDF4] to-[#FBF3DC]/70 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2D3B22] text-[#FACC15]">
                  <Award className="h-4 w-4" aria-hidden="true" />
                </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-1.5 text-xs sm:text-sm font-bold text-[#1F2718]">
                      <span dir="rtl" lang="ar" className="font-arabic-cairo text-[#2D3B22]">
                        {qalamRankInfo.currentRank.titleAr}
                      </span>
                      <span className="text-[#9A6F14]">· {qalamRankInfo.currentRank.titleEn}</span>
                      <span className="font-mono text-[11px] font-semibold text-[#5A6552] tabular-nums">
                        ({qalamRankInfo.totalEarned} pts earned)
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5A6552]">
                      {qalamRankInfo.nextRank
                        ? `${qalamRankInfo.pointsToNext} pts left for ${qalamRankInfo.nextRank.titleAr} · ${qalamRankInfo.nextRank.titleEn}`
                        : 'Top Qalam Rank reached · أعلى رتبة في قلم'}
                    </p>
                  </div>
              </div>

              {onOpenRewardsShop && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenRewardsShop();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2D3B22] px-3 py-1.5 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="font-arabic-cairo">الرتب والمتجر · Ranks</span>
                </button>
              )}
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-t border-[#EEF2E9] pt-3.5">
              <div
                role="tablist"
                aria-label="Filter streak badges"
                className="inline-flex w-full sm:w-auto flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#F4F7EF] p-1 shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'all'}
                  onClick={() => setFilterMode('all')}
                  className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    filterMode === 'all'
                      ? 'bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                      : 'text-[#5A6552] hover:text-[#1F2718]'
                  }`}
                >
                  الكل · All ({allDisplayMilestones.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'unlocked'}
                  onClick={() => setFilterMode('unlocked')}
                  className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    filterMode === 'unlocked'
                      ? 'bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                      : 'text-[#5A6552] hover:text-[#1F2718]'
                  }`}
                >
                  المكتسبة · Unlocked ({unlockedItems.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={filterMode === 'upcoming'}
                  onClick={() => setFilterMode('upcoming')}
                  className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    filterMode === 'upcoming'
                      ? 'bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                      : 'text-[#5A6552] hover:text-[#1F2718]'
                  }`}
                >
                  القادمة · Upcoming ({upcomingItems.length})
                </button>
              </div>

              <p className="text-xs text-[#6B7861]">
                Earned badges remain saved with their achievement date across sessions.
              </p>
            </div>
          </div>

          {/* Unlocked Badges Section */}
          {showUnlockedSection && (
            <section aria-labelledby="badges-unlocked-heading" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <h3
                    id="badges-unlocked-heading"
                    className="font-display text-base font-bold text-[#1F2718]"
                  >
                    Unlocked Milestones
                  </h3>
                  <span
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-cairo text-sm font-bold text-[#3B4D2B]"
                  >
                    الأوسمة المكتسبة
                  </span>
                </div>
                <span className="font-mono text-xs text-[#5A6552] tabular-nums">
                  {unlockedItems.length} earned
                </span>
              </div>

              {unlockedItems.length === 0 ? (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white p-6 text-center space-y-3">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E8B948]/50 bg-[#FBF3DC] text-[#9A6F14]">
                    <Award className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <div className="space-y-1 max-w-md mx-auto">
                    <p
                      dir="rtl"
                      lang="ar"
                      className="font-arabic-cairo text-base font-bold text-[#2D3B22]"
                    >
                      وسامك الأول على بُعد أيام قليلة
                    </p>
                    <p className="text-xs text-[#5A6552] leading-relaxed">
                      No milestone badges unlocked yet. Study for{' '}
                      <span className="font-semibold text-[#1F2718]">
                        {nextMilestone.target} consecutive days
                      </span>{' '}
                      to earn your first{' '}
                      <span className="font-semibold text-[#9A6F14]">
                        {nextMilestone.rewardEn}
                      </span>{' '}
                      reward.
                    </p>
                  </div>
                  {onStartStudying && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onStartStudying();
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="font-arabic-cairo">ابدأ الدراسة</span>
                      <span className="text-[#DCE5D3]">· Study Now</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {unlockedItems.map(({ milestone, record }) => {
                    const style = getTierVisualStyle(milestone.tier);
                    const isUnlockedToday = record.unlockedAtDate === todayKey;
                    const formattedDate = formatBadgeAchievementDate(record.unlockedAtDate);

                    return (
                      <article
                        key={milestone.target}
                        className={`flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition-colors ${style.cardBorder} ${style.cardBg}`}
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div
                              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border shadow-xs ${style.medallionBg} ${style.medallionBorder} ${style.medallionIcon}`}
                            >
                              <TierEmblemIcon tier={milestone.tier} className="h-5 w-5" />
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0 text-[#3E522D]"
                                aria-hidden="true"
                              />
                              <span className="text-[#2D3B22]">Unlocked</span>
                              {isUnlockedToday && (
                                <>
                                  <span className="text-[#9AA592]" aria-hidden="true">
                                    ·
                                  </span>
                                  <span className="inline-flex items-center gap-1 text-[#9A6F14]">
                                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    Today
                                  </span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold tabular-nums text-[#5A6552]">
                              <span>{milestone.target}-Day Streak</span>
                            </div>
                            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                              <h4 className="font-display text-base font-bold text-[#1F2718]">
                                {milestone.rewardEn}
                              </h4>
                              <span
                                dir="rtl"
                                lang="ar"
                                className={`font-arabic-cairo text-sm font-bold ${style.accentText}`}
                              >
                                {milestone.rewardAr}
                              </span>
                            </div>
                            <p className="text-xs text-[#5A6552] leading-relaxed">
                              {milestone.descriptionEn}
                            </p>
                          </div>
                        </div>

                        <div className="mt-4 pt-3 border-t border-[#DCE5D3]/70 flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#5A6552]">
                            <Calendar className="h-3.5 w-3.5 shrink-0 text-[#6B7861]" aria-hidden="true" />
                            <span>Achieved</span>
                          </span>
                          <time
                            dateTime={record.unlockedAtDate}
                            className="font-mono font-semibold tabular-nums text-[#1F2718]"
                          >
                            {formattedDate}
                          </time>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Rewards Shop Achievement Badges & Profile Frames Section */}
          {showUnlockedSection && (ownedShopBadgeIds.length > 0 || onOpenRewardsShop) && (
            <section aria-label="Shop achievement badges and profile frames" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <h3 className="font-display text-base font-bold text-[#1F2718]">
                    Badges &amp; Profile Frames
                  </h3>
                  <span
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-cairo text-sm font-bold text-[#3B4D2B]"
                  >
                    أوسمة وإطارات متجر المكافآت
                  </span>
                </div>
                {onOpenRewardsShop && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenRewardsShop();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8B948]/60 bg-[#FBF3DC] px-3 py-1.5 text-xs font-bold text-[#8A610C] hover:brightness-95 transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="font-arabic-cairo">متجر المكافآت</span>
                    <span className="font-mono text-[11px] tabular-nums">({rewardPoints} pts)</span>
                  </button>
                )}
              </div>

              {ownedShopBadgeIds.length === 0 ? (
                <div className="rounded-2xl border border-[#DCE5D3] bg-white px-4 py-3.5 text-xs text-[#5A6552]">
                  Unlock badges and ornate profile frames like{' '}
                  <strong className="text-[#2D3B22]">Guardian of Dād</strong> and{' '}
                  <strong className="text-[#2D3B22]">Golden Calligrapher Frame</strong> in the Rewards Shop.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {REWARDS_SHOP_CATALOG.filter(
                    (item) =>
                      item.category === 'achievement_badge' &&
                      ownedShopBadgeIds.includes(item.id)
                  ).map((badge) => {
                    const isFrame = badge.badgeKind === 'frame';
                    const isEquipped = isFrame
                      ? equippedProfileFrameId === badge.id
                      : equippedShopBadgeId === badge.id;
                    const visual = getShopCollectibleVisual(badge.id);

                    return (
                      <article
                        key={badge.id}
                        className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-2xs transition-all ${
                          isEquipped
                            ? 'border-[#3E522D] bg-gradient-to-br from-[#F7FAF3] via-white to-[#EEF2E9]/70'
                            : 'border-[#D4A338]/70 bg-gradient-to-br from-[#FFFDF4] via-white to-[#FBF3DC]/75'
                        }`}
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {visual ? (
                            <span
                              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border shadow-2xs ${visual.badgeBgClass} ${visual.badgeBorderClass} ${visual.badgeTextClass}`}
                            >
                              <CollectibleEmblemGlyph
                                visual={visual}
                                iconClassName="h-5 w-5"
                                glyphClassName="text-xl"
                              />
                            </span>
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4A338]/60 bg-gradient-to-br from-[#FEF08A] to-[#D4A338] text-[#1F2718]">
                              <Crown className="h-5 w-5" aria-hidden="true" />
                            </div>
                          )}
                          <div className="min-w-0 space-y-0.5 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <h4
                                dir="rtl"
                                lang="ar"
                                className="font-arabic-cairo text-sm font-bold text-[#1F2718]"
                              >
                                {badge.titleAr}
                              </h4>
                              <span className="rounded-md bg-[#EEF2E9] px-1.5 py-0.5 text-[10px] font-bold text-[#2D3B22]">
                                {isFrame ? 'إطار · Frame' : 'وسام · Badge'}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-[#5A6552]">{badge.titleEn}</p>
                            <p className="text-[11px] text-[#6B7861] leading-snug">
                              {badge.descriptionEn}
                            </p>
                          </div>
                        </div>

                        {(onEquipShopBadge || onEquipProfileFrame) && (
                          <button
                            type="button"
                            onClick={() => {
                              if (isFrame) {
                                onEquipProfileFrame?.(isEquipped ? null : badge.id);
                              } else {
                                onEquipShopBadge?.(isEquipped ? null : badge.id);
                              }
                            }}
                            className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                              isEquipped
                                ? 'border border-[#3E522D]/35 bg-[#EEF2E9] text-[#2D3B22] hover:bg-[#E2EAD9]'
                                : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                            }`}
                          >
                            {isEquipped ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 text-[#3E522D]" aria-hidden="true" />
                                <span className="font-arabic-cairo">مفعّل (انقر للإزالة) · Active</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                <span className="font-arabic-cairo">تجهيز في الملف · Equip</span>
                              </>
                            )}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Upcoming Locked Milestones Section */}
          {showUpcomingSection && upcomingItems.length > 0 && (
            <section aria-labelledby="badges-upcoming-heading" className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                  <h3
                    id="badges-upcoming-heading"
                    className="font-display text-base font-bold text-[#1F2718]"
                  >
                    Upcoming Milestones
                  </h3>
                  <span
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-cairo text-sm font-bold text-[#3B4D2B]"
                  >
                    الأهداف القادمة
                  </span>
                </div>
                <span className="font-mono text-xs text-[#5A6552] tabular-nums">
                  {upcomingItems.length} remaining
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {upcomingItems.map((milestone) => {
                  const daysRemaining = Math.max(1, milestone.target - effectiveStreakCount);
                  const isImmediateNext = milestone.target === nextMilestone.target;

                  return (
                    <article
                      key={milestone.target}
                      className={`flex flex-col justify-between rounded-2xl border p-4 transition-colors ${
                        isImmediateNext
                          ? 'border-[#D4A338]/60 bg-white'
                          : 'border-[#DCE5D3] bg-[#F4F7EF]/85'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCE5D3] bg-[#EEF2E9] text-[#6B7861]">
                            <Lock className="h-4.5 w-4.5" aria-hidden="true" />
                          </div>

                          <span className="font-mono text-[11px] font-semibold tabular-nums text-[#6B7861]">
                            {isImmediateNext ? 'Up Next' : 'Locked'}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <p className="font-mono text-[11px] font-semibold tabular-nums text-[#5A6552]">
                            {milestone.target}-Day Streak Goal
                          </p>
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                            <h4 className="font-display text-base font-bold text-[#2D3B22]">
                              {milestone.rewardEn}
                            </h4>
                            <span
                              dir="rtl"
                              lang="ar"
                              className="font-arabic-cairo text-sm font-bold text-[#5A6552]"
                            >
                              {milestone.rewardAr}
                            </span>
                          </div>
                          <p className="text-xs text-[#6B7861] leading-relaxed">
                            {milestone.descriptionEn}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 pt-3 border-t border-[#DCE5D3]/70 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-medium text-[#5A6552]">Remaining</span>
                          <span className="font-mono font-semibold tabular-nums text-[#9A6F14]">
                            {daysRemaining} {daysRemaining === 1 ? 'day' : 'days'} left
                          </span>
                        </div>
                        {isImmediateNext && (
                          <div
                            className="h-1.5 w-full overflow-hidden rounded-full bg-[#EEF2E9]"
                            aria-hidden="true"
                          >
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#D4A338] to-[#3E522D] transition-all duration-500 ease-out"
                              style={{ width: `${nextMilestone.progressPct}%` }}
                            />
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </section>
    </div>
  );
}
