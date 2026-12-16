import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookPlus,
  Check,
  CheckCircle2,
  Eraser,
  Loader2,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  ProficiencyLevel,
  SentencePair,
  VocabCard,
  WordAnalysis,
} from '../types/arabic';
import {
  formatMinimalArabicRoot,
  inferArabicWordType,
  invalidateCachedArabicAudio,
  isValidArabicTashkeelAnchor,
  normalizeArabicWord,
  normalizeStandaloneArabicKey,
  sanitizeArabicTashkeel,
  speakArabic,
  stripFinalIrabForSpeech,
  stripTashkeel,
  unlockArabicAudioContext,
} from '../utils/arabic';
import { stopAllAppAudio } from '../utils/audioManager';
import {
  analyzeArabicWordClient,
  isFakePlaceholderTranslation,
} from '../utils/geminiClient';
import {
  normalizeVocabTags,
  parseTagInput,
  SUGGESTED_VOCAB_TAGS,
} from '../utils/vocabTags';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';

interface AddVocabCardModalProps {
  isOpen: boolean;
  existingCards: VocabCard[];
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  availableTags?: string[];
  defaultLevel?: ProficiencyLevel;
  onAddCard: (newCard: VocabCard) => Promise<void> | void;
  onClose: () => void;
}

type FocusedArabicTarget =
  | { kind: 'word' }
  | { kind: 'arabicMeaning' }
  | { kind: 'example'; index: number };

const TASHKEEL_BUTTONS: Array<{ mark: string; labelAr: string; labelEn: string }> = [
  { mark: '\u064E', labelAr: 'ـَ', labelEn: 'Fatha' },
  { mark: '\u064F', labelAr: 'ـُ', labelEn: 'Damma' },
  { mark: '\u0650', labelAr: 'ـِ', labelEn: 'Kasra' },
  { mark: '\u0652', labelAr: 'ـْ', labelEn: 'Sukun' },
  { mark: '\u0651', labelAr: 'ـّ', labelEn: 'Shaddah' },
  { mark: '\u064B', labelAr: 'ـً', labelEn: 'Tanwin Fath' },
  { mark: '\u064C', labelAr: 'ـٌ', labelEn: 'Tanwin Damm' },
  { mark: '\u064D', labelAr: 'ـٍ', labelEn: 'Tanwin Kasr' },
];

const WORD_TYPE_OPTIONS: Array<{ typeAr: string; defaultPos: string; labelEn: string }> = [
  { typeAr: 'اسم', defaultPos: 'Noun', labelEn: 'Noun' },
  { typeAr: 'فعل', defaultPos: 'Verb', labelEn: 'Verb' },
  { typeAr: 'صفة', defaultPos: 'Adjective', labelEn: 'Adjective' },
  { typeAr: 'ظرف', defaultPos: 'Adverb', labelEn: 'Adverb' },
  { typeAr: 'حرف', defaultPos: 'Particle', labelEn: 'Particle' },
  { typeAr: 'ضمير', defaultPos: 'Pronoun', labelEn: 'Pronoun' },
];

const EMPTY_EXAMPLE = (): SentencePair => ({
  arabic: '',
  english: '',
  contextLabel: 'Custom Example',
});

export function AddVocabCardModal({
  isOpen,
  existingCards,
  speechRate,
  onChangeSpeechRate,
  availableTags = [],
  defaultLevel = 'intermediate',
  onAddCard,
  onClose,
}: AddVocabCardModalProps) {
  const [wordAr, setWordAr] = useState('');
  const [level, setLevel] = useState<ProficiencyLevel>(defaultLevel);
  const [simpleArabicMeaning, setSimpleArabicMeaning] = useState('');
  const [englishMeaning, setEnglishMeaning] = useState('');
  const [root, setRoot] = useState('');
  const [transliteration, setTransliteration] = useState('');
  const [wordType, setWordType] = useState('اسم');
  const [partOfSpeech, setPartOfSpeech] = useState('Noun');
  const [examples, setExamples] = useState<SentencePair[]>(() => [EMPTY_EXAMPLE()]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');

  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [autoGenNotice, setAutoGenNotice] = useState<{
    tone: 'success' | 'warning' | 'error';
    text: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [anchorHint, setAnchorHint] = useState<string | null>(null);

  const [usedAutoGenerate, setUsedAutoGenerate] = useState(false);
  const [autoGenSource, setAutoGenSource] = useState<WordAnalysis['source'] | undefined>(
    undefined
  );
  const [vocalizedOverride, setVocalizedOverride] = useState('');

  const [previewTarget, setPreviewTarget] = useState<'word' | number | null>(null);
  const [previewPhase, setPreviewPhase] = useState<'idle' | 'loading' | 'playing'>('idle');

  const activeTargetRef = useRef<FocusedArabicTarget>({ kind: 'word' });
  const wordInputRef = useRef<HTMLInputElement | null>(null);
  const arabicMeaningInputRef = useRef<HTMLInputElement | null>(null);
  const exampleRefs = useRef<Array<HTMLTextAreaElement | null>>([]);
  const genSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      genSeqRef.current += 1;
    };
  }, []);

  // Reset form cleanly whenever modal opens
  useEffect(() => {
    if (!isOpen) {
      genSeqRef.current += 1;
      stopAllAppAudio();
      return;
    }

    setWordAr('');
    setLevel(defaultLevel);
    setSimpleArabicMeaning('');
    setEnglishMeaning('');
    setRoot('');
    setTransliteration('');
    setWordType('اسم');
    setPartOfSpeech('Noun');
    setExamples([EMPTY_EXAMPLE()]);
    setTags([]);
    setTagInput('');
    setIsGenerating(false);
    setIsSaving(false);
    setAutoGenNotice(null);
    setErrorMsg(null);
    setAnchorHint(null);
    setUsedAutoGenerate(false);
    setAutoGenSource(undefined);
    setVocalizedOverride('');
    setPreviewTarget(null);
    setPreviewPhase('idle');
    activeTargetRef.current = { kind: 'word' };

    const focusTimer = window.setTimeout(() => {
      wordInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(focusTimer);
  }, [defaultLevel, isOpen]);

  // Escape key closes safely without interfering with underlying Focus Card keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        e.preventDefault();
        genSeqRef.current += 1;
        stopAllAppAudio();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, isSaving, onClose]);

  const normalizedInputKey = useMemo(() => {
    const clean = wordAr.trim();
    if (!clean) return '';
    return normalizeStandaloneArabicKey(clean) || normalizeArabicWord(clean);
  }, [wordAr]);

  const rawInputKey = useMemo(() => {
    const clean = wordAr.trim();
    if (!clean) return '';
    return normalizeArabicWord(clean);
  }, [wordAr]);

  const duplicateCard = useMemo(() => {
    if (!normalizedInputKey && !rawInputKey) return null;
    return (
      existingCards.find((card) => {
        const cardNorm =
          card.normalizedKey || normalizeStandaloneArabicKey(card.wordWithTashkeel);
        const cardRaw = normalizeArabicWord(card.wordWithTashkeel || card.word);
        return (
          (normalizedInputKey &&
            (cardNorm === normalizedInputKey || cardRaw === normalizedInputKey)) ||
          (rawInputKey && (cardNorm === rawInputKey || cardRaw === rawInputKey))
        );
      }) ?? null
    );
  }, [existingCards, normalizedInputKey, rawInputKey]);

  const deckTagChoices = useMemo(
    () => normalizeVocabTags(availableTags),
    [availableTags]
  );

  const builtInTagChoices = useMemo(
    () =>
      SUGGESTED_VOCAB_TAGS.filter(
        (candidate) =>
          !deckTagChoices.some((existing) => existing.toLowerCase() === candidate.toLowerCase())
      ),
    [deckTagChoices]
  );

  if (!isOpen) return null;

  const handleCloseModal = () => {
    if (isSaving) return;
    genSeqRef.current += 1;
    stopAllAppAudio();
    onClose();
  };

  const insertTashkeelMark = (mark: string) => {
    setAnchorHint(null);
    const target = activeTargetRef.current;

    if (target.kind === 'word') {
      const input = wordInputRef.current;
      const start = input?.selectionStart ?? wordAr.length;
      const end = input?.selectionEnd ?? wordAr.length;
      if (!isValidArabicTashkeelAnchor(wordAr, start)) {
        setAnchorHint('ضع المؤشر مباشرة بعد حرف عربي لإضافة الحركة · Place cursor after an Arabic letter.');
        input?.focus();
        return;
      }
      const next = sanitizeArabicTashkeel(
        wordAr.slice(0, start) + mark + wordAr.slice(end)
      );
      setWordAr(next);
      setErrorMsg(null);
      window.requestAnimationFrame(() => {
        if (input) {
          input.focus();
          const pos = Math.min(next.length, start + mark.length);
          input.setSelectionRange(pos, pos);
        }
      });
      return;
    }

    if (target.kind === 'arabicMeaning') {
      const input = arabicMeaningInputRef.current;
      const start = input?.selectionStart ?? simpleArabicMeaning.length;
      const end = input?.selectionEnd ?? simpleArabicMeaning.length;
      if (!isValidArabicTashkeelAnchor(simpleArabicMeaning, start)) {
        setAnchorHint('ضع المؤشر مباشرة بعد حرف عربي لإضافة الحركة · Place cursor after an Arabic letter.');
        input?.focus();
        return;
      }
      const next = sanitizeArabicTashkeel(
        simpleArabicMeaning.slice(0, start) + mark + simpleArabicMeaning.slice(end)
      );
      setSimpleArabicMeaning(next);
      window.requestAnimationFrame(() => {
        if (input) {
          input.focus();
          const pos = Math.min(next.length, start + mark.length);
          input.setSelectionRange(pos, pos);
        }
      });
      return;
    }

    const idx = target.index;
    const area = exampleRefs.current[idx];
    const currentText = examples[idx]?.arabic ?? '';
    const start = area?.selectionStart ?? currentText.length;
    const end = area?.selectionEnd ?? currentText.length;
    if (!isValidArabicTashkeelAnchor(currentText, start)) {
      setAnchorHint('ضع المؤشر مباشرة بعد حرف عربي لإضافة الحركة · Place cursor after an Arabic letter.');
      area?.focus();
      return;
    }
    const nextText = sanitizeArabicTashkeel(
      currentText.slice(0, start) + mark + currentText.slice(end)
    );
    setExamples((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, arabic: nextText } : item))
    );
    window.requestAnimationFrame(() => {
      if (area) {
        area.focus();
        const pos = Math.min(nextText.length, start + mark.length);
        area.setSelectionRange(pos, pos);
      }
    });
  };

  const clearMarksInActiveField = () => {
    setAnchorHint(null);
    const target = activeTargetRef.current;
    if (target.kind === 'word') {
      setWordAr((prev) => stripTashkeel(prev));
      wordInputRef.current?.focus();
    } else if (target.kind === 'arabicMeaning') {
      setSimpleArabicMeaning((prev) => stripTashkeel(prev));
      arabicMeaningInputRef.current?.focus();
    } else {
      const idx = target.index;
      setExamples((prev) =>
        prev.map((item, i) =>
          i === idx ? { ...item, arabic: stripTashkeel(item.arabic) } : item
        )
      );
      exampleRefs.current[idx]?.focus();
    }
  };

  const handlePreviewAudio = (text: string, target: 'word' | number) => {
    unlockArabicAudioContext();
    const clean = text.trim();
    if (!clean) return;

    if (previewTarget === target) {
      stopAllAppAudio();
      setPreviewTarget(null);
      setPreviewPhase('idle');
      return;
    }

    stopAllAppAudio();
    invalidateCachedArabicAudio(clean, target === 'word' ? 'word' : 'example');

    if (target === 'word') {
      speakArabic(clean, {
        rate: speechRate,
        level,
        naturalPace: level === 'advanced',
        mode: 'word',
        vocalizedText: vocalizedOverride && stripTashkeel(vocalizedOverride) === stripTashkeel(clean)
          ? vocalizedOverride
          : clean,
        meaningHint: englishMeaning.trim() || undefined,
        wordType,
        partOfSpeech,
        onLoading: () => {
          setPreviewTarget(target);
          setPreviewPhase('loading');
        },
        onStart: () => {
          setPreviewTarget(target);
          setPreviewPhase('playing');
        },
        onEnd: () => {
          setPreviewTarget((curr) => (curr === target ? null : curr));
          setPreviewPhase('idle');
        },
        onError: () => {
          setPreviewTarget(null);
          setPreviewPhase('idle');
        },
      });
    } else {
      speakArabic(clean, {
        rate: speechRate,
        level,
        naturalPace: level === 'advanced',
        mode: 'example',
        vocalizedText: clean,
        onLoading: () => {
          setPreviewTarget(target);
          setPreviewPhase('loading');
        },
        onStart: () => {
          setPreviewTarget(target);
          setPreviewPhase('playing');
        },
        onEnd: () => {
          setPreviewTarget((curr) => (curr === target ? null : curr));
          setPreviewPhase('idle');
        },
        onError: () => {
          setPreviewTarget(null);
          setPreviewPhase('idle');
        },
      });
    }
  };

  const handleSelectWordType = (nextType: string) => {
    setWordType(nextType);
    const matched = WORD_TYPE_OPTIONS.find((opt) => opt.typeAr === nextType);
    if (matched) {
      setPartOfSpeech((curr) => {
        const isDefaultPos =
          !curr.trim() || WORD_TYPE_OPTIONS.some((o) => o.defaultPos === curr.trim());
        return isDefaultPos ? matched.defaultPos : curr;
      });
    }
  };

  const handleAutoGenerate = async () => {
    if (isGenerating || isSaving) return;

    const cleanWord = sanitizeArabicTashkeel(wordAr.trim());
    if (!cleanWord || !/[\u0621-\u064A]/.test(cleanWord)) {
      setAutoGenNotice({
        tone: 'error',
        text: 'أدخل كلمة عربية صحيحة أولاً قبل التوليد التلقائي · Please enter an Arabic word first.',
      });
      wordInputRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    setAnchorHint(null);
    setAutoGenNotice(null);
    setIsGenerating(true);

    const requestSeq = ++genSeqRef.current;
    const contextExample = examples.find((ex) => ex.arabic.trim().length > 0)?.arabic.trim();

    try {
      const analysis = await analyzeArabicWordClient({
        word: cleanWord,
        contextSentence: contextExample || cleanWord,
        level,
      });

      if (!mountedRef.current || genSeqRef.current !== requestSeq) {
        return;
      }

      if (!analysis || isFakePlaceholderTranslation(analysis) || !analysis.englishMeaning.trim()) {
        // Keep all manually typed inputs untouched when auto-generation fails
        setAutoGenNotice({
          tone: 'warning',
          text:
            analysis?.notice ||
            'تعذر توليد البيانات تلقائياً حالياً. تم الحفاظ على مدخلاتك — يمكنك إكمال الحقول يدوياً أو المحاولة مرة أخرى.',
        });
        return;
      }

      // Only enrich Arabic tashkeel on wordAr if user typed unvocalized text (or matches base word)
      const userHadNoDiacritics = cleanWord === stripTashkeel(cleanWord);
      if (userHadNoDiacritics && analysis.wordWithTashkeel.trim()) {
        setWordAr(sanitizeArabicTashkeel(analysis.wordWithTashkeel.trim()));
      }
      if (analysis.vocalizedWord?.trim()) {
        setVocalizedOverride(sanitizeArabicTashkeel(analysis.vocalizedWord.trim()));
      }

      setEnglishMeaning(analysis.englishMeaning.trim());
      if (level === 'intermediate' || level === 'advanced') {
        if (analysis.simpleArabicMeaning?.trim()) {
          setSimpleArabicMeaning(sanitizeArabicTashkeel(analysis.simpleArabicMeaning.trim()));
        }
      } else {
        setSimpleArabicMeaning('');
      }

      const formattedRoot = formatMinimalArabicRoot(analysis.root);
      if (formattedRoot) {
        setRoot(formattedRoot);
      }

      if (analysis.transliteration?.trim()) {
        setTransliteration(analysis.transliteration.trim());
      }

      const inferredType = inferArabicWordType(analysis.wordType || analysis.partOfSpeech);
      if (inferredType) {
        setWordType(inferredType);
      }
      if (analysis.partOfSpeech?.trim()) {
        setPartOfSpeech(analysis.partOfSpeech.trim());
      }

      const generatedExamples = (analysis.examples || [])
        .filter((ex) => ex.arabic?.trim())
        .slice(0, 3)
        .map((ex) => ({
          arabic: sanitizeArabicTashkeel(ex.arabic.trim()),
          english: (ex.english || '').trim(),
          contextLabel: ex.contextLabel?.trim() || 'Generated Example',
        }));

      if (generatedExamples.length > 0) {
        setExamples((prev) => {
          const userNonEmpty = prev.filter(
            (ex) => ex.arabic.trim().length > 0 || ex.english.trim().length > 0
          );
          if (userNonEmpty.length === 0) {
            return generatedExamples;
          }
          const seenAr = new Set(
            userNonEmpty.map((ex) => stripTashkeel(ex.arabic).replace(/\s+/g, ' ').trim())
          );
          const merged = [...userNonEmpty];
          for (const g of generatedExamples) {
            const key = stripTashkeel(g.arabic).replace(/\s+/g, ' ').trim();
            if (!seenAr.has(key)) {
              seenAr.add(key);
              merged.push(g);
            }
            if (merged.length >= 3) break;
          }
          return merged;
        });
      }

      setUsedAutoGenerate(true);
      setAutoGenSource(analysis.source ?? 'gemini');
      setAutoGenNotice({
        tone: 'success',
        text:
          analysis.source === 'lexicon'
            ? 'تم جلب المعنى والجذر والمثال من القاموس المدمج — يمكنك تعديل أي حقل بحرية قبل الحفظ.'
            : 'تم توليد المعنى والجذر والمثال تلقائياً — يمكنك مراجعة الحقول وتعديلها قبل الحفظ.',
      });
    } catch (err) {
      if (!mountedRef.current || genSeqRef.current !== requestSeq) {
        return;
      }
      console.error('[Qalam AddVocabCardModal] Auto-generation failed:', err);
      setAutoGenNotice({
        tone: 'error',
        text: 'حدث خطأ أثناء التوليد التلقائي. تم الحفاظ على بياناتك — يمكنك الحفظ يدوياً أو المحاولة مجدداً.',
      });
    } finally {
      if (mountedRef.current && genSeqRef.current === requestSeq) {
        setIsGenerating(false);
      }
    }
  };

  const handleAddTagsFromString = (rawValue: string) => {
    const parsed = parseTagInput(rawValue);
    if (parsed.length === 0) return;
    setTags((prev) => normalizeVocabTags([...prev, ...parsed]));
    setTagInput('');
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const key = tagToRemove.toLowerCase();
    setTags((prev) => prev.filter((t) => t.toLowerCase() !== key));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving || isGenerating) return;

    const cleanedWord = sanitizeArabicTashkeel(wordAr.trim());
    if (!cleanedWord || !/[\u0621-\u064A]/.test(cleanedWord)) {
      setErrorMsg('يرجى إدخال الكلمة العربية أولاً · Please enter a valid Arabic word.');
      wordInputRef.current?.focus();
      return;
    }

    if (duplicateCard) {
      setErrorMsg(
        `هذه الكلمة موجودة بالفعل في بطاقاتك (${duplicateCard.wordWithTashkeel} — ${duplicateCard.englishMeaning}) · This word already exists in your vocabulary deck.`
      );
      return;
    }

    const cleanedMeaning = englishMeaning.trim();
    if (!cleanedMeaning) {
      setErrorMsg(
        'يرجى إدخال معنى الكلمة أو استخدام زر التوليد التلقائي · Please enter the meaning or use Auto-Generate.'
      );
      return;
    }

    const cleanedExamples: SentencePair[] = examples
      .map((ex) => ({
        arabic: sanitizeArabicTashkeel(ex.arabic.trim()),
        english: ex.english.trim(),
        contextLabel: ex.contextLabel?.trim() || 'Custom Example',
      }))
      .filter((ex) => ex.arabic.length > 0);

    const pendingTags = tagInput.trim() ? parseTagInput(tagInput) : [];
    const finalTags = normalizeVocabTags([...tags, ...pendingTags]);
    const cleanedRoot = formatMinimalArabicRoot(root.trim()) || root.trim();
    const cleanedTranslit = transliteration.trim();
    const resolvedPos = partOfSpeech.trim() || 'Noun';
    const resolvedWordType = inferArabicWordType(wordType || resolvedPos);

    const vocalized =
      vocalizedOverride &&
      stripTashkeel(vocalizedOverride) === stripTashkeel(cleanedWord)
        ? vocalizedOverride
        : stripFinalIrabForSpeech(cleanedWord, {
            wordType: resolvedWordType,
            partOfSpeech: resolvedPos,
          });

    const cleanedSimpleArabicMeaning =
      (level === 'intermediate' || level === 'advanced') && simpleArabicMeaning.trim()
        ? sanitizeArabicTashkeel(simpleArabicMeaning.trim())
        : undefined;

    const newCard: VocabCard = {
      id: `vocab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      word: stripTashkeel(cleanedWord) || cleanedWord,
      wordWithTashkeel: cleanedWord,
      vocalizedWord: vocalized,
      normalizedKey:
        normalizeStandaloneArabicKey(cleanedWord) || normalizeArabicWord(cleanedWord),
      partOfSpeech: resolvedPos,
      wordType: resolvedWordType,
      root: cleanedRoot,
      transliteration: cleanedTranslit,
      englishMeaning: cleanedMeaning,
      simpleArabicMeaning: cleanedSimpleArabicMeaning,
      examples: cleanedExamples,
      level,
      source: usedAutoGenerate ? autoGenSource ?? 'gemini' : undefined,
      status: 'needs_review',
      createdAt: Date.now(),
      hasCustomEdits: true,
      tags: finalTags.length > 0 ? finalTags : undefined,
    };

    stopAllAppAudio();
    setIsSaving(true);
    setErrorMsg(null);

    try {
      await Promise.resolve(onAddCard(newCard));
      if (mountedRef.current) {
        setIsSaving(false);
        onClose();
      }
    } catch (err) {
      if (mountedRef.current) {
        setIsSaving(false);
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : 'تعذر حفظ البطاقة حالياً. حاول مرة أخرى.'
        );
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#16200F]/60 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-card-modal-title"
      onClick={handleCloseModal}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden my-auto animate-fade-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] px-5 py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#16200F]/70 border border-[#FACC15]/30 text-[#FACC15]">
              <BookPlus className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="add-card-modal-title"
                className="font-display text-base sm:text-lg font-bold tracking-tight flex flex-wrap items-center gap-2"
              >
                <span className="font-arabic-cairo text-[#FEF08A]">إضافة بطاقة مفردات</span>
                <span className="text-white/40" aria-hidden="true">·</span>
                <span>Add Vocabulary Card</span>
              </h2>
              <p className="text-[11px] text-[#DCE5D3]">
                أضف كلمة جديدة يدوياً أو استخدم التوليد التلقائي للمعنى والجذر والمثال
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCloseModal}
            disabled={isSaving}
            aria-label="Close modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer disabled:opacity-45 touch-manipulation"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-5 space-y-5 max-h-[82dvh] overflow-y-auto overscroll-contain"
        >
          {/* Validation Error Banner */}
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
              <span dir="auto" className="leading-relaxed">
                {errorMsg}
              </span>
            </div>
          )}

          {/* Duplicate Word Warning */}
          {duplicateCard && (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-[#D4A338]/60 bg-[#FBF3DC] px-3.5 py-2.5 text-xs text-[#6B4E0C]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#9A6F14]" aria-hidden="true" />
              <div className="space-y-0.5 min-w-0">
                <p className="font-bold font-arabic-cairo">
                  هذه الكلمة مضافة مسبقاً في بطاقاتك · Word already exists in your deck
                </p>
                <p className="text-[11px] text-[#5A4512]">
                  <span dir="rtl" className="font-arabic-scheherazade text-base font-bold mr-1.5">
                    {duplicateCard.wordWithTashkeel}
                  </span>
                  <span>— {duplicateCard.englishMeaning}</span>
                </p>
              </div>
            </div>
          )}

          {/* Quick Tashkeel Helper Bar */}
          <div className="rounded-xl border border-[#DCE5D3] bg-[#EEF2E9]/70 px-3.5 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[#2D3B22]">
                Quick Tashkeel · <span className="font-arabic-cairo">أدوات التشكيل السريع</span>
              </span>
              <button
                type="button"
                onClick={clearMarksInActiveField}
                aria-label="Remove tashkeel from active Arabic field"
                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4A5543] hover:text-[#1F2718] hover:bg-[#FAFBF8] cursor-pointer touch-manipulation"
              >
                <Eraser className="h-3 w-3" aria-hidden="true" />
                <span>إزالة التشكيل · Clear</span>
              </button>
            </div>
            <div dir="rtl" className="flex flex-wrap items-center gap-1.5">
              {TASHKEEL_BUTTONS.map((btn) => (
                <button
                  key={btn.labelEn}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertTashkeelMark(btn.mark)}
                  aria-label={`Insert ${btn.labelEn}`}
                  title={`Insert ${btn.labelEn}`}
                  className="font-arabic-scheherazade inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-lg font-bold text-[#1F2718] hover:border-[#2D3B22] hover:bg-[#FBF3DC] transition-colors cursor-pointer touch-manipulation"
                >
                  {btn.labelAr}
                </button>
              ))}
            </div>
            {anchorHint && (
              <p className="text-[11px] font-medium text-[#9A6F14]">{anchorHint}</p>
            )}
          </div>

          {/* 1. Arabic Word + Auto-Generate + Test Audio */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="add-card-word-ar"
                className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
              >
                <span>Arabic Word *</span>
                <span className="text-[#9A6F14] font-arabic-cairo">· الكلمة العربية</span>
              </label>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePreviewAudio(wordAr, 'word')}
                  disabled={!wordAr.trim()}
                  aria-label={
                    previewTarget === 'word'
                      ? 'Stop word audio preview'
                      : 'Test Arabic word audio'
                  }
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 touch-manipulation ${
                    previewTarget === 'word'
                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                      : 'border-[#DCE5D3] bg-white text-[#9A6F14] hover:bg-[#FBF3DC]'
                  }`}
                >
                  {previewTarget === 'word' && previewPhase === 'loading' ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>
                    {previewTarget === 'word'
                      ? previewPhase === 'loading'
                        ? 'تحميل... · Cancel'
                        : 'إيقاف · Stop'
                      : 'استمع · Audio'}
                  </span>
                </button>

                {onChangeSpeechRate && (
                  <SpeechSpeedControl
                    rate={speechRate}
                    onChange={onChangeSpeechRate}
                    variant="compact"
                  />
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                id="add-card-word-ar"
                ref={wordInputRef}
                type="text"
                dir="rtl"
                lang="ar"
                value={wordAr}
                onFocus={() => {
                  activeTargetRef.current = { kind: 'word' };
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setWordAr(val);
                  setErrorMsg(null);
                  setAnchorHint(null);
                  if (stripTashkeel(val) !== stripTashkeel(vocalizedOverride)) {
                    setVocalizedOverride('');
                  }
                }}
                placeholder="مثال: اسْتِكْشَاف أو كتاب"
                className="font-arabic-scheherazade flex-1 rounded-xl border border-[#DCE5D3] bg-white px-4 py-2.5 text-3xl font-bold text-[#1F2718] placeholder:text-xl placeholder:font-arabic-cairo placeholder:text-[#9AA592] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />

              <button
                type="button"
                onClick={handleAutoGenerate}
                disabled={isGenerating || isSaving}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#D4A338] bg-gradient-to-r from-[#FBF3DC] to-[#FEF8E6] px-4 py-2.5 text-xs font-bold text-[#2D3B22] hover:border-[#B68419] hover:from-[#F7E8BD] hover:to-[#FDF1CB] disabled:opacity-60 disabled:cursor-not-allowed shadow-xs transition-all cursor-pointer shrink-0 touch-manipulation"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#9A6F14]" aria-hidden="true" />
                    <span className="font-arabic-cairo">جاري التوليد... · Generating</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 text-[#9A6F14]" aria-hidden="true" />
                    <span className="font-arabic-cairo text-right leading-tight">
                      توليد تلقائي · Auto Fill
                      <span className="block text-[10px] font-medium text-[#6B5A28] font-sans">
                        Meaning · Root · Example
                      </span>
                    </span>
                  </>
                )}
              </button>
            </div>

            {autoGenNotice && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-xl border px-3.5 py-2 text-xs leading-relaxed ${
                  autoGenNotice.tone === 'success'
                    ? 'border-[#C5DEC1] bg-[#EEF6EC] text-[#23491E]'
                    : autoGenNotice.tone === 'warning'
                      ? 'border-[#E6C57A] bg-[#FBF3DC] text-[#6B4E0C]'
                      : 'border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {autoGenNotice.tone === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#2E7D32]" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span dir="auto">{autoGenNotice.text}</span>
              </div>
            )}
          </div>

          {/* 1.5 Proficiency Level Selector + Simple Arabic Meaning (Intermediate & Advanced Only) */}
          <div className="space-y-3 rounded-xl border border-[#DCE5D3] bg-white p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#2D3B22]">
                Proficiency Level · <span className="font-arabic-cairo text-[#9A6F14]">المستوى</span>
              </span>
              <div
                role="group"
                aria-label="Card proficiency level"
                className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-1"
              >
                {(
                  [
                    { value: 'beginner', ar: 'مبتدئ', en: 'Beginner' },
                    { value: 'intermediate', ar: 'متوسط', en: 'Intermediate' },
                    { value: 'advanced', ar: 'متقدم', en: 'Advanced' },
                  ] as const
                ).map((item) => {
                  const isActive = level === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => {
                        setLevel(item.value);
                        if (item.value === 'beginner') {
                          setSimpleArabicMeaning('');
                        }
                      }}
                      aria-pressed={isActive}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[#2D3B22] text-[#FEF08A] shadow-2xs'
                          : 'text-[#5A6552] hover:text-[#1F2718]'
                      }`}
                    >
                      <span className="font-arabic-cairo">{item.ar}</span>
                      <span className="opacity-65">·</span>
                      <span>{item.en}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {(level === 'intermediate' || level === 'advanced') && (
              <div className="space-y-1.5 border-t border-[#EEF2E9] pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="add-card-meaning-ar"
                    className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
                  >
                    <span className="font-arabic-cairo text-[#2D3B22]">
                      معنى الكلمة (بالعربية المبسطة)
                    </span>
                    <span className="text-[11px] font-normal text-[#5A6552]">
                      · Simple Arabic Meaning
                    </span>
                  </label>
                  <span className="rounded-md bg-[#FBF3DC] border border-[#E5CE8F] px-2 py-0.5 text-[10px] font-semibold text-[#7A5B10]">
                    يظهر للمتوسط والمتقدم فقط
                  </span>
                </div>
                <input
                  id="add-card-meaning-ar"
                  ref={arabicMeaningInputRef}
                  type="text"
                  dir="rtl"
                  lang="ar"
                  value={simpleArabicMeaning}
                  onFocus={() => {
                    activeTargetRef.current = { kind: 'arabicMeaning' };
                  }}
                  onChange={(e) => {
                    setSimpleArabicMeaning(e.target.value);
                    setAnchorHint(null);
                  }}
                  placeholder="تفسير مختصر ومبسّط للكلمة بالعربية الفصحى السهلة..."
                  className="font-arabic-cairo w-full rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3.5 py-2 text-sm font-medium text-[#1F2718] placeholder:text-[#8E9B84] focus:border-[#2D3B22] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
                />
              </div>
            )}
          </div>

          {/* 2. English Meaning & Transliteration */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="add-card-meaning-en"
                className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
              >
                <span>Meaning / Translation *</span>
                <span className="text-[#9A6F14] font-arabic-cairo">· المعنى</span>
              </label>
              <input
                id="add-card-meaning-en"
                type="text"
                value={englishMeaning}
                onChange={(e) => {
                  setEnglishMeaning(e.target.value);
                  setErrorMsg(null);
                }}
                placeholder="e.g. Exploration, discovery"
                className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-sm text-[#1F2718] placeholder:text-[#8E9B84] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="add-card-translit"
                className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
              >
                <span>Transliteration</span>
                <span className="text-[#9A6F14] font-arabic-cairo">· النطق الصوتي</span>
              </label>
              <input
                id="add-card-translit"
                type="text"
                dir="ltr"
                value={transliteration}
                onChange={(e) => setTransliteration(e.target.value)}
                placeholder="e.g. istikshāf"
                className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 font-mono text-sm text-[#1F2718] placeholder:text-[#8E9B84] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />
            </div>
          </div>

          {/* 3. Root & Word Type / Part of Speech */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="add-card-root"
                className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
              >
                <span>Arabic Root</span>
                <span className="text-[#9A6F14] font-arabic-cairo">· الجذر</span>
              </label>
              <input
                id="add-card-root"
                type="text"
                dir="rtl"
                lang="ar"
                value={root}
                onChange={(e) => setRoot(e.target.value)}
                placeholder="مثال: ك - ش - ف"
                className="font-arabic-cairo w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-sm font-semibold text-[#1F2718] placeholder:text-[#8E9B84] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="add-card-pos"
                className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
              >
                <span>Part of Speech</span>
                <span className="text-[#9A6F14] font-arabic-cairo">· نوع الكلمة</span>
              </label>
              <div className="flex items-center gap-2">
                <select
                  aria-label="Arabic word type"
                  dir="rtl"
                  value={wordType}
                  onChange={(e) => handleSelectWordType(e.target.value)}
                  className="font-arabic-cairo rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-sm font-semibold text-[#2D3B22] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15 cursor-pointer"
                >
                  {WORD_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.typeAr} value={opt.typeAr}>
                      {opt.typeAr}
                    </option>
                  ))}
                </select>
                <input
                  id="add-card-pos"
                  type="text"
                  dir="ltr"
                  value={partOfSpeech}
                  onChange={(e) => setPartOfSpeech(e.target.value)}
                  placeholder="Noun, Verb..."
                  className="flex-1 min-w-0 rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-sm text-[#1F2718] placeholder:text-[#8E9B84] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
                />
              </div>
            </div>
          </div>

          {/* 4. Contextual Example Sentences */}
          <div className="space-y-3 border-t border-[#DCE5D3] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#2D3B22]">
                  Contextual Examples · <span className="font-arabic-cairo text-[#9A6F14]">المثال السياقي</span>
                </p>
                <p className="text-[11px] text-[#5A6552]">
                  أدخل جملة توضيحية أو استخدم التوليد التلقائي لاقتراح أمثلة سياقية
                </p>
              </div>
              {examples.length < 3 && (
                <button
                  type="button"
                  onClick={() => setExamples((prev) => [...prev, EMPTY_EXAMPLE()])}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>إضافة مثال · Add Example</span>
                </button>
              )}
            </div>

            {examples.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DCE5D3] bg-white px-4 py-4 text-center text-xs text-[#5A6552]">
                لا توجد أمثلة بعد. اضغط &ldquo;إضافة مثال&rdquo; أو استخدم التوليد التلقائي.
              </div>
            ) : (
              <div className="space-y-3">
                {examples.map((ex, idx) => {
                  const isPlayingEx = previewTarget === idx;
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#DCE5D3] bg-white p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-bold text-[#9A6F14]">
                          Example 0{idx + 1}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePreviewAudio(ex.arabic, idx)}
                            disabled={!ex.arabic.trim()}
                            aria-label={
                              isPlayingEx
                                ? `Stop example ${idx + 1} audio preview`
                                : `Test example ${idx + 1} audio`
                            }
                            className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 touch-manipulation ${
                              isPlayingEx
                                ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#9A6F14] hover:bg-[#FBF3DC]'
                            }`}
                          >
                            {isPlayingEx && previewPhase === 'loading' ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Volume2 className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>
                              {isPlayingEx
                                ? previewPhase === 'loading'
                                  ? 'تحميل... · Loading'
                                  : 'إيقاف · Stop'
                                : 'استمع · Listen'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExamples((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Remove example ${idx + 1}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#4A5543] hover:bg-[#FEF2E8] hover:text-[#C2410C] cursor-pointer touch-manipulation"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <textarea
                        ref={(el) => {
                          exampleRefs.current[idx] = el;
                        }}
                        rows={2}
                        dir="rtl"
                        lang="ar"
                        value={ex.arabic}
                        onFocus={() => {
                          activeTargetRef.current = { kind: 'example', index: idx };
                        }}
                        onChange={(e) => {
                          const val = e.target.value;
                          setExamples((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, arabic: val } : item
                            )
                          );
                        }}
                        placeholder="أدخل الجملة العربية مع التشكيل..."
                        className="font-arabic-scheherazade w-full rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3.5 py-2 text-xl leading-[1.9] text-[#1F2718] focus:border-[#2D3B22] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15 resize-none"
                      />

                      <input
                        type="text"
                        dir="ltr"
                        value={ex.english}
                        onChange={(e) => {
                          const val = e.target.value;
                          setExamples((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, english: val } : item
                            )
                          );
                        }}
                        placeholder="English sentence translation..."
                        className="w-full rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-1.5 text-xs text-[#5A6552] focus:border-[#2D3B22] focus:bg-white focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 5. Custom Tags */}
          <div className="space-y-3 border-t border-[#DCE5D3] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="add-card-tag-input"
                className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
              >
                <Tag className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                <span>Custom Tags</span>
                <span className="text-[#9A6F14] font-arabic-cairo">· التصنيفات المخصصة (اختياري)</span>
              </label>
              {tags.length > 0 && (
                <span className="font-mono text-[11px] font-semibold text-[#5A6552] tabular-nums">
                  {tags.length} selected
                </span>
              )}
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#3B4D2B]/30 bg-[#EEF2E9] px-2.5 py-1 text-xs font-semibold text-[#2D3B22]"
                  >
                    <Tag className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                    <span>{tag}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTag(tag)}
                      aria-label={`Remove tag ${tag}`}
                      className="rounded p-0.5 text-[#5A6552] hover:bg-[#DCE5D3] hover:text-[#1F2718] cursor-pointer"
                    >
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <input
                id="add-card-tag-input"
                type="text"
                dir="auto"
                value={tagInput}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val.includes(',') || val.includes('،')) {
                    handleAddTagsFromString(val);
                  } else {
                    setTagInput(val);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTagsFromString(tagInput);
                  }
                }}
                placeholder="أنشئ وسماً بالعربية أو الإنجليزية (مثل: السفر، Verbs)..."
                className="min-w-0 flex-1 rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-xs text-[#1F2718] placeholder:text-[#6B7861] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />
              <button
                type="button"
                onClick={() => handleAddTagsFromString(tagInput)}
                disabled={!tagInput.trim()}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#3B4D2B] bg-[#2D3B22] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3B4D2B] disabled:opacity-45 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                <span>إضافة · Add</span>
              </button>
            </div>

            {deckTagChoices.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-semibold text-[#5A6552]">
                  تصنيفاتك الحالية · Your Deck Tags:
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {deckTagChoices.map((choice) => {
                    const isSelected = tags.some((t) => t.toLowerCase() === choice.toLowerCase());
                    return (
                      <button
                        key={`deck-${choice}`}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          isSelected
                            ? handleRemoveTag(choice)
                            : setTags((prev) => normalizeVocabTags([...prev, choice]))
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                            : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22] hover:bg-[#EEF2E9]'
                        }`}
                      >
                        {isSelected ? (
                          <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <Plus className="h-3 w-3 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                        )}
                        <span>{choice}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {builtInTagChoices.length > 0 && (
              <div className="space-y-1">
                <p className="text-[11px] font-medium text-[#5A6552]">
                  اقتراحات سريعة · Quick Suggestions:
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {builtInTagChoices.map((suggestion) => {
                    const isSelected = tags.some((t) => t.toLowerCase() === suggestion.toLowerCase());
                    return (
                      <button
                        key={`sugg-${suggestion}`}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() =>
                          isSelected
                            ? handleRemoveTag(suggestion)
                            : setTags((prev) => normalizeVocabTags([...prev, suggestion]))
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                            : 'border-dashed border-[#CDE0C4] bg-white text-[#4A5543] hover:border-[#2D3B22] hover:bg-[#FBF3DC]/70 hover:text-[#2D3B22]'
                        }`}
                      >
                        {isSelected ? (
                          <Check className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Plus className="h-2.5 w-2.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                        )}
                        <span>{suggestion}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#DCE5D3] pt-4">
            <button
              type="button"
              onClick={handleCloseModal}
              disabled={isSaving}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#1F2718] cursor-pointer disabled:opacity-45 touch-manipulation"
            >
              إلغاء · Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || isGenerating || Boolean(duplicateCard)}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] px-5 py-2 text-xs font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-55 disabled:cursor-not-allowed transition-all cursor-pointer touch-manipulation"
            >
              {isSaving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FACC15]" aria-hidden="true" />
                  <span>جاري الحفظ... · Saving</span>
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                  <span>حفظ البطاقة · Save Card</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
