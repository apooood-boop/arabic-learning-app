import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bug,
  CheckCircle2,
  Clock,
  Lightbulb,
  Loader2,
  MapPin,
  MessageSquareText,
  NotebookPen,
  RefreshCw,
  RotateCcw,
  Trash2,
  User,
} from 'lucide-react';
import type {
  AuthUser,
  FeedbackStatus,
  FeedbackType,
  UserFeedbackItem,
} from '../../types/arabic';
import {
  deleteUserFeedbackForAdmin,
  fetchUserFeedbackForAdmin,
  updateUserFeedbackStatusForAdmin,
} from '../../utils/feedbackStore';

interface AdminFeedbackTabProps {
  currentUser: AuthUser;
  resetSignal: number;
  externalSearchQuery?: string;
  externalStatusFilter?: 'all' | FeedbackStatus;
  externalTypeFilter?: 'all' | FeedbackType;
  onNotice: (msg: string | null) => void;
  onError: (msg: string | null) => void;
  onNewCountChange?: (count: number) => void;
}

const TYPE_META: Record<
  FeedbackType,
  {
    labelAr: string;
    labelEn: string;
    badgeClass: string;
    icon: typeof Lightbulb;
  }
> = {
  suggestion: {
    labelAr: 'اقتراح',
    labelEn: 'Suggestion',
    badgeClass: 'border-[#E5CE8F] bg-[#FBF3DC] text-[#7A560B]',
    icon: Lightbulb,
  },
  bug: {
    labelAr: 'مشكلة تقنية',
    labelEn: 'Bug',
    badgeClass: 'border-rose-300 bg-rose-50 text-rose-900',
    icon: Bug,
  },
  note: {
    labelAr: 'ملاحظة',
    labelEn: 'Note',
    badgeClass: 'border-[#DCE5D3] bg-[#EEF2E9] text-[#2D3B22]',
    icon: NotebookPen,
  },
};

function formatFeedbackTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function AdminFeedbackTab({
  currentUser,
  resetSignal,
  externalSearchQuery = '',
  externalStatusFilter,
  externalTypeFilter = 'all',
  onNotice,
  onError,
  onNewCountChange,
}: AdminFeedbackTabProps) {
  const [items, setItems] = useState<UserFeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | FeedbackStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadFeedback = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchUserFeedbackForAdmin(currentUser);
      setItems(res.items);
      const newTotal = res.items.filter((i) => i.status === 'new').length;
      onNewCountChange?.(newTotal);
      if (res.error) {
        onError(res.error);
      } else {
        onError(null);
      }
    } finally {
      setLoading(false);
    }
  }, [currentUser, onError, onNewCountChange]);

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback, resetSignal]);

  const counts = useMemo(() => {
    const newCount = items.filter((i) => i.status === 'new').length;
    const resolvedCount = items.filter((i) => i.status === 'resolved').length;
    return {
      all: items.length,
      new: newCount,
      resolved: resolvedCount,
    };
  }, [items]);

  const activeStatusFilter = externalStatusFilter ?? statusFilter;

  const filteredItems = useMemo(() => {
    const q = externalSearchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (activeStatusFilter !== 'all' && item.status !== activeStatusFilter) {
        return false;
      }
      if (externalTypeFilter !== 'all' && item.type !== externalTypeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.message.toLowerCase().includes(q) ||
        item.userName.toLowerCase().includes(q) ||
        (item.userEmail || '').toLowerCase().includes(q) ||
        item.pageContext.toLowerCase().includes(q) ||
        TYPE_META[item.type].labelAr.includes(q) ||
        TYPE_META[item.type].labelEn.toLowerCase().includes(q)
      );
    });
  }, [items, activeStatusFilter, externalTypeFilter, externalSearchQuery]);

  const handleToggleStatus = async (item: UserFeedbackItem) => {
    if (busyId) return;
    const nextStatus: FeedbackStatus = item.status === 'new' ? 'resolved' : 'new';
    setBusyId(item.id);
    onError(null);
    try {
      const res = await updateUserFeedbackStatusForAdmin(currentUser, item.id, nextStatus);
      if (!res.ok) {
        onError(res.error || 'تعذّر تحديث حالة الرسالة.');
        return;
      }
      setItems((prev) => {
        const next = prev.map((entry) =>
          entry.id === item.id
            ? { ...entry, status: nextStatus, updatedAt: Date.now() }
            : entry
        );
        onNewCountChange?.(next.filter((i) => i.status === 'new').length);
        return next;
      });
      onNotice(
        nextStatus === 'resolved'
          ? 'تم تحديد الرسالة كـ «تمت المراجعة» · Marked as Resolved.'
          : 'تمت إعادة فتح الرسالة كـ «جديد» · Reopened as New.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (itemId: string) => {
    if (busyId) return;
    setBusyId(itemId);
    onError(null);
    try {
      const res = await deleteUserFeedbackForAdmin(currentUser, itemId);
      if (!res.ok) {
        onError(res.error || 'تعذّر حذف الرسالة.');
        return;
      }
      setConfirmDeleteId(null);
      setItems((prev) => {
        const next = prev.filter((entry) => entry.id !== itemId);
        onNewCountChange?.(next.filter((i) => i.status === 'new').length);
        return next;
      });
      onNotice('تم حذف الرسالة · Feedback entry deleted.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {externalStatusFilter === undefined ? (
          <div
            role="group"
            aria-label="Filter user feedback by status"
            className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-white p-1"
          >
            {(
              [
                { id: 'all', labelAr: 'الكل', labelEn: 'All', count: counts.all },
                { id: 'new', labelAr: 'جديد', labelEn: 'New', count: counts.new },
                {
                  id: 'resolved',
                  labelAr: 'تمت المراجعة',
                  labelEn: 'Resolved',
                  count: counts.resolved,
                },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2D3B22] text-[#FACC15]'
                      : 'text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#1F2718]'
                  }`}
                >
                  <span className="font-arabic-cairo">{tab.labelAr}</span>
                  <span className="text-[10px] opacity-85">· {tab.labelEn}</span>
                  <span
                    className={`font-mono text-[10px] tabular-nums rounded px-1 py-0.2 ${
                      active ? 'bg-[#16200F] text-[#FEF08A]' : 'bg-[#EEF2E9] text-[#2D3B22]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4A5543]">
            <span className="font-arabic-cairo font-bold text-[#2D3B22]">
              النتائج: <span className="font-mono">{filteredItems.length}</span>
            </span>
            <span>·</span>
            <span>جديد: <strong className="font-mono text-[#7A560B]">{counts.new}</strong></span>
            <span>·</span>
            <span>تمت المراجعة: <strong className="font-mono text-[#244316]">{counts.resolved}</strong></span>
          </div>
        )}

        <button
          type="button"
          onClick={() => void loadFeedback()}
          disabled={loading}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-3 py-1.5 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-[#9A6F14] ${loading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span className="font-arabic-cairo">تحديث · Refresh</span>
        </button>
      </div>

      {/* List */}
      {loading && items.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE5D3] bg-white p-8 text-center space-y-2 text-xs text-[#5A6552]">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#9A6F14]" aria-hidden="true" />
          <p className="font-arabic-cairo font-semibold">جارٍ تحميل رسائل المستخدمين...</p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCE5D3] bg-white p-8 text-center space-y-2">
          <MessageSquareText
            className="mx-auto h-7 w-7 text-[#9A6F14]/70"
            aria-hidden="true"
          />
          <p dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#2D3B22]">
            {statusFilter === 'all'
              ? 'لا توجد رسائل أو اقتراحات حتى الآن'
              : statusFilter === 'new'
                ? 'لا توجد رسائل جديدة بانتظار المراجعة'
                : 'لا توجد رسائل محددة كمراجَعة بعد'}
          </p>
          <p className="text-xs text-[#5A6552]">
            User feedback submitted from the app will appear here for admins.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const typeMeta = TYPE_META[item.type];
            const TypeIcon = typeMeta.icon;
            const isBusy = busyId === item.id;
            const isResolved = item.status === 'resolved';
            const confirmingDelete = confirmDeleteId === item.id;

            return (
              <article
                key={item.id}
                className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                  isResolved
                    ? 'border-[#DCE5D3] bg-white/80'
                    : 'border-[#E8C97A] bg-white shadow-2xs'
                }`}
              >
                {/* Header Metadata */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2E9] pb-2.5">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${typeMeta.badgeClass}`}
                    >
                      <TypeIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span className="font-arabic-cairo">{typeMeta.labelAr}</span>
                      <span className="opacity-75">· {typeMeta.labelEn}</span>
                    </span>

                    <span
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                        isResolved
                          ? 'border-[#B5D4A4] bg-[#EEF5E8] text-[#244316]'
                          : 'border-[#FACC15] bg-[#2D3B22] text-[#FACC15]'
                      }`}
                    >
                      {isResolved ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      ) : (
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <span className="font-arabic-cairo">
                        {isResolved ? 'تمت المراجعة · Resolved' : 'جديد · New'}
                      </span>
                    </span>
                  </div>

                  <span dir="ltr" className="font-mono text-[11px] text-[#6B7861] tabular-nums whitespace-nowrap">
                    {formatFeedbackTime(item.createdAt)}
                  </span>
                </div>

                {/* Message Body */}
                <p
                  dir="auto"
                  className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] px-3.5 py-3 text-sm leading-relaxed text-[#1F2718] whitespace-pre-wrap break-words"
                >
                  {item.message}
                </p>

                {/* Sender + Page Context + Actions */}
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-0.5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5A6552] min-w-0">
                    <span className="inline-flex flex-wrap items-center gap-1 font-semibold text-[#2D3B22] min-w-0 max-w-full">
                      <User className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                      <span className="truncate">{item.userName}</span>
                      {item.userEmail && (
                        <span dir="ltr" className="text-[#6B7861] font-normal break-all sm:truncate min-w-0">
                          ({item.userEmail})
                        </span>
                      )}
                    </span>
                    {item.pageContext && (
                      <span className="inline-flex items-center gap-1 text-[#5A6552] min-w-0 max-w-full">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                        <span dir="auto" className="truncate">
                          {item.pageContext}
                        </span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleStatus(item)}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors disabled:opacity-55 cursor-pointer ${
                        isResolved
                          ? 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:bg-[#EEF2E9]'
                          : 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : isResolved ? (
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span className="font-arabic-cairo">
                        {isResolved ? 'إعادة كجديد · Reopen' : 'تمت المراجعة · Mark Resolved'}
                      </span>
                    </button>

                    {confirmingDelete ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(item.id)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#C2410C] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#9A3412] disabled:opacity-55 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>تأكيد الحذف</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="inline-flex min-h-[34px] items-center rounded-lg border border-[#DCE5D3] bg-white px-2 py-1 text-[11px] font-semibold text-[#5A6552] hover:bg-[#EEF2E9] cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmDeleteId(item.id)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#9A3412] hover:border-rose-300 hover:bg-rose-50 disabled:opacity-55 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="font-arabic-cairo">حذف · Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
