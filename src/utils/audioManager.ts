// Unified application-wide audio playback coordinator.
// Ensures SpeechSynthesis (Arabic/English), Web Audio TTS, and HTMLAudioElement
// clips never overlap across tabs, cards, modals, or rapid clicks.

type AudioStopper = () => void;

interface ActiveChannel {
  id: string;
  token: number;
  stop: AudioStopper;
}

let globalAudioToken = 0;
let activeChannel: ActiveChannel | null = null;
let registeredArabicStopper: AudioStopper | null = null;
let isStoppingAll = false;

let englishWatchdogTimer: number | null = null;
let activeEnglishEndCallback: (() => void) | null = null;

function clearEnglishTimers() {
  if (englishWatchdogTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(englishWatchdogTimer);
    englishWatchdogTimer = null;
  }
}

function cancelBrowserSpeechSynthesis() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    if (
      window.speechSynthesis.speaking ||
      window.speechSynthesis.pending ||
      window.speechSynthesis.paused
    ) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore browser speechSynthesis cancel errors
  }
}

/**
 * Registers the core Arabic TTS stop handler so `stopAllAppAudio` can cleanly
 * tear down Web Audio / Gemini TTS / Arabic SpeechSynthesis without circular imports.
 */
export function registerArabicTtsStopper(stopper: AudioStopper): void {
  registeredArabicStopper = stopper;
}

/**
 * Returns true if the supplied session token is still the active audio session.
 */
export function isAudioSessionActive(token: number): boolean {
  return activeChannel !== null && activeChannel.token === token;
}

/**
 * Stops every active audio stream in the application (Arabic TTS, English TTS,
 * recorded user clips, and browser speechSynthesis) and triggers their cleanup callbacks.
 */
export function stopAllAppAudio(options?: { skipArabicEngine?: boolean }): void {
  if (isStoppingAll) return;
  isStoppingAll = true;
  globalAudioToken += 1;

  try {
    clearEnglishTimers();
    if (activeEnglishEndCallback) {
      const cb = activeEnglishEndCallback;
      activeEnglishEndCallback = null;
      cb();
    }

    const hadArabicChannel = activeChannel?.id === 'arabic-tts';
    if (activeChannel) {
      const prev = activeChannel;
      activeChannel = null;
      try {
        prev.stop();
      } catch {
        // Ignore cleanup errors from superseded audio channels
      }
    }

    if (!options?.skipArabicEngine && !hadArabicChannel && registeredArabicStopper) {
      try {
        registeredArabicStopper();
      } catch {
        // Ignore Arabic engine stop errors
      }
    }

    cancelBrowserSpeechSynthesis();
  } finally {
    isStoppingAll = false;
  }
}

/**
 * Claims the single active audio slot. Any previously playing sound in any
 * component is immediately stopped and its `onStop` callback is invoked.
 */
export function beginAudioSession(channelId: string, onStop: AudioStopper): number {
  stopAllAppAudio({
    skipArabicEngine: channelId === 'arabic-tts',
  });
  globalAudioToken += 1;
  const token = globalAudioToken;
  activeChannel = { id: channelId, token, stop: onStop };
  return token;
}

/**
 * Releases the active audio slot when playback finishes naturally.
 */
export function endAudioSession(token: number): void {
  if (activeChannel && activeChannel.token === token) {
    activeChannel = null;
  }
}

export interface SpeakEnglishOptions {
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

/**
 * Speaks an English meaning/phrase via browser SpeechSynthesis under the unified
 * audio coordinator so it never overlaps with Arabic TTS or sound effects.
 */
export function speakEnglishSpeech(
  text: string,
  options: SpeakEnglishOptions = {}
): () => void {
  const cleanText = text.trim();
  if (!cleanText || typeof window === 'undefined') {
    options.onEnd?.();
    return () => {};
  }

  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    options.onError?.('Audio playback for translations is not supported in this browser.');
    options.onEnd?.();
    return () => {};
  }

  let finished = false;
  let sessionToken = 0;

  const finalize = () => {
    if (finished) return;
    finished = true;
    clearEnglishTimers();
    if (activeEnglishEndCallback === finalize) {
      activeEnglishEndCallback = null;
    }
    endAudioSession(sessionToken);
    options.onEnd?.();
  };

  sessionToken = beginAudioSession('english-tts', () => {
    cancelBrowserSpeechSynthesis();
    finalize();
  });
  activeEnglishEndCallback = finalize;

  try {
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.lang = 'en-US';
    utterance.rate = Math.max(0.75, Math.min(1.15, options.rate ?? 1));
    utterance.volume = 1;

    const voices = window.speechSynthesis.getVoices() || [];
    const preferredEn =
      voices.find((v) => v.lang.toLowerCase() === 'en-us' && !v.localService) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en'));
    if (preferredEn) {
      utterance.voice = preferredEn;
    }

    let started = false;

    utterance.onstart = () => {
      if (finished || !isAudioSessionActive(sessionToken)) return;
      started = true;
      clearEnglishTimers();
      options.onStart?.();
    };

    utterance.onend = () => {
      finalize();
    };

    utterance.onerror = (ev) => {
      if (finished) return;
      if (ev.error !== 'interrupted' && ev.error !== 'canceled') {
        options.onError?.(
          'Translation audio could not play (browser speech muted or unavailable).'
        );
      }
      finalize();
    };

    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    window.speechSynthesis.speak(utterance);

    englishWatchdogTimer = window.setTimeout(() => {
      englishWatchdogTimer = null;
      if (!started && !finished && isAudioSessionActive(sessionToken)) {
        cancelBrowserSpeechSynthesis();
        options.onError?.(
          'Browser speech synthesis appears muted or blocked in this session.'
        );
        finalize();
      }
    }, 1250);

    return () => {
      if (isAudioSessionActive(sessionToken)) {
        stopAllAppAudio();
      } else {
        finalize();
      }
    };
  } catch {
    options.onError?.('Translation audio playback is unavailable in this browser.');
    finalize();
    return () => {};
  }
}
