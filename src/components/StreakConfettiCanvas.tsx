import { useEffect, useRef } from 'react';

export interface StreakConfettiCanvasProps {
  triggerKey: number;
  palette?: 'dark' | 'light';
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rotation: number;
  rotationSpeed: number;
  tiltPhase: number;
  tiltSpeed: number;
  shape: 'rect' | 'circle' | 'diamond';
  life: number;
  maxLife: number;
}

const DARK_SURFACE_COLORS = [
  '#FACC15',
  '#FEF08A',
  '#E8B948',
  '#FAFBF8',
  '#6EE7B7',
  '#F59E0B',
];

const LIGHT_SURFACE_COLORS = [
  '#D4A338',
  '#FACC15',
  '#2D3B22',
  '#3E522D',
  '#C67D3B',
  '#B4831D',
];

export function StreakConfettiCanvas({
  triggerKey,
  palette = 'light',
}: StreakConfettiCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastPlayedKeyRef = useRef<number>(0);

  useEffect(() => {
    if (!triggerKey || triggerKey === lastPlayedKeyRef.current) return;
    lastPlayedKeyRef.current = triggerKey;

    if (
      typeof window === 'undefined' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.clientWidth || canvas.parentElement?.clientWidth || 260;
    const height = canvas.clientHeight || canvas.parentElement?.clientHeight || 160;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));

    const colors = palette === 'dark' ? DARK_SURFACE_COLORS : LIGHT_SURFACE_COLORS;
    const particles: ConfettiParticle[] = [];
    const particleCount = 46;

    const origins = [
      { x: width * 0.68, y: height * 0.28 },
      { x: width * 0.34, y: height * 0.34 },
    ];

    for (let i = 0; i < particleCount; i += 1) {
      const origin = origins[i % origins.length];
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.45;
      const speed = 2.1 + Math.random() * 4.4;
      const shapeRoll = Math.random();
      const shape: ConfettiParticle['shape'] =
        shapeRoll < 0.65 ? 'rect' : shapeRoll < 0.85 ? 'diamond' : 'circle';

      particles.push({
        x: origin.x + (Math.random() - 0.5) * 14,
        y: origin.y + (Math.random() - 0.5) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.8,
        w: shape === 'circle' ? 4 + Math.random() * 2.5 : 5.5 + Math.random() * 4.5,
        h: shape === 'circle' ? 4 + Math.random() * 2.5 : 3 + Math.random() * 3.5,
        color: colors[i % colors.length],
        rotation: Math.random() * Math.PI * 2,
        rotationSpeed: (Math.random() - 0.5) * 0.22,
        tiltPhase: Math.random() * Math.PI * 2,
        tiltSpeed: 0.12 + Math.random() * 0.16,
        shape,
        life: 0,
        maxLife: 78 + Math.floor(Math.random() * 38),
      });
    }

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    let lastTime = performance.now();

    const tick = (now: number) => {
      const dtScale = Math.min(2, Math.max(0.5, (now - lastTime) / 16.67));
      lastTime = now;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      let aliveCount = 0;

      for (const p of particles) {
        if (p.life >= p.maxLife) continue;
        aliveCount += 1;

        p.life += dtScale;
        p.vx *= Math.pow(0.978, dtScale);
        p.vy = p.vy * Math.pow(0.985, dtScale) + 0.13 * dtScale;
        p.x += p.vx * dtScale;
        p.y += p.vy * dtScale;
        p.rotation += p.rotationSpeed * dtScale;
        p.tiltPhase += p.tiltSpeed * dtScale;

        const progress = p.life / p.maxLife;
        const alpha = progress < 0.65 ? 1 : Math.max(0, 1 - (progress - 0.65) / 0.35);
        const flipScaleY = 0.35 + 0.65 * Math.abs(Math.cos(p.tiltPhase));

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.scale(1, flipScaleY);
        ctx.fillStyle = p.color;

        if (p.shape === 'circle') {
          ctx.beginPath();
          ctx.arc(0, 0, p.w * 0.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'diamond') {
          ctx.beginPath();
          ctx.moveTo(0, -p.w * 0.55);
          ctx.lineTo(p.w * 0.45, 0);
          ctx.lineTo(0, p.w * 0.55);
          ctx.lineTo(-p.w * 0.45, 0);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
        }

        ctx.restore();
      }

      if (aliveCount > 0) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
    };
  }, [triggerKey, palette]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 h-full w-full"
    />
  );
}
