import type { LessonQuizQuestion } from '../types/arabic.ts';
import { applySmartPartialTashkeel } from '../utils/arabic.ts';

const SAMPLE_LESSON_QUIZZES: Record<string, LessonQuizQuestion[]> = {
  'beg-morning-market': [
    {
      id: 'q1',
      questionEn: 'What does Kareem drink before leaving his house in the morning?',
      questionAr: 'ماذا يشربُ كريمٌ قبلَ أنْ يخرجَ منَ البيْتِ في الصّباحِ؟',
      options: [
        'A cup of hot coffee (فنجانًا منَ القهوةِ السّاخنةِ)',
        'Mint tea (الشّايَ بالنّعناعِ)',
        'Cold water (ماءً باردًا)',
        'Fresh orange juice (عصيرَ البرتقالِ)',
      ],
      correctIndex: 0,
      explanation: 'The passage states: "ويشربُ فنجانًا منَ القهوةِ السّاخنةِ."',
    },
    {
      id: 'q2',
      questionEn: 'Which items does Kareem ask about at the fruit stall?',
      questionAr: 'عمّا يسألُ كريمٌ أمامَ دكّانِ الفواكهِ؟',
      options: [
        'Bananas and figs',
        'Fresh apples and delicious dates (تفّاحٌ طازجٌ وتمرٌ لذيذٌ)',
        'Olives and cheese',
        'Roasted coffee beans',
      ],
      correctIndex: 1,
      explanation: 'Kareem asks: "هلْ عندَكَ تفّاحٌ طازجٌ وتمرٌ لذيذٌ؟"',
    },
    {
      id: 'q3',
      questionEn: 'What does Kareem buy before returning home happily?',
      questionAr: 'ماذا يشتري كريمٌ قبلَ أنْ يعودَ إلى المنزلِ مسرورًا؟',
      options: [
        'Books and newspapers',
        'Warm bread and honey (الخبزَ الدّافئَ والعسلَ)',
        'Spices and saffron',
        'Flowers for the garden',
      ],
      correctIndex: 1,
      explanation: 'At the end: "يشتري كريمٌ الخبزَ الدّافئَ والعسلَ، ثمَّ يعودُ إلى المنزلِ مسرورًا."',
    },
  ],
  'beg-family-garden': [
    {
      id: 'q1',
      questionEn: 'Where does Salma’s family sit every evening to talk about their day?',
      questionAr: 'أينَ تجلسُ الأسرةُ في كلِّ مساءٍ للتّحدّثِ عنْ أحداثِ اليوْمِ؟',
      options: [
        'Under the jasmine tree (تحتَ شجرةِ الياسمينِ)',
        'Inside the old market',
        'By a marble fountain',
        'At a neighborhood café',
      ],
      correctIndex: 0,
      explanation: 'The passage says: "تجلسُ الأسرةُ تحتَ شجرةِ الياسمينِ."',
    },
    {
      id: 'q2',
      questionEn: 'What does Salma’s brother Tariq do in the garden?',
      questionAr: 'ماذا يفعلُ طارقٌ أخو سلمى في الحديقةِ؟',
      options: [
        'He waters the red flowers',
        'He reads a useful book on the wooden bench',
        'He prepares mint tea',
        'He walks to the market',
      ],
      correctIndex: 1,
      explanation: 'Tariq reads a useful book: "فيقرأُ كتابًا مفيدًا على المقعدِ الخشبيِّ."',
    },
    {
      id: 'q3',
      questionEn: 'What does the mother prepare for everyone?',
      questionAr: 'ماذا تحضّرُ الأمُّ للجميعِ؟',
      options: [
        'Arabic coffee with cardamom',
        'Fresh mint tea (الشّايَ بالنّعناعِ الطّازجِ)',
        'Warm bread and honey',
        'Fresh dates and milk',
      ],
      correctIndex: 1,
      explanation: 'The text states: "تبتسمُ الأمُّ وتحضّرُ الشّايَ بالنّعناعِ الطّازجِ."',
    },
  ],
  'int-house-of-wisdom': [
    {
      id: 'q1',
      questionEn: 'During which historical era did the House of Wisdom in Baghdad flourish?',
      questionAr: 'في أيِّ عصرٍ ازدهرَ بيْتُ الحكمةِ في بغدادَ؟',
      options: [
        'The Abbasid era (العصرِ العبّاسيِّ)',
        'The Andalusian era',
        'The Modern era',
        'The Pre-Islamic era',
      ],
      correctIndex: 0,
      explanation: 'The opening sentence calls it "مركزًا علميًّا بارزًا في العصرِ العبّاسيِّ."',
    },
    {
      id: 'q2',
      questionEn: 'Which fields did scholars study at the House of Wisdom?',
      questionAr: 'ما العلومُ الّتي درسَها العلماءُ في بيْتِ الحكمةِ؟',
      options: [
        'Architecture and mosaic art only',
        'Philosophy, medicine, astronomy, and mathematics',
        'Poetry and trade exclusively',
        'Agriculture and irrigation',
      ],
      correctIndex: 1,
      explanation: 'The text lists: "لدراسةِ الفلسفةِ والطّبِّ والفلكِ والرّياضيّاتِ."',
    },
    {
      id: 'q3',
      questionEn: 'Beyond translating old manuscripts, what else did the researchers contribute?',
      questionAr: 'إلى جانبِ نقلِ المخطوطاتِ القديمةِ، ماذا أضافَ الباحثونَ؟',
      options: [
        'Commentaries and new innovations (شروحًا وابتكاراتٍ جديدةً)',
        'Hospitality etiquette rules',
        'Commercial markets',
        'Musical compositions',
      ],
      correctIndex: 0,
      explanation: 'The passage notes: "وأضافوا إليْها شروحًا وابتكاراتٍ جديدةً أسهمتْ في تقدّمِ المعرفةِ الإنسانيّةِ."',
    },
  ],
  'int-art-of-hospitality': [
    {
      id: 'q1',
      questionEn: 'What does Arabic coffee symbolize according to the passage?',
      questionAr: 'إلى ماذا ترمزُ القهوةُ العربيّةُ حسبَ النّصِّ؟',
      options: [
        'Generosity and warm hospitality (الكرمِ وحسنِ الضّيافةِ)',
        'Speed and efficiency',
        'Academic scholarship',
        'Architectural balance',
      ],
      correctIndex: 0,
      explanation: 'The opening line states: "تعدُّ القهوةُ العربيّةُ رمزًا أصيلًا للكرمِ وحسنِ الضّيافةِ."',
    },
    {
      id: 'q2',
      questionEn: 'Which spices are boiled with the freshly ground coffee?',
      questionAr: 'ما التّوابلُ الّتي تُغلى معَ القهوةِ؟',
      options: [
        'Mint and cinnamon',
        'Cardamom and saffron (الهيلِ والزّعفرانِ)',
        'Honey and dates',
        'Cloves and ginger',
      ],
      correctIndex: 1,
      explanation: 'The host boils it "معَ الهيلِ والزّعفرانِ لتفوحَ رائحتُها الزّكيّةُ."',
    },
    {
      id: 'q3',
      questionEn: 'According to traditional etiquette, how much coffee does the host pour into the cup?',
      questionAr: 'كمْ يصبُّ المضيفُ في الفنجانِ وفقَ آدابِ تقديمِ القهوةِ؟',
      options: [
        'He fills the cup completely to the brim',
        'A small amount without filling it (مقدارًا قليلًا دونَ أنْ يملأَهُ)',
        'Half a cup with cold water',
        'Only after the guest leaves',
      ],
      correctIndex: 1,
      explanation: 'The text explains: "ويصبُّ مقدارًا قليلًا دونَ أنْ يملأَهُ."',
    },
  ],
  'adv-language-and-thought': [
    {
      id: 'q1',
      questionEn: 'How does the author describe language beyond simply transferring information?',
      questionAr: 'كيْفَ يصفُ النّصُّ اللّغةَ بعيدًا عنْ كونِها مجرّدَ أداةٍ لنقلِ المعلوماتِ؟',
      options: [
        'As a living vessel where concepts and philosophical visions take shape',
        'As a rigid mathematical formula',
        'As a temporary spoken habit',
        'As an architectural ornament',
      ],
      correctIndex: 0,
      explanation: 'The text states: "إنّما هيَ الوعاءُ الحيُّ الّذي تتشكّلُ فيهِ المفاهيمُ وتتبلورُ مِنْ خلالِهِ الرّؤى الفلسفيّةُ."',
    },
    {
      id: 'q2',
      questionEn: 'What distinct feature of Arabic enables wide semantic generation from a single lexical pattern?',
      questionAr: 'ما الخاصّيّةُ الّتي تتيحُ للعربيّةِ توليدَ معانٍ مترابطةٍ؟',
      options: [
        'Its capacity for morphological derivation (الاشتقاقِ والتّوليدِ الدّلاليِّ)',
        'Borrowing foreign alphabets',
        'Shortening every sentence to two words',
        'Eliminating all vowels',
      ],
      correctIndex: 0,
      explanation: 'The passage highlights "قدرتُها الفائقةُ على الاشتقاقِ والتّوليدِ الدّلاليِّ."',
    },
    {
      id: 'q3',
      questionEn: 'What does a contemplative reader perceive between the lines?',
      questionAr: 'ماذا يدركُ القارئُ المتأمّلُ بيْنَ السّطورِ؟',
      options: [
        'Hidden connotations and the harmony between form and meaning',
        'Only literal dictionary dates',
        'Everyday shopping lists',
        'Unrelated grammatical errors',
      ],
      correctIndex: 0,
      explanation: 'The final sentence says: "أنْ يستشرفَ الدّلالاتِ الخفيّةَ... وأنْ يدركَ التّناغمَ البديعَ بيْنَ المبنى والمعنى."',
    },
  ],
  'adv-andalusian-architecture': [
    {
      id: 'q1',
      questionEn: 'What silent dialogue appears in Andalusian architecture?',
      questionAr: 'ما الحوارُ الصّامتُ الّذي يتجلّى في العمارةِ الأندلسيّةِ؟',
      options: [
        'Between geometric solidity and delicate light filtering through arches',
        'Between heavy iron gates and loud markets',
        'Between modern skyscrapers and stone bridges',
        'Between wooden boats and river docks',
      ],
      correctIndex: 0,
      explanation: 'The text begins: "حوارٌ صامتٌ بيْنَ الصّلابةِ الهندسيّةِ ورقّةِ الضّوْءِ المتسلّلِ عبرَ الأقواسِ."',
    },
    {
      id: 'q2',
      questionEn: 'How did the classical architect view empty space (الفراغ)?',
      questionAr: 'كيْفَ نظرَ المعماريُّ القديمُ إلى الفراغِ؟',
      options: [
        'As wasted territory to fill with walls',
        'As an essential element weaving stillness and contemplation',
        'As a sign of incomplete construction',
        'As space solely for commercial stalls',
      ],
      correctIndex: 1,
      explanation: 'The passage notes: "بلْ هوَ عنصرٌ جوهريٌّ ينسجُ فيهِ السّكونُ والتّأمّلُ."',
    },
    {
      id: 'q3',
      questionEn: 'What combines in the courtyards of the Alhambra to ease the heat and bring serenity?',
      questionAr: 'ماذا يتكاملُ في أفنيةِ قصرِ الحمراءِ لتخفيفِ الحرِّ وبعثِ الطّمأنينةِ؟',
      options: [
        'The murmur of water and mathematical symmetry in mosaic work',
        'Electric lamps and glass windows',
        'Thick carpets and fireplaces',
        'Loud music and market bells',
      ],
      correctIndex: 0,
      explanation: 'The second paragraph describes "خريرُ الماءِ معَ التّناظرِ الرّياضيِّ في الفُسَيْفِسَاءِ."',
    },
  ],
};

const SAMPLE_LESSON_QUIZZES_ALT: Record<string, LessonQuizQuestion[]> = {
  'beg-morning-market': [
    {
      id: 'q-alt-1',
      questionEn: 'At what time of day does Kareem head to the old market?',
      questionAr: 'في أيِّ وقتٍ يتوجّهُ كريمٌ إلى السّوقِ القديمِ؟',
      options: [
        'Late at night',
        'In the morning (في الصّباحِ)',
        'At noon',
        'During sunset',
      ],
      correctIndex: 1,
      explanation: 'The title and opening paragraph describe Kareem going out in the morning.',
    },
    {
      id: 'q-alt-2',
      questionEn: 'Which shop does Kareem stop in front of to ask about apples and dates?',
      questionAr: 'أمامَ أيِّ دكّانٍ يقفُ كريمٌ للسّؤالِ عنِ التّفّاحِ والتّمرِ؟',
      options: [
        'The fruit stall (دكّانِ الفواكهِ)',
        'The spice stall',
        'The bookshop',
        'The tailor shop',
      ],
      correctIndex: 0,
      explanation: 'The text mentions he stands in front of دكّانِ الفواكهِ.',
    },
    {
      id: 'q-alt-3',
      questionEn: 'How does Kareem feel when returning home at the end of the passage?',
      questionAr: 'كيْفَ يشعرُ كريمٌ عندَما يعودُ إلى المنزلِ؟',
      options: [
        'Tired and upset',
        'Busy and hurried',
        'Happy / pleased (مسرورًا)',
        'Worried about the rain',
      ],
      correctIndex: 2,
      explanation: 'The closing line reads: "ثمَّ يعودُ إلى المنزلِ مسرورًا."',
    },
  ],
  'beg-family-garden': [
    {
      id: 'q-alt-1',
      questionEn: 'How often does Salma’s family gather in the garden?',
      questionAr: 'متى تجتمعُ أسرةُ سلمى في الحديقةِ؟',
      options: [
        'Every evening (في كلِّ مساءٍ)',
        'Once a year',
        'Only on winter mornings',
        'At midnight',
      ],
      correctIndex: 0,
      explanation: 'The passage notes they sit there every evening (في كلِّ مساءٍ).',
    },
    {
      id: 'q-alt-2',
      questionEn: 'What furniture does Tariq sit on while reading his book?',
      questionAr: 'على ماذا يجلسُ طارقٌ بيْنما يقرأُ كتابَهُ؟',
      options: [
        'A stone step',
        'A wooden bench (المقعدِ الخشبيِّ)',
        'A woven rug',
        'A metal chair',
      ],
      correctIndex: 1,
      explanation: 'Tariq reads "على المقعدِ الخشبيِّ" (on the wooden bench).',
    },
    {
      id: 'q-alt-3',
      questionEn: 'Which aromatic ingredient does the mother use in the tea?',
      questionAr: 'ما الإضافةُ الطّازجةُ في الشّايِ الّذي تحضّرُهُ الأمُّ؟',
      options: [
        'Mint (النّعناعِ الطّازجِ)',
        'Cardamom pods',
        'Lemon peel',
        'Rose water',
      ],
      correctIndex: 0,
      explanation: 'The passage states she prepares "الشّايَ بالنّعناعِ الطّازجِ."',
    },
  ],
  'int-house-of-wisdom': [
    {
      id: 'q-alt-1',
      questionEn: 'In which city was the House of Wisdom located?',
      questionAr: 'في أيِّ مدينةٍ أُنشئَ بيْتُ الحكمةِ؟',
      options: [
        'Baghdad (بغدادَ)',
        'Cordoba',
        'Cairo',
        'Damascus',
      ],
      correctIndex: 0,
      explanation: 'The passage centers on the House of Wisdom in Baghdad.',
    },
    {
      id: 'q-alt-2',
      questionEn: 'What role did the scholars perform regarding ancient manuscripts?',
      questionAr: 'ما الدّوْرُ الّذي قامَ بهِ العلماءُ تجاهَ المخطوطاتِ القديمةِ؟',
      options: [
        'They hid them away',
        'They translated them and added commentaries and innovations',
        'They sold them to travelers',
        'They burned outdated scrolls',
      ],
      correctIndex: 1,
      explanation: 'They translated manuscripts and added commentaries and new innovations.',
    },
    {
      id: 'q-alt-3',
      questionEn: 'What broader impact did these research efforts achieve?',
      questionAr: 'ما الأثرُ العامُّ الّذي أسهمتْ فيهِ جهودُ الباحثينَ؟',
      options: [
        'The advancement of human knowledge (تقدّمِ المعرفةِ الإنسانيّةِ)',
        'The invention of modern railways',
        'Sea navigation around the Atlantic',
        'Agricultural irrigation taxes',
      ],
      correctIndex: 0,
      explanation: 'The text concludes that their work contributed to "تقدّمِ المعرفةِ الإنسانيّةِ."',
    },
  ],
  'int-art-of-hospitality': [
    {
      id: 'q-alt-1',
      questionEn: 'When are the cardamom and saffron added in the preparation process?',
      questionAr: 'معَ ماذا تُغلى حبوبُ القهوةِ المطحونةُ؟',
      options: [
        'With cardamom and saffron (الهيلِ والزّعفرانِ)',
        'With cold milk',
        'With crushed ice',
        'With olive oil',
      ],
      correctIndex: 0,
      explanation: 'Freshly ground coffee is boiled with cardamom and saffron for aroma.',
    },
    {
      id: 'q-alt-2',
      questionEn: 'Why does the host avoid filling the guest’s cup completely?',
      questionAr: 'على ماذا يدلُّ أسلوبُ صبِّ القهوةِ بكمّيّةٍ قليلةٍ؟',
      options: [
        'To preserve traditional etiquette and allow warm refills',
        'Because the pot is empty',
        'To signal the guest to depart immediately',
        'To keep the coffee cold',
      ],
      correctIndex: 0,
      explanation: 'Pouring a small amount at a time reflects classical Arabic hospitality etiquette.',
    },
    {
      id: 'q-alt-3',
      questionEn: 'Which quality besides generosity is symbolized by Arabic coffee in the opening?',
      questionAr: 'ما الصّفةُ المقترنةُ بالكرمِ في بدايةِ النّصِّ؟',
      options: [
        'Warm hospitality (حسنِ الضّيافةِ)',
        'Quiet isolation',
        'Military courage',
        'Fast commerce',
      ],
      correctIndex: 0,
      explanation: 'The passage pairs الكرمِ (generosity) with حسنِ الضّيافةِ (warm hospitality).',
    },
  ],
  'adv-language-and-thought': [
    {
      id: 'q-alt-1',
      questionEn: 'What contrast does the author draw regarding the nature of language?',
      questionAr: 'ما المقارنةُ الّتي يطرحُها الكاتبُ حولَ طبيعةِ اللّغةِ؟',
      options: [
        'Not merely a tool for data transfer, but a living vessel of concepts',
        'A replacement for visual painting',
        'An obstacle to scientific inquiry',
        'A fixed set of numbers',
      ],
      correctIndex: 0,
      explanation: 'Language is described as a living vessel (الوعاءُ الحيُّ) shaping thought.',
    },
    {
      id: 'q-alt-2',
      questionEn: 'What does a contemplative reader discover between the lines besides hidden connotations?',
      questionAr: 'ما التّناغمُ الّذي يدركُهُ القارئُ المتأمّلُ في ختامِ النّصِّ؟',
      options: [
        'Harmony between linguistic form and meaning (التّناغمَ بيْنَ المبنى والمعنى)',
        'Translation speeds between dialects',
        'Ancient trade itineraries',
        'Simple vocabulary drills',
      ],
      correctIndex: 0,
      explanation: 'The text highlights "التّناغمَ البديعَ بيْنَ المبنى والمعنى."',
    },
    {
      id: 'q-alt-3',
      questionEn: 'Through what medium do philosophical visions crystallize according to the essay?',
      questionAr: 'مِنْ خلالِ ماذا تتبلورُ الرّؤى الفلسفيّةُ بحسْبِ المقالِ؟',
      options: [
        'Through living language (مِنْ خلالِ اللّغةِ)',
        'Through silent statues alone',
        'Through weather changes',
        'Through seasonal trade',
      ],
      correctIndex: 0,
      explanation: 'The text writes: "تتبلورُ مِنْ خلالِهِ الرّؤى الفلسفيّةُ."',
    },
  ],
  'adv-andalusian-architecture': [
    {
      id: 'q-alt-1',
      questionEn: 'Which architectural elements filter light in the opening description?',
      questionAr: 'عبرَ أيِّ عنصرٍ معماريٍّ يتسلّلُ الضّوْءُ في النّصِّ؟',
      options: [
        'Through arches (عبرَ الأقواسِ)',
        'Through iron chimneys',
        'Through glass domes',
        'Through underground tunnels',
      ],
      correctIndex: 0,
      explanation: 'Light gently filters "عبرَ الأقواسِ" (through the arches).',
    },
    {
      id: 'q-alt-2',
      questionEn: 'Which famous palace’s courtyards are highlighted in the second paragraph?',
      questionAr: 'ما القصرُ المذكورُ في الفقرةِ الثّانيةِ؟',
      options: [
        'The Alhambra (قصرِ الحمراءِ)',
        'The Citadel of Aleppo',
        'Topkapi Palace',
        'Palace of Versailles',
      ],
      correctIndex: 0,
      explanation: 'The second paragraph refers explicitly to the courtyards of قصرِ الحمراءِ.',
    },
    {
      id: 'q-alt-3',
      questionEn: 'What atmosphere do water and symmetry bring to the courtyards?',
      questionAr: 'ما الشّعورُ الّذي يبعثُهُ تكاملُ الماءِ والفُسيفساءِ؟',
      options: [
        'Coolness and serenity / tranquility (الطّمأنينةِ)',
        'Noisy urgency',
        'Harsh winter chill',
        'Commercial competition',
      ],
      correctIndex: 0,
      explanation: 'Together they ease the heat and instill الطّمأنينةُ (serenity).',
    },
  ],
};

function normalizeQuestionFingerprint(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildDynamicPassageCandidates(
  textAr: string,
  titleEn: string,
  attemptNumber: number
): LessonQuizQuestion[] {
  const sentences = textAr
    .split(/[.؟!؛\n]+/)
    .map((s) => applySmartPartialTashkeel(s.trim()))
    .filter((s) => s.length > 10);

  const safeSentences =
    sentences.length > 0 ? sentences : [applySmartPartialTashkeel(textAr.slice(0, 80) || 'النّصّ العربيّ')];

  const allWords = Array.from(
    new Set(
      safeSentences
        .join(' ')
        .split(/\s+/)
        .map((w) => w.replace(/^[«»"'(]+|[«»"')،؟.!؛]+$/g, '').trim())
        .filter((w) => w.length >= 3 && /[\u0600-\u06FF]/.test(w))
    )
  );

  const distractorSentences = [
    'يتحدّثُ النّصُّ عنْ رحلةٍ فضائيّةٍ إلى كوكبِ المشتري.',
    'يصفُ النّصُّ قواعدَ لعبةِ الشّطرنجِ في القرونِ الوسطى.',
    'يتناولُ النّصُّ أسعارَ العملاتِ في البورصةِ العالميّةِ.',
    'يشرحُ الكاتبُ كيفيّةَ إصلاحِ محرّكاتِ الطّائراتِ النّفّاثةِ.',
    'يركّزُ الدّرسُ على مسابقاتِ التّزلّجِ على الجليدِ في القطبِ الشّماليِّ.',
    'يناقشُ المقطعُ تربيةَ البطاريقِ في المزارعِ الصّحراويّةِ.',
  ];

  const distractorWords = [
    'الصّاروخُ',
    'المحيطُ الأطلسيُّ',
    'المختبرُ النّوويُّ',
    'الدّيناصورُ',
    'الغوّاصةُ',
    'البركانُ الجليديُّ',
  ];

  const candidates: LessonQuizQuestion[] = [];

  safeSentences.forEach((sentence, sIdx) => {
    const snippet = sentence.slice(0, 78) + (sentence.length > 78 ? '...' : '');
    const dOffset = (sIdx + attemptNumber) % distractorSentences.length;
    const d1 = distractorSentences[dOffset];
    const d2 = distractorSentences[(dOffset + 1) % distractorSentences.length];
    const d3 = distractorSentences[(dOffset + 2) % distractorSentences.length];
    const correctPos = (sIdx + attemptNumber) % 4;
    const opts = [d1, d2, d3];
    opts.splice(correctPos, 0, snippet);

    candidates.push({
      id: `dyn-s-${attemptNumber}-${sIdx + 1}`,
      questionEn:
        sIdx === 0
          ? `Which statement directly appears near the start of "${titleEn}"?`
          : `Which statement accurately belongs to sentence #${sIdx + 1} of "${titleEn}"?`,
      questionAr:
        sIdx === 0
          ? 'أيُّ عبارةٍ وردتْ في بدايةِ النّصِّ الّذي قرأتَهُ؟'
          : `أيُّ جملةٍ تنتمي إلى الجملةِ رقم ${sIdx + 1} في النّصِّ؟`,
      options: opts,
      correctIndex: correctPos,
      explanation: `Taken directly from sentence ${sIdx + 1} of "${titleEn}".`,
    });
  });

  allWords.slice(0, 6).forEach((word, wIdx) => {
    const wOffset = (wIdx + attemptNumber) % distractorWords.length;
    const d1 = distractorWords[wOffset];
    const d2 = distractorWords[(wOffset + 1) % distractorWords.length];
    const d3 = distractorWords[(wOffset + 2) % distractorWords.length];
    const correctPos = (wIdx + attemptNumber + 1) % 4;
    const opts = [d1, d2, d3];
    opts.splice(correctPos, 0, word);

    candidates.push({
      id: `dyn-w-${attemptNumber}-${wIdx + 1}`,
      questionEn: `Which Arabic vocabulary word (check #${wIdx + 1}) actually appears in "${titleEn}"?`,
      questionAr: `أيُّ مفردةٍ عربيّةٍ وردتْ بالفعلِ في هذا الدّرسِ (اختبار رقم ${wIdx + 1})؟`,
      options: opts,
      correctIndex: correctPos,
      explanation: `The Arabic word "${word}" appears in the passage.`,
    });
  });

  // Final guaranteed extra comprehension-style variation if passage is very short
  const lastSentence = safeSentences[safeSentences.length - 1];
  const closingSnippet =
    lastSentence.slice(0, 78) + (lastSentence.length > 78 ? '...' : '');
  candidates.push({
    id: `dyn-close-${attemptNumber}`,
    questionEn: `Which line closes or concludes the passage "${titleEn}"?`,
    questionAr: 'أيُّ عبارةٍ وردتْ في نهايةِ هذا المقطعِ؟',
    options: [
      distractorSentences[0],
      closingSnippet,
      distractorSentences[3],
      distractorSentences[4],
    ],
    correctIndex: 1,
    explanation: 'This line concludes the passage you read.',
  });

  return candidates;
}

export function generateFallbackLessonQuiz(
  lessonId: string | undefined,
  textAr: string,
  titleEn: string,
  options?: {
    attemptNumber?: number;
    previousQuestions?: string[];
  }
): LessonQuizQuestion[] {
  const attemptNumber = Math.max(1, options?.attemptNumber ?? 1);
  const seenSet = new Set(
    (options?.previousQuestions || [])
      .map((q) => normalizeQuestionFingerprint(q))
      .filter(Boolean)
  );

  const curatedPrimary = lessonId && SAMPLE_LESSON_QUIZZES[lessonId] ? SAMPLE_LESSON_QUIZZES[lessonId] : [];
  const curatedAlt = lessonId && SAMPLE_LESSON_QUIZZES_ALT[lessonId] ? SAMPLE_LESSON_QUIZZES_ALT[lessonId] : [];
  const dynamicPool = buildDynamicPassageCandidates(textAr, titleEn, attemptNumber);

  // Order pools based on attempt number so attempt 1 uses primary, attempt 2 prefers alt, attempt 3+ explores dynamic passage checks
  const orderedPool =
    attemptNumber === 1
      ? [...curatedPrimary, ...curatedAlt, ...dynamicPool]
      : attemptNumber === 2
        ? [...curatedAlt, ...dynamicPool, ...curatedPrimary]
        : [...dynamicPool, ...curatedAlt, ...curatedPrimary];

  const freshCandidates = orderedPool.filter((q) => {
    const enFp = normalizeQuestionFingerprint(q.questionEn);
    const arFp = normalizeQuestionFingerprint(q.questionAr);
    return !seenSet.has(enFp) && !seenSet.has(arFp);
  });

  const poolToPick = freshCandidates.length >= 3 ? freshCandidates : orderedPool;
  const startOffset =
    freshCandidates.length >= 3
      ? 0
      : ((attemptNumber - 1) * 3) % Math.max(1, poolToPick.length);

  const selected: LessonQuizQuestion[] = [];
  for (let i = 0; i < poolToPick.length && selected.length < 3; i += 1) {
    const item = poolToPick[(startOffset + i) % poolToPick.length];
    selected.push({
      ...item,
      id: `${item.id}-att${attemptNumber}-${selected.length + 1}`,
      questionAr: applySmartPartialTashkeel(item.questionAr),
    });
  }

  return selected;
}
