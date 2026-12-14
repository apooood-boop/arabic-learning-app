import type { FreeSpeechEvaluation, ProficiencyLevel } from '../types/arabic.ts';
import { applySmartPartialTashkeel, stripTashkeel } from './arabic.ts';

export function buildFallbackFreeSpeechEvaluation(
  transcriptRaw: string,
  notice?: string,
  level: ProficiencyLevel = 'intermediate'
): FreeSpeechEvaluation {
  const trimmed = transcriptRaw.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const arabicWords = words.filter((w) => /[\u0600-\u06FF]/.test(w));

  const issues: FreeSpeechEvaluation['pronunciationIssues'] = [];
  const nonArabicTokens = words.filter((w) => /[A-Za-z]/.test(w));
  if (nonArabicTokens.length > 0) {
    issues.push({
      spokenWordAr: nonArabicTokens[0],
      targetWordAr: arabicWords[0] || 'العربية',
      noteAr: 'التُقطت كلمة بغير العربية — جرّب نطقها بوضوح بالعربية.',
      noteEn: 'A non-Arabic word was picked up here — try pronouncing it cleanly in Arabic.',
    });
  }

  // Gentle level-calibrated heuristics for fallback without ever penalizing intermediate for i'rab
  const irabAdvisoryNotes: NonNullable<FreeSpeechEvaluation['irabAdvisoryNotes']> = [];
  const hasPrepFollowedByMasdarPl = /(?:في|إلى|عن|على|من)\s+[\u0621-\u064A]+ون\b/.test(
    stripTashkeel(trimmed)
  );
  if (hasPrepFollowedByMasdarPl && level !== 'beginner') {
    const matchedFrag = stripTashkeel(trimmed).match(
      /(?:في|إلى|عن|على|من)\s+[\u0621-\u064A]+ون\b/
    )?.[0];
    if (matchedFrag) {
      const fixedFrag = matchedFrag.replace(/ون$/, 'ين');
      irabAdvisoryNotes.push({
        phraseAr: matchedFrag,
        suggestedFormAr: fixedFrag,
        noteAr:
          level === 'intermediate'
            ? 'ملاحظة إعرابية إرشادية (لا تؤثر على الدرجة): بعد حرف الجر يُنصب/يُجر جمع المذكر السالم بالياء «ـين».'
            : 'تقييم الإعراب: بعد حرف الجر يُجر جمع المذكر السالم بالياء «ـين» بدلاً من الواو.',
        noteEn:
          level === 'intermediate'
            ? 'Advisory I’rab tip (no score impact): after a preposition, sound masculine plurals end in ـين.'
            : 'I’rab check: after a preposition, masculine plural takes ـين.',
        affectedScore: level === 'advanced',
      });
    }
  }

  let clarityScore: number;
  if (arabicWords.length === 0) {
    clarityScore = 60;
  } else if (level === 'beginner') {
    clarityScore = Math.max(
      82,
      Math.min(98, 90 + Math.min(6, Math.floor(arabicWords.length / 2)) - issues.length * 5)
    );
  } else if (level === 'advanced') {
    const irabPenalty = irabAdvisoryNotes.some((n) => n.affectedScore) ? 6 : 0;
    const lengthBonus = arabicWords.length >= 6 ? 4 : arabicWords.length >= 3 ? 2 : 0;
    clarityScore = Math.max(
      70,
      Math.min(95, 84 + lengthBonus - issues.length * 7 - irabPenalty)
    );
  } else {
    // Intermediate: NEVER deduct for irabAdvisoryNotes
    clarityScore = Math.max(
      76,
      Math.min(96, 86 + Math.min(8, Math.floor(arabicWords.length / 3)) - issues.length * 6)
    );
  }

  const strengthsAr =
    arabicWords.length >= 4
      ? [
          level === 'beginner'
            ? 'أتقنت نطق الكلمات وبناء جملة واضحة مفهومة المعنى.'
            : level === 'advanced'
              ? 'أتقنت التعبير المتصل ووضوح المفردات العربية في حديثك.'
              : 'أتقنت وضوح الكلمات وترابط الفكرة في حديثك.',
        ]
      : ['أتقنت البدء بجملة عربية واضحة ومباشرة.'];

  const strengthsEn =
    arabicWords.length >= 4
      ? [
          level === 'beginner'
            ? 'Clear word pronunciation and easy-to-follow sentence building.'
            : level === 'advanced'
              ? 'Strong lexical clarity and cohesive Arabic expression.'
              : 'Clear articulation and connected phrasing across your thought.',
        ]
      : ['Great clear start with an understandable Arabic phrase.'];

  const nextStepTipAr =
    level === 'beginner'
      ? 'جرّب إضافة كلمة ربط بسيطة مثل «و» أو «لأن» لتوسيع جملتك القادمة.'
      : level === 'advanced'
        ? 'احرص على توحيد ضبط أواخر الكلمات وأدوات الربط بين الجمل الطويلة.'
        : 'أضف جملة ثانية مع إبراز مخارج الحروف المتقاربة مثل (ح/هـ، ص/س، ق/ك).';

  const nextStepTipEn =
    level === 'beginner'
      ? 'Try adding a simple connector like «و» (and) or «لأن» (because) in your next sentence.'
      : level === 'advanced'
        ? 'Keep consistent case endings and smooth rhetorical connectors across longer clauses.'
        : 'Expand with a second linked sentence while keeping crisp consonant articulation.';

  return {
    transcriptAr: applySmartPartialTashkeel(trimmed),
    clarityScore,
    evaluationLevel: level,
    strengthsAr,
    strengthsEn,
    encouragementAr:
      arabicWords.length >= 4
        ? 'رائع! حديثك باللغة العربية متدفق ومفهوم. استمر في التدرّب بحرية وثقة.'
        : 'بداية جميلة! عبّرت بوضوح، ويمكنك إضافة جملة أخرى لتوسيع الفكرة.',
    encouragementEn:
      arabicWords.length >= 4
        ? 'Wonderful! Your spoken Arabic flows clearly and naturally. Keep expressing yourself with confidence.'
        : 'Nice start! You spoke clearly — feel free to add another sentence to expand your thought.',
    pronunciationIssues: issues,
    sentenceSuggestions: [],
    irabAdvisoryNotes,
    nextStepTipAr,
    nextStepTipEn,
    source: 'fallback',
    notice,
  };
}
