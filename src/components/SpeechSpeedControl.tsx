import { Gauge } from 'lucide-react';

export type SpeechSpeedValue = 1 | 0.9 | 0.85 | 0.8 | 0.75;

export interface SpeechSpeedOption {
  rate: SpeechSpeedValue;
  label: string;
  shortTitle: string;
  secondary?: boolean;
}

export const SPEECH_SPEED_OPTIONS: readonly SpeechSpeedOption[] = [
  { rate: 1, label: '100%', shortTitle: 'Normal speed (100%)' },
  { rate: 0.9, label: '90%', shortTitle: '90% speed' },
  { rate: 0.85, label: '85%', shortTitle: '85% speed' },
  { rate: 0.8, label: '80%', shortTitle: 'Slow 80% speed' },
  { rate: 0.75, label: '75%', shortTitle: 'Extra slow 75% speed', secondary: true },
] as const;

export const SPEECH_RATE_STORAGE_KEY = 'qalam_speech_rate_v1';

export function normalizeSpeechRate(rawRate?: number | null): SpeechSpeedValue {
  if (typeof rawRate !== 'number' || !Number.isFinite(rawRate)) {
    return 1;
  }
  if (rawRate >= 0.95) return 1;
  if (rawRate >= 0.875) return 0.9;
  if (rawRate >= 0.825) return 0.85;
  if (rawRate >= 0.775) return 0.8;
  return 0.75;
}

export function formatSpeedPercent(rate?: number | null): string {
  const normalized = normalizeSpeechRate(rate);
  return `${Math.round(normalized * 100)}%`;
}

export function getSecondarySlowRate(activeRate?: number | null): SpeechSpeedValue {
  const normalized = normalizeSpeechRate(activeRate);
  if (normalized > 0.85) return 0.8;
  return 0.75;
}

interface SpeechSpeedControlProps {
  rate: number;
  onChange?: (nextRate: SpeechSpeedValue) => void;
  variant?: 'light' | 'dark' | 'compact';
  className?: string;
}

export function SpeechSpeedControl({
  rate,
  onChange,
  variant = 'light',
  className = '',
}: SpeechSpeedControlProps) {
  const activeRate = normalizeSpeechRate(rate);
  const activeLabel = formatSpeedPercent(activeRate);

  if (!onChange) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
          variant === 'dark'
            ? 'border-white/20 bg-[#16200F]/80 text-[#FACC15]'
            : 'border-[#DCE5D3] bg-white text-[#2D3B22]'
        } ${className}`}
        title={`Active speech playback speed: ${activeLabel}`}
      >
        <Gauge className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
        <span>{activeLabel}</span>
      </span>
    );
  }

  if (variant === 'dark') {
    return (
      <div
        role="group"
        aria-label={`Audio playback speed, active ${activeLabel}`}
        className={`inline-flex flex-wrap items-center gap-1 rounded-xl border border-white/15 bg-[#16200F]/85 p-1 ${className}`}
      >
        <span
          className="inline-flex items-center gap-1 px-2 text-[11px] font-semibold text-[#FEF08A] whitespace-nowrap shrink-0"
          title={`السرعة النشطة: ${activeLabel}`}
        >
          <Gauge className="h-3.5 w-3.5 text-[#FACC15]" aria-hidden="true" />
          <span className="font-arabic-cairo hidden sm:inline">السرعة</span>
          <span className="font-mono font-bold tabular-nums text-[#FACC15]">
            {activeLabel}
          </span>
        </span>
        {SPEECH_SPEED_OPTIONS.map((opt) => {
          const isActive = activeRate === opt.rate;
          return (
            <button
              key={opt.rate}
              type="button"
              onClick={() => onChange(opt.rate)}
              aria-pressed={isActive}
              title={opt.shortTitle}
              className={`min-h-[32px] rounded-lg px-2 py-1 font-mono text-[11px] tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                isActive
                  ? 'bg-[#FACC15] text-[#1F2718] font-bold shadow-xs'
                  : opt.secondary
                    ? 'text-[#DCE5D3]/75 hover:bg-white/10 hover:text-white font-medium'
                    : 'text-[#DCE5D3] hover:bg-white/10 hover:text-white font-semibold'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div
        role="group"
        aria-label={`Audio playback speed, active ${activeLabel}`}
        className={`inline-flex flex-wrap items-center gap-1 rounded-xl border border-[#DCE5D3] bg-[#EEF2E9]/75 px-1.5 py-1 ${className}`}
      >
        <span className="inline-flex items-center gap-1 px-1 text-[10px] font-bold text-[#2D3B22] whitespace-nowrap shrink-0">
          <Gauge className="h-3 w-3 text-[#9A6F14]" aria-hidden="true" />
          <span className="font-mono tabular-nums">{activeLabel}</span>
        </span>
        {SPEECH_SPEED_OPTIONS.map((opt) => {
          const isActive = activeRate === opt.rate;
          return (
            <button
              key={opt.rate}
              type="button"
              onClick={() => onChange(opt.rate)}
              aria-pressed={isActive}
              title={opt.shortTitle}
              className={`rounded-lg px-1.5 py-1 font-mono text-[10px] tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                isActive
                  ? 'bg-[#2D3B22] text-[#FACC15] font-bold shadow-2xs'
                  : opt.secondary
                    ? 'text-[#6B7861] hover:bg-white hover:text-[#1F2718] font-medium'
                    : 'text-[#3F4A37] hover:bg-white hover:text-[#1F2718] font-semibold'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={`Audio playback speed, active ${activeLabel}`}
      className={`inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-[#DCE5D3] bg-white p-0.5 shadow-2xs ${className}`}
    >
      <span
        className="inline-flex items-center gap-1.5 px-2 text-[11px] font-semibold text-[#2D3B22] whitespace-nowrap shrink-0"
        title={`Active speech speed: ${activeLabel}`}
      >
        <Gauge className="h-3.5 w-3.5 text-[#D4A338]" aria-hidden="true" />
        <span className="font-arabic-cairo hidden sm:inline">السرعة</span>
        <span className="rounded-md bg-[#EEF2E9] px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#2D3B22]">
          {activeLabel}
        </span>
      </span>
      {SPEECH_SPEED_OPTIONS.map((opt) => {
        const isActive = activeRate === opt.rate;
        return (
          <button
            key={opt.rate}
            type="button"
            onClick={() => onChange(opt.rate)}
            aria-pressed={isActive}
            title={opt.shortTitle}
            className={`min-h-[30px] rounded-lg px-2 py-1 font-mono text-[11px] tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
              isActive
                ? 'bg-[#2D3B22] text-[#FACC15] font-bold shadow-2xs'
                : opt.secondary
                  ? 'text-[#6B7861] hover:bg-[#EEF2E9]/70 hover:text-[#1F2718] font-medium'
                  : 'text-[#5A6552] hover:bg-[#EEF2E9]/70 hover:text-[#1F2718] font-semibold'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
