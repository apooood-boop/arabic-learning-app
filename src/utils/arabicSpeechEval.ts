import { useCallback, useEffect, useRef, useState } from 'react';
import { FreeSpeechEvaluation } from '../types/arabic';
import { applySmartPartialTashkeel, normalizeArabicWord, stripTashkeel } from './arabic';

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
  const manualStopRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    manualStopRef.current = true;
    clearTimer();
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }
    setIsListening(false);
    setInterimTranscript('');
  }, [clearTimer]);

  const reset = useCallback(() => {
    manualStopRef.current = true;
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
    finalSegmentsRef.current = [];
    setTranscript('');
    setInterimTranscript('');
    setErrorKind(null);
    setElapsedSeconds(0);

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
        const combinedFinal = finalized.trim();
        if (combinedFinal) {
          finalSegmentsRef.current = [combinedFinal];
          setTranscript(combinedFinal);
        }
        setInterimTranscript(interim.trim());
      };

      rec.onerror = (event) => {
        const code = (event?.error || '').toLowerCase();
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setErrorKind('permission-denied');
        } else if (code === 'audio-capture') {
          setErrorKind('no-mic');
        } else if (code === 'no-speech') {
          if (!continuous) {
            setErrorKind('no-speech');
          }
        } else if (code === 'network') {
          setErrorKind('network');
        } else if (code === 'aborted') {
          if (!manualStopRef.current) {
            setErrorKind('aborted');
          }
        } else {
          setErrorKind('unknown');
        }
        if (code !== 'no-speech' || !continuous) {
          clearTimer();
          setIsListening(false);
        }
      };

      rec.onend = () => {
        clearTimer();
        setIsListening(false);
        setInterimTranscript((currentInterim) => {
          if (currentInterim.trim() && finalSegmentsRef.current.length === 0) {
            setTranscript(currentInterim.trim());
          }
          return '';
        });
      };

      recognitionRef.current = rec;
      rec.start();
      return true;
    } catch {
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
    .replace(/\u0640/g, '')
    .replace(/[«»"'()[\]{}.,،؛:؟!\-—]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toRelaxedBareWord(word: string): string {
  return normalizeArabicWord(word)
    .replace(/ة$/g, 'ه')
    .replace(/[ؤئء]/g, 'ا');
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
  const tBare = toExactBareArabic(targetWord);
  const sBare = toExactBareArabic(spokenWord);
  const minLen = Math.min(tBare.length, sBare.length);
  for (let i = 0; i < minLen; i++) {
    if (tBare[i] !== sBare[i]) {
      const rule = detectConfusedSoundRule(tBare[i], sBare[i]);
      if (rule) {
        return {
          hintAr: `انتبه إلى ${rule.labelAr}: نطقت «${sBare[i]}» بدل «${tBare[i]}»`,
          hintEn: `Watch ${rule.labelEn}: heard «${sBare[i]}» instead of «${tBare[i]}»`,
        };
      }
    }
  }
  if (Math.abs(tBare.length - sBare.length) >= 1) {
    const missingLong = [...tBare].some((ch) => LONG_VOWEL_CHARS.has(ch) && !sBare.includes(ch));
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
  spokenTextAr: string;
  tokens: PronunciationWordEval[];
  summaryAr: string;
  summaryEn: string;
}

export function evaluatePronunciationAttempt(
  targetAr: string,
  spokenRawAr: string
): PronunciationEvalResult {
  const targetTokensRaw = targetAr.trim().split(/\s+/).filter(Boolean);
  const spokenTokensRaw = spokenRawAr.trim().split(/\s+/).filter(Boolean);

  if (spokenTokensRaw.length === 0) {
    return {
      scorePercent: 0,
      spokenTextAr: '',
      tokens: targetTokensRaw.map((w) => ({
        targetWordAr: w,
        status: 'missed',
      })),
      summaryAr: 'لم يصل نصّ صوتي واضح. جرّب التسجيل مرة أخرى.',
      summaryEn: 'No speech transcript captured yet. Try recording again.',
    };
  }

  const usedSpoken = new Set<number>();
  let earnedPoints = 0;
  const evalTokens: PronunciationWordEval[] = targetTokensRaw.map((targetWord, tIdx) => {
    const tExact = toExactBareArabic(targetWord);
    const tRelaxed = toRelaxedBareWord(targetWord);

    // 1. Exact bare match
    let matchIdx = -1;
    for (let i = 0; i < spokenTokensRaw.length; i++) {
      if (usedSpoken.has(i)) continue;
      if (toExactBareArabic(spokenTokensRaw[i]) === tExact) {
        matchIdx = i;
        break;
      }
    }
    if (matchIdx !== -1) {
      usedSpoken.add(matchIdx);
      earnedPoints += 1;
      return {
        targetWordAr: targetWord,
        spokenWordAr: spokenTokensRaw[matchIdx],
        status: 'matched',
      };
    }

    // 2. Relaxed match (hamza seat / ta marbuta tolerance)
    for (let i = 0; i < spokenTokensRaw.length; i++) {
      if (usedSpoken.has(i)) continue;
      if (toRelaxedBareWord(spokenTokensRaw[i]) === tRelaxed) {
        usedSpoken.add(i);
        earnedPoints += 0.95;
        return {
          targetWordAr: targetWord,
          spokenWordAr: spokenTokensRaw[i],
          status: 'matched',
        };
      }
    }

    // 3. Nearest phonetic / edit-distance match
    let bestIdx = -1;
    let bestRatio = 0;
    for (let i = 0; i < spokenTokensRaw.length; i++) {
      if (usedSpoken.has(i)) continue;
      const sRelaxed = toRelaxedBareWord(spokenTokensRaw[i]);
      const maxLen = Math.max(tRelaxed.length, sRelaxed.length, 1);
      const dist = levenshteinDistance(tRelaxed, sRelaxed);
      const sim = 1 - dist / maxLen;
      // Prefer nearby position slightly
      const posBonus = Math.abs(i - tIdx) <= 1 ? 0.08 : 0;
      if (sim + posBonus > bestRatio) {
        bestRatio = sim;
        bestIdx = i;
      }
    }

    if (bestIdx !== -1 && bestRatio >= 0.45) {
      usedSpoken.add(bestIdx);
      const spokenWord = spokenTokensRaw[bestIdx];
      const contrast = findFirstLetterContrast(targetWord, spokenWord);
      earnedPoints += Math.max(0.45, bestRatio);
      return {
        targetWordAr: targetWord,
        spokenWordAr: spokenWord,
        status: bestRatio >= 0.85 ? 'matched' : 'near',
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

  // For single-word targets, compute fine-grained character similarity too
  let scorePercent: number;
  if (targetTokensRaw.length === 1 && spokenTokensRaw.length >= 1) {
    const tExact = toExactBareArabic(targetTokensRaw[0]);
    const bestCharSim = spokenTokensRaw.reduce((best, tok) => {
      const sExact = toExactBareArabic(tok);
      const maxLen = Math.max(tExact.length, sExact.length, 1);
      const sim = Math.round((1 - levenshteinDistance(tExact, sExact) / maxLen) * 100);
      return Math.max(best, sim);
    }, 0);
    scorePercent = Math.max(0, Math.min(100, bestCharSim));
  } else {
    scorePercent = Math.max(
      0,
      Math.min(100, Math.round((earnedPoints / Math.max(1, targetTokensRaw.length)) * 100))
    );
  }

  let summaryAr = 'أحسنت! نطقك واضح وقريب جداً من الهدف.';
  let summaryEn = 'Great job! Your pronunciation is clear and accurate.';
  if (scorePercent < 60) {
    summaryAr = 'بداية طيبة! استمع للنطق البطيء (0.75x) ثم أعد المحاولة بهدوء.';
    summaryEn = 'Good effort! Listen at slow speed (0.75x) and try repeating steadily.';
  } else if (scorePercent < 88) {
    summaryAr = 'نطق جيد جداً! راجع الكلمات المظلّلة لإتقان مخارج الحروف بدقة.';
    summaryEn = 'Very good! Check the highlighted parts to sharpen sound clarity.';
  }

  return {
    scorePercent,
    spokenTextAr: spokenRawAr.trim(),
    tokens: evalTokens,
    summaryAr,
    summaryEn,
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
  typedDiff: DictationCharDiff[];
  targetChars: Array<{ char: string; matched: boolean }>;
  findings: DictationSoundFinding[];
  summaryAr: string;
  summaryEn: string;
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

export function evaluateDictationInput(targetAr: string, typedRawAr: string): DictationEvalResult {
  // Normalize alif-hamza variations softly for fair matching unless hamza vs ayn
  const normalizeForDictation = (s: string) =>
    toExactBareArabic(s)
      .replace(/ى/g, 'ي')
      .replace(/[أإآ]/g, 'ا');

  const targetBare = normalizeForDictation(targetAr);
  const typedBare = normalizeForDictation(typedRawAr);

  if (!typedBare) {
    return {
      isExact: false,
      accuracyPercent: 0,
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
  const accuracyPercent = Math.max(
    0,
    Math.min(100, Math.round((1 - dist / Math.max(targetBare.length, typedBare.length, 1)) * 100))
  );
  const isExact = targetBare === typedBare && matchedCount === targetBare.length;

  return {
    isExact,
    accuracyPercent,
    typedDiff,
    targetChars,
    findings: Array.from(findingsMap.values()),
    summaryAr: isExact
      ? 'ممتاز! إملاؤك مطابق تماماً للنص المسموع.'
      : accuracyPercent >= 80
        ? 'قريب جداً! راجع الحروف المظلّلة بالبرتقالي لملاحظة الفروق الصوتية الدقيقة.'
        : 'محاولة طيبة! استمع بسرعة أبطأ (0.75x) وراقب الحروف المتقاربة والمدود.',
    summaryEn: isExact
      ? 'Exact match! Great listening and Arabic spelling.'
      : accuracyPercent >= 80
        ? 'Very close! Review the highlighted letters to sharpen subtle sound distinctions.'
        : 'Good effort! Replay at 0.75x speed and compare the highlighted consonants and vowel lengths.',
  };
}

export function buildFallbackFreeSpeechEvaluation(
  transcriptRaw: string,
  notice?: string
): FreeSpeechEvaluation {
  const trimmed = transcriptRaw.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const arabicWords = words.filter((w) => /[\u0600-\u06FF]/.test(w));

  const issues: FreeSpeechEvaluation['pronunciationIssues'] = [];
  // Check conservatively for mixed non-Arabic latin tokens or stray single-letter fragments
  const nonArabicTokens = words.filter((w) => /[A-Za-z]/.test(w));
  if (nonArabicTokens.length > 0) {
    issues.push({
      spokenWordAr: nonArabicTokens[0],
      targetWordAr: arabicWords[0] || 'العربية',
      noteAr: 'التُقطت كلمة بغير العربية — جرّب نطقها بوضوح بالعربية.',
      noteEn: 'A non-Arabic word was picked up here — try pronouncing it cleanly in Arabic.',
    });
  }

  const clarityScore =
    arabicWords.length === 0
      ? 60
      : Math.max(76, Math.min(96, 86 + Math.min(8, Math.floor(arabicWords.length / 3)) - issues.length * 6));

  return {
    transcriptAr: applySmartPartialTashkeel(trimmed),
    clarityScore,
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
    source: 'fallback',
    notice,
  };
}
