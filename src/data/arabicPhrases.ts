import type { DetectedArabicPhrase, PhraseCategory, ProficiencyLevel, WordAnalysis } from '../types/arabic.ts';
import {
  applySmartPartialTashkeel,
  normalizeArabicWord,
  stripFinalIrabForSpeech,
  stripTashkeel,
} from '../utils/arabic.ts';

export interface CuratedPhraseSeed {
  phraseAr: string;
  diacritizedAr: string;
  category: PhraseCategory;
  transliteration: string;
  meaningEn: string;
  simpleArabicMeaning: string;
  exampleAr: string;
  exampleEn: string;
}

export function getPhraseCategoryMeta(category: PhraseCategory): {
  category: PhraseCategory;
  labelAr: string;
  labelEn: string;
  partOfSpeech: string;
} {
  if (category === 'idiom') {
    return {
      category: 'idiom',
      labelAr: 'تعبير اصطلاحي',
      labelEn: 'Idiom',
      partOfSpeech: 'Idiom',
    };
  }
  if (category === 'connector') {
    return {
      category: 'connector',
      labelAr: 'أداة ربط',
      labelEn: 'Connector',
      partOfSpeech: 'Connector',
    };
  }
  return {
    category: 'collocation',
    labelAr: 'تركيب شائع',
    labelEn: 'Phrase',
    partOfSpeech: 'Phrase',
  };
}

export const CURATED_ARABIC_PHRASES: CuratedPhraseSeed[] = [
  // Cohesive Connectors & Discourse Markers (أدوات الربط)
  {
    phraseAr: 'بغض النظر عن',
    diacritizedAr: 'بِغَضِّ النَّظَرِ عَنْ',
    category: 'connector',
    transliteration: 'bi-ghaḍḍi n-naẓari ʿan',
    meaningEn: 'regardless of; irrespective of',
    simpleArabicMeaning: 'دُونَ الأَخْذِ بِالحُسْبَانِ أَوِ الاهْتِمَامِ بِالتَّفْصِيلِ',
    exampleAr: 'يَسْتَمِرُّ النَّجَاحُ بِغَضِّ النَّظَرِ عَنِ الصُّعُوبَاتِ.',
    exampleEn: 'Success continues regardless of the difficulties.',
  },
  {
    phraseAr: 'وفوق ذلك',
    diacritizedAr: 'وَفَوْقَ ذَلِكَ',
    category: 'connector',
    transliteration: 'wa-fawqa dhālika',
    meaningEn: 'moreover; furthermore; on top of that',
    simpleArabicMeaning: 'وَإِضَافَةً إِلَى مَا سَبَقَ ذِكْرُهُ',
    exampleAr: 'أَتْقَنَ القِرَاءَةَ، وَفَوْقَ ذَلِكَ صَارَ يَكْتُبُ بِطَلَاقَةٍ.',
    exampleEn: 'He mastered reading, and moreover he began writing fluently.',
  },
  {
    phraseAr: 'فوق ذلك',
    diacritizedAr: 'فَوْقَ ذَلِكَ',
    category: 'connector',
    transliteration: 'fawqa dhālika',
    meaningEn: 'furthermore; beyond that; in addition',
    simpleArabicMeaning: 'بِالإِضَافَةِ إِلَى ذَلِكَ الأَمْرِ',
    exampleAr: 'النَّصُّ وَاضِحٌ، وَفَوْقَ ذَلِكَ أُسْلُوبُهُ جَذَّابٌ.',
    exampleEn: 'The text is clear, and beyond that its style is engaging.',
  },
  {
    phraseAr: 'علاوة على ذلك',
    diacritizedAr: 'عِلَاوَةً عَلَى ذَلِكَ',
    category: 'connector',
    transliteration: 'ʿilāwatan ʿalā dhālika',
    meaningEn: 'in addition to that; furthermore',
    simpleArabicMeaning: 'زِيَادَةً عَلَى مَا تَقَدَّمَ وَإِضَافَةً إِلَيْهِ',
    exampleAr: 'عِلَاوَةً عَلَى ذَلِكَ، يُسَاعِدُ التَّلْخِيصُ عَلَى تَثْبِيتِ الفَهْمِ.',
    exampleEn: 'In addition to that, summarizing helps reinforce comprehension.',
  },
  {
    phraseAr: 'على الرغم من',
    diacritizedAr: 'عَلَى الرَّغْمِ مِنْ',
    category: 'connector',
    transliteration: 'ʿalā r-raghmi min',
    meaningEn: 'despite; in spite of; although',
    simpleArabicMeaning: 'مَعَ وُجُودِ عَائِقٍ أَوْ أَمْرٍ مُخَالِفٍ',
    exampleAr: 'وَاصَلَ التَّعَلُّمَ عَلَى الرَّغْمِ مِنَ انْشِغَالِهِ.',
    exampleEn: 'He continued learning despite being busy.',
  },
  {
    phraseAr: 'مع أن',
    diacritizedAr: 'مَعَ أَنَّ',
    category: 'connector',
    transliteration: 'maʿa anna',
    meaningEn: 'even though; although; albeit',
    simpleArabicMeaning: 'بِالرَّغْمِ مِنْ أَنَّ',
    exampleAr: 'فَهِمَ الفِكْرَةَ الرَّئِيسَةَ مَعَ أَنَّ النَّصَّ طَوِيلٌ.',
    exampleEn: 'He understood the main idea even though the passage is long.',
  },
  {
    phraseAr: 'مع ذلك',
    diacritizedAr: 'مَعَ ذَلِكَ',
    category: 'connector',
    transliteration: 'maʿa dhālika',
    meaningEn: 'nevertheless; however; even so',
    simpleArabicMeaning: 'وَلكِنْ بِالرَّغْمِ مِمَّا سَبَقَ',
    exampleAr: 'كَانَ الوَقْتُ قَصِيرًا، وَمَعَ ذَلِكَ أَنْجَزْنَا المَهَمَّةَ.',
    exampleEn: 'Time was short; nevertheless, we completed the task.',
  },
  {
    phraseAr: 'من ناحية أخرى',
    diacritizedAr: 'مِنْ نَاحِيَةٍ أُخْرَى',
    category: 'connector',
    transliteration: 'min nāḥiyatin ukhrā',
    meaningEn: 'on the other hand',
    simpleArabicMeaning: 'مِنْ جِهَةٍ مُقَابِلَةٍ أَوْ زَاوِيَةٍ أُخْرَى',
    exampleAr: 'مِنْ نَاحِيَةٍ أُخْرَى، تَمْنَحُ القِرَاءَةُ الهُدُوءَ وَالتَّرْكِيزَ.',
    exampleEn: 'On the other hand, reading grants calm and focus.',
  },
  {
    phraseAr: 'من جهة أخرى',
    diacritizedAr: 'مِنْ جِهَةٍ أُخْرَى',
    category: 'connector',
    transliteration: 'min jihatin ukhrā',
    meaningEn: 'on the other hand; from another perspective',
    simpleArabicMeaning: 'بِالنَّظَرِ إِلَى جَانِبٍ آخَرَ مِنَ المَوْضُوعِ',
    exampleAr: 'مِنْ جِهَةٍ أُخْرَى، يَحْتَاجُ الطَّالِبُ إِلَى التَّطْبِيقِ العَمَلِيِّ.',
    exampleEn: 'On the other hand, the student needs practical application.',
  },
  {
    phraseAr: 'فضلا عن',
    diacritizedAr: 'فَضْلًا عَنْ',
    category: 'connector',
    transliteration: 'faḍlan ʿan',
    meaningEn: 'let alone; aside from; in addition to',
    simpleArabicMeaning: 'إِضَافَةً إِلَى وَزِيَادَةً عَلَى',
    exampleAr: 'يُتْقِنُ العَرَبِيَّةَ، فَضْلًا عَنْ مَهَارَتِهِ فِي الخَطِّ.',
    exampleEn: 'He commands Arabic well, in addition to his skill in calligraphy.',
  },
  {
    phraseAr: 'لا سيما',
    diacritizedAr: 'لَا سِيَّمَا',
    category: 'connector',
    transliteration: 'lā siyyamā',
    meaningEn: 'especially; particularly',
    simpleArabicMeaning: 'خَاصَّةً وَعَلَى وَجْهِ التَّحْدِيدِ',
    exampleAr: 'تُثْرِي المُطَالَعَةُ المَعْرِفَةَ، لَا سِيَّمَا فِي الأَدَبِ وَالتَّارِيخِ.',
    exampleEn: 'Reading enriches knowledge, especially in literature and history.',
  },
  {
    phraseAr: 'في نهاية المطاف',
    diacritizedAr: 'فِي نِهَايَةِ المَطَافِ',
    category: 'connector',
    transliteration: 'fī nihāyati l-maṭāf',
    meaningEn: 'ultimately; in the end; at the end of the day',
    simpleArabicMeaning: 'فِي خِتَامِ الأَمْرِ وَنَتِيجَتِهِ النِّهَائِيَّةِ',
    exampleAr: 'فِي نِهَايَةِ المَطَافِ، تُثْمِرُ المُثَابَرَةُ نَجَاحًا حَقِيقِيًّا.',
    exampleEn: 'In the end, perseverance yields real success.',
  },
  {
    phraseAr: 'إلى حد ما',
    diacritizedAr: 'إِلَى حَدٍّ مَا',
    category: 'connector',
    transliteration: 'ilā ḥaddin mā',
    meaningEn: 'to some extent; somewhat',
    simpleArabicMeaning: 'بِدرَجَةٍ مُعَيَّنَةٍ وَلَيْسَ بِالكَامِلِ',
    exampleAr: 'تَتَشَابَهُ اللُّغَاتُ السَّامِيَّةُ إِلَى حَدٍّ مَا فِي الجُذُورِ.',
    exampleEn: 'Semitic languages resemble one another to some extent in roots.',
  },
  {
    phraseAr: 'في واقع الأمر',
    diacritizedAr: 'فِي وَاقِعِ الأَمْرِ',
    category: 'connector',
    transliteration: 'fī wāqiʿi l-amr',
    meaningEn: 'in reality; as a matter of fact; actually',
    simpleArabicMeaning: 'فِي الحَقِيقَةِ وَعَلَى أَرْضِ الوَاقِعِ',
    exampleAr: 'فِي وَاقِعِ الأَمْرِ، التَّكْرَارُ المُنَظَّمُ أَسْرَعُ طَرِيقٍ لِلْحِفْظِ.',
    exampleEn: 'As a matter of fact, spaced repetition is the fastest path to retention.',
  },
  {
    phraseAr: 'بشكل عام',
    diacritizedAr: 'بِشَكْلٍ عَامٍّ',
    category: 'connector',
    transliteration: 'bi-shaklin ʿāmm',
    meaningEn: 'in general; generally speaking',
    simpleArabicMeaning: 'عُمُومًا دُونَ الدُّخُولِ فِي التَّفَاصِيلِ',
    exampleAr: 'بِشَكْلٍ عَامٍّ، يَسْهُلُ فَهْمُ الجُمْلَةِ إِذَا عَرَفْنَا السِّيَاقَ.',
    exampleEn: 'Generally speaking, a sentence is easy to understand once we know the context.',
  },
  {
    phraseAr: 'على سبيل المثال',
    diacritizedAr: 'عَلَى سَبِيلِ المِثَالِ',
    category: 'connector',
    transliteration: 'ʿalā sabīli l-mithāl',
    meaningEn: 'for example; for instance',
    simpleArabicMeaning: 'نَمُوذَجًا للتَّوْضِيحِ وَالشَّرْحِ',
    exampleAr: 'تَكْثُرُ التَّعَابِيرُ الجَمِيلَةُ، عَلَى سَبِيلِ المِثَالِ: يُثْلِجُ الصَّدْرَ.',
    exampleEn: 'Beautiful expressions abound; for example: "it warms the heart."',
  },
  {
    phraseAr: 'بالإضافة إلى',
    diacritizedAr: 'بِالإِضَافَةِ إِلَى',
    category: 'connector',
    transliteration: 'bi-l-iḍāfati ilā',
    meaningEn: 'in addition to; besides',
    simpleArabicMeaning: 'مَعَ وَزِيَادَةً عَلَى',
    exampleAr: 'تَعَلَّمَ المُفْرَدَاتِ بِالإِضَافَةِ إِلَى تَدْرِيبَاتِ الِاسْتِمَاعِ.',
    exampleEn: 'He learned vocabulary in addition to listening exercises.',
  },
  {
    phraseAr: 'من خلال',
    diacritizedAr: 'مِنْ خِلَالِ',
    category: 'connector',
    transliteration: 'min khilāli',
    meaningEn: 'through; by means of; via',
    simpleArabicMeaning: 'عَبْرَ أَوْ بِوَاسِطَةِ',
    exampleAr: 'نَفْهَمُ الثَّقَافَةَ مِنْ خِلَالِ قِرَاءَةِ نُصُوصِهَا الأَصِيلَةِ.',
    exampleEn: 'We understand culture through reading its authentic texts.',
  },
  {
    phraseAr: 'في ظل',
    diacritizedAr: 'فِي ظِلِّ',
    category: 'connector',
    transliteration: 'fī ẓilli',
    meaningEn: 'in light of; amid; under the conditions of',
    simpleArabicMeaning: 'فِي أَثْنَاءِ وَظُرُوفِ',
    exampleAr: 'تَطَوَّرَ التَّعْلِيمُ فِي ظِلِّ الأَدَوَاتِ الرَّقْمِيَّةِ الحَدِيثَةِ.',
    exampleEn: 'Education evolved in light of modern digital tools.',
  },
  {
    phraseAr: 'على مدى',
    diacritizedAr: 'عَلَى مَدَى',
    category: 'connector',
    transliteration: 'ʿalā madā',
    meaningEn: 'over the course of; across; throughout',
    simpleArabicMeaning: 'طَوَالَ فَتْرَةٍ أَوْ مَسَافَةٍ مُعَيَّنَةٍ',
    exampleAr: 'ازْدَهَرَتِ المَكْتَبَاتُ عَلَى مَدَى قُرُونٍ عَدِيدَةٍ.',
    exampleEn: 'Libraries flourished over the course of many centuries.',
  },
  {
    phraseAr: 'في حين أن',
    diacritizedAr: 'فِي حِينِ أَنَّ',
    category: 'connector',
    transliteration: 'fī ḥīni anna',
    meaningEn: 'whereas; while',
    simpleArabicMeaning: 'بَيْنَمَا فِي الوَقْتِ الَّذِي',
    exampleAr: 'يُفَضِّلُ البَعْضُ السَّرْدَ، فِي حِينِ أَنَّ آخَرِينَ يَمِيلُونَ لِلشِّعْرِ.',
    exampleEn: 'Some prefer prose, whereas others incline toward poetry.',
  },
  {
    phraseAr: 'بما في ذلك',
    diacritizedAr: 'بِمَا فِي ذَلِكَ',
    category: 'connector',
    transliteration: 'bi-mā fī dhālika',
    meaningEn: 'including; such as',
    simpleArabicMeaning: 'شَامِلًا ذَلِكَ الأَمْرَ أَيْضًا',
    exampleAr: 'قَرَأَ النُّصُوصَ كُلَّهَا، بِمَا فِي ذَلِكَ المَقَالَاتُ الأَدَبِيَّةُ.',
    exampleEn: 'He read all the passages, including the literary essays.',
  },
  {
    phraseAr: 'على الإطلاق',
    diacritizedAr: 'عَلَى الإِطْلَاقِ',
    category: 'connector',
    transliteration: 'ʿalā l-iṭlāq',
    meaningEn: 'at all; whatsoever; by far',
    simpleArabicMeaning: 'نِهَائِيًّا أَوْ دُونَ أَيِّ اسْتِثْنَاءٍ',
    exampleAr: 'لَمْ يَكُنِ الِاخْتِبَارُ صَعْبًا عَلَى الإِطْلَاقِ.',
    exampleEn: 'The exam was not difficult at all.',
  },

  // Arabic Idioms & Figurative Expressions (تعبيرات اصطلاحية)
  {
    phraseAr: 'يثلج الصدر',
    diacritizedAr: 'يُثْلِجُ الصَّدْرَ',
    category: 'idiom',
    transliteration: 'yuthliju ṣ-ṣadr',
    meaningEn: 'to warm the heart; to bring deep comfort and joy',
    simpleArabicMeaning: 'يَبْعَثُ الفَرَحَ وَالطُّمَأْنِينَةَ فِي النَّفْسِ',
    exampleAr: 'رُؤْيَةُ تَقَدُّمِ الطُّلَّابِ أَمْرٌ يُثْلِجُ الصَّدْرَ.',
    exampleEn: 'Seeing the students progress truly warms the heart.',
  },
  {
    phraseAr: 'لفت الأنظار',
    diacritizedAr: 'لَفَتَ الأَنْظَارَ',
    category: 'idiom',
    transliteration: 'lafata l-anẓār',
    meaningEn: 'to attract attention; to catch the eye',
    simpleArabicMeaning: 'جَذَبَ انْتِبَاهَ النَّاسِ وَاهْتِمَامَهُمْ',
    exampleAr: 'لَفَتَ الأَنْظَارَ أُسْلُوبُ الكَاتِبِ البَلِيغُ فِي القِصَّةِ.',
    exampleEn: 'The writer’s eloquent style in the story caught everyone’s attention.',
  },
  {
    phraseAr: 'يلفت الأنظار',
    diacritizedAr: 'يَلْفِتُ الأَنْظَارَ',
    category: 'idiom',
    transliteration: 'yalfitu l-anẓār',
    meaningEn: 'attracts attention; stands out remarkably',
    simpleArabicMeaning: 'يَجْذِبُ الانْتِبَاهَ بِوُضُوحٍ وَتَمَيُّزٍ',
    exampleAr: 'هَذَا المَشْرُوعُ يَلْفِتُ الأَنْظَارَ بِفِكْرَتِهِ الأَصِيلَةِ.',
    exampleEn: 'This project attracts attention with its original idea.',
  },
  {
    phraseAr: 'فتح آفاقا',
    diacritizedAr: 'فَتَحَ آفَاقًا',
    category: 'idiom',
    transliteration: 'fataḥa āfāqan',
    meaningEn: 'to open new horizons; to unlock broad opportunities',
    simpleArabicMeaning: 'أَتَاحَ فُرَصًا وَمَجَالَاتٍ وَاسِعَةً جَدِيدَةً',
    exampleAr: 'فَتَحَ تَعَلُّمُ اللُّغَاتِ آفَاقًا جَدِيدَةً لِلْبَحْثِ وَالعَمَلِ.',
    exampleEn: 'Learning languages opened new horizons for research and work.',
  },
  {
    phraseAr: 'على قدم وساق',
    diacritizedAr: 'عَلَى قَدَمٍ وَسَاقٍ',
    category: 'idiom',
    transliteration: 'ʿalā qadamin wa-sāq',
    meaningEn: 'in full swing; moving briskly and energetically',
    simpleArabicMeaning: 'بِنَشَاطٍ كَبِيرٍ وَسُرْعَةٍ وَاسْتِمْرَارٍ',
    exampleAr: 'تَجْرِي التَّحْضِيرَاتُ لِلْمُؤْتَمَرِ عَلَى قَدَمٍ وَسَاقٍ.',
    exampleEn: 'Preparations for the conference are in full swing.',
  },
  {
    phraseAr: 'يأخذ بالألباب',
    diacritizedAr: 'يَأْخُذُ بِالأَلْبَابِ',
    category: 'idiom',
    transliteration: 'yaʾkhudhu bi-l-albāb',
    meaningEn: 'captivating; enchanting; breathtaking to the mind',
    simpleArabicMeaning: 'يَسْحَرُ العُقُولَ وَيُثِيرُ الإِعْجَابَ الشَّدِيدَ',
    exampleAr: 'جَمَالُ الزَّخْرَفَةِ الأَنْدَلُسِيَّةِ يَأْخُذُ بِالأَلْبَابِ.',
    exampleEn: 'The beauty of Andalusian ornamentation is truly captivating.',
  },
  {
    phraseAr: 'أثمرت الجهود',
    diacritizedAr: 'أَثْمَرَتِ الجُهُودُ',
    category: 'idiom',
    transliteration: 'athmarati l-juhūd',
    meaningEn: 'the efforts bore fruit; hard work paid off',
    simpleArabicMeaning: 'أَعْطَى العَمَلُ الجَادُّ نَتَائِجَ طَيِّبَةً وَنَاجِحَةً',
    exampleAr: 'أَثْمَرَتِ الجُهُودُ نَجَاحًا بَاهِرًا فِي نِهَايَةِ الفَصْلِ.',
    exampleEn: 'The efforts bore fruit in brilliant success at the end of the term.',
  },
  {
    phraseAr: 'رفع الرأس',
    diacritizedAr: 'رَفَعَ الرَّأْسَ',
    category: 'idiom',
    transliteration: 'rafaʿa r-raʾs',
    meaningEn: 'to bring pride and honor; to hold one’s head high',
    simpleArabicMeaning: 'جَلَبَ الفَخْرَ وَالشَّرَفَ وَالِاعْتِزَازَ',
    exampleAr: 'إِنْجَازُ الطُّلَّابِ يَرْفَعُ الرَّأْسَ بَيْنَ الجَامِعَاتِ.',
    exampleEn: 'The students’ achievement is a source of pride among universities.',
  },
  {
    phraseAr: 'ضرب مثلا',
    diacritizedAr: 'ضَرَبَ مَثَلًا',
    category: 'idiom',
    transliteration: 'ḍaraba mathalan',
    meaningEn: 'to set an example; to give a parable or illustration',
    simpleArabicMeaning: 'قَدَّمَ نَمُوذَجًا وَاضِحًا يُحْتَذَى بِهِ',
    exampleAr: 'ضَرَبَتِ القَرْيَةُ مَثَلًا رَائِعًا فِي الكَرَمِ وَالتَّعَاوُنِ.',
    exampleEn: 'The village set a wonderful example of generosity and cooperation.',
  },
  {
    phraseAr: 'ألقى الضوء على',
    diacritizedAr: 'أَلْقَى الضَّوْءَ عَلَى',
    category: 'idiom',
    transliteration: 'alqā ḍ-ḍawʾa ʿalā',
    meaningEn: 'to shed light on; to highlight or clarify',
    simpleArabicMeaning: 'وَضَّحَ الأَمْرَ وَأَبْرَزَ جَوَانِبَهُ المُهِمَّةَ',
    exampleAr: 'أَلْقَى الكَاتِبُ الضَّوْءَ عَلَى تَارِيخِ المَكْتَبَاتِ القَدِيمَةِ.',
    exampleEn: 'The writer shed light on the history of ancient libraries.',
  },
  {
    phraseAr: 'بيت القصيد',
    diacritizedAr: 'بَيْتُ القَصِيدِ',
    category: 'idiom',
    transliteration: 'baytu l-qaṣīd',
    meaningEn: 'the crux of the matter; the central point',
    simpleArabicMeaning: 'الفِكْرَةُ الأَسَاسِيَّةُ وَجَوْهَرُ الكَلَامِ',
    exampleAr: 'الحِفْظُ بِالفَهْمِ هُوَ بَيْتُ القَصِيدِ فِي تَعَلُّمِ اللُّغَةِ.',
    exampleEn: 'Memorizing through comprehension is the crux of language learning.',
  },
  {
    phraseAr: 'بذل قصارى جهده',
    diacritizedAr: 'بَذَلَ قُصَارَى جُهْدِهِ',
    category: 'idiom',
    transliteration: 'badhala quṣārā juhdihi',
    meaningEn: 'to do one’s utmost; to try as hard as possible',
    simpleArabicMeaning: 'عَمِلَ بِكُلِّ طَاقَتِهِ وَاجْتِهَادِهِ',
    exampleAr: 'بَذَلَ قُصَارَى جُهْدِهِ لِيَنْطِقَ المَخَارِجَ نُطْقًا سَلِيمًا.',
    exampleEn: 'He did his utmost to articulate the Arabic sounds accurately.',
  },

  // Frequent Phrases & Collocations (التراكيب الشائعة)
  {
    phraseAr: 'في المقام الأول',
    diacritizedAr: 'فِي المَقَامِ الأَوَّلِ',
    category: 'collocation',
    transliteration: 'fī l-maqāmi l-awwal',
    meaningEn: 'first and foremost; primarily',
    simpleArabicMeaning: 'قَبْلَ كُلِّ شَيْءٍ وَبِالدَّرَجَةِ الأُولَى',
    exampleAr: 'نَحْتَاجُ فِي المَقَامِ الأَوَّلِ إِلَى الِاسْتِمَاعِ الجَيِّدِ.',
    exampleEn: 'First and foremost, we need attentive listening.',
  },
  {
    phraseAr: 'قبل كل شيء',
    diacritizedAr: 'قَبْلَ كُلِّ شَيْءٍ',
    category: 'collocation',
    transliteration: 'qabla kulli shayʾ',
    meaningEn: 'above all; before anything else',
    simpleArabicMeaning: 'أَوَّلًا وَأَهَمَّ مِن كُلِّ أَمْرٍ آخَرَ',
    exampleAr: 'قَبْلَ كُلِّ شَيْءٍ، اِقْرَأِ الجُمْلَةَ بِهُدُوءٍ وَتَأَمُّلٍ.',
    exampleEn: 'Before anything else, read the sentence calmly and thoughtfully.',
  },
  {
    phraseAr: 'جنبا إلى جنب',
    diacritizedAr: 'جَنْبًا إِلَى جَنْبٍ',
    category: 'collocation',
    transliteration: 'janban ilā janb',
    meaningEn: 'side by side; hand in hand',
    simpleArabicMeaning: 'مَعًا وَبِالتَّوَازِي فِي وَقْتٍ وَاحِدٍ',
    exampleAr: 'تَسِيرُ القِرَاءَةُ وَالِاسْتِمَاعُ جَنْبًا إِلَى جَنْبٍ.',
    exampleEn: 'Reading and listening go hand in hand.',
  },
  {
    phraseAr: 'خطوة بخطوة',
    diacritizedAr: 'خُطْوَةً بِخُطْوَةٍ',
    category: 'collocation',
    transliteration: 'khuṭwatan bi-khuṭwah',
    meaningEn: 'step by step; gradually',
    simpleArabicMeaning: 'بِتَدَرُّجٍ هَادِئٍ وَمُنَظَّمٍ',
    exampleAr: 'سَتَتَحَسَّنُ طَلَاقَتُكَ خُطْوَةً بِخُطْوَةٍ.',
    exampleEn: 'Your fluency will improve step by step.',
  },
  {
    phraseAr: 'بين الحين والآخر',
    diacritizedAr: 'بَيْنَ الحِينِ وَالآخَرِ',
    category: 'collocation',
    transliteration: 'bayna l-ḥīni wa-l-ākhar',
    meaningEn: 'from time to time; every now and then',
    simpleArabicMeaning: 'أَحْيَانًا وَعَلَى فَتَرَاتٍ مُتَبَاعِدَةٍ',
    exampleAr: 'رَاجِعِ الكَلِمَاتِ القَدِيمَةَ بَيْنَ الحِينِ وَالآخَرِ.',
    exampleEn: 'Review old words from time to time.',
  },
  {
    phraseAr: 'من وقت لآخر',
    diacritizedAr: 'مِنْ وَقْتٍ لِآخَرَ',
    category: 'collocation',
    transliteration: 'min waqtin li-ākhar',
    meaningEn: 'from time to time; occasionally',
    simpleArabicMeaning: 'مِنْ حِينٍ لِآخَرَ بِصُورَةٍ غَيْرِ دَائِمَةٍ',
    exampleAr: 'نَجْتَمِعُ فِي المَقْهَى التُّرَاثِيِّ مِنْ وَقْتٍ لِآخَرَ.',
    exampleEn: 'We gather at the heritage café from time to time.',
  },
  {
    phraseAr: 'في غاية الأهمية',
    diacritizedAr: 'فِي غَايَةِ الأَهَمِّيَّةِ',
    category: 'collocation',
    transliteration: 'fī ghāyati l-ahammiyyah',
    meaningEn: 'of utmost importance; crucial',
    simpleArabicMeaning: 'مُهِمٌّ جِدًّا وَلَا يُمْكِنُ تَجَاهُلُهُ',
    exampleAr: 'فَهْمُ السِّيَاقِ أَمْرٌ فِي غَايَةِ الأَهَمِّيَّةِ.',
    exampleEn: 'Understanding context is of utmost importance.',
  },
  {
    phraseAr: 'نقطة تحول',
    diacritizedAr: 'نُقْطَةُ تَحَوُّلٍ',
    category: 'collocation',
    transliteration: 'nuqṭatu taḥawwul',
    meaningEn: 'a turning point; a pivotal moment',
    simpleArabicMeaning: 'لَحْظَةٌ فَارِقَةٌ تُغَيِّرُ المَسَارَ',
    exampleAr: 'شَكَّلَ تَأْسِيسُ بَيْتِ الحِكْمَةِ نُقْطَةَ تَحَوُّلٍ فِي العُلُومِ.',
    exampleEn: 'The founding of the House of Wisdom marked a turning point in science.',
  },
  {
    phraseAr: 'على حد سواء',
    diacritizedAr: 'عَلَى حَدٍّ سَوَاءٍ',
    category: 'collocation',
    transliteration: 'ʿalā ḥaddin sawāʾ',
    meaningEn: 'equally; alike',
    simpleArabicMeaning: 'بِالتَّسَاوِي دُونَ تَفْرِيقٍ',
    exampleAr: 'يَسْتَفِيدُ المُبْتَدِئُ وَالمُتَقَدِّمُ عَلَى حَدٍّ سَوَاءٍ.',
    exampleEn: 'Both the beginner and the advanced learner benefit equally.',
  },
  {
    phraseAr: 'لا بد من',
    diacritizedAr: 'لَا بُدَّ مِنْ',
    category: 'collocation',
    transliteration: 'lā budda min',
    meaningEn: 'must; it is necessary / essential to',
    simpleArabicMeaning: 'يَجِبُ وَيَلْزَمُ وَلَا غِنَى عَنْهُ',
    exampleAr: 'لَا بُدَّ مِنَ التَّدْرِيبِ اليَوْمِيِّ لِتَطْوِيرِ النُّطْقِ.',
    exampleEn: 'Daily practice is essential for developing pronunciation.',
  },
  {
    phraseAr: 'شيئا فشيئا',
    diacritizedAr: 'شَيْئًا فَشَيْئًا',
    category: 'collocation',
    transliteration: 'shayʾan fa-shayʾā',
    meaningEn: 'little by little; gradually',
    simpleArabicMeaning: 'بِالتَّدْرِيجِ قَلِيلًا بَعْدَ قَلِيلٍ',
    exampleAr: 'تَتَّسِعُ حَصِيلَتُكَ اللُّغَوِيَّةُ شَيْئًا فَشَيْئًا.',
    exampleEn: 'Your vocabulary repertoire grows little by little.',
  },
  {
    phraseAr: 'يوما بعد يوم',
    diacritizedAr: 'يَوْمًا بَعْدَ يَوْمٍ',
    category: 'collocation',
    transliteration: 'yawman baʿda yawm',
    meaningEn: 'day after day; increasingly over time',
    simpleArabicMeaning: 'بِاسْتِمْرَارٍ مَعَ مُرُورِ الأَيَّامِ',
    exampleAr: 'يَزْدَادُ شَغَفُنَا بِالعَرَبِيَّةِ يَوْمًا بَعْدَ يَوْمٍ.',
    exampleEn: 'Our passion for Arabic grows day after day.',
  },
  {
    phraseAr: 'بكل سرور',
    diacritizedAr: 'بِكُلِّ سُرُورٍ',
    category: 'collocation',
    transliteration: 'bi-kulli surūr',
    meaningEn: 'with pleasure; gladly',
    simpleArabicMeaning: 'بِفَرَحٍ وَرَحَابَةِ صَدْرٍ',
    exampleAr: 'أُجِيبُ عَنْ أَسْئِلَتِكَ بِكُلِّ سُرُورٍ.',
    exampleEn: 'I will answer your questions with pleasure.',
  },
  {
    phraseAr: 'صباح الخير',
    diacritizedAr: 'صَبَاحَ الخَيْرِ',
    category: 'collocation',
    transliteration: 'ṣabāḥa l-khayr',
    meaningEn: 'good morning',
    simpleArabicMeaning: 'تَحِيَّةٌ تُقَالُ فِي الصَّبَاحِ',
    exampleAr: 'قَالَ الطَّالِبُ لِمُعَلِّمِهِ: صَبَاحَ الخَيْرِ.',
    exampleEn: 'The student said to his teacher: good morning.',
  },
  {
    phraseAr: 'مساء الخير',
    diacritizedAr: 'مَسَاءَ الخَيْرِ',
    category: 'collocation',
    transliteration: 'masāʾa l-khayr',
    meaningEn: 'good evening',
    simpleArabicMeaning: 'تَحِيَّةٌ تُقَالُ فِي المَسَاءِ',
    exampleAr: 'رَحَّبَ المَضِيفُ بِالزُّوَّارِ قَائِلًا: مَسَاءَ الخَيْرِ.',
    exampleEn: 'The host welcomed the visitors, saying: good evening.',
  },
  {
    phraseAr: 'في الصباح الباكر',
    diacritizedAr: 'فِي الصَّبَاحِ البَاكِرِ',
    category: 'collocation',
    transliteration: 'fī ṣ-ṣabāḥi l-bākir',
    meaningEn: 'early in the morning',
    simpleArabicMeaning: 'فِي أَوَّلِ الصَّبَاحِ عِنْدَ الشُّرُوقِ',
    exampleAr: 'يَخْرُجُ النَّاسُ إِلَى السُّوقِ فِي الصَّبَاحِ البَاكِرِ.',
    exampleEn: 'People head out to the market early in the morning.',
  },
  {
    phraseAr: 'بيت الحكمة',
    diacritizedAr: 'بَيْتُ الحِكْمَةِ',
    category: 'collocation',
    transliteration: 'baytu l-ḥikmah',
    meaningEn: 'House of Wisdom (historic academy of Baghdad)',
    simpleArabicMeaning: 'المَرْكَزُ العِلْمِيُّ وَالمَكْتَبَةُ التَّارِيخِيَّةُ الكُبْرَى فِي بَغْدَادَ',
    exampleAr: 'كَانَ بَيْتُ الحِكْمَةِ مَنَارَةً لِلْعُلَمَاءِ وَالمُتَرْجِمِينَ.',
    exampleEn: 'The House of Wisdom was a beacon for scholars and translators.',
  },
  {
    phraseAr: 'شاي النعناع',
    diacritizedAr: 'شَايُ النَّعْنَاعِ',
    category: 'collocation',
    transliteration: 'shāyu n-naʿnāʿ',
    meaningEn: 'mint tea',
    simpleArabicMeaning: 'مَشْرُوبُ الشَّايِ المُعَطَّرِ بِأَوْرَاقِ النَّعْنَاعِ',
    exampleAr: 'يُقَدِّمُ الأَهْلُ شَايَ النَّعْنَاعِ الدَّافِئَ لِلضُّيُوفِ.',
    exampleEn: 'The family serves warm mint tea to guests.',
  },
  {
    phraseAr: 'القهوة العربية',
    diacritizedAr: 'القَهْوَةُ العَرَبِيَّةُ',
    category: 'collocation',
    transliteration: 'al-qahwatu l-ʿarabiyyah',
    meaningEn: 'traditional Arabic coffee',
    simpleArabicMeaning: 'قَهْوَةٌ تَقْلِيدِيَّةٌ تُحَضَّرُ غَالِبًا بِالهَيْلِ',
    exampleAr: 'تَرْمُزُ القَهْوَةُ العَرَبِيَّةُ إِلَى الكَرَمِ وَحُسْنِ الضِّيَافَةِ.',
    exampleEn: 'Arabic coffee symbolizes generosity and warm hospitality.',
  },
  {
    phraseAr: 'بلا شك',
    diacritizedAr: 'بِلَا شَكٍّ',
    category: 'connector',
    transliteration: 'bi-lā shakk',
    meaningEn: 'undoubtedly; without a doubt',
    simpleArabicMeaning: 'يَقِينًا وَبِصُورَةٍ مُؤَكَّدَةٍ',
    exampleAr: 'المُدَاوَمَةُ تَصْنَعُ الفَرْقَ بِلَا شَكٍّ.',
    exampleEn: 'Consistency makes a difference without a doubt.',
  },
  {
    phraseAr: 'عاجلا أم آجلا',
    diacritizedAr: 'عَاجِلًا أَمْ آجِلًا',
    category: 'idiom',
    transliteration: 'ʿājilan am ājilā',
    meaningEn: 'sooner or later',
    simpleArabicMeaning: 'فِي وَقْتٍ قَرِيبٍ أَوْ بَعِيدٍ لَا مَحَالَةَ',
    exampleAr: 'عَاجِلًا أَمْ آجِلًا، سَتَأْلَفُ أُذُنُكَ إِيقَاعَ العَرَبِيَّةِ.',
    exampleEn: 'Sooner or later, your ear will grow accustomed to Arabic rhythm.',
  },
];

const NORMALIZED_PHRASE_INDEX: Map<string, CuratedPhraseSeed> = new Map(
  CURATED_ARABIC_PHRASES.map((seed) => [normalizeArabicWord(seed.phraseAr), seed])
);

export function toDetectedPhrase(
  seed: CuratedPhraseSeed,
  source: DetectedArabicPhrase['source'] = 'curated'
): DetectedArabicPhrase {
  const meta = getPhraseCategoryMeta(seed.category);
  const diacritized = applySmartPartialTashkeel(seed.diacritizedAr || seed.phraseAr);
  return {
    id: `phrase-${normalizeArabicWord(seed.phraseAr).replace(/\s+/g, '_')}`,
    phraseAr: stripTashkeel(diacritized),
    diacritizedAr: diacritized,
    normalizedKey: normalizeArabicWord(seed.phraseAr),
    category: seed.category,
    categoryLabelAr: meta.labelAr,
    categoryLabelEn: meta.labelEn,
    meaningEn: seed.meaningEn,
    simpleArabicMeaning: applySmartPartialTashkeel(seed.simpleArabicMeaning),
    transliteration: seed.transliteration,
    exampleAr: applySmartPartialTashkeel(seed.exampleAr),
    exampleEn: seed.exampleEn,
    source,
  };
}

export function findCuratedPhrase(rawPhrase: string): CuratedPhraseSeed | null {
  const normalized = normalizeArabicWord(rawPhrase).replace(/\s+/g, ' ').trim();
  if (!normalized || !normalized.includes(' ')) return null;
  const direct = NORMALIZED_PHRASE_INDEX.get(normalized);
  if (direct) return direct;
  // Also try stripping leading conjunction و/ف from first word (e.g. "وبغض النظر عن" -> "بغض النظر عن")
  if (/^[وف]/.test(normalized)) {
    const withoutPrefix = normalized.slice(1).trim();
    const prefMatch = NORMALIZED_PHRASE_INDEX.get(withoutPrefix);
    if (prefMatch) return prefMatch;
  }
  return null;
}

export function buildPhraseAnalysisFromCurated(
  rawPhrase: string,
  contextSentence?: string,
  notice?: string,
  level: ProficiencyLevel = 'intermediate'
): WordAnalysis | null {
  const seed = findCuratedPhrase(rawPhrase);
  if (!seed) return null;
  const meta = getPhraseCategoryMeta(seed.category);
  const diacritized = applySmartPartialTashkeel(seed.diacritizedAr || seed.phraseAr);
  const cleanContext = contextSentence?.trim()
    ? applySmartPartialTashkeel(contextSentence.trim())
    : '';
  const examples = [
    {
      arabic: applySmartPartialTashkeel(seed.exampleAr),
      english: seed.exampleEn,
      contextLabel: `${meta.labelEn} · Usage Example`,
    },
    ...(cleanContext &&
    cleanContext !== diacritized &&
    normalizeArabicWord(cleanContext) !== normalizeArabicWord(seed.exampleAr)
      ? [
          {
            arabic: cleanContext,
            english: `Original sentence from your lesson passage.`,
            contextLabel: 'Lesson Context',
          },
        ]
      : []),
  ];

  return {
    word: stripTashkeel(diacritized),
    wordWithTashkeel: diacritized,
    vocalizedWord: stripFinalIrabForSpeech(seed.diacritizedAr || diacritized),
    partOfSpeech: meta.partOfSpeech,
    wordType: meta.labelAr,
    root: '',
    transliteration: seed.transliteration,
    ...(level === 'intermediate' || level === 'advanced'
      ? { simpleArabicMeaning: applySmartPartialTashkeel(seed.simpleArabicMeaning) }
      : {}),
    englishMeaning: seed.meaningEn,
    examples,
    level,
    source: 'lexicon',
    isPhrase: true,
    phraseCategory: seed.category,
    notice,
  };
}

export function normalizeArabicPhraseTokens(text: string): string[] {
  return normalizeArabicWord(text)
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Checks if a phrase occurs contiguously inside tokenized Arabic words.
 * Also matches when the first token has a fused conjunction 'و' or 'ف'.
 */
export function doesPhraseMatchTokensAt(
  sentenceNormalizedWords: string[],
  startIndex: number,
  phraseNormalizedWords: string[]
): boolean {
  if (phraseNormalizedWords.length < 2) return false;
  if (startIndex + phraseNormalizedWords.length > sentenceNormalizedWords.length) return false;

  for (let offset = 0; offset < phraseNormalizedWords.length; offset += 1) {
    const textTok = sentenceNormalizedWords[startIndex + offset];
    const targetTok = phraseNormalizedWords[offset];
    if (textTok === targetTok) continue;
    if (offset === 0 && (textTok === `و${targetTok}` || textTok === `ف${targetTok}`)) {
      continue;
    }
    return false;
  }
  return true;
}

export function extractCuratedPhrasesFromText(textAr: string): DetectedArabicPhrase[] {
  const sentences = textAr.split(/[.؟!؛\n]+/).filter((s) => s.trim().length > 0);
  const foundMap = new Map<string, DetectedArabicPhrase>();

  for (const sentence of sentences) {
    const tokens = normalizeArabicPhraseTokens(sentence);
    if (tokens.length < 2) continue;

    for (const seed of CURATED_ARABIC_PHRASES) {
      const targetTokens = normalizeArabicPhraseTokens(seed.phraseAr);
      if (targetTokens.length < 2 || targetTokens.length > tokens.length) continue;

      for (let idx = 0; idx <= tokens.length - targetTokens.length; idx += 1) {
        if (doesPhraseMatchTokensAt(tokens, idx, targetTokens)) {
          const detected = toDetectedPhrase(seed, 'curated');
          if (!foundMap.has(detected.normalizedKey)) {
            foundMap.set(detected.normalizedKey, detected);
          }
          break;
        }
      }
    }
  }

  return Array.from(foundMap.values());
}
