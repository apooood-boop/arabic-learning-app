import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Bug,
  CheckCircle2,
  Lightbulb,
  Loader2,
  MapPin,
  MessageSquareHeart,
  NotebookPen,
  Send,
  User,
  X,
} from 'lucide-react';
import type { AuthUser, FeedbackType, UserFeedbackItem } from '../types/arabic';
import { submitUserFeedback } from '../utils/feedbackStore';

export interface FeedbackModalProps {
  isOpen: boolean;
  currentUser: AuthUser | null;
  pageContext: string;
  onClose: () => void;
  onSubmitted?: (item: UserFeedbackItem) => void;
}

const FEEDBACK_TYPE_OPTIONS: Array<{
  type: FeedbackType;
  labelAr: string;
  labelEn: string;
  hintAr: string;
  icon: typeof Lightbulb;
}> = [
  {
    type: 'suggestion',
    labelAr: 'اقتراح',
    labelEn: 'Suggestion',
    hintAr: 'فكرة ميزة جديدة أو تحسين تجربة التعلّم',
    icon: Lightbulb,
  },
  {
    type: 'bug',
    labelAr: 'مشكلة تقنية',
    labelEn: 'Bug',
    hintAr: 'خطأ في الصوت أو العرض أو التقييم',
    icon: Bug,
  },
  {
    type: 'note',
    labelAr: 'ملاحظة',
    labelEn: 'Note',
    hintAr: 'تعديل نص أو كلمة أو ملاحظة عامة',
    icon: NotebookPen,
  },
];

export function FeedbackModal({
  isOpen,
  currentUser,
  pageContext,
  onClose,
  onSubmitted,
}: FeedbackModalProps) {
  const [feedbackType, setFeedbackType] = useState<FeedbackType>('suggestion');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedItem, setSubmittedItem] = useState<UserFeedbackItem | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSubmittedItem(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const senderDisplay = currentUser
    ? currentUser.isGuest
      ? `${currentUser.name} (ضيف · Guest)`
      : currentUser.email
        ? `${currentUser.name} · ${currentUser.email}`
        : currentUser.name
    : 'زائر · Guest Visitor';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmed = message.trim();
    if (trimmed.length < 2) {
      setError('يرجى كتابة رسالتك قبل الإرسال · Please write a brief message first.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitUserFeedback({
        user: currentUser,
        type: feedbackType,
        message: trimmed,
        pageContext,
      });
      if (!res.ok || !res.item) {
        setError(res.error || 'تعذّر إرسال الرسالة، حاول مجدداً.');
        return;
      }
      setSubmittedItem(res.item);
      setMessage('');
      onSubmitted?.(res.item);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182111]/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-popover-in w-full max-w-lg max-h-[92dvh] rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="relative overflow-hidden flex items-center justify-between gap-3 border-b border-[#3E522D] bg-[linear-gradient(135deg,#24301B_0%,#3B4D2B_100%)] px-4 sm:px-6 py-3.5 text-[#FAFBF8] shrink-0">
          <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-25" />
          <div className="relative flex items-center gap-3 min-w-0 flex-1">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FACC15]/60 bg-[#16200F] text-[#FACC15]">
              <MessageSquareHeart className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2
                id="feedback-modal-title"
                className="font-display text-sm sm:text-base font-bold text-white flex flex-wrap items-center gap-1.5"
              >
                <span dir="rtl" lang="ar" className="font-arabic-cairo text-[#FEF08A]">
                  إرسال اقتراح أو بلاغ
                </span>
                <span className="text-xs font-normal text-[#DCE5D3]">· Feedback</span>
              </h2>
              <p className="text-[11px] text-[#DCE5D3] leading-snug">
                تصل رسالتك مباشرة إلى فريق الإدارة في قلم · Sent directly to Qalam Admins
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة الاقتراحات · Close feedback modal"
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer touch-manipulation"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-4 sm:p-6 space-y-4">
          {submittedItem ? (
            <div className="rounded-2xl border border-[#B5D4A4] bg-[#EEF5E8] p-5 text-center space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2D3B22] text-[#FACC15] shadow-xs">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-base font-bold text-[#1F2718]">
                  شكراً لك! تم استلام رسالتك بنجاح
                </h3>
                <p className="text-xs text-[#355A23]">
                  Thank you — your feedback has been saved and shared with the Qalam team.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSubmittedItem(null)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#2D3B22]/30 bg-white px-4 py-2 text-xs font-bold text-[#2D3B22] hover:bg-[#FAFBF8] cursor-pointer"
                >
                  <span className="font-arabic-cairo">إرسال رسالة أخرى · Send Another</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] cursor-pointer"
                >
                  <span className="font-arabic-cairo">إغلاق · Close</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Feedback Type Selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#2D3B22]">
                  نوع الرسالة · Feedback Type
                </label>
                <div
                  role="radiogroup"
                  aria-label="Feedback type"
                  className="grid grid-cols-1 min-[420px]:grid-cols-3 gap-2"
                >
                  {FEEDBACK_TYPE_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = feedbackType === opt.type;
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setFeedbackType(opt.type)}
                        className={`flex flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-all cursor-pointer touch-manipulation ${
                          active
                            ? 'border-[#2D3B22] bg-[#2D3B22] text-white shadow-xs'
                            : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC]/45'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 w-full">
                          <Icon
                            className={`h-3.5 w-3.5 shrink-0 ${
                              active ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                            }`}
                            aria-hidden="true"
                          />
                          <span
                            dir="rtl"
                            lang="ar"
                            className={`font-arabic-cairo text-xs font-bold ${
                              active ? 'text-[#FEF08A]' : 'text-[#1F2718]'
                            }`}
                          >
                            {opt.labelAr}
                          </span>
                          <span
                            className={`text-[10px] font-medium ${
                              active ? 'text-[#DCE5D3]' : 'text-[#6B7861]'
                            }`}
                          >
                            · {opt.labelEn}
                          </span>
                        </div>
                        <span
                          dir="rtl"
                          lang="ar"
                          className={`font-arabic-cairo text-[10px] leading-snug text-right w-full ${
                            active ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                          }`}
                        >
                          {opt.hintAr}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Message Textarea */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="feedback-message-input" className="text-xs font-bold text-[#2D3B22]">
                    الرسالة · Message
                  </label>
                  <span className="font-mono text-[10.5px] text-[#6B7861] tabular-nums">
                    {message.trim().length} / 3000
                  </span>
                </div>
                <textarea
                  id="feedback-message-input"
                  rows={4}
                  dir="auto"
                  maxLength={3000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="اكتب اقتراحك، أو صف المشكلة التي واجهتها، أو أرسل لنا ملاحظتك..."
                  className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 text-sm leading-relaxed text-[#1F2718] placeholder:text-[#8A9480] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
                />
              </div>

              {/* Auto-captured Context Metadata (Clean typographic rows) */}
              <div className="rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 space-y-1.5 text-[11px] text-[#5A6552]">
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                  <span className="font-semibold text-[#2D3B22] shrink-0">الصفحة الحالية:</span>
                  <span dir="auto" className="truncate text-[#4A5543]">
                    {pageContext}
                  </span>
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <User className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                  <span className="font-semibold text-[#2D3B22] shrink-0">الحساب:</span>
                  <span dir="auto" className="truncate text-[#4A5543]">
                    {senderDisplay}
                  </span>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-amber-300 bg-[#FEF7E6] px-3 py-2 text-xs text-[#7C4A03]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                  <span dir="auto">{error}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#1F2718] cursor-pointer"
                >
                  إلغاء · Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || message.trim().length < 2}
                  className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] disabled:opacity-55 transition-colors cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span className="font-arabic-cairo">جارٍ الإرسال...</span>
                    </>
                  ) : (
                    <>
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">إرسال · Send Feedback</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
