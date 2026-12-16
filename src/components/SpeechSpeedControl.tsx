import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Gauge, Lock } from 'lucide-react';

import type { ProficiencyLevel } from '../types/arabic';

export type SpeechSpeedValue = 1.2 | 1.15 | 1.1 | 1.05 | 1 | 0.9 | 0.85 | 0.8 | 0.75;

export interface SpeechSpeedOption {
  rate: SpeechSpeedValue;
  label: string;
  shortTitle: string;
  hint: string;
  secondary?: boolean;
  brisk?: boolean;
}

export const ADVANCED_DEFAULT_SPEECH_RATE: SpeechSpeedValue = 1.1;

export const SPEECH_SPEED_OPTIONS: readonly SpeechSpeedOption[] = [
  { rate: 1.2, label: '120%', shortTitle: 'Fast native speed (120%)', hint: 'Fast', brisk: true },
  { rate: 1.15, label: '115%', shortTitle: 'Brisk fluent speed (115%)', hint: 'Fluent+', brisk: true },
  { rate: 1.1, label: '110%', shortTitle: 'Natural eloquent MSA speed (110%)', hint: 'Native', brisk: true },
  { rate: 1.05, label: '105%', shortTitle: 'Smooth fluent speed (105%)', hint: 'Smooth', brisk: true },
  { rate: 1, label: '100%', shortTitle: 'Balanced intermediate speed (100%)', hint: 'Normal' },
  { rate: 0.9, label: '90%', shortTitle: '90% speed', hint: 'Clear' },
  { rate: 0.85, label: '85%', shortTitle: 'Calm beginner speed (85%)', hint: 'Calm' },
  { rate: 0.8, label: '80%', shortTitle: 'Slow 80% speed', hint: 'Slow' },
  { rate: 0.75, label: '75%', shortTitle: 'Extra slow 75% speed', hint: 'Extra slow', secondary: true },
] as const;

export const SPEECH_RATE_STORAGE_KEY = 'qalam_speech_rate_v1';
export const SPEECH_RATE_MANUAL_STORAGE_KEY = 'qalam_speech_rate_manual_v1';

export function getDefaultSpeechRateForLevel(
  level?: ProficiencyLevel | null
): SpeechSpeedValue {
  if (level === 'beginner') return 0.85;
  if (level === 'advanced') return ADVANCED_DEFAULT_SPEECH_RATE;
  return 1;
}

export function normalizeSpeechRate(rawRate?: number | null): SpeechSpeedValue {
  if (typeof rawRate !== 'number' || !Number.isFinite(rawRate)) {
    return 1;
  }
  if (rawRate >= 1.175) return 1.2;
  if (rawRate >= 1.125) return 1.15;
  if (rawRate >= 1.075) return 1.1;
  if (rawRate >= 1.025) return 1.05;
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

interface SpeechSpeedControlProps {
  rate: number;
  onChange?: (nextRate: SpeechSpeedValue) => void;
  variant?: 'light' | 'dark' | 'compact';
  className?: string;
  lockedRates?: SpeechSpeedValue[];
  lockedRateCost?: number;
  onLockedRateSelect?: (rate: SpeechSpeedValue) => void;
}

interface MenuCoords {
  top: number;
  left: number;
  openUp: boolean;
}

export function SpeechSpeedControl({
  rate,
  onChange,
  variant = 'light',
  className = '',
  lockedRates = [],
  lockedRateCost,
  onLockedRateSelect,
}: SpeechSpeedControlProps) {
  const activeRate = normalizeSpeechRate(rate);
  const activeLabel = formatSpeedPercent(activeRate);

  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updateMenuPosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = 160;
    const estimatedHeight = 296;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;
    const top = openUp
      ? Math.max(8, rect.top - 6)
      : Math.min(window.innerHeight - 16, rect.bottom + 6);
    const preferredLeft = rect.right - menuWidth;
    const left = Math.max(8, Math.min(preferredLeft, window.innerWidth - menuWidth - 8));
    setCoords({ top, left, openUp });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleScrollOrResize = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setIsOpen(false);
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, updateMenuPosition]);

  if (!onChange) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-xl border px-2 py-1 font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
          variant === 'dark'
            ? 'border-white/20 bg-[#16200F]/80 text-[#FACC15]'
            : 'border-[#DCE5D3] bg-white text-[#2D3B22]'
        } ${className}`}
        title={`Active speech playback speed: ${activeLabel}`}
      >
        <Gauge className="h-3 w-3 text-[#D4A338]" aria-hidden="true" />
        <span>{activeLabel}</span>
      </span>
    );
  }

  const triggerClass =
    variant === 'dark'
      ? 'h-8 rounded-xl border border-white/20 bg-[#16200F]/90 px-2.5 text-[11px] font-bold text-[#FACC15] hover:border-[#FACC15]/55 hover:bg-[#1E2B14]'
      : variant === 'compact'
        ? 'h-7 rounded-lg border border-[#DCE5D3] bg-white px-2 text-[11px] font-bold text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC]/70'
        : 'h-8 rounded-xl border border-[#DCE5D3] bg-white px-2.5 text-[11px] font-bold text-[#2D3B22] hover:border-[#D4A338] hover:bg-[#FBF3DC]/70 shadow-2xs';

  const isDarkMenu = variant === 'dark';

  return (
    <span
      className={`relative inline-flex shrink-0 ${className}`}
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsOpen((prev) => !prev);
        }}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`Audio playback speed (${activeLabel})`}
        title={`Speech speed: ${activeLabel} · Click to change`}
        className={`inline-flex items-center gap-1 font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${triggerClass} ${
          isOpen
            ? isDarkMenu
              ? 'ring-2 ring-[#FACC15]/40 border-[#FACC15]/70'
              : 'ring-2 ring-[#D4A338]/35 border-[#D4A338]'
            : ''
        }`}
      >
        <Gauge
          className={`h-3 w-3 shrink-0 ${isDarkMenu ? 'text-[#FACC15]' : 'text-[#9A6F14]'}`}
          aria-hidden="true"
        />
        <span>{activeLabel}</span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          } ${isDarkMenu ? 'text-[#FEF08A]/80' : 'text-[#6B7861]'}`}
          aria-hidden="true"
        />
      </button>

      {isOpen &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label="Select speech speed"
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: '160px',
              transform: coords.openUp ? 'translateY(-100%)' : undefined,
            }}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            className={`z-[9999] rounded-xl border p-1.5 shadow-xl backdrop-blur-md ${
              isDarkMenu
                ? 'border-white/20 bg-[#1B2613]/95 text-[#FAFBF8]'
                : 'border-[#DCE5D3] bg-white/98 text-[#1F2718]'
            }`}
          >
            <div
              className={`px-2 py-1 text-[10px] font-semibold flex items-center justify-between ${
                isDarkMenu ? 'text-[#DCE5D3]/75' : 'text-[#5A6552]'
              }`}
            >
              <span>Speed</span>
              <span dir="rtl" lang="ar" className="font-arabic-cairo">
                السرعة
              </span>
            </div>
            <div className="space-y-0.5 max-h-[min(70vh,300px)] overflow-y-auto">
              {SPEECH_SPEED_OPTIONS.map((opt) => {
                const isLocked = lockedRates.includes(opt.rate);
                const isActive = !isLocked && activeRate === opt.rate;
                return (
                  <button
                    key={opt.rate}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    title={
                      isLocked
                        ? `${opt.shortTitle} · Locked${lockedRateCost ? ` (${lockedRateCost} pts)` : ''}`
                        : opt.shortTitle
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isLocked) {
                        onLockedRateSelect?.(opt.rate);
                        setIsOpen(false);
                        return;
                      }
                      onChange(opt.rate);
                      setIsOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer touch-manipulation ${
                      isLocked
                        ? isDarkMenu
                          ? 'text-[#FEF08A]/80 hover:bg-white/10'
                          : 'text-[#8A610C] hover:bg-[#FBF3DC]/70'
                        : isActive
                          ? isDarkMenu
                            ? 'bg-[#FACC15] text-[#1F2718] font-bold'
                            : 'bg-[#2D3B22] text-[#FACC15] font-bold'
                          : isDarkMenu
                            ? 'text-[#FAFBF8] hover:bg-white/10'
                            : 'text-[#1F2718] hover:bg-[#EEF2E9]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="font-mono text-xs tabular-nums">{opt.label}</span>
                      <span
                        className={`text-[10px] font-sans ${
                          isLocked
                            ? isDarkMenu
                              ? 'text-[#FEF08A]/70'
                              : 'text-[#9A6F14]'
                            : isActive
                              ? isDarkMenu
                                ? 'text-[#1F2718]/80'
                                : 'text-[#FEF08A]/90'
                              : isDarkMenu
                                ? 'text-[#DCE5D3]/70'
                                : 'text-[#5A6552]'
                        }`}
                      >
                        {opt.hint}
                      </span>
                    </span>
                    {isLocked ? (
                      <span className="inline-flex items-center gap-0.5 rounded bg-[#FBF3DC] px-1 py-0.5 font-mono text-[9.5px] font-bold text-[#8A610C] shrink-0">
                        <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                        {lockedRateCost ? <span>{lockedRateCost}</span> : null}
                      </span>
                    ) : (
                      isActive && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </span>
  );
}
