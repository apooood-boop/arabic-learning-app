import { ArrowLeftRight, Mic, Play, Square, Trash2, Volume2 } from 'lucide-react';
import { formatTimestamp } from '../utils/arabic';
import { type SavedPronunciationRecording } from '../utils/recordingStore';
import { AudioWaveform } from './AudioWaveform';
import { SpeechSpeedControl, type SpeechSpeedValue } from './SpeechSpeedControl';

interface PronunciationComparePanelProps {
  recording: SavedPronunciationRecording;
  activeRateLabel: string;
  speechRate?: number;
  onChangeSpeechRate?: (nextRate: SpeechSpeedValue) => void;
  isPlayingModel: boolean;
  isPlayingUserRecording: boolean;
  compareStage: 'idle' | 'model' | 'user';
  onPlayModel: () => void;
  onPlayUserRecording: () => void;
  onCompareBoth: () => void;
  onStopAll: () => void;
  onDeleteRecording: () => void;
}

function formatSavedTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Saved just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Saved ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Saved ${diffHr}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function PronunciationComparePanel({
  recording,
  activeRateLabel,
  speechRate,
  onChangeSpeechRate,
  isPlayingModel,
  isPlayingUserRecording,
  compareStage,
  onPlayModel,
  onPlayUserRecording,
  onCompareBoth,
  onStopAll,
  onDeleteRecording,
}: PronunciationComparePanelProps) {
  const isComparing = compareStage !== 'idle';

  return (
    <div
      role="region"
      aria-label="Compare your saved recording with the AI pronunciation model"
      className="rounded-2xl border border-[#DCE5D3] bg-[#F6F9F2] p-4 sm:p-5 space-y-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="space-y-0.5 min-w-[240px] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 dir="rtl" lang="ar" className="font-arabic-cairo text-sm font-bold text-[#2D3B22]">
              استمع لتسجيلك وقارنه بالنموذج
            </h3>
            <span className="text-xs font-semibold text-[#5A6552]">
              · Replay &amp; Compare vs. AI Model
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5A6552] font-mono tabular-nums">
            <span>Duration {formatTimestamp(recording.durationSec)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatSavedTime(recording.createdAt)}</span>
            {typeof recording.scorePercent === 'number' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#2D3B22]">
                  Score {recording.scorePercent}%
                </span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onDeleteRecording}
          title="Delete saved recording"
          aria-label="Delete saved recording"
          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DCE5D3] bg-white px-2.5 py-1 text-[11px] font-medium text-[#5A6552] hover:border-orange-300 hover:bg-[#FEF2E8] hover:text-[#9A3412] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="font-arabic-cairo">حذف · Delete</span>
        </button>
      </div>

      {/* Live A/B Comparison Status */}
      {(isComparing || isPlayingUserRecording || isPlayingModel) && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 rounded-xl border border-[#D4A338]/70 bg-[#FEF9EC] px-3.5 py-2 text-xs font-semibold text-[#5E4410]"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <AudioWaveform size="xs" state="playing" className="text-[#9A6F14]" />
            <span className="truncate">
              {compareStage === 'model' || (isPlayingModel && !isComparing)
                ? `Playing AI Model (${activeRateLabel}) · نموذج الذكاء الاصطناعي`
                : 'Playing Your Recording · تسجيلي الصوتي'}
            </span>
          </span>
          <button
            type="button"
            onClick={onStopAll}
            className="text-[11px] font-bold text-[#9A3412] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            إيقاف · Stop
          </button>
        </div>
      )}

      {/* Comparison Playback Controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onPlayUserRecording}
          aria-pressed={isPlayingUserRecording}
          className={`inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
            isPlayingUserRecording || compareStage === 'user'
              ? 'border-[#2D3B22] bg-[#2D3B22] text-[#FACC15] shadow-xs'
              : 'border-[#2D3B22]/35 bg-white text-[#2D3B22] hover:border-[#2D3B22] hover:bg-[#EEF2E9]/70'
          }`}
        >
          {isPlayingUserRecording && !isComparing ? (
            <Square className="h-3.5 w-3.5 fill-current shrink-0" aria-hidden="true" />
          ) : (
            <Mic className="h-4 w-4 shrink-0 text-[#D4A338]" aria-hidden="true" />
          )}
          <span className="font-arabic-cairo">
            {isPlayingUserRecording && !isComparing
              ? 'إيقاف تسجيلي · Stop'
              : 'تسجيلي · Replay'}
          </span>
        </button>

        <div className="inline-flex flex-1 sm:flex-none items-center gap-1.5">
          <button
            type="button"
            onClick={onPlayModel}
            aria-pressed={isPlayingModel}
            className={`inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
              isPlayingModel || compareStage === 'model'
                ? 'border-[#D4A338] bg-[#D4A338] text-[#1F2718] shadow-xs'
                : 'border-[#DCE5D3] bg-white text-[#2D3B22] hover:border-[#2D3B22]'
            }`}
          >
            {isPlayingModel && !isComparing ? (
              <>
                <AudioWaveform size="xs" state="playing" />
                <Square className="h-3 w-3 fill-current shrink-0" aria-hidden="true" />
              </>
            ) : (
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="font-arabic-cairo">النموذج · Model</span>
          </button>
          {typeof speechRate === 'number' && onChangeSpeechRate && (
            <SpeechSpeedControl
              rate={speechRate}
              onChange={onChangeSpeechRate}
              variant="compact"
            />
          )}
        </div>

        <button
          type="button"
          onClick={isComparing ? onStopAll : onCompareBoth}
          aria-pressed={isComparing}
          className={`inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
            isComparing
              ? 'bg-[#C2410C] text-white hover:bg-[#9A3412]'
              : 'bg-gradient-to-r from-[#2D3B22] to-[#3B4D2B] text-[#FACC15] hover:brightness-110 shadow-xs'
          }`}
          title="Plays the AI model first, then replays your recording back-to-back"
        >
          {isComparing ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current shrink-0" aria-hidden="true" />
              <span className="font-arabic-cairo">إيقاف المقارنة · Stop</span>
            </>
          ) : (
            <>
              <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              <Play className="h-3 w-3 fill-current shrink-0" aria-hidden="true" />
              <span className="font-arabic-cairo">مقارنة متتالية · Compare Both</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
