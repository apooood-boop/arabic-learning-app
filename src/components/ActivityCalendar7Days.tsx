import { useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Layers,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { ReadingHistoryItem, VocabCard } from '../types/arabic';
import type { DailyStudyLog } from './WeeklyVocabChart';

export type ActivityCalendarFilter = 'all' | 'words' | 'reading';

interface ActivityCalendar7DaysProps {
  vocabCards: VocabCard[];
  dailyLogs: Record<string, DailyStudyLog>;
  readingHistory: ReadingHistoryItem[];
  streakFreezeProtectedDates?: string[];
  onQuickStudy?: () => void;
  onGoToLessons?: () => void;
}

interface DayActivitySnapshot {
  dateKey: string;
  isToday: boolean;
  dayShortEn: string;
  dayShortAr: string;
  dayNumber: string;
  fullDateEn: string;
  wordsLearnedOrSaved: number;
  wordsReviewed: number;
  wordsActionsTotal: number;
  lessonsRead: number;
  readingMinutes: number;
  quizCompleted: number;
  readingActionsTotal: number;
  combinedActivityTotal: number;
  isFreezeProtected: boolean;
}

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function ActivityCalendar7Days({
  vocabCards,
  dailyLogs,
  readingHistory,
  streakFreezeProtectedDates = [],
  onQuickStudy,
  onGoToLessons,
}: ActivityCalendar7DaysProps) {
  const [filterMode, setFilterMode] = useState<ActivityCalendarFilter>('all');
  const todayDateKey = useMemo(() => toLocalDateKey(new Date()), []);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(todayDateKey);
  const [hoveredDayKey, setHoveredDayKey] = useState<string | null>(null);

  const protectedSet = useMemo(
    () => new Set(streakFreezeProtectedDates),
    [streakFreezeProtectedDates]
  );

  const daysData = useMemo<DayActivitySnapshot[]>(() => {
    const today = new Date();
    const dates: Date[] = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      dates.push(d);
    }

    const addedByDay = new Map<string, number>();
    const learnedByDay = new Map<string, number>();
    const reviewedByDay = new Map<string, number>();

    for (const card of vocabCards) {
      const createdKey = toLocalDateKey(new Date(card.createdAt));
      addedByDay.set(createdKey, (addedByDay.get(createdKey) ?? 0) + 1);
      if (card.status === 'learned') {
        const learnedKey = toLocalDateKey(new Date(card.lastReviewedAt ?? card.createdAt));
        learnedByDay.set(learnedKey, (learnedByDay.get(learnedKey) ?? 0) + 1);
      }
      if (card.lastReviewedAt) {
        const revKey = toLocalDateKey(new Date(card.lastReviewedAt));
        reviewedByDay.set(revKey, (reviewedByDay.get(revKey) ?? 0) + 1);
      }
    }

    const historyLessonsByDay = new Map<string, Set<string>>();
    const historyMinutesByDay = new Map<string, number>();
    const historyQuizzesByDay = new Map<string, number>();

    for (const item of readingHistory) {
      if (!item.lastReadAt) continue;
      const key = toLocalDateKey(new Date(item.lastReadAt));
      const set = historyLessonsByDay.get(key) ?? new Set<string>();
      set.add(item.lessonId);
      historyLessonsByDay.set(key, set);

      if (item.timeSpentMs && item.timeSpentMs > 0) {
        historyMinutesByDay.set(
          key,
          (historyMinutesByDay.get(key) ?? 0) + Math.max(1, Math.round(item.timeSpentMs / 60000))
        );
      }
      if (item.quizCompleted) {
        historyQuizzesByDay.set(key, (historyQuizzesByDay.get(key) ?? 0) + 1);
      }
    }

    return dates.map((d) => {
      const dateKey = toLocalDateKey(d);
      const log = dailyLogs[dateKey];

      const wordsLearnedOrSaved = Math.max(
        log?.added ?? 0,
        addedByDay.get(dateKey) ?? 0,
        learnedByDay.get(dateKey) ?? 0
      );
      const wordsReviewed = Math.max(log?.reviewed ?? 0, reviewedByDay.get(dateKey) ?? 0);
      const wordsActionsTotal = wordsLearnedOrSaved + wordsReviewed + (log?.translated ?? 0);

      const historyLessonCount = historyLessonsByDay.get(dateKey)?.size ?? 0;
      const logLessonCount = Math.max(
        log?.lessonsRead ?? 0,
        Array.isArray(log?.readingLessonIds) ? log.readingLessonIds.length : 0
      );
      const lessonsRead = Math.max(historyLessonCount, logLessonCount);

      const readingMinutes = Math.max(
        log?.readingMinutes ?? 0,
        historyMinutesByDay.get(dateKey) ?? (lessonsRead > 0 ? lessonsRead * 3 : 0)
      );
      const quizCompleted = Math.max(
        log?.quizCompletedCount ?? 0,
        historyQuizzesByDay.get(dateKey) ?? 0
      );
      const readingActionsTotal = lessonsRead + quizCompleted;

      return {
        dateKey,
        isToday: dateKey === todayDateKey,
        dayShortEn: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dayShortAr: d.toLocaleDateString('ar-EG', { weekday: 'short' }),
        dayNumber: String(d.getDate()),
        fullDateEn: d.toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'short',
          day: 'numeric',
        }),
        wordsLearnedOrSaved,
        wordsReviewed,
        wordsActionsTotal,
        lessonsRead,
        readingMinutes,
        quizCompleted,
        readingActionsTotal,
        combinedActivityTotal: wordsActionsTotal + readingActionsTotal,
        isFreezeProtected: protectedSet.has(dateKey),
      };
    });
  }, [vocabCards, dailyLogs, readingHistory, protectedSet, todayDateKey]);

  const activeDay = useMemo(() => {
    const targetKey = hoveredDayKey || selectedDayKey;
    return daysData.find((d) => d.dateKey === targetKey) ?? daysData[daysData.length - 1];
  }, [daysData, hoveredDayKey, selectedDayKey]);

  const activeDaysCount = useMemo(() => {
    return daysData.filter((d) => {
      if (filterMode === 'words') return d.wordsActionsTotal > 0;
      if (filterMode === 'reading') return d.readingActionsTotal > 0;
      return d.combinedActivityTotal > 0 || d.isFreezeProtected;
    }).length;
  }, [daysData, filterMode]);

  return (
    <section
      aria-label="7-day unified activity calendar"
      className="flex h-full flex-col justify-between gap-4 rounded-2xl border border-[#DCE5D3] bg-white p-5 sm:p-6 shadow-xs"
    >
      <div className="space-y-4">
        {/* Harmonized Header + 3-Tab Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#EEF2E9]">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] text-[#2D3B22]">
              <CalendarDays className="h-4.5 w-4.5 text-[#3E522D]" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h3 className="font-display text-sm sm:text-base font-bold text-[#1F2718] leading-snug">
                  7-Day Study Activity Calendar
                </h3>
                <span
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-xs font-semibold text-[#5A6552]"
                >
                  تقويم النشاط الأسبوعي
                </span>
              </div>
              <p className="text-[11px] text-[#5A6552] leading-snug">
                <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                  {activeDaysCount}/7
                </span>{' '}
                active days · Tap or hover any day
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Filter 7-day activity calendar"
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9]/75 p-1 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'all'}
              onClick={() => setFilterMode('all')}
              className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                filterMode === 'all'
                  ? 'bg-[#2D3B22] text-[#FACC15] font-bold shadow-2xs'
                  : 'text-[#4A5543] hover:text-[#1F2718]'
              }`}
            >
              الكل · All
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'words'}
              onClick={() => setFilterMode('words')}
              className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                filterMode === 'words'
                  ? 'bg-[#2D3B22] text-[#FACC15] font-bold shadow-2xs'
                  : 'text-[#4A5543] hover:text-[#1F2718]'
              }`}
            >
              المفردات · Words
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filterMode === 'reading'}
              onClick={() => setFilterMode('reading')}
              className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                filterMode === 'reading'
                  ? 'bg-[#2D3B22] text-[#FACC15] font-bold shadow-2xs'
                  : 'text-[#4A5543] hover:text-[#1F2718]'
              }`}
            >
              القراءة · Reading
            </button>
          </div>
        </div>

        {/* 7 Interactive Day Cells */}
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {daysData.map((day) => {
            const metricCount =
              filterMode === 'words'
                ? day.wordsActionsTotal
                : filterMode === 'reading'
                ? day.readingActionsTotal
                : day.combinedActivityTotal;
            const isSelected = activeDay?.dateKey === day.dateKey;
            const hasWords = day.wordsActionsTotal > 0;
            const hasReading = day.readingActionsTotal > 0;
            const isActive = metricCount > 0 || (filterMode === 'all' && day.isFreezeProtected);

            const intensityClass = !isActive
              ? 'border-[#DCE5D3] bg-[#FAFBF8] text-[#5A6552]'
              : metricCount >= 8
              ? 'border-[#2D3B22] bg-[#2D3B22] text-white'
              : metricCount >= 3
              ? 'border-[#3E522D]/60 bg-[#DCE5D3]/70 text-[#1F2718]'
              : 'border-[#E8B948]/75 bg-[#FBF3DC]/80 text-[#1F2718]';

            return (
              <button
                key={day.dateKey}
                type="button"
                onMouseEnter={() => setHoveredDayKey(day.dateKey)}
                onMouseLeave={() => setHoveredDayKey(null)}
                onFocus={() => setHoveredDayKey(day.dateKey)}
                onBlur={() => setHoveredDayKey(null)}
                onClick={() => setSelectedDayKey(day.dateKey)}
                aria-pressed={selectedDayKey === day.dateKey}
                aria-label={`${day.fullDateEn}: ${day.wordsActionsTotal} vocabulary actions, ${day.lessonsRead} reading lessons`}
                className={`group relative flex flex-col items-center justify-between rounded-xl border px-1 py-2 sm:px-2 sm:py-2.5 text-center transition-all cursor-pointer touch-manipulation ${intensityClass} ${
                  isSelected
                    ? 'ring-2 ring-[#D4A338] ring-offset-1 ring-offset-white'
                    : 'hover:border-[#3E522D]/65'
                }`}
              >
                <span
                  className={`text-[10px] font-semibold uppercase tracking-tight ${
                    metricCount >= 8 && isActive ? 'text-[#DCE5D3]' : 'text-[#5A6552]'
                  }`}
                >
                  {day.dayShortEn}
                </span>

                <span
                  className={`my-1 font-mono text-sm sm:text-base font-bold tabular-nums leading-none ${
                    metricCount >= 8 && isActive ? 'text-[#FACC15]' : 'text-[#1F2718]'
                  }`}
                >
                  {day.dayNumber}
                </span>

                {/* Dual Activity Dots */}
                <div className="flex items-center justify-center gap-1 min-h-[12px]">
                  {day.isFreezeProtected && !hasWords && !hasReading ? (
                    <ShieldCheck
                      className="h-3 w-3 text-[#2D3B22]"
                      aria-label="Streak Freeze protected"
                    />
                  ) : (
                    <>
                      {(filterMode === 'all' || filterMode === 'words') && (
                        <span
                          title={`${day.wordsActionsTotal} vocab actions`}
                          className={`h-1.5 w-1.5 rounded-full ${
                            hasWords
                              ? metricCount >= 8
                                ? 'bg-[#FACC15]'
                                : 'bg-[#D4A338]'
                              : metricCount >= 8
                              ? 'bg-white/25'
                              : 'bg-[#DCE5D3]'
                          }`}
                        />
                      )}
                      {(filterMode === 'all' || filterMode === 'reading') && (
                        <span
                          title={`${day.lessonsRead} lessons read`}
                          className={`h-1.5 w-1.5 rounded-full ${
                            hasReading
                              ? metricCount >= 8
                                ? 'bg-[#A7F3D0]'
                                : 'bg-[#3E522D]'
                              : metricCount >= 8
                              ? 'bg-white/25'
                              : 'bg-[#DCE5D3]'
                          }`}
                        />
                      )}
                    </>
                  )}
                </div>

                {day.isToday && (
                  <span
                    className={`mt-1 font-arabic-cairo text-[9px] font-bold leading-none ${
                      metricCount >= 8 && isActive ? 'text-[#FEF08A]' : 'text-[#9A6F14]'
                    }`}
                  >
                    اليوم
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Decluttered Interactive Day Details Panel */}
      <div className="space-y-3">
        {activeDay && (
          <div className="rounded-xl border border-[#EEF2E9] bg-[#FAFBF8] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="font-bold text-[#1F2718]">{activeDay.fullDateEn}</span>
                <span className="text-[#9AA592]" aria-hidden="true">·</span>
                <span dir="rtl" lang="ar" className="font-arabic-cairo font-semibold text-[#5A6552]">
                  {activeDay.dayShortAr}
                </span>
                {activeDay.isToday && (
                  <span className="text-[11px] font-bold text-[#9A6F14]">
                    · اليوم
                  </span>
                )}
                {activeDay.isFreezeProtected && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2D3B22]">
                    <ShieldCheck className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
                    <span>محمي · Frozen</span>
                  </span>
                )}
              </div>

              {activeDay.combinedActivityTotal === 0 && (onQuickStudy || onGoToLessons) && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {onQuickStudy && (
                    <button
                      type="button"
                      onClick={onQuickStudy}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3 text-[#D4A338]" aria-hidden="true" />
                      <span>دراسة · Study</span>
                    </button>
                  )}
                  {onGoToLessons && (
                    <button
                      type="button"
                      onClick={onGoToLessons}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#2D3B22] hover:border-[#3E522D] hover:bg-[#EEF2E9] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <BookOpen className="h-3 w-3 text-[#3E522D]" aria-hidden="true" />
                      <span>قراءة · Read</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(filterMode === 'all' || filterMode === 'words') && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-lg border border-[#DCE5D3]/80 bg-white px-3 py-2 text-xs ${
                    filterMode === 'words' ? 'sm:col-span-2' : ''
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#2D3B22] min-w-0">
                    <Layers className="h-3.5 w-3.5 shrink-0 text-[#D4A338]" aria-hidden="true" />
                    <span className="truncate">المفردات · Words</span>
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#1F2718] whitespace-nowrap shrink-0">
                    {activeDay.wordsLearnedOrSaved} saved
                    {activeDay.wordsReviewed > 0 && (
                      <span className="font-semibold text-[#9A6F14]">
                        {' '}
                        · {activeDay.wordsReviewed} rev
                      </span>
                    )}
                  </span>
                </div>
              )}

              {(filterMode === 'all' || filterMode === 'reading') && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-lg border border-[#DCE5D3]/80 bg-white px-3 py-2 text-xs ${
                    filterMode === 'reading' ? 'sm:col-span-2' : ''
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#2D3B22] min-w-0">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#3E522D]" aria-hidden="true" />
                    <span className="truncate">القراءة · Reading</span>
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#1F2718] whitespace-nowrap shrink-0">
                    {activeDay.lessonsRead} {activeDay.lessonsRead === 1 ? 'lesson' : 'lessons'}
                    {activeDay.readingMinutes > 0 && (
                      <span className="font-medium text-[#5A6552]"> · {activeDay.readingMinutes}m</span>
                    )}
                    {activeDay.quizCompleted > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[#3E522D] ml-1.5">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        {activeDay.quizCompleted}
                      </span>
                    )}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Quiet Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6B7861]">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#D4A338]" aria-hidden="true" />
            <span>المفردات · Words</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#3E522D]" aria-hidden="true" />
            <span>القراءة · Reading</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
            <span>تجميد السلسلة · Freeze</span>
          </span>
        </div>
      </div>
    </section>
  );
}
