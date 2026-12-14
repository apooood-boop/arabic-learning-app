import {
  buildDailyCurriculumDraftLesson,
  buildExistingTopicSet,
  CURRICULUM_LEVELS,
  DAILY_CURRICULUM_QUOTA_PER_LEVEL,
  isTopicDuplicate,
  MAX_ON_DEMAND_CURRICULUM_PER_LEVEL,
  registerSeenTopic,
  selectFallbackSeedsForLevel,
} from '../data/dailyCurriculumBank';
import { SAMPLE_LESSONS } from '../data/lessons';
import { AuthUser, Lesson, ProficiencyLevel } from '../types/arabic';
import { getClientGeminiApiKey } from './geminiAuth';
import { isSupabaseConfigured } from './supabaseClient';
import { upsertLessonsBatchToCloud } from './supabaseSync';
import { isValidUuid, toDeterministicUuid } from './uuid';

const DAILY_CURRICULUM_LAST_RUN_KEY = 'qalam_daily_curriculum_last_run_v1';
const RECENT_CURRICULUM_TOPICS_KEY = 'qalam_recent_curriculum_topics_v1';

function getLocalDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface DailyCurriculumRunResult {
  ok: boolean;
  date: string;
  skipped: boolean;
  addedLessons: Lesson[];
  source: 'gemini' | 'curated-fallback' | 'skipped';
  modelUsed?: string;
  notice?: string;
}

export function getMissingCurriculumCountsForDate(
  lessons: Lesson[],
  dateKey: string
): Record<ProficiencyLevel, number> {
  const countsByLevel: Record<ProficiencyLevel, number> = {
    beginner: 0,
    intermediate: 0,
    advanced: 0,
  };

  for (const lesson of lessons) {
    if (lesson.isDailyCurriculum && lesson.curriculumDate === dateKey) {
      countsByLevel[lesson.level] = (countsByLevel[lesson.level] || 0) + 1;
    }
  }

  return {
    beginner: Math.max(0, DAILY_CURRICULUM_QUOTA_PER_LEVEL - countsByLevel.beginner),
    intermediate: Math.max(0, DAILY_CURRICULUM_QUOTA_PER_LEVEL - countsByLevel.intermediate),
    advanced: Math.max(0, DAILY_CURRICULUM_QUOTA_PER_LEVEL - countsByLevel.advanced),
  };
}

export function hasReachedDailyCurriculumQuota(
  lessons: Lesson[],
  dateKey: string
): boolean {
  const missing = getMissingCurriculumCountsForDate(lessons, dateKey);
  return CURRICULUM_LEVELS.every((lvl) => missing[lvl] === 0);
}

export function getLastAutoCurriculumRunDate(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(DAILY_CURRICULUM_LAST_RUN_KEY);
  } catch {
    return null;
  }
}

export function markDailyCurriculumRanForDate(dateKey: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DAILY_CURRICULUM_LAST_RUN_KEY, dateKey);
  } catch {
    // Ignore storage errors
  }
}

function loadRecentGeneratedTopicStrings(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_CURRICULUM_TOPICS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function saveRecentGeneratedTopics(lessons: Lesson[]): void {
  if (typeof window === 'undefined' || lessons.length === 0) return;
  try {
    const existing = loadRecentGeneratedTopicStrings();
    const freshEntries: string[] = [];
    for (const lesson of lessons) {
      if (lesson.topicKey) freshEntries.push(lesson.topicKey);
      if (lesson.titleEn) freshEntries.push(lesson.titleEn);
      if (lesson.titleAr) freshEntries.push(lesson.titleAr);
    }
    const merged = Array.from(new Set([...freshEntries, ...existing])).slice(0, 150);
    window.localStorage.setItem(RECENT_CURRICULUM_TOPICS_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage errors
  }
}

function collectExistingTopicStrings(lessons: Lesson[]): string[] {
  const ordered = [...lessons, ...SAMPLE_LESSONS];
  const topics: string[] = [];
  for (const lesson of ordered) {
    if (lesson.topicKey) topics.push(lesson.topicKey);
    if (lesson.titleEn) topics.push(lesson.titleEn);
    if (lesson.titleAr) topics.push(lesson.titleAr);
  }
  for (const recent of loadRecentGeneratedTopicStrings()) {
    topics.push(recent);
  }
  return Array.from(new Set(topics));
}

function normalizeDraftLessons(lessons: Lesson[]): Lesson[] {
  return lessons.map((lesson) => ({
    ...lesson,
    isCustom: true,
    status: 'draft',
    isPublic: false,
    isDailyCurriculum: true,
    authorName: lesson.authorName || 'Qalam Curriculum Agent',
    authorId: 'system-curriculum-agent',
    authorRole: 'admin',
  }));
}

async function requestCurriculumDraftsFromApi(params: {
  dateKey: string;
  requestedCounts: Record<ProficiencyLevel, number>;
  existingLessons: Lesson[];
  currentUser: AuthUser | null;
  onDemand: boolean;
}): Promise<{
  drafts: Lesson[];
  source: 'gemini' | 'curated-fallback';
  modelUsed?: string;
  notice?: string;
}> {
  const existingTopics = collectExistingTopicStrings(params.existingLessons);
  const seenTopics = buildExistingTopicSet(existingTopics);
  const apiKey = getClientGeminiApiKey() || undefined;
  const uniqueSuffix = params.onDemand ? Date.now().toString(36).slice(-4) : undefined;

  // Compute slot offsets so new on-demand drafts for the same date/level never reuse slot IDs
  const existingCountsForDate: Record<ProficiencyLevel, number> = {
    beginner: 0,
    intermediate: 0,
    advanced: 0,
  };
  for (const lesson of params.existingLessons) {
    if (lesson.isDailyCurriculum && lesson.curriculumDate === params.dateKey) {
      existingCountsForDate[lesson.level] = (existingCountsForDate[lesson.level] || 0) + 1;
    }
  }

  let generatedDrafts: Lesson[] = [];
  let source: 'gemini' | 'curated-fallback' = 'curated-fallback';
  let modelUsed: string | undefined;
  let notice: string | undefined;

  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(
      () => controller.abort(new DOMException('Curriculum request timed out', 'TimeoutError')),
      50000
    );

    let response: Response;
    try {
      response = await fetch('/api/curriculum/daily', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: params.dateKey,
          missingCounts: params.requestedCounts,
          existingTopics,
          apiKey,
          onDemand: params.onDemand,
        }),
        signal: controller.signal,
      });
    } finally {
      window.clearTimeout(timeoutId);
    }

    const respContentType = (response.headers.get('content-type') || '').toLowerCase();
    const rawRespText = await response.text().catch(() => '');
    const isHtmlResp =
      respContentType.includes('text/html') ||
      /^\s*(?:<!doctype\b|<html\b)/i.test(rawRespText);

    if (response.ok && !isHtmlResp && rawRespText.trim()) {
      let data: {
        ok?: boolean;
        lessons?: Lesson[];
        source?: 'gemini' | 'curated-fallback';
        modelUsed?: string;
        notice?: string;
      } | null = null;
      try {
        data = JSON.parse(rawRespText);
      } catch {
        data = null;
      }

      if (data && Array.isArray(data.lessons) && data.lessons.length > 0) {
        const accepted: Lesson[] = [];
        const acceptedCounts: Record<ProficiencyLevel, number> = {
          beginner: 0,
          intermediate: 0,
          advanced: 0,
        };

        const existingIds = new Set(params.existingLessons.map((l) => l.id));

        for (const rawLesson of data.lessons) {
          const lvl = rawLesson.level;
          if (!CURRICULUM_LEVELS.includes(lvl)) continue;
          if (acceptedCounts[lvl] >= params.requestedCounts[lvl]) continue;
          if (isTopicDuplicate(rawLesson, seenTopics)) continue;

          registerSeenTopic(rawLesson, seenTopics);
          acceptedCounts[lvl] += 1;

          const fallbackSlugSeed = `daily-${params.dateKey}-${lvl}-${existingCountsForDate[lvl] + acceptedCounts[lvl]}-${Date.now().toString(36).slice(-4)}`;
          const safeId =
            isValidUuid(rawLesson.id) && !existingIds.has(rawLesson.id)
              ? rawLesson.id.trim()
              : toDeterministicUuid(
                  rawLesson.id && !existingIds.has(rawLesson.id)
                    ? rawLesson.id
                    : fallbackSlugSeed
                );

          accepted.push({
            ...rawLesson,
            id: safeId,
          });
        }

        generatedDrafts = normalizeDraftLessons(accepted);
        source = data.source || 'gemini';
        modelUsed = data.modelUsed;
        notice = data.notice;
      }
    } else {
      notice = `Curriculum endpoint returned HTTP ${response.status}; using curated Arabic bank.`;
    }
  } catch (err) {
    console.warn('[Qalam Curriculum Agent] Curriculum endpoint error, using local curated bank:', err);
    notice = 'Live AI curriculum service busy; drafted lessons from curated Arabic bank.';
  }

  // Fill any remaining requested slots locally without duplicating existing DB/recent topics
  for (const level of CURRICULUM_LEVELS) {
    const currentlyFilled = generatedDrafts.filter((l) => l.level === level).length;
    const remaining = Math.max(0, params.requestedCounts[level] - currentlyFilled);
    if (remaining > 0) {
      const seeds = selectFallbackSeedsForLevel(level, remaining, seenTopics, params.dateKey);
      seeds.forEach((seed, idx) => {
        generatedDrafts.push(
          buildDailyCurriculumDraftLesson(
            seed,
            params.dateKey,
            existingCountsForDate[level] + currentlyFilled + idx + 1,
            uniqueSuffix
          )
        );
      });
    }
  }

  generatedDrafts = normalizeDraftLessons(generatedDrafts);
  saveRecentGeneratedTopics(generatedDrafts);

  if (generatedDrafts.length > 0 && isSupabaseConfigured()) {
    const cloudResult = await upsertLessonsBatchToCloud(params.currentUser, generatedDrafts);
    if (cloudResult.ok && Array.isArray(cloudResult.lessons) && cloudResult.lessons.length > 0) {
      const syncedByIndex = cloudResult.lessons;
      generatedDrafts = generatedDrafts.map((draft, idx) => {
        const synced = syncedByIndex[idx];
        if (!synced) return draft;
        return {
          ...draft,
          id: isValidUuid(synced.id) ? synced.id : draft.id,
          authorId: synced.authorId || draft.authorId,
          isPublic: synced.isPublic,
          status: synced.status,
        };
      });
    }
  }

  return {
    drafts: generatedDrafts,
    source,
    modelUsed,
    notice,
  };
}

let inFlightDailyRun: Promise<DailyCurriculumRunResult> | null = null;

export async function runDailyCurriculumAgent(options: {
  existingLessons: Lesson[];
  currentUser: AuthUser | null;
  force?: boolean;
  dateKey?: string;
}): Promise<DailyCurriculumRunResult> {
  const dateKey = options.dateKey || getLocalDateKey();
  const missingCounts = getMissingCurriculumCountsForDate(options.existingLessons, dateKey);
  const totalNeeded =
    missingCounts.beginner + missingCounts.intermediate + missingCounts.advanced;

  if (totalNeeded === 0) {
    markDailyCurriculumRanForDate(dateKey);
    const dailyTotal = DAILY_CURRICULUM_QUOTA_PER_LEVEL * CURRICULUM_LEVELS.length;
    return {
      ok: true,
      date: dateKey,
      skipped: true,
      addedLessons: [],
      source: 'skipped',
      notice: `All ${dailyTotal} curated lessons for ${dateKey} (${DAILY_CURRICULUM_QUOTA_PER_LEVEL} per level) are already generated.`,
    };
  }

  if (!options.force && getLastAutoCurriculumRunDate() === dateKey) {
    return {
      ok: true,
      date: dateKey,
      skipped: true,
      addedLessons: [],
      source: 'skipped',
    };
  }

  if (inFlightDailyRun) {
    return inFlightDailyRun;
  }

  inFlightDailyRun = (async (): Promise<DailyCurriculumRunResult> => {
    const result = await requestCurriculumDraftsFromApi({
      dateKey,
      requestedCounts: missingCounts,
      existingLessons: options.existingLessons,
      currentUser: options.currentUser,
      onDemand: false,
    });

    markDailyCurriculumRanForDate(dateKey);

    return {
      ok: true,
      date: dateKey,
      skipped: false,
      addedLessons: result.drafts,
      source: result.source,
      modelUsed: result.modelUsed,
      notice: result.notice,
    };
  })();

  try {
    return await inFlightDailyRun;
  } finally {
    inFlightDailyRun = null;
  }
}

export async function runOnDemandCurriculumAgent(options: {
  targetLevel: 'all' | ProficiencyLevel;
  count: number;
  existingLessons: Lesson[];
  currentUser: AuthUser | null;
  dateKey?: string;
}): Promise<DailyCurriculumRunResult> {
  const dateKey = options.dateKey || getLocalDateKey();
  const safeCount = Math.min(
    MAX_ON_DEMAND_CURRICULUM_PER_LEVEL,
    Math.max(1, Math.round(options.count || 1))
  );

  const requestedCounts: Record<ProficiencyLevel, number> = {
    beginner: options.targetLevel === 'all' || options.targetLevel === 'beginner' ? safeCount : 0,
    intermediate:
      options.targetLevel === 'all' || options.targetLevel === 'intermediate' ? safeCount : 0,
    advanced: options.targetLevel === 'all' || options.targetLevel === 'advanced' ? safeCount : 0,
  };

  const result = await requestCurriculumDraftsFromApi({
    dateKey,
    requestedCounts,
    existingLessons: options.existingLessons,
    currentUser: options.currentUser,
    onDemand: true,
  });

  return {
    ok: true,
    date: dateKey,
    skipped: result.drafts.length === 0,
    addedLessons: result.drafts,
    source: result.drafts.length > 0 ? result.source : 'skipped',
    modelUsed: result.modelUsed,
    notice:
      result.drafts.length === 0
        ? 'No fresh unique topics remained for that selection; try another level or add custom topics.'
        : result.notice,
  };
}
