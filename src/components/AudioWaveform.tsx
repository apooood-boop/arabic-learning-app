interface AudioWaveformProps {
  active?: boolean;
  state?: 'playing' | 'loading' | 'idle';
  size?: 'xs' | 'sm' | 'md';
  bars?: 3 | 4 | 5;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AudioWaveformProps['size']>, { container: string; bar: string }> = {
  xs: { container: 'h-3 gap-[2px]', bar: 'w-[2px]' },
  sm: { container: 'h-3.5 gap-[2px]', bar: 'w-[2.5px]' },
  md: { container: 'h-4 gap-[3px]', bar: 'w-[3px]' },
};

const BAR_REST_HEIGHTS = ['38%', '70%', '50%', '85%', '45%'];
const BAR_DELAYS_MS = [0, 140, 280, 90, 220];
const BAR_DURATIONS_MS = [760, 620, 840, 680, 790];

export function AudioWaveform({
  active = true,
  state,
  size = 'sm',
  bars = 4,
  className = '',
}: AudioWaveformProps) {
  const effectiveState = state ?? (active ? 'playing' : 'idle');
  const dims = SIZE_CLASSES[size];

  return (
    <span
      aria-hidden="true"
      data-waveform-state={effectiveState}
      className={`inline-flex shrink-0 items-end ${dims.container} ${className}`}
    >
      {Array.from({ length: bars }, (_, idx) => {
        const restHeight = BAR_REST_HEIGHTS[idx % BAR_REST_HEIGHTS.length];
        const delayMs = BAR_DELAYS_MS[idx % BAR_DELAYS_MS.length];
        const durationMs = BAR_DURATIONS_MS[idx % BAR_DURATIONS_MS.length];

        return (
          <span
            key={idx}
            className={`${dims.bar} rounded-full bg-current origin-bottom ${
              effectiveState === 'playing'
                ? 'qalam-wave-bar'
                : effectiveState === 'loading'
                  ? 'qalam-wave-bar qalam-wave-bar--loading'
                  : 'opacity-45'
            }`}
            style={{
              height: effectiveState === 'idle' ? restHeight : '100%',
              animationDelay: `${delayMs}ms`,
              animationDuration: effectiveState === 'loading' ? '1150ms' : `${durationMs}ms`,
            }}
          />
        );
      })}
    </span>
  );
}
