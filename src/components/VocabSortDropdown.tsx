import { useEffect, useRef, useState } from 'react';
import { ArrowUpDown, Check, ChevronDown } from 'lucide-react';
import { VocabSortMode } from '../utils/navigationState';

export interface VocabSortOptionConfig {
  value: VocabSortMode;
  ar: string;
  en: string;
}

export const VOCAB_SORT_OPTIONS: VocabSortOptionConfig[] = [
  { value: 'newest', ar: 'الأحدث', en: 'Newest' },
  { value: 'oldest', ar: 'الأقدم', en: 'Oldest' },
  { value: 'alphabetical_ar', ar: 'أبجدي (عربي)', en: 'Alphabetical (Arabic)' },
  { value: 'proficiency_level', ar: 'حسب المستوى', en: 'Proficiency Level' },
  { value: 'hardest', ar: 'الأصعب / الأقل إتقاناً', en: 'Hardest / Lowest Mastery' },
  { value: 'due_soon', ar: 'الأقرب للمراجعة', en: 'Due Soonest' },
];

export interface VocabSortDropdownProps {
  value: VocabSortMode;
  onChange: (nextSort: VocabSortMode) => void;
  onBeforeOpen?: () => void;
}

export function VocabSortDropdown({
  value,
  onChange,
  onBeforeOpen,
}: VocabSortDropdownProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeOption =
    VOCAB_SORT_OPTIONS.find((opt) => opt.value === value) ?? VOCAB_SORT_OPTIONS[0];
  const isCustomSort = value !== 'newest';

  useEffect(() => {
    if (!open) return;

    const handleOutsideMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };

    window.addEventListener('mousedown', handleOutsideMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleOutsideMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        onBeforeOpen?.();
      }
      return next;
    });
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={`Sort vocabulary cards: ${activeOption.en}`}
        title={`${activeOption.ar} · ${activeOption.en}`}
        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap cursor-pointer ${
          isCustomSort
            ? 'border-[#3B4D2B] bg-[#2D3B22] text-white hover:bg-[#3B4D2B]'
            : 'border-[#DCE5D3] bg-white text-[#1F2718] hover:bg-[#EEF2E9]'
        }`}
      >
        <ArrowUpDown
          className={`h-3.5 w-3.5 shrink-0 ${
            isCustomSort ? 'text-[#FACC15]' : 'text-[#9A6F14]'
          }`}
          aria-hidden="true"
        />
        <span className="font-arabic-cairo">ترتيب:</span>
        <span className="font-arabic-cairo font-bold">{activeOption.ar}</span>
        <span
          className={`hidden sm:inline text-[11px] font-medium ${
            isCustomSort ? 'text-[#FEF08A]' : 'text-[#5A6552]'
          }`}
        >
          · {activeOption.en}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${
            open ? 'rotate-180' : ''
          } ${isCustomSort ? 'text-[#FEF08A]' : 'text-[#5A6552]'}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Sort vocabulary cards"
          className="animate-popover-in absolute left-0 sm:right-0 sm:left-auto top-11 z-30 w-72 max-w-[calc(100vw-2.5rem)] rounded-2xl border border-[#DCE5D3] bg-white p-2 shadow-xl space-y-1"
        >
          <div className="px-2.5 py-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#5A6552]">
              ترتيب البطاقات · Sort By
            </span>
          </div>

          {VOCAB_SORT_OPTIONS.map((option) => {
            const isSelected = value === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#2D3B22] text-white'
                    : 'text-[#1F2718] hover:bg-[#EEF2E9]'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Check
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isSelected ? 'text-[#FACC15]' : 'opacity-0'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-arabic-cairo truncate">{option.ar}</span>
                </span>
                <span
                  className={`text-[11px] shrink-0 ${
                    isSelected ? 'text-[#FEF08A]' : 'text-[#5A6552]'
                  }`}
                >
                  {option.en}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
