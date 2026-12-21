import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpenText,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  MessageSquareText,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  AdminManagedAccount,
  AuthUser,
  FeedbackStatus,
  FeedbackType,
  Lesson,
  ProficiencyLevel,
  UserRole,
  VocabCard,
  WordAnalysis,
} from '../types/arabic';
import {
  runAdminHealthCheck,
  runFullAdminReScan,
  type AdminHealthSnapshot,
} from '../utils/adminDiagnostics';
import { stopAllAppAudio } from '../utils/audioManager';
import {
  isAdminUser,
  listAccountsForAdmin,
  listAccountsForAdminAsync,
} from '../utils/auth';
import { fetchUserFeedbackForAdmin } from '../utils/feedbackStore';
import { AdminDiagnosticsTab } from './admin/AdminDiagnosticsTab';
import { AdminDraftsTab } from './admin/AdminDraftsTab';
import { AdminFeedbackTab } from './admin/AdminFeedbackTab';
import { AdminUsersTab } from './admin/AdminUsersTab';

interface UserManagementModalProps {
  isOpen: boolean;
  currentUser: AuthUser | null;
  vocabCards: VocabCard[];
  analysisCache: Record<string, WordAnalysis>;
  pendingDrafts?: Lesson[];
  onApproveDraft?: (lessonId: string) => void;
  onEditDraft?: (updatedLesson: Lesson) => void;
  onDeleteDraft?: (lessonId: string) => void;
  onGenerateDailyDrafts?: () => Promise<void>;
  onGenerateMoreDrafts?: (options: {
    targetLevel: 'all' | ProficiencyLevel;
    count: number;
  }) => Promise<void>;
  generatingDailyDrafts?: boolean;
  dailyCurriculumNotice?: string | null;
  onVocabRepaired: (nextCards: VocabCard[]) => void;
  onAnalysisCacheRepaired: (nextCache: Record<string, WordAnalysis>) => void;
  onClose: () => void;
  onCurrentUserSynced?: (user: AuthUser | null) => void;
}

type AdminTab = 'users' | 'drafts' | 'feedback' | 'diagnostics';

const ADMIN_SECTIONS = [
  {
    id: 'users' as AdminTab,
    labelAr: 'المستخدمون',
    mobileLabelAr: 'المستخدمون',
    labelEn: 'Users & Roles',
    Icon: Users,
    descAr: 'إدارة الأدوار وصلاحيات الحسابات ومنح النقاط الرصيدية',
  },
  {
    id: 'drafts' as AdminTab,
    labelAr: 'المسودات',
    mobileLabelAr: 'المسودات',
    labelEn: 'Curriculum Drafts',
    Icon: BookOpenText,
    descAr: 'مراجعة وتعديل ونشر النصوص والدروس المقترحة',
  },
  {
    id: 'feedback' as AdminTab,
    labelAr: 'رسائل واقتراحات المستخدمين',
    mobileLabelAr: 'رسائل واقتراحات',
    labelEn: 'User Feedback',
    Icon: MessageSquareText,
    descAr: 'متابعة آراء ومقترحات وبلاغات الطلاب التقنية',
  },
  {
    id: 'diagnostics' as AdminTab,
    labelAr: 'الفحص والصحة',
    mobileLabelAr: 'الفحص',
    labelEn: 'Health & Diagnostics',
    Icon: Wrench,
    descAr: 'فحص الاتصال، كاش النظام، والإصلاح التلقائي للبيانات',
  },
] as const;

export type DiagnosticsSectionFilter = 'all' | 'alerts' | 'health' | 'repair' | 'testers';

export function UserManagementModal({
  isOpen,
  currentUser,
  vocabCards,
  analysisCache,
  pendingDrafts = [],
  onApproveDraft,
  onEditDraft,
  onDeleteDraft,
  onGenerateDailyDrafts,
  onGenerateMoreDrafts,
  generatingDailyDrafts = false,
  dailyCurriculumNotice,
  onVocabRepaired,
  onAnalysisCacheRepaired,
  onClose,
  onCurrentUserSynced,
}: UserManagementModalProps) {
  const [activeAdminTab, setActiveAdminTab] = useState<AdminTab>('users');
  const [resetSignal, setResetSignal] = useState(0);

  // Users & notifications state
  const [accounts, setAccounts] = useState<AdminManagedAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Smart Diagnostics & SQL modal state
  const [health, setHealth] = useState<AdminHealthSnapshot | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [lastScannedAt, setLastScannedAt] = useState<number | null>(null);
  const [showSqlViewer, setShowSqlViewer] = useState(false);
  const [newFeedbackCount, setNewFeedbackCount] = useState(0);

  // Unified Quick Search & Filter State across Admin sections
  const [usersSearch, setUsersSearch] = useState('');
  const [usersRoleFilter, setUsersRoleFilter] = useState<'all' | UserRole>('all');
  const [draftsSearch, setDraftsSearch] = useState('');
  const [draftsLevelFilter, setDraftsLevelFilter] = useState<'all' | ProficiencyLevel>('all');
  const [feedbackSearch, setFeedbackSearch] = useState('');
  const [feedbackStatusFilter, setFeedbackStatusFilter] = useState<'all' | FeedbackStatus>('all');
  const [feedbackTypeFilter, setFeedbackTypeFilter] = useState<'all' | FeedbackType>('all');
  const [diagnosticsSearch, setDiagnosticsSearch] = useState('');
  const [diagnosticsSectionFilter, setDiagnosticsSectionFilter] =
    useState<DiagnosticsSectionFilter>('all');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [draftToolsExpanded, setDraftToolsExpanded] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadList = async () => {
    if (!currentUser || !isAdminUser(currentUser)) {
      setAccounts([]);
      return;
    }
    try {
      setAccounts(listAccountsForAdmin(currentUser));
      const cloudAccounts = await listAccountsForAdminAsync(currentUser);
      setAccounts(cloudAccounts);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    }
  };

  const refreshHealth = () => {
    if (!currentUser || !isAdminUser(currentUser)) return;
    try {
      const snap = runAdminHealthCheck(currentUser, vocabCards, analysisCache);
      setHealth((prev) =>
        prev && (prev.serverRuntime || prev.geminiKeySource)
          ? {
              ...snap,
              apiKeyConfigured: prev.apiKeyConfigured,
              apiKeyMasked: prev.apiKeyMasked,
              apiKeyFormat: prev.apiKeyFormat,
              geminiKeySource: prev.geminiKeySource,
              serverRuntime: prev.serverRuntime,
              geminiStatusSummary: prev.geminiStatusSummary,
            }
          : snap
      );
      setLastScannedAt(snap.checkedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect system health.');
    }
  };

  const handleFullReScan = async () => {
    if (!currentUser || !isAdminUser(currentUser) || isScanning) return;
    setIsScanning(true);
    setError(null);
    try {
      const snap = await runFullAdminReScan(currentUser, vocabCards, analysisCache);
      setHealth(snap);
      setLastScannedAt(snap.checkedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to re-scan diagnostics.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleHealthSnapshotUpdate = (snap: AdminHealthSnapshot) => {
    setHealth(snap);
    setLastScannedAt(snap.checkedAt);
  };

  const handleCloseModal = () => {
    stopAllAppAudio();
    setShowSqlViewer(false);
    onClose();
  };

  const handleSwitchAdminTab = (nextTab: AdminTab) => {
    stopAllAppAudio();
    setActiveAdminTab(nextTab);
    if (nextTab === 'diagnostics') {
      void handleFullReScan();
    }
  };

  useEffect(() => {
    if (!isOpen || !isAdminUser(currentUser)) return;
    setNotice(null);
    setError(null);
    setIsScanning(false);
    setShowSqlViewer(false);
    setUsersSearch('');
    setUsersRoleFilter('all');
    setDraftsSearch('');
    setDraftsLevelFilter('all');
    setFeedbackSearch('');
    setFeedbackStatusFilter('all');
    setFeedbackTypeFilter('all');
    setDiagnosticsSearch('');
    setDiagnosticsSectionFilter('all');
    setSearchExpanded(false);
    setDraftToolsExpanded(false);
    setResetSignal((n) => n + 1);
    loadList();
    refreshHealth();
    void handleFullReScan();
    void fetchUserFeedbackForAdmin(currentUser).then((res) => {
      if (res.ok) {
        setNewFeedbackCount(res.items.filter((i) => i.status === 'new').length);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentUser?.id, currentUser?.role]);

  useEffect(() => {
    if (!isOpen) {
      stopAllAppAudio();
      setShowSqlViewer(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      stopAllAppAudio();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSqlViewer) {
          e.preventDefault();
          setShowSqlViewer(false);
          return;
        }
        stopAllAppAudio();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showSqlViewer, onClose]);

  // Strictly block rendering for non-admin users
  if (!isOpen || !currentUser || !isAdminUser(currentUser)) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182111]/65 p-2.5 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-panel-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseModal();
      }}
    >
      <div
        dir="rtl"
        className="animate-popover-in w-full max-w-6xl xl:max-w-[1260px] h-[95dvh] sm:h-[92dvh] rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Dark Olive Green Header with Lemon-Gold Accent */}
        <div className="relative overflow-hidden flex items-center justify-between gap-3 border-b border-[#3E522D] bg-[linear-gradient(135deg,#24301B_0%,#3B4D2B_100%)] px-4 sm:px-6 py-3.5 sm:py-4 text-[#FAFBF8] shrink-0">
          <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-30" />
          <div className="relative flex items-center gap-3 min-w-0 flex-1">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#FACC15]/60 bg-[#16200F] text-[#FACC15] shadow-xs">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2
                id="admin-panel-title"
                className="font-display text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-2"
              >
                <span dir="rtl" lang="ar" className="font-arabic-cairo text-[#FEF08A]">
                  لوحة الإدارة والفحص الذكي
                </span>
                <span className="text-xs font-normal text-[#DCE5D3]">· Admin Studio</span>
              </h2>
              <p className="hidden sm:block text-xs text-[#DCE5D3] leading-snug">
                Role management, curriculum review, user feedback, and system diagnostics.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            aria-label="Close admin panel"
            className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer touch-manipulation"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mobile Wrapped Tabs Strip (no clipped edges) */}
        <div className="lg:hidden border-b border-[#DCE5D3] bg-white px-3 py-2 shrink-0">
          <div
            role="tablist"
            aria-label="Admin sections mobile"
            className="flex flex-wrap items-center gap-1.5 w-full"
          >
            {ADMIN_SECTIONS.map((sec) => {
              const active = activeAdminTab === sec.id;
              const IconComp = sec.Icon;
              const badgeNum =
                sec.id === 'users'
                  ? accounts.length
                  : sec.id === 'drafts'
                    ? pendingDrafts.length
                    : sec.id === 'feedback'
                      ? newFeedbackCount
                      : null;

              return (
                <button
                  key={sec.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSwitchAdminTab(sec.id)}
                  className={`inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap touch-manipulation max-w-full ${
                    active
                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-xs'
                      : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#4A5543] hover:bg-[#EEF2E9]'
                  }`}
                >
                  <IconComp className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#FACC15]' : 'text-[#9A6F14]'}`} aria-hidden="true" />
                  <span dir="rtl" lang="ar" className="font-arabic-cairo">
                    {sec.mobileLabelAr}
                  </span>
                  {badgeNum !== null && badgeNum > 0 && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                        active ? 'bg-[#FACC15] text-[#1F2718]' : 'bg-[#2D3B22] text-[#FACC15]'
                      }`}
                    >
                      {badgeNum}
                    </span>
                  )}
                  {sec.id === 'diagnostics' && health && !isScanning && (
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        health.apiKeyConfigured ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Alerts Banner */}
        {(notice || error) && (
          <div className="border-b border-[#DCE5D3] bg-[#FAFBF8] px-4 sm:px-6 py-2 space-y-1.5 shrink-0">
            {notice && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-[#3B4D2B]/30 bg-[#EEF2E9] px-3 py-1.5 text-xs font-medium text-[#2D3B22]">
                <div className="flex items-start gap-2 min-w-0">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B4D2B]" aria-hidden="true" />
                  <span dir="auto" className="min-w-0">{notice}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  aria-label="Dismiss notice"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#4A5543] hover:bg-[#DCE5D3] hover:text-[#1F2718] cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
            {error && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-[#FEF7E6] px-3 py-1.5 text-xs font-medium text-[#7C4A03]">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span dir="auto" className="min-w-0">{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  aria-label="Dismiss error"
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-amber-800 hover:bg-amber-200/60 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Desktop Split Layout: Right Sidebar (Sections) + Left Content Area */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Right Sidebar (Desktop Navigation) */}
          <aside className="hidden lg:flex w-60 xl:w-64 shrink-0 flex-col border-e border-[#DCE5D3] bg-[#FAFBF8] p-3.5 space-y-2 overflow-y-auto">
            <div className="px-2 pb-2 border-b border-[#EEF2E9]">
              <p className="text-[11px] font-bold text-[#4A5543]">
                أقسام الإدارة · Sections
              </p>
            </div>

            <div role="tablist" aria-label="Admin sections desktop" className="space-y-1.5">
              {ADMIN_SECTIONS.map((sec) => {
                const active = activeAdminTab === sec.id;
                const IconComponent = sec.Icon;
                const badgeNum =
                  sec.id === 'users'
                    ? accounts.length
                    : sec.id === 'drafts'
                      ? pendingDrafts.length
                      : sec.id === 'feedback'
                        ? newFeedbackCount
                        : null;

                return (
                  <button
                    key={sec.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => handleSwitchAdminTab(sec.id)}
                    className={`w-full rounded-xl border p-3 text-right transition-all cursor-pointer flex items-start gap-3 touch-manipulation ${
                      active
                        ? 'border-[#2D3B22] bg-[#2D3B22] text-white shadow-xs'
                        : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]/60'
                    }`}
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                        active
                          ? 'border-[#FACC15]/50 bg-[#16200F] text-[#FACC15]'
                          : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#9A6F14]'
                      }`}
                    >
                      <IconComponent className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold">
                          {sec.labelAr}
                        </span>
                        {badgeNum !== null && badgeNum > 0 && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                              active ? 'bg-[#FACC15] text-[#1F2718]' : 'bg-[#2D3B22] text-[#FACC15]'
                            }`}
                          >
                            {badgeNum}
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-[11px] leading-snug line-clamp-1 ${
                          active ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                        }`}
                      >
                        {sec.descAr}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Read-Only API Key & Server Status Check Widget */}
            <div className="mt-auto pt-2 border-t border-[#EEF2E9]">
              <button
                type="button"
                onClick={() => handleSwitchAdminTab('diagnostics')}
                className="w-full rounded-xl border border-[#DCE5D3] bg-white p-2.5 text-right hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]/50 transition-colors cursor-pointer space-y-1.5 touch-manipulation"
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#2D3B22]">
                    <KeyRound className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                    <span dir="rtl" lang="ar" className="font-arabic-cairo">
                      فحص مفتاح API
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isScanning
                        ? 'bg-[#EEF2E9] text-[#4A5543]'
                        : health?.apiKeyConfigured
                          ? 'bg-[#EEF2E9] text-[#2D3B22]'
                          : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {isScanning
                      ? 'جاري الفحص...'
                      : health?.apiKeyConfigured
                        ? 'متصل · Ready'
                        : 'مفقود · Missing'}
                  </span>
                </div>
                <p className="text-[10px] text-[#5A6552] truncate font-mono" dir="ltr">
                  {health?.apiKeyMasked || 'Checking GEMINI_API_KEY...'}
                </p>
              </button>
            </div>
          </aside>

          {/* Left Main Details & Tools Workspace */}
          <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#FAFBF8] overflow-hidden">
            {/* Compact Top Toolbar: Expandable Search Icon + Contextual Filters + Tools */}
            {(() => {
              const activeQuery =
                activeAdminTab === 'users'
                  ? usersSearch
                  : activeAdminTab === 'drafts'
                    ? draftsSearch
                    : activeAdminTab === 'feedback'
                      ? feedbackSearch
                      : diagnosticsSearch;

              const setActiveQuery = (nextVal: string) => {
                if (activeAdminTab === 'users') setUsersSearch(nextVal);
                else if (activeAdminTab === 'drafts') setDraftsSearch(nextVal);
                else if (activeAdminTab === 'feedback') setFeedbackSearch(nextVal);
                else setDiagnosticsSearch(nextVal);
              };

              const searchPlaceholder =
                activeAdminTab === 'users'
                  ? 'بحث في المستخدمين... · Search users'
                  : activeAdminTab === 'drafts'
                    ? 'بحث في المسودات... · Search drafts'
                    : activeAdminTab === 'feedback'
                      ? 'بحث في الرسائل... · Search feedback'
                      : 'بحث في الفحص... · Search diagnostics';

              const isSearchOpen = searchExpanded || activeQuery.trim().length > 0;

              const handleExpandSearch = () => {
                setSearchExpanded(true);
                window.requestAnimationFrame(() => {
                  searchInputRef.current?.focus();
                });
              };

              const hasActiveFilter =
                activeQuery.trim().length > 0 ||
                (activeAdminTab === 'users' && usersRoleFilter !== 'all') ||
                (activeAdminTab === 'drafts' && draftsLevelFilter !== 'all') ||
                (activeAdminTab === 'feedback' &&
                  (feedbackStatusFilter !== 'all' || feedbackTypeFilter !== 'all')) ||
                (activeAdminTab === 'diagnostics' && diagnosticsSectionFilter !== 'all');

              const clearActiveFilters = () => {
                setActiveQuery('');
                setSearchExpanded(false);
                if (activeAdminTab === 'users') setUsersRoleFilter('all');
                else if (activeAdminTab === 'drafts') setDraftsLevelFilter('all');
                else if (activeAdminTab === 'feedback') {
                  setFeedbackStatusFilter('all');
                  setFeedbackTypeFilter('all');
                } else {
                  setDiagnosticsSectionFilter('all');
                }
              };

              return (
                <div className="border-b border-[#DCE5D3] bg-white px-3 sm:px-5 py-2.5 shrink-0">
                  <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                    {/* Prominent Search Icon Button + Compact Expandable Input */}
                    <div
                      className={`inline-flex w-full sm:w-auto items-center rounded-xl border bg-[#FAFBF8] p-0.5 transition-all duration-150 ${
                        isSearchOpen
                          ? 'border-[#3B4D2B] ring-2 ring-[#FACC15]/35 bg-white max-w-full'
                          : 'border-[#DCE5D3] hover:border-[#3B4D2B]/50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={handleExpandSearch}
                        aria-label="Open search input"
                        title="بحث سريع · Quick Search"
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B] shadow-2xs transition-colors cursor-pointer touch-manipulation"
                      >
                        <Search className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      <input
                        ref={searchInputRef}
                        type="search"
                        dir="auto"
                        aria-label={searchPlaceholder}
                        value={activeQuery}
                        onFocus={() => setSearchExpanded(true)}
                        onBlur={() => {
                          if (!activeQuery.trim()) {
                            setSearchExpanded(false);
                          }
                        }}
                        onChange={(e) => setActiveQuery(e.target.value)}
                        placeholder={isSearchOpen ? searchPlaceholder : 'بحث...'}
                        className={`h-8 bg-transparent px-2 text-xs text-[#1F2718] placeholder:text-[#6B7861] focus:outline-none transition-all duration-150 min-w-0 flex-1 sm:flex-none ${
                          isSearchOpen
                            ? 'sm:w-56 md:w-64'
                            : 'sm:w-20 cursor-pointer'
                        }`}
                      />

                      {activeQuery.trim().length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveQuery('');
                            searchInputRef.current?.focus();
                          }}
                          aria-label="Clear search query"
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718] cursor-pointer"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    {/* Contextual Quick Filters per Section */}
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0 w-full sm:w-auto sm:flex-1">
                    {activeAdminTab === 'users' && (
                      <div role="group" aria-label="Filter users by role" className="grid w-full grid-cols-4 gap-1 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
                        {(
                          [
                            { id: 'all', labelAr: 'الكل', count: accounts.length },
                            {
                              id: 'admin',
                              labelAr: 'أدمن',
                              count: accounts.filter((a) => a.role === 'admin').length,
                            },
                            {
                              id: 'moderator',
                              labelAr: 'مشرف',
                              count: accounts.filter((a) => a.role === 'moderator').length,
                            },
                            {
                              id: 'student',
                              labelAr: 'طالب',
                              count: accounts.filter((a) => a.role === 'student').length,
                            },
                          ] as const
                        ).map((pill) => {
                          const active = usersRoleFilter === pill.id;
                          return (
                            <button
                              key={pill.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setUsersRoleFilter(pill.id)}
                              className={`inline-flex min-h-[32px] min-w-0 items-center justify-center gap-0.5 sm:gap-1 rounded-lg border px-1.5 sm:px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer tabular-nums touch-manipulation ${
                                active
                                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                  : 'border-[#DCE5D3] bg-white text-[#4A5543] hover:bg-[#EEF2E9]'
                              }`}
                            >
                              <span className="font-arabic-cairo">{pill.labelAr}</span>
                              <span className="font-mono text-[10px] opacity-85">({pill.count})</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {activeAdminTab === 'drafts' && (
                      <div role="group" aria-label="Filter drafts by level" className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            { id: 'all', labelAr: 'الكل', count: pendingDrafts.length },
                            {
                              id: 'beginner',
                              labelAr: 'مبتدئ',
                              count: pendingDrafts.filter((d) => d.level === 'beginner').length,
                            },
                            {
                              id: 'intermediate',
                              labelAr: 'متوسط',
                              count: pendingDrafts.filter((d) => d.level === 'intermediate').length,
                            },
                            {
                              id: 'advanced',
                              labelAr: 'متقدم',
                              count: pendingDrafts.filter((d) => d.level === 'advanced').length,
                            },
                          ] as const
                        ).map((pill) => {
                          const active = draftsLevelFilter === pill.id;
                          return (
                            <button
                              key={pill.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setDraftsLevelFilter(pill.id)}
                              className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer tabular-nums touch-manipulation ${
                                active
                                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                  : 'border-[#DCE5D3] bg-white text-[#4A5543] hover:bg-[#EEF2E9]'
                              }`}
                            >
                              <span className="font-arabic-cairo">{pill.labelAr}</span>
                              <span className="font-mono text-[10px] opacity-85">({pill.count})</span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {activeAdminTab === 'feedback' && (
                      <>
                        <div role="group" aria-label="Filter feedback by status" className="flex flex-wrap items-center gap-1">
                          {(
                            [
                              { id: 'all', labelAr: 'كل الحالات' },
                              { id: 'new', labelAr: 'جديد' },
                              { id: 'resolved', labelAr: 'تمت المراجعة' },
                            ] as const
                          ).map((pill) => {
                            const active = feedbackStatusFilter === pill.id;
                            return (
                              <button
                                key={pill.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setFeedbackStatusFilter(pill.id)}
                                className={`inline-flex min-h-[30px] items-center rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                                  active
                                    ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                    : 'border-[#DCE5D3] bg-white text-[#4A5543] hover:bg-[#EEF2E9]'
                                }`}
                              >
                                <span className="font-arabic-cairo">{pill.labelAr}</span>
                              </button>
                            );
                          })}
                        </div>

                        <span aria-hidden="true" className="hidden sm:inline h-4 w-px bg-[#DCE5D3]" />

                        <div role="group" aria-label="Filter feedback by type" className="flex flex-wrap items-center gap-1">
                          {(
                            [
                              { id: 'all', labelAr: 'كل الأنواع' },
                              { id: 'suggestion', labelAr: 'اقتراح' },
                              { id: 'bug', labelAr: 'مشكلة تقنية' },
                              { id: 'note', labelAr: 'ملاحظة' },
                            ] as const
                          ).map((pill) => {
                            const active = feedbackTypeFilter === pill.id;
                            return (
                              <button
                                key={pill.id}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setFeedbackTypeFilter(pill.id)}
                                className={`inline-flex min-h-[30px] items-center rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                                  active
                                    ? 'border-[#D4A338] bg-[#FBF3DC] text-[#7A560B] font-bold'
                                    : 'border-[#DCE5D3] bg-white text-[#4A5543] hover:bg-[#EEF2E9]'
                                }`}
                              >
                                <span className="font-arabic-cairo">{pill.labelAr}</span>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {activeAdminTab === 'diagnostics' && (
                      <div role="group" aria-label="Filter diagnostics sections" className="flex flex-wrap items-center gap-1">
                        {(
                          [
                            { id: 'all', labelAr: 'الكل' },
                            { id: 'alerts', labelAr: 'التنبيهات فقط' },
                            { id: 'health', labelAr: 'بطاقات الصحة' },
                            { id: 'repair', labelAr: 'الإصلاح التلقائي' },
                            { id: 'testers', labelAr: 'الاختبار المباشر' },
                          ] as const
                        ).map((pill) => {
                          const active = diagnosticsSectionFilter === pill.id;
                          return (
                            <button
                              key={pill.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setDiagnosticsSectionFilter(pill.id)}
                              className={`inline-flex min-h-[30px] items-center rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap cursor-pointer touch-manipulation ${
                                active
                                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                  : 'border-[#DCE5D3] bg-white text-[#4A5543] hover:bg-[#EEF2E9]'
                              }`}
                            >
                              <span className="font-arabic-cairo">{pill.labelAr}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {hasActiveFilter && (
                      <button
                        type="button"
                        onClick={clearActiveFilters}
                        className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg border border-[#E5CE8F] bg-[#FBF3DC] px-2.5 py-1 text-[11px] font-bold text-[#7A560B] hover:bg-[#F5E7BC] transition-colors whitespace-nowrap cursor-pointer touch-manipulation"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span className="font-arabic-cairo">مسح · Clear</span>
                      </button>
                    )}

                    {/* Generation Tools Toggle right in the compact Drafts top strip */}
                    {activeAdminTab === 'drafts' && (
                      <div className="flex items-center gap-1.5 ms-auto shrink-0">
                        {generatingDailyDrafts && (
                          <Loader2
                            className="h-3.5 w-3.5 shrink-0 animate-spin text-[#9A6F14]"
                            aria-hidden="true"
                          />
                        )}
                        <button
                          type="button"
                          aria-expanded={draftToolsExpanded}
                          title={
                            draftToolsExpanded
                              ? 'إخفاء أدوات التوليد · Hide Tools'
                              : 'أدوات التوليد · Tools'
                          }
                          onClick={() => setDraftToolsExpanded((prev) => !prev)}
                          className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-all whitespace-nowrap cursor-pointer touch-manipulation ${
                            draftToolsExpanded
                              ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                              : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]'
                          }`}
                        >
                          <Sparkles
                            className={`h-3 w-3 ${
                              draftToolsExpanded ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                            }`}
                            aria-hidden="true"
                          />
                          <span dir="rtl" lang="ar" className="font-arabic-cairo">
                            أدوات التوليد · Tools
                          </span>
                          {draftToolsExpanded ? (
                            <ChevronUp className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3 w-3" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    )}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Tab 1: Users */}
            {activeAdminTab === 'users' && (
              <AdminUsersTab
                currentUser={currentUser}
                accounts={accounts}
                resetSignal={resetSignal}
                externalSearchQuery={usersSearch}
                externalRoleFilter={usersRoleFilter}
                hideInlineToolbar
                onAccountsChange={setAccounts}
                onCurrentUserSynced={onCurrentUserSynced}
                onNotice={setNotice}
                onError={setError}
              />
            )}

            {/* Tab 2: Drafts */}
            {activeAdminTab === 'drafts' && (
              <AdminDraftsTab
                pendingDrafts={pendingDrafts}
                analysisCache={analysisCache}
                resetSignal={resetSignal}
                externalSearchQuery={draftsSearch}
                externalLevelFilter={draftsLevelFilter}
                hideInlineLevelFilter
                hideInlineTopStrip
                externalToolsExpanded={draftToolsExpanded}
                onExternalToolsExpandedChange={setDraftToolsExpanded}
                generatingDailyDrafts={generatingDailyDrafts}
                dailyCurriculumNotice={dailyCurriculumNotice}
                onApproveDraft={onApproveDraft}
                onEditDraft={onEditDraft}
                onDeleteDraft={onDeleteDraft}
                onGenerateDailyDrafts={onGenerateDailyDrafts}
                onGenerateMoreDrafts={onGenerateMoreDrafts}
                onNotice={setNotice}
              />
            )}

            {/* Tab 3: Feedback */}
            {activeAdminTab === 'feedback' && (
              <AdminFeedbackTab
                currentUser={currentUser}
                resetSignal={resetSignal}
                externalSearchQuery={feedbackSearch}
                externalStatusFilter={feedbackStatusFilter}
                externalTypeFilter={feedbackTypeFilter}
                onNotice={setNotice}
                onError={setError}
                onNewCountChange={setNewFeedbackCount}
              />
            )}

            {/* Tab 4: Diagnostics */}
            {activeAdminTab === 'diagnostics' && health && (
              <AdminDiagnosticsTab
                currentUser={currentUser}
                vocabCards={vocabCards}
                analysisCache={analysisCache}
                health={health}
                isScanning={isScanning}
                lastScannedAt={lastScannedAt}
                resetSignal={resetSignal}
                externalSearchQuery={diagnosticsSearch}
                externalSectionFilter={diagnosticsSectionFilter}
                showSqlViewer={showSqlViewer}
                onShowSqlViewerChange={setShowSqlViewer}
                onRefreshHealth={refreshHealth}
                onFullReScan={handleFullReScan}
                onHealthSnapshotUpdate={handleHealthSnapshotUpdate}
                onVocabRepaired={onVocabRepaired}
                onAnalysisCacheRepaired={onAnalysisCacheRepaired}
                onError={setError}
              />
            )}
          </main>
        </div>
      </div>
    </div>
  );
}
