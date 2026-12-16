import { useCallback, useEffect, useState } from 'react';

const UI_SOUND_STORAGE_KEY = 'qalam_ui_sound_enabled';
const LEGACY_QUIZ_SOUND_KEY = 'qalam_quiz_sound_enabled';
const UI_SOUND_CHANGE_EVENT = 'qalam:ui-sound-changed';

let sharedSfxContext: AudioContext | null = null;

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function getOrCreateSfxContext(): AudioContext | null {
  const Ctor = getAudioContextCtor();
  if (!Ctor) return null;
  if (!sharedSfxContext || sharedSfxContext.state === 'closed') {
    sharedSfxContext = new Ctor();
  }
  return sharedSfxContext;
}

export function isUiSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const primary = window.localStorage.getItem(UI_SOUND_STORAGE_KEY);
    if (primary === 'false') return false;
    if (primary === 'true') return true;
    const legacy = window.localStorage.getItem(LEGACY_QUIZ_SOUND_KEY);
    if (legacy === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

export function setUiSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UI_SOUND_STORAGE_KEY, String(enabled));
    window.localStorage.setItem(LEGACY_QUIZ_SOUND_KEY, String(enabled));
  } catch {
    // Ignore storage quota or private browsing errors
  }
  window.dispatchEvent(
    new CustomEvent<{ enabled: boolean }>(UI_SOUND_CHANGE_EVENT, {
      detail: { enabled },
    })
  );
}

export function toggleUiSoundEnabled(): boolean {
  const next = !isUiSoundEnabled();
  setUiSoundEnabled(next);
  return next;
}

export function useUiSoundEnabled(): [boolean, (next?: boolean) => boolean] {
  const [enabled, setEnabled] = useState<boolean>(() => isUiSoundEnabled());

  useEffect(() => {
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ enabled?: boolean }>).detail;
      if (typeof detail?.enabled === 'boolean') {
        setEnabled(detail.enabled);
      } else {
        setEnabled(isUiSoundEnabled());
      }
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === UI_SOUND_STORAGE_KEY || ev.key === LEGACY_QUIZ_SOUND_KEY) {
        setEnabled(isUiSoundEnabled());
      }
    };
    window.addEventListener(UI_SOUND_CHANGE_EVENT, handleCustom as EventListener);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(UI_SOUND_CHANGE_EVENT, handleCustom as EventListener);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const update = useCallback((next?: boolean): boolean => {
    const resolved = typeof next === 'boolean' ? next : !isUiSoundEnabled();
    setUiSoundEnabled(resolved);
    setEnabled(resolved);
    return resolved;
  }, []);

  return [enabled, update];
}

interface ToneStep {
  freq: number;
  startSec: number;
  durationSec: number;
  peakGain: number;
  type?: OscillatorType;
}

function scheduleToneSequence(steps: ToneStep[], lowpassHz?: number): void {
  if (typeof window === 'undefined' || !isUiSoundEnabled()) return;

  const runOnContext = (ctx: AudioContext) => {
    try {
      const now = ctx.currentTime;
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(1, now);
      masterGain.connect(ctx.destination);

      let destinationNode: AudioNode = masterGain;
      if (lowpassHz) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(lowpassHz, now);
        filter.connect(masterGain);
        destinationNode = filter;
      }

      for (const step of steps) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = step.type ?? 'sine';
        osc.frequency.setValueAtTime(step.freq, now + step.startSec);

        const attack = Math.min(0.014, step.durationSec * 0.25);
        gain.gain.setValueAtTime(0.0001, now + step.startSec);
        gain.gain.linearRampToValueAtTime(step.peakGain, now + step.startSec + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + step.startSec + step.durationSec);

        osc.connect(gain);
        gain.connect(destinationNode);
        osc.start(now + step.startSec);
        osc.stop(now + step.startSec + step.durationSec + 0.015);
        osc.onended = () => {
          osc.disconnect();
          gain.disconnect();
        };
      }
    } catch {
      // Non-fatal audio synthesis error
    }
  };

  try {
    const ctx = getOrCreateSfxContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          runOnContext(ctx);
        })
        .catch(() => {
          // Ignore autoplay restriction errors
        });
      return;
    }

    runOnContext(ctx);
  } catch {
    // Non-fatal
  }
}

/**
 * 1. Soft positive chime for correct answers in exercises, quizzes & exams (~140ms).
 */
export function playCorrectSfx(): void {
  scheduleToneSequence([
    { freq: 523.25, startSec: 0, durationSec: 0.075, peakGain: 0.042, type: 'sine' },
    { freq: 659.25, startSec: 0.055, durationSec: 0.095, peakGain: 0.046, type: 'sine' },
  ]);
}

/**
 * 2. Gentle, non-jarring descending alert for wrong answers in exercises, quizzes & exams (~140ms).
 */
export function playWrongSfx(): void {
  scheduleToneSequence(
    [
      { freq: 277.18, startSec: 0, durationSec: 0.075, peakGain: 0.038, type: 'triangle' },
      { freq: 220.0, startSec: 0.055, durationSec: 0.095, peakGain: 0.034, type: 'triangle' },
    ],
    640
  );
}

/**
 * 3. Warm ascending triad (~175ms) for completing a challenge, daily streak milestone, or reward unlock.
 */
export function playMilestoneOrSuccessSfx(): void {
  scheduleToneSequence([
    { freq: 523.25, startSec: 0, durationSec: 0.075, peakGain: 0.038, type: 'sine' },
    { freq: 659.25, startSec: 0.05, durationSec: 0.08, peakGain: 0.042, type: 'sine' },
    { freq: 783.99, startSec: 0.1, durationSec: 0.085, peakGain: 0.044, type: 'sine' },
  ]);
}

/**
 * 4. Light soft confirmation (~115ms) when saving a new word or phrase in Vocabulary.
 */
export function playWordSavedSfx(): void {
  scheduleToneSequence([
    { freq: 587.33, startSec: 0, durationSec: 0.06, peakGain: 0.034, type: 'sine' },
    { freq: 783.99, startSec: 0.045, durationSec: 0.07, peakGain: 0.036, type: 'sine' },
  ]);
}
