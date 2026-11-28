import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { NotebookPen } from 'lucide-react';

interface FloatingNotesButtonProps {
  notesCount: number;
  isViewingLesson: boolean;
  onOpenNotes: () => void;
}

interface FabPosition {
  x: number;
  y: number;
}

const STORAGE_KEY = 'qalam_notes_fab_pos_v1';
const VIEWPORT_MARGIN = 12;
const TOP_CLEARANCE = 64;
const DRAG_THRESHOLD_PX = 6;

function getBottomClearance(isViewingLesson: boolean, viewportWidth: number): number {
  return isViewingLesson && viewportWidth < 768 ? 72 : 16;
}

function clampPosition(
  pos: FabPosition,
  btnWidth: number,
  btnHeight: number,
  isViewingLesson: boolean
): FabPosition {
  if (typeof window === 'undefined') return pos;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const bottomPad = getBottomClearance(isViewingLesson, vw);
  const maxX = Math.max(VIEWPORT_MARGIN, vw - btnWidth - VIEWPORT_MARGIN);
  const maxY = Math.max(TOP_CLEARANCE, vh - btnHeight - bottomPad);
  return {
    x: Math.round(Math.min(Math.max(VIEWPORT_MARGIN, pos.x), maxX)),
    y: Math.round(Math.min(Math.max(TOP_CLEARANCE, pos.y), maxY)),
  };
}

function getDefaultPosition(
  btnWidth: number,
  btnHeight: number,
  isViewingLesson: boolean
): FabPosition {
  if (typeof window === 'undefined') return { x: 16, y: 120 };
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const bottomPad = getBottomClearance(isViewingLesson, vw);
  return clampPosition(
    {
      x: vw - btnWidth - 16,
      y: vh - btnHeight - bottomPad,
    },
    btnWidth,
    btnHeight,
    isViewingLesson
  );
}

function loadSavedPosition(): FabPosition | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<FabPosition>;
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number' && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function persistPosition(pos: FabPosition): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage write errors
  }
}

export function FloatingNotesButton({
  notesCount,
  isViewingLesson,
  onOpenNotes,
}: FloatingNotesButtonProps) {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [position, setPosition] = useState<FabPosition | null>(() => loadSavedPosition());
  const [isDragging, setIsDragging] = useState(false);

  const didDragRef = useRef(false);
  const dragSessionRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    btnWidth: number;
    btnHeight: number;
  } | null>(null);
  const latestPosRef = useRef<FabPosition | null>(position);

  useEffect(() => {
    latestPosRef.current = position;
  }, [position]);

  const measureAndClamp = useCallback(
    (candidate: FabPosition | null) => {
      const el = buttonRef.current;
      const btnWidth = el?.offsetWidth || 106;
      const btnHeight = el?.offsetHeight || 38;
      if (!candidate) {
        return getDefaultPosition(btnWidth, btnHeight, isViewingLesson);
      }
      return clampPosition(candidate, btnWidth, btnHeight, isViewingLesson);
    },
    [isViewingLesson]
  );

  useLayoutEffect(() => {
    setPosition((prev) => {
      const clamped = measureAndClamp(prev);
      if (prev && prev.x === clamped.x && prev.y === clamped.y) return prev;
      return clamped;
    });
  }, [measureAndClamp, notesCount]);

  useEffect(() => {
    const handleViewportChange = () => {
      setPosition((prev) => {
        const clamped = measureAndClamp(prev);
        if (prev) {
          persistPosition(clamped);
        }
        return clamped;
      });
    };

    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
    };
  }, [measureAndClamp]);

  useEffect(() => {
    const handlePointerMove = (e: globalThis.PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || e.pointerId !== session.pointerId) return;

      const dx = e.clientX - session.startX;
      const dy = e.clientY - session.startY;
      if (!didDragRef.current && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
        return;
      }

      didDragRef.current = true;
      setIsDragging(true);

      const next = clampPosition(
        {
          x: session.originX + dx,
          y: session.originY + dy,
        },
        session.btnWidth,
        session.btnHeight,
        isViewingLesson
      );
      latestPosRef.current = next;
      setPosition(next);
    };

    const finishDrag = (e: globalThis.PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session || e.pointerId !== session.pointerId) return;
      dragSessionRef.current = null;
      setIsDragging(false);

      if (didDragRef.current) {
        if (latestPosRef.current) {
          persistPosition(latestPosRef.current);
        }
        window.setTimeout(() => {
          didDragRef.current = false;
        }, 60);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [isViewingLesson]);

  const handlePointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const current = position ?? { x: rect.left, y: rect.top };
    didDragRef.current = false;
    dragSessionRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: current.x,
      originY: current.y,
      btnWidth: rect.width || 106,
      btnHeight: rect.height || 38,
    };
  };

  const handleClick = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    onOpenNotes();
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      onPointerDown={handlePointerDown}
      onClick={handleClick}
      aria-label={`Open My Notes (${notesCount} saved) — drag to move`}
      title="ملاحظاتي · اسحب لتحريك الزر"
      style={
        position
          ? {
              left: `${position.x}px`,
              top: `${position.y}px`,
            }
          : {
              right: '16px',
              bottom: isViewingLesson ? '72px' : '16px',
            }
      }
      className={`fixed z-30 inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold backdrop-blur-md touch-none select-none transition-[opacity,transform,box-shadow,background-color,border-color] duration-150 ${
        isDragging
          ? 'cursor-grabbing scale-105 border-[#FACC15] bg-[#2D3B22] text-[#FAFBF8] opacity-100 shadow-lg shadow-[#182111]/30 ring-2 ring-[#FACC15]/45'
          : 'cursor-grab border-[#FACC15]/45 bg-[#24301B]/82 text-[#FAFBF8] opacity-70 shadow-sm shadow-[#182111]/18 hover:opacity-100 hover:border-[#FACC15]/85 hover:bg-[#2D3B22] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FACC15]/60 active:scale-95'
      }`}
    >
      <NotebookPen className="h-3 w-3 shrink-0 text-[#FACC15]" aria-hidden="true" />
      <span dir="rtl" lang="ar" className="font-arabic-cairo text-[11px] font-bold leading-none text-[#FAFBF8]">
        ملاحظاتي
      </span>
      {notesCount > 0 && (
        <span className="font-mono text-[10px] font-bold tabular-nums text-[#FACC15] pl-0.5">
          {notesCount}
        </span>
      )}
    </button>
  );
}
