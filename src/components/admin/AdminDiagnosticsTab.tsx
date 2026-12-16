import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Database,
  FileCode,
  KeyRound,
  Languages,
  Loader2,
  RefreshCw,
  Sparkles,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { LESSONS_RLS_FIX_SQL, SUPABASE_SCHEMA_SQL } from '../../db/supabaseSchemaString';
import { AuthUser, VocabCard, WordAnalysis } from '../../types/arabic';
import {
  formatDiagnosticReportText,
  pingGeminiApiStatus,
  pingSupabaseApiStatus,
  runAdminHealthCheck,
  runAdminVocabTranslationRepair,
  runAutoDataAndCacheRepair,
  testAudioPlaybackTool,
  testTranslationTool,
  testVocabEditAndCacheTool,
  type AdminHealthSnapshot,
  type AutoRepairReport,
  type LiveToolTestResult,
  type TranslationRepairProgress,
  type TranslationRepairSummary,
} from '../../utils/adminDiagnostics';
import { clearAllArabicAudioCaches } from '../../utils/arabic';
import { stopAllAppAudio } from '../../utils/audioManager';
import { clearGeminiResponseCaches } from '../../utils/geminiClient';
import { isCardMissingOrPlaceholderTranslation } from '../../utils/vocabTranslationRepair';

interface AdminDiagnosticsTabProps {
  currentUser: AuthUser;
  vocabCards: VocabCard[];
  analysisCache: Record<string, WordAnalysis>;
  health: AdminHealthSnapshot;
  isScanning: boolean;
  lastScannedAt: number | null;
  resetSignal: number;
  externalSearchQuery?: string;
  externalSectionFilter?: 'all' | 'alerts' | 'health' | 'repair' | 'testers';
  showSqlViewer: boolean;
  onShowSqlViewerChange: (open: boolean) => void;
  onRefreshHealth: () => void;
  onFullReScan: () => Promise<void>;
  onHealthSnapshotUpdate: (snap: AdminHealthSnapshot) => void;
  onVocabRepaired: (nextCards: VocabCard[]) => void;
  onAnalysisCacheRepaired: (nextCache: Record<string, WordAnalysis>) => void;
  onError: (message: string | null) => void;
}

export function AdminDiagnosticsTab({
  currentUser,
  vocabCards,
  analysisCache,
  health,
  isScanning,
  lastScannedAt,
  resetSignal,
  externalSearchQuery = '',
  externalSectionFilter = 'all',
  showSqlViewer,
  onShowSqlViewerChange,
  onRefreshHealth,
  onFullReScan,
  onHealthSnapshotUpdate,
  onVocabRepaired,
  onAnalysisCacheRepaired,
  onError,
}: AdminDiagnosticsTabProps) {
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

  useEffect(() => {
    setRepairReport(null);
    setCopiedReport(false);
  }, [resetSignal]);

  const missingTranslationCount = useMemo(
    () => vocabCards.filter((c) => isCardMissingOrPlaceholderTranslation(c)).length,
    [vocabCards]
  );

  const recordTestResult = (res: LiveToolTestResult) => {
    setTestResults((prev) => [res, ...prev.filter((item) => item.tool !== res.tool)]);
    onRefreshHealth();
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
    stopAllAppAudio();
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

  const handleResetCooldownAndTest = async () => {
    try {
      clearGeminiResponseCaches();
      clearAllArabicAudioCaches();
      onRefreshHealth();
      await handleRunGeminiPing();
    } catch {
      // handled cleanly in test result state
    }
  };

  const handleRunAutoRepair = () => {
    onError(null);
    try {
      const report = runAutoDataAndCacheRepair({
        actorUser: currentUser,
        activeVocabCards: vocabCards,
        analysisCache,
        onVocabRepaired,
        onAnalysisCacheRepaired,
      });
      setRepairReport(report);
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
      onHealthSnapshotUpdate(updatedSnap);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Auto-repair failed.');
    }
  };

  const handleRepairMissingTranslations = async () => {
    if (repairingTranslations) return;
    onError(null);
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
      onHealthSnapshotUpdate(freshHealth);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Missing card translation repair failed.');
    } finally {
      setRepairingTranslations(false);
      setTranslationRepairProgress(null);
    }
  };

  const handleCopySqlSchema = async () => {
    try {
      await navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
      setCopiedSql(true);
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      onError('Could not copy SQL schema to clipboard.');
    }
  };

  const handleCopyLessonsRlsSql = async () => {
    try {
      await navigator.clipboard.writeText(LESSONS_RLS_FIX_SQL);
      setCopiedLessonsRlsSql(true);
      window.setTimeout(() => setCopiedLessonsRlsSql(false), 2500);
    } catch {
      onError('Could not copy lessons RLS SQL to clipboard.');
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
      onError('Could not copy report to clipboard.');
    }
  };

  const diagQuery = externalSearchQuery.trim().toLowerCase();
  const matchesDiagQuery = (keywords: string) =>
    !diagQuery || keywords.toLowerCase().includes(diagQuery);

  const hasGeminiIssue = Boolean(
    health.checkErrors?.gemini || !health.apiKeyConfigured || health.geminiText.cooldownActive
  );
  const hasSupabaseIssue = Boolean(
    !health.supabase.isConfigured || health.checkErrors?.supabase
  );
  const hasAudioIssue = Boolean(
    health.checkErrors?.voices || health.checkErrors?.audioPath || health.audio.arabicVoices.length === 0
  );
  const totalCardIssues =
    health.vocabCardsWithPlaceholders +
    health.wordCachePlaceholders +
    health.vocabCardsNeedingNormalization;
  const hasCardsIssue = Boolean(health.checkErrors?.cardsAndCache || totalCardIssues > 0);

  const showHealthGrid =
    externalSectionFilter === 'all' ||
    externalSectionFilter === 'health' ||
    externalSectionFilter === 'alerts';
  const showGeminiCard =
    showHealthGrid &&
    (externalSectionFilter !== 'alerts' || hasGeminiIssue) &&
    matchesDiagQuery('gemini api quota key cooldown الذكاء الاصطناعي');
  const showSupabaseCard =
    showHealthGrid &&
    (externalSectionFilter !== 'alerts' || hasSupabaseIssue) &&
    matchesDiagQuery('supabase cloud db database sql schema ربط قاعدة البيانات سوبابيز');
  const showAudioCard =
    showHealthGrid &&
    (externalSectionFilter !== 'alerts' || hasAudioIssue) &&
    matchesDiagQuery('speech audio voices tts الصوت النطق');
  const showCardsCard =
    showHealthGrid &&
    (externalSectionFilter !== 'alerts' || hasCardsIssue) &&
    matchesDiagQuery('cards cache scan placeholders vocab الكروت البطاقات الكاش');
  const showApiKeyCheckBanner =
    (externalSectionFilter === 'all' ||
      externalSectionFilter === 'health' ||
      externalSectionFilter === 'testers' ||
      (externalSectionFilter === 'alerts' && hasGeminiIssue)) &&
    matchesDiagQuery('api key gemini status check worker secret صوت مفتاح الذكاء الاصطناعي');
  const showRepairSection =
    (externalSectionFilter === 'all' ||
      externalSectionFilter === 'repair' ||
      (externalSectionFilter === 'alerts' && (missingTranslationCount > 0 || hasCardsIssue))) &&
    matchesDiagQuery('auto repair translations cache fix الإصلاح التلقائي الترجمة الكاش');
  const showTestersSection =
    (externalSectionFilter === 'all' || externalSectionFilter === 'testers') &&
    matchesDiagQuery('live tool testers ping db ai dict audio cache sql اختبار الأدوات الصوت الترجمة سوبابيز');

  const noDiagMatches =
    !showApiKeyCheckBanner &&
    !showGeminiCard &&
    !showSupabaseCard &&
    !showAudioCard &&
    !showCardsCard &&
    !showRepairSection &&
    !showTestersSection;

  return (
    <>
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
        {/* Header Bar with Re-Scan + Last Scanned Timestamp + Copy Report */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Activity className="h-4 w-4 text-[#2D3B22]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[#1F2718]">
                Fault Diagnostics &amp; System Health
              </h3>
            </div>
            <p className="mt-0.5 text-[11px] text-[#4A5543]" aria-live="polite">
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
              onClick={() => void onFullReScan()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-3 py-1 text-[11px] font-bold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-70 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              {isScanning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4A338]" aria-hidden="true" />
                  <span>جاري الفحص... · Scanning</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                  <span>فحص الآن · Scan</span>
                </>
              )}
            </button>
            <button
              type="button"
              title="نسخ تقرير الفحص · Copy Diagnostics Report"
              onClick={handleCopyReport}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#3B4D2B]/35 bg-[#16200F] px-3 py-1 text-[11px] font-bold text-[#FACC15] hover:bg-[#233018] cursor-pointer whitespace-nowrap touch-manipulation"
            >
              {copiedReport ? (
                <>
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>تم النسخ! · Copied</span>
                </>
              ) : (
                <>
                  <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>نسخ التقرير · Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        {noDiagMatches && (
          <div className="rounded-2xl border border-dashed border-[#DCE5D3] bg-white p-8 text-center text-xs text-[#4A5543]">
            لا توجد بطاقات فحص أو أدوات مطابقة لعوامل البحث الحالية · No matching diagnostic checks found.
          </div>
        )}

        {/* Dedicated Read-Only API Key & Neural Voice Check Item */}
        {showApiKeyCheckBanner && (
          <div className="rounded-2xl border border-[#3B4D2B]/35 bg-white p-4 space-y-3 shadow-2xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                    health.apiKeyConfigured
                      ? 'border-[#3B4D2B]/30 bg-[#EEF2E9] text-[#2D3B22]'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                  }`}
                >
                  <KeyRound className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-xs sm:text-sm font-bold text-[#1F2718]">
                      فحص مفتاح Gemini API وحالة النطق · API Key &amp; Voice Check
                    </h4>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        isScanning
                          ? 'bg-[#EEF2E9] text-[#4A5543]'
                          : !health.apiKeyConfigured
                            ? 'bg-rose-100 text-rose-800'
                            : health.geminiText.cooldownActive
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-[#EEF2E9] text-[#2D3B22]'
                      }`}
                    >
                      {isScanning
                        ? 'جاري الفحص... · Checking'
                        : !health.apiKeyConfigured
                          ? 'غير مضبوط · Missing Key'
                          : health.geminiText.cooldownActive
                            ? `تهدئة مؤقتة (${health.geminiText.cooldownRemainingSec}s)`
                            : 'مفتاح API متصل · Active'}
                    </span>
                    {health.serverRuntime && (
                      <span className="rounded-md border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-0.5 font-mono text-[10px] text-[#4A5543]">
                        {health.serverRuntime === 'cloudflare-worker'
                          ? 'Cloudflare Worker'
                          : 'Node Express'}
                      </span>
                    )}
                  </div>

                  <p className="font-mono text-[11px] text-[#1F2718] break-all">
                    {health.apiKeyMasked}
                  </p>
                  <p className="text-[11px] text-[#4A5543] leading-relaxed">
                    {health.geminiStatusSummary}
                  </p>
                  <p className="text-[11px] text-[#4A5543]">
                    <span className="font-semibold text-[#2D3B22]">محرك الصوت · TTS Engine:</span>{' '}
                    {health.audio.lastTtsPlaybackSource === 'gemini-wav' ||
                    health.audio.lastTtsPlaybackSource === 'cache-wav'
                      ? `Gemini Neural WAV (${health.audio.lastTtsModel || 'gemini-3.8-flash-lite-tts'})`
                      : health.audio.lastTtsPlaybackSource
                        ? `Fallback (${health.audio.lastTtsPlaybackSource}${
                            health.audio.lastTtsFallbackReason
                              ? ` · ${health.audio.lastTtsFallbackReason}`
                              : ''
                          })`
                        : health.apiKeyConfigured
                          ? 'Gemini 3.8 Neural TTS Ready (v1beta interactions)'
                          : 'Fallback Robotic Voice (بانتظار ضبط GEMINI_API_KEY على الخادم)'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isScanning || runningTest !== null}
                  onClick={async () => {
                    await onFullReScan();
                    await handleRunGeminiPing();
                  }}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-3 py-1.5 text-[11px] font-bold text-[#FEF08A] hover:bg-[#3B4D2B] disabled:opacity-60 cursor-pointer whitespace-nowrap touch-manipulation"
                >
                  {isScanning || runningTest === 'gemini_ping' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FACC15]" aria-hidden="true" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                  )}
                  <span>فحص مفتاح API · Check Key</span>
                </button>

                <button
                  type="button"
                  disabled={runningTest !== null}
                  onClick={handleRunAudioTest}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap touch-manipulation"
                >
                  {runningTest === 'audio' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                  )}
                  <span>اختبار الصوت · Test Voice</span>
                </button>
              </div>
            </div>

            {!health.apiKeyConfigured && (
              <div className="rounded-xl border border-amber-300 bg-[#FEF7E6] px-3 py-2 text-[11px] text-[#7C4A03] space-y-1">
                <p className="font-bold">
                  لماذا يظهر الصوت البديل أو رسالة Missing GEMINI_API_KEY؟
                </p>
                <p>
                  {health.serverRuntime === 'cloudflare-worker'
                    ? 'على Cloudflare Workers لا تُقرأ الأسرار من GitHub تلقائياً؛ يجب إضافة المتغير GEMINI_API_KEY في لوحة Cloudflare: Workers & Pages → Settings → Variables & Secrets (أو عبر الأمر wrangler secret put GEMINI_API_KEY).'
                    : 'تأكد من ضبط المتغير السري GEMINI_API_KEY في إعدادات الأسرار على الخادم (Settings > Secrets) ثم أعد فحص المفتاح.'}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Health Cards Grid */}
        {(showGeminiCard || showSupabaseCard || showAudioCard || showCardsCard) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Gemini API Key & Quota Card */}
          {showGeminiCard && (
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 space-y-1.5 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
              <p className="text-[11px] text-[#4A5543]">{health.geminiStatusSummary}</p>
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
          )}

          {/* Supabase Cloud Database Card */}
          {showSupabaseCard && (
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 space-y-1.5 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
              <p
                className="font-mono text-[11px] text-[#1F2718] truncate"
                title={health.supabase.url || 'Not configured'}
              >
                {health.supabase.url || 'VITE_SUPABASE_URL missing'}
              </p>
              <p className="text-[11px] text-[#4A5543]">
                Anon Key: <span className="font-mono">{health.supabase.maskedKey}</span>
              </p>
              <p className="text-[11px] text-[#4A5543] leading-snug">
                {health.supabase.statusSummary}
              </p>
              {health.checkErrors?.supabase && (
                <p className="text-[11px] text-amber-800 leading-snug">
                  {health.checkErrors.supabase}
                </p>
              )}
            </div>
            <div className="pt-1 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopySqlSchema}
                className="inline-flex min-h-[28px] items-center gap-1 text-[11px] font-semibold text-[#3B4D2B] hover:underline cursor-pointer"
              >
                <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                <span>{copiedSql ? 'تم النسخ! · Copied' : 'نسخ SQL · Copy SQL'}</span>
              </button>
              <span className="text-[#DCE5D3]">|</span>
              <button
                type="button"
                onClick={() => onShowSqlViewerChange(true)}
                className="inline-flex min-h-[28px] items-center gap-1 text-[11px] font-semibold text-[#3B4D2B] hover:underline cursor-pointer"
              >
                <FileCode className="h-3 w-3" aria-hidden="true" />
                <span>عرض السكيما · View SQL</span>
              </button>
            </div>
          </div>
          )}

          {/* Audio & SpeechSynthesis Card */}
          {showAudioCard && (
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 space-y-1.5 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
              <p className="text-[11px] text-[#4A5543]">
                Total voices: {health.audio.totalVoices} · TTS clips (mem/disk):{' '}
                {health.audio.memoryCachedClips}/{health.audio.persistentCachedClips}
              </p>
              <p className="text-[11px] text-[#4A5543] truncate">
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
                stopAllAppAudio();
                void onFullReScan();
              }}
              className="min-h-[28px] text-[11px] font-semibold text-[#3B4D2B] hover:underline cursor-pointer text-left"
            >
              تصفير الصوت · Reset Audio
            </button>
          </div>
          )}

          {/* Data & Cache Scan Card */}
          {showCardsCard && (
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-3.5 space-y-1.5 flex flex-col justify-between">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
              <p className="text-[11px] text-[#4A5543]">
                Placeholders: {health.vocabCardsWithPlaceholders} cards ·{' '}
                {health.wordCachePlaceholders} cached
              </p>
              <p className="text-[11px] text-[#4A5543]">
                To normalize: {health.vocabCardsNeedingNormalization} (Custom: {health.vocabCardsCustomEdited})
              </p>
              {health.checkErrors?.cardsAndCache && (
                <p className="text-[11px] text-rose-700 leading-snug">
                  {health.checkErrors.cardsAndCache}
                </p>
              )}
            </div>
          </div>
          )}
        </div>
        )}

        {/* Automatic Data & Cache Repair Box */}
        {showRepairSection && (
        <div className="rounded-2xl border border-[#3B4D2B]/30 bg-white p-4 space-y-3">
          <div className="flex flex-col gap-3">
            <div className="w-full min-w-0">
              <h4 className="text-xs font-bold text-[#1F2718] flex flex-wrap items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-[#D4A338]" aria-hidden="true" />
                <span>Automatic Data &amp; Cache Repair · الفحص والإصلاح التلقائي</span>
              </h4>
              <p className="mt-0.5 text-[11px] text-[#4A5543]">
                Detects missing or placeholder translations (e.g. &ldquo;Translation pending&rdquo;),
                fetches live translations via <span className="font-mono">/api/word/analyze</span>,
                normalizes cards, and syncs updates to Supabase.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                title="ترجمة البطاقات المعلقة · Fix Missing Translations"
                onClick={handleRepairMissingTranslations}
                disabled={repairingTranslations}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#D4A338]/70 bg-[#FBF3DC] px-3 py-1.5 text-[11px] font-bold text-[#1F2718] hover:bg-[#F5E7BC] disabled:opacity-60 shadow-2xs cursor-pointer whitespace-nowrap touch-manipulation"
              >
                {repairingTranslations ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9A6F14]" aria-hidden="true" />
                ) : (
                  <Languages className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span>
                  ترجمة المعلقة · Translate
                  {missingTranslationCount > 0 ? ` (${missingTranslationCount})` : ''}
                </span>
              </button>

              <button
                type="button"
                title="تشغيل الإصلاح التلقائي للبيانات والكاش · Run Auto-Repair"
                onClick={handleRunAutoRepair}
                disabled={repairingTranslations}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-3.5 py-1.5 text-[11px] font-bold text-[#FEF08A] hover:brightness-110 disabled:opacity-60 shadow-xs cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <Wrench className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                <span>إصلاح تلقائي · Auto Repair</span>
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
              <span className="font-mono text-[11px] text-[#4A5543]">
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
                      <span className="text-[#4A5543]">→ {item.englishMeaning}</span>
                    </span>
                  ))}
                  {translationRepairSummary.fixedWords.length > 8 && (
                    <span className="text-[11px] text-[#4A5543] self-center">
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
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#2D3B22] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#3B4D2B] disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3 text-[#FACC15]" aria-hidden="true" />
                      <span>إعادة المحاولة · Retry</span>
                    </button>
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-[#4A5543]">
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
        )}

        {/* Live Tool Testers */}
        {showTestersSection && (
        <div>
          {/* Live Tool Testers */}
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-[#1F2718]">
                Live Tool Testers · اختبار الأدوات مباشرة
              </h4>
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="diag-sample-word" className="text-[11px] text-[#4A5543]">
                  Test Arabic Input:
                </label>
                <input
                  id="diag-sample-word"
                  dir="rtl"
                  lang="ar"
                  type="text"
                  value={testWordInput}
                  onChange={(e) => setTestWordInput(e.target.value)}
                  className="min-h-[34px] w-32 rounded-lg border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1 font-arabic-scheherazade text-base text-[#1F2718] focus:border-[#3B4D2B] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={runningTest !== null}
                title="Ping Supabase · فحص اتصال سوبابيز"
                onClick={handleRunSupabasePing}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap touch-manipulation"
              >
                {runningTest === 'supabase_ping' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Database className="h-3.5 w-3.5 text-[#3B4D2B]" aria-hidden="true" />
                )}
                <span>فحص سوبابيز · Ping DB</span>
              </button>

              <button
                type="button"
                disabled={runningTest !== null}
                title="Ping Gemini API · فحص اتصال Gemini"
                onClick={handleRunGeminiPing}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap touch-manipulation"
              >
                {runningTest === 'gemini_ping' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Activity className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span>فحص الذكاء · Ping AI</span>
              </button>

              <button
                type="button"
                disabled={runningTest !== null}
                title="Clear AI & audio caches then test server AI"
                onClick={() => void handleResetCooldownAndTest()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[#9A6F14] ${runningTest === 'gemini_ping' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>تصفير واختبار · Reset &amp; Test AI</span>
              </button>

              <button
                type="button"
                disabled={runningTest !== null}
                title="Test Translation · اختبار الترجمة الحية"
                onClick={handleRunTranslationTest}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap touch-manipulation"
              >
                {runningTest === 'translation' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Languages className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span>اختبار الترجمة · Test Dict</span>
              </button>

              <button
                type="button"
                disabled={runningTest !== null}
                title="Test Audio Path · اختبار مسار الصوت"
                onClick={handleRunAudioTest}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap touch-manipulation"
              >
                {runningTest === 'audio' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span>اختبار الصوت · Test Audio</span>
              </button>

              <button
                type="button"
                disabled={runningTest !== null}
                title="Test Edit & Cache · اختبار التعديل والكاش"
                onClick={handleRunEditCacheTest}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-2.5 py-1.5 text-[11px] font-semibold text-[#2D3B22] hover:border-[#3B4D2B]/40 hover:bg-[#EEF2E9] disabled:opacity-60 cursor-pointer whitespace-nowrap touch-manipulation"
              >
                {runningTest === 'vocab_edit_cache' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                )}
                <span>اختبار الكاش · Test Cache</span>
              </button>

              <button
                type="button"
                title="عرض ونسخ سكيما سوبابيز · Supabase SQL Schema"
                onClick={() => onShowSqlViewerChange(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#3B4D2B]/40 bg-[#16200F] px-2.5 py-1.5 text-[11px] font-bold text-[#FACC15] hover:bg-[#233018] cursor-pointer whitespace-nowrap touch-manipulation"
              >
                <FileCode className="h-3.5 w-3.5" aria-hidden="true" />
                <span>سكيما · SQL Schema</span>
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
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                      <span>{res.summary}</span>
                      <span className="font-mono text-[10px] opacity-80">{res.durationMs}ms</span>
                    </div>
                    <p className="mt-1 text-[11px] opacity-90">{res.details}</p>
                  </div>
                ))}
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
            if (e.target === e.currentTarget) onShowSqlViewerChange(false);
          }}
        >
          <div className="animate-popover-in w-full max-w-4xl rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]">
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-[#3E522D] bg-[linear-gradient(135deg,#24301B_0%,#3B4D2B_100%)] px-5 py-4 text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <Database className="h-5 w-5 shrink-0 text-[#FACC15]" aria-hidden="true" />
                <div className="min-w-0">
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
                aria-label="Close SQL schema modal"
                onClick={() => onShowSqlViewerChange(false)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Code Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 bg-[#121A0D] text-[#FAFBF8]">
              <pre className="font-mono text-xs leading-relaxed overflow-x-auto p-3 rounded-xl bg-[#0B1107] text-[#DCE5D3] border border-[#2D3B22]">
                <code>{SUPABASE_SCHEMA_SQL}</code>
              </pre>
            </div>

            {/* Footer Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#DCE5D3] bg-white px-5 py-3.5">
              <span className="text-xs text-[#4A5543]">
                Includes: <span className="font-semibold">profiles</span>, <span className="font-semibold">vocabulary_cards</span>, <span className="font-semibold">study_notes</span>, <span className="font-semibold">user_progress</span>, <span className="font-semibold">lessons</span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onShowSqlViewerChange(false)}
                  className="min-h-[36px] rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#4A5543] hover:bg-[#EEF2E9] whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  إغلاق · Close
                </button>
                <button
                  type="button"
                  onClick={handleCopyLessonsRlsSql}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#3B4D2B]/35 bg-[#EEF2E9] px-3.5 py-1.5 text-xs font-bold text-[#2D3B22] hover:bg-[#DCE5D3] whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  {copiedLessonsRlsSql ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#3B4D2B]" aria-hidden="true" />
                      <span>تم النسخ! · Copied</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3.5 w-3.5 text-[#3B4D2B]" aria-hidden="true" />
                      <span>نسخ RLS · Copy RLS</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCopySqlSchema}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[linear-gradient(135deg,#2D3B22_0%,#3B4D2B_100%)] px-4 py-1.5 text-xs font-bold text-white hover:brightness-110 shadow-xs whitespace-nowrap cursor-pointer touch-manipulation"
                >
                  {copiedSql ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                      <span>تم النسخ! · Copied</span>
                    </>
                  ) : (
                    <>
                      <ClipboardCopy className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
                      <span>نسخ السكيما · Copy SQL</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
