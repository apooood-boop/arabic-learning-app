import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Check,
  CheckCircle2,
  Coins,
  GraduationCap,
  Headphones,
  History,
  Lock,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import {
  DAILY_GOAL_POINTS,
  LEARNED_WORD_POINTS,
  LESSON_COMPLETED_POINTS,
  MAX_STREAK_FREEZE_CHARGES,
  QUICK_STUDY_SESSION_POINTS,
  REWARD_CATEGORY_META,
  REWARDS_SHOP_CATALOG,
} from '../data/rewardsCatalog';
import { getQalamRankInfo, QALAM_RANKS } from '../data/qalamRanks';
import type {
  ArabicFontStyle,
  ReaderPreferences,
  ReaderTheme,
  RewardCategory,
  RewardShopItem,
  RewardsWalletState,
  StreakFreezeState,
} from '../types/arabic';
import { normalizeReadingTheme } from '../utils/readerTheme';

export interface RewardsShopModalProps {
  isOpen: boolean;
  onClose: () => void;
  wallet: RewardsWalletState;
  streakFreeze: StreakFreezeState;
  preferences: ReaderPreferences;
  onPurchaseItem: (item: RewardShopItem) => { ok: boolean; message?: string };
  onApplyItem: (item: RewardShopItem) => void;
}

function getCategoryIcon(category: RewardCategory) {
  switch (category) {
    case 'streak_protection':
      return ShieldCheck;
    case 'reader_font':
      return Type;
    case 'reader_theme':
      return Palette;
    case 'study_tools':
      return SlidersHorizontal;
    case 'audio_studio':
      return Headphones;
    case 'exam_tools':
      return GraduationCap;
    case 'achievement_badge':
    default:
      return Award;
  }
}

function getThemeSwatch(theme?: ReaderTheme): { bg: string; accent: string; border: string } {
  switch (theme) {
    case 'sepia':
      return {
        bg: 'bg-[#FBF4E4]',
        accent: 'bg-[#5A3E24]',
        border: 'border-[#DFCFAF]',
      };
    case 'dark':
      return {
        bg: 'bg-[#161D12]',
        accent: 'bg-[#FACC15]',
        border: 'border-[#2E3C23]',
      };
    case 'olive':
      return {
        bg: 'bg-[#24301B]',
        accent: 'bg-[#E8B948]',
        border: 'border-[#4A5E37]',
      };
    default:
      return {
        bg: 'bg-white',
        accent: 'bg-[#2D3B22]',
        border: 'border-[#DCE5D3]',
      };
  }
}

function getFontPreviewClass(font?: ArabicFontStyle): string {
  if (font === 'amiri') return 'font-arabic-amiri';
  if (font === 'naskh') return 'font-arabic-naskh';
  if (font === 'heritage') return 'font-arabic-heritage';
  return 'font-arabic-scheherazade';
}

export function RewardsShopModal({
  isOpen,
  onClose,
  wallet,
  streakFreeze,
  preferences,
  onPurchaseItem,
  onApplyItem,
}: RewardsShopModalProps) {
  const [selectedCategory, setSelectedCategory] = useState<'all' | RewardCategory>('all');
  const [feedbackNotice, setFeedbackNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setFeedbackNotice(null);
      return;
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  const activeTheme = normalizeReadingTheme(preferences.readingTheme);
  const ownedSet = useMemo(() => new Set(wallet.ownedItemIds), [wallet.ownedItemIds]);
  const rankInfo = useMemo(() => getQalamRankInfo(wallet.totalEarned), [wallet.totalEarned]);
  const nonConsumableCount = useMemo(
    () => REWARDS_SHOP_CATALOG.filter((item) => !item.consumable).length,
    []
  );

  const visibleCategories = useMemo(
    () =>
      selectedCategory === 'all'
        ? REWARD_CATEGORY_META
        : REWARD_CATEGORY_META.filter((c) => c.id === selectedCategory),
    [selectedCategory]
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#182111]/60 backdrop-blur-[2px] p-3 pt-10 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rewards-shop-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="flex h-[min(88dvh,760px)] w-full max-w-4xl flex-col overflow-hidden rounded-3xl md:rounded-2xl border border-[#2D3B22]/25 bg-[#FAFBF8] shadow-2xl">
        {/* Top Olive & Gold Shop Header */}
        <header className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#24301B] via-[#2D3B22] to-[#3B4D2B] px-4 sm:px-6 py-3.5 text-[#FAFBF8] shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#16200F]/85 border border-[#FACC15]/40 text-[#FACC15]">
              <Coins className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h2
                  id="rewards-shop-title"
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-lg sm:text-xl font-bold text-[#FACC15] leading-none"
                >
                  متجر المكافآت
                </h2>
                <span className="font-display text-sm sm:text-base font-semibold text-white">
                  Rewards Shop
                </span>
              </div>
              <p className="text-xs text-[#DCE5D3] mt-0.5 leading-snug">
                Redeem Achievement Points for reader fonts, calm themes, Streak Freeze, and badges
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Rewards Shop"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer touch-manipulation"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
          {/* Balance Hero + Earning Rules */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0 flex-1">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#E8B948]/60 bg-gradient-to-br from-[#FBF3DC] to-[#F5E0A3] text-[#8A610C] shadow-2xs">
                  <Coins className="h-6 w-6" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#5A6552]">
                    <span className="font-arabic-cairo text-[#2D3B22]">رصيدي</span> · Balance
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-baseline gap-2">
                    <span className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#1F2718]">
                      {wallet.balance}
                    </span>
                    <span className="text-xs font-semibold text-[#9A6F14]">
                      نقطة إنجاز · pts
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <div className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-2 text-xs">
                  <span className="text-[#5A6552]">تجميد السلسلة · Freeze: </span>
                  <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                    {streakFreeze.charges}/{MAX_STREAK_FREEZE_CHARGES}
                  </span>
                </div>
                <div className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-2 text-xs">
                  <span className="text-[#5A6552]">المملوكة · Owned: </span>
                  <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                    {wallet.ownedItemIds.length}/{nonConsumableCount}
                  </span>
                </div>
              </div>
            </div>

            {/* Compact Point Earning Guide */}
            <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3.5 py-2.5 text-[11px] text-[#5A6552] flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1 font-bold text-[#2D3B22]">
                <Sparkles className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                <span>اكسب النقاط · Earn Points:</span>
              </span>
              <span>
                الهدف اليومي · Daily Goal{' '}
                <strong className="font-mono text-[#9A6F14]">+{DAILY_GOAL_POINTS}</strong>
              </span>
              <span>
                إكمال درس · Lesson{' '}
                <strong className="font-mono text-[#9A6F14]">+{LESSON_COMPLETED_POINTS}</strong>
              </span>
              <span>
                دراسة سريعة · Quick Study{' '}
                <strong className="font-mono text-[#9A6F14]">+{QUICK_STUDY_SESSION_POINTS}</strong>
              </span>
              <span>
                كلمة متقنة · Word{' '}
                <strong className="font-mono text-[#9A6F14]">+{LEARNED_WORD_POINTS}</strong>
              </span>
              <span>
                سلسلة 7/14/30 · Streaks{' '}
                <strong className="font-mono text-[#9A6F14]">+30/+60/+150</strong>
              </span>
            </div>

            {wallet.recentEarnings && wallet.recentEarnings.length > 0 && (
              <details className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3.5 py-2 text-xs">
                <summary className="flex items-center justify-between gap-2 cursor-pointer list-none font-bold text-[#2D3B22]">
                  <span className="inline-flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-[#5A6552]" aria-hidden="true" />
                    <span className="font-arabic-cairo">آخر المكاسب · Recent Activity</span>
                  </span>
                  <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[#6B7861]">
                    {Math.min(5, wallet.recentEarnings.length)}/5
                  </span>
                </summary>
                <div className="mt-2.5 max-h-[200px] overflow-y-auto overscroll-contain space-y-1.5 pr-1">
                  {wallet.recentEarnings.slice(0, 5).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-2.5 rounded-xl border border-[#EEF2E9] bg-white px-2.5 py-1.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          dir="rtl"
                          lang="ar"
                          className="font-arabic-cairo text-[11px] font-bold text-[#1F2718] truncate leading-snug text-right sm:text-left"
                        >
                          {entry.labelAr}
                        </p>
                        <p className="text-[10px] text-[#5A6552] truncate leading-tight">
                          {entry.labelEn}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-md border border-[#E8B948]/55 bg-[#FBF3DC] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#8A610C]">
                        +{entry.points}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            )}

            {/* Qalam Ranks Card (Strictly derived from cumulative wallet.totalEarned) */}
            <div className="rounded-2xl border border-[#E8C97A]/75 bg-gradient-to-br from-[#FFFDF5] via-[#FAFBF8] to-[#FBF3DC]/65 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D4A338]/60 bg-gradient-to-br from-[#2D3B22] to-[#3B4D2B] text-[#FACC15] shadow-2xs">
                    <Award className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-[#6B7861]">
                      رتبتك في قلم · Qalam Rank
                    </p>
                    <div className="flex flex-wrap items-baseline gap-2">
                      <span dir="rtl" lang="ar" className="font-arabic-cairo text-base sm:text-lg font-bold text-[#2D3B22]">
                        {rankInfo.currentRank.titleAr}
                      </span>
                      <span className="text-sm font-bold text-[#9A6F14]">
                        · {rankInfo.currentRank.titleEn}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                  <span className="rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 font-mono font-bold tabular-nums text-[#2D3B22]">
                    {rankInfo.totalEarned} pts earned
                  </span>
                  <span className="text-[11px] font-medium text-[#5A6552]">
                    الإنفاق لا يُنقص الرتبة · Never drops on spend
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  {rankInfo.nextRank ? (
                    <>
                      <span className="text-[#5A6552]">
                        الرتبة القادمة · Next:{' '}
                        <strong className="text-[#2D3B22]">
                          {rankInfo.nextRank.titleAr} · {rankInfo.nextRank.titleEn}
                        </strong>
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[#9A6F14]">
                        متبقي {rankInfo.pointsToNext} نقطة · {rankInfo.pointsToNext} pts left
                      </span>
                    </>
                  ) : (
                    <span className="font-bold text-[#244316]">
                      بلغت أعلى رتب قلم · Maximum Qalam Rank Achieved!
                    </span>
                  )}
                </div>
                <div
                  role="progressbar"
                  aria-label="Progress toward next Qalam Rank"
                  aria-valuenow={rankInfo.progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="h-2 w-full overflow-hidden rounded-full bg-[#DCE5D3]"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#3E522D] via-[#9A6F14] to-[#FACC15] transition-all duration-500"
                    style={{ width: `${rankInfo.progressPct}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
                {QALAM_RANKS.map((tier) => {
                  const isCurrent = tier.id === rankInfo.currentRank.id;
                  const isReached = rankInfo.totalEarned >= tier.minPoints;
                  return (
                    <div
                      key={tier.id}
                      className={`rounded-xl border px-2.5 py-2 text-center transition-colors ${
                        isCurrent
                          ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                          : isReached
                            ? 'border-[#C6D9B7] bg-[#EEF5E8] text-[#244316]'
                            : 'border-[#DCE5D3] bg-white text-[#6B7861]'
                      }`}
                    >
                      <p dir="rtl" lang="ar" className="font-arabic-cairo text-xs font-bold leading-tight">
                        {tier.titleAr}
                      </p>
                      <p className={`text-[10.5px] font-semibold ${isCurrent ? 'text-white' : ''}`}>
                        {tier.titleEn}
                      </p>
                      <p className={`mt-0.5 font-mono text-[10px] tabular-nums ${isCurrent ? 'text-[#FEF08A]' : 'opacity-80'}`}>
                        {tier.maxPoints === null
                          ? `${tier.minPoints}+`
                          : `${tier.minPoints}–${tier.maxPoints}`}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Category Filter Tabs */}
            <div
              role="tablist"
              aria-label="Filter shop categories"
              className="flex flex-wrap items-center gap-1.5 pt-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={selectedCategory === 'all'}
                onClick={() => setSelectedCategory('all')}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                    : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#5A6552] hover:text-[#1F2718]'
                }`}
              >
                الكل · All
              </button>
              {REWARD_CATEGORY_META.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    selectedCategory === cat.id
                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                      : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#5A6552] hover:text-[#1F2718]'
                  }`}
                >
                  {cat.titleAr} · {cat.titleEn}
                </button>
              ))}
            </div>
          </div>

          {feedbackNotice && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-4 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 ${
                feedbackNotice.ok
                  ? 'border-[#CFE0C3] bg-[#EEF2E9] text-[#2D3B22]'
                  : 'border-[#E8B948] bg-[#FBF3DC] text-[#9A6F14]'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{feedbackNotice.text}</span>
              </span>
              <button
                type="button"
                onClick={() => setFeedbackNotice(null)}
                aria-label="Dismiss shop notice"
                className="p-1 rounded-md hover:bg-black/5 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Category Sections */}
          <div className="space-y-6">
            {visibleCategories.map((cat) => {
              const Icon = getCategoryIcon(cat.id);
              const items = REWARDS_SHOP_CATALOG.filter((item) => item.category === cat.id);

              return (
                <section key={cat.id} className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 px-0.5">
                    <Icon className="h-4 w-4 text-[#9A6F14]" aria-hidden="true" />
                    <h3
                      dir="rtl"
                      lang="ar"
                      className="font-arabic-cairo text-sm sm:text-base font-bold text-[#2D3B22]"
                    >
                      {cat.titleAr}
                    </h3>
                    <span className="text-xs font-semibold text-[#5A6552]">· {cat.titleEn}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {items.map((item) => {
                      const isConsumable = Boolean(item.consumable);
                      const isOwned = !isConsumable && ownedSet.has(item.id);
                      const isStreakFreezeMaxed =
                        item.id === 'streak-freeze' &&
                        streakFreeze.charges >= MAX_STREAK_FREEZE_CHARGES;

                      const isActive =
                        (item.category === 'reader_font' &&
                          item.fontValue &&
                          preferences.fontStyle === item.fontValue) ||
                        (item.category === 'reader_theme' &&
                          item.themeValue &&
                          activeTheme === item.themeValue) ||
                        (item.category === 'achievement_badge' &&
                          wallet.equippedShopBadgeId === item.id) ||
                        ((item.category === 'audio_studio' ||
                          item.category === 'exam_tools' ||
                          item.category === 'study_tools') &&
                          isOwned);

                      const canAfford = wallet.balance >= item.price;
                      const pointsMissing = Math.max(0, item.price - wallet.balance);
                      const themeSwatch =
                        item.category === 'reader_theme' ? getThemeSwatch(item.themeValue) : null;

                      return (
                        <article
                          key={item.id}
                          className={`flex flex-col justify-between rounded-2xl border p-4 transition-all ${
                            isActive
                              ? 'border-[#3E522D] bg-gradient-to-br from-[#F7FAF3] via-white to-[#EEF2E9]/70 shadow-xs'
                              : isOwned
                              ? 'border-[#CFE0C3] bg-white'
                              : 'border-[#DCE5D3] bg-white'
                          }`}
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <h4
                                  dir="rtl"
                                  lang="ar"
                                  className="font-arabic-cairo text-sm sm:text-base font-bold text-[#1F2718] leading-snug"
                                >
                                  {item.titleAr}
                                </h4>
                                <p className="text-xs font-semibold text-[#5A6552]">
                                  {item.titleEn}
                                </p>
                              </div>

                              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E8B948]/50 bg-[#FBF3DC] px-2 py-1 font-mono text-xs font-bold tabular-nums text-[#8A610C]">
                                <Coins className="h-3 w-3" aria-hidden="true" />
                                {item.price}
                              </span>
                            </div>

                            {item.previewSampleAr && (
                              <p
                                dir="rtl"
                                lang="ar"
                                className={`rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3 py-2 text-center text-base sm:text-lg text-[#1F2718] ${getFontPreviewClass(
                                  item.fontValue
                                )}`}
                              >
                                {item.previewSampleAr}
                              </p>
                            )}

                            {themeSwatch && (
                              <div
                                className={`flex items-center justify-between rounded-xl border px-3 py-2 ${themeSwatch.bg} ${themeSwatch.border}`}
                                aria-hidden="true"
                              >
                                <span
                                  className={`h-3.5 w-3.5 rounded-full ${themeSwatch.accent}`}
                                />
                                <span
                                  dir="rtl"
                                  lang="ar"
                                  className={`font-arabic-scheherazade text-sm font-bold ${
                                    item.themeValue === 'dark' || item.themeValue === 'olive'
                                      ? 'text-[#FAFBF8]'
                                      : 'text-[#1F2718]'
                                  }`}
                                >
                                  نموذج القراءة
                                </span>
                              </div>
                            )}

                            {item.id === 'streak-freeze' && (
                              <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3 py-2 flex items-center justify-between text-xs">
                                <span className="text-[#5A6552]">الرصيد الحالي · Charges</span>
                                <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                                  {streakFreeze.charges}/{MAX_STREAK_FREEZE_CHARGES}
                                </span>
                              </div>
                            )}

                            <p className="text-xs text-[#5A6552] leading-relaxed">
                              {item.descriptionAr}
                              <span className="block text-[11px] text-[#6B7861] mt-0.5">
                                {item.descriptionEn}
                              </span>
                            </p>
                          </div>

                          <div className="mt-4 pt-3 border-t border-[#EEF2E9] flex flex-wrap items-center justify-between gap-2">
                            {isOwned ? (
                              isActive ? (
                                <span className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#3E522D]/35 bg-[#EEF2E9] px-3.5 py-2 text-xs font-bold text-[#2D3B22] whitespace-nowrap">
                                  <Check className="h-3.5 w-3.5 text-[#3E522D]" aria-hidden="true" />
                                  <span className="font-arabic-cairo">مفعّل · Active</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onApplyItem(item);
                                    setFeedbackNotice({
                                      ok: true,
                                      text: `تم تفعيل "${item.titleAr}" بنجاح · Applied ${item.titleEn}`,
                                    });
                                  }}
                                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#2D3B22] px-3.5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap cursor-pointer"
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span className="font-arabic-cairo">تفعيل · Apply</span>
                                </button>
                              )
                            ) : isStreakFreezeMaxed ? (
                              <button
                                type="button"
                                disabled
                                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#F4F7EF] px-3.5 py-2 text-xs font-semibold text-[#5A6552] cursor-not-allowed whitespace-nowrap"
                              >
                                <ShieldCheck className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                                <span className="font-arabic-cairo">
                                  ممتلئ ({MAX_STREAK_FREEZE_CHARGES}/{MAX_STREAK_FREEZE_CHARGES}) · Full
                                </span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={!canAfford}
                                onClick={() => {
                                  const res = onPurchaseItem(item);
                                  if (res.ok) {
                                    setFeedbackNotice({
                                      ok: true,
                                      text:
                                        res.message ||
                                        `تم فتح "${item.titleAr}"! · Unlocked ${item.titleEn}`,
                                    });
                                  } else if (res.message) {
                                    setFeedbackNotice({ ok: false, text: res.message });
                                  }
                                }}
                                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-all whitespace-nowrap ${
                                  canAfford
                                    ? 'bg-gradient-to-r from-[#D4A338] to-[#E8B948] text-[#1F2718] hover:brightness-105 shadow-2xs cursor-pointer'
                                    : 'border border-[#DCE5D3] bg-[#F4F7EF] text-[#6B7861] cursor-not-allowed'
                                }`}
                              >
                                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span className="font-arabic-cairo">
                                  {canAfford
                                    ? `فتح · Unlock (${item.price})`
                                    : `ينقصك ${pointsMissing} · Need ${pointsMissing}`}
                                </span>
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
