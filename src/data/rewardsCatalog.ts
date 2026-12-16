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
export const AUDIO_PRACTICE_POINTS = 5;
export const AUDIO_MASTERY_BONUS_POINTS = 3;
export const VOCAB_PRONOUNCE_CHALLENGE_POINTS = 5;
export const VOCAB_PRONOUNCE_DAILY_MAX_COUNT = 5;
export const VOCAB_PRONOUNCE_DAILY_MAX_POINTS =
  VOCAB_PRONOUNCE_CHALLENGE_POINTS * VOCAB_PRONOUNCE_DAILY_MAX_COUNT;
export const EXAM_COMPLETED_POINTS = 15;
export const EXAM_HIGH_SCORE_BONUS_POINTS = 10;
export const EXAM_CHALLENGE_BONUS_POINTS = 10;
export const MISSION_READ_2_LESSONS_POINTS = 20;
export const MISSION_PRACTICE_10_WORDS_POINTS = 20;
export const MISSION_QUICK_STUDY_POINTS = QUICK_STUDY_SESSION_POINTS;
export const DAILY_MISSIONS_TOTAL_POINTS =
  MISSION_READ_2_LESSONS_POINTS +
  MISSION_PRACTICE_10_WORDS_POINTS +
  MISSION_QUICK_STUDY_POINTS;
export const MAX_STREAK_FREEZE_CHARGES = 2;

export const WELCOME_GIFT_POINTS = 50;
export const REFERRAL_BONUS_POINTS = 50;
export const DAILY_LOGIN_BONUS_MIN_POINTS = 5;
export const DAILY_LOGIN_BONUS_MAX_POINTS = 15;
export const DAILY_LOGIN_BONUS_INCREMENT = 2;

export const REWARD_AUDIO_NATURAL_PHRASING_ID = 'audio-natural-phrasing';
export const REWARD_AUDIO_SLOW_SPEED_ID = 'audio-slow-speed';
export const REWARD_AUDIO_AUTO_LOOP_ID = 'audio-auto-loop';
export const REWARD_AUDIO_EXTRA_PACK_ID = 'audio-extra-pack';
export const REWARD_AUDIO_SLOW_PHRASE_ID = 'audio-slow-phrase-breakdown';
export const REWARD_AUDIO_CALM_CHIME_ID = 'audio-calm-chime';
export const REWARD_EXAM_SMART_HINTS_ID = 'exam-smart-hints';
export const REWARD_EXAM_MISTAKE_REVIEW_ID = 'exam-mistake-review';
export const REWARD_EXAM_CHALLENGE_MODE_ID = 'exam-challenge-mode';

// Core learning unlockable features
export const REWARD_VOCAB_MORE_EXAMPLES_ID = 'vocab-more-examples';
export const REWARD_VOCAB_ADVANCED_FILTER_ID = 'vocab-advanced-filter';
export const REWARD_EXAM_CUSTOM_Q_COUNT_ID = 'exam-custom-q-count';
export const REWARD_EXAM_MIX_MODE_ID = 'exam-mix-mode';
export const REWARD_READER_EXTRA_QUIZ_ID = 'reader-extra-quiz';
export const REWARD_AUDIO_DRILL_SENTENCES_ID = 'audio-drill-sentences';
export const REWARD_AUDIO_SENTENCE_EVAL_ID = 'audio-sentence-eval';
export const REWARD_AUDIO_PAIRS_TEST_ME_ID = 'audio-pairs-test-me';
export const REWARD_AUDIO_DICTATION_SENTENCE_ID = 'audio-dictation-sentence';
export const REWARD_AUDIO_GEN_MORE_SENTENCES_ID = 'audio-gen-more-sentences';
export const REWARD_AUDIO_REPEAT_SENTENCES_ID = 'audio-repeat-sentences';

// Priority Consumables (renewable)
export const REWARD_2X_POINTS_PASS_ID = 'consumable-2x-points-pass';
export const REWARD_CUSTOM_READING_PACK_ID = 'consumable-custom-reading-pack';
export const REWARD_EXTRA_QUIZ_CREDITS_ID = 'consumable-extra-quiz-credits';

// Prestigious Badges & Profile Frames
export const REWARD_BADGE_DEDICATED_READER_ID = 'badge-dedicated-reader';
export const REWARD_BADGE_VOCAB_KEEPER_ID = 'badge-vocab-keeper';
export const REWARD_BADGE_GUARDIAN_DAD_ID = 'badge-guardian-dad';
export const REWARD_FRAME_GOLDEN_CALLIGRAPHER_ID = 'frame-golden-calligrapher';
export const REWARD_BADGE_KNIGHT_ELOQUENCE_ID = 'badge-knight-eloquence';

export function getDailyLoginPointsForStreak(streakDays: number): number {
  const safeDays = Math.max(1, streakDays || 1);
  return Math.min(
    DAILY_LOGIN_BONUS_MAX_POINTS,
    DAILY_LOGIN_BONUS_MIN_POINTS + (safeDays - 1) * DAILY_LOGIN_BONUS_INCREMENT
  );
}

export function canClaimDailyLoginBonus(
  lastClaimTs?: number,
  currentStreak?: number,
  lastClaimDate?: string
): {
  canClaim: boolean;
  isConsecutive: boolean;
  nextStreak: number;
  pointsToAward: number;
  hoursRemaining: number;
  msRemaining: number;
} {
  const now = Date.now();
  const ONE_DAY_MS = 24 * 3600 * 1000;
  const TWO_DAYS_MS = 48 * 3600 * 1000;

  const localNow = new Date();
  const localToday = `${localNow.getFullYear()}-${String(localNow.getMonth() + 1).padStart(2, '0')}-${String(localNow.getDate()).padStart(2, '0')}`;
  const utcToday = localNow.toISOString().slice(0, 10);

  // Check if claimed today by explicit date or timestamp
  const isClaimedToday =
    Boolean(lastClaimDate && (lastClaimDate === localToday || lastClaimDate === utcToday)) ||
    Boolean(
      lastClaimTs &&
        (new Date(lastClaimTs).toDateString() === localNow.toDateString() ||
          now - lastClaimTs < ONE_DAY_MS)
    );

  if (!lastClaimTs && !lastClaimDate) {
    const nextStreak = currentStreak && currentStreak > 0 ? currentStreak : 1;
    return {
      canClaim: true,
      isConsecutive: true,
      nextStreak,
      pointsToAward: getDailyLoginPointsForStreak(nextStreak),
      hoursRemaining: 0,
      msRemaining: 0,
    };
  }

  if (isClaimedToday) {
    const diffMs = lastClaimTs ? Math.max(0, now - lastClaimTs) : 0;
    const msRemaining = Math.max(0, ONE_DAY_MS - diffMs);
    const hoursRemaining = Math.max(1, Math.ceil(msRemaining / (3600 * 1000)));
    return {
      canClaim: false,
      isConsecutive: true,
      nextStreak: currentStreak || 1,
      pointsToAward: getDailyLoginPointsForStreak(currentStreak || 1),
      hoursRemaining,
      msRemaining,
    };
  }

  const diffMs = lastClaimTs ? now - lastClaimTs : TWO_DAYS_MS + 1000;
  const isConsecutive = diffMs <= TWO_DAYS_MS;
  const nextStreak = isConsecutive ? (currentStreak || 0) + 1 : 1;
  const pointsToAward = getDailyLoginPointsForStreak(nextStreak);
  return {
    canClaim: true,
    isConsecutive,
    nextStreak,
    pointsToAward,
    hoursRemaining: 0,
    msRemaining: 0,
  };
}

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
    titleAr: 'التعزيز وحماية السلسلة',
    titleEn: 'Boosts & Streak Protection',
  },
  {
    id: 'study_tools',
    titleAr: 'أدوات دراسة متقدمة',
    titleEn: 'Study Tools',
  },
  {
    id: 'audio_studio',
    titleAr: 'الاستماع والنطق',
    titleEn: 'Audio Studio',
  },
  {
    id: 'exam_tools',
    titleAr: 'الامتحانات الذكية',
    titleEn: 'Adaptive Exams',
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
    titleAr: 'الأوسمة وإطارات الملف',
    titleEn: 'Badges & Profile Frames',
  },
];

export const REWARDS_SHOP_CATALOG: RewardShopItem[] = [
  {
    id: REWARD_2X_POINTS_PASS_ID,
    category: 'streak_protection',
    titleAr: 'تذكرة مضاعفة النقاط (24 ساعة)',
    titleEn: '2x Points Pass (24h)',
    descriptionAr: 'تضاعف نقاط المراجعة وإتقان المفردات والدروس لمدة 24 ساعة متواصلة (قابلة للتجديد عند الانتهاء).',
    descriptionEn: 'Doubles review, mastery, and study points for 24 hours (renewable upon expiry).',
    price: 65,
    consumable: true,
    consumableKey: 'double_points_pass',
    durationHours: 24,
  },
  {
    id: 'streak-freeze',
    category: 'streak_protection',
    titleAr: 'تجميد السلسلة',
    titleEn: 'Streak Freeze',
    descriptionAr: 'يحمي سلسلتك تلقائياً عند غياب يوم واحد (الحد الأقصى شحنتان، قابل للتجديد عند الاستهلاك).',
    descriptionEn: 'Automatically protects your streak if you miss 1 study day (max 2 charges, renewable).',
    price: 60,
    consumable: true,
    consumableKey: 'streak_freeze',
    maxStack: MAX_STREAK_FREEZE_CHARGES,
  },
  // Priority Consumables in Study Tools first
  {
    id: REWARD_CUSTOM_READING_PACK_ID,
    category: 'study_tools',
    titleAr: 'حزمة نصوص مخصصة',
    titleEn: 'Custom Reading Pack',
    descriptionAr: 'تمنحك 3 أرصدة إضافية لتوليد نصوص قراءة عربية مخصصة بالذكاء الاصطناعي حسب مستواك واهتمامك (إضافة نصوصك اليدوية مجانية دائماً).',
    descriptionEn: 'Grants +3 credits to generate tailored AI Arabic reading passages in Add Lesson (manual texts remain free).',
    price: 35,
    consumable: true,
    consumableKey: 'custom_reading_pack',
    consumableGrantAmount: 3,
  },
  {
    id: REWARD_EXTRA_QUIZ_CREDITS_ID,
    category: 'study_tools',
    titleAr: 'حزمة اختبارات إضافية',
    titleEn: 'Extra Quiz Credits',
    descriptionAr: 'تمنحك 3 محاولات لتوليد اختبارات فهم إضافية داخل النصوص مع إبقاء الاختبار الأول مجانياً بالكامل.',
    descriptionEn: 'Grants +3 extra reading comprehension quiz credits while keeping your first quiz 100% free.',
    price: 25,
    consumable: true,
    consumableKey: 'extra_quiz_credits',
    consumableGrantAmount: 3,
  },
  // Core unlockable study tools
  {
    id: REWARD_VOCAB_MORE_EXAMPLES_ID,
    category: 'study_tools',
    titleAr: 'أمثلة وسياقات إضافية للكروت',
    titleEn: 'Extra Card Contexts & Examples',
    descriptionAr: 'يفتح توليد أمثلة إضافية وسياقات استخدام ثرية في بطاقات المفردات (الأمثلة الأساسية مجانية دائماً).',
    descriptionEn: 'Unlocks rich extra examples & contexts for vocabulary cards (baseline examples stay free).',
    price: 25,
  },
  {
    id: REWARD_VOCAB_ADVANCED_FILTER_ID,
    category: 'study_tools',
    titleAr: 'تصفية متقدمة للكروت',
    titleEn: 'Advanced Card Filtering',
    descriptionAr: 'يفتح تصفية الكروت حسب التصنيفات، المستوى، وتقييم الصعوبة (البحث والحالة والترتيب الأساسي مجانية للجميع).',
    descriptionEn: 'Filter cards by Tags, Level, and Difficulty (search, status & basic sort remain free).',
    price: 25,
  },
  {
    id: REWARD_READER_EXTRA_QUIZ_ID,
    category: 'study_tools',
    titleAr: 'توليد اختبارات فهم إضافية للنصوص (دائم)',
    titleEn: 'Extra Reading Quizzes (Permanent)',
    descriptionAr: 'يفتح توليد اختبارات فهم متجددة بلا حدود بعد الاختبار الأول (أول اختبار فهم مجاني 100% لكل نص).',
    descriptionEn: 'Permanently unlocks unlimited fresh comprehension quizzes after your first attempt (first quiz is free).',
    price: 25,
  },
  {
    id: REWARD_EXAM_CUSTOM_Q_COUNT_ID,
    category: 'exam_tools',
    titleAr: 'تخصيص طول الامتحان (5 أو 10 أسئلة)',
    titleEn: 'Custom Exam Length (5 or 10 Questions)',
    descriptionAr: 'يتيح اختيار طول الامتحان بـ 5 أسئلة سريعة أو 10 أسئلة متعمقة (امتحان 8 أسئلة متاح مجاناً للجميع).',
    descriptionEn: 'Select 5 quick or 10 in-depth questions in Adaptive Exams (8 questions is free for everyone).',
    price: 30,
  },
  {
    id: REWARD_EXAM_MIX_MODE_ID,
    category: 'exam_tools',
    titleAr: 'نمط دمج المستويات في الامتحانات',
    titleEn: 'Exam Mix Mode (All Levels)',
    descriptionAr: 'يفتح نمط الامتحان الشامل الذي يدمج أسئلة من كافة المستويات (أنماط المستويات الفردية والمراجعة مجانية).',
    descriptionEn: 'Unlocks comprehensive exam mix combining questions across all proficiency levels.',
    price: 40,
  },
  {
    id: REWARD_AUDIO_DRILL_SENTENCES_ID,
    category: 'audio_studio',
    titleAr: 'تدريب استماع ونطق الجمل',
    titleEn: 'Sentence Listening & Speech Drills',
    descriptionAr: 'يفتح التدريب على الجمل والعبارات الكاملة في استوديو الصوت (تدريب الكلمات مجاني دائماً).',
    descriptionEn: 'Practice full Arabic sentences in Audio Drills (word drills are always free).',
    price: 35,
  },
  {
    id: REWARD_AUDIO_SENTENCE_EVAL_ID,
    category: 'audio_studio',
    titleAr: 'تقييم دقيق لقراءة الجمل',
    titleEn: 'Sentence Reading Evaluation',
    descriptionAr: 'تقييم صوتي متقدم بالذكاء الاصطناعي لقراءة ونطق الجمل الكاملة ومخارجها بدقة عالية.',
    descriptionEn: 'In-depth AI speech pronunciation evaluation for complete Arabic sentence reading.',
    price: 45,
  },
  {
    id: REWARD_AUDIO_PAIRS_TEST_ME_ID,
    category: 'audio_studio',
    titleAr: 'تحدي تمييز الأصوات المتشابهة (اختبرني)',
    titleEn: 'Similar Sounds Discrimination Quiz',
    descriptionAr: 'يفتح نمط الاختبار التفاعلي الذاتي لتمييز الأصوات والحروف المتقاربة (تصفح وسماع الأزواج مجاني).',
    descriptionEn: 'Unlocks interactive ear-training quiz mode for tricky similar sound pairs.',
    price: 30,
  },
  {
    id: REWARD_AUDIO_DICTATION_SENTENCE_ID,
    category: 'audio_studio',
    titleAr: 'الإملاء الصوتي الذكي للجمل',
    titleEn: 'Smart Sentence Dictation',
    descriptionAr: 'يفتح تحدي الإملاء وكتابة الجمل المسموعة بالحركات (إملاء الكلمات المفردة مجاني للجميع).',
    descriptionEn: 'Listen and transcribe full spoken sentences (single-word dictation is free for all).',
    price: 35,
  },
  {
    id: REWARD_AUDIO_GEN_MORE_SENTENCES_ID,
    category: 'audio_studio',
    titleAr: 'توليد المزيد من جمل التدريب',
    titleEn: 'Generate More Practice Sentences',
    descriptionAr: 'توليد جمل تطبيقية جديدة لا حصر لها تناسب مستواك الحالي بالذكاء الاصطناعي.',
    descriptionEn: 'Instantly generate fresh, context-tailored Arabic sentences for continuous audio drills.',
    price: 30,
  },
  {
    id: REWARD_AUDIO_REPEAT_SENTENCES_ID,
    category: 'audio_studio',
    titleAr: 'التكرار وتقييم النطق للجمل',
    titleEn: 'Sentence Shadowing & Pronunciation',
    descriptionAr: 'تكرار ومحاكاة الجمل مع تحليل فوري لصحة النطق ومخارج الكلمات المركبة (تكرار الكلمات مجاني).',
    descriptionEn: 'Shadow and evaluate spoken Arabic sentences with real-time feedback (word shadowing is free).',
    price: 40,
  },
  {
    id: REWARD_AUDIO_AUTO_LOOP_ID,
    category: 'audio_studio',
    titleAr: 'التكرار التلقائي',
    titleEn: 'Auto Loop Playback',
    descriptionAr: 'يعيد تشغيل الجملة أو الكلمة تلقائياً لترسيخ النطق والسماع في استوديو الصوت.',
    descriptionEn: 'Automatically repeats Arabic audio clips in Audio Studio for deeper shadowing.',
    price: 60,
  },
  {
    id: REWARD_AUDIO_SLOW_SPEED_ID,
    category: 'audio_studio',
    titleAr: 'السرعة البطيئة 0.75x',
    titleEn: 'Slow Speed 0.75x',
    descriptionAr: 'يفتح سرعة استماع فائقة الوضوح 75% لملاحظة مخارج الحروف والمدود بدقة.',
    descriptionEn: 'Unlocks ultra-clear 0.75x playback speed inside Audio Studio.',
    price: 70,
  },
  {
    id: REWARD_AUDIO_EXTRA_PACK_ID,
    category: 'audio_studio',
    titleAr: 'حزمة النطق الإضافية',
    titleEn: 'Extra Pronunciation Pack',
    descriptionAr: 'يفتح باقة تمارين إضافية مخصصة للمخارج الصعبة والجمل التطبيقية.',
    descriptionEn: 'Unlocks curated & AI extra pronunciation drills across studio modes.',
    price: 85,
  },
  {
    id: REWARD_AUDIO_CALM_CHIME_ID,
    category: 'audio_studio',
    titleAr: 'نغمات إتمام هادئة',
    titleEn: 'Calm Chime Feedback',
    descriptionAr: 'نغمة صوتية دافئة وهادئة تُعزف عند إتقان النطق أو إتمام تمارين الإملاء والاستماع.',
    descriptionEn: 'Soft, calming harmonic chime upon completing pronunciation drills or dictation accurately.',
    price: 75,
  },
  {
    id: REWARD_AUDIO_SLOW_PHRASE_ID,
    category: 'audio_studio',
    titleAr: 'تقطيع صوتي متأنٍ للجمل',
    titleEn: 'Slow Phrase Breakdown',
    descriptionAr: 'يفصل الجملة إلى مقاطع قصيرة مع وقفات هادئة لتمييز التشكيل ومخارج الحروف بوضوح تام.',
    descriptionEn: 'Breaks sentences into slow, paced phrase chunks with short pauses for crystal-clear articulation.',
    price: 90,
  },
  {
    id: REWARD_AUDIO_NATURAL_PHRASING_ID,
    category: 'audio_studio',
    titleAr: 'سلامة الجمل والتعبير',
    titleEn: 'Natural Phrasing',
    descriptionAr: 'تحليل الصياغة العربية الطبيعية واقتراح البدائل الفصيحة في قسم التحدث الحر.',
    descriptionEn: 'Unlocks Natural Phrasing feedback & native alternatives in Free Arabic Speaking.',
    price: 90,
  },
  {
    id: REWARD_EXAM_SMART_HINTS_ID,
    category: 'exam_tools',
    titleAr: 'تلميحات ذكية',
    titleEn: 'Smart Hints',
    descriptionAr: 'يعرض تلميحاً ذكياً للجذر أو المعنى قبل اختيار الإجابة داخل الامتحانات.',
    descriptionEn: 'Reveals helpful root & context hints before answering exam questions.',
    price: 65,
  },
  {
    id: REWARD_EXAM_MISTAKE_REVIEW_ID,
    category: 'exam_tools',
    titleAr: 'شرح مفصل للأخطاء',
    titleEn: 'Mistake Review',
    descriptionAr: 'يعرض مراجعة تفصيلية لكل سؤال أخطأت فيه مع الشرح والاستماع في نهاية الامتحان.',
    descriptionEn: 'Unlocks detailed per-question breakdown and audio for missed items after exams.',
    price: 80,
  },
  {
    id: REWARD_EXAM_CHALLENGE_MODE_ID,
    category: 'exam_tools',
    titleAr: 'وضع التحدي المتقدم',
    titleEn: 'Challenge Mode (12 Qs)',
    descriptionAr: 'يفتح اختبار التحدي من 12 سؤالاً مع مكافأة نقاط إضافية عند الإتمام.',
    descriptionEn: 'Unlocks 12-question Challenge Exams with bonus points on completion.',
    price: 95,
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
    id: 'theme-andalusian',
    category: 'reader_theme',
    titleAr: 'المخطوطة الأندلسية',
    titleEn: 'Andalusian Parchment',
    descriptionAr: 'ورق عاجي دافئ مستوحى من المخطوطات الأندلسية بحواف ذهبية ناعمة وحبر زيتي عميق.',
    descriptionEn: 'Warm Andalusian manuscript parchment with antique gold borders and deep olive-sepia ink.',
    price: 120,
    themeValue: 'andalusian',
  },
  {
    id: 'theme-midnight-gold',
    category: 'reader_theme',
    titleAr: 'الحبر الليلي الذهبي',
    titleEn: 'Midnight Gold Ink',
    descriptionAr: 'خلفية حبرية داكنة فاخرة مع نص عاجي دافئ وإبرازات ذهبية مريحة للقراءة الليلية.',
    descriptionEn: 'Deep obsidian night-ink backdrop paired with warm ivory script and subtle gold highlights.',
    price: 150,
    themeValue: 'midnight_gold',
  },
  {
    id: REWARD_BADGE_DEDICATED_READER_ID,
    category: 'achievement_badge',
    badgeKind: 'badge',
    titleAr: 'قارئ مثابر',
    titleEn: 'Dedicated Reader',
    descriptionAr: 'وسام شرف يظهر بجانب اسمك في الترويسة وقائمة الأوسمة تقديراً لالتزامك بالقراءة.',
    descriptionEn: 'Honorary badge icon displayed beside your name and inside your Profile switcher.',
    price: 50,
  },
  {
    id: REWARD_BADGE_VOCAB_KEEPER_ID,
    category: 'achievement_badge',
    badgeKind: 'badge',
    titleAr: 'حافظ المفردات',
    titleEn: 'Vocab Keeper',
    descriptionAr: 'شارة مرموقة تكرّم مثابرتك في حفظ ومراجعة المفردات العربية.',
    descriptionEn: 'Prestigious emblem celebrating your vocabulary retention mastery.',
    price: 100,
  },
  {
    id: REWARD_BADGE_GUARDIAN_DAD_ID,
    category: 'achievement_badge',
    badgeKind: 'badge',
    titleAr: 'وسام سادن الضاد',
    titleEn: 'Guardian of Dād',
    descriptionAr: 'وسام رفيع للملتزمين بحفظ جمال الضاد وبلاغة المفردات في رحلة التعلّم.',
    descriptionEn: 'Distinguished emblem honoring dedicated stewardship of the Arabic language.',
    price: 200,
  },
  {
    id: REWARD_FRAME_GOLDEN_CALLIGRAPHER_ID,
    category: 'achievement_badge',
    badgeKind: 'frame',
    titleAr: 'إطار الخطاط الذهبي',
    titleEn: 'Golden Calligrapher Frame',
    descriptionAr: 'إطار ذهبي مزخرف يحيط بأيقونة ملفك الشخصي في الشريط العلوي وبروفايلك.',
    descriptionEn: 'Ornate gold calligraphic ring framing your profile avatar across the app.',
    price: 350,
  },
  {
    id: REWARD_BADGE_KNIGHT_ELOQUENCE_ID,
    category: 'achievement_badge',
    badgeKind: 'badge',
    titleAr: 'وسام فارس الفصاحة',
    titleEn: 'Knight of Eloquence',
    descriptionAr: 'أرفع أوسمة قلم للّغويين المتقدّمين وأصحاب النفس الطويل في الفصاحة والبيان.',
    descriptionEn: 'Qalam’s supreme collector emblem for steadfast masters of Arabic eloquence.',
    price: 500,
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
  equippedProfileFrameId: null,
  doublePointsExpiresAt: 0,
  customReadingCredits: 0,
  extraQuizCredits: 0,
  rewardedGoalDates: [],
  rewardedLearnedCardIds: [],
  rewardedLessonIds: [],
  rewardedMilestones: [],
  rewardedMissionKeys: [],
  rewardedAudioKeys: [],
  rewardedPronounceKeys: [],
  rewardedExamKeys: [],
  claimedAdminGrantIds: [],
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

export function getDoublePointsRemainingMs(
  wallet: Pick<RewardsWalletState, 'doublePointsExpiresAt'> | null | undefined,
  now = Date.now()
): number {
  const expiresAt = Number(wallet?.doublePointsExpiresAt || 0);
  return expiresAt > now ? expiresAt - now : 0;
}

export function isDoublePointsActive(
  wallet: Pick<RewardsWalletState, 'doublePointsExpiresAt'> | null | undefined,
  now = Date.now()
): boolean {
  return getDoublePointsRemainingMs(wallet, now) > 0;
}

export function formatDoublePointsCountdown(ms: number): string {
  if (ms <= 0) return '0m';
  const totalMinutes = Math.max(1, Math.ceil(ms / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

export interface ShopCollectibleVisual {
  id: string;
  kind: 'badge' | 'frame';
  iconKey: 'book' | 'library' | 'dad' | 'frame' | 'crown';
  glyphAr?: string;
  badgeBgClass: string;
  badgeBorderClass: string;
  badgeTextClass: string;
  ringClass: string;
  titleAr: string;
  titleEn: string;
}

export function getShopCollectibleVisual(itemId?: string | null): ShopCollectibleVisual | null {
  if (!itemId) return null;
  switch (itemId) {
    case REWARD_BADGE_DEDICATED_READER_ID:
      return {
        id: itemId,
        kind: 'badge',
        iconKey: 'book',
        badgeBgClass: 'bg-gradient-to-br from-[#F4F7EF] to-[#E6EDE0]',
        badgeBorderClass: 'border-[#B8C7A8]',
        badgeTextClass: 'text-[#2D3B22]',
        ringClass: 'ring-2 ring-[#8AA670]/60',
        titleAr: 'قارئ مثابر',
        titleEn: 'Dedicated Reader',
      };
    case REWARD_BADGE_VOCAB_KEEPER_ID:
      return {
        id: itemId,
        kind: 'badge',
        iconKey: 'library',
        badgeBgClass: 'bg-gradient-to-br from-[#FFF9E6] to-[#F6E6B4]',
        badgeBorderClass: 'border-[#D4A338]',
        badgeTextClass: 'text-[#73510A]',
        ringClass: 'ring-2 ring-[#D4A338]/75',
        titleAr: 'حافظ المفردات',
        titleEn: 'Vocab Keeper',
      };
    case REWARD_BADGE_GUARDIAN_DAD_ID:
      return {
        id: itemId,
        kind: 'badge',
        iconKey: 'dad',
        glyphAr: 'ض',
        badgeBgClass: 'bg-gradient-to-br from-[#2D3B22] to-[#1B2413]',
        badgeBorderClass: 'border-[#EAB308]',
        badgeTextClass: 'text-[#FDE047]',
        ringClass: 'ring-2 ring-[#D4A338]',
        titleAr: 'وسام سادن الضاد',
        titleEn: 'Guardian of Dād',
      };
    case REWARD_FRAME_GOLDEN_CALLIGRAPHER_ID:
      return {
        id: itemId,
        kind: 'frame',
        iconKey: 'frame',
        badgeBgClass: 'bg-gradient-to-br from-[#FEF3C7] via-[#FDE68A] to-[#D97706]',
        badgeBorderClass: 'border-[#B45309]',
        badgeTextClass: 'text-[#78350F]',
        ringClass:
          'ring-[2.5px] ring-[#EAB308] ring-offset-2 ring-offset-[#2D3B22] shadow-[0_0_12px_rgba(234,179,8,0.45)]',
        titleAr: 'إطار الخطاط الذهبي',
        titleEn: 'Golden Calligrapher Frame',
      };
    case REWARD_BADGE_KNIGHT_ELOQUENCE_ID:
      return {
        id: itemId,
        kind: 'badge',
        iconKey: 'crown',
        badgeBgClass: 'bg-gradient-to-br from-[#3C4B2C] via-[#26321C] to-[#151D0F]',
        badgeBorderClass: 'border-[#FACC15]',
        badgeTextClass: 'text-[#FEF08A]',
        ringClass: 'ring-2 ring-[#FACC15]',
        titleAr: 'وسام فارس الفصاحة',
        titleEn: 'Knight of Eloquence',
      };
    default:
      return null;
  }
}

