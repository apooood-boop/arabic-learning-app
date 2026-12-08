import { useEffect } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Coins,
  Compass,
  ShoppingBag,
  Sparkles,
  Target,
  X,
  Zap,
} from 'lucide-react';
import {
  DAILY_MISSIONS_TOTAL_POINTS,
  MISSION_PRACTICE_10_WORDS_POINTS,
  MISSION_QUICK_STUDY_POINTS,
  MISSION_READ_2_LESSONS_POINTS,
} from '../data/rewardsCatalog';

export interface DailyMissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  rewardPoints: number;
  lessonsReadToday: number;
  wordsPracticedToday: number;
  quickStudyDoneToday: boolean;
  readMissionDone: boolean;
  wordsMissionDone: boolean;
  onGoToLessons: () => void;
  onGoToVocabulary: () => void;
  onStartQuickStudy: () => void;
  onOpenRewardsShop: () => void;
}

export function DailyMissionsModal({
  isOpen,
  onClose,
  rewardPoints,
  lessonsReadToday,
  wordsPracticedToday,
  quickStudyDoneToday,
  readMissionDone,
  wordsMissionDone,
  onGoToLessons,
  onGoToVocabulary,
  onStartQuickStudy,
  onOpenRewardsShop,
}: DailyMissionsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const missions = [
    {
      id: 'read-lessons',
      labelAr: 'اقرأ درسين اليوم',
      labelEn: 'Read 2 lessons',
      hintAr: 'افتح وتصفّح درسين من مكتبة القراءة اليوم',
      current: readMissionDone ? 2 : Math.min(2, lessonsReadToday),
      target: 2,
      points: MISSION_READ_2_LESSONS_POINTS,
      done: readMissionDone,
      ctaAr: 'الدروس · Lessons',
      icon: BookOpen,
      onAction: () => {
        onClose();
        onGoToLessons();
      },
    },
    {
      id: 'practice-words',
      labelAr: 'تدرّب على 10 كلمات',
      labelEn: 'Practice 10 words',
      hintAr: 'أضف أو راجع 10 كلمات في قسم المفردات',
      current: wordsMissionDone ? 10 : Math.min(10, wordsPracticedToday),
      target: 10,
      points: MISSION_PRACTICE_10_WORDS_POINTS,
      done: wordsMissionDone,
      ctaAr: 'المفردات · Vocab',
      icon: Target,
      onAction: () => {
        onClose();
        onGoToVocabulary();
      },
    },
    {
      id: 'quick-study',
      labelAr: 'أكمل جلسة دراسة سريعة',
      labelEn: 'Finish Quick Study',
      hintAr: 'أتمّ جلسة مراجعة سريعة لـ 5 بطاقات مستحقة',
      current: quickStudyDoneToday ? 1 : 0,
      target: 1,
      points: MISSION_QUICK_STUDY_POINTS,
      done: quickStudyDoneToday,
      ctaAr: 'ابدأ الآن · Start',
      icon: Zap,
      onAction: () => {
        onClose();
        onStartQuickStudy();
      },
    },
  ];

  const completedCount = missions.filter((m) => m.done).length;
  const earnedToday = missions.reduce((sum, m) => sum + (m.done ? m.points : 0), 0);
  const overallPct = Math.round((earnedToday / DAILY_MISSIONS_TOTAL_POINTS) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="المهام اليومية · Daily Missions"
      onClick={onClose}
    >
      <div
        className="animate-popover-in relative w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[#DCE5D3] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-br from-[#2D3B22] via-[#26331D] to-[#1D2816] px-5 py-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#FACC15]/45 bg-[#FACC15]/15 text-[#FACC15]">
                <Compass className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h2
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-base font-bold text-white leading-snug text-right sm:text-left"
                >
                  المهام اليومية · Daily Missions
                </h2>
                <p className="text-[11px] text-[#DCE5D3]">
                  Auto-credited immediately when each goal is reached
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Daily Missions"
              className="rounded-lg p-1.5 text-[#DCE5D3] hover:bg-white/15 hover:text-white transition-colors shrink-0 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Summary Strip */}
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-white/15 bg-white/10 px-3 py-2">
              <p className="text-[10px] font-medium text-[#DCE5D3]">رصيدي · Points</p>
              <p className="mt-0.5 flex items-baseline gap-1 font-mono text-lg font-bold tabular-nums text-[#FACC15]">
                <Coins className="h-3.5 w-3.5 shrink-0 self-center" aria-hidden="true" />
                <span>{rewardPoints}</span>
                <span className="text-[10px] font-semibold text-[#FEF08A]">pts</span>
              </p>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 px-3 py-2">
              <p className="text-[10px] font-medium text-[#DCE5D3]">مكاسب اليوم · Today</p>
              <p className="mt-0.5 flex items-baseline justify-between gap-2 font-mono text-lg font-bold tabular-nums text-white">
                <span>
                  {earnedToday}/{DAILY_MISSIONS_TOTAL_POINTS}
                  <span className="ml-1 text-[10px] font-semibold text-[#DCE5D3]">pts</span>
                </span>
                <span className="text-xs font-bold text-[#FACC15]">{completedCount}/3</span>
              </p>
            </div>
          </div>

          <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#D4A338] to-[#FACC15] transition-all duration-500"
              style={{ width: `${overallPct}%` }}
            />
          </div>
        </div>

        {/* Missions List */}
        <div className="p-4 sm:p-5 space-y-3 bg-[#FAFBF8]">
          <div className="flex items-center gap-2 rounded-xl border border-[#E8B948]/45 bg-[#FBF8EE] px-3 py-2 text-[11px] text-[#5A4614]">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C4901E]" aria-hidden="true" />
            <span dir="rtl" lang="ar" className="font-arabic-cairo leading-snug">
              تُحتسب النقاط وتُضاف تلقائياً لرصيدك فور وصول العدّاد للهدف دون أي زر استلام.
            </span>
          </div>

          <div className="space-y-2.5">
            {missions.map((mission) => {
              const MissionIcon = mission.icon;
              const pct = Math.min(100, Math.round((mission.current / mission.target) * 100));
              return (
                <div
                  key={mission.id}
                  className={`rounded-2xl border p-3.5 transition-all ${
                    mission.done
                      ? 'border-[#C6DDB9] bg-[#F2F8EE]'
                      : 'border-[#DCE5D3] bg-white shadow-2xs'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                          mission.done
                            ? 'border-[#B5D4A4] bg-white text-[#2F6B2E]'
                            : 'border-[#DCE5D3] bg-[#EEF2E9] text-[#2D3B22]'
                        }`}
                      >
                        {mission.done ? (
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <MissionIcon className="h-4 w-4" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <h3
                            dir="rtl"
                            lang="ar"
                            className="font-arabic-cairo text-sm font-bold text-[#1F2718] leading-snug"
                          >
                            {mission.labelAr}
                          </h3>
                          <span className="text-[11px] font-medium text-[#5A6552]">
                            · {mission.labelEn}
                          </span>
                        </div>
                        <p
                          dir="rtl"
                          lang="ar"
                          className="mt-0.5 font-arabic-cairo text-[11px] text-[#5A6552] leading-snug"
                        >
                          {mission.hintAr}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-bold whitespace-nowrap ${
                        mission.done
                          ? 'border-[#B5D4A4] bg-white text-[#2F6B2E] font-arabic-cairo'
                          : 'border-[#E8B948]/60 bg-[#FBF3DC] text-[#8A610C] font-mono tabular-nums'
                      }`}
                    >
                      {mission.done ? 'مكتملة · Done' : `+${mission.points} pts`}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-mono font-bold tabular-nums text-[#2D3B22]">
                          {mission.current}/{mission.target}
                        </span>
                        <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[#6B7861]">
                          +{mission.points} pts
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5ECE0]">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            mission.done ? 'bg-[#3B7A39]' : 'bg-[#D4A338]'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={mission.onAction}
                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        mission.done
                          ? 'border border-[#B5D4A4] bg-white text-[#2F6B2E] hover:bg-[#EAF4E4]'
                          : 'bg-[#2D3B22] text-[#FACC15] hover:bg-[#3B4D2B]'
                      }`}
                    >
                      <span className="font-arabic-cairo">{mission.ctaAr}</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Footer Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[#DCE5D3]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[#DCE5D3] bg-white px-4 py-2 text-xs font-semibold text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718] transition-colors whitespace-nowrap cursor-pointer"
            >
              إغلاق · Close
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRewardsShop();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="font-arabic-cairo">المتجر · Store</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
