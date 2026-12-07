import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  Loader2,
  Pencil,
  Save,
  X,
} from 'lucide-react';
import { Lesson, ProficiencyLevel } from '../types/arabic';
import {
  countArabicWords,
  isValidArabicTashkeelAnchor,
  sanitizeArabicTashkeel,
} from '../utils/arabic';
import { stopAllAppAudio } from '../utils/audioManager';

export interface EditLessonSaveResult {
  ok: boolean;
  error?: string;
  lesson?: Lesson;
}

export interface EditLessonModalProps {
  isOpen: boolean;
  lesson: Lesson | null;
  onClose: () => void;
  onSaveLesson: (
    updatedLesson: Lesson,
    previousLesson: Lesson
  ) => Promise<EditLessonSaveResult>;
}

const TASHKEEL_QUICK_MARKS: Array<{ mark: string; display: string; label: string }> = [
  { mark: '\u064E', display: 'ـَ', label: 'فتحة' },
  { mark: '\u064F', display: 'ـُ', label: 'ضمة' },
  { mark: '\u0650', display: 'ـِ', label: 'كسرة' },
  { mark: '\u0652', display: 'ـْ', label: 'سكون' },
  { mark: '\u0651', display: 'ـّ', label: 'شدة' },
  { mark: '\u064B', display: 'ـً', label: 'تنوين فتح' },
  { mark: '\u064C', display: 'ـٌ', label: 'تنوين ضم' },
  { mark: '\u064D', display: 'ـٍ', label: 'تنوين كسر' },
];

export function EditLessonModal({
  isOpen,
  lesson,
  onClose,
  onSaveLesson,
}: EditLessonModalProps) {
  const [titleAr, setTitleAr] = useState('');
  const [titleEn, setTitleEn] = useState('');
  const [description, setDescription] = useState('');
  const [level, setLevel] = useState<ProficiencyLevel>('beginner');
  const [textAr, setTextAr] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeArabicFieldRef = useRef<'titleAr' | 'textAr'>('textAr');
  const titleArInputRef = useRef<HTMLInputElement | null>(null);
  const textArAreaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isOpen || !lesson) return;
    setTitleAr(lesson.titleAr || '');
    setTitleEn(lesson.titleEn || '');
    setDescription(lesson.description || '');
    setLevel(lesson.level);
    setTextAr(lesson.textAr || '');
    setIsSubmitting(false);
    setErrorMsg(null);
    activeArabicFieldRef.current = 'textAr';

    const focusTimer = window.setTimeout(() => {
      titleArInputRef.current?.focus();
    }, 30);

    return () => window.clearTimeout(focusTimer);
  }, [isOpen, lesson]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (!isSubmitting) {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || !lesson) return null;

  const isVideoLesson =
    lesson.contentType === 'video' || Boolean(lesson.youtubeUrl && lesson.youtubeUrl.trim());
  const wordCount = countArabicWords(textAr);
  const estimatedMinutes = Math.max(1, Math.ceil((wordCount || 30) / 35));

  const handleInsertTashkeel = (mark: string) => {
    if (isSubmitting) return;
    if (activeArabicFieldRef.current === 'titleAr') {
      const input = titleArInputRef.current;
      const start = input?.selectionStart ?? titleAr.length;
      const end = input?.selectionEnd ?? titleAr.length;
      if (!isValidArabicTashkeelAnchor(titleAr, start)) {
        window.requestAnimationFrame(() => input?.focus());
        return;
      }
      const next = sanitizeArabicTashkeel(
        titleAr.slice(0, start) + mark + titleAr.slice(end)
      );
      const delta = next.length - titleAr.length;
      const pos = Math.max(0, start + Math.max(0, delta));
      setTitleAr(next);
      window.requestAnimationFrame(() => {
        if (input) {
          input.focus();
          input.setSelectionRange(pos, pos);
        }
      });
      return;
    }

    const area = textArAreaRef.current;
    const start = area?.selectionStart ?? textAr.length;
    const end = area?.selectionEnd ?? textAr.length;
    if (!isValidArabicTashkeelAnchor(textAr, start)) {
      window.requestAnimationFrame(() => area?.focus());
      return;
    }
    const next = sanitizeArabicTashkeel(
      textAr.slice(0, start) + mark + textAr.slice(end)
    );
    const delta = next.length - textAr.length;
    const pos = Math.max(0, start + Math.max(0, delta));
    setTextAr(next);
    window.requestAnimationFrame(() => {
      if (area) {
        area.focus();
        area.setSelectionRange(pos, pos);
      }
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const cleanTitleAr = sanitizeArabicTashkeel(titleAr.trim());
    const cleanTitleEn = titleEn.trim();
    const cleanDescription = description.trim();
    const cleanTextAr = sanitizeArabicTashkeel(textAr.trim());

    if (!cleanTitleAr && !cleanTitleEn) {
      setErrorMsg('يرجى إدخال عنوان الدرس بالعربية أو الإنجليزية · Please enter a lesson title.');
      return;
    }

    if (!isVideoLesson && !cleanTextAr) {
      setErrorMsg('يرجى إدخال نص الدرس العربي الرئيسي · Please enter the Arabic lesson text.');
      return;
    }

    setErrorMsg(null);
    setIsSubmitting(true);
    stopAllAppAudio();

    const finalTitleAr = cleanTitleAr || cleanTitleEn;
    const finalTitleEn = cleanTitleEn || cleanTitleAr;
    const finalDescription =
      cleanDescription ||
      lesson.description ||
      `Curated ${level} Arabic reading passage with interactive word lookup.`;

    const updatedLesson: Lesson = {
      ...lesson,
      titleAr: finalTitleAr,
      titleEn: finalTitleEn,
      description: finalDescription,
      level,
      textAr: cleanTextAr,
      readingTimeMinutes: estimatedMinutes,
    };

    try {
      const result = await onSaveLesson(updatedLesson, lesson);
      if (!result.ok) {
        setErrorMsg(
          result.error ||
            'تعذّر حفظ تعديلات الدرس. يرجى المحاولة مرة أخرى · Failed to save lesson changes.'
        );
        return;
      }
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'حدث خطأ غير متوقع أثناء حفظ التعديلات · Unexpected error saving lesson changes.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182111]/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-lesson-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-3xl rounded-2xl border border-[#DCE5D3] bg-white shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden animate-fade-slide-up">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#DCE5D3] bg-[#FAFBF8] px-5 py-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2D3B22] text-[#FACC15] shadow-2xs">
              <Pencil className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2
                  id="edit-lesson-modal-title"
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-lg sm:text-xl font-bold text-[#1F2718]"
                >
                  تعديل الدرس ومحتواه
                </h2>
                <span className="text-xs font-semibold text-[#5A6552]">· Edit Lesson</span>
              </div>
              <p className="text-xs text-[#5A6552] truncate">
                تحديث العناوين، الوصف، المستوى، والنص العربي الرئيسي مع الحفاظ على التشكيل.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!isSubmitting) onClose();
            }}
            disabled={isSubmitting}
            aria-label="إغلاق نافذة التعديل"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#1F2718] disabled:opacity-50 transition-colors cursor-pointer touch-manipulation"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-orange-300 bg-[#FEF2E8] px-4 py-3 text-xs font-medium text-[#9A3412]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#C2410C]" aria-hidden="true" />
                <span dir="auto" className="leading-relaxed">
                  {errorMsg}
                </span>
              </div>
            )}

            {/* Arabic & English Titles */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div dir="rtl">
                <label
                  htmlFor="edit-lesson-title-ar"
                  className="block font-arabic-cairo text-xs font-bold text-[#1F2718] mb-1.5"
                >
                  العنوان العربي *
                </label>
                <input
                  ref={titleArInputRef}
                  id="edit-lesson-title-ar"
                  type="text"
                  dir="rtl"
                  lang="ar"
                  disabled={isSubmitting}
                  value={titleAr}
                  onFocus={() => {
                    activeArabicFieldRef.current = 'titleAr';
                  }}
                  onChange={(e) => setTitleAr(e.target.value)}
                  placeholder="مثال: صباحٌ في السّوقِ القديمِ"
                  className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 font-arabic-scheherazade text-xl text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15 disabled:bg-[#FAFBF8]"
                />
              </div>

              <div>
                <label
                  htmlFor="edit-lesson-title-en"
                  className="block text-xs font-bold text-[#1F2718] mb-1.5"
                >
                  English Title · العنوان الإنجليزي
                </label>
                <input
                  id="edit-lesson-title-en"
                  type="text"
                  dir="ltr"
                  disabled={isSubmitting}
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  placeholder="e.g. A Morning in the Old Market"
                  className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 text-sm text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15 disabled:bg-[#FAFBF8]"
                />
              </div>
            </div>

            {/* Level & Description */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="sm:col-span-4" dir="rtl">
                <label
                  htmlFor="edit-lesson-level"
                  className="block font-arabic-cairo text-xs font-bold text-[#1F2718] mb-1.5"
                >
                  المستوى *
                </label>
                <select
                  id="edit-lesson-level"
                  dir="rtl"
                  disabled={isSubmitting}
                  value={level}
                  onChange={(e) => setLevel(e.target.value as ProficiencyLevel)}
                  className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15 disabled:bg-[#FAFBF8]"
                >
                  <option value="beginner">مبتدئ (Beginner)</option>
                  <option value="intermediate">متوسط (Intermediate)</option>
                  <option value="advanced">متقدم (Advanced)</option>
                </select>
              </div>

              <div className="sm:col-span-8">
                <label
                  htmlFor="edit-lesson-description"
                  className="block text-xs font-bold text-[#1F2718] mb-1.5"
                >
                  الوصف المختصر · Short Description
                </label>
                <textarea
                  id="edit-lesson-description"
                  rows={2}
                  dir="auto"
                  disabled={isSubmitting}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="وصف مختصر لأهداف الدرس ومحتواه..."
                  className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2 text-sm text-[#1F2718] leading-relaxed focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15 disabled:bg-[#FAFBF8]"
                />
              </div>
            </div>

            {/* Arabic Lesson Main Body */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="edit-lesson-text-ar"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1F2718]"
                >
                  <BookOpen className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                  <span className="font-arabic-cairo">
                    نص الدرس العربي الرئيسي {isVideoLesson ? '(النص المرفق)' : '*'}
                  </span>
                </label>

                <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-[#5A6552]">
                  <span>{wordCount} كلمة</span>
                  <span aria-hidden="true">·</span>
                  <span>{estimatedMinutes} min read</span>
                </div>
              </div>

              {/* Optional Tashkeel Quick-Insert Helper Bar */}
              <div
                dir="rtl"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-2"
              >
                <span className="font-arabic-cairo text-[11px] font-semibold text-[#5A6552]">
                  إدراج تشكيل سريع عند المؤشر:
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {TASHKEEL_QUICK_MARKS.map((item) => (
                    <button
                      key={item.mark}
                      type="button"
                      disabled={isSubmitting}
                      title={item.label}
                      aria-label={`إدراج ${item.label}`}
                      onClick={() => handleInsertTashkeel(item.mark)}
                      className="min-w-[30px] rounded-lg border border-[#DCE5D3] bg-white px-2 py-1 font-arabic-scheherazade text-base font-bold text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC] disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {item.display}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                ref={textArAreaRef}
                id="edit-lesson-text-ar"
                rows={9}
                dir="rtl"
                lang="ar"
                disabled={isSubmitting}
                value={textAr}
                onFocus={() => {
                  activeArabicFieldRef.current = 'textAr';
                }}
                onChange={(e) => setTextAr(e.target.value)}
                placeholder="اكتب أو عدّل نص الدرس العربي هنا مع التشكيل الكامل أو الجزئي..."
                className="w-full rounded-xl border border-[#DCE5D3] bg-white px-4 py-3 font-arabic-scheherazade text-xl sm:text-2xl leading-[2.2] text-[#1F2718] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15 disabled:bg-[#FAFBF8]"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE5D3] bg-[#FAFBF8] px-5 py-3.5 shrink-0">
            <span className="text-[11px] text-[#5A6552]">
              يتم الحفظ ومزامنة السجل مع Supabase مباشرة.
            </span>

            <div className="flex items-center gap-2.5 ms-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#3F4A37] hover:bg-[#EEF2E9] disabled:opacity-50 transition-colors cursor-pointer touch-manipulation"
              >
                إلغاء · Cancel
              </button>

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-white hover:bg-[#3E522D] disabled:opacity-65 shadow-xs transition-colors cursor-pointer touch-manipulation"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#FACC15]" aria-hidden="true" />
                    <span className="font-arabic-cairo">جاري الحفظ... · Saving</span>
                  </>
                ) : (
                  <>
                    <Save className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
                    <span className="font-arabic-cairo">حفظ التعديلات · Save</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
