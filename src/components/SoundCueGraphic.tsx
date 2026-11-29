import type { SoundAlikeCueKey } from '../data/listeningPronunciationData';

interface SoundCueGraphicProps {
  cueKey: SoundAlikeCueKey;
  className?: string;
}

export function SoundCueGraphic({ cueKey, className = 'h-9 w-9' }: SoundCueGraphicProps) {
  switch (cueKey) {
    case 'voice':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path
            d="M11 17v6h4l5 4.5v-15L15 17h-4Z"
            fill="#2D3B22"
          />
          <path
            d="M24 14.5a6.5 6.5 0 0 1 0 11M27.5 11.5a10.5 10.5 0 0 1 0 17"
            stroke="#D4A338"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'whip':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF7E6" />
          <path
            d="M11 29l7-9m0 0c3-4 8-8 11-5 2.5 2.5-1 7-6 8"
            stroke="#9A6F14"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <path d="M9.5 30.5l3-3" stroke="#2D3B22" strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );
    case 'breath':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path
            d="M9 16h14a3.5 3.5 0 1 0-3.5-3.5M9 21h19a3.5 3.5 0 1 1-3.5 3.5M12 26h9"
            stroke="#2D3B22"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <circle cx="29" cy="13" r="2" fill="#D4A338" />
        </svg>
      );
    case 'half':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF7E6" />
          <circle cx="20" cy="20" r="10.5" stroke="#2D3B22" strokeWidth="2.2" />
          <path d="M20 9.5A10.5 10.5 0 0 0 20 30.5V9.5Z" fill="#D4A338" />
        </svg>
      );
    case 'heart':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF2EE" />
          <path
            d="M20 30s-9-5.6-9-12.1A5.2 5.2 0 0 1 20 14a5.2 5.2 0 0 1 9 3.9C29 24.4 20 30 20 30Z"
            fill="#C2410C"
            fillOpacity="0.88"
          />
        </svg>
      );
    case 'dog':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path
            d="M14 14l-3 5.5 3 2M26 14l3 5.5-3 2"
            stroke="#2D3B22"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="21" r="7.5" fill="#D4A338" fillOpacity="0.25" stroke="#2D3B22" strokeWidth="2" />
          <circle cx="17.5" cy="19.5" r="1.2" fill="#2D3B22" />
          <circle cx="22.5" cy="19.5" r="1.2" fill="#2D3B22" />
          <path d="M18.5 23h3l-1.5 1.8L18.5 23Z" fill="#2D3B22" />
        </svg>
      );
    case 'clay':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#F5EFE6" />
          <path
            d="M15 11h10l-1.5 3.5c2.8 1.8 4 4.5 4 7.5 0 4.5-3 7.5-7.5 7.5s-7.5-3-7.5-7.5c0-3 1.2-5.7 4-7.5L15 11Z"
            fill="#9A6F14"
            fillOpacity="0.85"
          />
        </svg>
      );
    case 'fig':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path d="M20 9v4" stroke="#2D3B22" strokeWidth="2.2" strokeLinecap="round" />
          <path
            d="M20 13c-3 0-6.5 4.2-6.5 8.5a6.5 6.5 0 1 0 13 0C26.5 17.2 23 13 20 13Z"
            fill="#5F7648"
          />
          <path d="M20 16c1.5 2.5 2 5 0 8" stroke="#FAFBF8" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case 'walk':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <circle cx="21" cy="11.5" r="2.5" fill="#2D3B22" />
          <path
            d="M20 15l-2 6 4 3-1 6M19.5 16.5l-4.5 3M20.5 16.5l4 2.5M18 21l-4 7"
            stroke="#2D3B22"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'become':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF7E6" />
          <circle cx="13" cy="20" r="4" stroke="#2D3B22" strokeWidth="2.2" />
          <path d="M19 20h5m-2-2.5L24.5 20 22 22.5" stroke="#9A6F14" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="29,14 33,20 29,26 25,20" fill="#2D3B22" />
        </svg>
      );
    case 'knowledge':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path
            d="M10 13.5c3.5-1.5 7.5-1 10 1.5 2.5-2.5 6.5-3 10-1.5v14c-3.5-1.5-7.5-1-10 1.5-2.5-2.5-6.5-3-10-1.5v-14Z"
            stroke="#2D3B22"
            strokeWidth="2.1"
            strokeLinejoin="round"
          />
          <path d="M20 15v14" stroke="#D4A338" strokeWidth="2" />
        </svg>
      );
    case 'pain':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF2EE" />
          <path
            d="M22 10l-7 10h6l-3 10 9-12h-6l1-8Z"
            fill="#C2410C"
            fillOpacity="0.9"
          />
        </svg>
      );
    case 'shadow':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <circle cx="16" cy="16" r="5" fill="#D4A338" />
          <ellipse cx="22" cy="27" rx="9" ry="3.5" fill="#2D3B22" fillOpacity="0.65" />
        </svg>
      );
    case 'humility':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path
            d="M20 11v15m0 0-5-5m5 5 5-5M12 29h16"
            stroke="#2D3B22"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'trail':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path
            d="M15 30l3-20M25 30l-3-20M20 27v-3m0-5v-3m0-4v-2"
            stroke="#2D3B22"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'strike':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF7E6" />
          <circle cx="20" cy="20" r="8" stroke="#9A6F14" strokeWidth="2.2" />
          <path d="M16 16l8 8m0-8-8 8" stroke="#2D3B22" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case 'dream':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path
            d="M14 23a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.6-1A4.2 4.2 0 1 1 26 23H14Z"
            fill="#2D3B22"
            fillOpacity="0.85"
          />
          <circle cx="13" cy="27.5" r="1.8" fill="#D4A338" />
          <circle cx="10.5" cy="30.5" r="1.2" fill="#D4A338" />
        </svg>
      );
    case 'come':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF7E6" />
          <path
            d="M11 20h16m0 0-5-5m5 5-5 5"
            stroke="#2D3B22"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'scholar':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path d="M20 11l11 5.5-11 5.5-11-5.5L20 11Z" fill="#2D3B22" />
          <path d="M13.5 19.5v6c0 2 3 3.5 6.5 3.5s6.5-1.5 6.5-3.5v-6" stroke="#2D3B22" strokeWidth="2" />
          <path d="M29.5 17.5v7.5" stroke="#D4A338" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'flag':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF7E6" />
          <path d="M13 10v20" stroke="#2D3B22" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M14 11h14l-3 5 3 5H14V11Z" fill="#D4A338" />
        </svg>
      );
    case 'beauty':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF7E6" />
          <path
            d="M20 10c2 4.5 5 7 9.5 9-4.5 2-7.5 4.5-9.5 9-2-4.5-5-7-9.5-9 4.5-2 7.5-4.5 9.5-9Z"
            fill="#D4A338"
          />
        </svg>
      );
    case 'camel':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <path
            d="M11 23c0-3 2-5 4.5-5 1.8 0 2.5-2.2 4.5-2.2s2.8 2.8 5 2.8c2 0 3.5-1.5 4.5-3.6l1.5.5v4.5M14 23v6M18.5 23v6M24 23v6M27.5 23v6"
            stroke="#2D3B22"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'vocab':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#FEF7E6" />
          <rect x="11" y="10" width="18" height="20" rx="4" fill="#2D3B22" />
          <path d="M15 16h10M15 20.5h7" stroke="#FACC15" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="26" cy="25" r="2.2" fill="#D4A338" />
        </svg>
      );
    case 'root':
      return (
        <svg viewBox="0 0 40 40" className={className} fill="none" aria-hidden="true">
          <rect x="2" y="2" width="36" height="36" rx="10" fill="#EEF2E9" />
          <circle cx="15" cy="16" r="4" stroke="#2D3B22" strokeWidth="2.1" />
          <circle cx="25" cy="24" r="4" stroke="#9A6F14" strokeWidth="2.1" />
          <path d="M18 18.5l4 3" stroke="#2D3B22" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    default:
      return null;
  }
}
