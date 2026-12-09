export type QalamRankId = 'novice' | 'student' | 'scholar' | 'adept' | 'master';

export interface QalamRankDefinition {
  id: QalamRankId;
  titleAr: string;
  titleEn: string;
  minPoints: number;
  maxPoints: number | null;
  taglineAr: string;
  taglineEn: string;
}

export interface QalamRankInfo {
  currentRank: QalamRankDefinition;
  nextRank: QalamRankDefinition | null;
  rankIndex: number;
  isMaxRank: boolean;
  totalEarned: number;
  progressPct: number;
  pointsIntoTier: number;
  tierSpan: number;
  pointsToNext: number;
}

export const QALAM_RANKS: readonly QalamRankDefinition[] = [
  {
    id: 'novice',
    titleAr: 'مبتدئ',
    titleEn: 'Novice',
    minPoints: 0,
    maxPoints: 299,
    taglineAr: 'بداية رحلتك مع القراءة والمفردات العربية',
    taglineEn: 'Starting your Arabic reading and vocabulary journey',
  },
  {
    id: 'student',
    titleAr: 'طالب',
    titleEn: 'Student',
    minPoints: 300,
    maxPoints: 999,
    taglineAr: 'بناء قاعدة متينة من المفردات والممارسة المنتظمة',
    taglineEn: 'Building steady vocabulary habits and active recall',
  },
  {
    id: 'scholar',
    titleAr: 'باحث',
    titleEn: 'Scholar',
    minPoints: 1000,
    maxPoints: 2499,
    taglineAr: 'تعمّق في القراءة السياقية والنطق المتقن',
    taglineEn: 'Deepening contextual comprehension and clear speech',
  },
  {
    id: 'adept',
    titleAr: 'متقن',
    titleEn: 'Adept',
    minPoints: 2500,
    maxPoints: 4999,
    taglineAr: 'تحكّم عالٍ في الجمل والفهم السريع',
    taglineEn: 'Strong command of Arabic phrasing and fluency',
  },
  {
    id: 'master',
    titleAr: 'أستاذ',
    titleEn: 'Master',
    minPoints: 5000,
    maxPoints: null,
    taglineAr: 'قمة التميز والاستمرارية في تعلم العربية',
    taglineEn: 'Pinnacle of dedication and Arabic mastery',
  },
] as const;

/**
 * Computes the user's Qalam Rank strictly from cumulative `totalEarned` points,
 * never from remaining `balance`, so spending points in Rewards never lowers rank.
 */
export function getQalamRankInfo(rawTotalEarned: number): QalamRankInfo {
  const totalEarned = Math.max(0, Math.floor(Number.isFinite(rawTotalEarned) ? rawTotalEarned : 0));

  let rankIndex = 0;
  for (let i = 0; i < QALAM_RANKS.length; i++) {
    if (totalEarned >= QALAM_RANKS[i].minPoints) {
      rankIndex = i;
    }
  }

  const currentRank = QALAM_RANKS[rankIndex];
  const nextRank = rankIndex < QALAM_RANKS.length - 1 ? QALAM_RANKS[rankIndex + 1] : null;
  const isMaxRank = nextRank === null;

  if (!nextRank) {
    return {
      currentRank,
      nextRank: null,
      rankIndex,
      isMaxRank: true,
      totalEarned,
      progressPct: 100,
      pointsIntoTier: totalEarned - currentRank.minPoints,
      tierSpan: 1,
      pointsToNext: 0,
    };
  }

  const tierSpan = Math.max(1, nextRank.minPoints - currentRank.minPoints);
  const pointsIntoTier = Math.max(0, totalEarned - currentRank.minPoints);
  const pointsToNext = Math.max(0, nextRank.minPoints - totalEarned);
  const progressPct = Math.min(100, Math.max(0, Math.round((pointsIntoTier / tierSpan) * 100)));

  return {
    currentRank,
    nextRank,
    rankIndex,
    isMaxRank,
    totalEarned,
    progressPct,
    pointsIntoTier,
    tierSpan,
    pointsToNext,
  };
}
