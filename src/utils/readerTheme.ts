import { ReaderTheme } from '../types/arabic';

export const READING_THEME_STORAGE_KEY = 'qalam_reading_theme_v1';

export const READER_THEME_OPTIONS: ReadonlyArray<{
  value: ReaderTheme;
  labelEn: string;
  labelAr: string;
}> = [
  { value: 'light', labelEn: 'Light', labelAr: 'نهاري' },
  { value: 'sepia', labelEn: 'Sepia', labelAr: 'دافئ' },
  { value: 'dark', labelEn: 'Dark', labelAr: 'ليلي' },
  { value: 'olive', labelEn: 'Royal Olive', labelAr: 'زيتوني ملكي' },
  { value: 'andalusian', labelEn: 'Andalusian', labelAr: 'مخطوطة أندلسية' },
  { value: 'midnight_gold', labelEn: 'Midnight Gold', labelAr: 'الحبر الذهبي' },
];

export function normalizeReadingTheme(raw?: unknown): ReaderTheme {
  if (typeof raw !== 'string') return 'light';
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'sepia') return 'sepia';
  if (normalized === 'dark') return 'dark';
  if (normalized === 'olive') return 'olive';
  if (normalized === 'andalusian') return 'andalusian';
  if (normalized === 'midnight_gold') return 'midnight_gold';
  return 'light';
}

export function readStoredReadingTheme(): ReaderTheme | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(READING_THEME_STORAGE_KEY);
    if (!raw) return null;
    const normalized = raw.trim().toLowerCase();
    if (
      normalized === 'light' ||
      normalized === 'sepia' ||
      normalized === 'dark' ||
      normalized === 'olive' ||
      normalized === 'andalusian' ||
      normalized === 'midnight_gold'
    ) {
      return normalized;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredReadingTheme(theme: ReaderTheme): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(READING_THEME_STORAGE_KEY, normalizeReadingTheme(theme));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
