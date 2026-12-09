import { useEffect, useState } from 'react';

interface SplashOverlayProps {
  onComplete?: () => void;
}

export function SplashOverlay({ onComplete }: SplashOverlayProps) {
  const [phase, setPhase] = useState<'active' | 'fading' | 'done'>(() => {
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return 'fading';
    }
    return 'active';
  });

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      const doneTimer = window.setTimeout(() => {
        setPhase('done');
        onComplete?.();
      }, 280);
      return () => window.clearTimeout(doneTimer);
    }

    const fadeTimer = window.setTimeout(() => {
      setPhase('fading');
    }, 1260);

    const unmountTimer = window.setTimeout(() => {
      setPhase('done');
      onComplete?.();
    }, 1600);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(unmountTimer);
    };
  }, [onComplete]);

  if (phase === 'done') return null;

  return (
    <div
      aria-hidden="true"
      className={`qalam-splash-backdrop fixed inset-0 z-[100] flex items-center justify-center pointer-events-none select-none overflow-hidden transition-opacity duration-300 ease-out ${
        phase === 'fading' ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle geometric lattice & ambient golden glow */}
      <div className="islamic-geo-pattern pointer-events-none absolute inset-0 opacity-25" />
      <div className="pointer-events-none absolute h-72 w-72 sm:h-96 sm:w-96 rounded-full bg-[#FACC15]/12 blur-3xl qalam-splash-halo" />

      {/* Centered Emblem Stage */}
      <div
        className={`relative flex items-center justify-center transition-transform duration-300 ease-out ${
          phase === 'fading' ? 'scale-[1.03]' : 'scale-100'
        }`}
      >
        <div className="relative h-36 w-36 sm:h-44 sm:w-44 qalam-splash-stage">
          {/* Rounded-Square Dark Olive-Emerald Emblem Card */}
          <div className="absolute inset-2 rounded-[26%] border-[2.5px] border-[#E8B948]/90 bg-[radial-gradient(circle_at_35%_28%,#184824_0%,#0B2C15_58%,#061A0C_100%)] shadow-[0_18px_50px_-10px_rgba(0,0,0,0.72),0_0_28px_rgba(250,204,21,0.18),inset_0_1px_0_rgba(254,240,138,0.35)] overflow-hidden">
            <div className="qalam-splash-sheen pointer-events-none absolute inset-0" />
          </div>

          {/* Overflow-visible SVG for synchronized calligraphy stroke + floating quill */}
          <svg
            viewBox="0 0 240 240"
            className="relative z-10 h-full w-full overflow-visible"
            fill="none"
          >
            <defs>
              <linearGradient
                id="qalam-gold-stroke"
                x1="44"
                y1="196"
                x2="188"
                y2="150"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#FCE98A" />
                <stop offset="32%" stopColor="#FACC15" />
                <stop offset="72%" stopColor="#E5A92D" />
                <stop offset="100%" stopColor="#C4831A" />
              </linearGradient>

              <linearGradient
                id="qalam-gold-quill"
                x1="186"
                y1="44"
                x2="56"
                y2="198"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#FFF0A8" />
                <stop offset="28%" stopColor="#FACC15" />
                <stop offset="68%" stopColor="#E5A92D" />
                <stop offset="100%" stopColor="#B87A14" />
              </linearGradient>

              <linearGradient
                id="qalam-gold-nib"
                x1="78"
                y1="154"
                x2="56"
                y2="198"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#FFE57F" />
                <stop offset="55%" stopColor="#F4B936" />
                <stop offset="100%" stopColor="#C68419" />
              </linearGradient>

              {/* Animated reveal mask that draws the curved calligraphy stroke smoothly from start to tail */}
              <mask id="qalam-ribbon-mask" maskUnits="userSpaceOnUse">
                <path
                  d="M 46 189 C 56 203, 90 202, 126 180 C 160 158, 186 144, 186 164 C 186 179, 162 184, 138 184"
                  pathLength="100"
                  stroke="#FFFFFF"
                  strokeWidth="28"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="qalam-splash-mask-path"
                />
              </mask>
            </defs>

            {/* Tapered Golden Curved Calligraphic Line */}
            <g mask="url(#qalam-ribbon-mask)">
              <path
                d="M 47 187 C 52 197, 66 200, 88 193 C 122 183, 158 142, 180 152 C 194 159, 186 181, 140 183 C 164 176, 175 163, 166 159 C 151 154, 118 187, 83 199 C 61 206, 46 198, 47 187 Z"
                fill="url(#qalam-gold-stroke)"
              />
            </g>

            {/* Animated Golden Quill Pen — gently writes along the curve then settles softly at (56, 198) */}
            <g className="qalam-splash-quill">
              {/* Feather Plume */}
              <path
                d="M 85 153 C 78 138, 79 118, 86 105 L 89 113 C 90 100, 96 86, 107 75 L 106 83 C 118 71, 137 59, 162 49 C 173 44, 181 39, 185 35 C 188 53, 184 72, 174 87 L 166 86 C 170 94, 163 107, 152 117 L 143 116 C 148 124, 139 134, 126 141 C 113 148, 100 152, 92 159 Z"
                fill="url(#qalam-gold-quill)"
              />

              {/* Central Dark Emerald Quill Spine (Rachis) */}
              <path
                d="M 88 156 C 107 129, 138 92, 180 44 C 142 93, 114 130, 92 159 Z"
                fill="#072210"
                opacity="0.92"
              />

              {/* Subtle Plume Inner Highlight */}
              <path
                d="M 102 108 C 119 85, 146 61, 176 42"
                stroke="#FFF7CC"
                strokeWidth="1.6"
                strokeLinecap="round"
                opacity="0.6"
              />

              {/* Double Gold Collar Rings */}
              <path
                d="M 79 152 L 90 163"
                stroke="#FFF2B2"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <path
                d="M 83 148 L 94 159"
                stroke="#D49622"
                strokeWidth="2.4"
                strokeLinecap="round"
              />

              {/* Fountain Calligraphy Nib */}
              <path
                d="M 77 154 L 88 165 L 82 178 C 80 181, 77 183, 73 185 L 56 198 L 63 177 C 64 172, 66 168, 69 165 Z"
                fill="url(#qalam-gold-nib)"
                stroke="#FFF0A8"
                strokeWidth="0.9"
                strokeLinejoin="round"
              />

              {/* Nib Breather Hole & Slit */}
              <circle cx="71.5" cy="174.5" r="3" fill="#072210" />
              <path
                d="M 56.8 197.2 L 70 176"
                stroke="#072210"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </g>
          </svg>
        </div>
      </div>
    </div>
  );
}
