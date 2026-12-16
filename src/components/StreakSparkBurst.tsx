import { CSSProperties, useEffect, useState } from 'react';

interface SparkParticleSpec {
  dx: number;
  dy: number;
  size: number;
  delayMs: number;
  color: string;
  isStar?: boolean;
}

const SPARK_PARTICLES: SparkParticleSpec[] = [
  { dx: -92, dy: -46, size: 6, delayMs: 0, color: '#FACC15', isStar: true },
  { dx: -68, dy: -74, size: 5, delayMs: 25, color: '#FEF08A' },
  { dx: -44, dy: -94, size: 7, delayMs: 10, color: '#D4A338', isStar: true },
  { dx: -16, dy: -102, size: 5, delayMs: 40, color: '#FACC15' },
  { dx: 18, dy: -98, size: 6, delayMs: 15, color: '#FEF08A', isStar: true },
  { dx: 48, dy: -88, size: 5, delayMs: 35, color: '#6EE7B7' },
  { dx: 76, dy: -66, size: 7, delayMs: 5, color: '#FACC15', isStar: true },
  { dx: 96, dy: -40, size: 5, delayMs: 30, color: '#D4A338' },
  { dx: -108, dy: -12, size: 5, delayMs: 45, color: '#6EE7B7' },
  { dx: 108, dy: -14, size: 6, delayMs: 20, color: '#FEF08A' },
  { dx: -82, dy: 24, size: 5, delayMs: 50, color: '#FACC15' },
  { dx: 84, dy: 26, size: 5, delayMs: 55, color: '#D4A338' },
  { dx: -52, dy: 48, size: 6, delayMs: 30, color: '#FEF08A', isStar: true },
  { dx: 54, dy: 46, size: 6, delayMs: 40, color: '#FACC15', isStar: true },
  { dx: -26, dy: -56, size: 4, delayMs: 65, color: '#FFFFFF' },
  { dx: 28, dy: -54, size: 4, delayMs: 70, color: '#FFFFFF' },
  { dx: -64, dy: -22, size: 4, delayMs: 60, color: '#FEF08A' },
  { dx: 66, dy: -20, size: 4, delayMs: 75, color: '#6EE7B7' },
  { dx: -14, dy: 52, size: 4, delayMs: 85, color: '#D4A338' },
  { dx: 16, dy: 54, size: 4, delayMs: 80, color: '#FACC15' },
  { dx: -36, dy: 22, size: 5, delayMs: 95, color: '#6EE7B7' },
  { dx: 38, dy: 20, size: 5, delayMs: 90, color: '#FEF08A' },
];

export interface StreakSparkBurstProps {
  triggerKey: number;
  className?: string;
}

/**
 * Lightweight (~1s, 22 particles) GPU-composited particle spark burst for daily streak milestones
 * and Supabase-confirmed daily streak claims. Strictly respects prefers-reduced-motion.
 */
export function StreakSparkBurst({ triggerKey, className = '' }: StreakSparkBurstProps) {
  const [visibleKey, setVisibleKey] = useState<number>(0);

  useEffect(() => {
    if (!triggerKey) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    setVisibleKey(triggerKey);
    const timer = window.setTimeout(() => {
      setVisibleKey((curr) => (curr === triggerKey ? 0 : curr));
    }, 1050);

    return () => window.clearTimeout(timer);
  }, [triggerKey]);

  if (!visibleKey) return null;

  return (
    <div
      key={visibleKey}
      aria-hidden="true"
      className={`streak-spark-burst-layer pointer-events-none fixed inset-x-0 top-24 z-[65] flex items-center justify-center overflow-visible ${className}`}
    >
      <div className="relative h-0 w-0">
        <span className="streak-spark-core-glow" />
        {SPARK_PARTICLES.map((p, idx) => {
          const style = {
            '--spark-dx': `${p.dx}px`,
            '--spark-dy': `${p.dy}px`,
            '--spark-size': `${p.size}px`,
            '--spark-delay': `${p.delayMs}ms`,
            backgroundColor: p.color,
          } as CSSProperties;
          return (
            <span
              key={idx}
              style={style}
              className={`streak-spark-particle ${p.isStar ? 'streak-spark-particle--star' : ''}`}
            />
          );
        })}
      </div>
    </div>
  );
}
