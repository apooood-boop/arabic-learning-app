import { useCallback, useEffect, useRef, useState } from 'react';

export interface RecordedAudioResult {
  blob: Blob;
  mimeType: string;
  durationSec: number;
}

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

function selectSupportedMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return '';
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const mime of PREFERRED_MIME_TYPES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore probe error
    }
  }
  return '';
}

export function useAudioRecorder() {
  const [isAudioRecordingSupported] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
    return (
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
    );
  });
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recorderError, setRecorderError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const activeMimeRef = useRef<string>('audio/webm');
  const stopPromiseResolveRef = useRef<((res: RecordedAudioResult | null) => void) | null>(null);
  const discardedRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null && typeof window !== 'undefined') {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const releaseStream = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null;
    }
  }, []);

  const startRecording = useCallback(async (): Promise<boolean> => {
    if (!isAudioRecordingSupported) {
      return false;
    }

    // Clean up any dangling session first
    clearTimer();
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardedRef.current = true;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    releaseStream();

    discardedRef.current = false;
    chunksRef.current = [];
    setRecorderError(null);
    setRecordingSeconds(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (discardedRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return false;
      }

      streamRef.current = stream;
      const preferredMime = selectSupportedMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      activeMimeRef.current = recorder.mimeType || preferredMime || 'audio/webm';
      mediaRecorderRef.current = recorder;
      startedAtRef.current = Date.now();

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        clearTimer();
        setIsRecordingAudio(false);
        releaseStream();

        const resolver = stopPromiseResolveRef.current;
        stopPromiseResolveRef.current = null;

        if (discardedRef.current || chunksRef.current.length === 0) {
          chunksRef.current = [];
          if (resolver) resolver(null);
          return;
        }

        const mimeType = recorder.mimeType || activeMimeRef.current || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        const elapsedMs = Math.max(300, Date.now() - startedAtRef.current);
        const durationSec = Math.max(1, Math.round(elapsedMs / 1000));

        if (blob.size < 64) {
          if (resolver) resolver(null);
          return;
        }

        if (resolver) {
          resolver({ blob, mimeType, durationSec });
        }
      };

      recorder.onerror = () => {
        clearTimer();
        setIsRecordingAudio(false);
        releaseStream();
        const resolver = stopPromiseResolveRef.current;
        stopPromiseResolveRef.current = null;
        if (resolver) resolver(null);
      };

      recorder.start(250);
      setIsRecordingAudio(true);

      if (typeof window !== 'undefined') {
        timerRef.current = window.setInterval(() => {
          setRecordingSeconds(Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)));
        }, 500);
      }
      return true;
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setRecorderError('Microphone access was denied for audio capture.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setRecorderError('No microphone input device was found.');
      } else {
        setRecorderError('Could not capture audio recording in this browser.');
      }
      clearTimer();
      releaseStream();
      setIsRecordingAudio(false);
      return false;
    }
  }, [clearTimer, isAudioRecordingSupported, releaseStream]);

  const stopRecording = useCallback((): Promise<RecordedAudioResult | null> => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      clearTimer();
      releaseStream();
      setIsRecordingAudio(false);
      return Promise.resolve(null);
    }

    return new Promise((resolve) => {
      stopPromiseResolveRef.current = resolve;
      try {
        recorder.stop();
      } catch {
        clearTimer();
        releaseStream();
        setIsRecordingAudio(false);
        stopPromiseResolveRef.current = null;
        resolve(null);
      }
    });
  }, [clearTimer, releaseStream]);

  const abortRecording = useCallback(() => {
    discardedRef.current = true;
    clearTimer();
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore
      }
    }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
    releaseStream();
    setIsRecordingAudio(false);
    setRecordingSeconds(0);
    if (stopPromiseResolveRef.current) {
      const resolver = stopPromiseResolveRef.current;
      stopPromiseResolveRef.current = null;
      resolver(null);
    }
  }, [clearTimer, releaseStream]);

  useEffect(() => {
    return () => {
      abortRecording();
    };
  }, [abortRecording]);

  return {
    isAudioRecordingSupported,
    isRecordingAudio,
    recordingSeconds,
    recorderError,
    startRecording,
    stopRecording,
    abortRecording,
  };
}
