import { CheckCircle2, Clock } from 'lucide-react';
import { PracticeStatus, SrsRating, VocabCard } from '../types/arabic';

export interface SrsMasteryInfo {
  reviews: number;
  percent: number;
  stageEn: string;
  stageAr: string;
  strokeColor: string;
  trackColor: string;
  accentColor?: string;
  textColorClass: string;
  detailText: string;
  isMastered: boolean;
}

export function computeSrsMastery(card?: Partial<VocabCard> | null): SrsMasteryInfo {
  if (!card) {
    return {
      reviews: 0,
      percent: 0,
      stageEn: 'New Word',
      stageAr: 'جديد',
      strokeColor: '#CBD5C0',
      trackColor: '#EEF2E9',
      textColorClass: 'text-[#5A6552]',
      detailText: '0 reviews · Save to track SRS',
      isMastered: false,
    };
  }

  const reviews = Math.max(0, Math.trunc(card.reviewCount ?? 0));
  const intervalDays = Math.max(0, Math.trunc(card.intervalDays ?? 0));
  const rating = card.srsRating;
  const status = card.status ?? 'needs_review';

  if (status === 'learned') {
    if (rating === 'easy' && (reviews >= 3 || (intervalDays >= 7 && reviews >= 2))) {
      return {
        reviews,
        percent: 100,
        stageEn: 'Mastered',
        stageAr: 'مُتقَن',
        strokeColor: '#2D3B22',
        trackColor: '#DCE5D3',
        accentColor: '#FACC15',
        textColorClass: 'text-[#2D3B22]',
        detailText: `${reviews} ${reviews === 1 ? 'review' : 'reviews'} · ${intervalDays || 7}d SRS`,
        isMastered: true,
      };
    }

    if (rating === 'easy' || reviews >= 2) {
      const percent = Math.min(92, 76 + Math.min(reviews, 4) * 4);
      return {
        reviews,
        percent,
        stageEn: 'Learned',
        stageAr: 'مُتقَن',
        strokeColor: '#2D3B22',
        trackColor: '#DCE5D3',
        accentColor: '#A7C496',
        textColorClass: 'text-[#2D3B22]',
        detailText: `${reviews} ${reviews === 1 ? 'review' : 'reviews'} · ${intervalDays || 7}d SRS`,
        isMastered: false,
      };
    }

    const percent = reviews > 0 ? Math.min(82, 70 + reviews * 6) : 75;
    return {
      reviews,
      percent,
      stageEn: 'Learned',
      stageAr: 'مُتقَن',
      strokeColor: '#2D3B22',
      trackColor: '#DCE5D3',
      textColorClass: 'text-[#2D3B22]',
      detailText:
        reviews > 0
          ? `${reviews} ${reviews === 1 ? 'review' : 'reviews'} · ${intervalDays || 2}d SRS`
          : 'Marked learned · Ready for SRS',
      isMastered: false,
    };
  }

  if (rating === 'hard') {
    const percent = Math.min(40, 22 + Math.min(reviews, 4) * 4);
    return {
      reviews,
      percent,
      stageEn: 'Hard',
      stageAr: 'صعب',
      strokeColor: '#EA580C',
      trackColor: '#FFEDD5',
      textColorClass: 'text-[#C2410C]',
      detailText: `${reviews} ${reviews === 1 ? 'review' : 'reviews'} · Due soon`,
      isMastered: false,
    };
  }

  if (reviews > 0) {
    const percent = Math.min(55, 28 + Math.min(reviews, 4) * 6);
    return {
      reviews,
      percent,
      stageEn: 'Reviewing',
      stageAr: 'للمراجعة',
      strokeColor: '#D4A338',
      trackColor: '#FEF3C7',
      textColorClass: 'text-[#7A560B]',
      detailText: `${reviews} ${reviews === 1 ? 'review' : 'reviews'} · Needs review`,
      isMastered: false,
    };
  }

  return {
    reviews: 0,
    percent: 15,
    stageEn: 'Needs Review',
    stageAr: 'للمراجعة',
    strokeColor: '#D4A338',
    trackColor: '#FEF3C7',
    textColorClass: 'text-[#7A560B]',
    detailText: '0 reviews · Needs review',
    isMastered: false,
  };
}

interface VocabStatusBadgeProps {
  status?: PracticeStatus;
  srsRating?: SrsRating;
  compact?: boolean;
  className?: string;
}

export function VocabStatusBadge({
  status = 'needs_review',
  srsRating,
  compact = false,
  className = '',
}: VocabStatusBadgeProps) {
  const isLearned = status === 'learned';

  if (isLearned) {
    return (
      <span
        aria-label="Proficiency status: Learned"
        className={`inline-flex items-center gap-1.5 rounded-lg border border-[#A7C496] bg-[#EEF5E8] font-bold text-[#1F3A16] whitespace-nowrap ${
          compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
        } ${className}`}
      >
        <CheckCircle2
          className={`${compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} shrink-0 text-[#2D3B22]`}
          aria-hidden="true"
        />
        <span>Learned</span>
        <span className="text-[#5A6552]" aria-hidden="true">
          ·
        </span>
        <span dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#2D3B22]">
          مُتقَن
        </span>
      </span>
    );
  }

  return (
    <span
      aria-label={`Proficiency status: Needs Review${srsRating === 'hard' ? ' (Hard)' : ''}`}
      className={`inline-flex items-center gap-1.5 rounded-lg border border-[#E5CE8F] bg-[#FBF3DC] font-bold text-[#7A560B] whitespace-nowrap ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-[11px]'
      } ${className}`}
    >
      <Clock
        className={`${compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} shrink-0 text-[#B45309]`}
        aria-hidden="true"
      />
      <span>Needs Review</span>
      <span className="text-[#B68419]" aria-hidden="true">
        ·
      </span>
      <span dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#7A560B]">
        للمراجعة
      </span>
    </span>
  );
}

interface SrsMasteryRingProps {
  card?: Partial<VocabCard> | null;
  size?: 'sm' | 'md';
  showLabel?: boolean;
  showDetail?: boolean;
  className?: string;
}

export function SrsMasteryRing({
  card,
  size = 'sm',
  showLabel = true,
  showDetail = false,
  className = '',
}: SrsMasteryRingProps) {
  const info = computeSrsMastery(card);
  const px = size === 'md' ? 42 : 34;
  const strokeWidth = size === 'md' ? 3.75 : 3.25;
  const radius = (px - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.max(0, Math.min(100, info.percent)) / 100);

  return (
    <div
      className={`inline-flex items-center gap-2 min-w-0 ${className}`}
      title={`SRS Mastery: ${info.stageEn} (${info.percent}%) · ${info.detailText}`}
      aria-label={`SRS Mastery ${info.stageEn}, ${info.percent} percent, ${info.reviews} reviews`}
    >
      <div
        className="relative shrink-0 flex items-center justify-center"
        style={{ width: px, height: px }}
      >
        <svg
          width={px}
          height={px}
          viewBox={`0 0 ${px} ${px}`}
          className="-rotate-90"
          aria-hidden="true"
        >
          {/* Background track */}
          <circle
            cx={px / 2}
            cy={px / 2}
            r={radius}
            fill="none"
            stroke={info.trackColor}
            strokeWidth={strokeWidth}
          />
          {/* Subtle gold outer halo when mastered */}
          {info.isMastered && info.accentColor && (
            <circle
              cx={px / 2}
              cy={px / 2}
              r={radius}
              fill="none"
              stroke={info.accentColor}
              strokeWidth={strokeWidth + 1.5}
              strokeOpacity={0.35}
            />
          )}
          {/* Mastery progress arc */}
          <circle
            cx={px / 2}
            cy={px / 2}
            r={radius}
            fill="none"
            stroke={info.strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-500 ease-out"
          />
        </svg>
        <span
          className={`absolute inset-0 flex items-center justify-center font-mono font-bold tabular-nums leading-none ${
            size === 'md' ? 'text-[11px]' : 'text-[10px]'
          } ${info.textColorClass}`}
        >
          {info.reviews}
        </span>
      </div>

      {showLabel && (
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1 text-[11px] font-bold">
            <span className={info.textColorClass}>{info.stageEn}</span>
            <span className="font-mono text-[10px] font-semibold text-[#6B7861] tabular-nums">
              {info.percent}%
            </span>
          </div>
          {showDetail && (
            <p className="text-[10px] text-[#5A6552] truncate tabular-nums">
              {info.detailText}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
