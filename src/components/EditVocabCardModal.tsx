import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Eraser,
  Loader2,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { SentencePair, VocabCard } from '../types/arabic';
import {
  invalidateCachedArabicAudio,
  normalizeStandaloneArabicKey,
  speakArabic,
  stripFinalIrabForSpeech,
  stripTashkeel,
  unlockArabicAudioContext,
} from '../utils/arabic';
import { stopAllAppAudio } from '../utils/audioManager';
import {
  normalizeVocabTags,
  parseTagInput,
  SUGGESTED_VOCAB_TAGS,
} from '../utils/vocabTags';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';

interface EditVocabCardModalProps {
  card: VocabCard;
  speechRate: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  availableTags?: string[];
  onSave: (updatedCard: VocabCard, previousCard: VocabCard) => void;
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

export function EditVocabCardModal({
  card,
  speechRate,
  onChangeSpeechRate,
  availableTags = [],
  onSave,
  onClose,
}: EditVocabCardModalProps) {
  const supportsSimpleArabicMeaning =
    card.level === 'intermediate' || card.level === 'advanced';
  const [wordAr, setWordAr] = useState(card.wordWithTashkeel);
  const [simpleArabicMeaning, setSimpleArabicMeaning] = useState(() =>
    supportsSimpleArabicMeaning ? card.simpleArabicMeaning || '' : ''
  );
  const [englishMeaning, setEnglishMeaning] = useState(card.englishMeaning);
  const [transliteration, setTransliteration] = useState(card.transliteration);
  const [tags, setTags] = useState<string[]>(() => normalizeVocabTags(card.tags));
  const [tagInput, setTagInput] = useState('');
  const [examples, setExamples] = useState<SentencePair[]>(() =>
    card.examples.length > 0
      ? card.examples.slice(0, 3).map((ex) => ({ ...ex }))
      : []
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = useState<'word' | number | null>(null);
  const [previewPhase, setPreviewPhase] = useState<'idle' | 'loading' | 'playing'>('idle');

  const activeTargetRef = useRef<FocusedArabicTarget>({ kind: 'word' });
  const wordInputRef = useRef<HTMLInputElement | null>(null);
  const arabicMeaningInputRef = useRef<HTMLInputElement | null>(null);
  const exampleRefs = useRef<Array<HTMLTextAreaElement | null>>([]);

  useEffect(() => {
    const prevOverflow =
      typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') {
      document.body.style.overflow = 'hidden';
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopAllAppAudio();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      if (typeof document !== 'undefined') {
        document.body.style.overflow = prevOverflow;
      }
      window.removeEventListener('keydown', onKeyDown);
      stopAllAppAudio();
    };
  }, [onClose]);

  const insertTashkeelMark = (mark: string) => {
    const target = activeTargetRef.current;
    if (target.kind === 'word') {
      const input = wordInputRef.current;
      const start = input?.selectionStart ?? wordAr.length;
      const end = input?.selectionEnd ?? wordAr.length;
      const next = wordAr.slice(0, start) + mark + wordAr.slice(end);
      setWordAr(next);
      window.requestAnimationFrame(() => {
        if (input) {
          input.focus();
          const pos = start + mark.length;
          input.setSelectionRange(pos, pos);
        }
      });
      return;
    }

    if (target.kind === 'arabicMeaning') {
      const input = arabicMeaningInputRef.current;
      const start = input?.selectionStart ?? simpleArabicMeaning.length;
      const end = input?.selectionEnd ?? simpleArabicMeaning.length;
      const next =
        simpleArabicMeaning.slice(0, start) + mark + simpleArabicMeaning.slice(end);
      setSimpleArabicMeaning(next);
      window.requestAnimationFrame(() => {
        if (input) {
          input.focus();
          const pos = start + mark.length;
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
    const nextText = currentText.slice(0, start) + mark + currentText.slice(end);
    setExamples((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, arabic: nextText } : item))
    );
    window.requestAnimationFrame(() => {
      if (area) {
        area.focus();
        const pos = start + mark.length;
        area.setSelectionRange(pos, pos);
      }
    });
  };

  const clearMarksInActiveField = () => {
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

    // Invalidate previous cache if the user modified the text in this editor so they hear the updated tashkeel immediately
    invalidateCachedArabicAudio(clean, target === 'word' ? 'word' : 'example');

    if (target === 'word') {
      speakArabic(clean, {
        rate: speechRate,
        level: card.level,
        naturalPace: card.level === 'advanced',
        mode: 'word',
        vocalizedText: clean,
        meaningHint: englishMeaning,
        wordType: card.wordType,
        partOfSpeech: card.partOfSpeech,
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
        level: card.level,
        naturalPace: card.level === 'advanced',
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

  const quickTagSuggestions = normalizeVocabTags([
    ...availableTags,
    ...SUGGESTED_VOCAB_TAGS,
  ]).filter((candidate) => !tags.some((t) => t.toLowerCase() === candidate.toLowerCase()));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedWord = wordAr.trim();
    if (!cleanedWord) {
      setErrorMsg('Please enter an Arabic word before saving.');
      return;
    }

    const cleanedExamples = examples
      .map((ex) => ({
        ...ex,
        arabic: ex.arabic.trim(),
        english: ex.english.trim(),
      }))
      .filter((ex) => ex.arabic.length > 0);

    const pendingTags = tagInput.trim() ? parseTagInput(tagInput) : [];
    const finalTags = normalizeVocabTags([...tags, ...pendingTags]);
    const finalSimpleArabicMeaning = supportsSimpleArabicMeaning
      ? simpleArabicMeaning.trim() || undefined
      : undefined;
    const finalMeaning = englishMeaning.trim() || card.englishMeaning;
    const finalTranslit = transliteration.trim() || card.transliteration;
    const textContentChanged =
      cleanedWord !== card.wordWithTashkeel ||
      (finalSimpleArabicMeaning || '') !== (card.simpleArabicMeaning || '') ||
      finalMeaning !== card.englishMeaning ||
      finalTranslit !== card.transliteration ||
      JSON.stringify(cleanedExamples) !== JSON.stringify(card.examples);

    stopAllAppAudio();

    const updatedCard: VocabCard = {
      ...card,
      word: stripTashkeel(cleanedWord) || cleanedWord,
      wordWithTashkeel: cleanedWord,
      vocalizedWord: stripFinalIrabForSpeech(cleanedWord, {
        wordType: card.wordType,
        partOfSpeech: card.partOfSpeech,
      }),
      normalizedKey: normalizeStandaloneArabicKey(cleanedWord) || card.normalizedKey,
      simpleArabicMeaning: finalSimpleArabicMeaning,
      englishMeaning: finalMeaning,
      transliteration: finalTranslit,
      examples: cleanedExamples,
      tags: finalTags.length > 0 ? finalTags : undefined,
      hasCustomEdits: card.hasCustomEdits || textContentChanged,
    };

    onSave(updatedCard, card);
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#16200F]/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-card-modal-title"
      onClick={() => {
        stopAllAppAudio();
        onClose();
      }}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden flex flex-col max-h-[calc(100dvh-1.5rem)] sm:max-h-[90dvh] animate-fade-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] px-4 sm:px-5 py-3.5 sm:py-4 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#16200F]/70 border border-[#FACC15]/30 text-[#FACC15]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="edit-card-modal-title"
                className="font-display text-base sm:text-lg font-bold tracking-tight flex flex-wrap items-center gap-2"
              >
                <span className="font-arabic-cairo text-[#FEF08A]">تعديل البطاقة</span>
                <span className="text-white/40" aria-hidden="true">·</span>
                <span>Edit Word &amp; Tashkeel</span>
              </h2>
              <p className="text-[11px] text-[#DCE5D3]">
                Refine Arabic spelling or diacritics (التشكيل) for clearer pronunciation
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopAllAppAudio();
              onClose();
            }}
            aria-label="Close editor"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer touch-manipulation"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 min-h-0 p-4 sm:p-5 space-y-5 overflow-y-auto overscroll-contain">
          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {errorMsg}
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
                title="Remove tashkeel from the active Arabic field"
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
          </div>

          {/* 1. Standalone Arabic Word */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="edit-word-ar"
                className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
              >
                <span>Arabic Word</span>
                <span className="text-[#9A6F14] font-arabic-cairo">· الكلمة العربية</span>
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handlePreviewAudio(wordAr, 'word')}
                  disabled={!wordAr.trim()}
                  aria-label={previewTarget === 'word' ? 'Stop word audio preview' : 'Test Arabic word audio'}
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
                      : 'استمع · Test'}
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
            <input
              id="edit-word-ar"
              ref={wordInputRef}
              type="text"
              dir="rtl"
              lang="ar"
              value={wordAr}
              onFocus={() => {
                activeTargetRef.current = { kind: 'word' };
              }}
              onChange={(e) => {
                setWordAr(e.target.value);
                setErrorMsg(null);
              }}
              className="font-arabic-scheherazade w-full rounded-xl border border-[#DCE5D3] bg-white px-4 py-2.5 text-3xl font-bold text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
            />
          </div>

          {/* Simple Arabic Meaning (Intermediate & Advanced Only) */}
          {supportsSimpleArabicMeaning && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="edit-meaning-ar"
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
                  {card.level === 'advanced' ? 'Advanced · متقدم' : 'Intermediate · متوسط'}
                </span>
              </div>
              <input
                id="edit-meaning-ar"
                ref={arabicMeaningInputRef}
                type="text"
                dir="rtl"
                lang="ar"
                value={simpleArabicMeaning}
                onFocus={() => {
                  activeTargetRef.current = { kind: 'arabicMeaning' };
                }}
                onChange={(e) => setSimpleArabicMeaning(e.target.value)}
                placeholder="تفسير مختصر ومبسّط للكلمة بالعربية الفصحى السهلة..."
                className="font-arabic-cairo w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-sm font-medium text-[#1F2718] placeholder:text-[#8E9B84] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />
            </div>
          )}

          {/* Meaning & Transliteration */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="edit-meaning-en" className="block text-xs font-semibold text-[#2D3B22]">
                English Meaning
              </label>
              <input
                id="edit-meaning-en"
                type="text"
                value={englishMeaning}
                onChange={(e) => setEnglishMeaning(e.target.value)}
                className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-sm text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="edit-translit" className="block text-xs font-semibold text-[#2D3B22]">
                Transliteration
              </label>
              <input
                id="edit-translit"
                type="text"
                dir="ltr"
                value={transliteration}
                onChange={(e) => setTransliteration(e.target.value)}
                className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 font-mono text-sm text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />
            </div>
          </div>

          {/* Custom User Tags */}
          <div className="space-y-2.5 border-t border-[#DCE5D3] pt-4">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="edit-card-tag-input"
                className="text-xs font-semibold text-[#2D3B22] flex items-center gap-1.5"
              >
                <Tag className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                <span>Custom Tags</span>
                <span className="text-[#9A6F14] font-arabic-cairo">· التصنيفات المخصصة</span>
              </label>
              <span className="text-[11px] text-[#5A6552]">
                Organize by topic or category
              </span>
            </div>

            {tags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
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

            <div className="flex items-center gap-2">
              <input
                id="edit-card-tag-input"
                type="text"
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
                placeholder="Type a custom tag (e.g. Travel, Verbs, Daily Life)..."
                className="flex-1 rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-xs text-[#1F2718] placeholder:text-[#6B7861] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
              />
              <button
                type="button"
                onClick={() => handleAddTagsFromString(tagInput)}
                disabled={!tagInput.trim()}
                className="inline-flex items-center gap-1 rounded-xl border border-[#3B4D2B] bg-[#2D3B22] px-3 py-2 text-xs font-semibold text-white hover:bg-[#3B4D2B] disabled:opacity-45 transition-colors cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                <span>وسم · Add Tag</span>
              </button>
            </div>

            {quickTagSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[11px] font-medium text-[#5A6552] mr-0.5">
                  Quick add:
                </span>
                {quickTagSuggestions.slice(0, 8).map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() =>
                      setTags((prev) => normalizeVocabTags([...prev, suggestion]))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#CDE0C4] bg-white px-2 py-0.5 text-[11px] font-medium text-[#4A5543] hover:border-[#2D3B22] hover:bg-[#FBF3DC]/70 hover:text-[#2D3B22] transition-colors cursor-pointer"
                  >
                    <Plus className="h-2.5 w-2.5 text-[#9A6F14]" aria-hidden="true" />
                    <span>{suggestion}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Example Sentences & Diacritics */}
          <div className="space-y-3 border-t border-[#DCE5D3] pt-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-[#2D3B22]">
                  Example Sentences &amp; Diacritics · <span className="font-arabic-cairo text-[#9A6F14]">تشكيل الجمل التوضيحية</span>
                </p>
                <p className="text-[11px] text-[#5A6552]">
                  Saving clears old cached audio so pronunciation reflects your updated text &amp; tashkeel.
                </p>
              </div>
              {examples.length < 3 && (
                <button
                  type="button"
                  onClick={() =>
                    setExamples((prev) => [
                      ...prev,
                      { arabic: wordAr.trim(), english: '', contextLabel: 'Custom Example' },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  <span>إضافة مثال · Add Example</span>
                </button>
              )}
            </div>

            {examples.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DCE5D3] bg-white px-4 py-4 text-center text-xs text-[#5A6552]">
                No example sentences yet. Click &ldquo;Add Example&rdquo; to write one.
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
                            className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50 touch-manipulation ${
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
                                : 'استمع · Test'}
                            </span>
                          </button>
                          {onChangeSpeechRate && (
                            <SpeechSpeedControl
                              rate={speechRate}
                              onChange={onChangeSpeechRate}
                              variant="compact"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setExamples((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Remove example ${idx + 1}`}
                            title={`Remove example ${idx + 1}`}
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
                        className="font-arabic-scheherazade w-full rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3.5 py-2 text-xl leading-[2.0] text-[#1F2718] focus:border-[#2D3B22] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15 resize-none"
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
                        placeholder="English translation..."
                        className="w-full rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-1.5 text-xs text-[#5A6552] focus:border-[#2D3B22] focus:bg-white focus:outline-none"
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#DCE5D3] pt-4">
            <button
              type="button"
              onClick={() => {
                stopAllAppAudio();
                onClose();
              }}
              className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#1F2718] cursor-pointer touch-manipulation"
            >
              إلغاء · Cancel
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] px-5 py-2 text-xs font-bold text-white shadow-sm hover:brightness-110 transition-all cursor-pointer touch-manipulation"
            >
              <Check className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
              <span>حفظ التعديلات · Save Changes</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalContent, document.body)
    : modalContent;
}
