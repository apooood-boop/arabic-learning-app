import {
  AdminManagedAccount,
  AdminPointGrantRecord,
  AuthUser,
  RewardsWalletState,
  UserRole,
} from '../types/arabic';
import type { User as SupabaseAuthUser } from '@supabase/supabase-js';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';
import {
  deleteProfileFromCloud,
  fetchAdminUserSpendableBalancesFromCloud,
  fetchAllProfilesFromCloud,
  fetchProfileFromCloud,
  fetchProfileFromCloudByEmail,
  grantAdminSpendablePointsInCloudWithResult,
  syncRegisterProfileToCloud,
  updatePasswordInCloud,
  updateProfileRoleInCloud,
  updateProfileRoleInCloudWithResult,
} from './supabaseSync';

const ACCOUNTS_KEY = 'qalam_accounts_v1';
const ACTIVE_USER_KEY = 'qalam_active_user_v1';
const WALLET_KEY_PREFIX = 'qalam_rewards_wallet_v1::';
const LOCAL_ADMIN_GRANTS_KEY_PREFIX = 'qalam_admin_pending_grants_v1::';
export const ADMIN_GRANT_UPDATED_EVENT = 'qalam:admin-grant-updated';

export const PRIMARY_OWNER_EMAIL = 'apooood@gmail.com';
export const MIN_PASSWORD_LENGTH = 6;

const ENV_OWNER_EMAIL = (() => {
  try {
    const metaEnv =
      typeof import.meta !== 'undefined'
        ? (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        : undefined;
    return (metaEnv?.VITE_OWNER_EMAIL || '').trim().toLowerCase();
  } catch {
    return '';
  }
})();

interface StoredAccount {
  id: string;
  name: string;
  email: string;
  role?: UserRole | 'member';
  salt: string;
  passwordHash: string;
  createdAt: number;
}

export function isPrimaryOwnerEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) return false;
  return (
    normalized === PRIMARY_OWNER_EMAIL ||
    (Boolean(ENV_OWNER_EMAIL) && normalized === ENV_OWNER_EMAIL)
  );
}

export function resolveAccountRole(email: string, storedRole?: string): UserRole {
  if (isPrimaryOwnerEmail(email)) {
    return 'admin';
  }
  if (storedRole === 'admin' || storedRole === 'moderator' || storedRole === 'student') {
    return storedRole;
  }
  // Migrate legacy 'member' accounts cleanly to default 'student' role
  return 'student';
}

export function isAdminUser(user: AuthUser | null | undefined): boolean {
  if (!user || user.isGuest) return false;
  return user.role === 'admin' || isPrimaryOwnerEmail(user.email);
}

export function canEditLessons(user: AuthUser | null | undefined): boolean {
  if (!user || user.isGuest) return false;
  const effectiveRole = resolveAccountRole(user.email || '', user.role);
  return effectiveRole === 'admin' || effectiveRole === 'moderator';
}

function generateSalt(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const input = `${salt}:${password}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const buffer = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(buffer), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  }
  // Fallback deterministic digest if SubtleCrypto is unavailable
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

function normalizeStoredAccount(account: StoredAccount): StoredAccount {
  const normalizedEmail = account.email.trim().toLowerCase();
  const role = resolveAccountRole(normalizedEmail, account.role);
  return {
    ...account,
    email: normalizedEmail,
    role,
  };
}

function loadAccounts(): StoredAccount[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as StoredAccount[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeStoredAccount);
  } catch {
    return [];
  }
}

function saveAccounts(accounts: StoredAccount[]) {
  if (typeof window === 'undefined') return;
  try {
    const normalized = accounts.map(normalizeStoredAccount);
    window.localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore quota errors
  }
}

function toPublicAuthUser(account: StoredAccount): AuthUser {
  const normalized = normalizeStoredAccount(account);
  const role = resolveAccountRole(normalized.email, normalized.role);
  return {
    id: normalized.id,
    name: normalized.name,
    email: normalized.email,
    role,
    isPrimaryOwner: isPrimaryOwnerEmail(normalized.email),
    createdAt: normalized.createdAt,
  };
}

export function getActiveUser(): AuthUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    if (parsed.isGuest) {
      return {
        id: parsed.id,
        name: parsed.name,
        email: parsed.email,
        isGuest: true,
        createdAt: parsed.createdAt,
      };
    }

    // Sync latest persisted role & permanent Primary Owner status while preserving user ID
    const accounts = loadAccounts();
    const matched = accounts.find(
      (a) =>
        a.id === parsed.id ||
        a.email.toLowerCase() === (parsed.email || '').trim().toLowerCase()
    );
    const email = (matched?.email || parsed.email || '').trim().toLowerCase();
    const role = resolveAccountRole(email, matched?.role ?? parsed.role);
    const isPrimaryOwner = isPrimaryOwnerEmail(email);

    return {
      id: parsed.id,
      name: matched?.name || parsed.name,
      email,
      role,
      isPrimaryOwner,
      isGuest: parsed.isGuest,
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

export function saveActiveUser(user: AuthUser | null) {
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      window.localStorage.setItem(ACTIVE_USER_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(ACTIVE_USER_KEY);
    }
  } catch {
    // Ignore quota errors
  }
}

export class EmailNotConfirmedError extends Error {
  email: string;
  code = 'EMAIL_NOT_CONFIRMED' as const;

  constructor(email: string, message?: string) {
    super(
      message ||
        'لم يتم تأكيد البريد الإلكتروني بعد. يرجى التحقق من بريدك الإلكتروني أو إدخال رمز التأكيد · Please confirm your email address before signing in.'
    );
    this.name = 'EmailNotConfirmedError';
    this.email = email;
  }
}

export interface RegisterEmailResult {
  user: AuthUser | null;
  requiresEmailVerification: boolean;
  email: string;
  name: string;
  message: string;
}

function getEmailRedirectOrigin(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.location.origin;
}

function mapSupabaseAuthError(message: string): string {
  const lower = (message || '').toLowerCase();
  if (lower.includes('already registered') || lower.includes('already exists')) {
    return 'يوجد حساب مسجّل بهذا البريد الإلكتروني بالفعل · An account with this email already exists.';
  }
  if (lower.includes('email not confirmed') || lower.includes('confirm your email')) {
    return 'لم يتم تأكيد البريد الإلكتروني بعد. يرجى تأكيد بريدك الإلكتروني أولًا · Email address is not confirmed yet.';
  }
  if (lower.includes('invalid login credentials')) {
    return 'البريد الإلكتروني أو كلمة المرور غير صحيحة · Invalid email or password.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'تم إرسال عدد كبير من الطلبات مؤقتًا، يرجى الانتظار قليلًا ثم المحاولة مرة أخرى · Too many requests, please wait a moment and try again.';
  }
  if (lower.includes('password should be at least') || lower.includes('weak password')) {
    return `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل · Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (lower.includes('unable to validate email') || lower.includes('invalid email')) {
    return 'يرجى إدخال بريد إلكتروني صحيح · Please enter a valid email address.';
  }
  if (lower.includes('expired') || lower.includes('otp') || lower.includes('token')) {
    return 'رمز أو رابط التحقق غير صالح أو منتهي الصلاحية · Verification code or link is invalid or expired.';
  }
  if (lower.includes('same_password') || lower.includes('different from the old password')) {
    return 'يرجى اختيار كلمة مرور جديدة مختلفة عن كلمة المرور السابقة · New password must differ from your previous password.';
  }
  return message || 'تعذّر إتمام العملية · Authentication request failed.';
}

function persistAccountRecord(mergedAccount: StoredAccount): AuthUser {
  const normalized = normalizeStoredAccount(mergedAccount);
  const accounts = loadAccounts();
  const filtered = accounts.filter(
    (a) => a.id !== normalized.id && a.email.toLowerCase() !== normalized.email
  );
  saveAccounts([...filtered, normalized]);

  const publicUser = toPublicAuthUser(normalized);
  const active = getActiveUser();
  if (
    active &&
    !active.isGuest &&
    (active.id === normalized.id || active.email.toLowerCase() === normalized.email)
  ) {
    saveActiveUser(publicUser);
  }
  return publicUser;
}

async function upsertAccountFromSupabaseUser(params: {
  sbUser: SupabaseAuthUser;
  fallbackName?: string;
  passwordForLocalHash?: string;
  accessToken?: string | null;
}): Promise<AuthUser> {
  const email = (params.sbUser.email || '').trim().toLowerCase();
  const cloudProfile = await fetchProfileFromCloud({
    id: params.sbUser.id,
    email,
    accessToken: params.accessToken,
  });
  const accounts = loadAccounts();
  const localExisting = accounts.find(
    (a) => a.id === params.sbUser.id || (email && a.email === email)
  );

  const metadataName =
    typeof params.sbUser.user_metadata?.name === 'string'
      ? params.sbUser.user_metadata.name.trim()
      : typeof params.sbUser.user_metadata?.full_name === 'string'
        ? params.sbUser.user_metadata.full_name.trim()
        : '';

  const resolvedName =
    cloudProfile?.name ||
    localExisting?.name ||
    params.fallbackName?.trim() ||
    metadataName ||
    email.split('@')[0] ||
    'Learner';

  // Cloud profile is the authoritative source for role whenever present
  const resolvedRole = resolveAccountRole(
    email,
    cloudProfile ? cloudProfile.role : localExisting?.role
  );

  let salt = localExisting?.salt || cloudProfile?.salt || '';
  let passwordHash = localExisting?.passwordHash || cloudProfile?.passwordHash || '';
  if (params.passwordForLocalHash) {
    salt = generateSalt();
    passwordHash = await hashPassword(params.passwordForLocalHash, salt);
  }

  const resolvedId = cloudProfile?.id || localExisting?.id || params.sbUser.id;
  const createdAt =
    cloudProfile?.createdAt ||
    localExisting?.createdAt ||
    (params.sbUser.created_at ? new Date(params.sbUser.created_at).getTime() : Date.now());

  const mergedAccount: StoredAccount = {
    id: resolvedId,
    name: resolvedName,
    email,
    role: resolvedRole,
    salt,
    passwordHash,
    createdAt,
  };

  const publicUser = persistAccountRecord(mergedAccount);

  if (!cloudProfile) {
    // Only create missing cloud profile; never overwrite an existing cloud role on login/restore
    void syncRegisterProfileToCloud(mergedAccount, { onlyIfMissing: true });
  } else if (params.passwordForLocalHash && email && salt && passwordHash) {
    void updatePasswordInCloud({ email, salt, passwordHash });
  }

  return publicUser;
}

export async function syncAuthUserFromSupabaseSession(
  sbUser: SupabaseAuthUser | null | undefined,
  accessToken?: string | null
): Promise<AuthUser | null> {
  if (!sbUser || !sbUser.email) return null;
  const user = await upsertAccountFromSupabaseUser({ sbUser, accessToken });
  saveActiveUser(user);
  return user;
}

export async function refreshActiveUserFromCloud(
  currentUser?: AuthUser | null
): Promise<AuthUser | null> {
  const localUser = currentUser ?? getActiveUser();
  if (!isSupabaseConfigured()) {
    return localUser;
  }

  const client = getSupabaseClient();
  if (!client) {
    return localUser;
  }

  try {
    const {
      data: { session },
    } = await client.auth.getSession();

    if (session?.user?.email) {
      const sessionEmail = session.user.email.trim().toLowerCase();
      if (
        !localUser ||
        localUser.isGuest ||
        localUser.id === session.user.id ||
        localUser.email.trim().toLowerCase() === sessionEmail
      ) {
        const synced = await syncAuthUserFromSupabaseSession(
          session.user,
          session.access_token
        );
        if (synced) {
          return synced;
        }
      }
    }

    if (!localUser || localUser.isGuest) {
      return localUser;
    }

    const cloudProfile = await fetchProfileFromCloud({
      id: localUser.id,
      email: localUser.email,
      accessToken: session?.access_token,
    });

    if (!cloudProfile) {
      return localUser;
    }

    const accounts = loadAccounts();
    const localExisting = accounts.find(
      (a) =>
        a.id === cloudProfile.id ||
        a.id === localUser.id ||
        a.email === cloudProfile.email ||
        a.email === localUser.email.trim().toLowerCase()
    );

    const mergedAccount: StoredAccount = {
      id: cloudProfile.id || localUser.id,
      name: cloudProfile.name || localUser.name,
      email: cloudProfile.email || localUser.email.trim().toLowerCase(),
      role: resolveAccountRole(
        cloudProfile.email || localUser.email,
        cloudProfile.role
      ),
      salt: localExisting?.salt || cloudProfile.salt || '',
      passwordHash: localExisting?.passwordHash || cloudProfile.passwordHash || '',
      createdAt: cloudProfile.createdAt || localExisting?.createdAt || localUser.createdAt,
    };

    const refreshed = persistAccountRecord(mergedAccount);
    saveActiveUser(refreshed);
    return refreshed;
  } catch (err) {
    console.warn('[Qalam Auth] Failed to refresh active user from cloud:', err);
    return localUser;
  }
}

export async function registerWithEmail(params: {
  name: string;
  email: string;
  confirmEmail: string;
  password: string;
}): Promise<RegisterEmailResult> {
  const name = params.name.trim();
  const email = params.email.trim().toLowerCase();
  const confirmEmail = params.confirmEmail.trim().toLowerCase();
  const password = params.password;

  if (!name || name.length < 2) {
    throw new Error('يرجى إدخال اسم المستخدم (حرفين على الأقل) · Please enter a username.');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('يرجى إدخال بريد إلكتروني صحيح · Please enter a valid email address.');
  }
  if (email !== confirmEmail) {
    throw new Error('البريد الإلكتروني وتأكيده غير متطابقين · Email addresses do not match.');
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل · Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
    );
  }

  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  if (client) {
    const { data, error } = await client.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: getEmailRedirectOrigin(),
        data: { name },
      },
    });

    if (error) {
      throw new Error(mapSupabaseAuthError(error.message));
    }

    // Supabase returns a user object with an empty identities array if the email already exists
    if (
      data.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      throw new Error(
        'يوجد حساب مسجّل بهذا البريد الإلكتروني بالفعل · An account with this email already exists.'
      );
    }

    const salt = generateSalt();
    const passwordHash = await hashPassword(password, salt);
    const createdAccount: StoredAccount = {
      id: data.user?.id || `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      email,
      role: resolveAccountRole(email),
      salt,
      passwordHash,
      createdAt: Date.now(),
    };

    const accounts = loadAccounts().filter((a) => a.email !== email);
    saveAccounts([...accounts, createdAccount]);
    void syncRegisterProfileToCloud(createdAccount);

    if (!data.session) {
      return {
        user: null,
        requiresEmailVerification: true,
        email,
        name,
        message:
          'تم إنشاء الحساب بنجاح! تم إرسال رابط التفعيل أو رمز التحقق إلى بريدك الإلكتروني. يرجى تأكيد بريدك الإلكتروني للمتابعة.',
      };
    }

    const user = toPublicAuthUser(createdAccount);
    saveActiveUser(user);
    return {
      user,
      requiresEmailVerification: false,
      email,
      name,
      message: 'تم إنشاء الحساب وتفعيله بنجاح!',
    };
  }

  const accounts = loadAccounts();
  if (accounts.some((a) => a.email === email)) {
    throw new Error('يوجد حساب مسجّل بهذا البريد الإلكتروني بالفعل · An account with this email already exists.');
  }

  const salt = generateSalt();
  const passwordHash = await hashPassword(password, salt);
  const newAccount: StoredAccount = {
    id: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    email,
    role: resolveAccountRole(email),
    salt,
    passwordHash,
    createdAt: Date.now(),
  };

  saveAccounts([...accounts, newAccount]);
  void syncRegisterProfileToCloud(newAccount);

  const user = toPublicAuthUser(newAccount);
  saveActiveUser(user);
  return {
    user,
    requiresEmailVerification: false,
    email,
    name,
    message: 'تم إنشاء الحساب بنجاح!',
  };
}

export async function verifySignupOtp(params: {
  email: string;
  token: string;
}): Promise<AuthUser> {
  const email = params.email.trim().toLowerCase();
  const token = params.token.trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('يرجى إدخال بريد إلكتروني صحيح · Please enter a valid email address.');
  }
  if (!token || token.length < 6) {
    throw new Error('يرجى إدخال رمز التحقق المرسل إلى بريدك الإلكتروني · Please enter the 6-digit verification code.');
  }

  const client = getSupabaseClient();
  if (!client) {
    throw new Error('خدمة التحقق عبر البريد غير متوفرة في الوضع المحلي · Supabase Auth is not configured.');
  }

  const { data, error } = await client.auth.verifyOtp({
    email,
    token,
    type: 'signup',
  });

  if (error || !data.user) {
    throw new Error(
      mapSupabaseAuthError(
        error?.message || 'رمز التحقق غير صحيح أو منتهي الصلاحية'
      )
    );
  }

  const user = await upsertAccountFromSupabaseUser({ sbUser: data.user });
  saveActiveUser(user);
  return user;
}

export async function resendSignupVerificationEmail(emailInput: string): Promise<string> {
  const email = emailInput.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('يرجى إدخال بريد إلكتروني صحيح · Please enter a valid email address.');
  }

  const client = getSupabaseClient();
  if (!client) {
    throw new Error('خدمة البريد غير متوفرة في الوضع المحلي · Supabase Auth is not configured.');
  }

  const { error } = await client.auth.resend({
    type: 'signup',
    email,
    options: {
      emailRedirectTo: getEmailRedirectOrigin(),
    },
  });

  if (error) {
    throw new Error(mapSupabaseAuthError(error.message));
  }

  return 'تم إعادة إرسال رسالة التأكيد بنجاح. يرجى فحص البريد الوارد أو الرسائل غير المرغوب فيها (Spam).';
}

export async function loginWithEmail(params: {
  email: string;
  password: string;
}): Promise<AuthUser> {
  const email = params.email.trim().toLowerCase();
  const password = params.password;

  if (!email || !password) {
    throw new Error('يرجى إدخال البريد الإلكتروني وكلمة المرور · Please enter both email and password.');
  }

  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  let supabaseAuthErrorMessage: string | null = null;

  if (client) {
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password,
    });

    if (!error && data.user) {
      const user = await upsertAccountFromSupabaseUser({
        sbUser: data.user,
        passwordForLocalHash: password,
        accessToken: data.session?.access_token,
      });
      saveActiveUser(user);
      return user;
    }

    if (error) {
      const lower = (error.message || '').toLowerCase();
      if (lower.includes('email not confirmed') || lower.includes('confirm your email')) {
        throw new EmailNotConfirmedError(email);
      }
      supabaseAuthErrorMessage = error.message;
    }
  }

  const accounts = loadAccounts();
  let account = accounts.find((a) => a.email === email);

  // Always check cloud profile for authoritative role & cross-device legacy accounts
  const cloudProfile = await fetchProfileFromCloud({ id: account?.id, email });
  if (cloudProfile) {
    if (!account && cloudProfile.passwordHash) {
      account = {
        id: cloudProfile.id,
        name: cloudProfile.name,
        email: cloudProfile.email,
        role: cloudProfile.role,
        salt: cloudProfile.salt,
        passwordHash: cloudProfile.passwordHash,
        createdAt: cloudProfile.createdAt,
      };
    } else if (account) {
      account = {
        ...account,
        id: cloudProfile.id || account.id,
        name: cloudProfile.name || account.name,
        role: resolveAccountRole(email, cloudProfile.role),
        salt: account.salt || cloudProfile.salt,
        passwordHash: account.passwordHash || cloudProfile.passwordHash,
      };
    }
  }

  if (!account || !account.passwordHash) {
    if (supabaseAuthErrorMessage) {
      throw new Error(mapSupabaseAuthError(supabaseAuthErrorMessage));
    }
    throw new Error('لم يتم العثور على حساب بهذا البريد · No account found for that email.');
  }

  const candidateHash = await hashPassword(password, account.salt);
  if (candidateHash !== account.passwordHash) {
    throw new Error('كلمة المرور غير صحيحة · Incorrect password. Please try again.');
  }

  const user = persistAccountRecord(account);
  if (!cloudProfile) {
    void syncRegisterProfileToCloud(account, { onlyIfMissing: true });
  }

  saveActiveUser(user);
  return user;
}

export interface VerifiedPasswordResetAccount {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isPrimaryOwner: boolean;
}

export interface PasswordResetEmailResponse {
  mode: 'supabase_email' | 'local_verify';
  email: string;
  message: string;
  verifiedAccount?: VerifiedPasswordResetAccount;
}

export async function sendPasswordResetEmail(
  emailInput: string
): Promise<PasswordResetEmailResponse> {
  const email = emailInput.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('يرجى إدخال بريد إلكتروني صحيح · Please enter a valid email address.');
  }

  const client = isSupabaseConfigured() ? getSupabaseClient() : null;
  if (client) {
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: getEmailRedirectOrigin(),
    });

    if (error) {
      throw new Error(mapSupabaseAuthError(error.message));
    }

    return {
      mode: 'supabase_email',
      email,
      message:
        'تم إرسال رابط استعادة كلمة المرور إلى بريدك الإلكتروني. يرجى فتح الرسالة والضغط على الرابط لتعيين كلمة مرور جديدة.',
    };
  }

  const verifiedAccount = verifyAccountForPasswordReset(email);
  return {
    mode: 'local_verify',
    email,
    verifiedAccount,
    message: 'تم التحقق من الحساب بنجاح. يمكنك تعيين كلمة مرور جديدة الآن.',
  };
}

export async function completeSupabasePasswordRecovery(params: {
  newPassword: string;
  confirmPassword: string;
}): Promise<{ user: AuthUser | null; email: string; isPrimaryOwner: boolean }> {
  const { newPassword, confirmPassword } = params;
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `كلمة المرور الجديدة يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل · New password must be at least ${MIN_PASSWORD_LENGTH} characters.`
    );
  }
  if (newPassword !== confirmPassword) {
    throw new Error(
      'كلمتا المرور غير متطابقتين · New password and confirmation do not match.'
    );
  }

  const client = getSupabaseClient();
  if (!client) {
    throw new Error('خدمة استعادة كلمة المرور غير مفعّلة · Supabase Auth is not configured.');
  }

  const { data, error } = await client.auth.updateUser({
    password: newPassword,
  });

  if (error || !data.user) {
    throw new Error(
      mapSupabaseAuthError(
        error?.message || 'تعذّر تحديث كلمة المرور. يرجى طلب رابط استعادة جديد.'
      )
    );
  }

  const email = (data.user.email || '').trim().toLowerCase();
  const user = await upsertAccountFromSupabaseUser({
    sbUser: data.user,
    passwordForLocalHash: newPassword,
  });

  if (email) {
    const accounts = loadAccounts();
    const matched = accounts.find((a) => a.email === email);
    if (matched?.salt && matched.passwordHash) {
      void updatePasswordInCloud({
        email,
        salt: matched.salt,
        passwordHash: matched.passwordHash,
      });
    }
  }

  saveActiveUser(user);
  return {
    user,
    email,
    isPrimaryOwner: isPrimaryOwnerEmail(email),
  };
}

export function verifyAccountForPasswordReset(emailInput: string): VerifiedPasswordResetAccount {
  const email = emailInput.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('يرجى إدخال بريد إلكتروني صحيح · Please enter a valid email address.');
  }

  const accounts = loadAccounts();
  const account = accounts.find((a) => a.email === email);
  if (!account) {
    throw new Error(
      'لم يتم العثور على حساب مسجّل بهذا البريد الإلكتروني · No registered account found for that email.'
    );
  }

  const role = resolveAccountRole(account.email, account.role);
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role,
    isPrimaryOwner: isPrimaryOwnerEmail(account.email),
  };
}

export async function resetPasswordByEmail(params: {
  email: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<VerifiedPasswordResetAccount> {
  const email = params.email.trim().toLowerCase();
  const { newPassword, confirmPassword } = params;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('يرجى إدخال بريد إلكتروني صحيح · Please enter a valid email address.');
  }
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `كلمة المرور الجديدة يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل · New password must be at least ${MIN_PASSWORD_LENGTH} characters.`
    );
  }
  if (newPassword !== confirmPassword) {
    throw new Error(
      'كلمتا المرور غير متطابقتين · New password and confirmation do not match.'
    );
  }

  const accounts = loadAccounts();
  const idx = accounts.findIndex((a) => a.email === email);
  if (idx === -1) {
    throw new Error(
      'لم يتم العثور على حساب مسجّل بهذا البريد الإلكتروني · No registered account found for that email.'
    );
  }

  const existing = accounts[idx];
  const salt = generateSalt();
  const passwordHash = await hashPassword(newPassword, salt);
  const preservedRole = resolveAccountRole(existing.email, existing.role);

  // Strictly preserve existing id, name, email, createdAt, and Primary Owner/admin role
  // so all saved vocabulary cards, notes, and reading history keyed by id remain intact.
  const updatedAccount: StoredAccount = {
    ...existing,
    email: existing.email,
    role: preservedRole,
    salt,
    passwordHash,
  };

  const nextAccounts = [...accounts];
  nextAccounts[idx] = updatedAccount;
  saveAccounts(nextAccounts);
  void updatePasswordInCloud({ email: updatedAccount.email, salt, passwordHash });

  const active = getActiveUser();
  if (active && !active.isGuest && (active.id === updatedAccount.id || active.email === updatedAccount.email)) {
    saveActiveUser(toPublicAuthUser(updatedAccount));
  }

  return {
    id: updatedAccount.id,
    name: updatedAccount.name,
    email: updatedAccount.email,
    role: preservedRole,
    isPrimaryOwner: isPrimaryOwnerEmail(updatedAccount.email),
  };
}

function readLocalWalletSnapshot(userId: string): {
  hasKey: boolean;
  balance: number;
  claimedGrantIds: Set<string>;
} {
  if (typeof window === 'undefined' || !userId) {
    return { hasKey: false, balance: 0, claimedGrantIds: new Set() };
  }
  try {
    const raw = window.localStorage.getItem(`${WALLET_KEY_PREFIX}${userId}`);
    if (!raw) return { hasKey: false, balance: 0, claimedGrantIds: new Set() };
    const parsed = JSON.parse(raw) as Partial<RewardsWalletState>;
    const bal = Number(parsed?.balance ?? 0);
    const claimed = Array.isArray(parsed?.claimedAdminGrantIds)
      ? new Set(parsed.claimedAdminGrantIds.map(String))
      : new Set<string>();
    return {
      hasKey: true,
      balance: Number.isFinite(bal) ? Math.max(0, Math.floor(bal)) : 0,
      claimedGrantIds: claimed,
    };
  } catch {
    return { hasKey: false, balance: 0, claimedGrantIds: new Set() };
  }
}

function readLocalPendingGrantsRaw(userId: string): AdminPointGrantRecord[] {
  if (typeof window === 'undefined' || !userId) return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_ADMIN_GRANTS_KEY_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AdminPointGrantRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalPendingGrantsRaw(userId: string, grants: AdminPointGrantRecord[]) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    if (grants.length === 0) {
      window.localStorage.removeItem(`${LOCAL_ADMIN_GRANTS_KEY_PREFIX}${userId}`);
    } else {
      window.localStorage.setItem(`${LOCAL_ADMIN_GRANTS_KEY_PREFIX}${userId}`, JSON.stringify(grants));
    }
  } catch {
    // Ignore storage errors
  }
}

export function consumeLocalPendingAdminGrants(
  user: Pick<AuthUser, 'id' | 'email' | 'isGuest'> | null
): AdminPointGrantRecord[] {
  if (!user || user.isGuest || !user.id) return [];
  const pending = readLocalPendingGrantsRaw(user.id).filter(
    (g) => g && g.claimedAt === null && Number(g.points) > 0
  );
  if (pending.length === 0) return [];
  writeLocalPendingGrantsRaw(user.id, []);
  return pending;
}

function computeLocalUserSpendableBalance(userId: string): number {
  const snap = readLocalWalletSnapshot(userId);
  const pending = readLocalPendingGrantsRaw(userId);
  const pendingSum = pending.reduce((sum, g) => {
    if (!g || g.claimedAt !== null || snap.claimedGrantIds.has(g.id)) return sum;
    return sum + Math.max(0, Math.floor(Number(g.points) || 0));
  }, 0);
  return snap.balance + pendingSum;
}

function toAdminManagedAccount(account: StoredAccount): AdminManagedAccount {
  const normalized = normalizeStoredAccount(account);
  return {
    id: normalized.id,
    name: normalized.name,
    email: normalized.email,
    role: resolveAccountRole(normalized.email, normalized.role),
    isPrimaryOwner: isPrimaryOwnerEmail(normalized.email),
    createdAt: normalized.createdAt,
    spendableBalance: computeLocalUserSpendableBalance(normalized.id),
  };
}

export function listAccountsForAdmin(actorUser: AuthUser | null): AdminManagedAccount[] {
  if (!isAdminUser(actorUser)) {
    throw new Error('صلاحيات المشرف العام (Admin) مطلوبة · Admin privileges are required.');
  }
  return loadAccounts()
    .map(toAdminManagedAccount)
    .sort((a, b) => {
      if (a.isPrimaryOwner !== b.isPrimaryOwner) return a.isPrimaryOwner ? -1 : 1;
      const rank: Record<UserRole, number> = { admin: 0, moderator: 1, student: 2 };
      if (rank[a.role] !== rank[b.role]) return rank[a.role] - rank[b.role];
      return b.createdAt - a.createdAt;
    });
}

export async function listAccountsForAdminAsync(
  actorUser: AuthUser | null
): Promise<AdminManagedAccount[]> {
  if (!isAdminUser(actorUser)) {
    throw new Error('صلاحيات المشرف العام (Admin) مطلوبة · Admin privileges are required.');
  }

  try {
    const [cloudAccounts, cloudBalances] = await Promise.all([
      fetchAllProfilesFromCloud(),
      fetchAdminUserSpendableBalancesFromCloud(),
    ]);
    if (cloudAccounts && cloudAccounts.length > 0) {
      const local = loadAccounts();
      const mergedByEmail = new Map<string, StoredAccount>();

      for (const item of local) {
        mergedByEmail.set(item.email.trim().toLowerCase(), item);
      }

      const enriched = cloudAccounts.map((ca) => {
        const cleanEmail = ca.email.trim().toLowerCase();
        const existing =
          mergedByEmail.get(cleanEmail) ||
          local.find((a) => a.id === ca.id);

        mergedByEmail.set(cleanEmail, {
          id: ca.id,
          name: ca.name,
          email: cleanEmail,
          role: resolveAccountRole(cleanEmail, ca.role),
          salt: existing?.salt || '',
          passwordHash: existing?.passwordHash || '',
          createdAt: ca.createdAt || existing?.createdAt || Date.now(),
        });

        const localSnap = readLocalWalletSnapshot(ca.id);
        const localPending = readLocalPendingGrantsRaw(ca.id).reduce((sum, g) => {
          if (!g || g.claimedAt !== null || localSnap.claimedGrantIds.has(g.id)) return sum;
          return sum + Math.max(0, Math.floor(Number(g.points) || 0));
        }, 0);
        const cloudById = cloudBalances?.balancesByUserId?.[ca.id];
        const unclaimedByEmail = cloudBalances?.unclaimedByEmail?.[cleanEmail] ?? 0;

        let spendableBalance: number;
        if (actorUser && ca.id === actorUser.id && localSnap.hasKey) {
          spendableBalance = localSnap.balance + unclaimedByEmail + localPending;
        } else if (typeof cloudById === 'number') {
          spendableBalance = cloudById + localPending;
        } else {
          spendableBalance = localSnap.balance + unclaimedByEmail + localPending;
        }

        return {
          ...ca,
          email: cleanEmail,
          role: resolveAccountRole(cleanEmail, ca.role),
          spendableBalance,
        };
      });

      saveAccounts(Array.from(mergedByEmail.values()));

      return enriched.sort((a, b) => {
        if (a.isPrimaryOwner !== b.isPrimaryOwner) return a.isPrimaryOwner ? -1 : 1;
        const rank: Record<UserRole, number> = { admin: 0, moderator: 1, student: 2 };
        if (rank[a.role] !== rank[b.role]) return rank[a.role] - rank[b.role];
        return b.createdAt - a.createdAt;
      });
    }
  } catch (err) {
    console.warn('[Qalam Supabase] Failed to fetch accounts async, falling back to local:', err);
  }

  return listAccountsForAdmin(actorUser);
}

export function adminUpdateUserRole(params: {
  actorUser: AuthUser | null;
  targetUserId: string;
  nextRole: UserRole;
}): AdminManagedAccount[] {
  if (!isAdminUser(params.actorUser)) {
    throw new Error('صلاحيات الأدمن مطلوبة · Admin privileges are required.');
  }

  if (params.nextRole !== 'student' && params.nextRole !== 'moderator' && params.nextRole !== 'admin') {
    throw new Error('دور غير صالح · Invalid role specified.');
  }

  const accounts = loadAccounts();
  const idx = accounts.findIndex((a) => a.id === params.targetUserId);
  if (idx === -1) {
    throw new Error('المستخدم غير موجود · User account not found.');
  }

  const target = accounts[idx];
  if (isPrimaryOwnerEmail(target.email) && params.nextRole !== 'admin') {
    throw new Error(
      'لا يمكن تخفيض رتبة المالك الرئيسي الدائم · The Primary Owner Admin role is immutable and cannot be downgraded.'
    );
  }
  if (params.actorUser && target.id === params.actorUser.id && params.nextRole !== 'admin') {
    throw new Error(
      'لا يمكنك تغيير صلاحيتك من أدمن أثناء جلستك النشطة · You cannot downgrade your own active admin session.'
    );
  }

  const updated: StoredAccount = {
    ...target,
    role: isPrimaryOwnerEmail(target.email) ? 'admin' : params.nextRole,
  };

  const nextAccounts = [...accounts];
  nextAccounts[idx] = updated;
  saveAccounts(nextAccounts);
  void updateProfileRoleInCloud(target.id, target.email, params.nextRole);

  const active = getActiveUser();
  if (active && !active.isGuest && (active.id === updated.id || active.email === updated.email)) {
    saveActiveUser(toPublicAuthUser(updated));
  }

  return listAccountsForAdmin(params.actorUser);
}

export async function adminUpdateUserRoleAsync(params: {
  actorUser: AuthUser | null;
  targetUserId: string;
  targetEmail?: string;
  targetName?: string;
  nextRole: UserRole;
}): Promise<AdminManagedAccount[]> {
  if (!isAdminUser(params.actorUser)) {
    throw new Error('صلاحيات الأدمن مطلوبة · Admin privileges are required.');
  }

  if (params.nextRole !== 'student' && params.nextRole !== 'moderator' && params.nextRole !== 'admin') {
    throw new Error('دور غير صالح · Invalid role specified.');
  }

  const accounts = loadAccounts();
  const normalizedTargetEmail = (params.targetEmail || '').trim().toLowerCase();
  const idx = accounts.findIndex(
    (a) =>
      a.id === params.targetUserId ||
      (normalizedTargetEmail !== '' && a.email.toLowerCase() === normalizedTargetEmail)
  );

  const existingLocal = idx !== -1 ? accounts[idx] : null;
  const resolvedEmail = (existingLocal?.email || normalizedTargetEmail).trim().toLowerCase();
  const resolvedId = existingLocal?.id || params.targetUserId;

  if (!resolvedId && !resolvedEmail) {
    throw new Error('المستخدم غير موجود · User account not found.');
  }

  if (isPrimaryOwnerEmail(resolvedEmail) && params.nextRole !== 'admin') {
    throw new Error(
      'لا يمكن تخفيض رتبة المالك الرئيسي الدائم · The Primary Owner Admin role is immutable and cannot be downgraded.'
    );
  }
  if (
    params.actorUser &&
    (resolvedId === params.actorUser.id ||
      (resolvedEmail !== '' && resolvedEmail === params.actorUser.email.trim().toLowerCase())) &&
    params.nextRole !== 'admin'
  ) {
    throw new Error(
      'لا يمكنك تغيير صلاحيتك من أدمن أثناء جلستك النشطة · You cannot downgrade your own active admin session.'
    );
  }

  const effectiveRole: UserRole = isPrimaryOwnerEmail(resolvedEmail) ? 'admin' : params.nextRole;

  if (isSupabaseConfigured()) {
    const cloudResult = await updateProfileRoleInCloudWithResult(
      resolvedId,
      resolvedEmail,
      effectiveRole
    );
    if (!cloudResult.ok) {
      throw new Error(
        cloudResult.error ||
          'تعذّر حفظ الدور الجديد في قاعدة البيانات السحابية · Failed to persist role update in Supabase.'
      );
    }
  }

  const updatedAccount: StoredAccount = {
    id: resolvedId,
    name: existingLocal?.name || params.targetName || resolvedEmail.split('@')[0] || 'User',
    email: resolvedEmail,
    role: effectiveRole,
    salt: existingLocal?.salt || '',
    passwordHash: existingLocal?.passwordHash || '',
    createdAt: existingLocal?.createdAt || Date.now(),
  };

  persistAccountRecord(updatedAccount);

  const active = getActiveUser();
  if (
    active &&
    !active.isGuest &&
    (active.id === updatedAccount.id || active.email.toLowerCase() === updatedAccount.email)
  ) {
    saveActiveUser(toPublicAuthUser(updatedAccount));
  }

  return listAccountsForAdminAsync(params.actorUser);
}

export function adminDeleteUser(params: {
  actorUser: AuthUser | null;
  targetUserId: string;
}): AdminManagedAccount[] {
  if (!isAdminUser(params.actorUser)) {
    throw new Error('صلاحيات الأدمن مطلوبة · Admin privileges are required.');
  }

  const accounts = loadAccounts();
  const target = accounts.find((a) => a.id === params.targetUserId);
  if (!target) {
    throw new Error('المستخدم غير موجود · User account not found.');
  }

  if (isPrimaryOwnerEmail(target.email)) {
    throw new Error(
      'لا يمكن حذف حساب المالك الرئيسي الدائم · The Primary Owner account cannot be deleted.'
    );
  }
  if (params.actorUser && target.id === params.actorUser.id) {
    throw new Error(
      'لا يمكنك حذف حسابك النشط حاليًا · You cannot delete your own currently signed-in account.'
    );
  }

  const nextAccounts = accounts.filter((a) => a.id !== params.targetUserId);
  saveAccounts(nextAccounts);
  void deleteProfileFromCloud(target.id, target.email);

  return listAccountsForAdmin(params.actorUser);
}

export async function adminResetUserPassword(params: {
  actorUser: AuthUser | null;
  targetUserId: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ id: string; name: string; email: string }> {
  if (!isAdminUser(params.actorUser)) {
    throw new Error('صلاحيات الأدمن مطلوبة · Admin privileges are required.');
  }

  const { newPassword, confirmPassword } = params;
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل · Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
    );
  }
  if (newPassword !== confirmPassword) {
    throw new Error(
      'كلمتا المرور غير متطابقتين · Password and confirmation do not match.'
    );
  }

  const accounts = loadAccounts();
  const idx = accounts.findIndex((a) => a.id === params.targetUserId);
  if (idx === -1) {
    throw new Error('المستخدم غير موجود · User account not found.');
  }

  const target = accounts[idx];
  const salt = generateSalt();
  const passwordHash = await hashPassword(newPassword, salt);

  const updated: StoredAccount = {
    ...target,
    role: resolveAccountRole(target.email, target.role),
    salt,
    passwordHash,
  };

  const nextAccounts = [...accounts];
  nextAccounts[idx] = updated;
  saveAccounts(nextAccounts);
  void updatePasswordInCloud({ email: target.email, salt, passwordHash });

  return {
    id: updated.id,
    name: updated.name,
    email: updated.email,
  };
}

export async function adminGrantSpendablePointsAsync(params: {
  actorUser: AuthUser | null;
  targetUserId: string;
  targetEmail?: string;
  points: number;
  reason?: string;
}): Promise<{
  accounts: AdminManagedAccount[];
  grant: AdminPointGrantRecord;
  newSpendableBalance: number;
}> {
  if (!isAdminUser(params.actorUser)) {
    throw new Error('صلاحيات الأدمن مطلوبة · Admin privileges are required.');
  }

  const parsedPoints = Number(params.points);
  if (!Number.isInteger(parsedPoints) || parsedPoints < 1 || parsedPoints > 10000) {
    throw new Error(
      'يجب إدخال عدد نقاط صحيح وموجب (من 1 إلى 10000) · Points must be a positive integer (1–10,000).'
    );
  }

  const normalizedTargetEmail = (params.targetEmail || '').trim().toLowerCase();
  const cleanTargetId = (params.targetUserId || '').trim();
  const cleanReason = (params.reason || '').trim().slice(0, 160) || undefined;

  if (!cleanTargetId && !normalizedTargetEmail) {
    throw new Error('المستخدم غير موجود · User account not found.');
  }

  if (isSupabaseConfigured()) {
    const cloudResult = await grantAdminSpendablePointsInCloudWithResult({
      actorUserId: params.actorUser?.id,
      actorEmail: params.actorUser?.email || '',
      targetUserId: cleanTargetId,
      targetEmail: normalizedTargetEmail,
      points: parsedPoints,
      reason: cleanReason,
    });

    if (!cloudResult.ok || !cloudResult.grant) {
      throw new Error(
        cloudResult.error ||
          'تعذّر منح النقاط في قاعدة البيانات السحابية · Failed to grant points in Supabase.'
      );
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(ADMIN_GRANT_UPDATED_EVENT, {
          detail: {
            targetUserId: cloudResult.grant.targetUserId,
            targetEmail: cloudResult.grant.targetEmail,
          },
        })
      );
    }

    const updatedAccounts = await listAccountsForAdminAsync(params.actorUser);
    const syncedAccounts = updatedAccounts.map((acc) => {
      const isMatch =
        acc.id === cloudResult.grant!.targetUserId ||
        (normalizedTargetEmail !== '' && acc.email.toLowerCase() === normalizedTargetEmail);
      if (!isMatch) return acc;
      const computedBalance =
        typeof cloudResult.spendableBalance === 'number'
          ? Math.max(acc.spendableBalance ?? 0, cloudResult.spendableBalance)
          : Math.max(parsedPoints, acc.spendableBalance ?? 0);
      return {
        ...acc,
        spendableBalance: computedBalance,
      };
    });

    const matched = syncedAccounts.find(
      (a) =>
        a.id === cloudResult.grant!.targetUserId ||
        (normalizedTargetEmail !== '' && a.email.toLowerCase() === normalizedTargetEmail)
    );

    return {
      accounts: syncedAccounts,
      grant: cloudResult.grant,
      newSpendableBalance:
        matched?.spendableBalance ?? cloudResult.spendableBalance ?? parsedPoints,
    };
  }

  // Local / Offline mode fallback (strictly Admin-guarded above; spendable-only pending grant)
  const accounts = loadAccounts();
  const target = accounts.find(
    (a) =>
      a.id === cleanTargetId ||
      (normalizedTargetEmail !== '' && a.email.toLowerCase() === normalizedTargetEmail)
  );
  if (!target) {
    throw new Error('المستخدم غير موجود · User account not found.');
  }

  const now = Date.now();
  const grantId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${now}-${Math.random().toString(16).slice(2, 10)}`;
  const grant: AdminPointGrantRecord = {
    id: grantId,
    targetUserId: target.id,
    targetEmail: target.email,
    grantedById: params.actorUser?.id,
    grantedByEmail: params.actorUser?.email || '',
    points: parsedPoints,
    reason: cleanReason,
    balanceType: 'spendable',
    claimedAt: null,
    createdAt: now,
  };

  const existingPending = readLocalPendingGrantsRaw(target.id);
  writeLocalPendingGrantsRaw(target.id, [...existingPending, grant]);

  const newSpendableBalance = computeLocalUserSpendableBalance(target.id);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(ADMIN_GRANT_UPDATED_EVENT, {
        detail: {
          targetUserId: target.id,
          targetEmail: target.email,
        },
      })
    );
  }

  const updatedAccounts = listAccountsForAdmin(params.actorUser);
  return {
    accounts: updatedAccounts,
    grant,
    newSpendableBalance,
  };
}

export function loginAsGuest(): AuthUser {
  const guestUser: AuthUser = {
    id: 'guest-demo',
    name: 'Guest Learner',
    email: 'guest@qalam.local',
    isGuest: true,
    createdAt: Date.now(),
  };
  saveActiveUser(guestUser);
  return guestUser;
}

export async function signOutSupabaseSession(): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const client = getSupabaseClient();
  if (!client) return;
  try {
    await client.auth.signOut();
  } catch {
    // Ignore sign-out errors
  }
}

export function logoutUser() {
  saveActiveUser(null);
  void signOutSupabaseSession();
}

export function getUserInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Q';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
