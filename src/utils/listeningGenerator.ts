import {
  DictationTargetItem,
  ListenChooseItem,
  RepeatTargetItem,
  SentenceReadingItem,
  SoundAlikeCueKey,
  SoundAlikePair,
} from '../data/listeningPronunciationData';
import { Lesson, ProficiencyLevel, VocabCard } from '../types/arabic';
import {
  applySmartPartialTashkeel,
  stripFinalIrabForSpeech,
  stripTashkeel,
} from './arabic';

const CONFUSABLE_PAIR_GROUPS: Array<{
  chars: Set<string>;
  ruleAr: string;
  ruleEn: string;
}> = [
  {
    chars: new Set(['س', 'ص']),
    ruleAr: 'الفرق بين السين المرقّقة (س) والصاد المفخّمة (ص) يغيّر جرس الكلمة ومعناها.',
    ruleEn: 'Contrast light sīn (س) with emphatic ṣād (ص) — notice how emphasis deepens the vowel.',
  },
  {
    chars: new Set(['ت', 'ط']),
    ruleAr: 'التاء مرقّقة خفيفة (ت)، بينما الطاء مفخّمة عميقة (ط).',
    ruleEn: 'Light tāʾ (ت) contrasts with heavy emphatic ṭāʾ (ط).',
  },
  {
    chars: new Set(['د', 'ض']),
    ruleAr: 'الدال (د) خفيفة مرقّقة، والضاد (ض) مفخّمة تملأ الفم.',
    ruleEn: 'Compare light dāl (د) with heavy emphatic ḍād (ض).',
  },
  {
    chars: new Set(['ذ', 'ز', 'ظ']),
    ruleAr: 'راقب الفارق بين الذال (ذ) والزاي (ز) والظاء المفخّمة (ظ).',
    ruleEn: 'Distinguish interdental dhāl (ذ), sibilant zāy (ز), and emphatic ẓāʾ (ظ).',
  },
  {
    chars: new Set(['ث', 'س', 'ت']),
    ruleAr: 'الثاء اللثوية (ث) تخرج من طرف اللسان بخلاف السين (س) أو التاء (ت).',
    ruleEn: 'Keep interdental thāʾ (ث) distinct from sīn (س) and tāʾ (ت).',
  },
  {
    chars: new Set(['ه', 'ح', 'ة']),
    ruleAr: 'الحاء (ح) تخرج باحتكاك واضح في الحلق، أما الهاء (هـ) فهوائية ناعمة.',
    ruleEn: 'Breathy pharyngeal ḥāʾ (ح) contrasts with soft airy hāʾ (هـ).',
  },
  {
    chars: new Set(['ء', 'أ', 'إ', 'آ', 'ؤ', 'ئ', 'ع', 'ا']),
    ruleAr: 'العين (ع) صوت حلقي عميق بخلاف الهمزة (ء / أ) الحنجرية.',
    ruleEn: 'Pharyngeal ʿayn (ع) differs sharply from glottal hamza (ء / أ).',
  },
  {
    chars: new Set(['ق', 'ك']),
    ruleAr: 'القاف (ق) عميقة من أقصى اللسان، والكاف (ك) خفيفة مرقّقة.',
    ruleEn: 'Deep uvular qāf (ق) contrasts with light velar kāf (ك).',
  },
  {
    chars: new Set(['خ', 'غ', 'ح']),
    ruleAr: 'انتبه لمخرج الحروف الحلقية المتجاورة (خ / غ / ح).',
    ruleEn: 'Listen closely to adjacent throat consonants (خ / غ / ح).',
  },
];

const ARABIC_TRANSLIT_MAP: Record<string, string> = {
  أ: 'a',
  إ: 'i',
  آ: 'ā',
  ا: 'ā',
  ب: 'b',
  ت: 't',
  ث: 'th',
  ج: 'j',
  ح: 'ḥ',
  خ: 'kh',
  د: 'd',
  ذ: 'dh',
  ر: 'r',
  ز: 'z',
  س: 's',
  ش: 'sh',
  ص: 'ṣ',
  ض: 'ḍ',
  ط: 'ṭ',
  ظ: 'ẓ',
  ع: 'ʿ',
  غ: 'gh',
  ف: 'f',
  ق: 'q',
  ك: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
  ه: 'h',
  ة: 'a',
  و: 'w',
  ي: 'y',
  ى: 'ā',
  ء: 'ʾ',
  ؤ: 'ʾ',
  ئ: 'ʾ',
  '\u064E': 'a',
  '\u064F': 'u',
  '\u0650': 'i',
  '\u064B': 'an',
  '\u064C': 'un',
  '\u064D': 'in',
};

export function approximateArabicTransliteration(textAr: string): string {
  const words = textAr.trim().split(/\s+/).filter(Boolean).slice(0, 14);
  return words
    .map((w) => {
      let out = '';
      const chars = [...w.replace(/[«»"'()[\]{}.,،؛:؟!]/g, '')];
      for (let i = 0; i < chars.length; i++) {
        const ch = chars[i];
        if (ch === '\u0651' && out.length > 0) {
          out += out[out.length - 1];
          continue;
        }
        if (ch === '\u0652') continue;
        out += ARABIC_TRANSLIT_MAP[ch] ?? '';
      }
      return out;
    })
    .filter(Boolean)
    .join(' ');
}

function toCleanBareArabic(text: string): string {
  return stripTashkeel(text)
    .replace(/\u0640/g, '')
    .replace(/[«»"'()[\]{}.,،؛:؟!\-—]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripLeadingAl(bare: string): string {
  return bare.startsWith('ال') && bare.length > 4 ? bare.slice(2) : bare;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function inferSemanticCueKey(meaningEn: string, fallback: SoundAlikeCueKey = 'vocab'): SoundAlikeCueKey {
  const lower = meaningEn.toLowerCase();
  if (/\b(heart|love|feeling)\b/.test(lower)) return 'heart';
  if (/\b(book|read|knowledge|science|study|school|library)\b/.test(lower)) return 'knowledge';
  if (/\b(voice|sound|speak|speech|call)\b/.test(lower)) return 'voice';
  if (/\b(walk|go|travel|step|run)\b/.test(lower)) return 'walk';
  if (/\b(road|path|street|way|trail)\b/.test(lower)) return 'trail';
  if (/\b(dream|sleep|hope)\b/.test(lower)) return 'dream';
  if (/\b(pain|ache|sick|hurt)\b/.test(lower)) return 'pain';
  if (/\b(scholar|teacher|professor|scientist)\b/.test(lower)) return 'scholar';
  if (/\b(flag|banner|nation)\b/.test(lower)) return 'flag';
  if (/\b(beauty|pretty|nice|beautiful)\b/.test(lower)) return 'beauty';
  if (/\b(shadow|shade|dark)\b/.test(lower)) return 'shadow';
  if (/\b(breath|air|wind|soul|self)\b/.test(lower)) return 'breath';
  return fallback;
}

export function analyzeArabicSoundFocus(textAr: string): {
  ar: string;
  en: string;
} {
  const bare = toCleanBareArabic(textAr);
  const featuresAr: string[] = [];
  const featuresEn: string[] = [];

  if (/[صضطظ]/.test(bare)) {
    const found = [...new Set([...bare].filter((c) => 'صضطظ'.includes(c)))].join(' / ');
    featuresAr.push(`فخّم الحروف (${found})`);
    featuresEn.push(`Emphasize heavy letters (${found})`);
  }
  if (/[عح]/.test(bare)) {
    const found = [...new Set([...bare].filter((c) => 'عح'.includes(c)))].join(' / ');
    featuresAr.push(`أوضح مخرج الحلق (${found})`);
    featuresEn.push(`Articulate throat letters (${found}) cleanly`);
  }
  if (/[ذثظ]/.test(bare)) {
    const found = [...new Set([...bare].filter((c) => 'ذثظ'.includes(c)))].join(' / ');
    featuresAr.push(`أخرج طرف اللسان في (${found})`);
    featuresEn.push(`Keep interdental (${found}) crisp`);
  }
  if (/[ق]/.test(bare)) {
    featuresAr.push('عمّق حرف القاف (ق)');
    featuresEn.push('Pronounce deep uvular qāf (ق)');
  }
  if (/\u0651/.test(textAr)) {
    featuresAr.push('شدّد الحرف المضعّف بوضوح');
    featuresEn.push('Hold doubled consonants (shaddah)');
  }
  if (/[اوي]/.test(bare) && featuresAr.length < 2) {
    featuresAr.push('حافظ على طول حروف المدّ (ا / و / ي)');
    featuresEn.push('Distinguish long vowels (ا / و / ي) from short vowels');
  }

  if (featuresAr.length === 0) {
    return {
      ar: 'انطق كل حرف بوضوح وإيقاع متزن.',
      en: 'Articulate each syllable steadily with clear pacing.',
    };
  }

  return {
    ar: featuresAr.slice(0, 2).join('، ') + '.',
    en: featuresEn.slice(0, 2).join(' · ') + '.',
  };
}

/**
 * Automatically scan the learner's saved vocabulary cards (`vocabulary_cards`)
 * to extract sound-alike, look-alike, or closely related Arabic pairs.
 */
export function extractSoundAlikePairsFromCards(cards: VocabCard[]): SoundAlikePair[] {
  // Keep unique single-word / short-phrase cards
  const uniqueCards: VocabCard[] = [];
  const seenBare = new Set<string>();
  for (const card of cards) {
    const display = (card.wordWithTashkeel || card.word || '').trim();
    const bare = stripLeadingAl(toCleanBareArabic(display));
    if (!bare || bare.length < 2 || bare.includes(' ')) continue;
    if (seenBare.has(bare)) continue;
    seenBare.add(bare);
    uniqueCards.push(card);
  }

  if (uniqueCards.length < 2) return [];

  interface CandidateMatch {
    a: VocabCard;
    b: VocabCard;
    score: number;
    ruleAr: string;
    ruleEn: string;
    highlightA: string;
    highlightB: string;
    reasonTag: 'sound' | 'vowel' | 'letter' | 'root';
  }

  const candidates: CandidateMatch[] = [];

  for (let i = 0; i < uniqueCards.length; i++) {
    for (let j = i + 1; j < uniqueCards.length; j++) {
      const a = uniqueCards[i];
      const b = uniqueCards[j];
      const bareA = stripLeadingAl(toCleanBareArabic(a.wordWithTashkeel || a.word));
      const bareB = stripLeadingAl(toCleanBareArabic(b.wordWithTashkeel || b.word));
      if (!bareA || !bareB || bareA === bareB) continue;

      let matched: CandidateMatch | null = null;

      // 1. Same length & 1-2 differing characters (check confusable Arabic sounds first)
      if (bareA.length === bareB.length) {
        const diffPositions: number[] = [];
        for (let k = 0; k < bareA.length; k++) {
          if (bareA[k] !== bareB[k]) diffPositions.push(k);
        }

        if (diffPositions.length === 1) {
          const idx = diffPositions[0];
          const chA = bareA[idx];
          const chB = bareB[idx];
          const group = CONFUSABLE_PAIR_GROUPS.find(
            (g) => g.chars.has(chA) && g.chars.has(chB)
          );
          if (group) {
            matched = {
              a,
              b,
              score: 100,
              ruleAr: `من مفرداتك: ${group.ruleAr}`,
              ruleEn: `From your flashcards: ${group.ruleEn}`,
              highlightA: chA,
              highlightB: chB,
              reasonTag: 'sound',
            };
          } else {
            matched = {
              a,
              b,
              score: 85,
              ruleAr: `من مفرداتك: الكلمتان تتطابقان في كل الحروف عدا حرف «${chA}» مقابل «${chB}».`,
              ruleEn: `From your flashcards: Minimal pair differing only in «${chA}» vs. «${chB}».`,
              highlightA: chA,
              highlightB: chB,
              reasonTag: 'letter',
            };
          }
        } else if (diffPositions.length === 2 && bareA.length >= 3) {
          const confusableDiffs = diffPositions.filter((pos) =>
            CONFUSABLE_PAIR_GROUPS.some(
              (g) => g.chars.has(bareA[pos]) && g.chars.has(bareB[pos])
            )
          );
          if (confusableDiffs.length >= 1) {
            const pos0 = diffPositions[0];
            const pos1 = diffPositions[1];
            const firstGroup = CONFUSABLE_PAIR_GROUPS.find(
              (g) => g.chars.has(bareA[pos0]) && g.chars.has(bareB[pos0])
            );
            matched = {
              a,
              b,
              score: 76,
              ruleAr: firstGroup
                ? `من مفرداتك: ${firstGroup.ruleAr}`
                : `من مفرداتك: تشابه في البنية مع فرق في (${bareA[pos0]}/${bareB[pos0]}) و(${bareA[pos1]}/${bareB[pos1]}).`,
              ruleEn: firstGroup
                ? `From your flashcards: ${firstGroup.ruleEn}`
                : `From your flashcards: Similar shape & rhythm (${bareA[pos0]}/${bareB[pos0]}).`,
              highlightA: bareA[pos0],
              highlightB: bareB[pos0],
              reasonTag: 'sound',
            };
          }
        }
      }

      // 2. Short vs. Long Vowel contrast (consonant skeletons match when stripping ا/و/ي)
      if (!matched) {
        const skelA = bareA.replace(/[اويى]/g, '');
        const skelB = bareB.replace(/[اويى]/g, '');
        if (skelA.length >= 2 && skelA === skelB && Math.abs(bareA.length - bareB.length) <= 2) {
          const vowelA = [...bareA].find((c) => 'اويى'.includes(c)) || bareA.slice(0, 2);
          const vowelB = [...bareB].find((c) => 'اويى'.includes(c)) || bareB.slice(0, 2);
          matched = {
            a,
            b,
            score: 90,
            ruleAr: 'من مفرداتك: الكلمتان تشتركان في الحروف الأساسية وتختلفان في حروف المدّ (ا / و / ي).',
            ruleEn: 'From your flashcards: Shared consonant skeleton differing in long vs. short vowels.',
            highlightA: vowelA,
            highlightB: vowelB,
            reasonTag: 'vowel',
          };
        }
      }

      // 3. Single insertion/deletion minimal pair (e.g. كَتَب / كِتَاب or جَمَل / جَمَال)
      if (!matched && Math.abs(bareA.length - bareB.length) === 1 && Math.min(bareA.length, bareB.length) >= 3) {
        if (levenshtein(bareA, bareB) === 1) {
          matched = {
            a,
            b,
            score: 80,
            ruleAr: 'من مفرداتك: تشابه كبير في النطق والشكل مع زيادة حرف واحد فقط.',
            ruleEn: 'From your flashcards: Look-alike & sound-alike pair differing by one letter.',
            highlightA: bareA.length > bareB.length ? '+1' : bareA.slice(0, 2),
            highlightB: bareB.length > bareA.length ? '+1' : bareB.slice(0, 2),
            reasonTag: 'letter',
          };
        }
      }

      // 4. Shared Arabic Root (close roots / patterns)
      if (!matched) {
        const rootA = (a.root || '').replace(/[\s\-–—.]/g, '').trim();
        const rootB = (b.root || '').replace(/[\s\-–—.]/g, '').trim();
        if (rootA.length >= 3 && rootA === rootB) {
          matched = {
            a,
            b,
            score: 70,
            ruleAr: `من مفرداتك: تشتركان في الجذر العربي (${a.root}) وتختلفان في الوزن والمعنى.`,
            ruleEn: `From your flashcards: Related root (${a.root}) with distinct morphological patterns.`,
            highlightA: a.root || bareA.slice(0, 2),
            highlightB: b.root || bareB.slice(0, 2),
            reasonTag: 'root',
          };
        }
      }

      if (matched) {
        candidates.push(matched);
      }
    }
  }

  // Sort strongest matches first, limit per word so one root doesn't dominate
  candidates.sort((x, y) => y.score - x.score);
  const wordUsage = new Map<string, number>();
  const results: SoundAlikePair[] = [];

  for (const cand of candidates) {
    const countA = wordUsage.get(cand.a.id) ?? 0;
    const countB = wordUsage.get(cand.b.id) ?? 0;
    if (countA >= 2 || countB >= 2) continue;

    wordUsage.set(cand.a.id, countA + 1);
    wordUsage.set(cand.b.id, countB + 1);

    const displayA = applySmartPartialTashkeel(cand.a.wordWithTashkeel || cand.a.word);
    const displayB = applySmartPartialTashkeel(cand.b.wordWithTashkeel || cand.b.word);
    const level: ProficiencyLevel =
      cand.a.level === 'advanced' || cand.b.level === 'advanced'
        ? 'advanced'
        : cand.a.level === 'beginner' && cand.b.level === 'beginner'
          ? 'beginner'
          : 'intermediate';

    const cueDefault: SoundAlikeCueKey = cand.reasonTag === 'root' ? 'root' : 'vocab';

    results.push({
      id: `vocab-pair-${cand.a.id}-${cand.b.id}`,
      titleAr: `${displayA} × ${displayB}`,
      titleEn: `${cand.a.transliteration || stripTashkeel(displayA)} vs. ${cand.b.transliteration || stripTashkeel(displayB)}`,
      level,
      contrastRuleAr: cand.ruleAr,
      contrastRuleEn: cand.ruleEn,
      fromUserVocab: true,
      sourceLabel: 'من بطاقاتك · Flashcards',
      items: [
        {
          id: `vp-${cand.a.id}`,
          wordAr: displayA,
          speechTextAr:
            cand.a.vocalizedWord || stripFinalIrabForSpeech(displayA),
          transliteration:
            cand.a.transliteration || approximateArabicTransliteration(displayA),
          meaningEn: cand.a.englishMeaning,
          meaningAr: cand.a.wordType || cand.a.partOfSpeech || 'من مفرداتك',
          cueKey: inferSemanticCueKey(cand.a.englishMeaning, cueDefault),
          highlightChar: cand.highlightA,
        },
        {
          id: `vp-${cand.b.id}`,
          wordAr: displayB,
          speechTextAr:
            cand.b.vocalizedWord || stripFinalIrabForSpeech(displayB),
          transliteration:
            cand.b.transliteration || approximateArabicTransliteration(displayB),
          meaningEn: cand.b.englishMeaning,
          meaningAr: cand.b.wordType || cand.b.partOfSpeech || 'من مفرداتك',
          cueKey: inferSemanticCueKey(cand.b.englishMeaning, cueDefault),
          highlightChar: cand.highlightB,
        },
      ],
    });

    if (results.length >= 16) break;
  }

  return results;
}

function splitLessonIntoSentences(lesson: Lesson): string[] {
  if (!lesson.textAr || !/[\u0600-\u06FF]/.test(lesson.textAr)) return [];
  const rawChunks = lesson.textAr
    .split(/(?<=[.!?؟!؛\n])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const valid: string[] = [];
  for (const chunk of rawChunks) {
    // Strip leading speaker/timestamp prefixes if any
    const cleaned = chunk.replace(/^\d{1,2}:\d{2}\s*/, '').trim();
    const words = cleaned.split(/\s+/).filter((w) => /[\u0600-\u06FF]/.test(w));
    if (words.length >= 4 && words.length <= 18) {
      valid.push(applySmartPartialTashkeel(cleaned));
    }
  }
  return valid;
}

/**
 * Build Repeat & Pronunciation items automatically from learner flashcards and lessons.
 */
export function buildAutoRepeatItemsFromSources(
  cards: VocabCard[],
  lessons: Lesson[],
  level: ProficiencyLevel,
  existingTexts: Set<string>
): RepeatTargetItem[] {
  const items: RepeatTargetItem[] = [];
  const seen = new Set<string>(existingTexts);

  // 1. All matching-level saved vocabulary words/phrases
  const levelCards = cards.filter((c) => !c.level || c.level === level);
  for (const card of levelCards) {
    const textAr = applySmartPartialTashkeel(card.wordWithTashkeel || card.word);
    const key = toCleanBareArabic(textAr);
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const isSentence = textAr.trim().split(/\s+/).length > 2;
    const focus = analyzeArabicSoundFocus(textAr);

    items.push({
      id: `auto-rep-card-${card.id}`,
      level: card.level ?? level,
      kind: isSentence ? 'sentence' : 'word',
      textAr,
      speechTextAr: card.vocalizedWord || stripFinalIrabForSpeech(textAr),
      transliteration: card.transliteration || approximateArabicTransliteration(textAr),
      english: card.englishMeaning,
      focusSoundAr: focus.ar,
      focusSoundEn: focus.en,
      fromUserVocab: true,
      sourceLabel: 'من مفرداتك · Flashcard',
    });
  }

  // 2. Example sentences from matching-level flashcards
  for (const card of levelCards) {
    for (let idx = 0; idx < (card.examples || []).length; idx++) {
      const ex = card.examples[idx];
      if (!ex?.arabic || !/[\u0600-\u06FF]/.test(ex.arabic)) continue;
      const textAr = applySmartPartialTashkeel(ex.arabic.trim());
      const key = toCleanBareArabic(textAr);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const focus = analyzeArabicSoundFocus(textAr);
      items.push({
        id: `auto-rep-ex-${card.id}-${idx}`,
        level: card.level ?? level,
        kind: 'sentence',
        textAr,
        speechTextAr: ex.arabic.trim(),
        transliteration: approximateArabicTransliteration(textAr),
        english: ex.english,
        focusSoundAr: focus.ar,
        focusSoundEn: focus.en,
        fromUserVocab: true,
        sourceLabel: `مثال: ${card.wordWithTashkeel || card.word}`,
      });
      if (items.length >= 24) break;
    }
    if (items.length >= 24) break;
  }

  // 3. Sentences from matching-level lessons
  const levelLessons = lessons.filter((l) => l.level === level);
  for (const lesson of levelLessons) {
    const sentences = splitLessonIntoSentences(lesson).slice(0, 3);
    for (let idx = 0; idx < sentences.length; idx++) {
      const sentenceAr = sentences[idx];
      const key = toCleanBareArabic(sentenceAr);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const focus = analyzeArabicSoundFocus(sentenceAr);
      items.push({
        id: `auto-rep-lesson-${lesson.id}-${idx}`,
        level,
        kind: 'sentence',
        textAr: sentenceAr,
        speechTextAr: sentenceAr,
        transliteration: approximateArabicTransliteration(sentenceAr),
        english: `From lesson: ${lesson.titleEn}`,
        focusSoundAr: focus.ar,
        focusSoundEn: focus.en,
        sourceLabel: `درس: ${lesson.titleAr || lesson.titleEn}`,
      });
    }
  }

  return items;
}

/**
 * Build Smart Dictation items automatically from learner flashcards and lessons.
 */
export function buildAutoDictationItemsFromSources(
  cards: VocabCard[],
  lessons: Lesson[],
  level: ProficiencyLevel,
  kind: 'word' | 'sentence',
  existingTexts: Set<string>
): DictationTargetItem[] {
  const items: DictationTargetItem[] = [];
  const seen = new Set<string>(existingTexts);
  const levelCards = cards.filter((c) => !c.level || c.level === level);
  const orderedCards = [
    ...levelCards,
    ...(levelCards.length < 4 ? cards.filter((c) => c.level && c.level !== level) : []),
  ];

  if (kind === 'word') {
    for (const card of orderedCards) {
      const textAr = applySmartPartialTashkeel(card.wordWithTashkeel || card.word);
      const tokens = textAr.trim().split(/\s+/).filter(Boolean);
      if (tokens.length !== 1) continue;
      const key = toCleanBareArabic(textAr);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const focus = analyzeArabicSoundFocus(textAr);
      items.push({
        id: `auto-dic-word-${card.id}`,
        level: card.level ?? level,
        kind: 'word',
        textAr,
        speechTextAr: card.vocalizedWord || stripFinalIrabForSpeech(textAr),
        englishHint: card.englishMeaning,
        focusNoteAr: `من مفرداتك — ${focus.ar}`,
        focusNoteEn: `From your flashcards — ${focus.en}`,
        fromUserVocab: true,
        sourceLabel: 'من مفرداتك · Flashcard',
      });
    }
    return items;
  }

  // Sentence dictation from card examples + matching-level lessons
  for (const card of orderedCards) {
    for (let idx = 0; idx < (card.examples || []).length; idx++) {
      const ex = card.examples[idx];
      if (!ex?.arabic || !/[\u0600-\u06FF]/.test(ex.arabic)) continue;
      const wordCount = ex.arabic.trim().split(/\s+/).length;
      if (wordCount < 3 || wordCount > 13) continue;
      const textAr = applySmartPartialTashkeel(ex.arabic.trim());
      const key = toCleanBareArabic(textAr);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const focus = analyzeArabicSoundFocus(textAr);
      items.push({
        id: `auto-dic-ex-${card.id}-${idx}`,
        level: card.level ?? level,
        kind: 'sentence',
        textAr,
        speechTextAr: ex.arabic.trim(),
        englishHint: ex.english,
        focusNoteAr: `جملة من مفرداتك — ${focus.ar}`,
        focusNoteEn: `From your flashcard examples — ${focus.en}`,
        fromUserVocab: true,
        sourceLabel: `مثال: ${card.wordWithTashkeel || card.word}`,
      });
      if (items.length >= 12) break;
    }
    if (items.length >= 12) break;
  }

  const levelLessons = lessons.filter((l) => l.level === level);
  for (const lesson of levelLessons) {
    const sentences = splitLessonIntoSentences(lesson).filter(
      (s) => s.split(/\s+/).length <= 11
    );
    for (let idx = 0; idx < sentences.slice(0, 3).length; idx++) {
      const sentenceAr = sentences[idx];
      const key = toCleanBareArabic(sentenceAr);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const focus = analyzeArabicSoundFocus(sentenceAr);
      items.push({
        id: `auto-dic-lesson-${lesson.id}-${idx}`,
        level,
        kind: 'sentence',
        textAr: sentenceAr,
        speechTextAr: sentenceAr,
        englishHint: `${lesson.titleEn} (${lesson.titleAr})`,
        focusNoteAr: `من درس «${lesson.titleAr || lesson.titleEn}» — ${focus.ar}`,
        focusNoteEn: `From lesson «${lesson.titleEn}» — ${focus.en}`,
        sourceLabel: `درس: ${lesson.titleAr || lesson.titleEn}`,
      });
    }
  }

  return items;
}

const FALLBACK_MEANING_DISTRACTORS: Record<ProficiencyLevel, string[]> = {
  beginner: [
    'Morning coffee by the window',
    'A quiet garden behind the house',
    'Writing a letter to a close friend',
    'Buying fresh bread from the market',
    'Opening the notebook on the desk',
    'Walking together to the nearby school',
  ],
  intermediate: [
    'Organizing weekly schedules before travel',
    'Sharing constructive feedback after the seminar',
    'Preserving cultural heritage in historic cities',
    'Balancing daily study with practical conversation',
    'Preparing a detailed report for the afternoon meeting',
    'Exploring local traditions during the autumn festival',
  ],
  advanced: [
    'Evaluating long-term impact beyond immediate applause',
    'Articulating nuanced arguments with measured eloquence',
    'Synthesizing historical context with contemporary thought',
    'Maintaining intellectual rigor during candid debate',
    'Distinguishing authentic insight from fleeting rhetoric',
    'Bridging diverse perspectives through attentive dialogue',
  ],
};

/**
 * Build "Listen & Choose" listening comprehension drills from learner flashcards
 * (words + example sentences) so learners hear their own vocabulary in context.
 */
export function buildAutoListenChooseFromCards(
  cards: VocabCard[],
  level: ProficiencyLevel,
  existingTexts: Set<string>
): ListenChooseItem[] {
  const levelCards = cards.filter((c) => !c.level || c.level === level);
  const poolCards = levelCards.length >= 2 ? levelCards : cards;
  if (poolCards.length === 0) return [];

  const allMeanings = Array.from(
    new Set([
      ...cards.map((c) => c.englishMeaning.trim()).filter(Boolean),
      ...FALLBACK_MEANING_DISTRACTORS[level],
    ])
  );

  const items: ListenChooseItem[] = [];
  const seen = new Set<string>(existingTexts);

  for (let i = 0; i < poolCards.length; i++) {
    const card = poolCards[i];
    const exWithMeaning = (card.examples || []).find(
      (ex) => ex?.arabic && ex?.english && /[\u0600-\u06FF]/.test(ex.arabic)
    );

    const useExample = Boolean(exWithMeaning && (level !== 'beginner' || i % 2 === 1));
    const audioTextAr = applySmartPartialTashkeel(
      useExample ? exWithMeaning!.arabic : card.wordWithTashkeel || card.word
    );
    const correctEnglish = useExample ? exWithMeaning!.english : card.englishMeaning;

    const bareKey = toCleanBareArabic(audioTextAr);
    if (!bareKey || !correctEnglish || seen.has(bareKey)) continue;
    seen.add(bareKey);

    const distractorPool = useExample
      ? [
          ...cards
            .flatMap((c) => c.examples || [])
            .map((e) => e.english?.trim())
            .filter((m): m is string => Boolean(m && m !== correctEnglish)),
          ...FALLBACK_MEANING_DISTRACTORS[level],
        ]
      : allMeanings.filter((m) => m !== correctEnglish);

    const uniqueDistractors = Array.from(new Set(distractorPool)).slice(0, 12);
    // Deterministic rotation so options don't always land in slot 0
    const pickedDistractors: string[] = [];
    for (let d = 0; d < uniqueDistractors.length && pickedDistractors.length < 3; d++) {
      const idx = (i * 3 + d) % uniqueDistractors.length;
      const val = uniqueDistractors[idx];
      if (!pickedDistractors.includes(val) && val !== correctEnglish) {
        pickedDistractors.push(val);
      }
    }
    while (pickedDistractors.length < 3) {
      pickedDistractors.push(
        FALLBACK_MEANING_DISTRACTORS[level][pickedDistractors.length % FALLBACK_MEANING_DISTRACTORS[level].length]
      );
    }

    const correctSlot = i % 4;
    const options: Array<{ textAr?: string; textEn: string }> = [];
    let dCursor = 0;
    for (let slot = 0; slot < 4; slot++) {
      if (slot === correctSlot) {
        options.push({ textEn: correctEnglish });
      } else {
        options.push({ textEn: pickedDistractors[dCursor++] });
      }
    }

    items.push({
      id: `auto-lc-card-${card.id}`,
      level: card.level ?? level,
      audioTextAr,
      speechTextAr: useExample
        ? exWithMeaning!.arabic
        : card.vocalizedWord || stripFinalIrabForSpeech(audioTextAr),
      promptTypeAr: useExample
        ? 'من مفرداتك: استمع للجملة واختر معناها'
        : 'من مفرداتك: استمع للكلمة واختر معناها',
      promptTypeEn: useExample
        ? 'From your flashcards: listen and pick the matching meaning'
        : 'From your flashcards: listen to the word and pick its meaning',
      options,
      correctIndex: correctSlot,
      explanationAr: `«${audioTextAr}» تعني: ${correctEnglish}`,
      explanationEn: `Saved card «${card.wordWithTashkeel || card.word}» → ${correctEnglish}.`,
      fromUserVocab: true,
      sourceLabel: 'من بطاقاتك · Flashcard',
    });

    if (items.length >= 10) break;
  }

  return items;
}

/**
 * Build Sentence Reading & Pronunciation Check drills from learner flashcards and lessons.
 */
export function buildAutoSentenceReadingFromSources(
  cards: VocabCard[],
  lessons: Lesson[],
  level: ProficiencyLevel,
  existingTexts: Set<string>
): SentenceReadingItem[] {
  const items: SentenceReadingItem[] = [];
  const seen = new Set<string>(existingTexts);

  const levelCards = cards.filter((c) => !c.level || c.level === level);
  for (const card of levelCards) {
    for (let idx = 0; idx < (card.examples || []).length; idx++) {
      const ex = card.examples[idx];
      if (!ex?.arabic || !/[\u0600-\u06FF]/.test(ex.arabic)) continue;
      const sentenceAr = applySmartPartialTashkeel(ex.arabic.trim());
      const key = toCleanBareArabic(sentenceAr);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const focus = analyzeArabicSoundFocus(sentenceAr);
      items.push({
        id: `auto-sr-ex-${card.id}-${idx}`,
        level: card.level ?? level,
        sentenceAr,
        transliteration: approximateArabicTransliteration(sentenceAr),
        english: ex.english,
        rhythmTipAr: focus.ar,
        rhythmTipEn: focus.en,
        fromUserVocab: true,
        sourceLabel: `مثال: ${card.wordWithTashkeel || card.word}`,
      });
      if (items.length >= 12) break;
    }
    if (items.length >= 12) break;
  }

  const levelLessons = lessons.filter((l) => l.level === level);
  for (const lesson of levelLessons) {
    const sentences = splitLessonIntoSentences(lesson).slice(0, 4);
    for (let idx = 0; idx < sentences.length; idx++) {
      const sentenceAr = sentences[idx];
      const key = toCleanBareArabic(sentenceAr);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const focus = analyzeArabicSoundFocus(sentenceAr);
      items.push({
        id: `auto-sr-lesson-${lesson.id}-${idx}`,
        level,
        sentenceAr,
        transliteration: approximateArabicTransliteration(sentenceAr),
        english: `Reading passage: ${lesson.titleEn}`,
        rhythmTipAr: focus.ar,
        rhythmTipEn: focus.en,
        sourceLabel: `درس: ${lesson.titleAr || lesson.titleEn}`,
      });
    }
  }

  return items;
}
