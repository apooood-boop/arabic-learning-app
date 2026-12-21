import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Coins,
  Crown,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Loader2,
  Lock,
  Search,
  Shield,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { AdminManagedAccount, AuthUser, UserRole } from '../../types/arabic';
import {
  adminDeleteUser,
  adminGrantSpendablePointsAsync,
  adminResetUserPassword,
  adminUpdateUserRoleAsync,
  getActiveUser,
  getUserInitials,
  isAdminUser,
  MIN_PASSWORD_LENGTH,
} from '../../utils/auth';

export const ROLE_LABELS: Record<UserRole, { ar: string; en: string }> = {
  student: { ar: 'طالب', en: 'Student' },
  moderator: { ar: 'مشرف', en: 'Moderator' },
  admin: { ar: 'أدمن', en: 'Admin' },
};

function formatRegistrationDate(raw: number | string | undefined): string {
  if (!raw) return '—';
  const ms = typeof raw === 'number' ? raw : Date.parse(String(raw));
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}/${mm}/${dd}`;
}

interface AdminUsersTabProps {
  currentUser: AuthUser;
  accounts: AdminManagedAccount[];
  resetSignal: number;
  externalSearchQuery?: string;
  externalRoleFilter?: 'all' | UserRole;
  hideInlineToolbar?: boolean;
  onAccountsChange: (nextAccounts: AdminManagedAccount[]) => void;
  onCurrentUserSynced?: (user: AuthUser | null) => void;
  onNotice: (message: string | null) => void;
  onError: (message: string | null) => void;
}

export function AdminUsersTab({
  currentUser,
  accounts,
  resetSignal,
  externalSearchQuery,
  externalRoleFilter,
  hideInlineToolbar = false,
  onAccountsChange,
  onCurrentUserSynced,
  onNotice,
  onError,
}: AdminUsersTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [savingReset, setSavingReset] = useState(false);
  const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(null);
  const [grantTargetId, setGrantTargetId] = useState<string | null>(null);
  const [grantPointsInput, setGrantPointsInput] = useState('25');
  const [grantReasonInput, setGrantReasonInput] = useState('');
  const [grantError, setGrantError] = useState<string | null>(null);
  const [savingGrant, setSavingGrant] = useState(false);

  const canManageAdminActions = isAdminUser(currentUser);

  useEffect(() => {
    setSearchQuery('');
    setResetTargetId(null);
    setDeleteConfirmId(null);
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setResetError(null);
    setUpdatingRoleUserId(null);
    setGrantTargetId(null);
    setGrantPointsInput('25');
    setGrantReasonInput('');
    setGrantError(null);
    setSavingGrant(false);
  }, [resetSignal]);

  const effectiveSearch = externalSearchQuery !== undefined ? externalSearchQuery : searchQuery;
  const effectiveRoleFilter = externalRoleFilter ?? 'all';

  const filteredAccounts = useMemo(() => {
    const q = effectiveSearch.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (effectiveRoleFilter !== 'all' && acc.role !== effectiveRoleFilter) {
        return false;
      }
      if (!q) return true;
      return (
        acc.name.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.id.toLowerCase().includes(q) ||
        acc.role.toLowerCase().includes(q) ||
        ROLE_LABELS[acc.role].ar.includes(q)
      );
    });
  }, [accounts, effectiveSearch, effectiveRoleFilter]);

  const adminCount = accounts.filter((a) => a.role === 'admin').length;
  const moderatorCount = accounts.filter((a) => a.role === 'moderator').length;
  const studentCount = accounts.filter((a) => a.role === 'student').length;

  const handleRoleChange = async (account: AdminManagedAccount, nextRole: UserRole) => {
    if (account.isPrimaryOwner) {
      onError(
        'حساب المالك الرئيسي الدائم محمي ولا يمكن تغيير صلاحيته · Primary Owner Admin role is immutable.'
      );
      return;
    }
    if (updatingRoleUserId) return;

    onError(null);
    onNotice(null);
    setUpdatingRoleUserId(account.id);
    try {
      const updatedList = await adminUpdateUserRoleAsync({
        actorUser: currentUser,
        targetUserId: account.id,
        targetEmail: account.email,
        targetName: account.name,
        nextRole,
      });
      onAccountsChange(updatedList);
      onNotice(
        `تم تحديث دور ${account.name} (${account.email}) إلى ${ROLE_LABELS[nextRole].ar} (${ROLE_LABELS[nextRole].en}) وحفظه في قاعدة البيانات.`
      );
      if (onCurrentUserSynced) {
        onCurrentUserSynced(getActiveUser());
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update role.');
    } finally {
      setUpdatingRoleUserId(null);
    }
  };

  const handleConfirmDelete = (account: AdminManagedAccount) => {
    if (account.isPrimaryOwner) {
      onError(
        'لا يمكن حذف حساب المالك الرئيسي الدائم · Primary Owner account cannot be deleted.'
      );
      setDeleteConfirmId(null);
      return;
    }
    onError(null);
    onNotice(null);
    try {
      const updatedList = adminDeleteUser({
        actorUser: currentUser,
        targetUserId: account.id,
      });
      onAccountsChange(updatedList);
      setDeleteConfirmId(null);
      onNotice(`تم حذف الحساب ${account.name} (${account.email}) بنجاح.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to delete user.');
      setDeleteConfirmId(null);
    }
  };

  const openInlineReset = (accountId: string) => {
    setDeleteConfirmId(null);
    setGrantTargetId(null);
    setGrantError(null);
    setResetTargetId((prev) => (prev === accountId ? null : accountId));
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setResetError(null);
    onNotice(null);
  };

  const openInlineGrant = (accountId: string) => {
    if (!canManageAdminActions) return;
    setDeleteConfirmId(null);
    setResetTargetId(null);
    setResetError(null);
    setGrantTargetId((prev) => (prev === accountId ? null : accountId));
    setGrantPointsInput('25');
    setGrantReasonInput('');
    setGrantError(null);
    onNotice(null);
  };

  const handleSubmitGrantPoints = async (e: FormEvent, account: AdminManagedAccount) => {
    e.preventDefault();
    if (!canManageAdminActions || savingGrant) return;
    setGrantError(null);
    onError(null);
    onNotice(null);

    const parsed = Number(grantPointsInput.trim());
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10000) {
      setGrantError(
        'أدخل عدد نقاط صحيحاً وموجباً بين 1 و 10000 · Enter a positive integer between 1 and 10,000.'
      );
      return;
    }

    setSavingGrant(true);
    try {
      const cleanReason = grantReasonInput.trim();
      const res = await adminGrantSpendablePointsAsync({
        actorUser: currentUser,
        targetUserId: account.id,
        targetEmail: account.email,
        points: parsed,
        reason: cleanReason || undefined,
      });
      onAccountsChange(res.accounts);
      setGrantTargetId(null);
      setGrantPointsInput('25');
      setGrantReasonInput('');
      onNotice(
        `تم منح +${parsed} نقطة للإنفاق لـ ${account.name} (${account.email}) — الرصيد الحالي القابل للإنفاق: ${res.newSpendableBalance} نقطة${
          cleanReason ? ` · السبب: ${cleanReason}` : ''
        }. · Granted +${parsed} spendable pts.`
      );
    } catch (err) {
      setGrantError(err instanceof Error ? err.message : 'Failed to grant points.');
    } finally {
      setSavingGrant(false);
    }
  };

  const handleSubmitAdminReset = async (e: FormEvent, account: AdminManagedAccount) => {
    e.preventDefault();
    setResetError(null);
    onNotice(null);

    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setResetError(
        `كلمة المرور يجب أن تكون ${MIN_PASSWORD_LENGTH} أحرف على الأقل · Password must be at least ${MIN_PASSWORD_LENGTH} characters.`
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setResetError('كلمتا المرور غير متطابقتين · Passwords do not match.');
      return;
    }

    setSavingReset(true);
    try {
      const res = await adminResetUserPassword({
        actorUser: currentUser,
        targetUserId: account.id,
        newPassword,
        confirmPassword,
      });
      setResetTargetId(null);
      setNewPassword('');
      setConfirmPassword('');
      onNotice(
        `تم تعيين كلمة مرور جديدة للحساب ${res.name} (${res.email}) مع الحفاظ على كافة بياناته.`
      );
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Failed to reset user password.');
    } finally {
      setSavingReset(false);
    }
  };

  return (
    <>
      {!hideInlineToolbar && (
        <div className="border-b border-[#DCE5D3] bg-white px-5 sm:px-6 py-3.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1 rounded-full border border-[#FACC15]/50 bg-[#16200F] px-2.5 py-1 font-semibold text-[#FEF08A]">
                <Shield className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                <span>{adminCount} Admin</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE5D3] bg-[#FBF3DC] px-2.5 py-1 font-semibold text-[#7A560B]">
                <span>{moderatorCount} Moderator</span>
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE5D3] bg-[#EEF2E9] px-2.5 py-1 font-semibold text-[#2D3B22]">
                <span>{studentCount} Student</span>
              </span>
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7861]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Search registered users by name, email, or role"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, email, or role..."
                className="min-h-[38px] w-full rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] pr-8 pl-3 py-1.5 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
              />
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-3">
        {filteredAccounts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#DCE5D3] bg-white p-8 text-center text-xs text-[#4A5543]">
            No matching registered accounts found.
          </div>
        ) : (
          filteredAccounts.map((acc) => {
            const isSelf = acc.id === currentUser.id;
            const isResetOpen = resetTargetId === acc.id;
            const isGrantOpen = grantTargetId === acc.id;
            const isDeleteConfirm = deleteConfirmId === acc.id;
            const spendableBalance = Math.max(0, Math.floor(Number(acc.spendableBalance ?? 0)));

            return (
              <div
                key={acc.id}
                className={`rounded-2xl border bg-white p-4 transition-all ${
                  acc.isPrimaryOwner
                    ? 'border-[#3B4D2B]/50 shadow-xs'
                    : 'border-[#DCE5D3]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5 sm:gap-3">
                  <div className="flex items-center gap-3 min-w-0 w-full sm:flex-1">
                    <span
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                        acc.isPrimaryOwner
                          ? 'bg-[#16200F] text-[#FACC15] border border-[#FACC15]/60'
                          : acc.role === 'admin'
                            ? 'bg-[#2D3B22] text-[#FEF08A]'
                            : acc.role === 'moderator'
                              ? 'bg-[#FBF3DC] text-[#9A6F14]'
                              : 'bg-[#EEF2E9] text-[#2D3B22]'
                      }`}
                    >
                      {getUserInitials(acc.name)}
                    </span>
                    <div className="min-w-0 flex-1 overflow-hidden">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <p className="text-sm font-bold text-[#1F2718] break-words min-w-0">
                          {acc.name}
                        </p>
                        {isSelf && (
                          <span className="shrink-0 rounded-md bg-[#EEF2E9] px-1.5 py-0.5 text-[10px] font-semibold text-[#2D3B22]">
                            You · أنت
                          </span>
                        )}
                      </div>
                      <p
                        dir="ltr"
                        title={acc.email}
                        className="mt-0.5 block w-full min-w-0 truncate text-right text-xs text-[#4A5543]"
                      >
                        {acc.email}
                      </p>
                    </div>
                  </div>

                  {/* Spendable Balance & Role Badges */}
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 sm:shrink-0">
                    <span
                      title="الرصيد الحالي القابل للإنفاق · Current spendable points balance"
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E8B948]/70 bg-[#FBF3DC] px-2.5 py-1 text-[11px] font-bold text-[#7A560B] tabular-nums whitespace-nowrap"
                    >
                      <Coins className="h-3.5 w-3.5 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                      <span dir="rtl" lang="ar" className="font-arabic-cairo">
                        رصيد الإنفاق:
                      </span>
                      <span dir="ltr" className="font-mono">{spendableBalance} pts</span>
                    </span>

                    {acc.isPrimaryOwner ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FACC15]/65 bg-[#16200F] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] whitespace-nowrap">
                        <Crown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>المالك الرئيسي · Admin</span>
                      </span>
                    ) : acc.role === 'admin' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#3B4D2B]/35 bg-[#EEF2E9] px-2.5 py-1 text-[11px] font-semibold text-[#2D3B22] whitespace-nowrap">
                        <Shield className="h-3 w-3 shrink-0 text-[#3B4D2B]" aria-hidden="true" />
                        <span>أدمن / Admin</span>
                      </span>
                    ) : acc.role === 'moderator' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#E8D7A7] bg-[#FBF3DC] px-2.5 py-1 text-[11px] font-semibold text-[#9A6F14] whitespace-nowrap">
                        <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>مشرف / Moderator</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 text-[11px] font-medium text-[#4A5543] whitespace-nowrap">
                        <UserIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>طالب / Student</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Role Selector & Actions */}
                <div className="mt-3 flex flex-col gap-2.5 border-t border-[#EEF2E9] pt-3 lg:flex-row lg:items-center lg:justify-between">
                  <span
                    dir="ltr"
                    className="inline-flex items-center gap-1 self-start text-[11px] text-[#5A6552] tabular-nums whitespace-nowrap"
                  >
                    <span>Registered ·</span>
                    <span>{formatRegistrationDate(acc.createdAt)}</span>
                  </span>

                  <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center lg:w-auto lg:justify-end">
                    {acc.isPrimaryOwner ? (
                      <span className="col-span-2 inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-[#3B4D2B]/25 bg-[#FAFBF8] px-2.5 py-1 text-[11px] font-semibold text-[#2D3B22] sm:col-span-1 sm:w-auto">
                        <Lock className="h-3 w-3 shrink-0 text-[#D4A338]" aria-hidden="true" />
                        <span className="truncate">محمي دائمًا · Primary Admin</span>
                      </span>
                    ) : (
                      <>
                        <label className="col-span-2 flex min-w-0 items-center gap-2 text-[11px] font-semibold text-[#4A5543] sm:col-span-1 sm:inline-flex sm:w-auto">
                          <span className="shrink-0">Role:</span>
                          <select
                            aria-label={`Change role for ${acc.email}`}
                            value={acc.role}
                            disabled={isSelf || updatingRoleUserId === acc.id}
                            onChange={(e) => {
                              void handleRoleChange(acc, e.target.value as UserRole);
                            }}
                            className="min-h-[36px] min-w-0 flex-1 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 text-xs font-semibold text-[#2D3B22] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40 disabled:opacity-60 cursor-pointer sm:flex-none"
                          >
                            <option value="student">طالب · Student</option>
                            <option value="moderator">مشرف · Moderator</option>
                            <option value="admin">أدمن · Admin</option>
                          </select>
                          {updatingRoleUserId === acc.id && (
                            <Loader2
                              className="h-3.5 w-3.5 shrink-0 animate-spin text-[#3B4D2B]"
                              aria-label="Updating role"
                            />
                          )}
                        </label>

                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => {
                              setResetTargetId(null);
                              setGrantTargetId(null);
                              setDeleteConfirmId((prev) =>
                                prev === acc.id ? null : acc.id
                              );
                            }}
                            aria-expanded={isDeleteConfirm}
                            aria-label={`Delete user ${acc.email}`}
                            className="inline-flex min-h-[36px] w-full min-w-0 items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50/80 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 transition-colors whitespace-nowrap cursor-pointer touch-manipulation sm:w-auto sm:text-xs"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>حذف · Delete</span>
                          </button>
                        )}
                      </>
                    )}

                    {canManageAdminActions && (
                      <button
                        type="button"
                        aria-expanded={isGrantOpen}
                        onClick={() => openInlineGrant(acc.id)}
                        className={`inline-flex min-h-[36px] w-full min-w-0 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation sm:w-auto sm:text-xs ${
                          isGrantOpen
                            ? 'bg-[#2D3B22] text-[#FACC15]'
                            : 'border border-[#E8B948]/80 bg-[#FBF3DC] text-[#7A560B] hover:bg-[#F5E6BE]'
                        }`}
                      >
                        <Gift className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>منح نقاط · Grant</span>
                      </button>
                    )}

                    <button
                      type="button"
                      aria-expanded={isResetOpen}
                      onClick={() => openInlineReset(acc.id)}
                      className={`${
                        !acc.isPrimaryOwner && !isSelf ? 'col-span-2 sm:col-span-1' : ''
                      } inline-flex min-h-[36px] w-full min-w-0 items-center justify-center gap-1.5 rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation sm:w-auto sm:text-xs ${
                        isResetOpen
                          ? 'bg-[#2D3B22] text-[#FACC15]'
                          : 'border border-[#3B4D2B]/30 bg-[#EEF2E9] text-[#2D3B22] hover:bg-[#DCE5D3]/70'
                      }`}
                    >
                      <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>كلمة المرور · Reset Password</span>
                    </button>
                  </div>
                </div>

                {/* Inline Admin Grant Spendable Points Form */}
                {canManageAdminActions && isGrantOpen && (
                  <form
                    onSubmit={(e) => void handleSubmitGrantPoints(e, acc)}
                    className="mt-3 rounded-xl border border-[#E8B948]/75 bg-[#FBF7EB] p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-[#2D3B22] break-words">
                          <span dir="rtl" lang="ar" className="font-arabic-cairo">
                            منح نقاط قابلة للإنفاق لـ
                          </span>{' '}
                          <span className="underline">{acc.name}</span>
                        </p>
                        <p className="text-[11px] text-[#6A5218]">
                          يُضاف الرصيد إلى نقاط الإنفاق فقط ولا يؤثر على إجمالي التقدم أو رتبة قلم · Spendable balance only.
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {[25, 50, 100].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => {
                              setGrantPointsInput(String(preset));
                              setGrantError(null);
                            }}
                            className={`min-h-[30px] rounded-lg border px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer touch-manipulation ${
                              grantPointsInput.trim() === String(preset)
                                ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                : 'border-[#E8B948]/70 bg-white text-[#7A560B] hover:bg-[#FBF3DC]'
                            }`}
                          >
                            +{preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    {grantError && (
                      <p className="rounded-lg border border-amber-300 bg-[#FEF7E6] px-3 py-1.5 text-xs font-medium text-[#7C4A03]">
                        {grantError}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="relative">
                        <Coins
                          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9A6F14]"
                          aria-hidden="true"
                        />
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={10000}
                          step={1}
                          required
                          aria-label={`Points to grant to ${acc.email}`}
                          value={grantPointsInput}
                          onChange={(e) => {
                            setGrantPointsInput(e.target.value);
                            if (grantError) setGrantError(null);
                          }}
                          placeholder="Points (1–10000)"
                          className="min-h-[38px] w-full rounded-xl border border-[#E8D7A7] bg-white pl-8 pr-3 py-2 font-mono text-xs font-bold text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <input
                          type="text"
                          maxLength={160}
                          aria-label={`Optional reason for granting points to ${acc.email}`}
                          value={grantReasonInput}
                          onChange={(e) => setGrantReasonInput(e.target.value)}
                          placeholder="السبب اختياري (مثال: مكافأة تشجيعية أو تعويض) · Optional reason"
                          className="min-h-[38px] w-full rounded-xl border border-[#E8D7A7] bg-white px-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={savingGrant}
                        onClick={() => {
                          setGrantTargetId(null);
                          setGrantError(null);
                        }}
                        className="min-h-[36px] rounded-xl border border-[#DCE5D3] bg-white px-3 py-1.5 text-xs font-semibold text-[#4A5543] hover:bg-[#EEF2E9] disabled:opacity-60 whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        إلغاء · Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingGrant}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60 whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        {savingGrant ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FACC15]" aria-hidden="true" />
                        ) : (
                          <Gift className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                        )}
                        <span>
                          {savingGrant
                            ? 'جاري المنح... · Granting'
                            : 'تأكيد المنح · Grant Points'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}

                {/* Inline Delete Confirmation (Protected against Primary Owner) */}
                {isDeleteConfirm && !acc.isPrimaryOwner && !isSelf && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-rose-900 min-w-0 flex-1">
                      Confirm removing <strong dir="ltr" className="inline-block break-all">{acc.email}</strong>?
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(null)}
                        className="min-h-[34px] rounded-lg border border-[#DCE5D3] bg-white px-3 py-1 font-semibold text-[#4A5543] hover:bg-[#FAFBF8] whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        إلغاء · Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmDelete(acc)}
                        className="min-h-[34px] rounded-lg bg-rose-700 px-3 py-1 font-semibold text-white hover:bg-rose-800 whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        تأكيد الحذف · Delete
                      </button>
                    </div>
                  </div>
                )}

                {/* Inline Admin Password Reset Form */}
                {isResetOpen && (
                  <form
                    onSubmit={(e) => handleSubmitAdminReset(e, acc)}
                    className="mt-3 rounded-xl border border-[#3B4D2B]/30 bg-[#FAFBF8] p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#2D3B22] min-w-0 flex-1">
                        Reset password for <span dir="ltr" className="inline-block underline break-all">{acc.email}</span>
                      </p>
                      <button
                        type="button"
                        aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                        onClick={() => setShowNewPassword((prev) => !prev)}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[#4A5543] hover:bg-[#EEF2E9] hover:text-[#2D3B22] whitespace-nowrap cursor-pointer"
                      >
                        {showNewPassword ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>إخفاء · Hide</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>إظهار · Show</span>
                          </>
                        )}
                      </button>
                    </div>

                    {resetError && (
                      <p className="rounded-lg border border-amber-300 bg-[#FEF7E6] px-3 py-1.5 text-xs font-medium text-[#7C4A03]">
                        {resetError}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="relative">
                        <Lock
                          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7861]"
                          aria-hidden="true"
                        />
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          required
                          minLength={MIN_PASSWORD_LENGTH}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder={`New password (min ${MIN_PASSWORD_LENGTH})`}
                          className="min-h-[38px] w-full rounded-xl border border-[#DCE5D3] bg-white pl-8 pr-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
                        />
                      </div>
                      <div className="relative">
                        <Lock
                          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7861]"
                          aria-hidden="true"
                        />
                        <input
                          type={showNewPassword ? 'text' : 'password'}
                          required
                          minLength={MIN_PASSWORD_LENGTH}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Confirm new password"
                          className="min-h-[38px] w-full rounded-xl border border-[#DCE5D3] bg-white pl-8 pr-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={savingReset}
                        onClick={() => setResetTargetId(null)}
                        className="min-h-[36px] rounded-xl border border-[#DCE5D3] bg-white px-3 py-1.5 text-xs font-semibold text-[#4A5543] hover:bg-[#EEF2E9] disabled:opacity-60 whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        إلغاء · Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingReset}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60 whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        {savingReset ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FACC15]" aria-hidden="true" />
                        ) : (
                          <KeyRound className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                        )}
                        <span>
                          {savingReset
                            ? 'جاري الحفظ... · Saving'
                            : 'حفظ كلمة المرور · Save'}
                        </span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
