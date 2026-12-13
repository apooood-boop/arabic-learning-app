import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Frame,
  GraduationCap,
  Headphones,
  History,
  Library,
  Lock,
  Palette,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Timer,
  Type,
  X,
  Zap,
} from 'lucide-react';
import {
  DAILY_GOAL_POINTS,
  formatDoublePointsCountdown,
  getDoublePointsRemainingMs,
  getShopCollectibleVisual,
  LEARNED_WORD_POINTS,
  LESSON_COMPLETED_POINTS,
  MAX_STREAK_FREEZE_CHARGES,
  QUICK_STUDY_SESSION_POINTS,
  REWARD_2X_POINTS_PASS_ID,
  REWARD_CATEGORY_META,
  REWARD_CUSTOM_READING_PACK_ID,
  REWARD_EXTRA_QUIZ_CREDITS_ID,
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

type ShopSectionId = 'overview' | RewardCategory;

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

function getThemeSwatch(theme?: ReaderTheme): {
  bg: string;
  accent: string;
  border: string;
  text: string;
} {
  switch (theme) {
    case 'sepia':
      return {
        bg: 'bg-[#FBF4E4]',
        accent: 'bg-[#5A3E24]',
        border: 'border-[#DFCFAF]',
        text: 'text-[#2F2114]',
      };
    case 'dark':
      return {
        bg: 'bg-[#161D12]',
        accent: 'bg-[#FACC15]',
        border: 'border-[#2E3C23]',
        text: 'text-[#FAFBF8]',
      };
    case 'olive':
      return {
        bg: 'bg-[#24301B]',
        accent: 'bg-[#E8B948]',
        border: 'border-[#4A5E37]',
        text: 'text-[#FAFBF8]',
      };
    case 'andalusian':
      return {
        bg: 'bg-[#FBF5E4]',
        accent: 'bg-[#B47B1B]',
        border: 'border-[#D9C28B]',
        text: 'text-[#5C3D0E]',
      };
    case 'midnight_gold':
      return {
        bg: 'bg-[#0F131B]',
        accent: 'bg-[#FACC15]',
        border: 'border-[#4A4024]',
        text: 'text-[#FDE047]',
      };
    default:
      return {
        bg: 'bg-white',
        accent: 'bg-[#2D3B22]',
        border: 'border-[#DCE5D3]',
        text: 'text-[#1F2718]',
      };
  }
}

function getFontPreviewClass(font?: ArabicFontStyle): string {
  if (font === 'amiri') return 'font-arabic-amiri';
  if (font === 'naskh') return 'font-arabic-naskh';
  if (font === 'heritage') return 'font-arabic-heritage';
  return 'font-arabic-scheherazade';
}

function CollectiblePreviewGlyph({ itemId }: { itemId: string }) {
  const visual = getShopCollectibleVisual(itemId);
  if (!visual) {
    return <Award className="h-5 w-5 text-[#9A6F14]" aria-hidden="true" />;
  }

  return (
    <span
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border shadow-2xs ${visual.badgeBgClass} ${visual.badgeBorderClass} ${visual.badgeTextClass}`}
      aria-hidden="true"
    >
      {visual.glyphAr ? (
        <span className="font-arabic-scheherazade text-xl font-bold leading-none">
          {visual.glyphAr}
        </span>
      ) : visual.iconKey === 'book' ? (
        <BookOpen className="h-4.5 w-4.5" />
      ) : visual.iconKey === 'library' ? (
        <Library className="h-4.5 w-4.5" />
      ) : visual.iconKey === 'frame' ? (
        <Frame className="h-4.5 w-4.5" />
      ) : (
        <Crown className="h-4.5 w-4.5" />
      )}
    </span>
  );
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
  const [activeSection, setActiveSection] = useState<ShopSectionId>('overview');
  const [feedbackNotice, setFeedbackNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [nowTs, setNowTs] = useState(() => Date.now());

  useEffect(() => {
    if (!isOpen) {
      setFeedbackNotice(null);
      return;
    }
    setActiveSection('overview');
    setNowTs(Date.now());
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEscape);
    const interval = window.setInterval(() => setNowTs(Date.now()), 30000);
    return () => {
      window.removeEventListener('keydown', handleEscape);
      window.clearInterval(interval);
    };
  }, [isOpen, onClose]);

  const activeTheme = normalizeReadingTheme(preferences.readingTheme);
  const ownedSet = useMemo(() => new Set(wallet.ownedItemIds), [wallet.ownedItemIds]);
  const rankInfo = useMemo(() => getQalamRankInfo(wallet.totalEarned), [wallet.totalEarned]);
  const nonConsumableItems = useMemo(
    () => REWARDS_SHOP_CATALOG.filter((item) => !item.consumable),
    []
  );
  const ownedNonConsumableCount = useMemo(
    () => nonConsumableItems.filter((item) => ownedSet.has(item.id)).length,
    [nonConsumableItems, ownedSet]
  );

  const doublePointsRemainingMs = getDoublePointsRemainingMs(wallet, nowTs);
  const hasActive2xPass = doublePointsRemainingMs > 0;
  const customReadingCredits = Math.max(0, Number(wallet.customReadingCredits || 0));
  const extraQuizCredits = Math.max(0, Number(wallet.extraQuizCredits || 0));

  const categoryStats = useMemo(() => {
    const map = new Map<RewardCategory, { total: number; ownedOrActive: number; hasConsumables: boolean }>();
    for (const cat of REWARD_CATEGORY_META) {
      const catItems = REWARDS_SHOP_CATALOG.filter((item) => item.category === cat.id);
      const nonCons = catItems.filter((item) => !item.consumable);
      let ownedOrActive = nonCons.filter((item) => ownedSet.has(item.id)).length;
      if (nonCons.length === 0) {
        ownedOrActive =
          (hasActive2xPass ? 1 : 0) + (streakFreeze.charges > 0 ? 1 : 0);
      }
      map.set(cat.id, {
        total: nonCons.length > 0 ? nonCons.length : catItems.length,
        ownedOrActive,
        hasConsumables: catItems.some((item) => item.consumable),
      });
    }
    return map;
  }, [hasActive2xPass, ownedSet, streakFreeze.charges]);

  if (!isOpen) return null;

  const activeCategoryMeta =
    activeSection === 'overview'
      ? null
      : REWARD_CATEGORY_META.find((c) => c.id === activeSection) ?? null;
  const activeCategoryItems =
    activeSection === 'overview'
      ? []
      : REWARDS_SHOP_CATALOG.filter((item) => item.category === activeSection);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#182111]/60 backdrop-blur-[2px] p-2.5 pt-8 pb-[max(0.65rem,env(safe-area-inset-bottom))] sm:p-5 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rewards-shop-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section className="flex h-[min(90dvh,780px)] w-full max-w-5xl flex-col overflow-hidden rounded-3xl md:rounded-2xl border border-[#2D3B22]/25 bg-[#FAFBF8] shadow-2xl">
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
              <p className="text-xs text-[#DCE5D3] mt-0.5 leading-snug truncate">
                Consumable boosts, reading themes, audio studio tools, fonts, and prestigious badges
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

        {/* Mobile Scrollable Tab Strip (< md) */}
        <div
          role="tablist"
          aria-label="Shop sections"
          className="md:hidden flex items-center gap-1.5 overflow-x-auto border-b border-[#DCE5D3] bg-[#F4F7EF] px-3 py-2.5 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'overview'}
            onClick={() => setActiveSection('overview')}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
              activeSection === 'overview'
                ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                : 'border-[#DCE5D3] bg-white text-[#4A5543]'
            }`}
          >
            <Award className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="font-arabic-cairo">الرصيد والرتبة</span>
            <span className="opacity-80">· Rank</span>
          </button>
          {REWARD_CATEGORY_META.map((cat) => {
            const Icon = getCategoryIcon(cat.id);
            const stats = categoryStats.get(cat.id);
            const isSelected = activeSection === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveSection(cat.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  isSelected
                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                    : 'border-[#DCE5D3] bg-white text-[#4A5543]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="font-arabic-cairo">{cat.titleAr}</span>
                {stats && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                      isSelected ? 'bg-white/15 text-[#FEF08A]' : 'bg-[#EEF2E9] text-[#2D3B22]'
                    }`}
                  >
                    {stats.ownedOrActive}/{stats.total}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Main Split Layout: Desktop Sidebar + Pinned Balance Content Pane */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Sidebar Navigation (md+) */}
          <aside
            aria-label="Rewards Shop Categories"
            className="hidden md:flex md:w-64 lg:w-72 shrink-0 flex-col border-r border-[#DCE5D3] bg-[#F3F6EE] overflow-y-auto overscroll-contain p-3.5 space-y-2"
          >
            <button
              type="button"
              onClick={() => setActiveSection('overview')}
              className={`w-full flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                activeSection === 'overview'
                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-xs'
                  : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:border-[#B6C5A7] hover:bg-[#FAFBF8]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    activeSection === 'overview'
                      ? 'bg-[#16200F] text-[#FACC15]'
                      : 'bg-[#EEF2E9] text-[#2D3B22]'
                  }`}
                >
                  <Award className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span
                    dir="rtl"
                    lang="ar"
                    className="block font-arabic-cairo text-xs font-bold leading-snug truncate"
                  >
                    الرصيد والرتبة
                  </span>
                  <span
                    className={`block text-[11px] truncate ${
                      activeSection === 'overview' ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                    }`}
                  >
                    Balance & Rank
                  </span>
                </span>
              </span>
              <span
                className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                  activeSection === 'overview'
                    ? 'bg-white/15 text-[#FEF08A]'
                    : 'bg-[#FBF3DC] text-[#8A610C]'
                }`}
              >
                {wallet.balance}
              </span>
            </button>

            <div className="pt-2 pb-1 px-1 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider text-[#6B7861]">
              <span>أقسام المتجر</span>
              <span>Categories</span>
            </div>

            <nav className="space-y-1.5" aria-label="Category list">
              {REWARD_CATEGORY_META.map((cat) => {
                const Icon = getCategoryIcon(cat.id);
                const stats = categoryStats.get(cat.id);
                const isSelected = activeSection === cat.id;

                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveSection(cat.id)}
                    className={`w-full flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-xs'
                        : 'border-transparent bg-white/80 text-[#1F2718] hover:border-[#DCE5D3] hover:bg-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isSelected
                            ? 'bg-[#16200F] text-[#FACC15]'
                            : 'bg-[#EEF2E9] text-[#2D3B22]'
                        }`}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span
                          dir="rtl"
                          lang="ar"
                          className="block font-arabic-cairo text-xs font-bold leading-snug truncate"
                        >
                          {cat.titleAr}
                        </span>
                        <span
                          className={`block text-[10.5px] truncate ${
                            isSelected ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                          }`}
                        >
                          {cat.titleEn}
                        </span>
                      </span>
                    </span>

                    {stats && (
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums ${
                          isSelected
                            ? 'bg-white/15 text-[#FEF08A]'
                            : 'bg-[#EEF2E9] text-[#2D3B22]'
                        }`}
                      >
                        {stats.ownedOrActive}/{stats.total}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right Content Column */}
          <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
            {/* Pinned Compact Balance Bar */}
            <div className="shrink-0 border-b border-[#DCE5D3] bg-white/95 backdrop-blur-xs px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-[#E8B948]/60 bg-[#FBF3DC] px-2.5 py-1 text-xs">
                  <Coins className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                  <span className="font-arabic-cairo font-bold text-[#5C3D0E]">الرصيد:</span>
                  <span className="font-mono font-bold tabular-nums text-[#1F2718]">
                    {wallet.balance}
                  </span>
                  <span className="text-[11px] text-[#8A610C]">pts</span>
                </div>

                {hasActive2xPass && (
                  <div className="inline-flex items-center gap-1 rounded-xl border border-[#D4A338] bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] shadow-2xs">
                    <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>2x Active · {formatDoublePointsCountdown(doublePointsRemainingMs)}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5A6552]">
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-1">
                  <ShieldCheck className="h-3 w-3 text-[#2D3B22]" aria-hidden="true" />
                  <span>تجميد:</span>
                  <strong className="font-mono tabular-nums text-[#2D3B22]">
                    {streakFreeze.charges}/{MAX_STREAK_FREEZE_CHARGES}
                  </strong>
                </span>
                {(customReadingCredits > 0 || extraQuizCredits > 0) && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-1">
                    {customReadingCredits > 0 && (
                      <span>
                        نصوص: <strong className="font-mono text-[#2D3B22]">{customReadingCredits}</strong>
                      </span>
                    )}
                    {customReadingCredits > 0 && extraQuizCredits > 0 && <span>·</span>}
                    {extraQuizCredits > 0 && (
                      <span>
                        اختبارات: <strong className="font-mono text-[#2D3B22]">{extraQuizCredits}</strong>
                      </span>
                    )}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-1">
                  <span>المملوكة:</span>
                  <strong className="font-mono tabular-nums text-[#2D3B22]">
                    {ownedNonConsumableCount}/{nonConsumableItems.length}
                  </strong>
                </span>
              </div>
            </div>

            {/* Scrollable Detail Pane */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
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

              {activeSection === 'overview' ? (
                <div className="space-y-5">
                  {/* Balance & Active Consumables Summary */}
                  <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 sm:p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                      <div className="flex items-center gap-3.5 min-w-0 flex-1">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[#E8B948]/60 bg-gradient-to-br from-[#FBF3DC] to-[#F5E0A3] text-[#8A610C] shadow-2xs">
                          <Coins className="h-6 w-6" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-[#5A6552]">
                            <span className="font-arabic-cairo text-[#2D3B22]">الرصيد القابل للإنفاق</span> · Spendable Balance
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

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveSection('streak_protection')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D3B22] px-3 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors cursor-pointer"
                        >
                          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>التعزيزات والحماية · Boosts</span>
                        </button>
                      </div>
                    </div>

                    {/* Active Consumables Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[#5A6552]">
                          <Zap className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                          <span>مضاعفة 2x</span>
                        </span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            hasActive2xPass ? 'text-[#2D3B22]' : 'text-[#6B7861]'
                          }`}
                        >
                          {hasActive2xPass
                            ? formatDoublePointsCountdown(doublePointsRemainingMs)
                            : 'غير مفعّلة'}
                        </span>
                      </div>

                      <div className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[#5A6552]">
                          <Flame className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                          <span>تجميد السلسلة</span>
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                          {streakFreeze.charges}/{MAX_STREAK_FREEZE_CHARGES}
                        </span>
                      </div>

                      <div className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-[#5A6552]">
                          <RefreshCw className="h-3.5 w-3.5 text-[#2D3B22]" aria-hidden="true" />
                          <span>أرصدة إضافية</span>
                        </span>
                        <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                          {customReadingCredits} نصوص · {extraQuizCredits} اختبارات
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Qalam Ranks Card */}
                  <div className="rounded-2xl border border-[#E8C97A]/75 bg-gradient-to-br from-[#FFFDF5] via-[#FAFBF8] to-[#FBF3DC]/65 p-4 sm:p-5 space-y-3.5">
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
                            <span
                              dir="rtl"
                              lang="ar"
                              className="font-arabic-cairo text-base sm:text-lg font-bold text-[#2D3B22]"
                            >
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
                            <p
                              className={`mt-0.5 font-mono text-[10px] tabular-nums ${
                                isCurrent ? 'text-[#FEF08A]' : 'opacity-80'
                              }`}
                            >
                              {tier.maxPoints === null
                                ? `${tier.minPoints}+`
                                : `${tier.minPoints}–${tier.maxPoints}`}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Point Earning Guide */}
                  <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 space-y-2.5">
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2D3B22]">
                      <Sparkles className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                      <span>قواعد كسب النقاط · Point Earning Guide</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] text-[#5A6552]">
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
                  </div>

                  {/* Recent Earnings */}
                  {wallet.recentEarnings && wallet.recentEarnings.length > 0 && (
                    <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs font-bold text-[#2D3B22]">
                        <span className="inline-flex items-center gap-1.5">
                          <History className="h-3.5 w-3.5 text-[#5A6552]" aria-hidden="true" />
                          <span className="font-arabic-cairo">آخر المكاسب · Recent Activity</span>
                        </span>
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-[#6B7861]">
                          {Math.min(5, wallet.recentEarnings.length)}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {wallet.recentEarnings.slice(0, 5).map((entry) => (
                          <div
                            key={entry.id}
                            className="flex items-center justify-between gap-2.5 rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <p
                                dir="rtl"
                                lang="ar"
                                className="font-arabic-cairo text-xs font-bold text-[#1F2718] truncate leading-snug text-right sm:text-left"
                              >
                                {entry.labelAr}
                              </p>
                              <p className="text-[10.5px] text-[#5A6552] truncate leading-tight">
                                {entry.labelEn}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-md border border-[#E8B948]/55 bg-[#FBF3DC] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#8A610C]">
                              +{entry.points}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : activeCategoryMeta ? (
                <section className="space-y-4">
                  {/* Category Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DCE5D3] bg-white px-4 py-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {(() => {
                        const CatIcon = getCategoryIcon(activeCategoryMeta.id);
                        return (
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2E9] text-[#2D3B22]">
                            <CatIcon className="h-4.5 w-4.5" aria-hidden="true" />
                          </span>
                        );
                      })()}
                      <div className="min-w-0">
                        <h3
                          dir="rtl"
                          lang="ar"
                          className="font-arabic-cairo text-sm sm:text-base font-bold text-[#2D3B22] leading-tight"
                        >
                          {activeCategoryMeta.titleAr}
                        </h3>
                        <p className="text-xs font-medium text-[#5A6552]">
                          {activeCategoryMeta.titleEn}
                        </p>
                      </div>
                    </div>
                    {categoryStats.get(activeCategoryMeta.id) && (
                      <span className="rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[#2D3B22]">
                        {categoryStats.get(activeCategoryMeta.id)?.ownedOrActive}/
                        {categoryStats.get(activeCategoryMeta.id)?.total}
                      </span>
                    )}
                  </div>

                  {/* Equal-height Item Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-stretch">
                    {activeCategoryItems.map((item) => {
                      const isConsumable = Boolean(item.consumable);
                      const isOwned = !isConsumable && ownedSet.has(item.id);
                      const isStreakFreezeMaxed =
                        item.id === 'streak-freeze' &&
                        streakFreeze.charges >= MAX_STREAK_FREEZE_CHARGES;
                      const is2xActiveItem =
                        item.id === REWARD_2X_POINTS_PASS_ID && hasActive2xPass;

                      const isEquippedBadgeOrFrame =
                        item.category === 'achievement_badge' &&
                        (item.badgeKind === 'frame'
                          ? wallet.equippedProfileFrameId === item.id
                          : wallet.equippedShopBadgeId === item.id);

                      const isActive =
                        (item.category === 'reader_font' &&
                          item.fontValue &&
                          preferences.fontStyle === item.fontValue) ||
                        (item.category === 'reader_theme' &&
                          item.themeValue &&
                          activeTheme === item.themeValue) ||
                        isEquippedBadgeOrFrame ||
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
                          className={`h-full flex flex-col justify-between rounded-2xl border p-4 transition-all ${
                            isActive || is2xActiveItem
                              ? 'border-[#3E522D] bg-gradient-to-br from-[#F7FAF3] via-white to-[#EEF2E9]/70 shadow-xs'
                              : isOwned
                              ? 'border-[#CFE0C3] bg-white'
                              : 'border-[#DCE5D3] bg-white'
                          }`}
                        >
                          <div className="space-y-3">
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                {item.category === 'achievement_badge' && (
                                  <CollectiblePreviewGlyph itemId={item.id} />
                                )}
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
                              </div>

                              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E8B948]/50 bg-[#FBF3DC] px-2 py-1 font-mono text-xs font-bold tabular-nums text-[#8A610C]">
                                <Coins className="h-3 w-3" aria-hidden="true" />
                                {item.price}
                              </span>
                            </div>

                            {isConsumable && (
                              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#E8C97A]/70 bg-[#FFF9E8] px-2 py-0.5 text-[10.5px] font-bold text-[#7A560B]">
                                <RefreshCw className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>قابل للتجديد والاستهلاك · Renewable Consumable</span>
                              </div>
                            )}

                            {item.category === 'achievement_badge' && (
                              <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5D3] bg-[#F5F8F1] px-2 py-0.5 text-[10.5px] font-bold text-[#2D3B22]">
                                {item.badgeKind === 'frame' ? (
                                  <>
                                    <Frame className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                                    <span>إطار للملف الشخصي · Profile Frame</span>
                                  </>
                                ) : (
                                  <>
                                    <Award className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                                    <span>وسام شرف · Profile Badge</span>
                                  </>
                                )}
                              </div>
                            )}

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
                                  className={`font-arabic-scheherazade text-sm font-bold ${themeSwatch.text}`}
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

                            {item.id === REWARD_2X_POINTS_PASS_ID && (
                              <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3 py-2 flex items-center justify-between text-xs">
                                <span className="inline-flex items-center gap-1 text-[#5A6552]">
                                  <Timer className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                                  <span>الحالة · Status</span>
                                </span>
                                <span
                                  className={`font-mono font-bold tabular-nums ${
                                    hasActive2xPass ? 'text-[#2D3B22]' : 'text-[#6B7861]'
                                  }`}
                                >
                                  {hasActive2xPass
                                    ? `نشط (${formatDoublePointsCountdown(doublePointsRemainingMs)})`
                                    : 'جاهزة للتفعيل · Ready'}
                                </span>
                              </div>
                            )}

                            {item.id === REWARD_CUSTOM_READING_PACK_ID && (
                              <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3 py-2 flex items-center justify-between text-xs">
                                <span className="text-[#5A6552]">رصيد النصوص المخصصة · Credits</span>
                                <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                                  {customReadingCredits} رصيد
                                </span>
                              </div>
                            )}

                            {item.id === REWARD_EXTRA_QUIZ_CREDITS_ID && (
                              <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3 py-2 flex items-center justify-between text-xs">
                                <span className="text-[#5A6552]">رصيد الاختبارات الإضافية · Credits</span>
                                <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                                  {extraQuizCredits} رصيد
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
                              item.category === 'achievement_badge' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onApplyItem(item);
                                    setFeedbackNotice({
                                      ok: true,
                                      text: isEquippedBadgeOrFrame
                                        ? `تم إلغاء تفعيل "${item.titleAr}" · Unequipped ${item.titleEn}`
                                        : `تم تفعيل "${item.titleAr}" بنجاح · Equipped ${item.titleEn}`,
                                    });
                                  }}
                                  className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                                    isEquippedBadgeOrFrame
                                      ? 'border border-[#3E522D]/35 bg-[#EEF2E9] text-[#2D3B22] hover:bg-[#E2EAD9]'
                                      : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                                  }`}
                                >
                                  {isEquippedBadgeOrFrame ? (
                                    <>
                                      <Check className="h-3.5 w-3.5 text-[#3E522D]" aria-hidden="true" />
                                      <span className="font-arabic-cairo">
                                        مُفعّل (انقر للإزالة) · Active
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                      <span className="font-arabic-cairo">تجهيز · Equip</span>
                                    </>
                                  )}
                                </button>
                              ) : isActive ? (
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
                            ) : is2xActiveItem ? (
                              <button
                                type="button"
                                disabled
                                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-3.5 py-2 text-xs font-bold text-[#244316] cursor-not-allowed whitespace-nowrap"
                              >
                                <Zap className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                                <span className="font-arabic-cairo">
                                  مضاعفة نشطة ({formatDoublePointsCountdown(doublePointsRemainingMs)})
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
                                {isConsumable ? (
                                  <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                )}
                                <span className="font-arabic-cairo">
                                  {canAfford
                                    ? isConsumable
                                      ? `شراء وتجديد · Buy (${item.price})`
                                      : `فتح · Unlock (${item.price})`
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
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
