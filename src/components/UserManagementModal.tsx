import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpenText,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCopy,
  Crown,
  Database,
  Eye,
  EyeOff,
  FileCode,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  User as UserIcon,
  Users,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import {
  AdminManagedAccount,
  AuthUser,
  Lesson,
  ProficiencyLevel,
  UserRole,
  VocabCard,
  WordAnalysis,
} from '../types/arabic';
import {
  formatDiagnosticReportText,
  pingGeminiApiStatus,
  pingSupabaseApiStatus,
  runAdminHealthCheck,
  runAdminVocabTranslationRepair,
  runAutoDataAndCacheRepair,
  runFullAdminReScan,
  testAudioPlaybackTool,
  testTranslationTool,
  testVocabEditAndCacheTool,
  type AdminHealthSnapshot,
  type AutoRepairReport,
  type LiveToolTestResult,
  type TranslationRepairProgress,
  type TranslationRepairSummary,
} from '../utils/adminDiagnostics';
import { isCardMissingOrPlaceholderTranslation } from '../utils/vocabTranslationRepair';
import {
  applySmartPartialTashkeel,
  clearAllArabicAudioCaches,
  countArabicWords,
  formatMinimalArabicRoot,
  inferArabicWordType,
  normalizeArabicWord,
  normalizeStandaloneArabicKey,
  normalizeStandaloneVocabWord,
  speakArabic,
  stopArabicSpeech,
  tokenizeArabicParagraph,
} from '../utils/arabic';
import {
  getGeminiApiKeyInfo,
  setAdminGeminiApiKeyOverride,
  type GeminiApiKeyInfo,
} from '../utils/geminiAuth';
import {
  analyzeArabicWordClient,
  clearGeminiCooldowns,
  clearGeminiResponseCaches,
  hasInstantLexiconMatch,
} from '../utils/geminiClient';
import {
  adminDeleteUser,
  adminResetUserPassword,
  adminUpdateUserRole,
  getActiveUser,
  getUserInitials,
  isAdminUser,
  listAccountsForAdmin,
  listAccountsForAdminAsync,
  MIN_PASSWORD_LENGTH,
} from '../utils/auth';
import { LESSONS_RLS_FIX_SQL, SUPABASE_SCHEMA_SQL } from '../db/supabaseSchemaString';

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

type AdminTab = 'users' | 'drafts' | 'diagnostics';

const DRAFT_LEVEL_LABELS: Record<ProficiencyLevel, { ar: string; en: string }> = {
  beginner: { ar: 'مبتدئ', en: 'Beginner' },
  intermediate: { ar: 'متوسط', en: 'Intermediate' },
  advanced: { ar: 'متقدم', en: 'Advanced' },
};

const ROLE_LABELS: Record<UserRole, { ar: string; en: string }> = {
  student: { ar: 'طالب', en: 'Student' },
  moderator: { ar: 'مشرف', en: 'Moderator' },
  admin: { ar: 'أدمن', en: 'Admin' },
};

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
  const [draftLevelFilter, setDraftLevelFilter] = useState<'all' | ProficiencyLevel>('all');
  const [moreTargetLevel, setMoreTargetLevel] = useState<'all' | ProficiencyLevel>('all');
  const [moreCount, setMoreCount] = useState<number>(1);
  const [generationControlsExpanded, setGenerationControlsExpanded] = useState(false);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [inspectedWordRaw, setInspectedWordRaw] = useState<string | null>(null);
  const [localWordAnalyses, setLocalWordAnalyses] = useState<Record<string, WordAnalysis>>({});
  const [inspectingWordLoading, setInspectingWordLoading] = useState(false);
  const [isSpeakingDraft, setIsSpeakingDraft] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [draftTitleArInput, setDraftTitleArInput] = useState('');
  const [draftTitleEnInput, setDraftTitleEnInput] = useState('');
  const [draftLevelInput, setDraftLevelInput] = useState<ProficiencyLevel>('beginner');
  const [draftDescriptionInput, setDraftDescriptionInput] = useState('');
  const [draftTextArInput, setDraftTextArInput] = useState('');
  const [draftDeleteConfirmId, setDraftDeleteConfirmId] = useState<string | null>(null);

  // Users & Roles state
  const [accounts, setAccounts] = useState<AdminManagedAccount[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Inline password reset & delete confirmation per user row
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [savingReset, setSavingReset] = useState(false);

  // Primary Admin Gemini API Key Manager state
  const isPrimaryAdmin =
    currentUser?.email?.toLowerCase() === 'apooood@gmail.com' && currentUser?.role === 'admin';
  const [apiKeyInfo, setApiKeyInfo] = useState<GeminiApiKeyInfo>(() => getGeminiApiKeyInfo());
  const [customApiKeyInput, setCustomApiKeyInput] = useState('');
  const [showCustomApiKey, setShowCustomApiKey] = useState(false);
  const [savingApiKey, setSavingApiKey] = useState(false);
  const [apiKeyMessage, setApiKeyMessage] = useState<string | null>(null);

  const refreshApiKeyInfo = () => {
    setApiKeyInfo(getGeminiApiKeyInfo());
  };

  const handleSaveApiKeyOverride = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = customApiKeyInput.trim();
    if (!trimmed) {
      setApiKeyMessage('الرجاء إدخال مفتاح صالح · Please enter a valid API key.');
      return;
    }
    setSavingApiKey(true);
    setApiKeyMessage(null);
    try {
      setAdminGeminiApiKeyOverride(trimmed);
      clearGeminiCooldowns();
      clearAllArabicAudioCaches();
      refreshApiKeyInfo();
      setCustomApiKeyInput('');
      setApiKeyMessage('تم حفظ مفتاح Gemini المخصص بنجاح! · Custom Gemini API key saved successfully.');
      refreshHealth();
    } catch (err) {
      setApiKeyMessage(err instanceof Error ? err.message : 'Failed to save API key override.');
    } finally {
      setSavingApiKey(false);
    }
  };

  const handleResetToEnvApiKey = () => {
    setApiKeyMessage(null);
    try {
      setAdminGeminiApiKeyOverride(null);
      clearGeminiCooldowns();
      clearAllArabicAudioCaches();
      refreshApiKeyInfo();
      setCustomApiKeyInput('');
      setApiKeyMessage('تم العودة إلى مفتاح البيئة الافتراضي · Reset to environment variable key.');
      refreshHealth();
    } catch (err) {
      setApiKeyMessage(err instanceof Error ? err.message : 'Failed to reset API key.');
    }
  };

  const handleResetCooldownAndTest = async () => {
    setApiKeyMessage(null);
    try {
      clearGeminiResponseCaches();
      clearAllArabicAudioCaches();
      refreshApiKeyInfo();
      setApiKeyMessage('تم مسح وقت الانتظار (Cooldown) وجاري اختبار الاتصال...');
      refreshHealth();
      await handleRunGeminiPing();
    } catch (err) {
      setApiKeyMessage(err instanceof Error ? err.message : 'Failed to reset cooldown & test.');
    }
  };

  // Smart Diagnostics & Repair state
  const [health, setHealth] = useState<AdminHealthSnapshot | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [lastScannedAt, setLastScannedAt] = useState<number | null>(null);
  const [repairReport, setRepairReport] = useState<AutoRepairReport | null>(null);
  const [repairingTranslations, setRepairingTranslations] = useState(false);
  const [translationRepairProgress, setTranslationRepairProgress] =
    useState<TranslationRepairProgress | null>(null);
  const [translationRepairSummary, setTranslationRepairSummary] =
    useState<TranslationRepairSummary | null>(null);
  const [testWordInput, setTestWordInput] = useState('المَكْتَبَةِ');
  const [testResults, setTestResults] = useState<LiveToolTestResult[]>([]);
  const [runningTest, setRunningTest] = useState<
    'gemini_ping' | 'supabase_ping' | 'translation' | 'audio' | 'vocab_edit_cache' | null
  >(null);
  const [copiedReport, setCopiedReport] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedLessonsRlsSql, setCopiedLessonsRlsSql] = useState(false);
  const [showSqlViewer, setShowSqlViewer] = useState(false);

  const loadList = async () => {
    if (!currentUser || !isAdminUser(currentUser)) {
      setAccounts([]);
      return;
    }
    try {
      // First populate instantly from local cache
      setAccounts(listAccountsForAdmin(currentUser));
      // Then sync fresh from cloud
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

  useEffect(() => {
    if (!isOpen || !isAdminUser(currentUser)) return;
    setSearchQuery('');
    setNotice(null);
    setError(null);
    setResetTargetId(null);
    setDeleteConfirmId(null);
    setNewPassword('');
    setConfirmPassword('');
    setResetError(null);
    setRepairReport(null);
    setCopiedReport(false);
    setIsScanning(false);
    setEditingDraftId(null);
    setDraftDeleteConfirmId(null);
    loadList();
    refreshHealth();
    refreshApiKeyInfo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, currentUser?.id, currentUser?.role]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (acc) =>
        acc.name.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.role.toLowerCase().includes(q) ||
        ROLE_LABELS[acc.role].ar.includes(q)
    );
  }, [accounts, searchQuery]);

  const filteredDrafts = useMemo(() => {
    if (draftLevelFilter === 'all') return pendingDrafts;
    return pendingDrafts.filter((d) => d.level === draftLevelFilter);
  }, [pendingDrafts, draftLevelFilter]);

  const activeDraft = useMemo(() => {
    if (filteredDrafts.length === 0) return null;
    if (selectedDraftId) {
      const match = filteredDrafts.find((d) => d.id === selectedDraftId);
      if (match) return match;
    }
    return filteredDrafts[0];
  }, [filteredDrafts, selectedDraftId]);

  const activeDraftIndex = useMemo(() => {
    if (!activeDraft) return -1;
    return filteredDrafts.findIndex((d) => d.id === activeDraft.id);
  }, [filteredDrafts, activeDraft]);

  const extractedDraftWords = useMemo(() => {
    if (!activeDraft) return [] as Array<{ raw: string; normalized: string; key: string }>;
    const seen = new Set<string>();
    const results: Array<{ raw: string; normalized: string; key: string }> = [];
    const formatted = applySmartPartialTashkeel(activeDraft.textAr);
    const paragraphs = formatted.split(/\n+/);
    paragraphs.forEach((p, pIdx) => {
      const tokens = tokenizeArabicParagraph(p, pIdx);
      for (const tok of tokens) {
        if (!tok.isArabicWord || !tok.core) continue;
        const standalone = normalizeStandaloneVocabWord(tok.core) || tok.core;
        const bareKey = normalizeStandaloneArabicKey(standalone);
        if (!bareKey || seen.has(bareKey)) continue;
        // Skip ultra-short 1-2 char particles when there are richer content words
        if (bareKey.length <= 2 && results.length >= 4) continue;
        seen.add(bareKey);
        results.push({
          raw: tok.core,
          normalized: standalone,
          key: bareKey,
        });
        if (results.length >= 16) return;
      }
    });
    return results;
  }, [activeDraft]);

  const activeInspectedWord = useMemo(() => {
    if (!activeDraft) return null;
    if (inspectedWordRaw) {
      const standalone = normalizeStandaloneVocabWord(inspectedWordRaw) || inspectedWordRaw;
      return {
        raw: inspectedWordRaw,
        normalized: standalone,
        key: normalizeStandaloneArabicKey(standalone),
      };
    }
    return extractedDraftWords[0] ?? null;
  }, [activeDraft, inspectedWordRaw, extractedDraftWords]);

  const findCachedWordAnalysis = (rawWord: string): WordAnalysis | null => {
    const standalone = normalizeStandaloneVocabWord(rawWord) || rawWord;
    const keysToTry = [
      rawWord,
      standalone,
      normalizeArabicWord(rawWord),
      normalizeStandaloneArabicKey(rawWord),
      normalizeStandaloneArabicKey(standalone),
    ].filter(Boolean);

    for (const k of keysToTry) {
      if (localWordAnalyses[k]) return localWordAnalyses[k];
      if (analysisCache[k]) return analysisCache[k];
    }

    const bareTarget = normalizeStandaloneArabicKey(standalone);
    for (const entry of Object.values(localWordAnalyses)) {
      if (normalizeStandaloneArabicKey(entry.word) === bareTarget) return entry;
    }
    for (const entry of Object.values(analysisCache)) {
      if (normalizeStandaloneArabicKey(entry.word) === bareTarget) return entry;
    }
    return null;
  };

  const activeInspectedAnalysis = activeInspectedWord
    ? findCachedWordAnalysis(activeInspectedWord.raw)
    : null;

  const handleInspectDraftWord = async (rawCore: string, forceLookup = false) => {
    setInspectedWordRaw(rawCore);
    if (!activeDraft) return;
    const existing = findCachedWordAnalysis(rawCore);
    if (existing) return;
    if (!forceLookup && !hasInstantLexiconMatch(rawCore)) return;

    setInspectingWordLoading(true);
    try {
      const result = await analyzeArabicWordClient({
        word: rawCore,
        contextSentence: activeDraft.textAr,
        level: activeDraft.level,
      });
      const bareKey = normalizeStandaloneArabicKey(
        normalizeStandaloneVocabWord(rawCore) || rawCore
      );
      setLocalWordAnalyses((prev) => ({
        ...prev,
        [bareKey]: result,
        [rawCore]: result,
      }));
    } finally {
      setInspectingWordLoading(false);
    }
  };

  useEffect(() => {
    setInspectedWordRaw(null);
    setDraftDeleteConfirmId(null);
    stopArabicSpeech();
    setIsSpeakingDraft(false);
  }, [activeDraft?.id]);

  useEffect(() => {
    if (!isOpen) {
      stopArabicSpeech();
      setIsSpeakingDraft(false);
    } else {
      setGenerationControlsExpanded(false);
    }
  }, [isOpen]);

  const missingTranslationCount = useMemo(
    () => vocabCards.filter((c) => isCardMissingOrPlaceholderTranslation(c)).length,
    [vocabCards]
  );

  const startEditDraft = (draft: Lesson) => {
    setDraftDeleteConfirmId(null);
    setEditingDraftId(draft.id);
    setDraftTitleArInput(draft.titleAr);
    setDraftTitleEnInput(draft.titleEn);
    setDraftLevelInput(draft.level);
    setDraftDescriptionInput(draft.description);
    setDraftTextArInput(draft.textAr);
  };

  const handleSaveEditedDraft = (draft: Lesson, publishImmediately: boolean) => {
    const cleanTextAr = applySmartPartialTashkeel(draftTextArInput.trim() || draft.textAr);
    const cleanTitleAr = applySmartPartialTashkeel(draftTitleArInput.trim() || draft.titleAr);
    const cleanTitleEn = draftTitleEnInput.trim() || draft.titleEn;
    const cleanDesc = draftDescriptionInput.trim() || draft.description;
    const words = countArabicWords(cleanTextAr);

    const updated: Lesson = {
      ...draft,
      titleAr: cleanTitleAr,
      titleEn: cleanTitleEn,
      level: draftLevelInput,
      description: cleanDesc,
      textAr: cleanTextAr,
      readingTimeMinutes: Math.max(1, Math.ceil((words || 45) / 35)),
      status: publishImmediately ? 'published' : 'draft',
      isPublic: publishImmediately ? true : false,
    };

    onEditDraft?.(updated);
    setEditingDraftId(null);
    setNotice(
      publishImmediately
        ? `تم اعتماد ونشر الدرس «${cleanTitleAr}» للجميع · Approved and published "${cleanTitleEn}".`
        : `تم تحديث المسودة «${cleanTitleAr}» · Updated draft "${cleanTitleEn}".`
    );
  };

  // Strictly block rendering for non-admin users (students, moderators, guests, unauthenticated)
  if (!isOpen || !isAdminUser(currentUser)) return null;

  const adminCount = accounts.filter((a) => a.role === 'admin').length;
  const moderatorCount = accounts.filter((a) => a.role === 'moderator').length;
  const studentCount = accounts.filter((a) => a.role === 'student').length;

  const handleRoleChange = (account: AdminManagedAccount, nextRole: UserRole) => {
    if (account.isPrimaryOwner) {
      setError(
        'حساب المالك الرئيسي الدائم محمي ولا يمكن تغيير صلاحيته · Primary Owner Admin role is immutable.'
      );
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const updatedList = adminUpdateUserRole({
        actorUser: currentUser,
        targetUserId: account.id,
        nextRole,
      });
      setAccounts(updatedList);
      setNotice(
        `تم تحديث دور ${account.name} (${account.email}) إلى ${ROLE_LABELS[nextRole].ar} (${ROLE_LABELS[nextRole].en}).`
      );
      if (onCurrentUserSynced) {
        onCurrentUserSynced(getActiveUser());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update role.');
    }
  };

  const handleConfirmDelete = (account: AdminManagedAccount) => {
    if (account.isPrimaryOwner) {
      setError(
        'لا يمكن حذف حساب المالك الرئيسي الدائم · Primary Owner account cannot be deleted.'
      );
      setDeleteConfirmId(null);
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const updatedList = adminDeleteUser({
        actorUser: currentUser,
        targetUserId: account.id,
      });
      setAccounts(updatedList);
      setDeleteConfirmId(null);
      setNotice(`تم حذف الحساب ${account.name} (${account.email}) بنجاح.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete user.');
      setDeleteConfirmId(null);
    }
  };

  const openInlineReset = (accountId: string) => {
    setDeleteConfirmId(null);
    setResetTargetId((prev) => (prev === accountId ? null : accountId));
    setNewPassword('');
    setConfirmPassword('');
    setShowNewPassword(false);
    setResetError(null);
    setNotice(null);
  };

  const handleSubmitAdminReset = async (e: FormEvent, account: AdminManagedAccount) => {
    e.preventDefault();
    setResetError(null);
    setNotice(null);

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
      setNotice(
        `تم تعيين كلمة مرور جديدة للحساب ${res.name} (${res.email}) مع الحفاظ على كافة بياناته.`
      );
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Failed to reset user password.');
    } finally {
      setSavingReset(false);
    }
  };

  const handleRunAutoRepair = () => {
    setError(null);
    try {
      const report = runAutoDataAndCacheRepair({
        actorUser: currentUser,
        activeVocabCards: vocabCards,
        analysisCache,
        onVocabRepaired,
        onAnalysisCacheRepaired,
      });
      setRepairReport(report);
      // Re-run health check immediately against fresh state
      const freshCards = report.nextVocabCards ?? vocabCards;
      const freshCache = report.nextAnalysisCache ?? analysisCache;
      const freshHealth = runAdminHealthCheck(currentUser, freshCards, freshCache);
      const updatedSnap: AdminHealthSnapshot = {
        ...freshHealth,
        wordCachePlaceholders: 0,
        vocabCardsNeedingNormalization: 0,
        geminiText: {
          ...freshHealth.geminiText,
          cooldownActive: false,
          cooldownRemainingSec: 0,
          quotaReason: null,
          memoryCacheEntries: 0,
          persistentCacheEntries: 0,
          placeholderEntriesInResponseCache: 0,
        },
        audio: {
          ...freshHealth.audio,
          memoryCachedClips: 0,
          persistentCachedClips: 0,
          geminiAudioCooldownActive: false,
          geminiAudioCooldownRemainingSec: 0,
          geminiAudioRejectedReason: null,
          staticApiTtsUnavailable: false,
        },
      };
      setHealth(updatedSnap);
      setLastScannedAt(updatedSnap.checkedAt);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-repair failed.');
    }
  };

  const handleRepairMissingTranslations = async () => {
    if (repairingTranslations) return;
    setError(null);
    setRepairingTranslations(true);
    setTranslationRepairProgress(null);
    try {
      const { nextCards, summary } = await runAdminVocabTranslationRepair({
        actorUser: currentUser,
        activeVocabCards: vocabCards,
        analysisCache,
        onVocabRepaired,
        onAnalysisCacheRepaired,
        onProgress: (progress) => setTranslationRepairProgress(progress),
      });
      setTranslationRepairSummary(summary);
      const freshHealth = runAdminHealthCheck(currentUser, nextCards, analysisCache);
      setHealth(freshHealth);
      setLastScannedAt(freshHealth.checkedAt);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Missing card translation repair failed.'
      );
    } finally {
      setRepairingTranslations(false);
      setTranslationRepairProgress(null);
    }
  };

  const recordTestResult = (res: LiveToolTestResult) => {
    setTestResults((prev) => [res, ...prev.filter((item) => item.tool !== res.tool)]);
    refreshHealth();
  };

  const handleRunGeminiPing = async () => {
    setRunningTest('gemini_ping');
    try {
      const res = await pingGeminiApiStatus(currentUser);
      recordTestResult(res);
    } finally {
      setRunningTest(null);
    }
  };

  const handleRunSupabasePing = async () => {
    setRunningTest('supabase_ping');
    try {
      const res = await pingSupabaseApiStatus(currentUser);
      recordTestResult(res);
    } finally {
      setRunningTest(null);
    }
  };

  const handleCopySqlSchema = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      setError('Could not copy SQL schema to clipboard.');
    }
  };

  const handleCopyLessonsRlsSql = async () => {
    try {
      await navigator.clipboard.writeText(LESSONS_RLS_FIX_SQL);
      setCopiedLessonsRlsSql(true);
      window.setTimeout(() => setCopiedLessonsRlsSql(false), 2500);
    } catch {
      setError('Could not copy lessons RLS SQL to clipboard.');
    }
  };

  const handleRunTranslationTest = async () => {
    setRunningTest('translation');
    try {
      const res = await testTranslationTool(currentUser, testWordInput);
      recordTestResult(res);
    } finally {
      setRunningTest(null);
    }
  };

  const handleRunAudioTest = async () => {
    setRunningTest('audio');
    try {
      const res = await testAudioPlaybackTool(currentUser, testWordInput);
      recordTestResult(res);
    } finally {
      setRunningTest(null);
    }
  };

  const handleRunEditCacheTest = () => {
    setRunningTest('vocab_edit_cache');
    try {
      const res = testVocabEditAndCacheTool(currentUser, testWordInput);
      recordTestResult(res);
    } finally {
      setRunningTest(null);
    }
  };

  const handleCopyReport = async () => {
    const snap = health ?? runAdminHealthCheck(currentUser, vocabCards, analysisCache);
    const text = formatDiagnosticReportText({
      health: snap,
      repair: repairReport,
      translationRepair: translationRepairSummary,
      testResults,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      setError('Could not copy report to clipboard.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182111]/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-panel-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`animate-popover-in w-full rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden flex flex-col ${
          activeAdminTab === 'drafts'
            ? 'max-w-5xl h-[93dvh] sm:h-[89dvh]'
            : 'max-w-4xl max-h-[92dvh]'
        }`}
      >
        {/* Dark Olive Green Header with Lemon-Gold Accent */}
        <div className="relative overflow-hidden flex items-center justify-between gap-3 border-b border-[#3E522D] bg-[linear-gradient(135deg,#24301B_0%,#3B4D2B_100%)] px-4 sm:px-6 py-3 sm:py-4 text-[#FAFBF8] shrink-0">
          <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-30" />
          <div className="relative flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl border border-[#FACC15]/60 bg-[#16200F] text-[#FACC15] shadow-xs">
              <ShieldCheck className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="admin-panel-title"
                className="font-display text-base sm:text-lg font-bold text-white flex flex-wrap items-center gap-2"
              >
                <span dir="rtl" lang="ar" className="font-arabic-cairo text-[#FEF08A]">
                  لوحة الإدارة والفحص الذكي
                </span>
                <span className="text-xs font-normal text-[#DCE5D3]">· Admin Panel</span>
              </h2>
              <p className="hidden sm:block text-xs text-[#DCE5D3] truncate">
                Role-based user management, curriculum drafts, smart diagnostics &amp; cache repair.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close admin panel"
            className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Admin Sub-Navigation Tabs */}
        <div className="border-b border-[#DCE5D3] bg-[#FAFBF8] px-4 sm:px-6 py-2 shrink-0">
          <div role="tablist" aria-label="Admin sections" className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              role="tab"
              aria-selected={activeAdminTab === 'users'}
              title="إدارة المستخدمين والأدوار · Users & Roles"
              onClick={() => setActiveAdminTab('users')}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer whitespace-nowrap touch-manipulation ${
                activeAdminTab === 'users'
                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-xs'
                  : 'border-[#DCE5D3] bg-white text-[#4C5842] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]/70 hover:text-[#1F2718]'
              }`}
            >
              <Users
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeAdminTab === 'users' ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                }`}
                aria-hidden="true"
              />
              <span dir="rtl" lang="ar" className="font-arabic-cairo">
                المستخدمين
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                  activeAdminTab === 'users'
                    ? 'bg-[#16200F] text-[#FEF08A]'
                    : 'bg-[#EEF2E9] text-[#2D3B22]'
                }`}
              >
                {accounts.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeAdminTab === 'drafts'}
              title="المسودات المعلقة · Pending Curriculum Drafts"
              onClick={() => {
                setActiveAdminTab('drafts');
                setGenerationControlsExpanded(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer whitespace-nowrap touch-manipulation ${
                activeAdminTab === 'drafts'
                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-xs'
                  : 'border-[#DCE5D3] bg-white text-[#4C5842] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]/70 hover:text-[#1F2718]'
              }`}
            >
              <BookOpenText
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeAdminTab === 'drafts' ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                }`}
                aria-hidden="true"
              />
              <span dir="rtl" lang="ar" className="font-arabic-cairo">
                المسودات
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                  activeAdminTab === 'drafts'
                    ? 'bg-[#FACC15] text-[#1F2718]'
                    : pendingDrafts.length > 0
                      ? 'bg-[#2D3B22] text-[#FACC15]'
                      : 'bg-[#EEF2E9] text-[#5A6552]'
                }`}
              >
                {pendingDrafts.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeAdminTab === 'diagnostics'}
              title="الأداة الذكية للفحص والإصلاح والاختبار · Smart Diagnostics, Repair & Live Tester"
              onClick={() => {
                setActiveAdminTab('diagnostics');
                void handleFullReScan();
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-all cursor-pointer whitespace-nowrap touch-manipulation ${
                activeAdminTab === 'diagnostics'
                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-xs'
                  : 'border-[#DCE5D3] bg-white text-[#4C5842] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]/70 hover:text-[#1F2718]'
              }`}
            >
              <Wrench
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeAdminTab === 'diagnostics' ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                }`}
                aria-hidden="true"
              />
              <span dir="rtl" lang="ar" className="font-arabic-cairo">
                الفحص والإصلاح
              </span>
            </button>
          </div>
        </div>

        {/* Alerts */}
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
                  className="shrink-0 rounded p-0.5 text-[#5A6552] hover:bg-[#DCE5D3] hover:text-[#1F2718] cursor-pointer"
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
                  className="shrink-0 rounded p-0.5 text-amber-800 hover:bg-amber-200/60 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* TAB 1: User & Role Management */}
        {activeAdminTab === 'users' && (
          <>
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
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7861]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, email, or role..."
                    className="w-full rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] pl-8 pr-3 py-1.5 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
                  />
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-3">
              {filteredAccounts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DCE5D3] bg-white p-8 text-center text-xs text-[#5A6552]">
                  No matching registered accounts found.
                </div>
              ) : (
                filteredAccounts.map((acc) => {
                  const isSelf = acc.id === currentUser?.id;
                  const isResetOpen = resetTargetId === acc.id;
                  const isDeleteConfirm = deleteConfirmId === acc.id;

                  return (
                    <div
                      key={acc.id}
                      className={`rounded-2xl border bg-white p-4 transition-all ${
                        acc.isPrimaryOwner
                          ? 'border-[#3B4D2B]/50 shadow-xs'
                          : 'border-[#DCE5D3]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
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
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-bold text-[#1F2718] truncate">
                                {acc.name}
                              </p>
                              {isSelf && (
                                <span className="rounded-md bg-[#EEF2E9] px-1.5 py-0.5 text-[10px] font-semibold text-[#2D3B22]">
                                  You · أنت
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#5A6552] truncate">{acc.email}</p>
                          </div>
                        </div>

                        {/* Role Badge */}
                        <div className="flex flex-wrap items-center gap-2">
                          {acc.isPrimaryOwner ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FACC15]/65 bg-[#16200F] px-3 py-1 text-[11px] font-bold text-[#FACC15]">
                              <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>المالك الرئيسي / Primary Admin</span>
                            </span>
                          ) : acc.role === 'admin' ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B4D2B]/35 bg-[#EEF2E9] px-2.5 py-1 text-[11px] font-semibold text-[#2D3B22]">
                              <Shield className="h-3 w-3 text-[#3B4D2B]" aria-hidden="true" />
                              <span>أدمن / Admin</span>
                            </span>
                          ) : acc.role === 'moderator' ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#E8D7A7] bg-[#FBF3DC] px-2.5 py-1 text-[11px] font-semibold text-[#9A6F14]">
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                              <span>مشرف / Moderator</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 text-[11px] font-medium text-[#5A6552]">
                              <UserIcon className="h-3 w-3" aria-hidden="true" />
                              <span>طالب / Student</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Role Selector & Actions */}
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF2E9] pt-3">
                        <span className="text-[11px] text-[#6B7861]">
                          Registered {new Date(acc.createdAt).toLocaleDateString()}
                        </span>

                        <div className="flex flex-wrap items-center gap-2">
                          {acc.isPrimaryOwner ? (
                            <span className="inline-flex items-center gap-1 rounded-xl border border-[#3B4D2B]/25 bg-[#FAFBF8] px-2.5 py-1 text-[11px] font-semibold text-[#2D3B22]">
                              <Lock className="h-3 w-3 text-[#D4A338]" aria-hidden="true" />
                              <span>Immutable Primary Admin · محمي دائمًا</span>
                            </span>
                          ) : (
                            <>
                              <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5A6552]">
                                <span>Role:</span>
                                <select
                                  aria-label={`Change role for ${acc.email}`}
                                  value={acc.role}
                                  disabled={isSelf}
                                  onChange={(e) =>
                                    handleRoleChange(acc, e.target.value as UserRole)
                                  }
                                  className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 text-xs font-semibold text-[#2D3B22] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40 disabled:opacity-60 cursor-pointer"
                                >
                                  <option value="student">طالب · Student</option>
                                  <option value="moderator">مشرف · Moderator</option>
                                  <option value="admin">أدمن · Admin</option>
                                </select>
                              </label>

                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetTargetId(null);
                                    setDeleteConfirmId((prev) =>
                                      prev === acc.id ? null : acc.id
                                    );
                                  }}
                                  aria-label={`Delete user ${acc.email}`}
                                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50/70 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>حذف</span>
                                </button>
                              )}
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => openInlineReset(acc.id)}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                              isResetOpen
                                ? 'bg-[#2D3B22] text-[#FACC15]'
                                : 'border border-[#3B4D2B]/30 bg-[#EEF2E9] text-[#2D3B22] hover:bg-[#DCE5D3]/70'
                            }`}
                          >
                            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>إعادة تعيين كلمة المرور</span>
                          </button>
                        </div>
                      </div>

                      {/* Inline Delete Confirmation (Protected against Primary Owner) */}
                      {isDeleteConfirm && !acc.isPrimaryOwner && !isSelf && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs">
                          <span className="font-semibold text-rose-900">
                            Confirm removing <strong>{acc.email}</strong>?
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 font-semibold text-[#5A6552] hover:bg-[#FAFBF8] cursor-pointer"
                            >
                              إلغاء · Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmDelete(acc)}
                              className="rounded-lg bg-rose-700 px-2.5 py-1 font-semibold text-white hover:bg-rose-800 cursor-pointer"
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
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#2D3B22]">
                              Reset password for <span className="underline">{acc.email}</span>
                            </p>
                            <button
                              type="button"
                              onClick={() => setShowNewPassword((prev) => !prev)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                            >
                              {showNewPassword ? (
                                <>
                                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Hide</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Show</span>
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
                                className="w-full rounded-xl border border-[#DCE5D3] bg-white pl-8 pr-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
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
                                className="w-full rounded-xl border border-[#DCE5D3] bg-white pl-8 pr-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setResetTargetId(null)}
                              className="rounded-xl border border-[#DCE5D3] bg-white px-3 py-1.5 text-xs font-semibold text-[#5A6552] hover:bg-[#EEF2E9] cursor-pointer"
                            >
                              إلغاء · Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={savingReset}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-60 cursor-pointer"
                            >
                              <KeyRound className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                              <span>
                                {savingReset
                                  ? 'جاري التحديث...'
                                  : 'حفظ كلمة المرور · Save Password'}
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
        )}

        {/* TAB 2: Pending Drafts Review Queue (Preview-First + Generation Collapsed by Default) */}
        {activeAdminTab === 'drafts' && (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Sleek Top Strip: Compact Level Filters + Collapsed-by-Default Generation Toggle */}
            <div className="border-b border-[#DCE5D3] bg-white shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 sm:px-5 py-2">
                {/* Compact Level Filter Pills */}
                <div
                  role="group"
                  aria-label="Filter drafts by level"
                  className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-0.5"
                >
                  {(
                    [
                      { key: 'all', label: 'الكل', count: pendingDrafts.length },
                      {
                        key: 'beginner',
                        label: 'مبتدئ',
                        count: pendingDrafts.filter((d) => d.level === 'beginner').length,
                      },
                      {
                        key: 'intermediate',
                        label: 'متوسط',
                        count: pendingDrafts.filter((d) => d.level === 'intermediate').length,
                      },
                      {
                        key: 'advanced',
                        label: 'متقدم',
                        count: pendingDrafts.filter((d) => d.level === 'advanced').length,
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setDraftLevelFilter(item.key)}
                      className={`rounded-lg px-2 sm:px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer tabular-nums ${
                        draftLevelFilter === item.key
                          ? 'bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                          : 'text-[#5A6552] hover:text-[#1F2718]'
                      }`}
                    >
                      <span dir="rtl" lang="ar" className="font-arabic-cairo">
                        {item.label}
                      </span>{' '}
                      <span className="font-mono text-[10px] opacity-85">({item.count})</span>
                    </button>
                  ))}
                </div>

                {/* Generation Tools Toggle Button (Collapsed by Default) */}
                <div className="flex items-center gap-2 ms-auto">
                  {generatingDailyDrafts && (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#9A6F14]" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    aria-expanded={generationControlsExpanded}
                    title={
                      generationControlsExpanded
                        ? 'إخفاء أدوات التوليد اليومي · Hide Generation Controls'
                        : 'إظهار أدوات التوليد اليومي · Show Generation Controls'
                    }
                    onClick={() => setGenerationControlsExpanded((prev) => !prev)}
                    className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-all cursor-pointer touch-manipulation ${
                      generationControlsExpanded
                        ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                        : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]'
                    }`}
                  >
                    <Sparkles
                      className={`h-3 w-3 ${
                        generationControlsExpanded ? 'text-[#FACC15]' : 'text-[#9A6F14]'
                      }`}
                      aria-hidden="true"
                    />
                    <span dir="rtl" lang="ar" className="font-arabic-cairo">
                      {generationControlsExpanded ? 'إخفاء الأدوات' : 'أدوات التوليد'}
                    </span>
                    {generationControlsExpanded ? (
                      <ChevronUp className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3 w-3" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {/* Collapsible Generation Drawer (Daily + Generate More) */}
              {generationControlsExpanded && (
                <div className="border-t border-[#EEF2E9] bg-[#FAFBF8] px-3.5 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2">
                  {onGenerateDailyDrafts && (
                    <button
                      type="button"
                      disabled={generatingDailyDrafts}
                      title="توليد مسودات اليوم (نص واحد لكل مستوى) · Generate Today's 3 Drafts"
                      onClick={() => void onGenerateDailyDrafts()}
                      className="inline-flex min-h-[32px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-2.5 py-1 text-[11px] font-bold text-white hover:brightness-110 disabled:opacity-60 shadow-2xs cursor-pointer whitespace-nowrap touch-manipulation"
                    >
                      {generatingDailyDrafts ? (
                        <Loader2 className="h-3 w-3 animate-spin text-[#FACC15]" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                      )}
                      <span dir="rtl" lang="ar" className="font-arabic-cairo">
                        {generatingDailyDrafts ? 'جاري التوليد...' : 'توليد اليوم (3)'}
                      </span>
                    </button>
                  )}

                  {onGenerateMoreDrafts && (
                    <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-2.5 py-1">
                      <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] font-bold text-[#2D3B22]">
                        توليد نصوص أكثر:
                      </span>
                      <div
                        role="group"
                        aria-label="Target level for additional drafts"
                        className="inline-flex items-center gap-0.5"
                      >
                        {(
                          [
                            { key: 'all', label: 'الكل' },
                            { key: 'beginner', label: 'مبتدئ' },
                            { key: 'intermediate', label: 'متوسط' },
                            { key: 'advanced', label: 'متقدم' },
                          ] as const
                        ).map((lvl) => (
                          <button
                            key={lvl.key}
                            type="button"
                            disabled={generatingDailyDrafts}
                            onClick={() => setMoreTargetLevel(lvl.key)}
                            className={`rounded-md px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                              moreTargetLevel === lvl.key
                                ? 'bg-[#2D3B22] text-[#FACC15]'
                                : 'text-[#5A6552] hover:text-[#1F2718]'
                            }`}
                          >
                            {lvl.label}
                          </button>
                        ))}
                      </div>
                      <span className="h-3.5 w-px bg-[#DCE5D3]" aria-hidden="true" />
                      <div
                        role="group"
                        aria-label="Additional drafts count"
                        className="inline-flex items-center gap-0.5"
                      >
                        {[1, 2, 3, 5].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            disabled={generatingDailyDrafts}
                            onClick={() => setMoreCount(cnt)}
                            className={`rounded-md px-1.5 py-1 font-mono text-[11px] font-bold tabular-nums transition-colors cursor-pointer disabled:opacity-60 ${
                              moreCount === cnt
                                ? 'bg-[#FACC15] text-[#1F2718]'
                                : 'text-[#5A6552] hover:text-[#1F2718]'
                            }`}
                          >
                            {cnt}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={generatingDailyDrafts}
                        onClick={() =>
                          void onGenerateMoreDrafts({
                            targetLevel: moreTargetLevel,
                            count: moreCount,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#EEF2E9] px-2.5 py-1 text-[11px] font-bold text-[#2D3B22] hover:bg-[#DCE5D3] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                        <span dir="rtl" lang="ar" className="font-arabic-cairo">
                          توليد
                        </span>
                        <span className="font-mono text-[10px] text-[#5A6552] tabular-nums">
                          ({moreTargetLevel === 'all' ? moreCount * 3 : moreCount})
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {dailyCurriculumNotice && (
                <div className="border-t border-[#EEF2E9] bg-[#EEF2E9]/70 px-4 sm:px-5 py-1.5 text-[11px] font-medium text-[#2D3B22]">
                  {dailyCurriculumNotice}
                </div>
              )}
            </div>

            {/* Preview-First Workspace */}
            {filteredDrafts.length === 0 || !activeDraft ? (
              <div className="flex-1 overflow-y-auto p-5 sm:p-8 flex items-center justify-center">
                <div className="rounded-2xl border border-dashed border-[#DCE5D3] bg-white p-6 sm:p-8 text-center space-y-3 max-w-md w-full">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-[#3B4D2B]" aria-hidden="true" />
                  <p className="text-sm font-bold text-[#1F2718]">
                    لا توجد مسودات معلقة حاليًا · No Pending Drafts
                  </p>
                  <p className="text-xs text-[#5A6552]">
                    Open the generation tools to create new daily drafts or custom texts for any level.
                  </p>
                  {!generationControlsExpanded && (onGenerateDailyDrafts || onGenerateMoreDrafts) && (
                    <button
                      type="button"
                      onClick={() => setGenerationControlsExpanded(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D3B22] px-3.5 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span dir="rtl" lang="ar" className="font-arabic-cairo">
                        إظهار أدوات التوليد
                      </span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
                {/* Mobile Draft Switcher Strip (ultra-compact so preview dominates) */}
                {filteredDrafts.length > 1 && (
                  <div className="md:hidden shrink-0 border-b border-[#DCE5D3] bg-[#FAFBF8] px-3 py-1.5 flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Previous draft"
                      onClick={() => {
                        const prevIdx =
                          (activeDraftIndex - 1 + filteredDrafts.length) % filteredDrafts.length;
                        setSelectedDraftId(filteredDrafts[prevIdx].id);
                        setEditingDraftId(null);
                      }}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                      {filteredDrafts.map((d, idx) => {
                        const selected = d.id === activeDraft.id;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => {
                              setSelectedDraftId(d.id);
                              setEditingDraftId(null);
                            }}
                            className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer max-w-[175px] truncate ${
                              selected
                                ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9]'
                            }`}
                          >
                            <span className="font-mono opacity-80 me-1 tabular-nums">{idx + 1}.</span>
                            <span dir="rtl" lang="ar" className="font-arabic-cairo">
                              {d.titleAr}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      aria-label="Next draft"
                      onClick={() => {
                        const nextIdx = (activeDraftIndex + 1) % filteredDrafts.length;
                        setSelectedDraftId(filteredDrafts[nextIdx].id);
                        setEditingDraftId(null);
                      }}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {/* Desktop Draft List Rail */}
                <aside className="hidden md:flex md:w-64 lg:w-72 shrink-0 flex-col border-e border-[#DCE5D3] bg-[#FAFBF8] min-h-0">
                  <div className="px-3.5 py-2 border-b border-[#EEF2E9] text-[11px] font-bold text-[#5A6552] flex items-center justify-between">
                    <span>قائمة المسودات · Queue</span>
                    <span className="font-mono tabular-nums">
                      {activeDraftIndex + 1}/{filteredDrafts.length}
                    </span>
                  </div>
                  <div className="flex-1 overflow-y-auto overscroll-contain p-2 space-y-1.5">
                    {filteredDrafts.map((draft, idx) => {
                      const isSelected = draft.id === activeDraft.id;
                      const lvlMeta = DRAFT_LEVEL_LABELS[draft.level];
                      const wc = countArabicWords(draft.textAr);
                      return (
                        <button
                          key={draft.id}
                          type="button"
                          onClick={() => {
                            setSelectedDraftId(draft.id);
                            setEditingDraftId(null);
                          }}
                          className={`w-full rounded-xl border p-2.5 text-left transition-colors cursor-pointer space-y-1 ${
                            isSelected
                              ? 'border-[#FACC15] bg-[#2D3B22] text-white shadow-xs'
                              : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:border-[#3B4D2B]/40 hover:bg-[#FAFBF8]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[10px]">
                            <span
                              className={`font-bold ${
                                isSelected ? 'text-[#FACC15]' : 'text-[#3B4D2B]'
                              }`}
                            >
                              <span className="font-mono me-1 tabular-nums">#{idx + 1}</span>
                              {lvlMeta.ar} · {lvlMeta.en}
                            </span>
                            <span
                              className={`font-mono tabular-nums ${
                                isSelected ? 'text-[#DCE5D3]' : 'text-[#6B7861]'
                              }`}
                            >
                              {wc}w
                            </span>
                          </div>
                          <p
                            dir="rtl"
                            lang="ar"
                            className={`font-arabic-scheherazade text-base font-bold text-right leading-snug line-clamp-1 ${
                              isSelected ? 'text-white' : 'text-[#2D3B22]'
                            }`}
                          >
                            {applySmartPartialTashkeel(draft.titleAr)}
                          </p>
                          <p
                            className={`text-[11px] truncate ${
                              isSelected ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                            }`}
                          >
                            {draft.titleEn}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {/* Main Spacious Preview & Word Inspection Pane */}
                <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-white">
                  {editingDraftId === activeDraft.id ? (
                    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5">
                      <div className="space-y-3 rounded-2xl border border-[#3B4D2B]/30 bg-[#FAFBF8] p-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                              العنوان بالعربية
                            </label>
                            <input
                              type="text"
                              dir="rtl"
                              lang="ar"
                              value={draftTitleArInput}
                              onChange={(e) => setDraftTitleArInput(e.target.value)}
                              className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 font-arabic-scheherazade text-lg text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                              English Title
                            </label>
                            <input
                              type="text"
                              value={draftTitleEnInput}
                              onChange={(e) => setDraftTitleEnInput(e.target.value)}
                              className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                              Level · المستوى
                            </label>
                            <select
                              value={draftLevelInput}
                              onChange={(e) =>
                                setDraftLevelInput(e.target.value as ProficiencyLevel)
                              }
                              className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs font-semibold text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                            >
                              <option value="beginner">مبتدئ · Beginner</option>
                              <option value="intermediate">متوسط · Intermediate</option>
                              <option value="advanced">متقدم · Advanced</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                            Description
                          </label>
                          <input
                            type="text"
                            value={draftDescriptionInput}
                            onChange={(e) => setDraftDescriptionInput(e.target.value)}
                            className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold text-[#2D3B22] mb-1">
                            Arabic Content · النص العربي
                          </label>
                          <textarea
                            rows={8}
                            dir="rtl"
                            lang="ar"
                            value={draftTextArInput}
                            onChange={(e) => setDraftTextArInput(e.target.value)}
                            className="w-full rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-2.5 font-arabic-scheherazade text-xl leading-[2.1] text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingDraftId(null)}
                            className="rounded-xl border border-[#DCE5D3] bg-white px-3 py-2 text-xs font-semibold text-[#5A6552] hover:bg-[#EEF2E9] cursor-pointer"
                          >
                            إلغاء · Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEditedDraft(activeDraft, false)}
                            className="rounded-xl border border-[#3B4D2B]/40 bg-[#EEF2E9] px-3.5 py-2 text-xs font-bold text-[#2D3B22] hover:bg-[#DCE5D3]/80 cursor-pointer"
                          >
                            حفظ كمسودة · Save Draft
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSaveEditedDraft(activeDraft, true)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3.5 py-2 text-xs font-bold text-white hover:brightness-110 cursor-pointer"
                          >
                            <Send className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                            <span>حفظ ونشر · Save &amp; Publish</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Spacious Scrollable Preview Body */}
                      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
                        {/* Crisp Preview Header */}
                        <div className="space-y-2 border-b border-[#EEF2E9] pb-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#5A6552]">
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#2D3B22] px-2 py-0.5 font-bold text-[#FACC15]">
                                <span dir="rtl" lang="ar" className="font-arabic-cairo">
                                  {DRAFT_LEVEL_LABELS[activeDraft.level].ar}
                                </span>
                                <span>· {DRAFT_LEVEL_LABELS[activeDraft.level].en}</span>
                              </span>
                              <span className="font-mono tabular-nums">
                                · {countArabicWords(activeDraft.textAr)} كلمة
                              </span>
                              {activeDraft.curriculumDate && (
                                <span className="font-mono tabular-nums">
                                  · {activeDraft.curriculumDate}
                                </span>
                              )}
                              <span className="hidden sm:inline">
                                · {activeDraft.authorName || 'Qalam Curriculum Agent'}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => {
                                if (isSpeakingDraft) {
                                  stopArabicSpeech();
                                  setIsSpeakingDraft(false);
                                } else {
                                  setIsSpeakingDraft(true);
                                  void speakArabic(activeDraft.textAr, {
                                    mode: 'sentence',
                                    rate: 0.95,
                                    onEnd: () => setIsSpeakingDraft(false),
                                    onError: () => setIsSpeakingDraft(false),
                                  });
                                }
                              }}
                              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                                isSpeakingDraft
                                  ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15]'
                                  : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22] hover:bg-[#EEF2E9]'
                              }`}
                            >
                              {isSpeakingDraft ? (
                                <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                              )}
                              <span dir="rtl" lang="ar" className="font-arabic-cairo">
                                {isSpeakingDraft ? 'إيقاف' : 'استماع'}
                              </span>
                            </button>
                          </div>

                          <div>
                            <h4
                              dir="rtl"
                              lang="ar"
                              className="font-arabic-scheherazade text-2xl sm:text-[27px] font-bold text-[#2D3B22] text-right leading-[1.6]"
                            >
                              {applySmartPartialTashkeel(activeDraft.titleAr)}
                            </h4>
                            <p className="text-sm font-bold text-[#1F2718] mt-0.5">
                              {activeDraft.titleEn}
                            </p>
                            {activeDraft.description && (
                              <p className="text-xs text-[#5A6552] mt-0.5">
                                {activeDraft.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Spacious Readable Arabic Text Area (Interactive Words) */}
                        <div
                          dir="rtl"
                          lang="ar"
                          className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] px-4 sm:px-5 py-4 font-arabic-scheherazade text-xl sm:text-2xl leading-[2.25] text-[#1F2718] space-y-3"
                        >
                          {applySmartPartialTashkeel(activeDraft.textAr)
                            .split(/\n+/)
                            .filter((p) => p.trim().length > 0)
                            .map((paragraph, pIdx) => (
                              <p key={pIdx} className="text-right">
                                {tokenizeArabicParagraph(paragraph, pIdx).map((tok) => {
                                  if (tok.isWhitespace) {
                                    return <span key={tok.id}>{tok.raw}</span>;
                                  }
                                  if (!tok.isArabicWord) {
                                    return <span key={tok.id}>{tok.raw}</span>;
                                  }
                                  const tokKey = normalizeStandaloneArabicKey(
                                    normalizeStandaloneVocabWord(tok.core) || tok.core
                                  );
                                  const isWordSelected = activeInspectedWord?.key === tokKey;
                                  return (
                                    <span key={tok.id}>
                                      {tok.leading}
                                      <button
                                        type="button"
                                        onClick={() => void handleInspectDraftWord(tok.core, true)}
                                        className={`inline rounded-md px-0.5 transition-colors cursor-pointer ${
                                          isWordSelected
                                            ? 'bg-[#FACC15]/45 text-[#1F2718] ring-1 ring-[#D4A338]'
                                            : 'hover:bg-[#EEF2E9]'
                                        }`}
                                      >
                                        {tok.core}
                                      </button>
                                      {tok.trailing}
                                    </span>
                                  );
                                })}
                              </p>
                            ))}
                        </div>

                        {/* Word & Vocabulary Inspection Panel */}
                        <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 sm:p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2D3B22]">
                              <Languages className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                              <span dir="rtl" lang="ar" className="font-arabic-cairo">
                                فحص المفردات والكلمات
                              </span>
                              <span className="text-[#5A6552] font-medium">· Word Inspection</span>
                            </span>
                            <span className="text-[11px] text-[#6B7861]">
                              Tap any Arabic word above or below to inspect
                            </span>
                          </div>

                          {extractedDraftWords.length > 0 && (
                            <div dir="rtl" className="flex flex-wrap gap-1.5">
                              {extractedDraftWords.map((w) => {
                                const selected = activeInspectedWord?.key === w.key;
                                return (
                                  <button
                                    key={w.key}
                                    type="button"
                                    onClick={() => void handleInspectDraftWord(w.raw, true)}
                                    className={`rounded-lg border px-2.5 py-1 font-arabic-scheherazade text-base leading-snug transition-colors cursor-pointer ${
                                      selected
                                        ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] font-bold'
                                        : 'border-[#DCE5D3] bg-[#FAFBF8] text-[#1F2718] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9]'
                                    }`}
                                  >
                                    {applySmartPartialTashkeel(w.normalized)}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {activeInspectedWord && (
                            <div className="rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    dir="rtl"
                                    lang="ar"
                                    className="font-arabic-scheherazade text-2xl font-bold text-[#2D3B22]"
                                  >
                                    {applySmartPartialTashkeel(
                                      activeInspectedAnalysis?.wordWithTashkeel ||
                                        activeInspectedWord.normalized
                                    )}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label="Listen to selected word"
                                    onClick={() =>
                                      void speakArabic(activeInspectedWord.normalized, {
                                        mode: 'word',
                                        rate: 0.9,
                                      })
                                    }
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[#DCE5D3] bg-white text-[#2D3B22] hover:bg-[#EEF2E9] cursor-pointer"
                                  >
                                    <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                                  </button>
                                  {activeInspectedAnalysis && (
                                    <span className="text-[11px] font-semibold text-[#5A6552]">
                                      · {inferArabicWordType(activeInspectedAnalysis.wordType || activeInspectedAnalysis.partOfSpeech)}
                                      {activeInspectedAnalysis.root
                                        ? ` · الجذر: ${formatMinimalArabicRoot(activeInspectedAnalysis.root)}`
                                        : ''}
                                    </span>
                                  )}
                                </div>

                                {activeInspectedAnalysis ? (
                                  <p className="text-xs font-semibold text-[#1F2718]">
                                    {activeInspectedAnalysis.englishMeaning}
                                    {activeInspectedAnalysis.transliteration && (
                                      <span className="font-normal text-[#5A6552] ms-2">
                                        ({activeInspectedAnalysis.transliteration})
                                      </span>
                                    )}
                                  </p>
                                ) : (
                                  <p className="text-[11px] text-[#5A6552]">
                                    Standalone key:{' '}
                                    <span dir="rtl" lang="ar" className="font-arabic-cairo font-bold text-[#2D3B22]">
                                      {activeInspectedWord.normalized}
                                    </span>
                                  </p>
                                )}
                              </div>

                              {!activeInspectedAnalysis && (
                                <button
                                  type="button"
                                  disabled={inspectingWordLoading}
                                  onClick={() =>
                                    void handleInspectDraftWord(activeInspectedWord.raw, true)
                                  }
                                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-[#3B4D2B]/35 bg-white px-3 py-1.5 text-[11px] font-bold text-[#2D3B22] hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer"
                                >
                                  {inspectingWordLoading ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                                  ) : (
                                    <Search className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                                  )}
                                  <span>فحص المعنى · Lookup Meaning</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Always-Reachable Action Footer */}
                      <div className="shrink-0 border-t border-[#DCE5D3] bg-[#FAFBF8] px-4 sm:px-5 py-2.5 space-y-2">
                        {draftDeleteConfirmId === activeDraft.id && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs">
                            <span className="font-semibold text-rose-900">
                              Delete this draft permanently?
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setDraftDeleteConfirmId(null)}
                                className="rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 font-semibold text-[#5A6552] cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteDraft?.(activeDraft.id);
                                  setDraftDeleteConfirmId(null);
                                  setNotice(
                                    `تم حذف المسودة «${activeDraft.titleAr}» · Draft deleted.`
                                  );
                                }}
                                className="rounded-lg bg-rose-700 px-2.5 py-1 font-semibold text-white hover:bg-rose-800 cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="hidden sm:inline text-[11px] font-mono text-[#6B7861] tabular-nums">
                            Draft {activeDraftIndex + 1} of {filteredDrafts.length}
                          </span>

                          <div className="flex flex-wrap items-center justify-end gap-1.5 ms-auto">
                            <button
                              type="button"
                              title="حذف المسودة · Delete Draft"
                              onClick={() => {
                                setEditingDraftId(null);
                                setDraftDeleteConfirmId((prev) =>
                                  prev === activeDraft.id ? null : activeDraft.id
                                );
                              }}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/80 px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer touch-manipulation"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>حذف</span>
                            </button>

                            <button
                              type="button"
                              title="تعديل المسودة · Edit Draft"
                              onClick={() => startEditDraft(activeDraft)}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] cursor-pointer touch-manipulation"
                            >
                              <Pencil className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                              <span>تعديل</span>
                            </button>

                            <button
                              type="button"
                              title="اعتماد ونشر الدرس للطلاب · Approve & Publish"
                              onClick={() => {
                                onApproveDraft?.(activeDraft.id);
                                setNotice(
                                  `تم اعتماد ونشر الدرس «${activeDraft.titleAr}» للطلاب · Published "${activeDraft.titleEn}".`
                                );
                              }}
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3 py-1 text-[11px] sm:text-xs font-bold text-[#FEF08A] hover:brightness-110 shadow-xs cursor-pointer touch-manipulation"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                              <span>اعتماد ونشر</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Smart Diagnostics, Data Repair & Live Tool Tester */}
        {activeAdminTab === 'diagnostics' && health && (
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
            {/* Header Bar with Re-Scan + Last Scanned Timestamp + Copy Report */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <div className="flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-[#1F2718]">
                    Fault Diagnostics &amp; System Health
                  </h3>
                </div>
                <p className="mt-0.5 text-[11px] text-[#5A6552]" aria-live="polite">
                  {isScanning ? (
                    <span className="font-semibold text-[#2D3B22]">
                      جاري الفحص... · Scanning all checks...
                    </span>
                  ) : lastScannedAt ? (
                    <span>
                      آخر فحص · Last scanned at{' '}
                      <span className="font-mono font-semibold text-[#1F2718]">
                        {new Date(lastScannedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </span>
                  ) : (
                    <span>Ready to scan</span>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={isScanning}
                  title="إعادة الفحص الشامل · Re-Scan All Checks"
                  onClick={() => {
                    void handleFullReScan();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-70 cursor-pointer whitespace-nowrap"
                >
                  {isScanning ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin text-[#D4A338]" aria-hidden="true" />
                      <span>جاري الفحص...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                      <span>فحص الآن</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  title="نسخ تقرير الفحص · Copy Diagnostics Report"
                  onClick={handleCopyReport}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#3B4D2B]/35 bg-[#16200F] px-2.5 py-1 text-[11px] font-bold text-[#FACC15] hover:bg-[#233018] cursor-pointer whitespace-nowrap"
                >
                  {copiedReport ? (
                    <>
                      <Check className="h-3 w-3" aria-hidden="true" />
                      <span>تم النسخ!</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                      <span>نسخ التقرير</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Health Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Gemini API Key & Quota Card */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 space-y-1.5 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#2D3B22]">Gemini API &amp; Quota</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        health.checkErrors?.gemini
                          ? 'bg-rose-100 text-rose-800'
                          : !health.apiKeyConfigured
                            ? 'bg-rose-100 text-rose-800'
                            : health.geminiText.cooldownActive
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-[#EEF2E9] text-[#2D3B22]'
                      }`}
                    >
                      {health.checkErrors?.gemini
                        ? 'Check Error'
                        : !health.apiKeyConfigured
                          ? 'Missing Key'
                          : health.geminiText.cooldownActive
                            ? `Cooldown (${health.geminiText.cooldownRemainingSec}s)`
                            : 'Ready'}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#1F2718] break-all">
                    {health.apiKeyMasked}
                  </p>
                  <p className="text-[11px] text-[#5A6552]">{health.geminiStatusSummary}</p>
                  {health.geminiText.quotaReason && (
                    <p className="text-[11px] text-amber-800 leading-snug">
                      {health.geminiText.quotaReason}
                    </p>
                  )}
                  {health.checkErrors?.gemini && (
                    <p className="text-[11px] text-rose-700 leading-snug">
                      {health.checkErrors.gemini}
                    </p>
                  )}
                </div>
              </div>

              {/* Supabase Cloud Database Card */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 space-y-1.5 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#2D3B22] flex items-center gap-1.5">
                      <Database className="h-3.5 w-3.5 text-[#3B4D2B]" aria-hidden="true" />
                      <span>Supabase Cloud DB</span>
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        health.supabase.isConfigured
                          ? health.checkErrors?.supabase
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-[#EEF2E9] text-[#2D3B22]'
                          : 'bg-[#FBF3DC] text-[#7A560B]'
                      }`}
                    >
                      {health.supabase.isConfigured ? 'Connected' : 'Local Fallback'}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-[#1F2718] truncate" title={health.supabase.url || 'Not configured'}>
                    {health.supabase.url || 'VITE_SUPABASE_URL missing'}
                  </p>
                  <p className="text-[11px] text-[#5A6552]">
                    Anon Key: <span className="font-mono">{health.supabase.maskedKey}</span>
                  </p>
                  <p className="text-[11px] text-[#5A6552] leading-snug">
                    {health.supabase.statusSummary}
                  </p>
                  {health.checkErrors?.supabase && (
                    <p className="text-[11px] text-amber-800 leading-snug">
                      {health.checkErrors.supabase}
                    </p>
                  )}
                </div>
                <div className="pt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopySqlSchema}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B4D2B] hover:underline cursor-pointer"
                  >
                    <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                    <span>{copiedSql ? 'تم النسخ!' : 'نسخ سكيما SQL'}</span>
                  </button>
                  <span className="text-gray-300">|</span>
                  <button
                    type="button"
                    onClick={() => setShowSqlViewer(true)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B4D2B] hover:underline cursor-pointer"
                  >
                    <FileCode className="h-3 w-3" aria-hidden="true" />
                    <span>عرض السكيما</span>
                  </button>
                </div>
              </div>

              {/* Audio & SpeechSynthesis Card */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 space-y-1.5 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#2D3B22]">Speech &amp; Audio</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        health.checkErrors?.voices || health.checkErrors?.audioPath
                          ? 'bg-rose-100 text-rose-800'
                          : health.audio.arabicVoices.length > 0
                            ? 'bg-[#EEF2E9] text-[#2D3B22]'
                            : 'bg-[#FBF3DC] text-[#9A6F14]'
                      }`}
                    >
                      {health.audio.arabicVoices.length} ar-* voices
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A6552]">
                    Total voices: {health.audio.totalVoices} · TTS clips (mem/disk):{' '}
                    {health.audio.memoryCachedClips}/{health.audio.persistentCachedClips}
                  </p>
                  <p className="text-[11px] text-[#5A6552] truncate">
                    {health.audio.arabicVoices.length > 0
                      ? health.audio.arabicVoices
                          .slice(0, 2)
                          .map((v) => `${v.name} (${v.lang})`)
                          .join(', ')
                      : `AudioContext: ${health.audioContextState} (Web/Gemini fallback)`}
                  </p>
                  {(health.checkErrors?.voices || health.checkErrors?.audioPath) && (
                    <p className="text-[11px] text-rose-700 leading-snug">
                      {health.checkErrors?.voices || health.checkErrors?.audioPath}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    stopArabicSpeech();
                    void handleFullReScan();
                  }}
                  className="text-[11px] font-semibold text-[#3B4D2B] hover:underline cursor-pointer text-left"
                >
                  Reset Audio Playback Lock
                </button>
              </div>

              {/* Data & Cache Scan Card */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 space-y-1.5 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#2D3B22]">Cards &amp; Cache Scan</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        health.checkErrors?.cardsAndCache
                          ? 'bg-rose-100 text-rose-800'
                          : health.vocabCardsWithPlaceholders +
                                health.wordCachePlaceholders +
                                health.vocabCardsNeedingNormalization >
                              0
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-[#EEF2E9] text-[#2D3B22]'
                      }`}
                    >
                      {health.checkErrors?.cardsAndCache
                        ? 'Check Error'
                        : `${
                            health.vocabCardsWithPlaceholders +
                            health.wordCachePlaceholders +
                            health.vocabCardsNeedingNormalization
                          } issues`}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#5A6552]">
                    Placeholders: {health.vocabCardsWithPlaceholders} cards ·{' '}
                    {health.wordCachePlaceholders} cached
                  </p>
                  <p className="text-[11px] text-[#5A6552]">
                    To normalize: {health.vocabCardsNeedingNormalization} (Custom: {health.vocabCardsCustomEdited})
                  </p>
                  {health.checkErrors?.cardsAndCache && (
                    <p className="text-[11px] text-rose-700 leading-snug">
                      {health.checkErrors.cardsAndCache}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Automatic Data & Cache Repair Box */}
            <div className="rounded-2xl border border-[#3B4D2B]/30 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-xs font-bold text-[#1F2718] flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-[#D4A338]" aria-hidden="true" />
                    <span>Automatic Data &amp; Cache Repair · الفحص والإصلاح التلقائي</span>
                  </h4>
                  <p className="mt-0.5 text-[11px] text-[#5A6552]">
                    Detects missing or placeholder translations (e.g. &ldquo;Translation pending&rdquo;),
                    fetches live translations via <span className="font-mono">/api/gemini/generateContent</span>,
                    normalizes cards, and syncs updates to Supabase.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    title="ترجمة البطاقات المعلقة · Fix Missing Translations"
                    onClick={handleRepairMissingTranslations}
                    disabled={repairingTranslations}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4A338]/70 bg-[#FBF3DC] px-2.5 py-1.5 text-[11px] font-bold text-[#1F2718] hover:bg-[#F5E7BC] disabled:opacity-60 shadow-2xs cursor-pointer whitespace-nowrap"
                  >
                    {repairingTranslations ? (
                      <Loader2 className="h-3 w-3 animate-spin text-[#9A6F14]" aria-hidden="true" />
                    ) : (
                      <Languages className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                    )}
                    <span>
                      ترجمة المعلقة
                      {missingTranslationCount > 0 ? ` (${missingTranslationCount})` : ''}
                    </span>
                  </button>

                  <button
                    type="button"
                    title="تشغيل الإصلاح التلقائي للبيانات والكاش · Run Auto-Repair"
                    onClick={handleRunAutoRepair}
                    disabled={repairingTranslations}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3 py-1.5 text-[11px] font-bold text-[#FEF08A] hover:brightness-110 disabled:opacity-60 shadow-xs cursor-pointer whitespace-nowrap"
                  >
                    <Wrench className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                    <span>إصلاح تلقائي</span>
                  </button>
                </div>
              </div>

              {repairingTranslations && translationRepairProgress && (
                <div className="rounded-xl border border-[#D4A338]/50 bg-[#FBF3DC]/70 px-3.5 py-2.5 text-xs text-[#2D3B22] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                    <span className="font-semibold">
                      {translationRepairProgress.phase === 'syncing'
                        ? 'Syncing repaired flashcards to Supabase vocabulary_cards...'
                        : `Translating ${translationRepairProgress.completed + 1} of ${translationRepairProgress.total}: `}
                    </span>
                    {translationRepairProgress.phase === 'translating' &&
                      translationRepairProgress.currentWord && (
                        <span
                          dir="rtl"
                          lang="ar"
                          className="font-arabic-scheherazade text-base font-bold text-[#1F2718]"
                        >
                          {translationRepairProgress.currentWord}
                        </span>
                      )}
                  </div>
                  <span className="font-mono text-[11px] text-[#5A6552]">
                    Fixed: {translationRepairProgress.fixedCount} · Retry:{' '}
                    {translationRepairProgress.retryCount}
                  </span>
                </div>
              )}

              {translationRepairSummary && (
                <div className="rounded-xl border border-[#3B4D2B]/30 bg-[#EEF2E9]/75 p-3 space-y-2 text-xs text-[#1F2718]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-[#2D3B22] flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
                      <span>
                        {translationRepairSummary.affectedCount === 0
                          ? `All ${translationRepairSummary.scannedCount} flashcards already have valid translations.`
                          : `Translation Repair Summary: ${translationRepairSummary.fixedCount} fixed · ${translationRepairSummary.retryCount} still need retry (out of ${translationRepairSummary.affectedCount} scanned)`}
                      </span>
                    </span>
                    {translationRepairSummary.supabaseAttempted && (
                      <span
                        className={`font-semibold text-[11px] ${
                          translationRepairSummary.supabaseSynced
                            ? 'text-[#2D3B22]'
                            : 'text-rose-700'
                        }`}
                      >
                        {translationRepairSummary.supabaseSynced
                          ? `Synced ${translationRepairSummary.supabaseSyncedCount} card(s) to Supabase`
                          : `Supabase sync error: ${translationRepairSummary.supabaseError || 'Check connection'}`}
                      </span>
                    )}
                  </div>

                  {translationRepairSummary.fixedWords.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {translationRepairSummary.fixedWords.slice(0, 8).map((item) => (
                        <span
                          key={item.cardId}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#3B4D2B]/25 bg-white px-2 py-0.5 text-[11px]"
                        >
                          <span dir="rtl" lang="ar" className="font-arabic-scheherazade font-bold">
                            {item.word}
                          </span>
                          <span className="text-[#5A6552]">→ {item.englishMeaning}</span>
                        </span>
                      ))}
                      {translationRepairSummary.fixedWords.length > 8 && (
                        <span className="text-[11px] text-[#5A6552] self-center">
                          +{translationRepairSummary.fixedWords.length - 8} more
                        </span>
                      )}
                    </div>
                  )}

                  {translationRepairSummary.retryItems.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-[#FBF3DC] p-2.5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-[#7A560B]">
                          Still needing retry ({translationRepairSummary.retryItems.length}):
                        </span>
                        <button
                          type="button"
                          onClick={handleRepairMissingTranslations}
                          disabled={repairingTranslations}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#3B4D2B] cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                          <span>Retry Unresolved</span>
                        </button>
                      </div>
                      <ul className="space-y-0.5 text-[11px] text-[#5A6552]">
                        {translationRepairSummary.retryItems.slice(0, 6).map((item) => (
                          <li key={item.cardId}>
                            <span dir="rtl" lang="ar" className="font-arabic-scheherazade font-bold text-[#1F2718]">
                              {item.word}
                            </span>{' '}
                            — {item.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {repairReport && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-xl border border-[#3B4D2B]/25 bg-[#EEF2E9]/70 p-3 text-[11px] text-[#2D3B22]">
                  <div>
                    <span className="block font-bold font-mono text-sm">
                      {repairReport.cleanedVocabPlaceholders +
                        repairReport.removedWordCachePlaceholders +
                        repairReport.repairedOtherAccountCards}
                    </span>
                    <span>Placeholders detected</span>
                  </div>
                  <div>
                    <span className="block font-bold font-mono text-sm">
                      {repairReport.normalizedVocabCards}
                    </span>
                    <span>Cards normalized</span>
                  </div>
                  <div>
                    <span className="block font-bold font-mono text-sm">
                      {repairReport.preservedCustomEditedCards}
                    </span>
                    <span>Custom edits kept</span>
                  </div>
                  <div>
                    <span className="block font-bold font-mono text-sm">
                      {repairReport.clearedGeminiCacheEntries +
                        repairReport.clearedAudioCacheEntries}
                    </span>
                    <span>Stale caches cleared</span>
                  </div>
                </div>
              )}
            </div>

            {/* Live Tool Testers + Primary Admin Gemini API Key Manager Side-by-Side */}
            <div className={isPrimaryAdmin ? 'grid grid-cols-1 lg:grid-cols-2 gap-4 items-start' : ''}>
              {/* Live Tool Testers */}
              <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#1F2718]">
                    Live Tool Testers · اختبار الأدوات مباشرة
                  </h4>
                  <div className="flex items-center gap-2">
                    <label htmlFor="diag-sample-word" className="text-[11px] text-[#5A6552]">
                      Test Arabic Input:
                    </label>
                    <input
                      id="diag-sample-word"
                      dir="rtl"
                      lang="ar"
                      type="text"
                      value={testWordInput}
                      onChange={(e) => setTestWordInput(e.target.value)}
                      className="w-32 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 font-arabic-scheherazade text-base text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    disabled={runningTest !== null}
                    title="Ping Supabase · فحص اتصال سوبابيز"
                    onClick={handleRunSupabasePing}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {runningTest === 'supabase_ping' ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Database className="h-3 w-3 text-[#3B4D2B]" aria-hidden="true" />
                    )}
                    <span>فحص سوبابيز</span>
                  </button>

                  <button
                    type="button"
                    disabled={runningTest !== null}
                    title="Ping Gemini API · فحص اتصال Gemini"
                    onClick={handleRunGeminiPing}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {runningTest === 'gemini_ping' ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Activity className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                    )}
                    <span>فحص Gemini</span>
                  </button>

                  <button
                    type="button"
                    disabled={runningTest !== null}
                    title="Test Translation · اختبار الترجمة الحية"
                    onClick={handleRunTranslationTest}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {runningTest === 'translation' ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Languages className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                    )}
                    <span>اختبار الترجمة</span>
                  </button>

                  <button
                    type="button"
                    disabled={runningTest !== null}
                    title="Test Audio Path · اختبار مسار الصوت"
                    onClick={handleRunAudioTest}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {runningTest === 'audio' ? (
                      <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                    )}
                    <span>اختبار الصوت</span>
                  </button>

                  <button
                    type="button"
                    disabled={runningTest !== null}
                    title="Test Edit & Cache · اختبار التعديل والكاش"
                    onClick={handleRunEditCacheTest}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                    <span>اختبار الكاش</span>
                  </button>

                  <button
                    type="button"
                    title="عرض ونسخ سكيما سوبابيز · Supabase SQL Schema"
                    onClick={() => setShowSqlViewer(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#3B4D2B]/40 bg-[#16200F] px-2.5 py-1.5 text-[11px] font-bold text-[#FACC15] hover:bg-[#233018] cursor-pointer whitespace-nowrap"
                  >
                    <FileCode className="h-3 w-3" aria-hidden="true" />
                    <span>سكيما SQL</span>
                  </button>
                </div>

                {testResults.length > 0 && (
                  <div className="space-y-2 pt-1">
                    {testResults.map((res) => (
                      <div
                        key={res.tool}
                        className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                          res.ok
                            ? 'border-[#3B4D2B]/30 bg-[#EEF2E9]/60 text-[#1F2718]'
                            : 'border-amber-300 bg-[#FEF7E6] text-[#7C4A03]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 font-bold">
                          <span>{res.summary}</span>
                          <span className="font-mono text-[10px] opacity-80">{res.durationMs}ms</span>
                        </div>
                        <p className="mt-1 text-[11px] opacity-90">{res.details}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Primary Admin Only: Gemini API Key Manager Card (Side-by-Side Next to Diagnostic Tool) */}
              {isPrimaryAdmin && (
                <div className="rounded-2xl border-2 border-[#D4A338]/60 bg-gradient-to-br from-white via-[#FAFBF8] to-[#FBF3DC]/40 p-4 space-y-3.5 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#DCE5D3] pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#16200F] text-[#FACC15] shadow-2xs">
                        <KeyRound className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-[#1F2718] flex flex-wrap items-center gap-1.5">
                          <span>Gemini API Key Manager</span>
                          <span className="rounded-md bg-[#16200F] px-2 py-0.5 font-mono text-[10px] text-[#FEF08A]">
                            Primary Admin Only
                          </span>
                        </h4>
                        <p className="text-[11px] text-[#5A6552]">
                          Source: <strong className="text-[#2D3B22]">{apiKeyInfo.source}</strong> · Length:{' '}
                          <span className="font-mono font-semibold">{apiKeyInfo.length}</span> chars
                        </p>
                      </div>
                    </div>

                    <span className="rounded-lg bg-[#EEF2E9] px-2.5 py-1 font-mono text-[11px] font-bold text-[#2D3B22] border border-[#DCE5D3]">
                      {apiKeyInfo.masked}
                    </span>
                  </div>

                  {apiKeyMessage && (
                    <div className="rounded-xl border border-[#3B4D2B]/30 bg-[#EEF2E9] px-3 py-2 text-xs font-medium text-[#2D3B22]">
                      {apiKeyMessage}
                    </div>
                  )}

                  <form onSubmit={handleSaveApiKeyOverride} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="custom-gemini-key" className="text-xs font-semibold text-[#1F2718]">
                        Custom API Key Override (localStorage):
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowCustomApiKey((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#5A6552] hover:text-[#2D3B22] cursor-pointer"
                      >
                        {showCustomApiKey ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Hide</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Show</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <div className="relative flex-1 min-w-0">
                        <KeyRound
                          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7861]"
                          aria-hidden="true"
                        />
                        <input
                          id="custom-gemini-key"
                          type={showCustomApiKey ? 'text' : 'password'}
                          value={customApiKeyInput}
                          onChange={(e) => setCustomApiKeyInput(e.target.value)}
                          placeholder="Paste Gemini API key (e.g. AIza... or AQ...)"
                          className="w-full rounded-xl border border-[#DCE5D3] bg-white pl-8 pr-3 py-2 font-mono text-xs text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none focus:ring-2 focus:ring-[#FACC15]/40"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={savingApiKey || !customApiKeyInput.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3.5 py-2 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                        <span>{savingApiKey ? 'Saving...' : 'Save Key'}</span>
                      </button>
                    </div>
                  </form>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE5D3]/80 pt-3">
                    <div>
                      {apiKeyInfo.hasOverride && (
                        <button
                          type="button"
                          onClick={handleResetToEnvApiKey}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-[#FEF7E6] px-3 py-1.5 text-xs font-semibold text-[#7C4A03] hover:bg-amber-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reset to Env</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={runningTest !== null}
                      onClick={() => {
                        void handleResetCooldownAndTest();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D3B22] px-3.5 py-1.5 text-xs font-bold text-[#FACC15] hover:brightness-110 disabled:opacity-60 shadow-xs cursor-pointer"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${runningTest === 'gemini_ping' ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Reset Cooldown &amp; Test</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Supabase SQL Schema Viewer & Copy Modal */}
      {showSqlViewer && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-[#182111]/75 p-3 sm:p-5 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="supabase-schema-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSqlViewer(false);
          }}
        >
          <div className="animate-popover-in w-full max-w-4xl rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#3E522D] bg-[linear-gradient(135deg,#24301B_0%,#3B4D2B_100%)] px-5 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <Database className="h-5 w-5 text-[#FACC15]" aria-hidden="true" />
                <div>
                  <h3 id="supabase-schema-modal-title" className="text-sm sm:text-base font-bold text-white">
                    Supabase SQL Schema &amp; Row Level Security (RLS)
                  </h3>
                  <p className="text-xs text-[#DCE5D3]">
                    انسخ هذا النص وضعه في Supabase SQL Editor لإنشاء الجداول وسياسات الأمان
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowSqlViewer(false)}
                className="rounded-lg p-1 text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Code Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-[#121A0D] text-[#FAFBF8]">
              <pre className="font-mono text-xs leading-relaxed overflow-x-auto p-3 rounded-xl bg-[#0B1107] text-[#DCE5D3] border border-[#2D3B22]">
                <code>{SUPABASE_SCHEMA_SQL}</code>
              </pre>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE5D3] bg-white px-5 py-3.5">
              <span className="text-xs text-[#5A6552]">
                Includes: <span className="font-semibold">profiles</span>, <span className="font-semibold">vocabulary_cards</span>, <span className="font-semibold">study_notes</span>, <span className="font-semibold">user_progress</span>, <span className="font-semibold">lessons</span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowSqlViewer(false)}
                  className="rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#5A6552] hover:bg-[#EEF2E9] cursor-pointer"
                >
                  إغلاق · Close
                </button>
                <button
                  type="button"
                  onClick={handleCopyLessonsRlsSql}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#3B4D2B]/35 bg-[#EEF2E9] px-3.5 py-1.5 text-xs font-bold text-[#2D3B22] hover:bg-[#DCE5D3] cursor-pointer"
                >
                  {copiedLessonsRlsSql ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#3B4D2B]" aria-hidden="true" />
                      <span>تم نسخ سياسات lessons!</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3.5 w-3.5 text-[#3B4D2B]" aria-hidden="true" />
                      <span>نسخ إصلاح RLS لـ lessons</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCopySqlSchema}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-4 py-1.5 text-xs font-bold text-white hover:brightness-110 shadow-xs cursor-pointer"
                >
                  {copiedSql ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                      <span>تم النسخ بنجاح!</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                      <span>نسخ السكيما كاملة · Copy Full SQL</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
