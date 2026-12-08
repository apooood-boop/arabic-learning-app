import {
  ArabicFontStyle,
  PointEarningActionType,
  PointEarningEntry,
  ReaderTheme,
  RewardCategory,
  RewardShopItem,
  RewardsWalletState,
  StreakFreezeState,
} from '../types/arabic';

export const DAILY_GOAL_POINTS = 15;
export const LEARNED_WORD_POINTS = 2;
export const QUICK_STUDY_SESSION_POINTS = 5;
export const LESSON_COMPLETED_POINTS = 10;
export const MISSION_READ_2_LESSONS_POINTS = 20;
export const MISSION_PRACTICE_10_WORDS_POINTS = 20;
export const MISSION_QUICK_STUDY_POINTS = QUICK_STUDY_SESSION_POINTS;
export const DAILY_MISSIONS_TOTAL_POINTS =
  MISSION_READ_2_LESSONS_POINTS +
  MISSION_PRACTICE_10_WORDS_POINTS +
  MISSION_QUICK_STUDY_POINTS;
export const MAX_STREAK_FREEZE_CHARGES = 2;

export const MILESTONE_POINTS_BONUS: Record<number, number> = {
  7: 30,
  14: 60,
  30: 150,
};

export const REWARD_CATEGORY_META: ReadonlyArray<{
  id: RewardCategory;
  titleAr: string;
  titleEn: string;
}> = [
  {
    id: 'streak_protection',
    titleAr: 'حماية السلسلة',
    titleEn: 'Streak Protection',
  },
  {
    id: 'reader_font',
    titleAr: 'خطوط عربية للقارئ',
    titleEn: 'Reader Arabic Fonts',
  },
  {
    id: 'reader_theme',
    titleAr: 'سمات قراءة مريحة للعين',
    titleEn: 'Reader Themes',
  },
  {
    id: 'achievement_badge',
    titleAr: 'شارات الإنجاز',
    titleEn: 'Achievement Badges',
  },
];

export const REWARDS_SHOP_CATALOG: RewardShopItem[] = [
  {
    id: 'streak-freeze',
    category: 'streak_protection',
    titleAr: 'تجميد السلسلة',
    titleEn: 'Streak Freeze',
    descriptionAr: 'يحمي سلسلتك تلقائياً عند غياب يوم واحد (الحد الأقصى شحنتان).',
    descriptionEn: 'Automatically protects your streak if you miss 1 study day (max 2 charges).',
    price: 60,
    consumable: true,
    maxStack: MAX_STREAK_FREEZE_CHARGES,
  },
  {
    id: 'font-naskh',
    category: 'reader_font',
    titleAr: 'خط النسخ الحديث',
    titleEn: 'Modern Naskh',
    descriptionAr: 'خط نسخ واضح ومريح لقراءة النصوص الطويلة والتشكيل الدقيق.',
    descriptionEn: 'Crisp contemporary Naskh typeface ideal for clear long-form Arabic reading.',
    price: 80,
    fontValue: 'naskh',
    previewSampleAr: 'العِلْمُ نُورٌ يُضِيءُ طَرِيقَ المَعْرِفَةِ',
  },
  {
    id: 'font-amiri',
    category: 'reader_font',
    titleAr: 'خط الأميري الكلاسيكي',
    titleEn: 'Classic Amiri',
    descriptionAr: 'خط مطبعي أصيل مستوحى من الكتب التراثية والمطبعة الأميرية.',
    descriptionEn: 'Authentic classical book typography inspired by heritage print editions.',
    price: 120,
    fontValue: 'amiri',
    previewSampleAr: 'مَنْ سَلَكَ طَرِيقًا يَلْتَمِسُ فِيهِ عِلْمًا',
  },
  {
    id: 'font-heritage',
    category: 'reader_font',
    titleAr: 'الخط التراثي الأدبي',
    titleEn: 'Heritage Literary',
    descriptionAr: 'لمسة خطية أدبية فاخرة تمنح نصوص القراءة طابع المخطوطات الكلاسيكية.',
    descriptionEn: 'Calligraphic literary style giving lessons an expressive classical feel.',
    price: 150,
    fontValue: 'heritage',
    previewSampleAr: 'القِرَاءَةُ رِحْلَةٌ فِي عَالَمِ الفِكْرِ وَالأَدَبِ',
  },
  {
    id: 'theme-sepia',
    category: 'reader_theme',
    titleAr: 'ورق كريمي دافئ',
    titleEn: 'Warm Cream',
    descriptionAr: 'خلفية ورقية دافئة تقلل إجهاد العين أثناء القراءة المستمرة.',
    descriptionEn: 'Gentle warm paper palette designed to reduce eye fatigue during study.',
    price: 90,
    themeValue: 'sepia',
  },
  {
    id: 'theme-dark',
    category: 'reader_theme',
    titleAr: 'الوضع الليلي الهادئ',
    titleEn: 'Calm Night',
    descriptionAr: 'وضع ليلي متوازن بسطوع مريح وتباين هادئ للقراءة المسائية.',
    descriptionEn: 'Balanced olive-tinted dark reader mode for comfortable evening sessions.',
    price: 110,
    themeValue: 'dark',
  },
  {
    id: 'theme-olive',
    category: 'reader_theme',
    titleAr: 'الزيتوني الملكي',
    titleEn: 'Royal Olive',
    descriptionAr: 'سمة فاخرة مستوحاة من هوية قلم الزيتونية والذهب العتيق.',
    descriptionEn: 'Signature olive-leaf and antique gold reader palette unique to Qalam.',
    price: 140,
    themeValue: 'olive',
  },
  {
    id: 'badge-dedicated-reader',
    category: 'achievement_badge',
    titleAr: 'قارئ مثابر',
    titleEn: 'Dedicated Reader',
    descriptionAr: 'وسام شرف يظهر في ملفك وقائمة الأوسمة تقديراً لالتزامك بالقراءة.',
    descriptionEn: 'Honorary badge displayed in your profile and Badges showcase.',
    price: 50,
  },
  {
    id: 'badge-vocab-keeper',
    category: 'achievement_badge',
    titleAr: 'حافظ المفردات',
    titleEn: 'Vocab Keeper',
    descriptionAr: 'شارة مرموقة تكرّم مثابرتك في حفظ ومراجعة المفردات العربية.',
    descriptionEn: 'Prestigious emblem celebrating your vocabulary retention mastery.',
    price: 100,
  },
];

export const FREE_BASELINE_FONT: ArabicFontStyle = 'scheherazade';
export const FREE_BASELINE_THEME: ReaderTheme = 'light';

export const MAX_RECENT_POINT_ENTRIES = 20;

export const DEFAULT_REWARDS_WALLET: RewardsWalletState = {
  balance: 0,
  totalEarned: 0,
  openingBalanceGranted: false,
  openingBalanceAmount: 0,
  ownedItemIds: [],
  equippedShopBadgeId: null,
  rewardedGoalDates: [],
  rewardedLearnedCardIds: [],
  rewardedLessonIds: [],
  rewardedMilestones: [],
  rewardedMissionKeys: [],
  recentEarnings: [],
};

export function appendPointEarningEntries(
  existing: PointEarningEntry[] | undefined,
  entries: Array<{
    type: PointEarningActionType;
    points: number;
    labelAr: string;
    labelEn: string;
    timestamp?: number;
    id?: string;
  }>
): PointEarningEntry[] {
  const base = Array.isArray(existing) ? existing : [];
  const valid = entries.filter((e) => e.points > 0);
  if (valid.length === 0) return base;

  const now = Date.now();
  const normalized: PointEarningEntry[] = valid.map((e, idx) => ({
    id: e.id ?? `pts_${now}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
    type: e.type,
    points: e.points,
    labelAr: e.labelAr,
    labelEn: e.labelEn,
    timestamp: e.timestamp ?? now,
  }));

  const seenIds = new Set<string>();
  const merged: PointEarningEntry[] = [];
  for (const item of [...normalized, ...base]) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    merged.push(item);
    if (merged.length >= MAX_RECENT_POINT_ENTRIES) break;
  }
  return merged;
}

export const DEFAULT_STREAK_FREEZE_STATE: StreakFreezeState = {
  charges: 0,
  awarded30DayTargets: [],
  protectedDates: [],
  lastUsedNotice: null,
};

export function getShopItemForFont(font: ArabicFontStyle): RewardShopItem | undefined {
  return REWARDS_SHOP_CATALOG.find(
    (item) => item.category === 'reader_font' && item.fontValue === font
  );
}

export function getShopItemForTheme(theme: ReaderTheme): RewardShopItem | undefined {
  return REWARDS_SHOP_CATALOG.find(
    (item) => item.category === 'reader_theme' && item.themeValue === theme
  );
}

export function computeOpeningBalanceFromProgress(params: {
  learnedCardIds: string[];
  completedLessonIds: string[];
  reachedStreakCount: number;
}): {
  amount: number;
  seededLearnedCardIds: string[];
  seededLessonIds: string[];
  seededMilestones: number[];
} {
  const uniqueLearned = Array.from(new Set(params.learnedCardIds.filter(Boolean)));
  const uniqueLessons = Array.from(new Set(params.completedLessonIds.filter(Boolean)));

  const seededMilestones: number[] = [];
  let milestoneBonus = 0;
  for (const target of [7, 14, 30]) {
    if (params.reachedStreakCount >= target) {
      seededMilestones.push(target);
      milestoneBonus += MILESTONE_POINTS_BONUS[target] ?? 0;
    }
  }

  const amount =
    uniqueLearned.length * LEARNED_WORD_POINTS +
    uniqueLessons.length * LESSON_COMPLETED_POINTS +
    milestoneBonus;

  return {
    amount,
    seededLearnedCardIds: uniqueLearned,
    seededLessonIds: uniqueLessons,
    seededMilestones,
  };
}
