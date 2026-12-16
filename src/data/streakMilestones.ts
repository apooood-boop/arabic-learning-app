import {
  StreakMilestoneDefinition,
  UnlockedStreakBadge,
} from '../types/arabic';

export const STREAK_MILESTONES: StreakMilestoneDefinition[] = [
  {
    target: 3,
    rewardEn: 'Spark Emblem',
    rewardAr: 'وسام البداية',
    descriptionEn: 'Completed 3 consecutive days of focused Arabic study.',
    tier: 'ember',
  },
  {
    target: 7,
    rewardEn: 'Weekly Ribbon',
    rewardAr: 'شريط الأسبوع',
    descriptionEn: 'Maintained a full 7-day learning week without breaking stride.',
    tier: 'ribbon',
  },
  {
    target: 14,
    rewardEn: 'Habit Crest',
    rewardAr: 'درع المثابرة',
    descriptionEn: 'Built a steady 14-day Arabic reading and vocabulary habit.',
    tier: 'crest',
  },
  {
    target: 21,
    rewardEn: '21-Day Mastery',
    rewardAr: 'درع الواحد والعشرين',
    descriptionEn: 'Cemented a 21-day consecutive Arabic learning rhythm.',
    tier: 'crest',
  },
  {
    target: 30,
    rewardEn: 'Bronze Badge',
    rewardAr: 'الوسام البرونزي',
    descriptionEn: 'Achieved 30 consecutive days of consistent Arabic practice.',
    tier: 'bronze',
  },
  {
    target: 60,
    rewardEn: 'Silver Badge',
    rewardAr: 'الوسام الفضي',
    descriptionEn: 'Sustained 60 straight days of reading, listening, and review.',
    tier: 'silver',
  },
  {
    target: 90,
    rewardEn: '90-Day Luminary',
    rewardAr: 'وسام التسعين يوماً',
    descriptionEn: 'Completed 90 consecutive days of dedicated Arabic mastery.',
    tier: 'silver',
  },
  {
    target: 100,
    rewardEn: 'Gold Badge',
    rewardAr: 'الوسام الذهبي',
    descriptionEn: 'Reached the 100-day century mark in daily Arabic mastery.',
    tier: 'gold',
  },
  {
    target: 180,
    rewardEn: 'Emerald Laurel',
    rewardAr: 'إكليل الزمرد',
    descriptionEn: 'Dedicated half a year of unbroken daily study in Qalam.',
    tier: 'emerald',
  },
  {
    target: 365,
    rewardEn: 'Crown Scholar',
    rewardAr: 'تاج القلم',
    descriptionEn: 'Completed a full 365-day year of continuous Arabic learning.',
    tier: 'crown',
  },
];

export function isDailyStreakMilestoneDay(days: number): boolean {
  if (!Number.isFinite(days) || days < 3) return false;
  if (days === 3 || days === 7 || days === 14 || days === 21 || days === 30) {
    return true;
  }
  return days > 30 && days % 30 === 0;
}

export function getMilestoneForTarget(target: number): StreakMilestoneDefinition {
  const baseMatch = STREAK_MILESTONES.find((m) => m.target === target);
  if (baseMatch) return baseMatch;
  if (target > 30 && target % 30 === 0) {
    return {
      target,
      rewardEn: `${target}-Day Milestone`,
      rewardAr: `إنجاز ${target} يوماً`,
      descriptionEn: `Sustained ${target} consecutive days of consistent Arabic study.`,
      tier: 'diamond',
    };
  }
  return {
    target,
    rewardEn: 'Diamond Legend',
    rewardAr: 'وسام الأسطورة',
    descriptionEn: `Surpassed ${target} consecutive days of extraordinary Arabic consistency.`,
    tier: 'diamond',
  };
}

export function getStreakMilestoneTargetsForDisplay(
  effectiveStreakCount: number,
  unlockedBadges: UnlockedStreakBadge[]
): StreakMilestoneDefinition[] {
  const targets = new Set<number>(STREAK_MILESTONES.map((m) => m.target));

  for (const badge of unlockedBadges) {
    if (badge.target > 365) {
      targets.add(badge.target);
    }
  }

  if (effectiveStreakCount >= 365) {
    const highestEarnedCentury = Math.floor(effectiveStreakCount / 100) * 100;
    for (let t = 400; t <= highestEarnedCentury; t += 100) {
      targets.add(t);
    }
    const nextCentury = Math.max(400, Math.ceil((effectiveStreakCount + 1) / 100) * 100);
    targets.add(nextCentury);
  }

  return Array.from(targets)
    .sort((a, b) => a - b)
    .map((target) => getMilestoneForTarget(target));
}

export function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    const fallback = new Date();
    fallback.setDate(fallback.getDate() + deltaDays);
    const y = fallback.getFullYear();
    const m = String(fallback.getMonth() + 1).padStart(2, '0');
    const d = String(fallback.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const [year, month, day] = parts;
  const shifted = new Date(year, month - 1, day + deltaDays);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, '0');
  const d = String(shifted.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDateKeyToTs(dateKey: string): number {
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return Date.now();
  }
  const [year, month, day] = parts;
  return new Date(year, month - 1, day, 12, 0, 0, 0).getTime();
}

export function formatBadgeAchievementDate(dateKey: string): string {
  const parts = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
    return dateKey;
  }
  const [year, month, day] = parts;
  const d = new Date(year, month - 1, day);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
