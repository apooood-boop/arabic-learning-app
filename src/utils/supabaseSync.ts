import {
  AdminManagedAccount,
  AdminPointGrantRecord,
  AuthUser,
  Lesson,
  LessonStatus,
  ProficiencyLevel,
  ReaderPreferences,
  ReadingHistoryItem,
  RewardsWalletState,
  StudyNote,
  StudyStreak,
  UserRole,
  VocabCard,
} from '../types/arabic';
import { DailyStudyLog } from '../components/WeeklyVocabChart';
import {
  getSupabaseClient,
  getSupabaseConfigStatus,
  TABLE_ADMIN_POINT_GRANTS,
  TABLE_LESSONS,
  TABLE_PROFILES,
  TABLE_STUDY_NOTES,
  TABLE_USER_PROGRESS,
  TABLE_VOCAB_CARDS,
} from './supabaseClient';
import { SupabaseClient } from '@supabase/supabase-js';
import { isPrimaryOwnerEmail, resolveAccountRole } from './auth';
import { getCardPhraseMeta } from './arabic';
import { normalizeVocabTags } from './vocabTags';
import { isValidUuid, toDeterministicUuid } from './uuid';

export interface StudyNoteCloudResult {
  ok: boolean;
  userId?: string;
  error?: string;
}

export interface VocabCloudSyncResult {
  ok: boolean;
  syncedCount: number;
  userId?: string;
  error?: string;
}

function isSupabaseNetworkError(err: unknown): boolean {
  if (!err) return false;
  const msg =
    typeof err === 'string'
      ? err
      : typeof err === 'object' && 'message' in err
        ? String((err as { message?: unknown }).message || '')
        : String(err);
  const details =
    typeof err === 'object' && err && 'details' in err
      ? String((err as { details?: unknown }).details || '')
      : '';
  const combined = `${msg} ${details}`.toLowerCase();
  return (
    combined.includes('failed to fetch') ||
    combined.includes('networkerror') ||
    combined.includes('load failed') ||
    combined.includes('network request failed') ||
    combined.includes('err_name_not_resolved') ||
    combined.includes('err_connection')
  );
}

function toSafeIsoTimestamp(value?: unknown, fallbackMs = Date.now()): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed && !/^\d+$/.test(trimmed)) {
      const parsed = Date.parse(trimmed);
      if (Number.isFinite(parsed)) {
        return new Date(parsed).toISOString();
      }
    }
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 0) {
      return new Date(numeric).toISOString();
    }
  } else if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return new Date(value).toISOString();
  } else if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString();
  }
  return new Date(fallbackMs).toISOString();
}

function parseCloudTimestampMs(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
  }
  return null;
}

type CloudUserRef = Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string | null;

async function resolveCloudProfileUserId(
  client: SupabaseClient,
  profileUser?: CloudUserRef,
  contextLabel = 'cloud_sync'
): Promise<{ userId: string | null; error?: string }> {
  let sessionUser: { id: string; email?: string; user_metadata?: Record<string, unknown> } | null = null;
  try {
    const {
      data: { session },
      error: sessionError,
    } = await client.auth.getSession();
    if (sessionError) {
      console.warn(`[Qalam Supabase] Error reading auth session (${contextLabel}):`, sessionError.message);
    }
    sessionUser = session?.user ?? null;
  } catch (err) {
    console.warn(`[Qalam Supabase] Exception reading auth session (${contextLabel}):`, err);
  }

  const passedId =
    typeof profileUser === 'string'
      ? profileUser
      : profileUser && !profileUser.isGuest
        ? profileUser.id
        : null;
  const candidateId = sessionUser?.id || (passedId && passedId !== 'guest-demo' ? passedId : null);

  if (!candidateId) {
    return {
      userId: null,
      error: 'You must be signed in to sync data to the cloud.',
    };
  }

  const candidateEmail = (
    sessionUser?.email ||
    (typeof profileUser === 'object' && profileUser ? profileUser.email : '') ||
    ''
  )
    .trim()
    .toLowerCase();

  try {
    const { data: byId, error: byIdError } = await client
      .from(TABLE_PROFILES)
      .select('id')
      .eq('id', candidateId)
      .maybeSingle();

    if (byId?.id) {
      return { userId: byId.id };
    }
    if (byIdError) {
      console.warn(`[Qalam Supabase] Profile lookup by id failed (${contextLabel}):`, byIdError.message);
    }

    if (candidateEmail) {
      const { data: byEmail, error: byEmailError } = await client
        .from(TABLE_PROFILES)
        .select('id')
        .ilike('email', candidateEmail)
        .maybeSingle();

      if (byEmail?.id) {
        return { userId: byEmail.id };
      }
      if (byEmailError) {
        console.warn(`[Qalam Supabase] Profile lookup by email failed (${contextLabel}):`, byEmailError.message);
      }

      const displayName =
        (typeof profileUser === 'object' && profileUser?.name?.trim()) ||
        (typeof sessionUser?.user_metadata?.name === 'string'
          ? sessionUser.user_metadata.name.trim()
          : '') ||
        'Learner';
      const role = resolveAccountRole(
        candidateEmail,
        typeof profileUser === 'object' && profileUser ? profileUser.role : undefined
      );
      const isPrimary = isPrimaryOwnerEmail(candidateEmail);

      if (!byIdError && !byEmailError) {
        const { data: ensured, error: ensureError } = await client
          .from(TABLE_PROFILES)
          .upsert(
            {
              id: candidateId,
              name: displayName,
              email: candidateEmail,
              role,
              is_primary_owner: isPrimary,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'email', ignoreDuplicates: true }
          )
          .select('id')
          .maybeSingle();

        if (ensured?.id) {
          return { userId: ensured.id };
        }
        if (ensureError) {
          const logFn = isSupabaseNetworkError(ensureError) ? console.warn : console.error;
          logFn(`[Qalam Supabase] Failed to ensure profile row for ${contextLabel}:`, ensureError);
        }
      }
    }
  } catch (err) {
    console.warn(`[Qalam Supabase] Exception resolving profile id for ${contextLabel}:`, err);
  }

  return { userId: candidateId };
}

async function getAuthenticatedSupabaseUserId(client: SupabaseClient): Promise<string | null> {
  try {
    const {
      data: { user },
      error,
    } = await client.auth.getUser();
    if (error || !user?.id) {
      return null;
    }
    return user.id;
  } catch {
    return null;
  }
}

export interface UserProgressData {
  selectedLevel?: ProficiencyLevel;
  readingHistory?: ReadingHistoryItem[];
  studyStreak?: StudyStreak;
  dailyLogs?: Record<string, DailyStudyLog>;
  dailyWordGoal?: number;
  readerPreferences?: ReaderPreferences;
  rewardsWallet?: RewardsWalletState;
  lastDailyClaimDate?: string | null;
  dailyStreak?: number;
}

// ==============================================================================
// 1. User Profiles & Accounts Cloud Operations
// ==============================================================================

export interface CloudProfileRecord {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isPrimaryOwner: boolean;
  salt: string;
  passwordHash: string;
  createdAt: number;
}

function escapeSqlLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function mapCloudProfileRow(data: Record<string, unknown>): CloudProfileRecord {
  const email = String(data.email || '').trim().toLowerCase();
  const resolvedRole = resolveAccountRole(
    email,
    typeof data.role === 'string' ? data.role : undefined
  );
  const isPrimary = isPrimaryOwnerEmail(email);

  return {
    id: String(data.id || ''),
    name: String(data.name || email.split('@')[0] || 'Learner'),
    email,
    role: resolvedRole,
    isPrimaryOwner: isPrimary,
    salt: typeof data.salt === 'string' ? data.salt : '',
    passwordHash: typeof data.password_hash === 'string' ? data.password_hash : '',
    createdAt: data.created_at ? new Date(String(data.created_at)).getTime() : Date.now(),
  };
}

export async function syncRegisterProfileToCloud(
  account: {
    id: string;
    name: string;
    email: string;
    role?: UserRole | 'member' | string;
    salt: string;
    passwordHash: string;
    createdAt: number;
  },
  options?: { onlyIfMissing?: boolean }
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  const email = account.email.trim().toLowerCase();
  const role = resolveAccountRole(email, account.role);
  const isPrimary = isPrimaryOwnerEmail(email);

  try {
    const { error } = await client.from(TABLE_PROFILES).upsert(
      {
        id: account.id,
        name: account.name,
        email,
        role,
        is_primary_owner: isPrimary,
        salt: account.salt,
        password_hash: account.passwordHash,
        created_at: new Date(account.createdAt).toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: 'email',
        ignoreDuplicates: Boolean(options?.onlyIfMissing),
      }
    );

    if (error) {
      console.warn('[Qalam Supabase] Failed to register profile in cloud:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[Qalam Supabase] Exception registering profile in cloud:', err);
    return false;
  }
}

export async function fetchProfileFromCloud(params: {
  id?: string | null;
  email?: string | null;
  accessToken?: string | null;
}): Promise<CloudProfileRecord | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const cleanId = (params.id || '').trim();
  const cleanEmail = (params.email || '').trim().toLowerCase();
  if (!cleanId && !cleanEmail) return null;

  try {
    if (cleanId) {
      const { data: byId, error: byIdError } = await client
        .from(TABLE_PROFILES)
        .select('*')
        .eq('id', cleanId)
        .maybeSingle();

      if (!byIdError && byId) {
        return mapCloudProfileRow(byId as Record<string, unknown>);
      }
    }

    if (cleanEmail) {
      const { data: byExactEmail, error: exactErr } = await client
        .from(TABLE_PROFILES)
        .select('*')
        .eq('email', cleanEmail)
        .maybeSingle();

      if (!exactErr && byExactEmail) {
        return mapCloudProfileRow(byExactEmail as Record<string, unknown>);
      }

      const { data: byIlikeEmail, error: ilikeErr } = await client
        .from(TABLE_PROFILES)
        .select('*')
        .ilike('email', escapeSqlLikePattern(cleanEmail))
        .limit(1)
        .maybeSingle();

      if (!ilikeErr && byIlikeEmail) {
        return mapCloudProfileRow(byIlikeEmail as Record<string, unknown>);
      }
    }

    // Fallback: if authenticated via Supabase Auth and RLS hid the row (e.g. legacy profile ID mismatch),
    // ask the server-side authenticated profile endpoint if configured.
    let token = (params.accessToken || '').trim();
    if (!token) {
      const {
        data: { session },
      } = await client.auth.getSession();
      token = session?.access_token || '';
    }
    if (token) {
      const resp = await fetch('/api/auth/profile', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      if (resp.ok) {
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          profile?: {
            id?: string;
            name?: string;
            email?: string;
            role?: string;
            isPrimaryOwner?: boolean;
            createdAt?: number;
          } | null;
        } | null;
        if (json?.ok && json.profile?.email) {
          const email = json.profile.email.trim().toLowerCase();
          return {
            id: json.profile.id || cleanId,
            name: json.profile.name || email.split('@')[0] || 'Learner',
            email,
            role: resolveAccountRole(email, json.profile.role),
            isPrimaryOwner: isPrimaryOwnerEmail(email),
            salt: '',
            passwordHash: '',
            createdAt: json.profile.createdAt || Date.now(),
          };
        }
      }
    }

    return null;
  } catch (err) {
    console.warn('[Qalam Supabase] Exception reading profile from cloud:', err);
    return null;
  }
}

export async function fetchProfileFromCloudByEmail(
  emailInput: string
): Promise<CloudProfileRecord | null> {
  return fetchProfileFromCloud({ email: emailInput });
}

export async function updatePasswordInCloud(params: {
  email: string;
  salt: string;
  passwordHash: string;
}): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  const email = params.email.trim().toLowerCase();
  try {
    const { error } = await client
      .from(TABLE_PROFILES)
      .update({
        salt: params.salt,
        password_hash: params.passwordHash,
        updated_at: new Date().toISOString(),
      })
      .eq('email', email);

    return !error;
  } catch {
    return false;
  }
}

export async function fetchAllProfilesFromCloud(): Promise<AdminManagedAccount[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from(TABLE_PROFILES)
      .select('id, name, email, role, is_primary_owner, created_at')
      .order('created_at', { ascending: false });

    if (error || !Array.isArray(data)) return null;

    return data.map((item) => {
      const email = (item.email || '').trim().toLowerCase();
      const role = resolveAccountRole(email, item.role);
      const isPrimary = isPrimaryOwnerEmail(email);

      return {
        id: item.id,
        name: item.name,
        email,
        role,
        isPrimaryOwner: isPrimary,
        createdAt: item.created_at ? new Date(item.created_at).getTime() : Date.now(),
      };
    });
  } catch (err) {
    console.warn('[Qalam Supabase] Failed to list accounts for admin from cloud:', err);
    return null;
  }
}

export interface CloudRoleUpdateResult {
  ok: boolean;
  updatedId?: string;
  updatedRole?: UserRole;
  error?: string;
}

export async function updateProfileRoleInCloudWithResult(
  targetUserId: string,
  targetEmail: string,
  nextRole: UserRole
): Promise<CloudRoleUpdateResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: 'Supabase is not configured.' };
  }

  const normalizedEmail = (targetEmail || '').trim().toLowerCase();
  const normalizedId = (targetUserId || '').trim();

  if (isPrimaryOwnerEmail(normalizedEmail)) {
    return {
      ok: false,
      error: 'حساب المالك الرئيسي الدائم محمي ولا يمكن تغيير دوره · Primary Owner Admin role is immutable.',
    };
  }

  const payload = {
    role: nextRole,
    updated_at: new Date().toISOString(),
  };

  try {
    let lastErrorMessage: string | null = null;

    if (normalizedId) {
      const { data, error } = await client
        .from(TABLE_PROFILES)
        .update(payload)
        .eq('id', normalizedId)
        .select('id, email, role');

      if (!error && Array.isArray(data) && data.length > 0 && data[0]?.role === nextRole) {
        return {
          ok: true,
          updatedId: String(data[0].id || normalizedId),
          updatedRole: nextRole,
        };
      }
      if (error) {
        lastErrorMessage = error.message;
      }
    }

    if (normalizedEmail) {
      const { data: exactRows, error: exactErr } = await client
        .from(TABLE_PROFILES)
        .update(payload)
        .eq('email', normalizedEmail)
        .select('id, email, role');

      if (!exactErr && Array.isArray(exactRows) && exactRows.length > 0 && exactRows[0]?.role === nextRole) {
        return {
          ok: true,
          updatedId: String(exactRows[0].id || normalizedId),
          updatedRole: nextRole,
        };
      }
      if (exactErr && !lastErrorMessage) {
        lastErrorMessage = exactErr.message;
      }

      const { data: ilikeRows, error: ilikeErr } = await client
        .from(TABLE_PROFILES)
        .update(payload)
        .ilike('email', escapeSqlLikePattern(normalizedEmail))
        .select('id, email, role');

      if (!ilikeErr && Array.isArray(ilikeRows) && ilikeRows.length > 0 && ilikeRows[0]?.role === nextRole) {
        return {
          ok: true,
          updatedId: String(ilikeRows[0].id || normalizedId),
          updatedRole: nextRole,
        };
      }
      if (ilikeErr && !lastErrorMessage) {
        lastErrorMessage = ilikeErr.message;
      }
    }

    // Fallback via authenticated server route when direct client PATCH is blocked by RLS
    try {
      const {
        data: { session },
      } = await client.auth.getSession();
      if (session?.access_token) {
        const resp = await fetch('/api/admin/update-role', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            targetUserId: normalizedId,
            targetEmail: normalizedEmail,
            nextRole,
          }),
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          profile?: { id?: string; role?: UserRole };
        } | null;
        if (resp.ok && json?.ok && json.profile?.role === nextRole) {
          return {
            ok: true,
            updatedId: json.profile.id || normalizedId,
            updatedRole: nextRole,
          };
        }
        if (json?.error && !resp.ok && resp.status !== 501) {
          lastErrorMessage = json.error;
        }
      }
    } catch {
      // Ignore server proxy unavailability and surface direct error below
    }

    return {
      ok: false,
      error:
        lastErrorMessage ||
        'لم يتم تحديث الدور في قاعدة البيانات السحابية (تحقق من سياسات RLS لجدول profiles أو اتصال Supabase).',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to update profile role in cloud.',
    };
  }
}

export async function updateProfileRoleInCloud(
  targetUserId: string,
  targetEmail: string,
  nextRole: UserRole
): Promise<boolean> {
  const res = await updateProfileRoleInCloudWithResult(targetUserId, targetEmail, nextRole);
  return res.ok;
}

export async function deleteProfileFromCloud(
  targetUserId: string,
  targetEmail: string
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  if (isPrimaryOwnerEmail(targetEmail)) {
    return false; // Immutable
  }

  try {
    const { error } = await client.from(TABLE_PROFILES).delete().eq('id', targetUserId);
    return !error;
  } catch {
    return false;
  }
}

// ==============================================================================
// 2. Vocabulary Cards Cloud Operations
// ==============================================================================

export async function fetchVocabCardsFromCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string
): Promise<VocabCard[] | null> {
  const client = getSupabaseClient();
  const userId = typeof user === 'string' ? user : user?.id;
  if (!client || !userId || userId === 'guest-demo') return null;

  const resolved = await resolveCloudProfileUserId(client, user, 'vocabulary_cards');
  if (!resolved.userId) return null;

  try {
    const { data, error } = await client
      .from(TABLE_VOCAB_CARDS)
      .select('*')
      .eq('user_id', resolved.userId)
      .order('created_at', { ascending: false });

    if (error) {
      const logFn = isSupabaseNetworkError(error) ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to fetch vocabulary_cards:', error);
      return null;
    }
    if (!Array.isArray(data)) return null;

    return data.map((row) => {
      const parsedTags = normalizeVocabTags(row.tags);
      const phraseMeta = getCardPhraseMeta({
        word: row.word,
        wordWithTashkeel: row.word_with_tashkeel,
        wordType: row.word_type || undefined,
        partOfSpeech: row.part_of_speech || undefined,
      });
      return {
        id: row.id,
        userId: row.user_id || resolved.userId || undefined,
        word: row.word,
        wordWithTashkeel: row.word_with_tashkeel,
        vocalizedWord: row.vocalized_word || undefined,
        normalizedKey: row.normalized_key,
        simpleArabicMeaning:
          typeof row.simple_arabic_meaning === 'string' &&
          row.simple_arabic_meaning.trim() &&
          (row.level === 'intermediate' || row.level === 'advanced')
            ? row.simple_arabic_meaning.trim()
            : undefined,
        englishMeaning: row.english_meaning,
        transliteration: row.transliteration || '',
        partOfSpeech: row.part_of_speech || (phraseMeta.isPhrase ? phraseMeta.labelEn : 'Noun'),
        wordType: row.word_type || (phraseMeta.isPhrase ? phraseMeta.labelAr : undefined),
        root: phraseMeta.isPhrase ? '' : row.root || undefined,
        level: row.level || 'beginner',
        status: row.status || 'needs_review',
        srsRating: row.srs_rating || undefined,
        examples: Array.isArray(row.examples) ? row.examples : [],
        tags: parsedTags.length > 0 ? parsedTags : undefined,
        hasCustomEdits: Boolean(row.has_custom_edits),
        isPhrase: phraseMeta.isPhrase,
        ...(phraseMeta.isPhrase ? { phraseCategory: phraseMeta.category } : {}),
        createdAt: Number(row.created_at) || Date.now(),
        lastReviewedAt: row.last_reviewed_at ? Number(row.last_reviewed_at) : undefined,
        nextReviewAt: row.next_review_at ? Number(row.next_review_at) : undefined,
        intervalDays: row.interval_days ? Number(row.interval_days) : 1,
        reviewCount: row.review_count ? Number(row.review_count) : 0,
      };
    });
  } catch (err) {
    const logFn = isSupabaseNetworkError(err) ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception fetching vocabulary_cards:', err);
    return null;
  }
}

export async function upsertVocabCardsToCloudWithResult(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string,
  cards: VocabCard[]
): Promise<VocabCloudSyncResult> {
  const client = getSupabaseClient();
  if (!client) {
    const cfg = getSupabaseConfigStatus();
    return {
      ok: false,
      syncedCount: 0,
      error: cfg.error || 'Supabase is not configured.',
    };
  }

  const userId = typeof user === 'string' ? user : user?.id;
  if (!userId || userId === 'guest-demo' || (typeof user === 'object' && user?.isGuest)) {
    return {
      ok: false,
      syncedCount: 0,
      error: 'Sign in with an account to sync flashcards to Supabase.',
    };
  }

  if (cards.length === 0) {
    return { ok: true, syncedCount: 0 };
  }

  const resolved = await resolveCloudProfileUserId(client, user, 'vocabulary_cards');
  if (!resolved.userId) {
    const message = resolved.error || 'No authenticated user found for vocabulary_cards sync.';
    console.error('[Qalam Supabase] Cannot sync vocabulary_cards:', message);
    return { ok: false, syncedCount: 0, error: message };
  }

  const now = Date.now();
  const buildRows = (includeTags: boolean, includeSimpleArabicMeaning: boolean) =>
    cards.map((c) => {
      const cardLevel = c.level || 'beginner';
      const cleanedArabicMeaning =
        (cardLevel === 'intermediate' || cardLevel === 'advanced') &&
        c.simpleArabicMeaning?.trim()
          ? c.simpleArabicMeaning.trim()
          : null;
      return {
        id: c.id,
        user_id: resolved.userId!,
        word: c.word,
        word_with_tashkeel: c.wordWithTashkeel,
        vocalized_word: c.vocalizedWord || null,
        normalized_key: c.normalizedKey,
        ...(includeSimpleArabicMeaning
          ? { simple_arabic_meaning: cleanedArabicMeaning }
          : {}),
        english_meaning: c.englishMeaning,
        transliteration: c.transliteration || '',
        part_of_speech: c.partOfSpeech || 'Noun',
        word_type: c.wordType || null,
        root: c.root || null,
        level: cardLevel,
        status: c.status || 'needs_review',
        srs_rating: c.srsRating || null,
        examples: Array.isArray(c.examples) ? c.examples : [],
        ...(includeTags ? { tags: normalizeVocabTags(c.tags) } : {}),
        has_custom_edits: Boolean(c.hasCustomEdits),
        created_at: Math.trunc(c.createdAt || now),
        last_reviewed_at: c.lastReviewedAt ? Math.trunc(c.lastReviewedAt) : null,
        next_review_at: c.nextReviewAt ? Math.trunc(c.nextReviewAt) : null,
        interval_days: Math.max(1, Math.trunc(c.intervalDays || 1)),
        review_count: Math.max(0, Math.trunc(c.reviewCount || 0)),
        updated_at: new Date().toISOString(),
      };
    });

  try {
    let includeTags = true;
    let includeSimpleArabicMeaning = true;
    let rows = buildRows(includeTags, includeSimpleArabicMeaning);
    let { error } = await client.from(TABLE_VOCAB_CARDS).upsert(rows, { onConflict: 'id' });

    for (let attempt = 0; attempt < 2 && error; attempt += 1) {
      const errMsg = (error.message || '').toLowerCase();
      const isMissingCol =
        error.code === 'PGRST204' ||
        error.code === '42703' ||
        errMsg.includes('column') ||
        errMsg.includes('schema cache');

      if (!isMissingCol) break;

      let retried = false;
      if (
        includeSimpleArabicMeaning &&
        (errMsg.includes('simple_arabic_meaning') || !errMsg.includes('tags'))
      ) {
        console.warn(
          '[Qalam Supabase] vocabulary_cards.simple_arabic_meaning column not found in database yet; retrying sync without simple_arabic_meaning.'
        );
        includeSimpleArabicMeaning = false;
        retried = true;
      } else if (includeTags) {
        console.warn(
          '[Qalam Supabase] vocabulary_cards.tags column not found in database yet; retrying sync without tags.'
        );
        includeTags = false;
        retried = true;
      }

      if (!retried) break;
      rows = buildRows(includeTags, includeSimpleArabicMeaning);
      ({ error } = await client.from(TABLE_VOCAB_CARDS).upsert(rows, { onConflict: 'id' }));
    }

    if (error) {
      const isNetErr = isSupabaseNetworkError(error);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Error saving vocab cards to vocabulary_cards:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
        userId: resolved.userId,
        count: rows.length,
      });
      return {
        ok: false,
        syncedCount: 0,
        userId: resolved.userId,
        error: isNetErr
          ? 'Could not reach Supabase right now (network/CORS or paused project). Flashcards are saved locally.'
          : error.message || 'Failed to sync flashcards to Supabase.',
      };
    }
    return { ok: true, syncedCount: rows.length, userId: resolved.userId };
  } catch (err) {
    const isNetErr = isSupabaseNetworkError(err);
    const logFn = isNetErr ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception saving vocab cards to vocabulary_cards:', err);
    return {
      ok: false,
      syncedCount: 0,
      userId: resolved.userId,
      error: isNetErr
        ? 'Could not reach Supabase right now (network/CORS or paused project). Flashcards are saved locally.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error syncing flashcards to Supabase.',
    };
  }
}

export async function upsertVocabCardsToCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string,
  cards: VocabCard[]
): Promise<boolean> {
  const res = await upsertVocabCardsToCloudWithResult(user, cards);
  return res.ok;
}

export async function deleteVocabCardFromCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string,
  cardId: string
): Promise<VocabCloudSyncResult> {
  const client = getSupabaseClient();
  const userId = typeof user === 'string' ? user : user?.id;
  if (!client || !userId || userId === 'guest-demo') {
    return {
      ok: false,
      syncedCount: 0,
      error: 'Cloud deletion skipped (offline or guest mode).',
    };
  }

  const resolved = await resolveCloudProfileUserId(client, user, 'vocabulary_cards');
  if (!resolved.userId) {
    console.error(
      '[Qalam Supabase] Cannot delete vocabulary_card:',
      resolved.error || 'No authenticated user.'
    );
    return {
      ok: false,
      syncedCount: 0,
      error: resolved.error || 'No authenticated user found.',
    };
  }

  try {
    const { error } = await client
      .from(TABLE_VOCAB_CARDS)
      .delete()
      .eq('id', cardId)
      .eq('user_id', resolved.userId);

    if (error) {
      const isNetErr = isSupabaseNetworkError(error);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to delete vocabulary_card:', error);
      return {
        ok: false,
        syncedCount: 0,
        error: isNetErr
          ? 'Could not reach Supabase right now (network/CORS or paused project). · تعذر الوصول إلى قاعدة البيانات لحذف البطاقة.'
          : error.message || 'Failed to delete flashcard from Supabase. · تعذر حذف البطاقة من قاعدة البيانات.',
      };
    }

    const { data: remaining, error: verifyError } = await client
      .from(TABLE_VOCAB_CARDS)
      .select('id')
      .eq('id', cardId)
      .eq('user_id', resolved.userId)
      .maybeSingle();

    if (verifyError) {
      const isNetErr = isSupabaseNetworkError(verifyError);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to verify vocabulary_card deletion:', verifyError);
      return {
        ok: false,
        syncedCount: 0,
        error: isNetErr
          ? 'Could not verify flashcard deletion in Supabase (network error). · تعذر التحقق من حذف البطاقة.'
          : verifyError.message || 'Failed to verify flashcard deletion in Supabase.',
      };
    }

    if (remaining?.id) {
      return {
        ok: false,
        syncedCount: 0,
        error:
          'Flashcard could not be deleted from Supabase (permission mismatch). · تعذر حذف البطاقة نهائياً من قاعدة البيانات.',
      };
    }

    return { ok: true, syncedCount: 1, userId: resolved.userId };
  } catch (err) {
    const isNetErr = isSupabaseNetworkError(err);
    const logFn = isNetErr ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception deleting vocabulary_card:', err);
    return {
      ok: false,
      syncedCount: 0,
      error: isNetErr
        ? 'Could not reach Supabase right now (network/CORS or paused project). · تعذر الوصول إلى قاعدة البيانات لحذف البطاقة.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error deleting flashcard.',
    };
  }
}

export async function deleteVocabCardsFromCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string,
  cardIds: string[]
): Promise<VocabCloudSyncResult> {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(cardIds) ? cardIds : [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter(Boolean)
    )
  );
  if (uniqueIds.length === 0) {
    return { ok: true, syncedCount: 0 };
  }

  const client = getSupabaseClient();
  const userId = typeof user === 'string' ? user : user?.id;
  if (!client || !userId || userId === 'guest-demo') {
    return {
      ok: false,
      syncedCount: 0,
      error: 'Cloud deletion skipped (offline or guest mode).',
    };
  }

  const resolved = await resolveCloudProfileUserId(client, user, 'vocabulary_cards');
  if (!resolved.userId) {
    return {
      ok: false,
      syncedCount: 0,
      error: resolved.error || 'No authenticated user found.',
    };
  }

  try {
    const { error } = await client
      .from(TABLE_VOCAB_CARDS)
      .delete()
      .in('id', uniqueIds)
      .eq('user_id', resolved.userId);

    if (error) {
      const isNetErr = isSupabaseNetworkError(error);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to batch delete vocabulary_cards:', error);
      return {
        ok: false,
        syncedCount: 0,
        error: isNetErr
          ? 'Could not reach Supabase right now (network/CORS or paused project). · تعذر الوصول إلى قاعدة البيانات لحذف البطاقات.'
          : error.message || 'Failed to delete selected flashcards from Supabase.',
      };
    }

    const { data: remaining, error: verifyError } = await client
      .from(TABLE_VOCAB_CARDS)
      .select('id')
      .in('id', uniqueIds)
      .eq('user_id', resolved.userId);

    if (verifyError) {
      const isNetErr = isSupabaseNetworkError(verifyError);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to verify batch vocabulary_cards deletion:', verifyError);
      return {
        ok: false,
        syncedCount: 0,
        error: isNetErr
          ? 'Could not verify flashcard deletion in Supabase (network error). · تعذر التحقق من حذف البطاقات.'
          : verifyError.message || 'Failed to verify batch deletion in Supabase.',
      };
    }

    if (Array.isArray(remaining) && remaining.length > 0) {
      return {
        ok: false,
        syncedCount: 0,
        error:
          'Some selected flashcards could not be deleted from Supabase (permission mismatch). · تعذر حذف بعض البطاقات نهائياً من قاعدة البيانات.',
      };
    }

    return { ok: true, syncedCount: uniqueIds.length, userId: resolved.userId };
  } catch (err) {
    const isNetErr = isSupabaseNetworkError(err);
    const logFn = isNetErr ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception batch deleting vocabulary_cards:', err);
    return {
      ok: false,
      syncedCount: 0,
      error: isNetErr
        ? 'Could not reach Supabase right now (network/CORS or paused project). · تعذر الوصول إلى قاعدة البيانات لحذف البطاقات.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error deleting selected flashcards.',
    };
  }
}

// ==============================================================================
// 3. Study Notes Cloud Operations
// ==============================================================================

export async function fetchStudyNotesFromCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string
): Promise<StudyNote[] | null> {
  const client = getSupabaseClient();
  const userId = typeof user === 'string' ? user : user?.id;
  if (!client || !userId || userId === 'guest-demo') return null;

  const resolved = await resolveCloudProfileUserId(client, user, 'study_notes');
  if (!resolved.userId) return null;

  try {
    const { data, error } = await client
      .from(TABLE_STUDY_NOTES)
      .select('*')
      .eq('user_id', resolved.userId)
      .order('updated_at', { ascending: false });

    if (error) {
      const logFn = isSupabaseNetworkError(error) ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to fetch study_notes:', error);
      return null;
    }
    if (!Array.isArray(data)) return null;

    return data.map((row) => ({
      id: row.id,
      title: row.title || undefined,
      body: row.body || '',
      context: row.context || undefined,
      createdAt: Number(row.created_at) || Date.now(),
      updatedAt: Number(row.updated_at) || Date.now(),
    }));
  } catch (err) {
    const logFn = isSupabaseNetworkError(err) ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception fetching study_notes:', err);
    return null;
  }
}

export async function upsertStudyNoteToCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string,
  note: StudyNote
): Promise<StudyNoteCloudResult> {
  const client = getSupabaseClient();
  if (!client) {
    const cfg = getSupabaseConfigStatus();
    const message = cfg.error || 'Supabase is not configured.';
    console.error('[Qalam Supabase] Cannot save study note:', message);
    return { ok: false, error: message };
  }

  const cleanBody = (note.body ?? '').trim();
  if (!cleanBody) {
    const message = 'Study note content cannot be empty.';
    console.error('[Qalam Supabase] Study note validation failed:', message);
    return { ok: false, error: message };
  }

  const resolved = await resolveCloudProfileUserId(client, user, 'study_notes');
  if (!resolved.userId) {
    const message = resolved.error || 'No authenticated user found for study_notes save.';
    console.error('[Qalam Supabase] Cannot save study note:', message);
    return { ok: false, error: message };
  }

  const cleanTitle = note.title?.trim() || null;
  const now = Date.now();
  const payload = {
    id: note.id,
    user_id: resolved.userId,
    title: cleanTitle,
    body: cleanBody,
    context: note.context ?? null,
    created_at: Math.trunc(note.createdAt || now),
    updated_at: Math.trunc(note.updatedAt || now),
  };

  try {
    const { data, error } = await client
      .from(TABLE_STUDY_NOTES)
      .upsert(payload, { onConflict: 'id' })
      .select('id, user_id')
      .maybeSingle();

    if (error) {
      const isNetErr = isSupabaseNetworkError(error);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to save study note to study_notes:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
        userId: resolved.userId,
        noteId: note.id,
      });
      return {
        ok: false,
        error: isNetErr
          ? 'Could not reach Supabase right now (network/CORS or paused project). Note saved locally.'
          : error.message || 'Failed to save study note to Supabase.',
      };
    }

    return { ok: true, userId: data?.user_id || resolved.userId };
  } catch (err) {
    const isNetErr = isSupabaseNetworkError(err);
    const logFn = isNetErr ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception saving study note to study_notes:', err);
    return {
      ok: false,
      error: isNetErr
        ? 'Could not reach Supabase right now (network/CORS or paused project). Note saved locally.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error saving study note to Supabase.',
    };
  }
}

export async function upsertStudyNotesToCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string,
  notes: StudyNote[]
): Promise<boolean> {
  const client = getSupabaseClient();
  const userId = typeof user === 'string' ? user : user?.id;
  if (!client || !userId || userId === 'guest-demo' || notes.length === 0) return false;

  const validNotes = notes.filter((n) => (n.body ?? '').trim().length > 0);
  if (validNotes.length === 0) return false;

  const resolved = await resolveCloudProfileUserId(client, user, 'study_notes');
  if (!resolved.userId) {
    console.error('[Qalam Supabase] Cannot sync study_notes:', resolved.error || 'No authenticated user.');
    return false;
  }

  const rows = validNotes.map((n) => ({
    id: n.id,
    user_id: resolved.userId!,
    title: n.title?.trim() || null,
    body: n.body.trim(),
    context: n.context || null,
    created_at: Math.trunc(n.createdAt || Date.now()),
    updated_at: Math.trunc(n.updatedAt || Date.now()),
  }));

  try {
    const { error } = await client.from(TABLE_STUDY_NOTES).upsert(rows, { onConflict: 'id' });
    if (error) {
      const logFn = isSupabaseNetworkError(error) ? console.warn : console.error;
      logFn('[Qalam Supabase] Error syncing study_notes to cloud:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      return false;
    }
    return true;
  } catch (err) {
    const logFn = isSupabaseNetworkError(err) ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception syncing study_notes to cloud:', err);
    return false;
  }
}

export async function deleteStudyNoteFromCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string,
  noteId: string
): Promise<StudyNoteCloudResult> {
  const client = getSupabaseClient();
  const userId = typeof user === 'string' ? user : user?.id;
  if (!client || !userId || userId === 'guest-demo') {
    return { ok: false, error: 'Cloud deletion skipped (offline or guest mode).' };
  }

  const resolved = await resolveCloudProfileUserId(client, user, 'study_notes');
  if (!resolved.userId) {
    console.error('[Qalam Supabase] Cannot delete study note:', resolved.error || 'No authenticated user.');
    return { ok: false, error: resolved.error || 'No authenticated user found.' };
  }

  try {
    const { error } = await client
      .from(TABLE_STUDY_NOTES)
      .delete()
      .eq('id', noteId)
      .eq('user_id', resolved.userId);

    if (error) {
      const isNetErr = isSupabaseNetworkError(error);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to delete note from study_notes:', error);
      return {
        ok: false,
        error: isNetErr
          ? 'Could not reach Supabase right now (network/CORS or paused project). · تعذر الوصول إلى قاعدة البيانات لحذف الملاحظة.'
          : error.message || 'Failed to delete note from Supabase. · تعذر حذف الملاحظة من قاعدة البيانات.',
      };
    }

    const { data: remaining, error: verifyError } = await client
      .from(TABLE_STUDY_NOTES)
      .select('id')
      .eq('id', noteId)
      .eq('user_id', resolved.userId)
      .maybeSingle();

    if (verifyError) {
      const isNetErr = isSupabaseNetworkError(verifyError);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to verify study_notes deletion:', verifyError);
      return {
        ok: false,
        error: isNetErr
          ? 'Could not verify note deletion in Supabase (network error). · تعذر التحقق من حذف الملاحظة.'
          : verifyError.message || 'Failed to verify note deletion in Supabase.',
      };
    }

    if (remaining?.id) {
      return {
        ok: false,
        error:
          'Note could not be deleted from Supabase (permission mismatch). · تعذر حذف الملاحظة نهائياً من قاعدة البيانات.',
      };
    }

    return { ok: true, userId: resolved.userId };
  } catch (err) {
    const isNetErr = isSupabaseNetworkError(err);
    const logFn = isNetErr ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception deleting note from study_notes:', err);
    return {
      ok: false,
      error: isNetErr
        ? 'Could not reach Supabase right now (network/CORS or paused project). · تعذر الوصول إلى قاعدة البيانات لحذف الملاحظة.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error deleting note.',
    };
  }
}

// ==============================================================================
// 4. Learning Progress Cloud Operations
// ==============================================================================

export async function fetchUserProgressFromCloud(userId: string): Promise<UserProgressData | null> {
  const client = getSupabaseClient();
  if (!client || !userId || userId === 'guest-demo') return null;

  const authUserId = await getAuthenticatedSupabaseUserId(client);
  if (!authUserId) {
    return null;
  }

  try {
    const { data, error } = await client
      .from(TABLE_USER_PROGRESS)
      .select('*')
      .eq('user_id', authUserId)
      .maybeSingle();

    if (error || !data) return null;

    const cloudWallet =
      data.rewards_wallet && typeof data.rewards_wallet === 'object'
        ? (data.rewards_wallet as RewardsWalletState)
        : undefined;
    const columnClaimDate =
      typeof data.last_daily_claim_date === 'string' && data.last_daily_claim_date.trim()
        ? data.last_daily_claim_date.trim()
        : null;
    const columnDailyStreak =
      typeof data.daily_streak === 'number' && Number.isFinite(data.daily_streak) && data.daily_streak >= 0
        ? data.daily_streak
        : undefined;

    const mergedWallet = cloudWallet
      ? {
          ...cloudWallet,
          lastDailyClaimDate: cloudWallet.lastDailyClaimDate || columnClaimDate || undefined,
          dailyLoginStreakDays:
            cloudWallet.dailyLoginStreakDays ||
            (columnDailyStreak && columnDailyStreak > 0 ? columnDailyStreak : undefined),
        }
      : columnClaimDate || (columnDailyStreak && columnDailyStreak > 0)
        ? ({
            lastDailyClaimDate: columnClaimDate || undefined,
            dailyLoginStreakDays: columnDailyStreak || 1,
          } as Partial<RewardsWalletState> as RewardsWalletState)
        : undefined;

    return {
      selectedLevel: data.selected_level as ProficiencyLevel,
      readingHistory: Array.isArray(data.reading_history) ? data.reading_history : [],
      studyStreak: data.study_streak || { count: 0, lastActivityDate: null },
      dailyLogs: data.daily_logs || {},
      dailyWordGoal: typeof data.daily_word_goal === 'number' ? data.daily_word_goal : 5,
      readerPreferences: data.reader_preferences || undefined,
      rewardsWallet: mergedWallet,
      lastDailyClaimDate: columnClaimDate ?? cloudWallet?.lastDailyClaimDate ?? null,
      dailyStreak: columnDailyStreak ?? cloudWallet?.dailyLoginStreakDays ?? 0,
    };
  } catch (err) {
    console.warn('[Qalam Supabase] Failed to fetch user progress:', err);
    return null;
  }
}

export async function upsertUserProgressToCloud(
  userId: string,
  progress: UserProgressData
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !userId || userId === 'guest-demo') return false;

  // Fetch active Supabase Auth user before syncing; skip cloud upsert if unauthenticated
  // and strictly overwrite user_id with the real Supabase Auth UUID.
  const authUserId = await getAuthenticatedSupabaseUserId(client);
  if (!authUserId) {
    return false;
  }

  try {
    const resolvedClaimDate =
      progress.lastDailyClaimDate !== undefined
        ? progress.lastDailyClaimDate
        : progress.rewardsWallet?.lastDailyClaimDate ?? null;
    const resolvedDailyStreak =
      typeof progress.dailyStreak === 'number'
        ? progress.dailyStreak
        : progress.rewardsWallet?.dailyLoginStreakDays ?? 0;

    const baseRow = {
      user_id: authUserId,
      selected_level: progress.selectedLevel || 'beginner',
      reading_history: progress.readingHistory || [],
      study_streak: progress.studyStreak || { count: 0, lastActivityDate: null },
      daily_logs: progress.dailyLogs || {},
      daily_word_goal: progress.dailyWordGoal || 5,
      reader_preferences: progress.readerPreferences || null,
      updated_at: new Date().toISOString(),
    };
    const rowWithWallet = progress.rewardsWallet
      ? { ...baseRow, rewards_wallet: progress.rewardsWallet }
      : baseRow;
    const fullRow = {
      ...rowWithWallet,
      last_daily_claim_date: resolvedClaimDate,
      daily_streak: resolvedDailyStreak,
    };

    let { error } = await client
      .from(TABLE_USER_PROGRESS)
      .upsert(fullRow, { onConflict: 'user_id' });

    // Graceful fallback if DB has not yet run ALTER TABLE for last_daily_claim_date / daily_streak
    if (
      error &&
      (error.code === 'PGRST204' ||
        error.code === '42703' ||
        (error.message || '').toLowerCase().includes('last_daily_claim_date') ||
        (error.message || '').toLowerCase().includes('daily_streak'))
    ) {
      ({ error } = await client
        .from(TABLE_USER_PROGRESS)
        .upsert(rowWithWallet, { onConflict: 'user_id' }));
    }

    if (
      error &&
      progress.rewardsWallet &&
      (error.code === 'PGRST204' ||
        error.code === '42703' ||
        (error.message || '').toLowerCase().includes('rewards_wallet'))
    ) {
      ({ error } = await client
        .from(TABLE_USER_PROGRESS)
        .upsert(baseRow, { onConflict: 'user_id' }));
    }

    if (error) {
      if (error.code === '23503' || error.message?.includes('user_progress_user_id_fkey')) {
        return false;
      }
      console.warn('[Qalam Supabase] Error saving user progress to cloud:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn('[Qalam Supabase] Exception saving user progress to cloud:', err);
    return false;
  }
}

// ==============================================================================
// 5. Lessons & Daily Curriculum Cloud Operations
// ==============================================================================

const LESSON_SELECT_COLUMNS = 'id, title, content, level, is_public, status, author_id, created_at';

export interface LessonCloudSaveResult {
  ok: boolean;
  lesson?: Lesson;
  userId?: string;
  error?: string;
}

export interface LessonCloudFetchResult {
  ok: boolean;
  lessons: Lesson[];
  resolvedUserId?: string | null;
  error?: string;
}

export function isPrivilegedLessonRole(role?: UserRole | string | null): boolean {
  return role === 'admin' || role === 'moderator';
}

export function resolveLessonPublicFlag(
  authorRole?: UserRole | string | null,
  status: LessonStatus = 'published',
  explicitIsPublic?: boolean
): boolean {
  if (status === 'draft') {
    return false;
  }
  if (isPrivilegedLessonRole(authorRole)) {
    return typeof explicitIsPublic === 'boolean' ? explicitIsPublic : true;
  }
  if (authorRole === 'student') {
    return false;
  }
  return Boolean(explicitIsPublic);
}

export function canUserViewPublishedLesson(
  lesson: Lesson,
  user: AuthUser | null,
  resolvedCloudUserId?: string | null
): boolean {
  if (lesson.status === 'draft') {
    return false;
  }
  if (!lesson.isCustom) {
    return true;
  }
  if (lesson.isPublic === true || isPrivilegedLessonRole(lesson.authorRole)) {
    return true;
  }
  if (user && !user.isGuest && lesson.authorId) {
    if (lesson.authorId === user.id) return true;
    if (resolvedCloudUserId && lesson.authorId === resolvedCloudUserId) return true;
  }
  return false;
}

export function canUserDeleteLesson(
  lesson: Lesson,
  user: AuthUser | null,
  resolvedCloudUserId?: string | null
): boolean {
  if (!lesson.isCustom || !user || user.isGuest) return false;
  if (user.role === 'admin' || user.role === 'moderator') return true;
  if (!lesson.authorId) return false;
  return (
    lesson.authorId === user.id ||
    Boolean(resolvedCloudUserId && lesson.authorId === resolvedCloudUserId)
  );
}

export function canUserEditLesson(
  _lesson: Lesson,
  user: AuthUser | null | undefined
): boolean {
  if (!user || user.isGuest) return false;
  const effectiveRole = resolveAccountRole(user.email || '', user.role);
  return isPrivilegedLessonRole(effectiveRole);
}

function serializeLessonTitle(lesson: Lesson): string {
  const titleAr = (lesson.titleAr || '').trim();
  const titleEn = (lesson.titleEn || '').trim();
  if (titleAr && titleEn && titleAr !== titleEn) {
    return `${titleAr} | ${titleEn}`;
  }
  return titleAr || titleEn || 'Untitled Lesson';
}

function parseLessonTitle(rawTitle: string): { titleAr: string; titleEn: string } {
  const cleaned = rawTitle.trim();
  if (!cleaned) {
    return { titleAr: 'درس عربي', titleEn: 'Arabic Lesson' };
  }
  const sepIndex = cleaned.indexOf(' | ');
  if (sepIndex !== -1) {
    const left = cleaned.slice(0, sepIndex).trim();
    const right = cleaned.slice(sepIndex + 3).trim();
    return {
      titleAr: left || right || cleaned,
      titleEn: right || left || cleaned,
    };
  }
  return {
    titleAr: cleaned,
    titleEn: cleaned,
  };
}

function serializeLessonContent(lesson: Lesson): string {
  const isVideo =
    lesson.contentType === 'video' ||
    Boolean(lesson.youtubeUrl) ||
    Boolean(lesson.transcriptSegments && lesson.transcriptSegments.length > 0);
  const hasCurriculumMeta = Boolean(
    lesson.isDailyCurriculum || lesson.curriculumDate || lesson.topicKey
  );
  const hasRichMeta = Boolean(
    (lesson.description && lesson.description.trim()) ||
      lesson.sourceLessonId ||
      lesson.authorName
  );

  if (isVideo || hasCurriculumMeta || hasRichMeta) {
    return JSON.stringify({
      __qalam_v1: true,
      contentType: isVideo ? 'video' : 'text',
      textAr: lesson.textAr || '',
      youtubeUrl: isVideo ? lesson.youtubeUrl || undefined : undefined,
      videoDurationSeconds: isVideo ? lesson.videoDurationSeconds : undefined,
      transcriptSegments:
        isVideo && Array.isArray(lesson.transcriptSegments)
          ? lesson.transcriptSegments
          : undefined,
      description: lesson.description?.trim() || undefined,
      sourceLessonId: lesson.sourceLessonId || undefined,
      isDailyCurriculum: lesson.isDailyCurriculum || undefined,
      curriculumDate: lesson.curriculumDate || undefined,
      topicKey: lesson.topicKey || undefined,
      authorName: lesson.authorName || undefined,
    });
  }
  return lesson.textAr || '';
}

function estimateReadingMinutes(text: string): number {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.ceil((words || 30) / 35));
}

function parseLessonContent(
  rawContent: string,
  level: ProficiencyLevel
): {
  contentType: 'text' | 'video';
  textAr: string;
  youtubeUrl?: string;
  videoDurationSeconds?: number;
  transcriptSegments?: Lesson['transcriptSegments'];
  description: string;
  sourceLessonId?: string;
  readingTimeMinutes: number;
  isDailyCurriculum?: boolean;
  curriculumDate?: string;
  topicKey?: string;
  authorName?: string;
} {
  const trimmed = rawContent.trim();
  if (trimmed.startsWith('{"__qalam_v1":')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        __qalam_v1?: boolean;
        contentType?: string;
        textAr?: string;
        youtubeUrl?: string;
        videoDurationSeconds?: number;
        transcriptSegments?: Lesson['transcriptSegments'];
        description?: string;
        sourceLessonId?: string;
        isDailyCurriculum?: boolean;
        curriculumDate?: string;
        topicKey?: string;
        authorName?: string;
      };
      if (parsed && parsed.__qalam_v1) {
        const textAr = typeof parsed.textAr === 'string' ? parsed.textAr : '';
        const contentType = parsed.contentType === 'video' ? 'video' : 'text';
        return {
          contentType,
          textAr,
          youtubeUrl: typeof parsed.youtubeUrl === 'string' ? parsed.youtubeUrl : undefined,
          videoDurationSeconds:
            typeof parsed.videoDurationSeconds === 'number'
              ? parsed.videoDurationSeconds
              : undefined,
          transcriptSegments: Array.isArray(parsed.transcriptSegments)
            ? parsed.transcriptSegments
            : undefined,
          description:
            typeof parsed.description === 'string' && parsed.description.trim()
              ? parsed.description.trim()
              : contentType === 'video'
                ? 'YouTube video lesson with Arabic transcript.'
                : `Curated ${level} Arabic reading passage with interactive word lookup.`,
          sourceLessonId:
            typeof parsed.sourceLessonId === 'string' && parsed.sourceLessonId.trim()
              ? parsed.sourceLessonId.trim()
              : undefined,
          readingTimeMinutes: estimateReadingMinutes(textAr),
          isDailyCurriculum: Boolean(parsed.isDailyCurriculum),
          curriculumDate:
            typeof parsed.curriculumDate === 'string' && parsed.curriculumDate.trim()
              ? parsed.curriculumDate.trim()
              : undefined,
          topicKey:
            typeof parsed.topicKey === 'string' && parsed.topicKey.trim()
              ? parsed.topicKey.trim()
              : undefined,
          authorName:
            typeof parsed.authorName === 'string' && parsed.authorName.trim()
              ? parsed.authorName.trim()
              : undefined,
        };
      }
    } catch {
      // Fall back to plain text if JSON parsing fails
    }
  }

  return {
    contentType: 'text',
    textAr: rawContent,
    description: `Curated ${level} Arabic reading passage with interactive word lookup.`,
    readingTimeMinutes: estimateReadingMinutes(rawContent),
  };
}

function parseCreatedAtMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const asNumber = Number(raw);
    if (Number.isFinite(asNumber) && asNumber > 0) {
      return asNumber;
    }
    const parsedMs = Date.parse(raw);
    if (Number.isFinite(parsedMs)) {
      return parsedMs;
    }
  }
  return Date.now();
}

function mapCloudRowToLesson(row: Record<string, unknown>): Lesson {
  const id = String(row.id || '');
  const level: ProficiencyLevel =
    row.level === 'intermediate' || row.level === 'advanced' ? row.level : 'beginner';
  const status: LessonStatus = row.status === 'draft' ? 'draft' : 'published';
  const isPublic = status === 'draft' ? false : Boolean(row.is_public);
  const authorId =
    typeof row.author_id === 'string' && row.author_id.trim() ? row.author_id.trim() : undefined;
  const authorRole: UserRole = isPublic ? 'admin' : 'student';

  const { titleAr, titleEn } = parseLessonTitle(String(row.title || ''));
  const parsedContent = parseLessonContent(String(row.content || ''), level);
  const dailyMatch = id.match(/^daily-(\d{4}-\d{2}-\d{2})-/);
  const isDailyCurriculum = Boolean(parsedContent.isDailyCurriculum || dailyMatch);
  const curriculumDate = parsedContent.curriculumDate || (dailyMatch ? dailyMatch[1] : undefined);

  return {
    id,
    sourceLessonId: parsedContent.sourceLessonId,
    titleEn,
    titleAr,
    level,
    description: parsedContent.description,
    contentType: parsedContent.contentType,
    youtubeUrl: parsedContent.youtubeUrl,
    videoDurationSeconds: parsedContent.videoDurationSeconds,
    transcriptSegments: parsedContent.transcriptSegments,
    readingTimeMinutes: parsedContent.readingTimeMinutes,
    textAr: parsedContent.textAr,
    isCustom: true,
    authorName:
      parsedContent.authorName ||
      (isDailyCurriculum ? 'Qalam Curriculum Agent' : isPublic ? 'Instructor' : 'Learner'),
    authorId,
    authorRole,
    isPublic,
    status,
    isDailyCurriculum,
    curriculumDate,
    topicKey: parsedContent.topicKey,
    createdAt: parseCreatedAtMs(row.created_at),
  };
}

export async function fetchLessonsFromCloudDetailed(
  activeUser?: AuthUser | null
): Promise<LessonCloudFetchResult> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, lessons: [], error: 'Supabase is not configured.' };
  }

  let resolvedUserId: string | null = null;
  if (activeUser && !activeUser.isGuest) {
    const resolved = await resolveCloudProfileUserId(client, activeUser, 'lessons_fetch');
    resolvedUserId = resolved.userId;
  }

  try {
    let query = client
      .from(TABLE_LESSONS)
      .select(LESSON_SELECT_COLUMNS)
      .order('created_at', { ascending: false });

    const isPrivileged = Boolean(
      activeUser && !activeUser.isGuest && isPrivilegedLessonRole(activeUser.role)
    );

    if (!activeUser || activeUser.isGuest) {
      query = query.eq('is_public', true).eq('status', 'published');
    } else if (!isPrivileged) {
      const ownerIds = Array.from(
        new Set(
          [activeUser.id, resolvedUserId].filter(
            (v): v is string => Boolean(v && v !== 'guest-demo')
          )
        )
      );
      if (ownerIds.length > 0) {
        const ownerFilters = ownerIds.map((uid) => `author_id.eq.${uid}`).join(',');
        query = query.or(`and(is_public.eq.true,status.eq.published),${ownerFilters}`);
      } else {
        query = query.eq('is_public', true).eq('status', 'published');
      }
    }

    const { data, error } = await query;

    if (error) {
      const logFn = isSupabaseNetworkError(error) ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to fetch lessons from lessons table:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
      });
      return {
        ok: false,
        lessons: [],
        resolvedUserId,
        error: isSupabaseNetworkError(error)
          ? 'Could not reach Supabase right now (network error). Using local lessons.'
          : error.message || 'Failed to load lessons from Supabase.',
      };
    }

    if (!Array.isArray(data)) {
      return { ok: true, lessons: [], resolvedUserId };
    }

    const mapped = data.map((row) => mapCloudRowToLesson(row as Record<string, unknown>));
    return { ok: true, lessons: mapped, resolvedUserId };
  } catch (err) {
    const logFn = isSupabaseNetworkError(err) ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception fetching lessons from lessons table:', err);
    return {
      ok: false,
      lessons: [],
      resolvedUserId,
      error: isSupabaseNetworkError(err)
        ? 'Could not reach Supabase right now (network error). Using local lessons.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error fetching lessons.',
    };
  }
}

export async function fetchLessonsFromCloud(
  activeUser?: AuthUser | null
): Promise<Lesson[] | null> {
  const result = await fetchLessonsFromCloudDetailed(activeUser);
  if (!result.ok) return null;
  return result.lessons;
}

export async function upsertLessonsBatchToCloud(
  user: CloudUserRef,
  lessons: Lesson[]
): Promise<{ ok: boolean; syncedCount: number; lessons?: Lesson[]; userId?: string; error?: string }> {
  const client = getSupabaseClient();
  if (!client) {
    const cfg = getSupabaseConfigStatus();
    const message = cfg.error || 'Supabase is not configured.';
    console.error('[Qalam Supabase] Cannot save lessons:', message);
    return { ok: false, syncedCount: 0, error: message };
  }
  if (lessons.length === 0) {
    return { ok: true, syncedCount: 0, lessons: [] };
  }

  let resolvedUserId: string | null = null;
  if (user && (typeof user === 'string' || !user.isGuest)) {
    const resolved = await resolveCloudProfileUserId(client, user, 'lessons');
    resolvedUserId = resolved.userId;
  }

  const activeUserRole: UserRole | undefined =
    typeof user === 'object' && user && !user.isGuest ? user.role : undefined;

  const buildRows = (
    useNumericCreatedAt: boolean,
    forceUuidIds: boolean,
    overrideAuthorId?: string | null
  ) =>
    lessons.map((lesson) => {
      const status: LessonStatus = lesson.status === 'draft' ? 'draft' : 'published';
      const effectiveRole: UserRole =
        activeUserRole ??
        lesson.authorRole ??
        (lesson.isDailyCurriculum ? 'admin' : 'student');
      const isPublic = resolveLessonPublicFlag(effectiveRole, status, lesson.isPublic);

      const explicitOwner =
        lesson.authorId &&
        lesson.authorId !== 'guest-demo' &&
        lesson.authorId !== 'system-curriculum-agent' &&
        isValidUuid(lesson.authorId)
          ? lesson.authorId
          : null;

      // Always prefer explicit override, otherwise preserve valid existing UUID owner or use resolved Supabase Auth/Profile ID
      const authorId =
        overrideAuthorId !== undefined
          ? overrideAuthorId
          : explicitOwner || resolvedUserId || null;
      const createdAtMs = Math.trunc(lesson.createdAt || Date.now());
      const rowId =
        forceUuidIds || !isValidUuid(lesson.id)
          ? isValidUuid(lesson.id)
            ? lesson.id.trim()
            : toDeterministicUuid(lesson.id)
          : lesson.id.trim();

      return {
        id: rowId,
        title: serializeLessonTitle(lesson),
        content: serializeLessonContent(lesson),
        level: lesson.level,
        is_public: isPublic,
        status,
        author_id: authorId,
        created_at: useNumericCreatedAt ? createdAtMs : new Date(createdAtMs).toISOString(),
      };
    });

  const attemptUpsert = async (
    useNumericCreatedAt: boolean,
    forceUuidIds: boolean,
    overrideAuthorId?: string | null
  ) => {
    const rows = buildRows(useNumericCreatedAt, forceUuidIds, overrideAuthorId);
    return client
      .from(TABLE_LESSONS)
      .upsert(rows, { onConflict: 'id' })
      .select(LESSON_SELECT_COLUMNS);
  };

  try {
    let useNumericCreatedAt = false;
    let forceUuidIds = lessons.some((lesson) => !isValidUuid(lesson.id));
    let { data, error } = await attemptUpsert(useNumericCreatedAt, forceUuidIds);

    // Retry transparently if Supabase table uses BIGINT created_at and/or UUID id
    for (let attempt = 0; attempt < 2 && error && error.code === '22P02'; attempt++) {
      const msg = (error.message || '').toLowerCase();
      let retried = false;
      if (!useNumericCreatedAt && (msg.includes('bigint') || msg.includes('integer'))) {
        useNumericCreatedAt = true;
        retried = true;
      }
      if (!forceUuidIds && msg.includes('uuid')) {
        forceUuidIds = true;
        retried = true;
      }
      if (!retried) break;
      ({ data, error } = await attemptUpsert(useNumericCreatedAt, forceUuidIds));
    }

    // Retry with author_id = null if profiles FK constraint (23503) rejects an uncreated profile ID
    if (error && error.code === '23503') {
      ({ data, error } = await attemptUpsert(useNumericCreatedAt, forceUuidIds, null));
    }

    // Fallback when RLS (42501) or browser network/CORS blocks direct write: try server service-role proxy, then anonymous Supabase Auth
    if (error && (error.code === '42501' || isSupabaseNetworkError(error))) {
      try {
        const proxyRows = buildRows(useNumericCreatedAt, forceUuidIds);
        const proxyResp = await fetch('/api/lessons/cloud-upsert', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rows: proxyRows }),
        });
        if (proxyResp.ok) {
          const proxyJson = (await proxyResp.json().catch(() => null)) as {
            ok?: boolean;
            data?: Array<Record<string, unknown>>;
          } | null;
          if (proxyJson?.ok) {
            const savedLessons = Array.isArray(proxyJson.data)
              ? proxyJson.data.map((row) => mapCloudRowToLesson(row))
              : undefined;
            return {
              ok: true,
              syncedCount: savedLessons?.length ?? lessons.length,
              lessons: savedLessons,
              userId: resolvedUserId || undefined,
            };
          }
        }
      } catch {
        // Server proxy unavailable or unconfigured; continue to auth fallback
      }

      if (error.code === '42501') {
        try {
          const {
            data: { session },
          } = await client.auth.getSession();
          if (!session) {
            const { data: anonData, error: anonError } = await client.auth.signInAnonymously();
            if (!anonError && anonData?.user?.id) {
              ({ data, error } = await attemptUpsert(useNumericCreatedAt, forceUuidIds));
              if (error && (error.code === '42501' || error.code === '23503')) {
                ({ data, error } = await attemptUpsert(
                  useNumericCreatedAt,
                  forceUuidIds,
                  anonData.user.id
                ));
              }
            }
          }
        } catch {
          // Anonymous auth not enabled on Supabase project
        }
      }
    }

    if (error) {
      const isRlsBlocked = error.code === '42501';
      const isNetErr = isSupabaseNetworkError(error);
      const friendlyError = isRlsBlocked
        ? 'Supabase RLS policy blocked writing to "lessons" (code 42501). Run the lessons RLS SQL policy in Supabase SQL Editor (Admin → Diagnostics → Supabase SQL Schema → Copy lessons RLS Fix).'
        : isNetErr
          ? 'Could not reach Supabase right now (network/CORS or paused project). Lessons are kept locally.'
          : error.message || 'Failed to save lesson to Supabase.';

      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to save lesson(s) to lessons table:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
        authorId: resolvedUserId,
        lessonIds: lessons.map((l) => l.id),
      });
      return {
        ok: false,
        syncedCount: 0,
        userId: resolvedUserId || undefined,
        error: friendlyError,
      };
    }

    const savedLessons = Array.isArray(data)
      ? data.map((row) => mapCloudRowToLesson(row as Record<string, unknown>))
      : undefined;

    return {
      ok: true,
      syncedCount: savedLessons?.length ?? lessons.length,
      lessons: savedLessons,
      userId: resolvedUserId || undefined,
    };
  } catch (err) {
    const isNetErr = isSupabaseNetworkError(err);
    const logFn = isNetErr ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception saving lesson(s) to lessons table:', err);
    return {
      ok: false,
      syncedCount: 0,
      userId: resolvedUserId || undefined,
      error: isNetErr
        ? 'Could not reach Supabase right now (network/CORS or paused project). Lessons are kept locally.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error saving lessons to Supabase.',
    };
  }
}

export async function upsertLessonToCloudWithResult(
  user: CloudUserRef,
  lesson: Lesson
): Promise<LessonCloudSaveResult> {
  const res = await upsertLessonsBatchToCloud(user, [lesson]);
  return {
    ok: res.ok,
    lesson: res.lessons?.[0],
    userId: res.userId,
    error: res.error,
  };
}

export async function upsertLessonToCloud(
  user: CloudUserRef,
  lesson: Lesson
): Promise<boolean> {
  const res = await upsertLessonsBatchToCloud(user, [lesson]);
  return res.ok;
}

export interface LessonCloudDeleteResult {
  ok: boolean;
  skippedNonUuid?: boolean;
  deletedFromCloud?: boolean;
  error?: string;
}

async function deleteLessonByValidUuid(
  client: SupabaseClient,
  validUuid: string
): Promise<{ deletedCount: number; error: { code?: string; message?: string; details?: string; hint?: string } | null; viaProxy?: boolean }> {
  let { data, error } = await client
    .from(TABLE_LESSONS)
    .delete()
    .eq('id', validUuid)
    .select('id');

  if (error && (error.code === '42501' || isSupabaseNetworkError(error))) {
    try {
      const proxyResp = await fetch('/api/lessons/cloud-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lessonId: validUuid }),
      });
      if (proxyResp.ok) {
        const proxyJson = (await proxyResp.json().catch(() => null)) as {
          ok?: boolean;
          deletedCount?: number;
        } | null;
        if (proxyJson?.ok) {
          return {
            deletedCount: typeof proxyJson.deletedCount === 'number' ? proxyJson.deletedCount : 1,
            error: null,
            viaProxy: true,
          };
        }
      }
    } catch {
      // Continue to anonymous auth check
    }

    if (error.code === '42501') {
      try {
        const {
          data: { session },
        } = await client.auth.getSession();
        if (!session) {
          const { data: anonData, error: anonError } = await client.auth.signInAnonymously();
          if (!anonError && anonData?.user?.id) {
            ({ data, error } = await client
              .from(TABLE_LESSONS)
              .delete()
              .eq('id', validUuid)
              .select('id'));
          }
        }
      } catch {
        // Ignore
      }
    }
  }

  return {
    deletedCount: Array.isArray(data) ? data.length : 0,
    error,
  };
}

export async function deleteLessonFromCloudWithResult(
  lessonId: string
): Promise<LessonCloudDeleteResult> {
  const trimmedId = typeof lessonId === 'string' ? lessonId.trim() : '';
  const client = getSupabaseClient();
  if (!client || !trimmedId) {
    return { ok: false, error: 'Supabase is not configured.' };
  }

  try {
    // Validate UUID before ever querying `.eq('id', ...)` on `lessons` (prevents 22P02 on slug IDs).
    // `lessons` schema has no `slug` or `external_id` column, so for non-UUID legacy slug IDs we only
    // check whether a deterministic UUID row was previously synced under `toDeterministicUuid(trimmedId)`.
    if (!isValidUuid(trimmedId)) {
      const deterministicUuid = toDeterministicUuid(trimmedId);
      const { data: existingRow, error: lookupError } = await client
        .from(TABLE_LESSONS)
        .select('id')
        .eq('id', deterministicUuid)
        .maybeSingle();

      if (!lookupError && !existingRow?.id) {
        return { ok: true, skippedNonUuid: true, deletedFromCloud: false };
      }

      const { deletedCount, error } = await deleteLessonByValidUuid(client, deterministicUuid);
      if (error) {
        const isNetErr = isSupabaseNetworkError(error);
        const logFn = isNetErr ? console.warn : console.error;
        logFn('[Qalam Supabase] Failed to delete deterministic UUID lesson row:', {
          code: error.code,
          message: error.message,
          details: error.details,
          hint: error.hint,
          lessonId: trimmedId,
          deterministicUuid,
        });
        return {
          ok: false,
          error:
            error.code === '42501'
              ? 'Supabase RLS policy blocked deleting from "lessons" (42501). Run the lessons RLS SQL policy in Admin → Diagnostics → Supabase SQL Schema.'
              : isNetErr
                ? 'Could not reach Supabase right now (network/CORS or paused project). Lesson removed locally.'
                : error.message || 'Failed to delete lesson from Supabase.',
        };
      }

      if (deletedCount > 0) {
        return { ok: true, deletedFromCloud: true };
      }

      return { ok: true, skippedNonUuid: true, deletedFromCloud: false };
    }

    const { deletedCount, error } = await deleteLessonByValidUuid(client, trimmedId);
    if (error) {
      const isNetErr = isSupabaseNetworkError(error);
      const logFn = isNetErr ? console.warn : console.error;
      logFn('[Qalam Supabase] Failed to delete lesson from lessons table:', {
        code: error.code,
        message: error.message,
        details: error.details,
        hint: error.hint,
        lessonId: trimmedId,
      });
      return {
        ok: false,
        error:
          error.code === '42501'
            ? 'Supabase RLS policy blocked deleting from "lessons" (42501). Run the lessons RLS SQL policy in Admin → Diagnostics → Supabase SQL Schema.'
            : isNetErr
              ? 'Could not reach Supabase right now (network/CORS or paused project). Lesson removed locally.'
              : error.message || 'Failed to delete lesson from Supabase.',
      };
    }

    return { ok: true, deletedFromCloud: deletedCount > 0 };
  } catch (err) {
    const isNetErr = isSupabaseNetworkError(err);
    const logFn = isNetErr ? console.warn : console.error;
    logFn('[Qalam Supabase] Exception deleting lesson from lessons table:', err);
    return {
      ok: false,
      error: isNetErr
        ? 'Could not reach Supabase right now (network/CORS or paused project). Lesson removed locally.'
        : err instanceof Error
          ? err.message
          : 'Unexpected error deleting lesson.',
    };
  }
}

export async function deleteLessonFromCloud(lessonId: string): Promise<boolean> {
  const res = await deleteLessonFromCloudWithResult(lessonId);
  return res.ok;
}

// ==============================================================================
// 6. Admin Spendable Point Grants & Recipient Wallet Sync
// ==============================================================================

export async function fetchAdminUserSpendableBalancesFromCloud(): Promise<{
  balancesByUserId: Record<string, number>;
  unclaimedByEmail: Record<string, number>;
} | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const {
      data: { session },
    } = await client.auth.getSession();

    if (session?.access_token) {
      try {
        const resp = await fetch('/api/admin/user-balances', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          notConfigured?: boolean;
          balancesByUserId?: Record<string, number>;
          unclaimedByEmail?: Record<string, number>;
        } | null;
        if (resp.ok && json?.ok) {
          return {
            balancesByUserId: json.balancesByUserId || {},
            unclaimedByEmail: json.unclaimedByEmail || {},
          };
        }
        if (resp.status === 401 || resp.status === 403) {
          return null;
        }
      } catch {
        // Fall through to direct Supabase RLS read
      }
    }

    const balancesByUserId: Record<string, number> = {};
    const claimedIdsByUserId = new Map<string, Set<string>>();

    const { data: progressRows } = await client
      .from(TABLE_USER_PROGRESS)
      .select('user_id, rewards_wallet');

    if (Array.isArray(progressRows)) {
      for (const row of progressRows) {
        const uid = String(row.user_id || '').trim();
        if (!uid) continue;
        const wallet = row.rewards_wallet as {
          balance?: number;
          claimedAdminGrantIds?: string[];
        } | null;
        const bal = Number(wallet?.balance ?? 0);
        balancesByUserId[uid] = Number.isFinite(bal) ? Math.max(0, Math.floor(bal)) : 0;
        if (Array.isArray(wallet?.claimedAdminGrantIds)) {
          claimedIdsByUserId.set(uid, new Set(wallet.claimedAdminGrantIds.map(String)));
        }
      }
    }

    const { data: grantRows } = await client
      .from(TABLE_ADMIN_POINT_GRANTS)
      .select('id, target_user_id, target_email, points, claimed_at')
      .is('claimed_at', null);

    const unclaimedByEmail: Record<string, number> = {};
    if (Array.isArray(grantRows)) {
      for (const g of grantRows) {
        const gid = String(g.id || '').trim();
        const uid = String(g.target_user_id || '').trim();
        const email = String(g.target_email || '').trim().toLowerCase();
        const pts = Math.max(0, Math.floor(Number(g.points) || 0));
        if (pts <= 0) continue;
        if (uid && claimedIdsByUserId.get(uid)?.has(gid)) continue;
        if (uid) balancesByUserId[uid] = (balancesByUserId[uid] ?? 0) + pts;
        if (email) unclaimedByEmail[email] = (unclaimedByEmail[email] ?? 0) + pts;
      }
    }

    return { balancesByUserId, unclaimedByEmail };
  } catch (err) {
    console.warn('[Qalam Supabase] Failed to fetch user spendable balances:', err);
    return null;
  }
}

export async function grantAdminSpendablePointsInCloudWithResult(params: {
  actorUserId?: string;
  actorEmail: string;
  targetUserId: string;
  targetEmail: string;
  points: number;
  reason?: string;
}): Promise<{
  ok: boolean;
  grant?: AdminPointGrantRecord;
  spendableBalance?: number;
  notConfigured?: boolean;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, notConfigured: true, error: 'Supabase is not configured.' };
  }

  const parsedPoints = Math.floor(Number(params.points));
  if (!Number.isInteger(parsedPoints) || parsedPoints < 1 || parsedPoints > 10000) {
    return { ok: false, error: 'Points must be a positive integer between 1 and 10,000.' };
  }

  const cleanTargetId = (params.targetUserId || '').trim();
  const cleanTargetEmail = (params.targetEmail || '').trim().toLowerCase();
  const cleanReason = (params.reason || '').trim().slice(0, 160) || undefined;

  try {
    const {
      data: { session },
    } = await client.auth.getSession();

    if (session?.access_token) {
      const resp = await fetch('/api/admin/grant-points', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          targetUserId: cleanTargetId,
          targetEmail: cleanTargetEmail,
          points: parsedPoints,
          reason: cleanReason,
        }),
      });
      const json = (await resp.json().catch(() => null)) as {
        ok?: boolean;
        notConfigured?: boolean;
        error?: string;
        grant?: AdminPointGrantRecord;
        spendableBalance?: number;
      } | null;

      if (resp.ok && json?.ok && json.grant) {
        return {
          ok: true,
          grant: json.grant,
          spendableBalance: json.spendableBalance,
        };
      }
      if (
        !json?.notConfigured &&
        (resp.status === 401 || resp.status === 403 || resp.status === 400 || resp.status === 404)
      ) {
        return { ok: false, error: json?.error || `Request rejected (${resp.status}).` };
      }
      if (json?.error && !json.notConfigured && resp.status !== 501) {
        return { ok: false, error: json.error };
      }
    }

    // Fallback via authenticated RLS-protected Supabase insert (only succeeds if is_admin_user() is true)
    const now = Date.now();
    const nowIso = toSafeIsoTimestamp(now);
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const rawActorId = (params.actorUserId || session?.user?.id || '').trim();
    const sessionUserId = (session?.user?.id || '').trim();
    const grantedById = uuidRegex.test(rawActorId)
      ? rawActorId
      : uuidRegex.test(sessionUserId)
        ? sessionUserId
        : rawActorId || null;

    // Never pass non-UUID strings like "grant_..." to id; let Postgres default (gen_random_uuid()) generate it.
    const basePayload = {
      target_user_id: cleanTargetId,
      target_email: cleanTargetEmail,
      granted_by_id: grantedById,
      granted_by_email: (session?.user?.email || params.actorEmail || '').trim().toLowerCase(),
      points: parsedPoints,
      reason: cleanReason ?? null,
      balance_type: 'spendable',
      claimed_at: null,
      created_at: nowIso,
    };

    let insertRes = await client
      .from(TABLE_ADMIN_POINT_GRANTS)
      .insert(basePayload)
      .select('id, created_at')
      .single();

    // Only supply an explicit UUID if the table column is NOT NULL without a default (code 23502)
    if (insertRes.error?.code === '23502' && /"id"|\bid\b/i.test(insertRes.error.message || '')) {
      const explicitUuid =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : undefined;
      if (explicitUuid) {
        insertRes = await client
          .from(TABLE_ADMIN_POINT_GRANTS)
          .insert({
            id: explicitUuid,
            ...basePayload,
          })
          .select('id, created_at')
          .single();
      }
    }

    if (insertRes.error) {
      return {
        ok: false,
        error:
          insertRes.error.code === '42P01'
            ? 'جدول منح النقاط (admin_point_grants) غير مضاف بعد في قاعدة البيانات. نفّذ ملف Supabase SQL Schema المحدّث.'
            : insertRes.error.message || 'Failed to grant spendable points.',
      };
    }

    const persistedId =
      insertRes.data?.id != null && String(insertRes.data.id).trim()
        ? String(insertRes.data.id).trim()
        : typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${now}`;
    const persistedCreatedAt = parseCloudTimestampMs(insertRes.data?.created_at) ?? now;

    return {
      ok: true,
      grant: {
        id: persistedId,
        targetUserId: cleanTargetId,
        targetEmail: cleanTargetEmail,
        grantedById: grantedById ?? undefined,
        grantedByEmail: (session?.user?.email || params.actorEmail || '').trim().toLowerCase(),
        points: parsedPoints,
        reason: cleanReason,
        balanceType: 'spendable',
        claimedAt: null,
        createdAt: persistedCreatedAt,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to grant spendable points.',
    };
  }
}

export async function fetchPendingAdminPointGrantsFromCloud(
  user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string
): Promise<AdminPointGrantRecord[]> {
  const client = getSupabaseClient();
  const userId = typeof user === 'string' ? user : user?.id;
  if (!client || !userId || userId === 'guest-demo') return [];

  try {
    const {
      data: { session },
    } = await client.auth.getSession();

    if (session?.access_token) {
      try {
        const resp = await fetch('/api/wallet/pending-grants', {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        });
        const json = (await resp.json().catch(() => null)) as {
          ok?: boolean;
          notConfigured?: boolean;
          grants?: AdminPointGrantRecord[];
        } | null;
        if (resp.ok && json?.ok && Array.isArray(json.grants)) {
          return json.grants;
        }
      } catch {
        // Fallback to direct RLS select
      }
    }

    const resolved = await resolveCloudProfileUserId(client, user, 'admin_point_grants');
    const lookupId = resolved.userId || userId;
    const { data, error } = await client
      .from(TABLE_ADMIN_POINT_GRANTS)
      .select(
        'id, target_user_id, target_email, granted_by_id, granted_by_email, points, reason, balance_type, claimed_at, created_at'
      )
      .eq('target_user_id', lookupId)
      .is('claimed_at', null)
      .order('created_at', { ascending: true });

    if (error || !Array.isArray(data)) return [];

    return data.map((row) => ({
      id: String(row.id || ''),
      targetUserId: String(row.target_user_id || ''),
      targetEmail: String(row.target_email || ''),
      grantedById: row.granted_by_id ? String(row.granted_by_id) : undefined,
      grantedByEmail: String(row.granted_by_email || ''),
      points: Math.max(0, Math.floor(Number(row.points) || 0)),
      reason: typeof row.reason === 'string' && row.reason.trim() ? row.reason.trim() : undefined,
      balanceType: 'spendable' as const,
      claimedAt: parseCloudTimestampMs(row.claimed_at),
      createdAt: parseCloudTimestampMs(row.created_at) ?? Date.now(),
    }));
  } catch {
    return [];
  }
}

export async function markAdminPointGrantsClaimedInCloud(
  _user: Pick<AuthUser, 'id' | 'name' | 'email' | 'role' | 'isGuest'> | string,
  grantIds: string[]
): Promise<boolean> {
  const uniqueIds = Array.from(new Set(grantIds.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return true;
  // Claimed grant IDs are persisted in user_progress.rewards_wallet.claimedAdminGrantIds.
  // Never send UPDATE to public.admin_point_grants so trg_protect_admin_point_grants_immutable is respected.
  return true;
}
