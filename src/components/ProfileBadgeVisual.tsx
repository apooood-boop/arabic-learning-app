import { Award, BookOpen, Crown, Frame, Library, Sparkles } from 'lucide-react';
import { getShopCollectibleVisual, type ShopCollectibleVisual } from '../data/rewardsCatalog';

export function CollectibleEmblemGlyph({
  visual,
  iconClassName = 'h-3.5 w-3.5',
  glyphClassName = 'text-xs',
}: {
  visual: ShopCollectibleVisual;
  iconClassName?: string;
  glyphClassName?: string;
}) {
  if (visual.glyphAr) {
    return (
      <span className={`font-arabic-scheherazade font-bold leading-none ${glyphClassName}`}>
        {visual.glyphAr}
      </span>
    );
  }
  switch (visual.iconKey) {
    case 'book':
      return <BookOpen className={iconClassName} aria-hidden="true" />;
    case 'library':
      return <Library className={iconClassName} aria-hidden="true" />;
    case 'frame':
      return <Frame className={iconClassName} aria-hidden="true" />;
    case 'crown':
      return <Crown className={iconClassName} aria-hidden="true" />;
    default:
      return <Award className={iconClassName} aria-hidden="true" />;
  }
}

export function FramedUserAvatar({
  initials,
  equippedFrameId,
  size = 'sm',
  surface = 'dark',
  showFrameTooltip = false,
  rankTitleAr,
  rankTitleEn,
  tooltipAlign = 'left',
}: {
  initials: string;
  equippedFrameId?: string | null;
  size?: 'sm' | 'md' | 'lg';
  surface?: 'dark' | 'light';
  showFrameTooltip?: boolean;
  rankTitleAr?: string;
  rankTitleEn?: string;
  tooltipAlign?: 'left' | 'right' | 'center';
}) {
  const frameVisual = getShopCollectibleVisual(equippedFrameId);
  const hasGoldFrame = Boolean(frameVisual && frameVisual.kind === 'frame');

  const sizeClass =
    size === 'lg'
      ? 'h-12 w-12 rounded-2xl text-base'
      : size === 'md'
      ? 'h-9 w-9 rounded-xl text-xs'
      : 'h-7 w-7 rounded-lg text-xs';

  const frameRingClass = hasGoldFrame
    ? surface === 'light'
      ? 'ring-[2.5px] ring-[#D97706] ring-offset-2 ring-offset-white shadow-[0_0_12px_rgba(217,119,6,0.35)]'
      : 'ring-[2.5px] ring-[#FACC15] ring-offset-2 ring-offset-[#24301B] shadow-[0_0_12px_rgba(250,204,21,0.42)]'
    : '';

  const alignClass =
    tooltipAlign === 'right'
      ? 'right-0'
      : tooltipAlign === 'center'
      ? 'left-1/2 -translate-x-1/2'
      : 'left-0';

  return (
    <span className="group/avatar relative inline-flex shrink-0">
      <span
        className={`flex items-center justify-center font-bold bg-gradient-to-br from-[#D4A338] to-[#E8B948] text-[#1F2718] shadow-2xs transition-all ${sizeClass} ${frameRingClass}`}
      >
        {initials}
      </span>
      {hasGoldFrame && (
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-[#78350F] bg-[#FEF08A] text-[#92400E] shadow-xs"
        >
          <Sparkles className="h-2 w-2" />
        </span>
      )}
      {showFrameTooltip && hasGoldFrame && frameVisual && (
        <span
          role="tooltip"
          className={`pointer-events-none invisible opacity-0 group-hover/avatar:visible group-hover/avatar:opacity-100 group-focus-within/avatar:visible group-focus-within/avatar:opacity-100 transition-all duration-150 absolute top-full mt-2.5 z-50 w-max max-w-[min(16rem,calc(100vw-2rem))] rounded-xl border border-[#D4A338]/55 bg-[#1B2413] px-3 py-2 text-left text-[11px] text-[#FAFBF8] shadow-xl ${alignClass}`}
        >
          <span dir="rtl" lang="ar" className="block font-arabic-cairo font-bold text-[#FACC15]">
            {frameVisual.titleAr}
          </span>
          <span className="block text-[10.5px] font-semibold text-white">
            {frameVisual.titleEn}
          </span>
          {(rankTitleAr || rankTitleEn) && (
            <span className="mt-1 block border-t border-white/15 pt-1 text-[10px] text-[#DCE5D3]">
              الرتبة: {rankTitleAr} · {rankTitleEn}
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export function CompactShopBadgeEmblem({
  equippedBadgeId,
  equippedFrameId,
  rankTitleAr,
  rankTitleEn,
  tooltipAlign = 'left',
  size = 'sm',
}: {
  equippedBadgeId?: string | null;
  equippedFrameId?: string | null;
  rankTitleAr?: string;
  rankTitleEn?: string;
  tooltipAlign?: 'left' | 'right' | 'center';
  size?: 'sm' | 'md';
}) {
  const badgeVisual = getShopCollectibleVisual(equippedBadgeId);
  const frameVisual = getShopCollectibleVisual(equippedFrameId);

  if (!badgeVisual) return null;

  const boxSize = size === 'md' ? 'h-7 w-7 rounded-lg' : 'h-6 w-6 rounded-lg';
  const alignClass =
    tooltipAlign === 'right'
      ? 'right-0'
      : tooltipAlign === 'center'
      ? 'left-1/2 -translate-x-1/2'
      : 'left-0';

  return (
    <span className="group/badge relative inline-flex shrink-0 items-center">
      <span
        tabIndex={0}
        role="img"
        aria-label={`${badgeVisual.titleAr} · ${badgeVisual.titleEn}`}
        className={`inline-flex ${boxSize} items-center justify-center border shadow-2xs transition-transform group-hover/badge:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15] ${badgeVisual.badgeBgClass} ${badgeVisual.badgeBorderClass} ${badgeVisual.badgeTextClass}`}
      >
        <CollectibleEmblemGlyph
          visual={badgeVisual}
          iconClassName={size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'}
          glyphClassName={size === 'md' ? 'text-sm' : 'text-xs'}
        />
      </span>

      <span
        role="tooltip"
        className={`pointer-events-none invisible opacity-0 group-hover/badge:visible group-hover/badge:opacity-100 group-focus-within/badge:visible group-focus-within/badge:opacity-100 transition-all duration-150 absolute top-full mt-2 z-50 w-max max-w-[min(16rem,calc(100vw-2rem))] rounded-xl border border-[#D4A338]/55 bg-[#1B2413] px-3 py-2 text-left text-[11px] text-[#FAFBF8] shadow-xl ${alignClass}`}
      >
        <span dir="rtl" lang="ar" className="block font-arabic-cairo font-bold text-[#FACC15]">
          {badgeVisual.titleAr}
        </span>
        <span className="block text-[10.5px] font-semibold text-white">
          {badgeVisual.titleEn}
        </span>
        {(rankTitleAr || rankTitleEn) && (
          <span className="mt-1 block border-t border-white/15 pt-1 text-[10px] text-[#DCE5D3]">
            الرتبة: {rankTitleAr} · {rankTitleEn}
          </span>
        )}
        {frameVisual && (
          <span className="mt-0.5 block text-[10px] text-[#FDE68A]">
            الإطار: {frameVisual.titleAr}
          </span>
        )}
      </span>
    </span>
  );
}
