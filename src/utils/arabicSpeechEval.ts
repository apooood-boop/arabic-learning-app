import { useCallback, useEffect, useRef, useState } from 'react';
import { FreeSpeechEvaluation, ProficiencyLevel } from '../types/arabic';
import { applySmartPartialTashkeel, normalizeArabicWord, stripTashkeel } from './arabic';
export { buildFallbackFreeSpeechEvaluation } from './freeSpeechFallback';

export interface LevelEvalRubricMeta {
  badgeAr: string;
  badgeEn: string;
  focusSummaryAr: string;
  focusSummaryEn: string;
  irabRuleAr: string;
  irabRuleEn: string;
}

export const LISTENING_LEVEL_EVAL_RUBRIC: Record<ProficiencyLevel, LevelEvalRubricMeta> = {
  beginner: {
    badgeAr: 'المبتدئ = الكلمة والجملة',
    badgeEn: 'Beginner = Words & Meaning',
    focusSummaryAr:
      'نركّز على وضوح الكلمة وبناء الجملة وفهم المعنى العام بمرونة واسعة دون تشدد في الحركات والإعراب.',
    focusSummaryEn:
      'Focuses on clear words, basic sentence building, and general comprehension — flexible on harakat & I’rab.',
    irabRuleAr: 'مرونة كاملة · بدون خصم على الحركات والإعراب',
    irabRuleEn: 'No penalty on diacritics or I’rab',
  },
  intermediate: {
    badgeAr: 'المتوسط = النطق والتركيب',
    badgeEn: 'Intermediate = Articulation & Structure',
    focusSummaryAr:
      'دقة أعلى في مخارج الحروف وترابط الجملة وسلامتها، مع بقاء الإعراب ملاحظة إرشادية لطيفة فقط لا تنقص الدرجة.',
    focusSummaryEn:
      'Sharper letter articulation and sentence cohesion; I’rab appears as a gentle advisory note with zero score deduction.',
    irabRuleAr: 'الإعراب إرشادي لطيف فقط · بدون خصم على الدرجة',
    irabRuleEn: 'Advisory I’rab only · Zero score deduction',
  },
  advanced: {
    badgeAr: 'المتقدّم = النطق والتركيب والإعراب',
    badgeEn: 'Advanced = Articulation, Syntax & I’rab',
    focusSummaryAr:
      'تقييم متكامل لدقة النطق وسلامة التركيب اللغوي وصحة الإعراب وأواخر الكلمات بشكل مؤثر في التقييم.',
    focusSummaryEn:
      'Integrated scoring across crisp articulation, sound syntax, and accurate word endings & I’rab.',
    irabRuleAr: 'الإعراب وأواخر الكلمات مؤثر في التقييم',
    irabRuleEn: 'Word endings & I’rab factored into score',
  },
};

export type SpeechRecognitionErrorKind =
  | 'unsupported'
  | 'permission-denied'
  | 'no-mic'
  | 'no-speech'
  | 'network'
  | 'aborted'
  | 'unknown';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence?: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((ev: Event) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((ev: Event) => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function getSpeechRecognitionErrorMessage(kind: SpeechRecognitionErrorKind): {
  ar: string;
  en: string;
} {
  switch (kind) {
    case 'unsupported':
      return {
        ar: 'ميزة التعرّف الصوتي غير مدعومة في هذا المتصفح. جرّب Chrome أو Edge أو Safari، أو اكتب النص أدناه للتحقق.',
        en: 'Speech recognition is not supported in this browser. Try Chrome, Edge, or Safari — or type your response below.',
      };
    case 'permission-denied':
      return {
        ar: 'تم رفض إذن الميكروفون. يرجى السماح بالوصول للميكروفون من إعدادات المتصفح ثم إعادة المحاولة.',
        en: 'Microphone permission was denied. Please allow microphone access in your browser settings and try again.',
      };
    case 'no-mic':
      return {
        ar: 'لم يتم العثور على ميكروفون متصل بجهازك. تأكد من توصيل الميكروفون ثم حاول مجدداً.',
        en: 'No microphone was detected on this device. Check your audio input and try again.',
      };
    case 'no-speech':
      return {
        ar: 'لم يُلتقط صوت واضح. اقترب قليلاً من الميكروفون وتحدّث بصوت واضح.',
        en: 'No clear speech was detected. Move closer to your mic and speak clearly.',
      };
    case 'network':
      return {
        ar: 'تعذّر اتصال خدمة التعرّف الصوتي بالشبكة. تحقق من الاتصال ثم حاول مجدداً.',
        en: 'Speech recognition encountered a network issue. Check your connection and retry.',
      };
    case 'aborted':
      return {
        ar: 'توقّف التسجيل.',
        en: 'Recording stopped.',
      };
    default:
      return {
        ar: 'حدث تعذّر مؤقت في الميكروفون أو التعرّف الصوتي. يمكنك المحاولة مجدداً أو كتابة النص يدوياً.',
        en: 'Temporary microphone or speech recognition error. You can retry or type your Arabic text directly.',
      };
  }
}

export function useArabicSpeechRecognition(options?: { continuous?: boolean }) {
  const continuous = Boolean(options?.continuous);
  const [isSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [errorKind, setErrorKind] = useState<SpeechRecognitionErrorKind | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const finalSegmentsRef = useRef<string[]>([]);
  const accumulatedBaseTranscriptRef = useRef('');
  const latestTranscriptRef = useRef('');
  const latestInterimRef = useRef('');
  const manualStopRef = useRef(false);
  const fatalErrorRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const getSnapshotTranscript = useCallback(() => {
    return [latestTranscriptRef.current, latestInterimRef.current].filter(Boolean).join(' ').trim();
  }, []);

  const stop = useCallback(() => {
    manualStopRef.current = true;
    clearTimer();
    const combined = [latestTranscriptRef.current, latestInterimRef.current]
      .filter(Boolean)
      .join(' ')
      .trim();
    if (combined) {
      finalSegmentsRef.current = [combined];
      latestTranscriptRef.current = combined;
      setTranscript(combined);
    }
    latestInterimRef.current = '';
    setInterimTranscript('');
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }
    setIsListening(false);
  }, [clearTimer]);

  const reset = useCallback(() => {
    manualStopRef.current = true;
    fatalErrorRef.current = false;
    clearTimer();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }
    finalSegmentsRef.current = [];
    accumulatedBaseTranscriptRef.current = '';
    latestTranscriptRef.current = '';
    latestInterimRef.current = '';
    setIsListening(false);
    setTranscript('');
    setInterimTranscript('');
    setErrorKind(null);
    setElapsedSeconds(0);
  }, [clearTimer]);

  const start = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorKind('unsupported');
      return false;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    manualStopRef.current = false;
    fatalErrorRef.current = false;
    finalSegmentsRef.current = [];
    accumulatedBaseTranscriptRef.current = '';
    latestTranscriptRef.current = '';
    latestInterimRef.current = '';
    setTranscript('');
    setInterimTranscript('');
    setErrorKind(null);
    setElapsedSeconds(0);
    setIsListening(true);

    try {
      const rec = new Ctor();
      rec.lang = 'ar-SA';
      rec.continuous = continuous;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        setIsListening(true);
        clearTimer();
        if (typeof window !== 'undefined') {
          timerRef.current = window.setInterval(() => {
            setElapsedSeconds((prev) => prev + 1);
          }, 1000);
        }
      };

      rec.onresult = (event) => {
        let finalized = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const text = (result?.[0]?.transcript || '').trim();
          if (!text) continue;
          if (result.isFinal) {
            finalized += (finalized ? ' ' : '') + text;
          } else {
            interim += (interim ? ' ' : '') + text;
          }
        }
        const base = accumulatedBaseTranscriptRef.current;
        const combinedFinal = [base, finalized].filter(Boolean).join(' ').trim();
        if (combinedFinal) {
          finalSegmentsRef.current = [combinedFinal];
          latestTranscriptRef.current = combinedFinal;
          setTranscript(combinedFinal);
        }
        const cleanInterim = interim.trim();
        latestInterimRef.current = cleanInterim;
        setInterimTranscript(cleanInterim);
      };

      rec.onerror = (event) => {
        const code = (event?.error || '').toLowerCase();
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          fatalErrorRef.current = true;
          setErrorKind('permission-denied');
        } else if (code === 'audio-capture') {
          fatalErrorRef.current = true;
          setErrorKind('no-mic');
        } else if (code === 'no-speech') {
          if (!continuous) {
            setErrorKind('no-speech');
          }
        } else if (code === 'network') {
          fatalErrorRef.current = true;
          setErrorKind('network');
        } else if (code === 'aborted') {
          if (!manualStopRef.current && !continuous) {
            setErrorKind('aborted');
          }
        } else {
          fatalErrorRef.current = true;
          setErrorKind('unknown');
        }
        if ((code !== 'no-speech' && code !== 'aborted') || !continuous) {
          clearTimer();
          setIsListening(false);
        }
      };

      rec.onend = () => {
        // In continuous mode, if not stopped manually and no fatal error occurred, auto-restart
        if (
          continuous &&
          !manualStopRef.current &&
          !fatalErrorRef.current &&
          recognitionRef.current === rec
        ) {
          if (latestTranscriptRef.current) {
            accumulatedBaseTranscriptRef.current = latestTranscriptRef.current;
          }
          try {
            rec.start();
            return;
          } catch {
            // If restart fails, proceed to clean teardown
          }
        }

        clearTimer();
        setIsListening(false);
        const pendingInterim = latestInterimRef.current.trim();
        if (pendingInterim) {
          const merged = [
            latestTranscriptRef.current || accumulatedBaseTranscriptRef.current,
            pendingInterim,
          ]
            .filter(Boolean)
            .join(' ')
            .trim();
          if (merged) {
            finalSegmentsRef.current = [merged];
            latestTranscriptRef.current = merged;
            setTranscript(merged);
          }
        }
        latestInterimRef.current = '';
        setInterimTranscript('');
      };

      recognitionRef.current = rec;
      rec.start();
      return true;
    } catch {
      fatalErrorRef.current = true;
      setErrorKind('unknown');
      clearTimer();
      setIsListening(false);
      return false;
    }
  }, [clearTimer, continuous]);

  useEffect(() => {
    return () => {
      clearTimer();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore unmount abort errors
        }
      }
    };
  }, [clearTimer]);

  return {
    isSupported,
    isListening,
    transcript,
    interimTranscript,
    combinedTranscript: [transcript, interimTranscript].filter(Boolean).join(' ').trim(),
    getSnapshotTranscript,
    errorKind,
    errorMessage: errorKind ? getSpeechRecognitionErrorMessage(errorKind) : null,
    elapsedSeconds,
    start,
    stop,
    reset,
    setTranscript,
  };
}

// Commonly confused Arabic consonant pairs
export interface ConfusedSoundRule {
  pairKey: string;
  chars: Set<string>;
  labelAr: string;
  labelEn: string;
}

const CONFUSED_SOUND_RULES: ConfusedSoundRule[] = [
  {
    pairKey: 'sin-sad',
    chars: new Set(['س', 'ص']),
    labelAr: 'س / ص (ترقيق وتفخيم)',
    labelEn: 'س (light s) vs. ص (emphatic ṣ)',
  },
  {
    pairKey: 'ta-tta',
    chars: new Set(['ت', 'ط']),
    labelAr: 'ت / ط (ترقيق وتفخيم)',
    labelEn: 'ت (light t) vs. ط (emphatic ṭ)',
  },
  {
    pairKey: 'dhal-zay-dha',
    chars: new Set(['ذ', 'ز', 'ظ']),
    labelAr: 'ذ / ز / ظ (مخرج اللسان والتفخيم)',
    labelEn: 'ذ / ز / ظ (interdental vs. zāy vs. emphatic ẓāʾ)',
  },
  {
    pairKey: 'dal-dad',
    chars: new Set(['د', 'ض']),
    labelAr: 'د / ض (ترقيق وتفخيم)',
    labelEn: 'د (light d) vs. ض (emphatic ḍ)',
  },
  {
    pairKey: 'ha-hha',
    chars: new Set(['ه', 'ح']),
    labelAr: 'هـ / ح (حرف حلقي مقابل هوائي)',
    labelEn: 'هـ (soft h) vs. ح (pharyngeal ḥ)',
  },
  {
    pairKey: 'hamza-ayn',
    chars: new Set(['ء', 'أ', 'إ', 'آ', 'ؤ', 'ئ', 'ا', 'ع']),
    labelAr: 'ء / ع (الهمزة مقابل العين)',
    labelEn: 'ء / أ (glottal hamza) vs. ع (pharyngeal ʿayn)',
  },
  {
    pairKey: 'kaf-qaf',
    chars: new Set(['ك', 'ق']),
    labelAr: 'ك / ق (ترقيق وتفخيم)',
    labelEn: 'ك (velar k) vs. ق (deep uvular q)',
  },
  {
    pairKey: 'ta-marbuta',
    chars: new Set(['ة', 'ت', 'ه']),
    labelAr: 'ة / ت / هـ (التاء المربوطة والمفتوحة والهاء)',
    labelEn: 'ة (tāʾ marbūṭa) vs. ت / هـ',
  },
];

const LONG_VOWEL_CHARS = new Set(['ا', 'و', 'ي', 'ى']);

export function detectConfusedSoundRule(expectedChar: string, actualChar: string): ConfusedSoundRule | null {
  if (!expectedChar || !actualChar || expectedChar === actualChar) return null;
  for (const rule of CONFUSED_SOUND_RULES) {
    if (rule.chars.has(expectedChar) && rule.chars.has(actualChar)) {
      return rule;
    }
  }
  return null;
}

function toExactBareArabic(text: string): string {
  return stripTashkeel(text)
    .replace(/[\u0640\u200B-\u200F\uFEFF]/g, '')
    .replace(/[«»"'()[\]{}.,،؛:؟!\-—…]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fair pronunciation normalization for speech-to-text comparison:
 * - Strips all diacritics/tashkeel and punctuation
 * - Normalizes alef/hamza variants (أ/إ/آ/ٱ -> ا)
 * - Normalizes teh marbuta / ha (ة -> ه)
 * - Normalizes alef maksura / yeh (ى -> ي)
 */
function toFairPronunciationWord(word: string): string {
  return toExactBareArabic(word)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

function toHamzaSeatRelaxedWord(word: string): string {
  return toFairPronunciationWord(word).replace(/[ؤئء]/g, 'ا');
}

function getTargetPausalVariants(targetWord: string): string[] {
  const fair = toFairPronunciationWord(targetWord);
  const relaxed = toHamzaSeatRelaxedWord(targetWord);
  const variants = new Set<string>([fair, relaxed]);

  // If target ends with tanween fath + trailing alif/alif maksura seat (e.g. كِتَابًا / هُدًى),
  // also accept natural pausal pronunciation without the trailing seat (كتاب / هد).
  const cleaned = targetWord
    .replace(/[\u0640\u200B-\u200F\uFEFF]/g, '')
    .replace(/[«»"'()[\]{}.,،؛:؟!\-—…]/g, '')
    .trim();
  if (/\u064B[\u064E-\u0652\u0651]*[اأى]$/.test(cleaned)) {
    const withoutSeat = cleaned.replace(/\u064B([\u064E-\u0652\u0651]*)[اأى]$/, '$1');
    const fairStem = toFairPronunciationWord(withoutSeat);
    const relaxedStem = toHamzaSeatRelaxedWord(withoutSeat);
    if (fairStem) variants.add(fairStem);
    if (relaxedStem) variants.add(relaxedStem);
  }

  return Array.from(variants).filter(Boolean);
}

function levenshteinDistance(a: string, b: string): number {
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

function findFirstLetterContrast(targetWord: string, spokenWord: string): {
  hintAr?: string;
  hintEn?: string;
} {
  const tFair = toFairPronunciationWord(targetWord);
  const sFair = toFairPronunciationWord(spokenWord);
  if (tFair === sFair) return {};

  const minLen = Math.min(tFair.length, sFair.length);
  for (let i = 0; i < minLen; i++) {
    if (tFair[i] !== sFair[i]) {
      const rule = detectConfusedSoundRule(tFair[i], sFair[i]);
      if (rule && rule.pairKey !== 'ta-marbuta') {
        return {
          hintAr: `انتبه إلى ${rule.labelAr}: نطقت «${sFair[i]}» بدل «${tFair[i]}»`,
          hintEn: `Watch ${rule.labelEn}: heard «${sFair[i]}» instead of «${tFair[i]}»`,
        };
      }
    }
  }
  if (Math.abs(tFair.length - sFair.length) >= 1) {
    const missingLong = [...tFair].some((ch) => LONG_VOWEL_CHARS.has(ch) && !sFair.includes(ch));
    if (missingLong) {
      return {
        hintAr: 'انتبه لإطالة حروف المدّ (ا / و / ي) عند النطق.',
        hintEn: 'Watch long vowel length (ا / و / ي) cleanly.',
      };
    }
  }
  return {};
}

export interface PronunciationWordEval {
  targetWordAr: string;
  spokenWordAr?: string;
  status: 'matched' | 'near' | 'missed';
  hintAr?: string;
  hintEn?: string;
}

export interface PronunciationEvalResult {
  scorePercent: number;
  evaluationLevel?: ProficiencyLevel;
  spokenTextAr: string;
  tokens: PronunciationWordEval[];
  strengthAr?: string;
  strengthEn?: string;
  summaryAr: string;
  summaryEn: string;
  advisoryIrabAr?: string;
  advisoryIrabEn?: string;
  nextStepTipAr?: string;
  nextStepTipEn?: string;
}

const HARAKAT_MARKS_RE = /[\u064B-\u0652\u0670]/;
const TANWEEN_OR_FINAL_CASE_RE = /[\u064B\u064C\u064D]/;

function extractTrailingHarakat(word: string): string {
  const cleaned = word.replace(/[«»"'()[\]{}.,،؛:؟!\-—…\u0640\u200B-\u200F\uFEFF]/g, '').trim();
  const match = cleaned.match(/([\u064B-\u0652\u0670]+)$/);
  return match ? match[1] : '';
}

function buildPronunciationIrabTip(
  targetTokensRaw: string[],
  spokenTokensRaw: string[],
  level: ProficiencyLevel
): {
  advisoryIrabAr?: string;
  advisoryIrabEn?: string;
  deduction: number;
} {
  if (level === 'beginner' || targetTokensRaw.length === 0) {
    return { deduction: 0 };
  }

  const tanweenWord = targetTokensRaw.find((tok) => TANWEEN_OR_FINAL_CASE_RE.test(tok));

  if (level === 'intermediate') {
    if (tanweenWord) {
      return {
        deduction: 0,
        advisoryIrabAr: `ملاحظة إعرابية إرشادية (لا تؤثر على الدرجة): انتبه لحركة التنوين/أواخر الكلمات مثل «${tanweenWord}» عند الوصل.`,
        advisoryIrabEn: `Advisory I’rab note (no score deduction): notice the ending tanween on «${tanweenWord}» in connected speech.`,
      };
    }
    if (targetTokensRaw.length >= 3) {
      const lastWord = targetTokensRaw[targetTokensRaw.length - 1];
      return {
        deduction: 0,
        advisoryIrabAr: `ملاحظة إعرابية إرشادية (لا تؤثر على الدرجة): في الوصل تتحرك أواخر الكلمات، ويُخفَّف الوقف على الكلمة الأخيرة «${stripTashkeel(lastWord)}».`,
        advisoryIrabEn: `Advisory I’rab note (no score deduction): keep smooth sentence linking while pausing gently on «${stripTashkeel(lastWord)}».`,
      };
    }
    return { deduction: 0 };
  }

  // Advanced level: check explicit typed diacritics when provided, otherwise evaluate ending precision cues
  const spokenHasHarakat = spokenTokensRaw.some((tok) => HARAKAT_MARKS_RE.test(tok));
  if (spokenHasHarakat) {
    let endingMismatchCount = 0;
    let firstDiffTarget = '';
    const pairCount = Math.min(targetTokensRaw.length, spokenTokensRaw.length);
    for (let i = 0; i < pairCount; i++) {
      const tEnd = extractTrailingHarakat(targetTokensRaw[i]);
      const sEnd = extractTrailingHarakat(spokenTokensRaw[i]);
      if (tEnd && sEnd && tEnd !== sEnd) {
        endingMismatchCount++;
        if (!firstDiffTarget) firstDiffTarget = targetTokensRaw[i];
      }
    }
    if (endingMismatchCount > 0) {
      return {
        deduction: Math.min(8, endingMismatchCount * 4),
        advisoryIrabAr: `تقييم الإعراب وأواخر الكلمات (مؤثر في الدرجة): اختلف ضبط آخر الكلمة عند «${firstDiffTarget}» — راجع الحركة الإعرابية المناسبة للموقع.`,
        advisoryIrabEn: `I’rab & word-ending check (counted in score): ending vowel differed near «${firstDiffTarget}».`,
      };
    }
    return {
      deduction: 0,
      advisoryIrabAr: 'تقييم الإعراب وأواخر الكلمات: ضبط أواخر الكلمات وحركات الوصل سليم وموافق للموقع الإعرابي.',
      advisoryIrabEn: 'I’rab & word-ending check: final vowels and endings match the grammatical role cleanly.',
    };
  }

  if (tanweenWord || targetTokensRaw.length >= 3) {
    const focusTok = tanweenWord || targetTokensRaw[targetTokensRaw.length - 1];
    return {
      deduction: 0,
      advisoryIrabAr: `معيار المتقدّم (الإعراب والوصل): حافظ على ضبط آخر الكلمة «${focusTok}» عند القراءة المتصلة مع استيفاء مخارج الحروف.`,
      advisoryIrabEn: `Advanced focus (I’rab & flow): keep exact case timing around «${focusTok}» during connected speech.`,
    };
  }

  return { deduction: 0 };
}

export function evaluatePronunciationAttempt(
  targetAr: string,
  spokenRawAr: string,
  level: ProficiencyLevel = 'intermediate'
): PronunciationEvalResult {
  // Ignore standalone punctuation-only tokens so punctuation never counts as missed words
  const targetTokensRaw = targetAr
    .trim()
    .split(/\s+/)
    .filter((tok) => toFairPronunciationWord(tok).length > 0);
  const spokenTokensRaw = spokenRawAr
    .trim()
    .split(/\s+/)
    .filter((tok) => toFairPronunciationWord(tok).length > 0);

  if (spokenTokensRaw.length === 0) {
    return {
      scorePercent: 0,
      evaluationLevel: level,
      spokenTextAr: '',
      tokens: targetTokensRaw.map((w) => ({
        targetWordAr: w,
        status: 'missed',
      })),
      summaryAr: 'لم يصل نصّ صوتي واضح. جرّب التسجيل مرة أخرى.',
      summaryEn: 'No speech transcript captured yet. Try recording again.',
      nextStepTipAr: 'اقترب من الميكروفون قليلاً وابدأ بنطق الكلمة الأولى بهدوء ووضوح.',
      nextStepTipEn: 'Move closer to your mic and articulate the first word steadily.',
    };
  }

  // Whole-phrase normalized match (handles ASR spacing quirks like "يا أخي" vs "ياخي" or "إن شاء" vs "إنشاء")
  const joinedTargetFair = targetTokensRaw.map(toFairPronunciationWord).join('');
  const joinedSpokenFair = spokenTokensRaw.map(toFairPronunciationWord).join('');
  const joinedTargetRelaxed = targetTokensRaw.map(toHamzaSeatRelaxedWord).join('');
  const joinedSpokenRelaxed = spokenTokensRaw.map(toHamzaSeatRelaxedWord).join('');

  if (
    joinedTargetFair.length > 0 &&
    (joinedTargetFair === joinedSpokenFair || joinedTargetRelaxed === joinedSpokenRelaxed)
  ) {
    const irabCheck = buildPronunciationIrabTip(targetTokensRaw, spokenTokensRaw, level);
    const exactScore = Math.max(85, 100 - irabCheck.deduction);
    return {
      scorePercent: exactScore,
      evaluationLevel: level,
      spokenTextAr: spokenRawAr.trim(),
      tokens: targetTokensRaw.map((targetWord, idx) => ({
        targetWordAr: targetWord,
        spokenWordAr: spokenTokensRaw[Math.min(idx, spokenTokensRaw.length - 1)] || targetWord,
        status: 'matched',
      })),
      strengthAr:
        level === 'beginner'
          ? 'أتقنت وضوح الكلمات وبناء الجملة بشكل مفهوم ومتسق.'
          : level === 'advanced'
            ? 'أتقنت مخارج الحروف وترابط التركيب اللغوي بدقة عالية.'
            : 'أتقنت وضوح النطق ومخارج الحروف الأساسية في جميع الكلمات.',
      strengthEn:
        level === 'beginner'
          ? 'Clear words and natural sentence phrasing mastered.'
          : level === 'advanced'
            ? 'Crisp letter articulation and cohesive structure mastered.'
            : 'Clear articulation and accurate word flow across the target.',
      summaryAr:
        irabCheck.deduction > 0
          ? 'نطق ممتاز للكلمات! راجع ضبط آخر الكلمة لإتقان التقييم المتقدّم.'
          : 'ممتاز! نطقك واضح ومطابق تماماً للنص الهدف.',
      summaryEn:
        irabCheck.deduction > 0
          ? 'Great pronunciation! Refine final case endings for full Advanced precision.'
          : 'Excellent! All words matched cleanly and accurately.',
      advisoryIrabAr: irabCheck.advisoryIrabAr,
      advisoryIrabEn: irabCheck.advisoryIrabEn,
      nextStepTipAr:
        level === 'beginner'
          ? 'رائع! انتقل للتمرين التالي أو جرّب قراءة الجملة كاملة بنفس الهدوء.'
          : level === 'advanced'
            ? 'حافظ على هذا الاتزان بين مخارج الحروف وضبط أواخر الكلمات عند الوصل.'
            : 'جرّب الآن إطالة المدود وتثبيت الحروف الحلقية والمفخمة في جملة أطول.',
      nextStepTipEn:
        level === 'beginner'
          ? 'Great pace! Try the next target or read a short phrase with the same clarity.'
          : level === 'advanced'
            ? 'Keep this balance of crisp articulation and accurate connected word endings.'
            : 'Next, practice keeping the same clarity across longer connected clauses.',
    };
  }

  const matchedThreshold = level === 'beginner' ? 0.78 : level === 'advanced' ? 0.9 : 0.85;
  const minCandidateSim = level === 'beginner' ? 0.4 : level === 'advanced' ? 0.5 : 0.45;

  const usedSpoken = new Set<number>();
  let earnedPoints = 0;

  const evalTokens: PronunciationWordEval[] = targetTokensRaw.map((targetWord, tIdx) => {
    const tFair = toFairPronunciationWord(targetWord);
    const tRelaxed = toHamzaSeatRelaxedWord(targetWord);
    const tVariants = getTargetPausalVariants(targetWord);

    // 1. Fair normalized match (tashkeel, أ/إ/آ/ا, ة/ه, ى/ي) -> full 1.0 point
    for (let i = 0; i < spokenTokensRaw.length; i++) {
      if (usedSpoken.has(i)) continue;
      if (toFairPronunciationWord(spokenTokensRaw[i]) === tFair) {
        usedSpoken.add(i);
        earnedPoints += 1;
        return {
          targetWordAr: targetWord,
          spokenWordAr: spokenTokensRaw[i],
          status: 'matched',
        };
      }
    }

    // 2. Hamza seat & pausal tanween tolerance -> full 1.0 point
    for (let i = 0; i < spokenTokensRaw.length; i++) {
      if (usedSpoken.has(i)) continue;
      const sFair = toFairPronunciationWord(spokenTokensRaw[i]);
      const sRelaxed = toHamzaSeatRelaxedWord(spokenTokensRaw[i]);
      if (tVariants.includes(sFair) || tVariants.includes(sRelaxed)) {
        usedSpoken.add(i);
        earnedPoints += 1;
        return {
          targetWordAr: targetWord,
          spokenWordAr: spokenTokensRaw[i],
          status: 'matched',
        };
      }
    }

    // 3. Adjacent spoken-token merge tolerance (e.g. ASR split "و الكتاب" for "والكتاب")
    for (let i = 0; i < spokenTokensRaw.length - 1; i++) {
      if (usedSpoken.has(i) || usedSpoken.has(i + 1)) continue;
      const mergedFair =
        toFairPronunciationWord(spokenTokensRaw[i]) +
        toFairPronunciationWord(spokenTokensRaw[i + 1]);
      const mergedRelaxed =
        toHamzaSeatRelaxedWord(spokenTokensRaw[i]) +
        toHamzaSeatRelaxedWord(spokenTokensRaw[i + 1]);
      if (tVariants.includes(mergedFair) || tVariants.includes(mergedRelaxed)) {
        usedSpoken.add(i);
        usedSpoken.add(i + 1);
        earnedPoints += 1;
        return {
          targetWordAr: targetWord,
          spokenWordAr: `${spokenTokensRaw[i]} ${spokenTokensRaw[i + 1]}`,
          status: 'matched',
        };
      }
    }

    // 4. Nearest phonetic / edit-distance match on fair-normalized forms
    let bestIdx = -1;
    let bestSim = 0;
    let bestScoreKey = -1;
    for (let i = 0; i < spokenTokensRaw.length; i++) {
      if (usedSpoken.has(i)) continue;
      const sRelaxed = toHamzaSeatRelaxedWord(spokenTokensRaw[i]);
      const maxLen = Math.max(tRelaxed.length, sRelaxed.length, 1);
      const dist = levenshteinDistance(tRelaxed, sRelaxed);
      const sim = 1 - dist / maxLen;
      const posBonus = Math.abs(i - tIdx) <= 1 ? 0.06 : 0;
      if (sim + posBonus > bestScoreKey) {
        bestScoreKey = sim + posBonus;
        bestSim = sim;
        bestIdx = i;
      }
    }

    if (bestIdx !== -1 && bestSim >= minCandidateSim) {
      usedSpoken.add(bestIdx);
      const spokenWord = spokenTokensRaw[bestIdx];
      const contrast = findFirstLetterContrast(targetWord, spokenWord);
      const hasConfusedContrast = Boolean(contrast.hintAr);

      if (bestSim >= matchedThreshold && (level === 'beginner' || !hasConfusedContrast)) {
        earnedPoints += 1;
      } else if (level === 'beginner') {
        earnedPoints += bestSim >= 0.65 ? 0.9 : Math.max(0.64, bestSim);
      } else if (level === 'advanced') {
        earnedPoints += hasConfusedContrast
          ? Math.min(0.72, Math.max(0.45, bestSim * 0.85))
          : bestSim >= 0.72
            ? Math.max(0.74, bestSim * 0.95)
            : Math.max(0.42, bestSim * 0.9);
      } else {
        earnedPoints += bestSim >= 0.72 ? Math.max(0.78, bestSim) : Math.max(0.52, bestSim);
      }

      const isMatched =
        bestSim >= matchedThreshold && (level === 'beginner' || !hasConfusedContrast);

      return {
        targetWordAr: targetWord,
        spokenWordAr: spokenWord,
        status: isMatched ? 'matched' : 'near',
        hintAr: contrast.hintAr,
        hintEn: contrast.hintEn,
      };
    }

    return {
      targetWordAr: targetWord,
      status: 'missed',
      hintAr: 'لم تُسمع هذه الكلمة بوضوح.',
      hintEn: 'Word was missed or unclear.',
    };
  });

  let scorePercent: number;
  const allMatched = evalTokens.length > 0 && evalTokens.every((t) => t.status === 'matched');

  if (allMatched) {
    scorePercent = 100;
  } else if (targetTokensRaw.length === 1 && spokenTokensRaw.length >= 1) {
    const tVariants = getTargetPausalVariants(targetTokensRaw[0]);
    const bestCharSim = spokenTokensRaw.reduce((best, tok) => {
      const sFair = toFairPronunciationWord(tok);
      const sRelaxed = toHamzaSeatRelaxedWord(tok);
      if (tVariants.includes(sFair) || tVariants.includes(sRelaxed)) {
        return 100;
      }
      const baseTarget = toHamzaSeatRelaxedWord(targetTokensRaw[0]);
      const maxLen = Math.max(baseTarget.length, sRelaxed.length, 1);
      const rawSim = (1 - levenshteinDistance(baseTarget, sRelaxed) / maxLen) * 100;
      const adjustedSim =
        level === 'beginner'
          ? Math.min(100, rawSim + 8)
          : level === 'advanced'
            ? rawSim * 0.95
            : rawSim;
      return Math.max(best, Math.round(adjustedSim));
    }, 0);
    scorePercent = Math.max(0, Math.min(100, bestCharSim));
  } else {
    scorePercent = Math.max(
      0,
      Math.min(100, Math.round((earnedPoints / Math.max(1, targetTokensRaw.length)) * 100))
    );
  }

  const irabCheck = buildPronunciationIrabTip(targetTokensRaw, spokenTokensRaw, level);
  if (irabCheck.deduction > 0) {
    scorePercent = Math.max(40, scorePercent - irabCheck.deduction);
  }

  const matchedCount = evalTokens.filter((t) => t.status === 'matched').length;
  const nearCount = evalTokens.filter((t) => t.status === 'near').length;

  let strengthAr: string;
  let strengthEn: string;
  if (matchedCount === targetTokensRaw.length) {
    strengthAr =
      level === 'beginner'
        ? 'أتقنت وضوح جميع الكلمات وبناء العبارة بشكل مفهوم.'
        : level === 'advanced'
          ? 'أتقنت نطق الكلمات بدقة وتماسك تركيبي عالٍ.'
          : 'أتقنت نطق جميع الكلمات ومخارجها بوضوح.';
    strengthEn =
      level === 'beginner'
        ? 'All words came through clearly with solid sentence phrasing.'
        : level === 'advanced'
          ? 'High articulation accuracy and cohesive phrasing across every word.'
          : 'Clean articulation and steady pacing across every word.';
  } else if (matchedCount > 0) {
    strengthAr = `أتقنت نطق ${matchedCount} من أصل ${targetTokensRaw.length} ${targetTokensRaw.length === 1 ? 'كلمة' : 'كلمات'} بوضوح${nearCount > 0 ? '، مع تقارب جيد في البقية' : ''}.`;
    strengthEn = `You nailed ${matchedCount}/${targetTokensRaw.length} word(s) clearly${nearCount > 0 ? ' with close sound alignment on the rest' : ''}.`;
  } else if (nearCount > 0) {
    strengthAr = 'محاولة واضحة — بنية الكلمة الأساسية مفهومة وقريبة جداً من الهدف.';
    strengthEn = 'Good clear attempt — your core word shape is very close to the target.';
  } else {
    strengthAr = 'مبادرة طيبة بالتسجيل — الاستماع السريع قبل الإعادة يرفع الوضوح فوراً.';
    strengthEn = 'Great initiative speaking aloud — one quick listen before retrying lifts clarity fast.';
  }

  let summaryAr = 'أحسنت! نطقك واضح وقريب جداً من الهدف.';
  let summaryEn = 'Great job! Your pronunciation is clear and accurate.';
  if (scorePercent >= 96) {
    summaryAr = 'ممتاز! نطقك واضح ومطابق للنص الهدف.';
    summaryEn = 'Excellent! Clean, accurate pronunciation.';
  } else if (scorePercent < 60) {
    summaryAr =
      level === 'beginner'
        ? 'بداية طيبة! ركّز على وضوح كل كلمة منفردة ثم اربطها بهدوء.'
        : 'بداية طيبة! استمع للنطق الأبطأ ثم أعد المحاولة مع إبراز مخارج الحروف.';
    summaryEn =
      level === 'beginner'
        ? 'Good start! Focus on one clear word at a time, then link calmly.'
        : 'Good effort! Listen at a slower speed and focus on crisp letter articulation.';
  } else if (scorePercent < 88) {
    summaryAr =
      level === 'beginner'
        ? 'جيد جداً! نطقك مفهوم، وراجع فقط الكلمات المظلّلة لزيادة الوضوح.'
        : level === 'advanced'
          ? 'أداء متقدم جيد! راجع الحروف المظلّلة ودقة أواخر الكلمات للوصول للإتقان الكامل.'
          : 'نطق جيد جداً! راجع الكلمات المظلّلة لإتقان مخارج الحروف وترابط الجملة.';
    summaryEn =
      level === 'beginner'
        ? 'Very good! Your meaning is clear — polish the highlighted words for extra clarity.'
        : level === 'advanced'
          ? 'Solid advanced delivery! Sharpen the highlighted consonants and word endings.'
          : 'Very good! Check the highlighted letters to sharpen articulation and flow.';
  }

  const firstHintToken = evalTokens.find((t) => t.status !== 'matched' && t.hintAr);
  const nextStepTipAr = firstHintToken?.hintAr
    ? `${firstHintToken.hintAr} أعد الاستماع مرة ثم سجّل بهدوء.`
    : level === 'beginner'
      ? 'واصل بنفس الثقة؛ ركّز على وضوح الكلمة الأولى والوقفة الهادئة.'
      : level === 'advanced'
        ? 'حافظ على ثبات مخارج الحروف المتقاربة وضبط أواخر الكلمات في الوصل.'
        : 'أبرز الحروف المفخمة والحلقية مع ربط كلمات الجملة بسلاسة.';
  const nextStepTipEn = firstHintToken?.hintEn
    ? `${firstHintToken.hintEn} Replay once, then re-record steadily.`
    : level === 'beginner'
      ? 'Keep up the confidence — aim for clear individual words first.'
      : level === 'advanced'
        ? 'Maintain crisp consonant contrasts and accurate connected endings.'
        : 'Project emphatic/throat letters clearly while keeping smooth sentence flow.';

  return {
    scorePercent,
    evaluationLevel: level,
    spokenTextAr: spokenRawAr.trim(),
    tokens: evalTokens,
    strengthAr,
    strengthEn,
    summaryAr,
    summaryEn,
    advisoryIrabAr: irabCheck.advisoryIrabAr,
    advisoryIrabEn: irabCheck.advisoryIrabEn,
    nextStepTipAr,
    nextStepTipEn,
  };
}

export interface DictationCharDiff {
  char: string;
  status: 'match' | 'mismatch' | 'extra' | 'missing';
  expectedChar?: string;
}

export interface DictationSoundFinding {
  key: string;
  titleAr: string;
  titleEn: string;
  detailAr: string;
  detailEn: string;
}

export interface DictationEvalResult {
  isExact: boolean;
  accuracyPercent: number;
  evaluationLevel?: ProficiencyLevel;
  typedDiff: DictationCharDiff[];
  targetChars: Array<{ char: string; matched: boolean }>;
  findings: DictationSoundFinding[];
  strengthAr?: string;
  strengthEn?: string;
  summaryAr: string;
  summaryEn: string;
  advisoryIrabAr?: string;
  advisoryIrabEn?: string;
  nextStepTipAr?: string;
  nextStepTipEn?: string;
}

interface AlignOp {
  type: 'match' | 'sub' | 'ins' | 'del';
  targetChar?: string;
  typedChar?: string;
}

function alignArabicStrings(target: string, typed: string): AlignOp[] {
  const m = target.length;
  const n = typed.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = target[i - 1] === typed[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }

  const ops: AlignOp[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + (target[i - 1] === typed[j - 1] ? 0 : 1)) {
      ops.push({
        type: target[i - 1] === typed[j - 1] ? 'match' : 'sub',
        targetChar: target[i - 1],
        typedChar: typed[j - 1],
      });
      i--;
      j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      ops.push({ type: 'del', targetChar: target[i - 1] });
      i--;
    } else {
      ops.push({ type: 'ins', typedChar: typed[j - 1] });
      j--;
    }
  }
  return ops.reverse();
}

export function evaluateDictationInput(
  targetAr: string,
  typedRawAr: string,
  level: ProficiencyLevel = 'intermediate'
): DictationEvalResult {
  // Beginner softens أ/إ/آ->ا, ى->ي, ة->ه; Intermediate keeps ة/ه exact; Advanced checks أ/إ/آ hamza placement too
  const normalizeForDictation = (s: string) => {
    const bare = toExactBareArabic(s).replace(/ى/g, 'ي');
    if (level === 'beginner') {
      return bare.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه');
    }
    if (level === 'intermediate') {
      return bare.replace(/[أإآ]/g, 'ا');
    }
    return bare;
  };

  const targetBare = normalizeForDictation(targetAr);
  const typedBare = normalizeForDictation(typedRawAr);

  if (!typedBare) {
    return {
      isExact: false,
      accuracyPercent: 0,
      evaluationLevel: level,
      typedDiff: [],
      targetChars: [...toExactBareArabic(targetAr)].map((char) => ({ char, matched: false })),
      findings: [],
      summaryAr: 'اكتب ما سمعته باللغة العربية أولاً ثم اضغط على «تحقّق».',
      summaryEn: 'Type what you heard in Arabic first, then click Check.',
    };
  }

  const exactTargetLetters = toExactBareArabic(targetAr);
  const ops = alignArabicStrings(targetBare, typedBare);
  const typedDiff: DictationCharDiff[] = [];
  const targetChars: Array<{ char: string; matched: boolean }> = [];
  const findingsMap = new Map<string, DictationSoundFinding>();

  let matchedCount = 0;
  let targetCursor = 0;

  for (const op of ops) {
    if (op.type === 'match') {
      matchedCount++;
      const displayTargetChar = exactTargetLetters[targetCursor] || op.targetChar || '';
      targetCursor++;
      typedDiff.push({ char: op.typedChar || '', status: 'match' });
      targetChars.push({ char: displayTargetChar, matched: true });
    } else if (op.type === 'sub') {
      const displayTargetChar = exactTargetLetters[targetCursor] || op.targetChar || '';
      targetCursor++;
      const tCh = op.targetChar || '';
      const uCh = op.typedChar || '';
      typedDiff.push({ char: uCh, status: 'mismatch', expectedChar: displayTargetChar });
      targetChars.push({ char: displayTargetChar, matched: false });

      const rule = detectConfusedSoundRule(displayTargetChar, uCh) || detectConfusedSoundRule(tCh, uCh);
      if (rule) {
        findingsMap.set(rule.pairKey, {
          key: rule.pairKey,
          titleAr: `تشابه صوتي: ${rule.labelAr}`,
          titleEn: `Sound pair: ${rule.labelEn}`,
          detailAr: `كتبت «${uCh}» بدلاً من «${displayTargetChar}». استمع مجدداً للتمييز بين الصوتين.`,
          detailEn: `Typed «${uCh}» instead of «${displayTargetChar}». Replay the audio to hear the contrast.`,
        });
      } else if (LONG_VOWEL_CHARS.has(tCh) !== LONG_VOWEL_CHARS.has(uCh)) {
        findingsMap.set('vowel-len', {
          key: 'vowel-len',
          titleAr: 'الحركات القصيرة مقابل حروف المدّ (ا / و / ي)',
          titleEn: 'Short vowels vs. long vowels (ا / و / ي)',
          detailAr: `حرف «${displayTargetChar}» اختلف عن «${uCh}» — انتبه لطول الصوت عند الإملاء.`,
          detailEn: `Contrast «${displayTargetChar}» vs. «${uCh}» — pay attention to vowel length.`,
        });
      }
    } else if (op.type === 'del') {
      const displayTargetChar = exactTargetLetters[targetCursor] || op.targetChar || '';
      targetCursor++;
      targetChars.push({ char: displayTargetChar, matched: false });
      typedDiff.push({ char: displayTargetChar, status: 'missing' });

      if (LONG_VOWEL_CHARS.has(op.targetChar || '')) {
        findingsMap.set('missing-long-vowel', {
          key: 'missing-long-vowel',
          titleAr: 'نقص حرف مدّ طويل (ا / و / ي)',
          titleEn: 'Missing long vowel (ا / و / ي)',
          detailAr: `سقط حرف المدّ «${displayTargetChar}» — الصوت في هذا الموضع ممدود وليس حركة قصيرة فقط.`,
          detailEn: `Missed long vowel «${displayTargetChar}» — hold the vowel sound slightly longer.`,
        });
      }
    } else {
      typedDiff.push({ char: op.typedChar || '', status: 'extra' });
      if (LONG_VOWEL_CHARS.has(op.typedChar || '')) {
        findingsMap.set('extra-long-vowel', {
          key: 'extra-long-vowel',
          titleAr: 'حركة قصيرة كُتبت كحرف مدّ',
          titleEn: 'Short vowel written as a long vowel',
          detailAr: `أضفت حرف «${op.typedChar}» الزائد؛ هنا توجد حركة قصيرة فقط دون مدّ.`,
          detailEn: `Extra «${op.typedChar}» added where there is only a short vowel.`,
        });
      }
    }
  }

  const dist = levenshteinDistance(targetBare, typedBare);
  let accuracyPercent = Math.max(
    0,
    Math.min(100, Math.round((1 - dist / Math.max(targetBare.length, typedBare.length, 1)) * 100))
  );
  const isExact = targetBare === typedBare && matchedCount === targetBare.length;

  // Check optional harakat / case endings for intermediate (advisory only) vs advanced (scored if provided)
  let advisoryIrabAr: string | undefined;
  let advisoryIrabEn: string | undefined;
  const typedHasHarakat = HARAKAT_MARKS_RE.test(typedRawAr);
  const targetTokens = targetAr.trim().split(/\s+/).filter(Boolean);
  const typedTokens = typedRawAr.trim().split(/\s+/).filter(Boolean);
  const tanweenTarget = targetTokens.find((t) => TANWEEN_OR_FINAL_CASE_RE.test(t));

  if (level === 'intermediate') {
    if (typedHasHarakat) {
      let diffWord = '';
      for (let i = 0; i < Math.min(targetTokens.length, typedTokens.length); i++) {
        const tEnd = extractTrailingHarakat(targetTokens[i]);
        const uEnd = extractTrailingHarakat(typedTokens[i]);
        if (tEnd && uEnd && tEnd !== uEnd) {
          diffWord = targetTokens[i];
          break;
        }
      }
      if (diffWord) {
        advisoryIrabAr = `ملاحظة إعرابية إرشادية (لا تؤثر على الدرجة): انتبه لحركة آخر الكلمة «${diffWord}» دون قلق على درجتك.`;
        advisoryIrabEn = `Advisory I’rab note (no score deduction): check the ending vowel on «${diffWord}».`;
      }
    } else if (tanweenTarget) {
      advisoryIrabAr = `ملاحظة إعرابية إرشادية (لا تؤثر على الدرجة): وجود التنوين في «${tanweenTarget}» يثبت ألف التنوين في الرسم الإملائي.`;
      advisoryIrabEn = `Advisory I’rab note (no score deduction): tanween on «${tanweenTarget}» retains its trailing alif in spelling.`;
    }
  } else if (level === 'advanced') {
    if (typedHasHarakat) {
      let endingDiffs = 0;
      let firstWord = '';
      for (let i = 0; i < Math.min(targetTokens.length, typedTokens.length); i++) {
        const tEnd = extractTrailingHarakat(targetTokens[i]);
        const uEnd = extractTrailingHarakat(typedTokens[i]);
        if (tEnd && uEnd && tEnd !== uEnd) {
          endingDiffs++;
          if (!firstWord) firstWord = targetTokens[i];
        }
      }
      if (endingDiffs > 0) {
        accuracyPercent = Math.max(40, accuracyPercent - Math.min(8, endingDiffs * 4));
        advisoryIrabAr = `دقة الإعراب وأواخر الكلمات (مؤثر في التقييم): راجع حركة آخر «${firstWord}» لمطابقة الموقع الإعرابي.`;
        advisoryIrabEn = `I’rab & endings check (counted in score): check the final vowel on «${firstWord}».`;
      }
    } else if (tanweenTarget) {
      advisoryIrabAr = `معيار المتقدّم: راعِ كتابة الهمزات وأواخر الكلمات والتنوين مثل «${tanweenTarget}» بدقة تامة.`;
      advisoryIrabEn = `Advanced check: verify hamza placement and word endings such as «${tanweenTarget}».`;
    }
  }

  const strengthAr =
    isExact
      ? 'أتقنت التمييز السمعي وكتابة حروف الكلمة/الجملة بدقة كاملة.'
      : matchedCount >= Math.ceil(targetBare.length * 0.7)
        ? `أتقنت كتابة ${matchedCount} من أصل ${targetBare.length} حرفاً في مواضعها الصحيحة.`
        : 'محاولة طيبة في التقاط الحروف الأساسية للكلمة المسموعة.';
  const strengthEn =
    isExact
      ? 'Spot-on listening and accurate Arabic spelling.'
      : matchedCount >= Math.ceil(targetBare.length * 0.7)
        ? `You captured ${matchedCount}/${targetBare.length} letters accurately.`
        : 'Good start capturing the core Arabic letters you heard.';

  const findings = Array.from(findingsMap.values());
  const nextStepTipAr =
    findings.length > 0
      ? `ركّز في المرة القادمة على: ${findings[0].titleAr}`
      : level === 'beginner'
        ? 'استمر بالتدرب على الكلمات الشائعة بالسرعة المريحة لك.'
        : level === 'advanced'
          ? 'انتبه لمواضع الهمزة والتاء المربوطة وأواخر الكلمات أثناء الإملاء.'
          : 'قارن بين الحروف المفخمة والمرققة وحافظ على التمييز بين «ة» و«هـ».';
  const nextStepTipEn =
    findings.length > 0
      ? `Next try focus: ${findings[0].titleEn}.`
      : level === 'beginner'
        ? 'Keep practicing core words at a steady listening speed.'
        : level === 'advanced'
          ? 'Watch hamza seats, tāʾ marbūṭa, and word endings carefully.'
          : 'Listen closely for emphatic contrasts and ة vs. هـ word endings.';

  return {
    isExact,
    accuracyPercent,
    evaluationLevel: level,
    typedDiff,
    targetChars,
    findings,
    strengthAr,
    strengthEn,
    summaryAr: isExact
      ? 'ممتاز! إملاؤك مطابق تماماً للنص المسموع.'
      : accuracyPercent >= 80
        ? 'قريب جداً! راجع الحروف المظلّلة لملاحظة الفروق الصوتية الدقيقة.'
        : 'محاولة طيبة! استمع بسرعة أبطأ (0.75x) وراقب الحروف المتقاربة والمدود.',
    summaryEn: isExact
      ? 'Exact match! Great listening and Arabic spelling.'
      : accuracyPercent >= 80
        ? 'Very close! Review the highlighted letters to sharpen subtle sound distinctions.'
        : 'Good effort! Replay at 0.75x speed and compare the highlighted consonants and vowel lengths.',
    advisoryIrabAr,
    advisoryIrabEn,
    nextStepTipAr,
    nextStepTipEn,
  };
}
