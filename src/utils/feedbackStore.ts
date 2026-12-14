import type {
  AuthUser,
  FeedbackStatus,
  FeedbackType,
  UserFeedbackItem,
} from '../types/arabic';
import { isAdminUser } from './auth';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  TABLE_USER_FEEDBACK,
} from './supabaseClient';

const LOCAL_FEEDBACK_STORAGE_KEY = 'qalam_user_feedback_v1';

function normalizeFeedbackType(raw: unknown): FeedbackType {
  if (raw === 'bug' || raw === 'note' || raw === 'suggestion') return raw;
  return 'suggestion';
}

function normalizeFeedbackStatus(raw: unknown): FeedbackStatus {
  return raw === 'resolved' ? 'resolved' : 'new';
}

function normalizeFeedbackRow(row: Record<string, unknown>): UserFeedbackItem {
  const created = Number(row.created_at ?? row.createdAt ?? Date.now()) || Date.now();
  const updated = Number(row.updated_at ?? row.updatedAt ?? created) || created;
  const rawRole = row.user_role ?? row.userRole;
  const userRole: UserFeedbackItem['userRole'] =
    rawRole === 'admin' ||
    rawRole === 'moderator' ||
    rawRole === 'student' ||
    rawRole === 'visitor'
      ? rawRole
      : 'visitor';

  return {
    id: String(row.id || ''),
    userId: row.user_id ? String(row.user_id) : row.userId ? String(row.userId) : null,
    userName: String(row.user_name ?? row.userName ?? 'زائر · Guest').trim() || 'زائر · Guest',
    userEmail: row.user_email
      ? String(row.user_email)
      : row.userEmail
        ? String(row.userEmail)
        : null,
    userRole,
    type: normalizeFeedbackType(row.type),
    message: String(row.message ?? '').trim(),
    pageContext: String(row.page_context ?? row.pageContext ?? '').trim(),
    status: normalizeFeedbackStatus(row.status),
    createdAt: created,
    updatedAt: updated,
  };
}

function readLocalFeedback(): UserFeedbackItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_FEEDBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map(normalizeFeedbackRow)
      .filter((item) => item.id && item.message);
  } catch {
    return [];
  }
}

function writeLocalFeedback(items: UserFeedbackItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      LOCAL_FEEDBACK_STORAGE_KEY,
      JSON.stringify(items.slice(0, 200))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function submitUserFeedback(params: {
  user: AuthUser | null;
  type: FeedbackType;
  message: string;
  pageContext: string;
}): Promise<{
  ok: boolean;
  savedTo?: 'cloud' | 'local';
  item?: UserFeedbackItem;
  error?: string;
}> {
  const cleanMessage = (params.message || '').trim().slice(0, 3000);
  if (cleanMessage.length < 2) {
    return {
      ok: false,
      error: 'يرجى كتابة رسالة لا تقل عن حرفين · Please write a brief message.',
    };
  }

  const cleanType = normalizeFeedbackType(params.type);
  const cleanPage = (params.pageContext || 'الرئيسية · Home').trim().slice(0, 160);
  const now = Date.now();
  const id = `fb_${now}_${Math.random().toString(36).slice(2, 8)}`;

  const senderRole: UserFeedbackItem['userRole'] = params.user
    ? params.user.isGuest
      ? 'visitor'
      : params.user.role
    : 'visitor';
  const senderName = params.user
    ? params.user.name.trim() || (params.user.isGuest ? 'ضيف · Guest' : 'طالب · Student')
    : 'زائر · Guest';
  const senderEmail =
    params.user && !params.user.isGuest && params.user.email
      ? params.user.email.trim().toLowerCase()
      : null;
  const senderId =
    params.user && !params.user.isGuest && params.user.id ? params.user.id.trim() : null;

  const item: UserFeedbackItem = {
    id,
    userId: senderId,
    userName: senderName,
    userEmail: senderEmail,
    userRole: senderRole,
    type: cleanType,
    message: cleanMessage,
    pageContext: cleanPage,
    status: 'new',
    createdAt: now,
    updatedAt: now,
  };

  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  if (client) {
    try {
      // Do NOT chain .select() here because non-admin users have INSERT-only RLS permission.
      const { error } = await client.from(TABLE_USER_FEEDBACK).insert({
        id: item.id,
        user_id: item.userId,
        user_name: item.userName,
        user_email: item.userEmail,
        user_role: item.userRole,
        type: item.type,
        message: item.message,
        page_context: item.pageContext,
        status: 'new',
        created_at: item.createdAt,
        updated_at: item.updatedAt,
      });

      if (!error) {
        return { ok: true, savedTo: 'cloud', item };
      }

      console.warn('[Qalam Feedback] Cloud insert failed, checking fallback:', error.message);
      const isTableMissingOrOffline =
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        error.message?.toLowerCase().includes('failed to fetch') ||
        error.message?.toLowerCase().includes('relation') ||
        error.message?.toLowerCase().includes('schema cache');

      if (!isTableMissingOrOffline) {
        return {
          ok: false,
          error: error.message || 'تعذّر إرسال الرسالة حالياً · Unable to send feedback right now.',
        };
      }
    } catch (err) {
      console.warn('[Qalam Feedback] Cloud insert exception, saving locally:', err);
    }
  }

  const existingLocal = readLocalFeedback();
  writeLocalFeedback([item, ...existingLocal]);
  return { ok: true, savedTo: 'local', item };
}

export async function fetchUserFeedbackForAdmin(actor: AuthUser | null): Promise<{
  ok: boolean;
  items: UserFeedbackItem[];
  source: 'cloud' | 'local';
  error?: string;
}> {
  if (!actor || !isAdminUser(actor)) {
    return { ok: false, items: [], source: 'local', error: 'Admin privileges required.' };
  }

  const localItems = readLocalFeedback();
  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  if (!client) {
    return { ok: true, items: localItems, source: 'local' };
  }

  try {
    const {
      data: { session },
    } = await client.auth.getSession();

    if (session?.access_token) {
      try {
        const resp = await fetch('/api/admin/feedback', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          notConfigured?: boolean;
          items?: UserFeedbackItem[];
          error?: string;
        } | null;

        if (resp.ok && json?.ok && Array.isArray(json.items)) {
          const mergedMap = new Map<string, UserFeedbackItem>();
          for (const item of json.items) mergedMap.set(item.id, item);
          for (const localItem of localItems) {
            if (!mergedMap.has(localItem.id)) mergedMap.set(localItem.id, localItem);
          }
          const sorted = Array.from(mergedMap.values()).sort((a, b) => b.createdAt - a.createdAt);
          return { ok: true, items: sorted, source: 'cloud' };
        }

        if (resp.status === 401 || resp.status === 403) {
          return {
            ok: false,
            items: localItems,
            source: 'local',
            error: json?.error || 'Admin verification failed.',
          };
        }
      } catch {
        // Fallback to direct authenticated RLS query
      }
    }

    const { data, error } = await client
      .from(TABLE_USER_FEEDBACK)
      .select(
        'id, user_id, user_name, user_email, user_role, type, message, page_context, status, created_at, updated_at'
      )
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return {
          ok: true,
          items: localItems,
          source: 'local',
          error:
            'جدول الملاحظات (user_feedback) غير مُنشأ بعد في Supabase — يتم عرض الرسائل المحلية مؤقتاً. نفّذ SQL Schema المحدّث من تبويب الفحص.',
        };
      }
      return {
        ok: true,
        items: localItems,
        source: 'local',
        error: error.message || 'Unable to load cloud feedback.',
      };
    }

    const cloudItems = Array.isArray(data)
      ? data.map((row) => normalizeFeedbackRow(row as Record<string, unknown>))
      : [];
    const mergedMap = new Map<string, UserFeedbackItem>();
    for (const item of cloudItems) mergedMap.set(item.id, item);
    for (const localItem of localItems) {
      if (!mergedMap.has(localItem.id)) mergedMap.set(localItem.id, localItem);
    }

    return {
      ok: true,
      items: Array.from(mergedMap.values()).sort((a, b) => b.createdAt - a.createdAt),
      source: 'cloud',
    };
  } catch (err) {
    return {
      ok: true,
      items: localItems,
      source: 'local',
      error: err instanceof Error ? err.message : 'Unable to load feedback.',
    };
  }
}

export async function updateUserFeedbackStatusForAdmin(
  actor: AuthUser | null,
  feedbackId: string,
  nextStatus: FeedbackStatus
): Promise<{ ok: boolean; error?: string }> {
  if (!actor || !isAdminUser(actor)) {
    return { ok: false, error: 'Admin privileges required.' };
  }

  const cleanId = feedbackId.trim();
  if (!cleanId) return { ok: false, error: 'Invalid feedback id.' };
  const cleanStatus: FeedbackStatus = nextStatus === 'resolved' ? 'resolved' : 'new';
  const now = Date.now();

  const localItems = readLocalFeedback();
  const hasLocalMatch = localItems.some((item) => item.id === cleanId);
  if (hasLocalMatch) {
    writeLocalFeedback(
      localItems.map((item) =>
        item.id === cleanId ? { ...item, status: cleanStatus, updatedAt: now } : item
      )
    );
  }

  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  if (!client) {
    return { ok: true };
  }

  try {
    const {
      data: { session },
    } = await client.auth.getSession();

    if (session?.access_token) {
      try {
        const resp = await fetch(`/api/admin/feedback/${encodeURIComponent(cleanId)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ status: cleanStatus }),
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          notConfigured?: boolean;
          error?: string;
        } | null;
        if (resp.ok && json?.ok) return { ok: true };
        if (resp.status === 401 || resp.status === 403 || resp.status === 400) {
          return { ok: false, error: json?.error || `Failed (${resp.status}).` };
        }
      } catch {
        // Fallback to direct RLS update
      }
    }

    const { error } = await client
      .from(TABLE_USER_FEEDBACK)
      .update({ status: cleanStatus, updated_at: now })
      .eq('id', cleanId);

    if (error && !hasLocalMatch) {
      return { ok: false, error: error.message || 'Failed to update feedback status.' };
    }

    return { ok: true };
  } catch (err) {
    if (hasLocalMatch) return { ok: true };
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to update status.' };
  }
}

export async function deleteUserFeedbackForAdmin(
  actor: AuthUser | null,
  feedbackId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!actor || !isAdminUser(actor)) {
    return { ok: false, error: 'Admin privileges required.' };
  }

  const cleanId = feedbackId.trim();
  if (!cleanId) return { ok: false, error: 'Invalid feedback id.' };

  const localItems = readLocalFeedback();
  const hasLocalMatch = localItems.some((item) => item.id === cleanId);
  if (hasLocalMatch) {
    writeLocalFeedback(localItems.filter((item) => item.id !== cleanId));
  }

  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  if (!client) {
    return { ok: true };
  }

  try {
    const {
      data: { session },
    } = await client.auth.getSession();

    if (session?.access_token) {
      try {
        const resp = await fetch(`/api/admin/feedback/${encodeURIComponent(cleanId)}`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          notConfigured?: boolean;
          error?: string;
        } | null;
        if (resp.ok && json?.ok) return { ok: true };
        if (resp.status === 401 || resp.status === 403) {
          return { ok: false, error: json?.error || `Failed (${resp.status}).` };
        }
      } catch {
        // Fallback to direct RLS delete
      }
    }

    const { error } = await client.from(TABLE_USER_FEEDBACK).delete().eq('id', cleanId);
    if (error && !hasLocalMatch) {
      return { ok: false, error: error.message || 'Failed to delete feedback.' };
    }

    return { ok: true };
  } catch (err) {
    if (hasLocalMatch) return { ok: true };
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to delete feedback.' };
  }
}
