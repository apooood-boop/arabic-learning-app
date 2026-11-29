import { ProficiencyLevel } from '../types/arabic';

export interface RepeatTargetItem {
  id: string;
  level: ProficiencyLevel;
  kind: 'word' | 'sentence';
  textAr: string;
  speechTextAr?: string;
  transliteration: string;
  english: string;
  focusSoundAr?: string;
  focusSoundEn?: string;
  fromUserVocab?: boolean;
  sourceLabel?: string;
}

export interface DictationTargetItem {
  id: string;
  level: ProficiencyLevel;
  kind: 'word' | 'sentence';
  textAr: string;
  speechTextAr?: string;
  englishHint: string;
  focusNoteAr: string;
  focusNoteEn: string;
  fromUserVocab?: boolean;
  sourceLabel?: string;
}

export type SoundAlikeCueKey =
  | 'voice'
  | 'whip'
  | 'breath'
  | 'half'
  | 'heart'
  | 'dog'
  | 'clay'
  | 'fig'
  | 'walk'
  | 'become'
  | 'knowledge'
  | 'pain'
  | 'shadow'
  | 'humility'
  | 'trail'
  | 'strike'
  | 'dream'
  | 'come'
  | 'scholar'
  | 'flag'
  | 'beauty'
  | 'camel'
  | 'vocab'
  | 'root';

export interface SoundAlikeEntry {
  id: string;
  wordAr: string;
  speechTextAr?: string;
  transliteration: string;
  meaningEn: string;
  meaningAr: string;
  cueKey: SoundAlikeCueKey;
  highlightChar: string;
}

export interface SoundAlikePair {
  id: string;
  titleAr: string;
  titleEn: string;
  level: ProficiencyLevel;
  contrastRuleAr: string;
  contrastRuleEn: string;
  items: [SoundAlikeEntry, SoundAlikeEntry];
  fromUserVocab?: boolean;
  sourceLabel?: string;
}

export interface ListenChooseItem {
  id: string;
  level: ProficiencyLevel;
  audioTextAr: string;
  speechTextAr?: string;
  promptTypeEn: string;
  promptTypeAr: string;
  options: Array<{
    textAr?: string;
    textEn: string;
  }>;
  correctIndex: number;
  explanationAr: string;
  explanationEn: string;
  fromUserVocab?: boolean;
  sourceLabel?: string;
}

export interface SentenceReadingItem {
  id: string;
  level: ProficiencyLevel;
  sentenceAr: string;
  transliteration: string;
  english: string;
  rhythmTipAr: string;
  rhythmTipEn: string;
  fromUserVocab?: boolean;
  sourceLabel?: string;
}

export interface FreeSpeakingPromptIdea {
  id: string;
  titleAr: string;
  titleEn: string;
  hintAr: string;
}

export const REPEAT_PRACTICE_ITEMS: RepeatTargetItem[] = [
  // Beginner
  {
    id: 'rep-beg-1',
    level: 'beginner',
    kind: 'word',
    textAr: 'صَبَاحُ الخَيْرِ',
    speechTextAr: 'صباح الخير',
    transliteration: 'ṣabāḥ al-khayr',
    english: 'Good morning',
    focusSoundAr: 'انتبه لتفخيم الصاد (ص) ووضوح الحاء (ح).',
    focusSoundEn: 'Emphasize heavy ṣād (ص) and clear pharyngeal ḥāʾ (ح).',
  },
  {
    id: 'rep-beg-2',
    level: 'beginner',
    kind: 'word',
    textAr: 'مَكْتَبَة',
    speechTextAr: 'مكتبة',
    transliteration: 'maktaba',
    english: 'Library / Bookstore',
    focusSoundAr: 'التاء المربوطة في الوقف تُنطق هاءً خفيفة.',
    focusSoundEn: 'Pause gently with -a at the final tāʾ marbūṭa.',
  },
  {
    id: 'rep-beg-3',
    level: 'beginner',
    kind: 'word',
    textAr: 'طَرِيق',
    speechTextAr: 'طريق',
    transliteration: 'ṭarīq',
    english: 'Road / Way',
    focusSoundAr: 'فخّم الطاء (ط) وميّز القاف (ق) مع المدّ بالياء.',
    focusSoundEn: 'Articulate emphatic ṭāʾ (ط), long ī, and deep qāf (ق).',
  },
  {
    id: 'rep-beg-4',
    level: 'beginner',
    kind: 'sentence',
    textAr: 'أَشْرَبُ القَهْوَةَ فِي الصَّبَاحِ',
    transliteration: 'ashrabu l-qahwata fī ṣ-ṣabāḥ',
    english: 'I drink coffee in the morning.',
    focusSoundAr: 'الهاء في القَهْوَة، والصاد المفخّمة في الصَّبَاح.',
    focusSoundEn: 'Keep the hāʾ in al-qahwa audible and emphatic ṣād in ṣabāḥ.',
  },
  {
    id: 'rep-beg-5',
    level: 'beginner',
    kind: 'sentence',
    textAr: 'أُحِبُّ قِرَاءَةَ الكُتُبِ الجَدِيدَةِ',
    transliteration: 'uḥibbu qirāʾata l-kutubi l-jadīda',
    english: 'I love reading new books.',
    focusSoundAr: 'الشدة في أُحِبُّ والمدّ بالألف في قِرَاءَة.',
    focusSoundEn: 'Hold the doubled b in uḥibbu and long ā in qirāʾa.',
  },

  // Intermediate
  {
    id: 'rep-int-1',
    level: 'intermediate',
    kind: 'word',
    textAr: 'حَضَارَة',
    speechTextAr: 'حضارة',
    transliteration: 'ḥaḍāra',
    english: 'Civilization',
    focusSoundAr: 'الحاء الحلقية (ح) والضاد المفخّمة (ض).',
    focusSoundEn: 'Pair smooth pharyngeal ḥāʾ (ح) with emphatic ḍād (ض).',
  },
  {
    id: 'rep-int-2',
    level: 'intermediate',
    kind: 'word',
    textAr: 'اسْتِقْرَار',
    speechTextAr: 'استقرار',
    transliteration: 'istiqrār',
    english: 'Stability',
    focusSoundAr: 'الفرق بين السين المرقّقة (س) والقاف المفخّمة (ق).',
    focusSoundEn: 'Keep sīn (س) light before deep qāf (ق) and long ā.',
  },
  {
    id: 'rep-int-3',
    level: 'intermediate',
    kind: 'sentence',
    textAr: 'سَافَرْتُ بِالقِطَارِ إِلَى مَدِينَةٍ قَدِيمَةٍ',
    transliteration: 'sāfartu bi-l-qiṭāri ilā madīnatin qadīma',
    english: 'I traveled by train to an ancient city.',
    focusSoundAr: 'مدّ الألف في سَافَرْتُ، والطاء في القِطَار.',
    focusSoundEn: 'Extend long ā in sāfartu and distinguish ṭāʾ in al-qiṭār.',
  },
  {
    id: 'rep-int-4',
    level: 'intermediate',
    kind: 'sentence',
    textAr: 'تَعَلُّمُ اللُّغَاتِ يَفْتَحُ أَبْوَابَ الحِوَارِ',
    transliteration: 'taʿallumu l-lughāti yaftaḥu abwāba l-ḥiwār',
    english: 'Learning languages opens the doors of dialogue.',
    focusSoundAr: 'العين والشدة في تَعَلُّم، والغين في اللُّغَات.',
    focusSoundEn: 'Pronounce ʿayn (ع) cleanly in taʿallum and ghayn (غ) in lughāt.',
  },
  {
    id: 'rep-int-5',
    level: 'intermediate',
    kind: 'word',
    textAr: 'تَطَوُّر',
    speechTextAr: 'تطور',
    transliteration: 'taṭawwur',
    english: 'Development / Evolution',
    focusSoundAr: 'التاء المرقّقة ثم الطاء المفخّمة والواو المشدّدة.',
    focusSoundEn: 'Shift smoothly from light tāʾ (ت) to emphatic ṭāʾ (ط) and doubled wāw.',
  },
  {
    id: 'rep-int-6',
    level: 'intermediate',
    kind: 'word',
    textAr: 'مُشَارَكَة',
    speechTextAr: 'مشاركة',
    transliteration: 'mushāraka',
    english: 'Participation / Sharing',
    focusSoundAr: 'الشين مع مدّ الألف والراء المرقّقة المفتوحة.',
    focusSoundEn: 'Hold long ā cleanly after shīn before crisp rāʾ.',
  },
  {
    id: 'rep-int-7',
    level: 'intermediate',
    kind: 'sentence',
    textAr: 'يُفَضِّلُ كَثِيرٌ مِنَ الشَّبَابِ العَمَلَ التَّطَوُّعِيَّ فِي العُطْلَةِ',
    transliteration: 'yufaḍḍilu kathīrun mina sh-shabābi l-ʿamala t-taṭawwuʿīya fī l-ʿuṭla',
    english: 'Many young people prefer volunteer work during the break.',
    focusSoundAr: 'الضاد المشدّدة في يُفَضِّلُ، والطاء والعين في التَّطَوُّعِيّ.',
    focusSoundEn: 'Articulate doubled ḍād in yufaḍḍilu and emphatic ṭāʾ in taṭawwuʿī.',
  },
  {
    id: 'rep-int-8',
    level: 'intermediate',
    kind: 'sentence',
    textAr: 'نَاقَشْنَا أَهَمِّيَّةَ تَنْظِيمِ الوَقْتِ لِتَحْقِيقِ الأَهْدَافِ',
    transliteration: 'nāqashnā ahammīyata tanẓīmi l-waqti li-taḥqīqi l-ahdāf',
    english: 'We discussed the importance of time management to achieve goals.',
    focusSoundAr: 'الظاء المفخّمة في تَنْظِيم، والحاء والقاف في لِتَحْقِيق.',
    focusSoundEn: 'Keep emphatic ẓāʾ (ظ) clear in tanẓīm and crisp ḥāʾ + qāf in taḥqīq.',
  },

  // Advanced
  {
    id: 'rep-adv-1',
    level: 'advanced',
    kind: 'word',
    textAr: 'مُعَاصَرَة',
    speechTextAr: 'معاصرة',
    transliteration: 'muʿāṣara',
    english: 'Contemporaneity / Modernity',
    focusSoundAr: 'العين المضمومة بعدها ألف، والصاد المفخّمة.',
    focusSoundEn: 'Smooth transition from ʿayn + long ā into emphatic ṣād.',
  },
  {
    id: 'rep-adv-2',
    level: 'advanced',
    kind: 'word',
    textAr: 'اسْتِشْرَاف',
    speechTextAr: 'استشراف',
    transliteration: 'istishrāf',
    english: 'Foresight / Anticipating the future',
    focusSoundAr: 'تدرّج السين والتاء المرقّقتين مع الشين والراء المفخّمة.',
    focusSoundEn: 'Balance light sīn/tāʾ opening against heavy rāʾ + long ā.',
  },
  {
    id: 'rep-adv-3',
    level: 'advanced',
    kind: 'word',
    textAr: 'مُضَاهَاة',
    speechTextAr: 'مضاهاة',
    transliteration: 'muḍāhāh',
    english: 'Emulation / Parallel comparison',
    focusSoundAr: 'الضاد المفخّمة والهاء الهوائية الممدودة.',
    focusSoundEn: 'Contrast deep emphatic ḍād (ض) with soft breathy hāʾ (هـ).',
  },
  {
    id: 'rep-adv-4',
    level: 'advanced',
    kind: 'sentence',
    textAr: 'تُعَدُّ القِرَاءَةُ الوَاعِيَةُ مِفْتَاحَ النُّضْجِ الفِكْرِيِّ',
    transliteration: 'tuʿaddu l-qirāʾatu l-wāʿiyatu miftāḥa n-nuḍji l-fikrī',
    english: 'Thoughtful reading is considered the key to intellectual maturity.',
    focusSoundAr: 'العين في الوَاعِيَة والضاد الساكنة في النُّضْج.',
    focusSoundEn: 'Articulate ʿayn in al-wāʿiya and damped ḍād in an-nuḍj.',
  },
  {
    id: 'rep-adv-5',
    level: 'advanced',
    kind: 'sentence',
    textAr: 'لَا يَسْتَقِيمُ الظِّلُّ وَالعُودُ أَعْوَجُ',
    transliteration: 'lā yastaqīmu ẓ-ẓillu wa-l-ʿūdu aʿwaj',
    english: 'The shadow cannot be straight while the branch is crooked.',
    focusSoundAr: 'الظاء المفخّمة المشدّدة في الظِّلُّ والعين في العُود.',
    focusSoundEn: 'Keep emphatic ẓāʾ (ظ) distinct from zāy/dhāl in aẓ-ẓill.',
  },
  {
    id: 'rep-adv-6',
    level: 'advanced',
    kind: 'sentence',
    textAr: 'يَتَطَلَّبُ النَّقْدُ البَنَّاءُ مَوْضُوعِيَّةً وَانْضِبَاطًا فِي العِبَارَةِ',
    transliteration: 'yataṭallabu n-naqdu l-bannāʾu mawḍūʿīyatan wa-nḍibāṭan fī l-ʿibāra',
    english: 'Constructive criticism requires objectivity and precision of expression.',
    focusSoundAr: 'الطاء المشدّدة في يَتَطَلَّب، والضاد والعين في مَوْضُوعِيَّة.',
    focusSoundEn: 'Control emphatic ṭāʾ and ḍād clusters cleanly without rushing.',
  },
  {
    id: 'rep-adv-7',
    level: 'advanced',
    kind: 'sentence',
    textAr: 'تَزْدَهِرُ المَعْرِفَةُ حِينَ يَتَقَاطَعُ البَحْثُ الدَّؤُوبُ مَعَ التَّأَمُّلِ العَمِيقِ',
    transliteration: 'tazdahiru l-maʿrifatu ḥīna yataqāṭaʿu l-baḥthu d-daʾūbu maʿa t-taʾammuli l-ʿamīq',
    english: 'Knowledge flourishes when diligent inquiry intersects with deep reflection.',
    focusSoundAr: 'الزاي والدال في تَزْدَهِر، والهمزة الممدودة في الدَّؤُوب.',
    focusSoundEn: 'Keep zāy-dāl crisp in tazdahiru and hamza + long ū clear in ad-daʾūb.',
  },
];

export const DICTATION_ITEMS: DictationTargetItem[] = [
  // Beginner Words
  {
    id: 'dic-beg-w1',
    level: 'beginner',
    kind: 'word',
    textAr: 'صَدِيق',
    speechTextAr: 'صديق',
    englishHint: 'Friend',
    focusNoteAr: 'تبدأ بحرف الصاد (ص) وليس السين (س)، وفيها مدّ بالياء.',
    focusNoteEn: 'Starts with emphatic ṣād (ص), not sīn (س), with long ī (ي).',
  },
  {
    id: 'dic-beg-w2',
    level: 'beginner',
    kind: 'word',
    textAr: 'طَعَام',
    speechTextAr: 'طعام',
    englishHint: 'Food',
    focusNoteAr: 'تبدأ بالطاء (ط) وليس التاء (ت)، وتتوسطها العين (ع) ومدّ الألف.',
    focusNoteEn: 'Uses emphatic ṭāʾ (ط), middle ʿayn (ع), and long ā (ا).',
  },
  {
    id: 'dic-beg-w3',
    level: 'beginner',
    kind: 'word',
    textAr: 'حَدِيقَة',
    speechTextAr: 'حديقة',
    englishHint: 'Garden / Park',
    focusNoteAr: 'تبدأ بالحاء (ح) وليس الهاء (هـ)، وتنتهي بتاء مربوطة (ة).',
    focusNoteEn: 'Starts with pharyngeal ḥāʾ (ح), not hāʾ (هـ), and ends in ة.',
  },
  {
    id: 'dic-beg-w4',
    level: 'beginner',
    kind: 'word',
    textAr: 'ظَرْف',
    speechTextAr: 'ظرف',
    englishHint: 'Envelope / Circumstance',
    focusNoteAr: 'تبدأ بالظاء المفخّمة (ظ) وليس الزاي (ز) أو الذال (ذ).',
    focusNoteEn: 'Starts with emphatic ẓāʾ (ظ), not zāy (ز) or dhāl (ذ).',
  },
  // Beginner Sentences
  {
    id: 'dic-beg-s1',
    level: 'beginner',
    kind: 'sentence',
    textAr: 'أَشْرَبُ شَايًا سَاخِنًا فِي الصَّبَاحِ',
    speechTextAr: 'أشرب شايا ساخنا في الصباح',
    englishHint: 'I drink hot tea in the morning.',
    focusNoteAr: 'فرّق بين السين في سَاخِنًا والصاد في الصَّبَاح.',
    focusNoteEn: 'Notice sīn (س) in sākhinan vs. emphatic ṣād (ص) in aṣ-ṣabāḥ.',
  },
  {
    id: 'dic-beg-s2',
    level: 'beginner',
    kind: 'sentence',
    textAr: 'هَذَا البَيْتُ قَرِيبٌ مِنَ المَدْرَسَةِ',
    speechTextAr: 'هذا البيت قريب من المدرسة',
    englishHint: 'This house is close to the school.',
    focusNoteAr: 'انتبه للذال في هَذَا، والقاف والمدّ بالياء في قَرِيب.',
    focusNoteEn: 'Watch dhāl (ذ) in hādhā, qāf + long ī in qarīb.',
  },

  // Intermediate Words
  {
    id: 'dic-int-w1',
    level: 'intermediate',
    kind: 'word',
    textAr: 'مَصْلَحَة',
    speechTextAr: 'مصلحة',
    englishHint: 'Interest / Benefit',
    focusNoteAr: 'الصاد المفخّمة (ص) والحاء الحلقية (ح).',
    focusNoteEn: 'Emphatic ṣād (ص) paired with ḥāʾ (ح) and final ة.',
  },
  {
    id: 'dic-int-w2',
    level: 'intermediate',
    kind: 'word',
    textAr: 'عَاصِمَة',
    speechTextAr: 'عاصمة',
    englishHint: 'Capital city',
    focusNoteAr: 'تبدأ بالعين (ع) مع مدّ الألف والصاد (ص).',
    focusNoteEn: 'Opens with ʿayn (ع) + long ā (ا) and emphatic ṣād (ص).',
  },
  {
    id: 'dic-int-w3',
    level: 'intermediate',
    kind: 'word',
    textAr: 'ضَرُورِي',
    speechTextAr: 'ضروري',
    englishHint: 'Necessary',
    focusNoteAr: 'الضاد (ض) وليس الدال (د)، مع مدّ الواو والياء.',
    focusNoteEn: 'Emphatic ḍād (ض) rather than dāl (د), plus long ū and ī.',
  },
  {
    id: 'dic-int-w4',
    level: 'intermediate',
    kind: 'word',
    textAr: 'اسْتِثْمَار',
    speechTextAr: 'استثمار',
    englishHint: 'Investment',
    focusNoteAr: 'السين المرقّقة ثم التاء ثم الثاء اللثوية (ث) قبل مدّ الألف.',
    focusNoteEn: 'Keep sīn (س), tāʾ (ت), and interdental thāʾ (ث) distinct.',
  },
  {
    id: 'dic-int-w5',
    level: 'intermediate',
    kind: 'word',
    textAr: 'مُحَافَظَة',
    speechTextAr: 'محافظة',
    englishHint: 'Preservation / Governorate',
    focusNoteAr: 'الحاء الحلقية (ح) والظاء المفخّمة (ظ) والتاء المربوطة.',
    focusNoteEn: 'Pharyngeal ḥāʾ (ح), emphatic ẓāʾ (ظ), and final tāʾ marbūṭa (ة).',
  },
  // Intermediate Sentences
  {
    id: 'dic-int-s1',
    level: 'intermediate',
    kind: 'sentence',
    textAr: 'سَافَرَ الطَّالِبُ إِلَى مَدِينَةٍ عَرِيقَةٍ',
    speechTextAr: 'سافر الطالب إلى مدينة عريقة',
    englishHint: 'The student traveled to a historic city.',
    focusNoteAr: 'السين في سَافَرَ مقابل الطاء في الطَّالِب، والعين والقاف في عَرِيقَة.',
    focusNoteEn: 'Contrast sīn (س) and ṭāʾ (ط), plus ʿayn/qāf in ʿarīqa.',
  },
  {
    id: 'dic-int-s2',
    level: 'intermediate',
    kind: 'sentence',
    textAr: 'يَحْتَاجُ النَّجَاحُ إِلَى صَبْرٍ وَعَزِيمَةٍ',
    speechTextAr: 'يحتاج النجاح إلى صبر وعزيمة',
    englishHint: 'Success requires patience and determination.',
    focusNoteAr: 'الحاء في يَحْتَاج، والصاد في صَبْر، والزاي في عَزِيمَة.',
    focusNoteEn: 'Check ḥāʾ (ح), ṣād (ص) in ṣabr, and zāy (ز) in ʿazīma.',
  },
  {
    id: 'dic-int-s3',
    level: 'intermediate',
    kind: 'sentence',
    textAr: 'اتَّفَقَ الفَرِيقُ عَلَى تَنْفِيذِ المَشْرُوعِ فِي المَوْعِدِ المُحَدَّدِ',
    speechTextAr: 'اتفق الفريق على تنفيذ المشروع في الموعد المحدد',
    englishHint: 'The team agreed to execute the project on the scheduled date.',
    focusNoteAr: 'القاف في الفَرِيق، والذال في تَنْفِيذ، والعين والحاء في المَوْعِد والمُحَدَّد.',
    focusNoteEn: 'Watch qāf in al-farīq, dhāl (ذ) in tanfīdh, and ʿayn/ḥāʾ.',
  },
  {
    id: 'dic-int-s4',
    level: 'intermediate',
    kind: 'sentence',
    textAr: 'تُسْهِمُ القِرَاءَةُ اليَوْمِيَّةُ فِي تَوْسِيعِ المَدَارِكِ',
    speechTextAr: 'تسهم القراءة اليومية في توسيع المدارك',
    englishHint: 'Daily reading contributes to broadening horizons.',
    focusNoteAr: 'السين والهاء في تُسْهِم، والهمزة على السطر في القِرَاءَة.',
    focusNoteEn: 'Hear sīn + hāʾ in tushimu and standalone hamza in al-qirāʾa.',
  },

  // Advanced Words
  {
    id: 'dic-adv-w1',
    level: 'advanced',
    kind: 'word',
    textAr: 'مُظَاهَرَة',
    speechTextAr: 'مظاهرة',
    englishHint: 'Demonstration',
    focusNoteAr: 'الظاء (ظ) مع مدّ الألف والهاء (هـ) قبل الراء.',
    focusNoteEn: 'Emphatic ẓāʾ (ظ) + long ā followed by hāʾ (هـ).',
  },
  {
    id: 'dic-adv-w2',
    level: 'advanced',
    kind: 'word',
    textAr: 'تَضَامُن',
    speechTextAr: 'تضامن',
    englishHint: 'Solidarity',
    focusNoteAr: 'التاء المرقّقة تليها الضاد المفخّمة ومدّ الألف.',
    focusNoteEn: 'Light tāʾ (ت) followed by emphatic ḍād (ض) and long ā.',
  },
  {
    id: 'dic-adv-w3',
    level: 'advanced',
    kind: 'word',
    textAr: 'اسْتِقْصَاء',
    speechTextAr: 'استقصاء',
    englishHint: 'Investigation / Inquiry',
    focusNoteAr: 'السين المرقّقة ثم القاف والصاد المفخّمة، وتنتهي بهمزة على السطر.',
    focusNoteEn: 'Light sīn before deep qāf + emphatic ṣād, ending in hamza on the line.',
  },
  {
    id: 'dic-adv-w4',
    level: 'advanced',
    kind: 'word',
    textAr: 'تَوَاطُؤ',
    speechTextAr: 'تواطؤ',
    englishHint: 'Collusion / Complicity',
    focusNoteAr: 'التاء المرقّقة ثم الطاء المفخّمة والهمزة المتطرفة على الواو (ؤ).',
    focusNoteEn: 'Contrast light tāʾ with emphatic ṭāʾ and final hamza on wāw (ؤ).',
  },
  // Advanced Sentences
  {
    id: 'dic-adv-s1',
    level: 'advanced',
    kind: 'sentence',
    textAr: 'الحِكْمَةُ ضَالَّةُ المُؤْمِنِ أَنَّى وَجَدَهَا',
    speechTextAr: 'الحكمة ضالة المؤمن أنى وجدها',
    englishHint: 'Wisdom is the sought treasure of the wise wherever they find it.',
    focusNoteAr: 'الضاد والمدّ في ضَالَّة، والهمزة على الواو في المُؤْمِن.',
    focusNoteEn: 'Check emphatic ḍād + long ā in ḍālla and hamza seat ؤ in al-muʾmin.',
  },
  {
    id: 'dic-adv-s2',
    level: 'advanced',
    kind: 'sentence',
    textAr: 'يَصْنَعُ الصَّمْتُ أَحْيَانًا أَثَرًا أَعْمَقَ مِنَ الكَلَامِ',
    speechTextAr: 'يصنع الصمت أحيانا أثرا أعمق من الكلام',
    englishHint: 'Silence sometimes makes a deeper impact than words.',
    focusNoteAr: 'الصاد والعين في يَصْنَع، والثاء في أَثَرًا، والعين والقاف في أَعْمَق.',
    focusNoteEn: 'Watch ṣād/ʿayn in yaṣnaʿ, thāʾ in atharan, and ʿayn/qāf in aʿmaq.',
  },
  {
    id: 'dic-adv-s3',
    level: 'advanced',
    kind: 'sentence',
    textAr: 'لَا تَنْهَ عَنْ خُلُقٍ وَتَأْتِيَ مِثْلَهُ عَارٌ عَلَيْكَ إِذَا فَعَلْتَ عَظِيمُ',
    speechTextAr: 'لا تنه عن خلق وتأتي مثله عار عليك إذا فعلت عظيم',
    englishHint: 'Do not forbid a habit while practicing it yourself; that brings shame.',
    focusNoteAr: 'الهاء في تَنْهَ، والخاء والقاف في خُلُق، والظاء في عَظِيم.',
    focusNoteEn: 'Notice soft hāʾ in tanha, deep khāʾ/qāf in khuluq, and ẓāʾ in ʿaẓīm.',
  },
  {
    id: 'dic-adv-s4',
    level: 'advanced',
    kind: 'sentence',
    textAr: 'إِنَّ المَبَادِئَ الرَّاسِخَةَ لَا تَتَزَعْزَعُ أَمَامَ الضُّغُوطِ العَابِرَةِ',
    speechTextAr: 'إن المبادئ الراسخة لا تتزعزع أمام الضغوط العابرة',
    englishHint: 'Firm principles do not waver in the face of passing pressures.',
    focusNoteAr: 'الهمزة على الياء في المَبَادِئ، والزاي والعين في تَتَزَعْزَع، والضاد والغين في الضُّغُوط.',
    focusNoteEn: 'Check hamza seat ئ in mabādiʾ, zāy/ʿayn in tatazaʿzaʿ, and ḍād/ghayn.',
  },
];

export const SOUND_ALIKE_PAIRS: SoundAlikePair[] = [
  {
    id: 'pair-sawt',
    titleAr: 'صَوْت × سَوْط',
    titleEn: 'ṣawt vs. sawṭ (ص / س & ت / ط)',
    level: 'beginner',
    contrastRuleAr: 'الصاد والتاء في «صَوْت» تتبدّلان مع السين والطاء في «سَوْط» — راقب موضع التفخيم.',
    contrastRuleEn: 'Compare emphatic ṣ + light t in ṣawt (voice) with light s + emphatic ṭ in sawṭ (whip).',
    items: [
      {
        id: 'sawt',
        wordAr: 'صَوْت',
        speechTextAr: 'صوت',
        transliteration: 'ṣawt',
        meaningEn: 'Voice / Sound',
        meaningAr: 'الصوت المسموع',
        cueKey: 'voice',
        highlightChar: 'ص / ت',
      },
      {
        id: 'sawt-whip',
        wordAr: 'سَوْط',
        speechTextAr: 'سوط',
        transliteration: 'sawṭ',
        meaningEn: 'Whip / Lash',
        meaningAr: 'السوط الجلدي',
        cueKey: 'whip',
        highlightChar: 'س / ط',
      },
    ],
  },
  {
    id: 'pair-nafs-nisf',
    titleAr: 'نَفْس × نِصْف',
    titleEn: 'nafs vs. niṣf (ف / ص)',
    level: 'beginner',
    contrastRuleAr: 'انتبه لترتيب الفاء والسين في «نَفْس» مقابل الكسرة والصاد المفخّمة في «نِصْف».',
    contrastRuleEn: 'Listen closely to f-s in nafs (soul/self) versus i-ṣ-f in niṣf (half).',
    items: [
      {
        id: 'nafs',
        wordAr: 'نَفْس',
        speechTextAr: 'نفس',
        transliteration: 'nafs',
        meaningEn: 'Soul / Self / Breath',
        meaningAr: 'النَّفْس أو الذات',
        cueKey: 'breath',
        highlightChar: 'ف + س',
      },
      {
        id: 'nisf',
        wordAr: 'نِصْف',
        speechTextAr: 'نصف',
        transliteration: 'niṣf',
        meaningEn: 'Half (1/2)',
        meaningAr: 'نِصْف الشيء',
        cueKey: 'half',
        highlightChar: 'ص + ف',
      },
    ],
  },
  {
    id: 'pair-qalb-kalb',
    titleAr: 'قَلْب × كَلْب',
    titleEn: 'qalb vs. kalb (ق / ك)',
    level: 'beginner',
    contrastRuleAr: 'القاف (ق) تخرج من أقصى الحنك بتفخيم، أما الكاف (ك) فخفيفة مرقّقة.',
    contrastRuleEn: 'Deep uvular qāf (ق) in qalb (heart) contrasts with light velar kāf (ك) in kalb (dog).',
    items: [
      {
        id: 'qalb',
        wordAr: 'قَلْب',
        speechTextAr: 'قلب',
        transliteration: 'qalb',
        meaningEn: 'Heart',
        meaningAr: 'القلب النابض',
        cueKey: 'heart',
        highlightChar: 'ق',
      },
      {
        id: 'kalb',
        wordAr: 'كَلْب',
        speechTextAr: 'كلب',
        transliteration: 'kalb',
        meaningEn: 'Dog',
        meaningAr: 'الحيوان الأليف',
        cueKey: 'dog',
        highlightChar: 'ك',
      },
    ],
  },
  {
    id: 'pair-teen-tin',
    titleAr: 'طِين × تِين',
    titleEn: 'ṭīn vs. tīn (ط / ت)',
    level: 'beginner',
    contrastRuleAr: 'الطاء مفخّمة تملأ الفم في «طِين»، بينما التاء خفيفة مرقّقة في «تِين».',
    contrastRuleEn: 'Heavy emphatic ṭāʾ in ṭīn (clay) changes meaning completely from light tāʾ in tīn (fig).',
    items: [
      {
        id: 'teen-clay',
        wordAr: 'طِين',
        speechTextAr: 'طين',
        transliteration: 'ṭīn',
        meaningEn: 'Clay / Mud',
        meaningAr: 'الطين والتراب المبلّل',
        cueKey: 'clay',
        highlightChar: 'ط',
      },
      {
        id: 'tin-fig',
        wordAr: 'تِين',
        speechTextAr: 'تين',
        transliteration: 'tīn',
        meaningEn: 'Fig (fruit)',
        meaningAr: 'فاكهة التين',
        cueKey: 'fig',
        highlightChar: 'ت',
      },
    ],
  },
  {
    id: 'pair-sar-saar',
    titleAr: 'سَارَ × صَارَ',
    titleEn: 'sāra vs. ṣāra (س / ص)',
    level: 'intermediate',
    contrastRuleAr: 'السين في «سَارَ» مرقّقة وتجعل الألف خفيفة، أما الصاد في «صَارَ» فتفخّم الألف بعدها.',
    contrastRuleEn: 'Light sīn keeps the following ā bright in sāra (walked), whereas ṣād deepens it in ṣāra (became).',
    items: [
      {
        id: 'sara',
        wordAr: 'سَارَ',
        speechTextAr: 'سار',
        transliteration: 'sāra',
        meaningEn: 'He walked',
        meaningAr: 'مَشَى في الطريق',
        cueKey: 'walk',
        highlightChar: 'س',
      },
      {
        id: 'sara-became',
        wordAr: 'صَارَ',
        speechTextAr: 'صار',
        transliteration: 'ṣāra',
        meaningEn: 'He became',
        meaningAr: 'تَحَوَّلَ أو أَصْبَحَ',
        cueKey: 'become',
        highlightChar: 'ص',
      },
    ],
  },
  {
    id: 'pair-ilm-alam',
    titleAr: 'عِلْم × أَلَم',
    titleEn: 'ʿilm vs. alam (ع / أ)',
    level: 'intermediate',
    contrastRuleAr: 'العين (ع) صوت حلقي عميق، بينما الهمزة (أ) وقفة حنجرية خفيفة.',
    contrastRuleEn: 'Pharyngeal ʿayn (ع) in ʿilm (knowledge) contrasts clearly with glottal hamza (أ) in alam (pain).',
    items: [
      {
        id: 'ilm',
        wordAr: 'عِلْم',
        speechTextAr: 'علم',
        transliteration: 'ʿilm',
        meaningEn: 'Knowledge / Science',
        meaningAr: 'المعرفة والعلم',
        cueKey: 'knowledge',
        highlightChar: 'ع',
      },
      {
        id: 'alam',
        wordAr: 'أَلَم',
        speechTextAr: 'ألم',
        transliteration: 'alam',
        meaningEn: 'Pain / Ache',
        meaningAr: 'الوجع والألم',
        cueKey: 'pain',
        highlightChar: 'أ',
      },
    ],
  },
  {
    id: 'pair-zill-dhull',
    titleAr: 'ظِلّ × ذُلّ',
    titleEn: 'ẓill vs. dhull (ظ / ذ)',
    level: 'intermediate',
    contrastRuleAr: 'كلاهما يخرج من طرف اللسان، لكن الظاء (ظ) مفخّمة والذال (ذ) مرقّقة.',
    contrastRuleEn: 'Both are interdental, yet emphatic ẓāʾ (ظ) in ẓill (shadow) differs from light dhāl (ذ).',
    items: [
      {
        id: 'zill',
        wordAr: 'ظِلّ',
        speechTextAr: 'ظل',
        transliteration: 'ẓill',
        meaningEn: 'Shadow / Shade',
        meaningAr: 'الفيء والظل',
        cueKey: 'shadow',
        highlightChar: 'ظ',
      },
      {
        id: 'dhull',
        wordAr: 'ذُلّ',
        speechTextAr: 'ذل',
        transliteration: 'dhull',
        meaningEn: 'Humility / Humiliation',
        meaningAr: 'الهوان أو التذلّل',
        cueKey: 'humility',
        highlightChar: 'ذ',
      },
    ],
  },
  {
    id: 'pair-darb-dharb',
    titleAr: 'دَرْب × ضَرْب',
    titleEn: 'darb vs. ḍarb (د / ض)',
    level: 'intermediate',
    contrastRuleAr: 'الدال في «دَرْب» مرقّقة خفيفة، والضاد في «ضَرْب» مفخّمة عميقة.',
    contrastRuleEn: 'Light dāl (د) in darb (path) vs. heavy emphatic ḍād (ض) in ḍarb (strike / multiply).',
    items: [
      {
        id: 'darb',
        wordAr: 'دَرْب',
        speechTextAr: 'درب',
        transliteration: 'darb',
        meaningEn: 'Path / Trail',
        meaningAr: 'الطريق والمسار',
        cueKey: 'trail',
        highlightChar: 'د',
      },
      {
        id: 'darb-strike',
        wordAr: 'ضَرْب',
        speechTextAr: 'ضرب',
        transliteration: 'ḍarb',
        meaningEn: 'Strike / Multiplication',
        meaningAr: 'الضَّرْب',
        cueKey: 'strike',
        highlightChar: 'ض',
      },
    ],
  },
  {
    id: 'pair-hulm-halum',
    titleAr: 'حُلْم × هَرَم',
    titleEn: 'ḥulm vs. haram (ح / هـ)',
    level: 'advanced',
    contrastRuleAr: 'الحاء (ح) تخرج باحتكاك واضح في وسط الحلق، أما الهاء (هـ) فهوائية ناعمة.',
    contrastRuleEn: 'Listen to crisp breathy ḥāʾ (ح) compared with soft airy hāʾ (هـ).',
    items: [
      {
        id: 'hulm',
        wordAr: 'حُلْم',
        speechTextAr: 'حلم',
        transliteration: 'ḥulm',
        meaningEn: 'Dream',
        meaningAr: 'الحُلْم في المنام أو الطموح',
        cueKey: 'dream',
        highlightChar: 'ح',
      },
      {
        id: 'halum',
        wordAr: 'هَلُمَّ',
        speechTextAr: 'هلم',
        transliteration: 'halumma',
        meaningEn: 'Come on! / Let us go',
        meaningAr: 'تَعَالَ وأَقْبِلْ',
        cueKey: 'come',
        highlightChar: 'هـ',
      },
    ],
  },
  {
    id: 'pair-aalim-alam',
    titleAr: 'عَالِم × عَلَم',
    titleEn: 'ʿālim vs. ʿalam (Short vs. Long Vowel)',
    level: 'advanced',
    contrastRuleAr: 'إطالة الألف بعد العين تحوّل «عَلَم» (حركة قصيرة) إلى «عَالِم» (مدّ طويل).',
    contrastRuleEn: 'Long ā after ʿayn distinguishes ʿālim (scholar) from short-vowel ʿalam (flag/landmark).',
    items: [
      {
        id: 'aalim',
        wordAr: 'عَالِم',
        speechTextAr: 'عالم',
        transliteration: 'ʿālim',
        meaningEn: 'Scholar / Scientist',
        meaningAr: 'صاحب العِلم',
        cueKey: 'scholar',
        highlightChar: 'عَا',
      },
      {
        id: 'alam-flag',
        wordAr: 'عَلَم',
        speechTextAr: 'علم',
        transliteration: 'ʿalam',
        meaningEn: 'Flag / Banner',
        meaningAr: 'الراية والعَلَم',
        cueKey: 'flag',
        highlightChar: 'عَ',
      },
    ],
  },
  {
    id: 'pair-jamal',
    titleAr: 'جَمَال × جَمَل',
    titleEn: 'jamāl vs. jamal (Short vs. Long Vowel)',
    level: 'beginner',
    contrastRuleAr: 'مدّ الألف بعد الميم يميّز «جَمَال» (حُسْن) عن «جَمَل» (الحيوان).',
    contrastRuleEn: 'Long ā in jamāl (beauty) separates it from short vowels in jamal (camel).',
    items: [
      {
        id: 'jamaal',
        wordAr: 'جَمَال',
        speechTextAr: 'جمال',
        transliteration: 'jamāl',
        meaningEn: 'Beauty',
        meaningAr: 'الحُسْن والبهاء',
        cueKey: 'beauty',
        highlightChar: 'مَا',
      },
      {
        id: 'jamal',
        wordAr: 'جَمَل',
        speechTextAr: 'جمل',
        transliteration: 'jamal',
        meaningEn: 'Camel',
        meaningAr: 'سفينة الصحراء',
        cueKey: 'camel',
        highlightChar: 'مَ',
      },
    ],
  },
  {
    id: 'pair-hazm-hazam',
    titleAr: 'حَزْم × هَزْم',
    titleEn: 'ḥazm vs. hazm (ح / هـ)',
    level: 'intermediate',
    contrastRuleAr: 'الحاء الحلقية في «حَزْم» تختلف عن الهاء الهوائية الخفيفة في «هَزْم».',
    contrastRuleEn: 'Crisp pharyngeal ḥāʾ in ḥazm (resolve) contrasts with airy hāʾ in hazm (defeat).',
    items: [
      {
        id: 'hazm',
        wordAr: 'حَزْم',
        speechTextAr: 'حزم',
        transliteration: 'ḥazm',
        meaningEn: 'Firmness / Resolve',
        meaningAr: 'العزم والانضباط',
        cueKey: 'strike',
        highlightChar: 'ح',
      },
      {
        id: 'hazam',
        wordAr: 'هَزْم',
        speechTextAr: 'هزم',
        transliteration: 'hazm',
        meaningEn: 'Defeating / Routing',
        meaningAr: 'الغَلَبة والهَزْم',
        cueKey: 'breath',
        highlightChar: 'هـ',
      },
    ],
  },
  {
    id: 'pair-qadr-qadar',
    titleAr: 'قَدْر × قَدَر',
    titleEn: 'qadr vs. qadar (Sukūn vs. Fatḥa)',
    level: 'intermediate',
    contrastRuleAr: 'السكون على الدال في «قَدْر» مقابل الفتحة في «قَدَر» يغيّر المعنى والإيقاع.',
    contrastRuleEn: 'A silent dāl in qadr (worth/measure) vs. open vowel a in qadar (destiny).',
    items: [
      {
        id: 'qadr',
        wordAr: 'قَدْر',
        speechTextAr: 'قدر',
        transliteration: 'qadr',
        meaningEn: 'Worth / Extent',
        meaningAr: 'القيمة والمقدار',
        cueKey: 'half',
        highlightChar: 'دْ',
      },
      {
        id: 'qadar',
        wordAr: 'قَدَر',
        speechTextAr: 'قدر',
        transliteration: 'qadar',
        meaningEn: 'Destiny / Fate',
        meaningAr: 'القضاء والقدر',
        cueKey: 'trail',
        highlightChar: 'دَ',
      },
    ],
  },
  {
    id: 'pair-shakk-shaqq',
    titleAr: 'شَكّ × شَقّ',
    titleEn: 'shakk vs. shaqq (ك / ق)',
    level: 'advanced',
    contrastRuleAr: 'الكاف المشدّدة المرقّقة في «شَكّ» مقابل القاف المشدّدة المفخّمة في «شَقّ».',
    contrastRuleEn: 'Doubled light kāf in shakk (doubt) vs. doubled deep uvular qāf in shaqq (crack/split).',
    items: [
      {
        id: 'shakk',
        wordAr: 'شَكّ',
        speechTextAr: 'شك',
        transliteration: 'shakk',
        meaningEn: 'Doubt / Uncertainty',
        meaningAr: 'الريب وعدم اليقين',
        cueKey: 'vocab',
        highlightChar: 'كّ',
      },
      {
        id: 'shaqq',
        wordAr: 'شَقّ',
        speechTextAr: 'شق',
        transliteration: 'shaqq',
        meaningEn: 'Crack / Hardship / Splitting',
        meaningAr: 'الصدع أو المشقة',
        cueKey: 'strike',
        highlightChar: 'قّ',
      },
    ],
  },
  {
    id: 'pair-nazara-nadhara',
    titleAr: 'نَظَرَ × نَذَرَ',
    titleEn: 'naẓara vs. nadhara (ظ / ذ)',
    level: 'advanced',
    contrastRuleAr: 'الظاء المفخّمة في «نَظَرَ» مقابل الذال المرقّقة في «نَذَرَ» مع نفس مخرج اللسان.',
    contrastRuleEn: 'Emphatic interdental ẓāʾ in naẓara (looked) vs. light interdental dhāl in nadhara (vowed).',
    items: [
      {
        id: 'nazara',
        wordAr: 'نَظَرَ',
        speechTextAr: 'نظر',
        transliteration: 'naẓara',
        meaningEn: 'He looked / Considered',
        meaningAr: 'أَبْصَرَ وتأمّل',
        cueKey: 'shadow',
        highlightChar: 'ظ',
      },
      {
        id: 'nadhara',
        wordAr: 'نَذَرَ',
        speechTextAr: 'نذر',
        transliteration: 'nadhara',
        meaningEn: 'He vowed / Dedicated',
        meaningAr: 'أَوْجَبَ على نفسه عهداً',
        cueKey: 'root',
        highlightChar: 'ذ',
      },
    ],
  },
];

export const LISTEN_CHOOSE_ITEMS: ListenChooseItem[] = [
  // Beginner
  {
    id: 'lc-beg-1',
    level: 'beginner',
    audioTextAr: 'مِنْ فَضْلِكَ، أَيْنَ المَكْتَبَةُ القَرِيبَةُ؟',
    speechTextAr: 'من فضلك، أين المكتبة القريبة؟',
    promptTypeAr: 'استمع للسؤال واختر المعنى الصحيح',
    promptTypeEn: 'Listen to the question and choose the closest meaning',
    options: [
      { textEn: 'Excuse me, where is the nearby library?' },
      { textEn: 'When does the train arrive at the station?' },
      { textEn: 'How much does this coffee cup cost?' },
      { textEn: 'Please open the window in the room.' },
    ],
    correctIndex: 0,
    explanationAr: 'السؤال يطلب موقع «المكتبة القريبة» بأدب باستخدام «مِنْ فَضْلِكَ».',
    explanationEn: '«مِنْ فَضْلِكَ، أَيْنَ المَكْتَبَةُ القَرِيبَةُ؟» asks politely for the nearby library.',
  },
  {
    id: 'lc-beg-2',
    level: 'beginner',
    audioTextAr: 'كَيْفَ حَالُكَ اليَوْمَ؟',
    speechTextAr: 'كيف حالك اليوم؟',
    promptTypeAr: 'استمع للعبارة واختر الردَّ الأنسب',
    promptTypeEn: 'Listen and pick the most natural Arabic reply',
    options: [
      { textAr: 'بِخَيْرٍ، الحَمْدُ لِلَّهِ! شُكْرًا لَكَ.', textEn: 'I am doing well, thank you!' },
      { textAr: 'المَكْتَبَةُ كَبِيرَةٌ جِدًّا.', textEn: 'The library is very big.' },
      { textAr: 'غَدًا صَبَاحًا بِإِذْنِ اللَّهِ.', textEn: 'Tomorrow morning.' },
      { textAr: 'أَسْكُنُ قُرْبَ الحَدِيقَةِ.', textEn: 'I live near the park.' },
    ],
    correctIndex: 0,
    explanationAr: 'السؤال «كَيْفَ حَالُكَ اليَوْمَ؟» يُجاب عنه عادةً بـ «بِخَيْرٍ، الحَمْدُ لِلَّهِ!».',
    explanationEn: 'When someone asks «كَيْفَ حَالُكَ اليَوْمَ؟», «بِخَيْرٍ، الحَمْدُ لِلَّهِ» is the natural response.',
  },
  {
    id: 'lc-beg-3',
    level: 'beginner',
    audioTextAr: 'أُرِيدُ كُوبَ شَايٍ بِالنَّعْنَاعِ مِنْ فَضْلِكَ',
    speechTextAr: 'أريد كوب شاي بالنعناع من فضلك',
    promptTypeAr: 'استمع للجملة واختر المعنى الصحيح',
    promptTypeEn: 'Listen carefully and choose the matching meaning',
    options: [
      { textEn: 'I would like a cup of mint tea, please.' },
      { textEn: 'I forgot my notebook on the desk.' },
      { textEn: 'I prefer cold water in the evening.' },
      { textEn: 'The restaurant opens at nine o’clock.' },
    ],
    correctIndex: 0,
    explanationAr: '«كُوبَ شَايٍ بِالنَّعْنَاعِ» تعني كوب شاي بنكهة النعناع.',
    explanationEn: '«كُوبَ شَايٍ بِالنَّعْنَاعِ» means a cup of mint tea.',
  },

  // Intermediate
  {
    id: 'lc-int-1',
    level: 'intermediate',
    audioTextAr: 'هَلْ يُمْكِنُنَا تَأْجِيلُ الِاجْتِمَاعِ إِلَى صَبَاحِ الغَدِ؟',
    speechTextAr: 'هل يمكننا تأجيل الاجتماع إلى صباح الغد؟',
    promptTypeAr: 'استمع للطلب واختر الردَّ المناسب',
    promptTypeEn: 'Listen to the request and choose the best response',
    options: [
      { textAr: 'بِالتَّأْكِيدِ، السَّاعَةُ العَاشِرَةُ صَبَاحًا مُنَاسِبَةٌ لِي.', textEn: 'Certainly, 10 a.m. works for me.' },
      { textAr: 'اشْتَرَيْتُ قَمِيصًا أَزْرَقَ أَمْسِ.', textEn: 'I bought a blue shirt yesterday.' },
      { textAr: 'الطَّقْسُ حَارٌّ فِي هَذَا الشَّهْرِ.', textEn: 'The weather is hot this month.' },
      { textAr: 'أَعْجَبَنِي الفِيلْمُ الوَثَائِقِيُّ كَثِيرًا.', textEn: 'I liked the documentary a lot.' },
    ],
    correctIndex: 0,
    explanationAr: 'السؤال يقترح تأجيل الاجتماع إلى صباح الغد، والردّ الأنسب هو تأكيد الموعد المناسب.',
    explanationEn: 'The speaker asks to reschedule the meeting to tomorrow morning.',
  },
  {
    id: 'lc-int-2',
    level: 'intermediate',
    audioTextAr: 'رَغْمَ ازْدِحَامِ الطَّرِيقِ، وَصَلْنَا قَبْلَ بَدْءِ النَّدْوَةِ',
    speechTextAr: 'رغم ازدحام الطريق، وصلنا قبل بدء الندوة',
    promptTypeAr: 'استمع واختر المعنى الأدق',
    promptTypeEn: 'Listen and choose the accurate summary',
    options: [
      { textEn: 'Despite heavy traffic, we arrived before the seminar began.' },
      { textEn: 'Because of the rain, the seminar was canceled early.' },
      { textEn: 'We missed the bus and stayed at the hotel.' },
      { textEn: 'The speaker arrived an hour after everyone left.' },
    ],
    correctIndex: 0,
    explanationAr: '«رَغْمَ ازْدِحَامِ الطَّرِيقِ» تعني رغم الازدحام، و«وَصَلْنَا قَبْلَ بَدْءِ النَّدْوَةِ» أي قبل البداية.',
    explanationEn: '«رغم ازدحام الطريق» = despite traffic; «قبل بدء الندوة» = before the seminar started.',
  },
  {
    id: 'lc-int-3',
    level: 'intermediate',
    audioTextAr: 'أَعْتَذِرُ عَنِ التَّأَخُّرِ، فَقَدْ كَانَ المَرُورُ مُتَوَقِّفًا بِسَبَبِ الأَمْطَارِ',
    speechTextAr: 'أعتذر عن التأخر، فقد كان المرور متوقفا بسبب الأمطار',
    promptTypeAr: 'استمع للعبارة واختر الردَّ المناسب',
    promptTypeEn: 'Listen to the apology and pick the most natural reply',
    options: [
      { textAr: 'لَا بَأْسَ عَلَيْكَ، الأَهَمُّ أَنَّكَ وَصَلْتَ سَالِمًا.', textEn: 'No problem at all — what matters is you arrived safely.' },
      { textAr: 'الشَّمْسُ سَاطِعَةٌ فِي الشَّاطِئِ.', textEn: 'The sun is bright at the beach.' },
      { textAr: 'أُفَضِّلُ القَهْوَةَ السَّادَةَ بَعْدَ الغَدَاءِ.', textEn: 'I prefer black coffee after lunch.' },
      { textAr: 'اشْتَرَيْتُ تَذْكِرَةَ السَّفَرِ أَمْسِ.', textEn: 'I bought the travel ticket yesterday.' },
    ],
    correctIndex: 0,
    explanationAr: 'عندما يعتذر المتحدث عن التأخر بسبب المطر، فالرّدّ الطبيعي اللطيف هو «لَا بَأْسَ عَلَيْكَ...».',
    explanationEn: 'A warm reply to an apology for traffic delay is «لا بأس عليك، المهم أنك وصلت سالماً».',
  },
  {
    id: 'lc-int-4',
    level: 'intermediate',
    audioTextAr: 'يُفَضَّلُ مُرَاجَعَةُ المُفْرَدَاتِ الصَّعْبَةِ قَبْلَ النَّوْمِ لِتَثْبِيتِهَا فِي الذَّاكِرَةِ',
    speechTextAr: 'يفضل مراجعة المفردات الصعبة قبل النوم لتثبيتها في الذاكرة',
    promptTypeAr: 'استمع للنصيحة واختر المعنى الصحيح',
    promptTypeEn: 'Listen to the study advice and choose the right meaning',
    options: [
      { textEn: 'Reviewing difficult vocabulary before sleep helps anchor it in memory.' },
      { textEn: 'Avoid reading any Arabic texts during the evening hours.' },
      { textEn: 'Only memorize words once a month without repeating them.' },
      { textEn: 'Writing fast is more important than understanding word meanings.' },
    ],
    correctIndex: 0,
    explanationAr: '«مُرَاجَعَةُ المُفْرَدَاتِ الصَّعْبَةِ قَبْلَ النَّوْمِ» تعين على تثبيتها في الذاكرة.',
    explanationEn: 'Key phrase: «لتثبيتها في الذاكرة» = to anchor them in memory.',
  },
  {
    id: 'lc-int-5',
    level: 'intermediate',
    audioTextAr: 'مَا رَأْيُكَ فِي تَقْسِيمِ المَهَامِّ بَيْنَنَا حَتَّى نُنْجِزَ التَّقْرِيرَ اليَوْمَ؟',
    speechTextAr: 'ما رأيك في تقسيم المهام بيننا حتى ننجز التقرير اليوم؟',
    promptTypeAr: 'استمع للاقتراح واختر الفكرة المقصودة',
    promptTypeEn: 'Listen to the proposal and choose what the speaker suggests',
    options: [
      { textEn: 'Dividing the tasks between us so we can finish the report today.' },
      { textEn: 'Postponing the report until the end of next week.' },
      { textEn: 'Asking another department to write the introduction.' },
      { textEn: 'Printing extra copies before editing the draft.' },
    ],
    correctIndex: 0,
    explanationAr: '«تَقْسِيمِ المَهَامِّ بَيْنَنَا حَتَّى نُنْجِزَ التَّقْرِيرَ» يعني توزيع العمل لإتمامه اليوم.',
    explanationEn: '«تقسيم المهام بيننا» means splitting tasks; «ننجز التقرير اليوم» means finishing the report today.',
  },

  // Advanced
  {
    id: 'lc-adv-1',
    level: 'advanced',
    audioTextAr: 'لَا تَقِسْ قِيمَةَ الفِكْرَةِ بِسُرْعَةِ انْتِشَارِهَا، بَلْ بِعُمْقِ أَثَرِهَا',
    speechTextAr: 'لا تقس قيمة الفكرة بسرعة انتشارها، بل بعمق أثرها',
    promptTypeAr: 'استمع للعبارة واختر الفكرة الرئيسة',
    promptTypeEn: 'Listen and pick the core meaning of the statement',
    options: [
      { textEn: 'Measure an idea by the depth of its impact, not how fast it spreads.' },
      { textEn: 'Fast-spreading ideas are always the most accurate ones.' },
      { textEn: 'Keep good ideas private rather than sharing them with others.' },
      { textEn: 'Time diminishes the value of every written book.' },
    ],
    correctIndex: 0,
    explanationAr: 'العبارة تقارن بين «سرعة الانتشار» و«عمق الأثر»، وتُرجِّح عمق الأثر.',
    explanationEn: 'It contrasts rapid popularity («سرعة انتشارها») with lasting depth («عمق أثرها»).',
  },
  {
    id: 'lc-adv-2',
    level: 'advanced',
    audioTextAr: 'أَثْمَنُ مَا يُقَدِّمُهُ الحِوَارُ الصَّادِقُ هُوَ تَوْسِيعُ أُفُقِ الفَهْمِ المُتَبَادَلِ',
    speechTextAr: 'أثمن ما يقدمه الحوار الصادق هو توسيع أفق الفهم المتبادل',
    promptTypeAr: 'استمع واختر المعنى الصحيح',
    promptTypeEn: 'Listen and select the faithful English meaning',
    options: [
      { textEn: 'The greatest gift of sincere dialogue is widening mutual understanding.' },
      { textEn: 'Silent observation prevents unnecessary debate.' },
      { textEn: 'Every debate requires strict formal rules.' },
      { textEn: 'Travel teaches more than conversation does.' },
    ],
    correctIndex: 0,
    explanationAr: '«أَثْمَنُ مَا يُقَدِّمُهُ الحِوَارُ الصَّادِقُ» = أغلى ما يمنحه الحوار الجاد وهو توسيع الفهم المشترك.',
    explanationEn: 'Key phrase: «توسيع أفق الفهم المتبادل» (widening the horizon of mutual understanding).',
  },
  {
    id: 'lc-adv-3',
    level: 'advanced',
    audioTextAr: 'إِنَّ الِاخْتِلَافَ فِي الرَّأْيِ لَا يُفْسِدُ الوُدَّ مَا دَامَ مَحْكُومًا بِآدَابِ الاسْتِمَاعِ',
    speechTextAr: 'إن الاختلاف في الرأي لا يفسد الود ما دام محكوما بآداب الاستماع',
    promptTypeAr: 'استمع للعبارة واختر المعنى الأدق',
    promptTypeEn: 'Listen to the nuanced statement and select its core meaning',
    options: [
      { textEn: 'Differences of opinion need not spoil goodwill when guided by respectful listening.' },
      { textEn: 'People who agree quickly never need to discuss complex topics.' },
      { textEn: 'Public debates always weaken personal friendships over time.' },
      { textEn: 'Silence is preferable whenever two viewpoints diverge.' },
    ],
    correctIndex: 0,
    explanationAr: 'العبارة تؤكّد أن الاختلاف الفكري يحفظ المودة إذا التزم الطرفان بأدب الإنصات.',
    explanationEn: '«لا يفسد الود» = does not spoil affection; «آداب الاستماع» = etiquette of attentive listening.',
  },
  {
    id: 'lc-adv-4',
    level: 'advanced',
    audioTextAr: 'قَدْ يَخْتَصِرُ مِثَالٌ وَاضِحٌ صَفَحَاتٍ طِوَالًا مِنَ الشَّرْحِ المُجَرَّدِ',
    speechTextAr: 'قد يختصر مثال واضح صفحات طوالا من الشرح المجرد',
    promptTypeAr: 'استمع واختر المغزى الصحيح',
    promptTypeEn: 'Listen carefully and choose the intended takeaway',
    options: [
      { textEn: 'One clear example can summarize pages of abstract explanation.' },
      { textEn: 'Long books are always clearer than brief spoken summaries.' },
      { textEn: 'Abstract theory should avoid real-world illustrations.' },
      { textEn: 'Writing examples takes more pages than theoretical rules.' },
    ],
    correctIndex: 0,
    explanationAr: '«يَخْتَصِرُ مِثَالٌ وَاضِحٌ» = يوجز المثالُ الدقيقُ كثيراً من الشرح النظري المجرد.',
    explanationEn: '«يختصر مثال واضح» = a clear example condenses; «الشرح المجرد» = abstract explanation.',
  },
  {
    id: 'lc-adv-5',
    level: 'advanced',
    audioTextAr: 'كُلَّمَا اتَّسَعَتْ حَصِيلَتُكَ اللُّغَوِيَّةُ ازْدَادَتْ قُدْرَتُكَ عَلَى التَّعْبِيرِ الدَّقِيقِ عَنِ المَعَانِي الدَّقِيقَةِ',
    speechTextAr: 'كلما اتسعت حصيلتك اللغوية ازدادت قدرتك على التعبير الدقيق عن المعاني الدقيقة',
    promptTypeAr: 'استمع للعبارة واختر المعنى المطابق',
    promptTypeEn: 'Listen and choose the matching interpretation',
    options: [
      { textEn: 'The broader your vocabulary grows, the better you express subtle nuances.' },
      { textEn: 'Speaking rapidly is the surest sign of linguistic fluency.' },
      { textEn: 'Memorizing grammar tables replaces reading authentic literature.' },
      { textEn: 'Short phrases rarely convey precise emotional meaning.' },
    ],
    correctIndex: 0,
    explanationAr: '«اتَّسَعَتْ حَصِيلَتُكَ اللُّغَوِيَّةُ» ترتبط طردياً بالقدرة على التعبير الدقيق.',
    explanationEn: '«حصيلتك اللغوية» = your lexical repertoire; «المعاني الدقيقة» = subtle nuances.',
  },
];

export const SENTENCE_READING_ITEMS: SentenceReadingItem[] = [
  {
    id: 'sr-beg-1',
    level: 'beginner',
    sentenceAr: 'أَذْهَبُ إِلَى المَدْرَسَةِ كُلَّ صَبَاحٍ مَعَ أَخِي',
    transliteration: 'adhhabu ilā l-madrasati kulla ṣabāḥin maʿa akhī',
    english: 'I go to school every morning with my brother.',
    rhythmTipAr: 'صِلِ الكلمات بانسيابية، وحافظ على الذال في أَذْهَبُ والصاد في صَبَاح.',
    rhythmTipEn: 'Flow smoothly across words and keep ذ (dh) and ص (ṣ) crisp.',
  },
  {
    id: 'sr-beg-2',
    level: 'beginner',
    sentenceAr: 'السَّمَاءُ صَافِيَةٌ وَالهَوَاءُ لَطِيفٌ فِي الحَدِيقَةِ',
    transliteration: 'as-samāʾu ṣāfiyatun wa-l-hawāʾu laṭīfun fī l-ḥadīqa',
    english: 'The sky is clear and the breeze is gentle in the garden.',
    rhythmTipAr: 'ميّز بين السين المشددة في السَّمَاء والصاد في صَافِيَة.',
    rhythmTipEn: 'Contrast light sun-letter sīn in as-samāʾ with heavy ṣād in ṣāfiya.',
  },
  {
    id: 'sr-int-1',
    level: 'intermediate',
    sentenceAr: 'أُخَصِّصُ نِصْفَ سَاعَةٍ كُلَّ مَسَاءٍ لِلِاسْتِمَاعِ وَالقِرَاءَةِ الجَهْرِيَّةِ',
    transliteration: 'ukhaṣṣiṣu niṣfa sāʿatin kulla masāʾin li-l-istimāʿi wa-l-qirāʾati l-jahrīya',
    english: 'I dedicate half an hour every evening to listening and reading aloud.',
    rhythmTipAr: 'انتبه لتفخيم الصاد المشددة في أُخَصِّصُ، والهمزة في القِرَاءَة.',
    rhythmTipEn: 'Articulate doubled ṣād in ukhaṣṣiṣu and keep natural pauses around commas.',
  },
  {
    id: 'sr-int-2',
    level: 'intermediate',
    sentenceAr: 'تُسَاعِدُ النُّزْهَةُ الصَّبَاحِيَّةُ عَلَى صَفَاءِ الذِّهْنِ وَتَجْدِيدِ النَّشَاطِ',
    transliteration: 'tusāʿidu n-nuzhatu ṣ-ṣabāḥīyatu ʿalā ṣafāʾi dh-dhihni wa-tajdīdi n-nashāṭ',
    english: 'A morning walk helps clear the mind and renew energy.',
    rhythmTipAr: 'وضّح الذال في الذِّهْن والطاء الموقوفة في النَّشَاط.',
    rhythmTipEn: 'Keep dhāl clear in adh-dhihn and end sharply on emphatic ṭāʾ in an-nashāṭ.',
  },
  {
    id: 'sr-int-3',
    level: 'intermediate',
    sentenceAr: 'عِنْدَمَا نَتَبَادَلُ الخِبْرَاتِ بِصِدْقٍ نَخْتَصِرُ طَرِيقًا طَوِيلًا مِنَ التَّجْرِبَةِ',
    transliteration: 'ʿindamā natabādalu l-khibirāti bi-ṣidqin nakhtaṣiru ṭarīqan ṭawīlan mina t-tajriba',
    english: 'When we share experiences sincerely, we shorten a long road of trial and error.',
    rhythmTipAr: 'وازن بين الصاد في بِصِدْق ونَخْتَصِر، والطاء في طَرِيقًا وطَوِيلًا.',
    rhythmTipEn: 'Project crisp ṣād in bi-ṣidq/nakhtaṣiru and emphatic ṭāʾ in ṭarīqan ṭawīlan.',
  },
  {
    id: 'sr-int-4',
    level: 'intermediate',
    sentenceAr: 'لَا يَكْفِي حِفْظُ الكَلِمَاتِ مُفْرَدَةً دُونَ سَمَاعِهَا فِي جُمَلٍ حَيَّةٍ',
    transliteration: 'lā yakfī ḥifẓu l-kalimāti mufradatan dūna samāʿihā fī jumalin ḥayya',
    english: 'Memorizing isolated words is not enough without hearing them in living sentences.',
    rhythmTipAr: 'أَظهِر الحاء والظاء في حِفْظ، والشدة والياء في حَيَّة.',
    rhythmTipEn: 'Articulate ḥāʾ + ẓāʾ cleanly in ḥifẓ and pause naturally at sentence end.',
  },
  {
    id: 'sr-adv-1',
    level: 'advanced',
    sentenceAr: 'تَتَجَلَّى فَصَاحَةُ المُتَحَدِّثِ فِي حُسْنِ اخْتِيَارِ الأَلْفَاظِ وَاتِّزَانِ الإِيقَاعِ',
    transliteration: 'tatajallā faṣāḥatu l-mutaḥaddithi fī ḥusni khtiyāri l-alfāẓi wa-ttizāni l-īqāʿ',
    english: 'A speaker’s eloquence shines through careful word choice and balanced cadence.',
    rhythmTipAr: 'راقب الصاد والحاء في فَصَاحَة، والظاء في الأَلْفَاظ، والقاف في الإِيقَاع.',
    rhythmTipEn: 'Honor both emphatic consonants (ṣād, ẓāʾ) and balanced rhythmic phrasing.',
  },
  {
    id: 'sr-adv-2',
    level: 'advanced',
    sentenceAr: 'مَنْ أَتْقَنَ الإصْغَاءَ إِلَى الآخَرِينَ أَدْرَكَ مَا تَعْجَزُ عَنْهُ العِبَارَاتُ السَّرِيعَةُ',
    transliteration: 'man atqana l-iṣghāʾa ilā l-ākharīna adraka mā taʿjazu ʿanhu l-ʿibārātu s-sarīʿa',
    english: 'Whoever masters attentive listening grasps what hurried words overlook.',
    rhythmTipAr: 'فرّق بين القاف والتاء في أَتْقَنَ، والصاد والغين في الإِصْغَاء.',
    rhythmTipEn: 'Project crisp qāf in atqana and smooth transition from ṣād to ghayn in al-iṣghāʾ.',
  },
  {
    id: 'sr-adv-3',
    level: 'advanced',
    sentenceAr: 'يَصْنَعُ الأُسْلُوبُ الرَّزِينُ جِسْرًا مِنَ الثِّقَةِ بَيْنَ الكَاتِبِ وَقَارِئِهِ',
    transliteration: 'yaṣnaʿu l-uslūbu r-razīnu jisran mina th-thiqati bayna l-kātibi wa-qāriʾih',
    english: 'A composed style builds a bridge of trust between writer and reader.',
    rhythmTipAr: 'انتبه للصاد والعين في يَصْنَع، والثاء المشددة في الثِّقَة، والهمزة في قَارِئِهِ.',
    rhythmTipEn: 'Balance emphatic ṣād in yaṣnaʿ with interdental thāʾ in ath-thiqa.',
  },
  {
    id: 'sr-adv-4',
    level: 'advanced',
    sentenceAr: 'إِنَّ التَّأَنِّيَ فِي إِصْدَارِ الأَحْكَامِ يَصُونُ الفِكْرَ مِنَ التَّسَرُّعِ وَالشَّطَطِ',
    transliteration: 'inna t-taʾanniya fī iṣdāri l-aḥkāmi yaṣūnu l-fikra mina t-tasarruʿi wa-sh-shaṭaṭ',
    english: 'Deliberation in forming judgments protects thought from haste and excess.',
    rhythmTipAr: 'ميّز الصاد في إِصْدَار ويَصُون، والطاء المكرّرة في الشَّطَط.',
    rhythmTipEn: 'Keep ṣād steady across iṣdār/yaṣūn and finish crisply on double ṭāʾ in ash-shaṭaṭ.',
  },
];

export const FREE_SPEAKING_PROMPT_IDEAS: FreeSpeakingPromptIdea[] = [
  {
    id: 'idea-self',
    titleAr: 'عرّف بنفسك',
    titleEn: 'Introduce yourself',
    hintAr: 'اذكر اسمك، مدينتك، وما تحب أن تفعله في وقت فراغك.',
  },
  {
    id: 'idea-day',
    titleAr: 'تحدّث عن يومك',
    titleEn: 'Talk about your day',
    hintAr: 'صف ماذا فعلت اليوم أو ماذا تخطّط أن تفعل مساءً.',
  },
  {
    id: 'idea-story',
    titleAr: 'احكِ قصة قصيرة',
    titleEn: 'Tell a short story',
    hintAr: 'اروِ موقفاً جميلاً أو رحلةً لا تنساها.',
  },
  {
    id: 'idea-news',
    titleAr: 'شارك خبراً أو رأياً',
    titleEn: 'Share news or an opinion',
    hintAr: 'تحدّث عن خبر لفت انتباهك أو كتابٍ أو فيلم أعجبك.',
  },
];
