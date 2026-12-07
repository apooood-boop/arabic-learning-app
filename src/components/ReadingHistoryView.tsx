import { useEffect, useMemo, useRef, useState, type TouchEvent } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Compass,
  Crown,
  Gauge,
  History,
  RotateCcw,
  Sparkles,
  Sprout,
  Trash2,
  Volume2,
} from 'lucide-react';
import { ProficiencyLevel, ReadingHistoryItem } from '../types/arabic';
import { applySmartPartialTashkeel, LEVEL_LABELS, stripTashkeel } from '../utils/arabic';
import {
  HistorySubState,
  sanitizeHistorySubState,
} from '../utils/navigationState';

interface ReadingHistoryViewProps {
  history: ReadingHistoryItem[];
  persistedState?: Partial<HistorySubState>;
  onPersistedStateChange?: (next: HistorySubState) => void;
  onOpenLesson: (lessonId: string) => void;
  onClearHistory: () => void;
  onRemoveHistoryItem: (lessonId: string) => void;
  onGoToLessons: () => void;
}

const SWIPE_REVEAL_WIDTH = 96;
const SWIPE_OPEN_THRESHOLD = 44;
const SWIPE_FULL_DELETE_THRESHOLD = 148;
const SWIPE_VELOCITY_DELETE_PX_MS = 0.6;

function formatRelativeTime(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min${diffMin === 1 ? '' : 's'} ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} hour${diffHours === 1 ? '' : 's'} ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} days ago`;
  return new Date(timestamp).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

function formatDurationCompact(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  const remSec = totalSec % 60;
  if (totalMin < 60) {
    return remSec > 0 ? `${totalMin}m ${remSec}s` : `${totalMin}m`;
  }
  const hrs = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return remMin > 0 ? `${hrs}h ${remMin}m` : `${hrs}h`;
}

const LEVEL_STYLES: Record<
  ProficiencyLevel,
  {
    badgeClass: string;
    borderClass: string;
    gradientClass: string;
    Icon: typeof Sprout;
  }
> = {
  beginner: {
    badgeClass: 'bg-[#EEF2E9] text-[#2D3B22] border-[#DCE5D3]',
    borderClass: 'hover:border-[#3E522D]/60',
    gradientClass: 'from-[#3E522D] to-[#2D3B22]',
    Icon: Sprout,
  },
  intermediate: {
    badgeClass: 'bg-[#FBF3DC] text-[#9A6F14] border-[#E8D7A7]',
    borderClass: 'hover:border-[#D4A338]/70',
    gradientClass: 'from-[#D4A338] to-[#9A6F14]',
    Icon: Compass,
  },
  advanced: {
    badgeClass: 'bg-[#24301B] text-[#E8B948] border-[#3E522D]',
    borderClass: 'hover:border-[#24301B]/70',
    gradientClass: 'from-[#24301B] to-[#3E522D]',
    Icon: Crown,
  },
};

interface SwipeableHistoryItemProps {
  item: ReadingHistoryItem;
  isSwipedOpen: boolean;
  onSwipeOpenChange: (lessonId: string | null) => void;
  onOpenLesson: (lessonId: string) => void;
  onRemoveHistoryItem: (lessonId: string) => void;
}

function SwipeableHistoryItem({
  item,
  isSwipedOpen,
  onSwipeOpenChange,
  onOpenLesson,
  onRemoveHistoryItem,
}: SwipeableHistoryItemProps) {
  const [dragOffsetX, setDragOffsetX] = useState<number>(isSwipedOpen ? -SWIPE_REVEAL_WIDTH : 0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const gestureRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    baseOffset: number;
    lock: 'none' | 'horizontal' | 'vertical';
    lastX: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const deleteTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isDragging && !isDeleting) {
      setDragOffsetX(isSwipedOpen ? -SWIPE_REVEAL_WIDTH : 0);
    }
  }, [isSwipedOpen, isDragging, isDeleting]);

  useEffect(() => {
    return () => {
      if (deleteTimerRef.current !== null) {
        window.clearTimeout(deleteTimerRef.current);
      }
    };
  }, []);

  const triggerAnimatedDelete = () => {
    if (isDeleting) return;
    setIsDeleting(true);
    setIsDragging(false);
    setDragOffsetX(-420);
    deleteTimerRef.current = window.setTimeout(() => {
      onSwipeOpenChange(null);
      onRemoveHistoryItem(item.lessonId);
    }, 180);
  };

  const handleTouchStart = (e: TouchEvent<HTMLElement>) => {
    if (isDeleting || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const baseOffset = isSwipedOpen ? -SWIPE_REVEAL_WIDTH : 0;
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: performance.now(),
      baseOffset,
      lock: 'none',
      lastX: touch.clientX,
    };
    suppressClickRef.current = false;
  };

  const handleTouchMove = (e: TouchEvent<HTMLElement>) => {
    const g = gestureRef.current;
    if (!g || isDeleting || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - g.startX;
    const dy = touch.clientY - g.startY;
    g.lastX = touch.clientX;

    if (g.lock === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        g.lock = 'vertical';
        return;
      }
      g.lock = 'horizontal';
      setIsDragging(true);
      suppressClickRef.current = true;
    }

    if (g.lock !== 'horizontal') return;

    const rawNext = g.baseOffset + dx;
    // Allow swiping left to reveal/delete; apply soft resistance past full-delete threshold
    let clamped = Math.min(0, rawNext);
    if (clamped < -SWIPE_REVEAL_WIDTH) {
      const extra = clamped + SWIPE_REVEAL_WIDTH;
      clamped = -SWIPE_REVEAL_WIDTH + extra * 0.72;
    }
    clamped = Math.max(-210, clamped);
    setDragOffsetX(clamped);
  };

  const handleTouchEnd = () => {
    const g = gestureRef.current;
    gestureRef.current = null;
    if (!g || isDeleting) return;

    if (g.lock !== 'horizontal') {
      setIsDragging(false);
      return;
    }

    setIsDragging(false);
    const totalDx = g.lastX - g.startX;
    const elapsed = Math.max(1, performance.now() - g.startTime);
    const velocityLeft = -totalDx / elapsed;
    const finalOffset = dragOffsetX;

    if (
      finalOffset <= -SWIPE_FULL_DELETE_THRESHOLD ||
      (totalDx < -70 && velocityLeft >= SWIPE_VELOCITY_DELETE_PX_MS)
    ) {
      triggerAnimatedDelete();
      return;
    }

    if (finalOffset <= -SWIPE_OPEN_THRESHOLD) {
      setDragOffsetX(-SWIPE_REVEAL_WIDTH);
      onSwipeOpenChange(item.lessonId);
    } else {
      setDragOffsetX(0);
      if (isSwipedOpen) {
        onSwipeOpenChange(null);
      }
    }
  };

  const handleTouchCancel = () => {
    gestureRef.current = null;
    setIsDragging(false);
    setDragOffsetX(isSwipedOpen ? -SWIPE_REVEAL_WIDTH : 0);
  };

  const meta = LEVEL_STYLES[item.level];
  const LevelIcon = meta.Icon;
  const isMastered = item.progressPercent >= 100;
  const isFullDeleteReady = dragOffsetX <= -SWIPE_FULL_DELETE_THRESHOLD;
  const hasDistinctEn =
    item.titleEn.trim().length > 0 &&
    stripTashkeel(item.titleEn).trim().toLowerCase() !==
      stripTashkeel(item.titleAr).trim().toLowerCase();

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-[#DCE5D3] bg-[#991B1B] shadow-sm transition-all duration-200 hover:shadow-md hover:border-[#D4A338] ${
        isDeleting ? 'opacity-0 scale-[0.98]' : 'opacity-100'
      }`}
    >
      {/* Revealed Delete Action Tray (Right Edge) */}
      <div
        className={`absolute inset-y-0 right-0 flex items-center justify-end transition-colors duration-150 ${
          isFullDeleteReady ? 'bg-[#7F1D1D] w-full' : 'bg-[#991B1B]'
        }`}
        aria-hidden={!isSwipedOpen && dragOffsetX === 0}
      >
        <button
          type="button"
          tabIndex={isSwipedOpen ? 0 : -1}
          onClick={triggerAnimatedDelete}
          aria-label={`Confirm delete ${item.titleEn} from history`}
          className={`flex h-full flex-col items-center justify-center gap-1 px-4 text-white transition-all cursor-pointer ${
            isFullDeleteReady ? 'w-36' : 'w-24 hover:bg-[#7F1D1D]'
          }`}
        >
          <Trash2 className="h-4.5 w-4.5 text-[#FACC15]" aria-hidden="true" />
          <span className="text-[11px] font-bold leading-none">
            {isFullDeleteReady ? 'Release' : 'Delete'}
          </span>
          <span dir="rtl" lang="ar" className="font-arabic-cairo text-[10px] text-[#FEF08A] leading-none">
            {isFullDeleteReady ? 'اترك للحذف' : 'حذف'}
          </span>
        </button>
      </div>

      {/* Swipeable Foreground Card */}
      <article
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
            suppressClickRef.current = false;
            return;
          }
          if (isSwipedOpen) {
            e.preventDefault();
            e.stopPropagation();
            onSwipeOpenChange(null);
          }
        }}
        style={{ transform: `translate3d(${dragOffsetX}px, 0, 0)` }}
        className={`group relative z-10 touch-pan-y bg-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5 ${
          isDragging ? '' : 'transition-transform duration-200 ease-out'
        }`}
      >
        {/* Left: Titles & Level */}
        <div className="space-y-2.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
            >
              <LevelIcon className="h-3 w-3" aria-hidden="true" />
              <span>{LEVEL_LABELS[item.level].en}</span>
            </span>

            <span className="inline-flex items-center gap-1 text-xs text-[#5A6552] font-mono">
              <Clock className="h-3 w-3" aria-hidden="true" />
              <span>Last read: {formatRelativeTime(item.lastReadAt)}</span>
            </span>

            {isMastered && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-[#EEF2E9] text-[#2D3B22] border border-[#DCE5D3] px-2 py-0.5 text-[11px] font-semibold">
                <CheckCircle2 className="h-3 w-3 text-[#2D3B22]" aria-hidden="true" />
                <span>Complete</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2 lg:grid-cols-12 lg:items-baseline lg:gap-4">
            <h3
              dir="rtl"
              lang="ar"
              className={`font-arabic-scheherazade text-[clamp(1.2rem,2.3vw,1.5rem)] font-bold text-[#2D3B22] leading-[1.6] break-words ${
                hasDistinctEn ? 'order-1 lg:order-2 lg:col-span-5 text-right' : 'lg:col-span-12 text-right'
              }`}
            >
              {applySmartPartialTashkeel(item.titleAr)}
            </h3>
            {hasDistinctEn && (
              <h2 className="order-2 lg:order-1 lg:col-span-7 font-display text-[clamp(1.02rem,1.8vw,1.15rem)] font-bold text-[#1F2718] leading-snug group-hover:text-[#9A6F14] transition-colors min-w-0">
                {item.titleEn}
              </h2>
            )}
          </div>

          {/* Engagement details */}
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-[#5A6552]">
            <span className="inline-flex items-center gap-1">
              <BookOpen className="h-3.5 w-3.5 text-[#6B7861]" aria-hidden="true" />
              <span>
                <strong className="font-mono text-[#1F2718]">{item.wordsInteracted}</strong>
                /{item.totalWords} words explored
              </span>
            </span>

            {item.audioListened && (
              <span className="inline-flex items-center gap-1 text-[#9A6F14] font-medium">
                <Volume2 className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                <span>Audio listened</span>
              </span>
            )}

            {item.quizScore && (
              <span className="inline-flex items-center gap-1 text-[#2D3B22] font-medium">
                <Sparkles className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                <span>
                  Quiz: {item.quizScore.correct}/{item.quizScore.total} correct
                </span>
              </span>
            )}

            {(item.timeSpentMs ?? 0) >= 5000 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#DCE5D3] bg-[#FAFBF8] px-2 py-0.5 text-[11px] font-medium text-[#2D3B22]">
                <Gauge className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
                <span className="font-mono tabular-nums">
                  {item.wordsInteracted > 0
                    ? `${Math.max(1, Math.round((item.wordsInteracted / item.timeSpentMs!) * 60000))} WPM`
                    : '0 WPM'}
                </span>
                <span className="text-[#6B7861]">· {formatDurationCompact(item.timeSpentMs!)}</span>
              </span>
            )}
          </div>
        </div>

        {/* Right: Progress bar & Action */}
        <div className="flex flex-col sm:flex-row lg:flex-col items-start lg:items-end justify-between gap-3 shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-[#DCE5D3]/80">
          <div className="w-full sm:w-48 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#5A6552] font-medium">Progress</span>
              <span className="font-mono font-bold text-[#9A6F14] tabular-nums">
                {item.progressPercent}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2E9]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#D4A338] to-[#2D3B22] transition-all duration-300"
                style={{ width: `${Math.min(100, item.progressPercent)}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-end">
            <button
              type="button"
              onClick={triggerAnimatedDelete}
              title="Remove from history"
              aria-label={`Remove ${item.titleEn} from history`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#6B7861] hover:text-[#C2410C] hover:bg-[#FEF2E8] transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => onOpenLesson(item.lessonId)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-semibold text-white hover:bg-[#3E522D] shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>متابعة · Continue</span>
              <ArrowRight className="h-3.5 w-3.5 text-[#E8B948]" aria-hidden="true" />
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}

export function ReadingHistoryView({
  history,
  persistedState,
  onPersistedStateChange,
  onOpenLesson,
  onClearHistory,
  onRemoveHistoryItem,
  onGoToLessons,
}: ReadingHistoryViewProps) {
  const resolveValidFilterLevel = (
    requested: HistorySubState['filterLevel'] | undefined,
    items: ReadingHistoryItem[]
  ): 'all' | ProficiencyLevel => {
    const clean = sanitizeHistorySubState({ filterLevel: requested }).state.filterLevel;
    if (clean === 'all') return 'all';
    return items.some((item) => item.level === clean) ? clean : 'all';
  };

  const [filterLevel, setFilterLevel] = useState<'all' | ProficiencyLevel>(() =>
    resolveValidFilterLevel(persistedState?.filterLevel, history)
  );
  const [openSwipeLessonId, setOpenSwipeLessonId] = useState<string | null>(null);
  const lastEmittedFilterRef = useRef<'all' | ProficiencyLevel>(filterLevel);

  useEffect(() => {
    if (filterLevel !== 'all' && !history.some((item) => item.level === filterLevel)) {
      setFilterLevel('all');
    }
  }, [history, filterLevel]);

  useEffect(() => {
    if (persistedState?.filterLevel === undefined) return;
    const incoming = resolveValidFilterLevel(persistedState.filterLevel, history);
    if (incoming !== lastEmittedFilterRef.current) {
      lastEmittedFilterRef.current = incoming;
      setFilterLevel(incoming);
    }
  }, [persistedState?.filterLevel, history]);

  useEffect(() => {
    if (lastEmittedFilterRef.current !== filterLevel) {
      lastEmittedFilterRef.current = filterLevel;
      onPersistedStateChange?.({ filterLevel });
    }
  }, [filterLevel, onPersistedStateChange]);

  const sortedHistory = useMemo(() => {
    return [...history].sort((a, b) => b.lastReadAt - a.lastReadAt);
  }, [history]);

  const filteredHistory = useMemo(() => {
    if (filterLevel === 'all') return sortedHistory;
    return sortedHistory.filter((item) => item.level === filterLevel);
  }, [sortedHistory, filterLevel]);

  const stats = useMemo(() => {
    const emptyBreakdown: Array<{
      level: ProficiencyLevel;
      count: number;
      timeMs: number;
      sharePercent: number;
    }> = [
      { level: 'beginner', count: 0, timeMs: 0, sharePercent: 0 },
      { level: 'intermediate', count: 0, timeMs: 0, sharePercent: 0 },
      { level: 'advanced', count: 0, timeMs: 0, sharePercent: 0 },
    ];

    if (history.length === 0) {
      return {
        count: 0,
        avgProgress: 0,
        completedCount: 0,
        avgWpm: null as number | null,
        totalTimedWords: 0,
        totalTimedMs: 0,
        timedSessionsCount: 0,
        totalReadingTimeMs: 0,
        avgTimePerTimedSessionMs: 0,
        mostReadCategory: null as {
          level: ProficiencyLevel;
          count: number;
          sharePercent: number;
          timeMs: number;
          tiedLevels: ProficiencyLevel[];
        } | null,
        categoryBreakdown: emptyBreakdown,
      };
    }

    const totalProgress = history.reduce((sum, h) => sum + h.progressPercent, 0);
    const completedCount = history.filter((h) => h.progressPercent >= 100).length;
    const timedItems = history.filter((h) => (h.timeSpentMs ?? 0) > 0);
    const totalTimedMs = timedItems.reduce((sum, h) => sum + Math.max(0, h.timeSpentMs ?? 0), 0);
    const totalTimedWords = timedItems.reduce((sum, h) => sum + (h.wordsInteracted ?? 0), 0);
    const avgWpm =
      totalTimedMs >= 5000
        ? totalTimedWords > 0
          ? Math.max(1, Math.round((totalTimedWords / totalTimedMs) * 60000))
          : 0
        : null;

    const categoryCounts: Record<ProficiencyLevel, number> = {
      beginner: 0,
      intermediate: 0,
      advanced: 0,
    };
    const categoryTimeMs: Record<ProficiencyLevel, number> = {
      beginner: 0,
      intermediate: 0,
      advanced: 0,
    };
    const categoryLatestRead: Record<ProficiencyLevel, number> = {
      beginner: 0,
      intermediate: 0,
      advanced: 0,
    };

    for (const item of history) {
      const lvl: ProficiencyLevel =
        item.level === 'beginner' || item.level === 'intermediate' || item.level === 'advanced'
          ? item.level
          : 'beginner';
      categoryCounts[lvl] += 1;
      categoryTimeMs[lvl] += Math.max(0, item.timeSpentMs ?? 0);
      categoryLatestRead[lvl] = Math.max(categoryLatestRead[lvl], item.lastReadAt ?? 0);
    }

    const levelsOrder: ProficiencyLevel[] = ['beginner', 'intermediate', 'advanced'];
    const rankedLevels = [...levelsOrder].sort((a, b) => {
      if (categoryCounts[b] !== categoryCounts[a]) {
        return categoryCounts[b] - categoryCounts[a];
      }
      if (categoryTimeMs[b] !== categoryTimeMs[a]) {
        return categoryTimeMs[b] - categoryTimeMs[a];
      }
      return categoryLatestRead[b] - categoryLatestRead[a];
    });

    const topLevel = rankedLevels[0];
    const topCount = categoryCounts[topLevel];
    const tiedLevels = levelsOrder.filter((lvl) => categoryCounts[lvl] === topCount && topCount > 0);

    const categoryBreakdown = levelsOrder.map((lvl) => ({
      level: lvl,
      count: categoryCounts[lvl],
      timeMs: categoryTimeMs[lvl],
      sharePercent: Math.round((categoryCounts[lvl] / history.length) * 100),
    }));

    return {
      count: history.length,
      avgProgress: Math.round(totalProgress / history.length),
      completedCount,
      avgWpm,
      totalTimedWords,
      totalTimedMs,
      timedSessionsCount: timedItems.length,
      totalReadingTimeMs: totalTimedMs,
      avgTimePerTimedSessionMs:
        timedItems.length > 0 ? Math.round(totalTimedMs / timedItems.length) : 0,
      mostReadCategory:
        topCount > 0
          ? {
              level: topLevel,
              count: topCount,
              sharePercent: Math.round((topCount / history.length) * 100),
              timeMs: categoryTimeMs[topLevel],
              tiedLevels,
            }
          : null,
      categoryBreakdown,
    };
  }, [history]);

  return (
    <section className="space-y-7 animate-fade-slide-up">
      {/* Studio Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-[#24301B] via-[#2D3B22] to-[#3B4D2B] p-6 sm:p-8 text-[#FAFBF8] shadow-xl">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#FEF08A]">
              <History className="h-4 w-4 text-[#FACC15]" aria-hidden="true" />
              <span>Reading Progress &amp; Speed</span>
              {history.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#DCE5D3]">
                    {history.length} {history.length === 1 ? 'lesson' : 'lessons'}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-2.5 sm:gap-3 min-w-0">
              <h1
                dir="rtl"
                lang="ar"
                className="font-arabic-cairo text-[clamp(1.375rem,3vw,2rem)] font-bold text-[#FACC15] leading-[1.35]"
              >
                سجل القراءة
              </h1>
              <span className="font-display text-[clamp(1.05rem,2vw,1.35rem)] font-semibold text-white">
                Reading History
              </span>
            </div>

            <p className="text-xs sm:text-sm text-[#DCE5D3] leading-relaxed">
              Track reading engagement, word lookups, reading speed (WPM), audio playback, and comprehension quiz scores.
            </p>
          </div>

          {history.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onClearHistory}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#FEF08A]" aria-hidden="true" />
                <span>تصفير السجل · Reset</span>
              </button>
              <button
                type="button"
                onClick={onGoToLessons}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#FACC15] px-4 py-2 text-xs font-bold text-[#1F2718] hover:brightness-105 shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                <span>تصفح الدروس · Lessons</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Summary KPI Cards */}
      {history.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#5A6552]">Lessons Engaged</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1F2718]">
                {stats.count}
              </p>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2E9] text-[#2D3B22]">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </span>
          </div>
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#5A6552]">Average Completion</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#9A6F14]">
                {stats.avgProgress}%
              </p>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FBF3DC] text-[#9A6F14]">
              <Clock className="h-5 w-5 text-[#D4A338]" aria-hidden="true" />
            </span>
          </div>
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="text-xs font-medium text-[#5A6552]">Avg Reading Speed</p>
                <span dir="rtl" lang="ar" className="font-arabic-cairo text-[10px] font-bold text-[#3B4D2B]">
                  سرعة القراءة
                </span>
              </div>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#2D3B22]">
                {stats.avgWpm !== null ? `${stats.avgWpm} WPM` : '—'}
              </p>
              <p className="mt-0.5 text-[11px] text-[#6B7861] leading-snug">
                {stats.totalTimedMs >= 5000
                  ? `${stats.totalTimedWords} words · ${formatDurationCompact(stats.totalTimedMs)}`
                  : 'Open a lesson reader to measure'}
              </p>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2D3B22] text-[#FACC15]">
              <Gauge className="h-5 w-5" aria-hidden="true" />
            </span>
          </div>
          <div className="rounded-2xl border border-[#DCE5D3] bg-white p-4 shadow-sm flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[#5A6552]">Fully Mastered (100%)</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#2D3B22]">
                {stats.completedCount}
              </p>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF2E9] text-[#2D3B22]">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </span>
          </div>
        </div>
      )}

      {/* Reading Summary Section: Total Reading Time & Most Read Lesson Category */}
      {history.length > 0 && (
        <section
          aria-label="Reading summary"
          className="rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-[#EEF2E9] pb-3.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2E9] text-[#2D3B22] border border-[#DCE5D3]">
                <BarChart3 className="h-4.5 w-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#1F2718]">
                    Reading Summary
                  </h2>
                  <span dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#3B4D2B]">
                    ملخص القراءة
                  </span>
                </div>
                <p className="text-xs text-[#5A6552]">
                  Cumulative time spent in the reader and your most frequently studied lesson level.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Total Reading Time Card */}
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-4 sm:p-5 flex flex-col justify-between gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold text-[#5A6552]">Total Reading Time</p>
                    <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] font-bold text-[#3B4D2B]">
                      إجمالي وقت القراءة
                    </span>
                  </div>
                  <p className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-[#2D3B22]">
                    {stats.totalReadingTimeMs >= 1000
                      ? formatDurationCompact(stats.totalReadingTimeMs)
                      : '0s'}
                  </p>
                </div>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#2D3B22] text-[#FACC15]">
                  <Clock className="h-5 w-5" aria-hidden="true" />
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6EDE0] pt-2.5 text-[11px] text-[#5A6552]">
                <span className="font-mono tabular-nums">
                  {stats.timedSessionsCount} of {stats.count} timed{' '}
                  {stats.count === 1 ? 'session' : 'sessions'}
                </span>
                {stats.avgTimePerTimedSessionMs >= 1000 ? (
                  <span className="font-mono font-semibold text-[#2D3B22] tabular-nums">
                    Avg {formatDurationCompact(stats.avgTimePerTimedSessionMs)} / lesson
                  </span>
                ) : (
                  <span className="text-[#6B7861]">Timer tracks active reader time</span>
                )}
              </div>
            </div>

            {/* Most Read Lesson Category Card */}
            <div className="rounded-2xl border border-[#DCE5D3] bg-[#FAFBF8] p-4 sm:p-5 flex flex-col justify-between gap-3">
              {stats.mostReadCategory ? (
                <>
                  {(() => {
                    const top = stats.mostReadCategory;
                    const topMeta = LEVEL_LABELS[top.level];
                    const topStyle = LEVEL_STYLES[top.level];
                    const TopIcon = topStyle.Icon;
                    const hasTie = top.tiedLevels.length > 1;
                    return (
                      <>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-xs font-semibold text-[#5A6552]">
                                Most Read Category
                              </p>
                              <span
                                dir="rtl"
                                lang="ar"
                                className="font-arabic-cairo text-[11px] font-bold text-[#3B4D2B]"
                              >
                                الفئة الأكثر قراءة
                              </span>
                            </div>
                            <div className="flex flex-wrap items-baseline gap-2">
                              <span className="font-display text-xl sm:text-2xl font-bold text-[#1F2718]">
                                {topMeta.en}
                              </span>
                              <span
                                dir="rtl"
                                lang="ar"
                                className="font-arabic-cairo text-base sm:text-lg font-bold text-[#2D3B22]"
                              >
                                ({topMeta.ar})
                              </span>
                            </div>
                            <p className="text-[11px] text-[#5A6552] font-mono tabular-nums">
                              {top.count} {top.count === 1 ? 'lesson' : 'lessons'} ({top.sharePercent}%)
                              {top.timeMs >= 1000 ? ` · ${formatDurationCompact(top.timeMs)}` : ''}
                              {hasTie ? ' · Tied lead' : ''}
                            </p>
                          </div>
                          <span
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${topStyle.badgeClass}`}
                          >
                            <TopIcon className="h-5 w-5" aria-hidden="true" />
                          </span>
                        </div>

                        {/* Category Breakdown Strip */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 border-t border-[#E6EDE0] pt-2.5">
                          {stats.categoryBreakdown.map((entry) => {
                            const label = LEVEL_LABELS[entry.level];
                            const isTop = entry.level === top.level;
                            return (
                              <div
                                key={entry.level}
                                className={`rounded-lg border px-2 py-1.5 text-center ${
                                  isTop
                                    ? 'border-[#3E522D]/40 bg-[#EEF2E9] text-[#1F2718]'
                                    : 'border-[#E6EDE0] bg-white text-[#5A6552]'
                                }`}
                              >
                                <p className="text-[10px] font-semibold leading-tight">
                                  {label.en} · <span className="font-arabic-cairo">{label.ar}</span>
                                </p>
                                <p className="font-mono text-xs font-bold tabular-nums text-[#2D3B22]">
                                  {entry.count}{' '}
                                  <span className="text-[10px] font-medium text-[#6B7861]">
                                    ({entry.sharePercent}%)
                                  </span>
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    );
                  })()}
                </>
              ) : (
                <p className="text-xs text-[#5A6552]">No category data recorded yet.</p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Empty State */}
      {history.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE5D3] bg-white px-6 py-16 text-center max-w-2xl mx-auto shadow-sm space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FBF3DC] text-[#9A6F14]">
            <History className="h-6 w-6 text-[#D4A338]" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-xl font-bold text-[#1F2718]">
              No Reading History Yet
            </h2>
            <p
              dir="rtl"
              lang="ar"
              className="font-arabic-scheherazade text-xl font-bold text-[#2D3B22]"
            >
              لا يوجد سجل قراءة حتى الآن
            </p>
            <p className="text-sm text-[#5A6552] max-w-md mx-auto leading-relaxed pt-1">
              Start reading any lesson in the library. As you explore vocabulary, listen to audio,
              or test comprehension, your activity will be recorded here automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToLessons}
            className="mt-2 inline-flex items-center gap-2 rounded-xl bg-[#2D3B22] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#3E522D] shadow-sm transition-colors cursor-pointer"
          >
            <span>ابدأ القراءة · Start Reading</span>
            <ArrowRight className="h-4 w-4 text-[#E8B948]" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Filter Bar */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-white p-1 shadow-sm">
              <button
                type="button"
                onClick={() => setFilterLevel('all')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  filterLevel === 'all'
                    ? 'bg-[#2D3B22] text-white shadow-xs'
                    : 'text-[#5A6552] hover:text-[#1F2718]'
                }`}
              >
                الكل · All ({history.length})
              </button>
              {(['beginner', 'intermediate', 'advanced'] as ProficiencyLevel[]).map((lvl) => {
                const count = history.filter((h) => h.level === lvl).length;
                return (
                  <button
                    key={lvl}
                    type="button"
                    disabled={count === 0}
                    onClick={() => setFilterLevel(lvl)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                      filterLevel === lvl
                        ? 'bg-[#2D3B22] text-white shadow-xs'
                        : 'text-[#5A6552] hover:text-[#1F2718]'
                    }`}
                  >
                    {LEVEL_LABELS[lvl].ar} · {LEVEL_LABELS[lvl].en} ({count})
                  </button>
                );
              })}
            </div>
            <span className="text-xs text-[#5A6552] font-mono">
              {filteredHistory.length} lesson{filteredHistory.length === 1 ? '' : 's'} shown
            </span>
          </div>

          {/* Mobile Swipe Hint */}
          {filteredHistory.length > 0 && (
            <p className="sm:hidden flex items-center justify-between gap-2 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9]/70 px-3 py-2 text-[11px] text-[#2D3B22]">
              <span>Swipe left on any item to remove</span>
              <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold">
                اسحب لليسار للحذف
              </span>
            </p>
          )}

          {/* History List */}
          <div className="grid grid-cols-1 gap-4">
            {filteredHistory.map((item) => (
              <SwipeableHistoryItem
                key={item.lessonId}
                item={item}
                isSwipedOpen={openSwipeLessonId === item.lessonId}
                onSwipeOpenChange={setOpenSwipeLessonId}
                onOpenLesson={onOpenLesson}
                onRemoveHistoryItem={onRemoveHistoryItem}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
