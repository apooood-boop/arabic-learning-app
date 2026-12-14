import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpenText,
  CheckCircle2,
  MessageSquareText,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  AdminManagedAccount,
  AuthUser,
  Lesson,
  ProficiencyLevel,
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
    labelEn: 'Users & Roles',
    Icon: Users,
    descAr: 'إدارة الأدوار وصلاحيات الحسابات ومنح النقاط الرصيدية',
  },
  {
    id: 'drafts' as AdminTab,
    labelAr: 'المسودات',
    labelEn: 'Curriculum Drafts',
    Icon: BookOpenText,
    descAr: 'مراجعة وتعديل ونشر النصوص والدروس المقترحة',
  },
  {
    id: 'feedback' as AdminTab,
    labelAr: 'الرسائل والملاحظات',
    labelEn: 'User Feedback & Notes',
    Icon: MessageSquareText,
    descAr: 'متابعة آراء وملاحظات ومشاكل الطلاب التقنية',
  },
  {
    id: 'diagnostics' as AdminTab,
    labelAr: 'الفحص والصحة',
    labelEn: 'Health & Diagnostics',
    Icon: Wrench,
    descAr: 'فحص الاتصال، كاش النظام، والإصلاح التلقائي للبيانات',
  },
] as const;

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
      setHealth(snap);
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
    setResetSignal((n) => n + 1);
    loadList();
    refreshHealth();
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

  const currentSectionMeta = ADMIN_SECTIONS.find((s) => s.id === activeAdminTab) || ADMIN_SECTIONS[0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182111]/65 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-panel-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseModal();
      }}
    >
      <div className="animate-popover-in w-full max-w-6xl h-[94dvh] sm:h-[90dvh] rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden flex flex-col">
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

        {/* Mobile Horizontal Scrollable Tabs Strip */}
        <div className="lg:hidden border-b border-[#DCE5D3] bg-white px-3 py-2 shrink-0 overflow-x-auto no-scrollbar">
          <div role="tablist" aria-label="Admin sections mobile" className="flex items-center gap-1.5 min-w-max">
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
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer whitespace-nowrap touch-manipulation ${
                    active
                      ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-xs'
                      : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#4A5543] hover:bg-[#EEF2E9]'
                  }`}
                >
                  <IconComp className={`h-3.5 w-3.5 ${active ? 'text-[#FACC15]' : 'text-[#9A6F14]'}`} aria-hidden="true" />
                  <span dir="rtl" lang="ar" className="font-arabic-cairo">
                    {sec.labelAr}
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
          <aside className="hidden lg:flex w-72 shrink-0 flex-col border-e border-[#DCE5D3] bg-[#FAFBF8] p-4 space-y-2 overflow-y-auto">
            <div className="px-2 pb-2 border-b border-[#EEF2E9]">
              <p className="text-[11px] font-bold text-[#4A5543]">
                أقسام لوحة الإدارة · Control Center
              </p>
              <p className="text-[10px] text-[#6B7861]">
                Select an administrative section below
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
          </aside>

          {/* Left Main Details & Tools Workspace */}
          <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#FAFBF8] overflow-hidden">
            {/* Section Header */}
            <div className="border-b border-[#DCE5D3] bg-white px-4 sm:px-6 py-3 shrink-0 flex items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EEF2E9] text-[#2D3B22] border border-[#DCE5D3]">
                  <currentSectionMeta.Icon className="h-4 w-4 text-[#9A6F14]" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-sm sm:text-base font-bold text-[#1F2718] truncate">
                    {currentSectionMeta.labelAr}
                  </h3>
                  <p className="text-[11px] text-[#5A6552] truncate">
                    {currentSectionMeta.labelEn} · {currentSectionMeta.descAr}
                  </p>
                </div>
              </div>
            </div>

            {/* Tab 1: Users */}
            {activeAdminTab === 'users' && (
              <AdminUsersTab
                currentUser={currentUser}
                accounts={accounts}
                resetSignal={resetSignal}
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
