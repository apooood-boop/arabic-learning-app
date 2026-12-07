import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  Layers,
  Loader2,
  NotebookPen,
  Pencil,
  Plus,
  Search,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type { NoteContextTag, StudyNote } from '../types/arabic';

export interface SaveNoteResult {
  ok: boolean;
  syncedToCloud?: boolean;
  message?: string;
  error?: string;
  note?: StudyNote;
}

interface NotesDrawerProps {
  isOpen: boolean;
  notes: StudyNote[];
  activeContext: NoteContextTag | null;
  onClose: () => void;
  onSaveNote: (input: {
    id?: string;
    title?: string;
    body: string;
    context?: NoteContextTag;
  }) => Promise<SaveNoteResult> | SaveNoteResult;
  onDeleteNote: (id: string) => Promise<SaveNoteResult | void> | void;
}

function formatNoteListDateTime(timestamp: number): string {
  const d = new Date(timestamp);
  const now = new Date();
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();

  const timeStr = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });

  if (isSameDay) {
    return `Today, ${timeStr}`;
  }

  const sameYear = d.getFullYear() === now.getFullYear();
  const dateStr = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `${dateStr}, ${timeStr}`;
}

function formatNoteFullDateTime(timestamp: number): string {
  const d = new Date(timestamp);
  const datePart = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${datePart} · ${timePart}`;
}

function getNoteDisplayTitle(note: StudyNote): { text: string; isFallback: boolean } {
  const trimmedTitle = note.title?.trim();
  if (trimmedTitle) {
    return { text: trimmedTitle, isFallback: false };
  }
  const firstLine =
    note.body
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? '';
  const collapsed = firstLine.replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return { text: 'Untitled Note · ملاحظة بدون عنوان', isFallback: true };
  }
  const clipped = collapsed.length > 64 ? `${collapsed.slice(0, 64).trimEnd()}…` : collapsed;
  return { text: clipped, isFallback: true };
}

function getNoteBodySnippet(note: StudyNote): string {
  const normalized = note.body.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  return normalized.length > 96 ? `${normalized.slice(0, 96).trimEnd()}…` : normalized;
}

export function NotesDrawer({
  isOpen,
  notes,
  activeContext,
  onClose,
  onSaveNote,
  onDeleteNote,
}: NotesDrawerProps) {
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  const [paneMode, setPaneMode] = useState<'read' | 'compose'>('read');
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [attachedContext, setAttachedContext] = useState<NoteContextTag | undefined>(
    activeContext ?? undefined
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [filterScope, setFilterScope] = useState<'all' | 'context'>('all');
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDraggingSheet, setIsDraggingSheet] = useState(false);

  const savedTimerRef = useRef<number | null>(null);
  const wasOpenRef = useRef(false);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const sortedNotes = useMemo(
    () => [...notes].sort((a, b) => b.updatedAt - a.updatedAt),
    [notes]
  );

  const contextMatchCount = useMemo(() => {
    if (!activeContext) return 0;
    return notes.filter((note) =>
      activeContext.refId && note.context?.refId
        ? note.context.refId === activeContext.refId
        : note.context?.label === activeContext.label
    ).length;
  }, [notes, activeContext]);

  const filteredNotes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedNotes.filter((note) => {
      if (filterScope === 'context' && activeContext) {
        const matchesRef =
          activeContext.refId && note.context?.refId
            ? note.context.refId === activeContext.refId
            : note.context?.label === activeContext.label;
        if (!matchesRef) return false;
      }
      if (!q) return true;
      return (
        (note.title ?? '').toLowerCase().includes(q) ||
        note.body.toLowerCase().includes(q) ||
        (note.context?.label ?? '').toLowerCase().includes(q)
      );
    });
  }, [sortedNotes, searchQuery, filterScope, activeContext]);

  const selectedNote = useMemo(
    () =>
      sortedNotes.find((n) => n.id === selectedNoteId) ??
      filteredNotes[0] ??
      sortedNotes[0] ??
      null,
    [sortedNotes, filteredNotes, selectedNoteId]
  );

  // Initialize workspace selection cleanly whenever the modal opens
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setError(null);
      setConfirmDeleteId(null);
      setSuccessMessage(null);
      setFilterScope('all');

      if (sortedNotes.length === 0) {
        setSelectedNoteId(null);
        setEditingId(null);
        setTitle('');
        setBody('');
        setAttachedContext(activeContext ?? undefined);
        setPaneMode('compose');
        setMobileView('detail');
      } else {
        const contextMatch = activeContext
          ? sortedNotes.find((note) =>
              activeContext.refId && note.context?.refId
                ? note.context.refId === activeContext.refId
                : note.context?.label === activeContext.label
            )
          : undefined;
        const initialNote = contextMatch ?? sortedNotes[0];
        setSelectedNoteId(initialNote.id);
        setPaneMode('read');
        setMobileView('list');
      }
    } else if (!isOpen && wasOpenRef.current) {
      setFilterScope('all');
      setSuccessMessage(null);
      setError(null);
      setConfirmDeleteId(null);
      setDragOffsetY(0);
      setIsDraggingSheet(false);
      dragStartYRef.current = null;
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, activeContext, sortedNotes]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmDeleteId) {
          setConfirmDeleteId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isOpen, confirmDeleteId, onClose]);

  if (!isOpen) return null;

  const showToast = (msg: string) => {
    setSuccessMessage(msg);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSuccessMessage(null);
      savedTimerRef.current = null;
    }, 3500);
  };

  const handleSelectNote = (note: StudyNote) => {
    setSelectedNoteId(note.id);
    setPaneMode('read');
    setMobileView('detail');
    setEditingId(null);
    setConfirmDeleteId(null);
    setError(null);
  };

  const handleStartNewNote = () => {
    setEditingId(null);
    setTitle('');
    setBody('');
    setAttachedContext(activeContext ?? undefined);
    setPaneMode('compose');
    setMobileView('detail');
    setConfirmDeleteId(null);
    setError(null);
  };

  const handleStartEdit = (note: StudyNote) => {
    setSelectedNoteId(note.id);
    setEditingId(note.id);
    setTitle(note.title ?? '');
    setBody(note.body);
    setAttachedContext(note.context);
    setPaneMode('compose');
    setMobileView('detail');
    setConfirmDeleteId(null);
    setError(null);
  };

  const handleCancelCompose = () => {
    setError(null);
    setEditingId(null);
    if (sortedNotes.length > 0) {
      setPaneMode('read');
      if (!selectedNoteId) {
        setSelectedNoteId(sortedNotes[0].id);
      }
    } else {
      setMobileView('list');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanBody = body.trim();
    const cleanTitle = title.trim();
    if (!cleanBody) {
      setSuccessMessage(null);
      setError('Please write your note before saving · يرجى كتابة الملاحظة قبل الحفظ.');
      return;
    }

    setError(null);
    setSuccessMessage(null);
    setIsSaving(true);

    try {
      const result = await onSaveNote({
        id: editingId ?? undefined,
        title: cleanTitle || undefined,
        body: cleanBody,
        context: attachedContext,
      });

      if (!result.ok) {
        setError(
          result.error ||
            'Failed to save note. Please try again · تعذر حفظ الملاحظة، يرجى المحاولة مرة أخرى.'
        );
        return;
      }

      if (result.note?.id) {
        setSelectedNoteId(result.note.id);
      }
      setEditingId(null);
      setTitle('');
      setBody('');
      setPaneMode('read');
      setMobileView('detail');

      const message =
        result.message ||
        (result.syncedToCloud
          ? 'Saved to cloud · تم الحفظ في السحابة'
          : 'Saved · تم الحفظ');
      showToast(message);
    } catch (err) {
      console.error('[Qalam NotesDrawer] Failed to save note:', err);
      setError(
        err instanceof Error
          ? err.message
          : 'Unexpected error while saving note · حدث خطأ غير متوقع أثناء الحفظ.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async (noteId: string) => {
    setDeletingId(noteId);
    setError(null);
    try {
      const result = await onDeleteNote(noteId);
      if (result && !result.ok) {
        setError(
          result.error || 'Failed to delete note from cloud · تعذر حذف الملاحظة.'
        );
        return;
      }

      const remainingNotes = sortedNotes.filter((n) => n.id !== noteId);
      if (editingId === noteId) {
        setEditingId(null);
        setTitle('');
        setBody('');
      }

      if (remainingNotes.length > 0) {
        setSelectedNoteId(remainingNotes[0].id);
        setPaneMode('read');
      } else {
        setSelectedNoteId(null);
        setPaneMode('compose');
        setTitle('');
        setBody('');
        setAttachedContext(activeContext ?? undefined);
      }
      setMobileView('list');
      showToast('Note deleted · تم حذف الملاحظة');
    } catch (err) {
      console.error('[Qalam NotesDrawer] Failed to delete note:', err);
      setError(err instanceof Error ? err.message : 'Failed to delete note.');
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const handleSheetTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    if (e.touches.length !== 1) return;
    if ((e.target as HTMLElement | null)?.closest('button, input, textarea, a')) return;
    dragStartYRef.current = e.touches[0].clientY;
    dragStartTimeRef.current = Date.now();
  };

  const handleSheetTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (dragStartYRef.current === null || e.touches.length !== 1) return;
    const delta = e.touches[0].clientY - dragStartYRef.current;
    if (delta > 6) {
      setIsDraggingSheet(true);
      setDragOffsetY(Math.min(delta, 420));
    } else if (isDraggingSheet) {
      setDragOffsetY(0);
    }
  };

  const handleSheetTouchEnd = () => {
    if (dragStartYRef.current === null) return;
    const elapsed = Math.max(1, Date.now() - dragStartTimeRef.current);
    const velocity = dragOffsetY / elapsed;
    const shouldClose = dragOffsetY > 90 || (dragOffsetY > 40 && velocity > 0.45);
    dragStartYRef.current = null;
    setIsDraggingSheet(false);
    setDragOffsetY(0);
    if (shouldClose) {
      onClose();
    }
  };

  const handleMobileBackToList = () => {
    setError(null);
    setConfirmDeleteId(null);
    setEditingId(null);
    if (sortedNotes.length > 0) {
      setPaneMode('read');
    }
    setMobileView('list');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-[#182111]/55 backdrop-blur-[2px] p-3 pt-10 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notes-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        style={
          dragOffsetY > 0 || isDraggingSheet
            ? {
                transform: `translateY(${dragOffsetY}px)`,
                transition: isDraggingSheet ? 'none' : 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }
            : undefined
        }
        className="flex h-[min(84dvh,680px)] md:h-[min(86dvh,780px)] w-full max-w-5xl flex-col overflow-hidden rounded-3xl md:rounded-2xl border border-[#2D3B22]/25 bg-[#FAFBF8] shadow-2xl transition-transform duration-200"
      >
        {/* Mobile Swipe-Down Handle */}
        <div
          onTouchStart={handleSheetTouchStart}
          onTouchMove={handleSheetTouchMove}
          onTouchEnd={handleSheetTouchEnd}
          onTouchCancel={handleSheetTouchEnd}
          className="md:hidden flex flex-col items-center justify-center bg-[#24301B] pt-2.5 pb-1 cursor-grab active:cursor-grabbing touch-none shrink-0"
          aria-hidden="true"
        >
          <span className="h-1.5 w-11 rounded-full bg-[#DCE5D3]/50" />
        </div>

        {/* Top Olive Bar */}
        <header
          onTouchStart={handleSheetTouchStart}
          onTouchMove={handleSheetTouchMove}
          onTouchEnd={handleSheetTouchEnd}
          onTouchCancel={handleSheetTouchEnd}
          className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#24301B] via-[#2D3B22] to-[#3B4D2B] px-4 sm:px-6 py-3 md:py-3.5 text-[#FAFBF8] shrink-0 touch-pan-x"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#16200F]/80 border border-[#FACC15]/30 text-[#FACC15]">
              <NotebookPen className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <h2
                  id="notes-drawer-title"
                  dir="rtl"
                  lang="ar"
                  className="font-arabic-cairo text-xl font-bold text-[#FACC15] leading-none"
                >
                  ملاحظاتي
                </h2>
                <span className="font-display text-base font-semibold text-white">
                  My Notes
                </span>
                <span className="font-mono text-xs font-semibold text-[#FEF08A] tabular-nums">
                  ({notes.length})
                </span>
              </div>
              <p className="text-xs text-[#DCE5D3] mt-0.5 leading-snug">
                Personal Arabic study notes synced across lessons &amp; flashcards
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleStartNewNote}
              className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#FACC15] px-3.5 py-2 text-xs font-bold text-[#1F2718] hover:bg-[#FEF08A] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation shadow-xs"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-arabic-cairo">ملاحظة جديدة</span>
              <span>· New</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close My Notes"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#DCE5D3] hover:bg-white/10 hover:text-white transition-colors cursor-pointer touch-manipulation"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        {/* Master-Detail Split Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-[minmax(280px,340px)_1fr]">
          {/* LEFT PANE: Persistent List on Desktop, Smooth Mobile List View */}
          <aside
            aria-label="Saved study notes list"
            className={`min-h-0 flex-col border-b md:border-b-0 md:border-r border-[#DCE5D3] bg-[#F4F7EF] ${
              mobileView === 'list' ? 'flex max-md:animate-card-prev' : 'hidden md:flex'
            }`}
          >
            {/* List Controls */}
            <div className="p-3.5 space-y-2.5 border-b border-[#DCE5D3] bg-white shrink-0">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7861]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    dir="auto"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث في ملاحظاتك... Search notes"
                    className="w-full rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] pl-9 pr-3 py-2 text-sm sm:text-xs text-[#1F2718] placeholder:text-[#6B7861] focus:border-[#2D3B22] focus:bg-white focus:outline-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleStartNewNote}
                  aria-label="Create new note"
                  className="sm:hidden inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#2D3B22] px-3 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">جديدة · New</span>
                </button>
              </div>

              {activeContext && contextMatchCount > 0 && (
                <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-[#DCE5D3] bg-[#F4F7EF] p-0.5 w-full">
                  <button
                    type="button"
                    onClick={() => setFilterScope('all')}
                    className={`flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      filterScope === 'all'
                        ? 'bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                        : 'text-[#5A6552] hover:text-[#1F2718]'
                    }`}
                  >
                    كل الملاحظات · All ({notes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterScope('context')}
                    className={`flex-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      filterScope === 'context'
                        ? 'bg-[#2D3B22] text-[#FACC15] shadow-2xs'
                        : 'text-[#5A6552] hover:text-[#1F2718]'
                    }`}
                  >
                    هذا السياق · Context ({contextMatchCount})
                  </button>
                </div>
              )}
            </div>

            {/* Scrollable Inbox-Style Note Rows */}
            <div className="flex-1 overflow-y-auto overscroll-contain">
              {notes.length === 0 ? (
                <div className="px-5 py-10 text-center space-y-2">
                  <p
                    dir="rtl"
                    lang="ar"
                    className="font-arabic-cairo text-lg font-bold text-[#2D3B22]"
                  >
                    لا توجد ملاحظات بعد
                  </p>
                  <p className="text-xs text-[#5A6552] leading-relaxed">
                    Create your first study note in the editor to keep grammar notes and word insights handy.
                  </p>
                </div>
              ) : filteredNotes.length === 0 ? (
                <div className="px-5 py-10 text-center text-xs text-[#5A6552]">
                  No notes match &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <ul className="divide-y divide-[#E3EAD9]" role="listbox" aria-label="Study notes">
                  {filteredNotes.map((note) => {
                    const isActive =
                      paneMode === 'read' && selectedNote?.id === note.id
                        ? true
                        : paneMode === 'compose' && editingId === note.id;
                    const displayTitle = getNoteDisplayTitle(note);
                    const snippet = getNoteBodySnippet(note);

                    return (
                      <li key={note.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onClick={() => handleSelectNote(note)}
                          className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#2D3B22] ${
                            isActive
                              ? 'bg-[#FEF9C3]/45 ring-1 ring-inset ring-[#D4A338]/75'
                              : 'bg-transparent hover:bg-white/80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              dir="auto"
                              className={`text-sm leading-snug truncate ${
                                isActive
                                  ? 'font-bold text-[#1F2718]'
                                  : displayTitle.isFallback
                                    ? 'font-medium text-[#2D3B22]'
                                    : 'font-semibold text-[#1F2718]'
                              }`}
                            >
                              {displayTitle.text}
                            </span>
                            {isActive && (
                              <span className="mt-0.5 shrink-0 rounded bg-[#2D3B22] px-1.5 py-0.5 text-[10px] font-bold text-[#FACC15]">
                                Open
                              </span>
                            )}
                          </div>

                          {!displayTitle.isFallback && snippet && (
                            <p
                              dir="auto"
                              className="mt-1 text-xs text-[#5A6552] truncate"
                            >
                              {snippet}
                            </p>
                          )}

                          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#6B7861] min-w-0">
                            <time
                              dateTime={new Date(note.updatedAt).toISOString()}
                              className="font-mono tabular-nums whitespace-nowrap shrink-0"
                            >
                              {formatNoteListDateTime(note.updatedAt)}
                            </time>
                            {note.context?.label && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span dir="auto" className="truncate font-medium text-[#3B4D2B]">
                                  {note.context.label}
                                </span>
                              </>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </aside>

          {/* RIGHT PANE: Full Reader or Create/Edit Workspace */}
          <main
            aria-label="Note details and editor"
            className={`min-h-0 flex-col bg-[#FAFBF8] ${
              mobileView === 'detail' ? 'flex max-md:animate-card-next' : 'hidden md:flex'
            }`}
          >
            {/* Status Banners */}
            {(successMessage || error) && (
              <div className="px-4 sm:px-6 pt-3 space-y-2 shrink-0">
                {successMessage && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="flex items-center gap-2 rounded-xl border border-[#C6D9B7] bg-[#EEF5E8] px-3.5 py-2 text-xs font-semibold text-[#244316]"
                  >
                    <Check className="h-4 w-4 shrink-0 text-[#3E7A25]" aria-hidden="true" />
                    <span>{successMessage}</span>
                  </div>
                )}
                {error && (
                  <div
                    role="alert"
                    className="flex items-start justify-between gap-2 rounded-xl border border-orange-300 bg-[#FEF2E8] px-3.5 py-2 text-xs font-medium text-[#9A3412]"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#C2410C]"
                        aria-hidden="true"
                      />
                      <span dir="auto" className="leading-relaxed">{error}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setError(null)}
                      aria-label="Dismiss error"
                      className="rounded-md p-0.5 text-[#9A3412] hover:bg-orange-200/50 cursor-pointer shrink-0"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            )}

            {paneMode === 'compose' ? (
              /* COMPOSE / EDIT MODE */
              <form
                onSubmit={handleSubmit}
                className="flex-1 min-h-0 flex flex-col"
              >
                {/* Pane Action Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE5D3] bg-white px-4 sm:px-6 py-3 shrink-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setEditingId(null);
                        setMobileView('list');
                        if (sortedNotes.length > 0) setPaneMode('read');
                      }}
                      className="md:hidden inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-1.5 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">الملاحظات · Notes</span>
                    </button>

                    <span className="text-sm font-bold text-[#1F2718] leading-snug">
                      {editingId
                        ? 'تعديل الملاحظة · Edit Note'
                        : 'ملاحظة جديدة · New Study Note'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(editingId || sortedNotes.length > 0) && (
                      <button
                        type="button"
                        onClick={handleCancelCompose}
                        className="min-h-[40px] sm:min-h-[36px] rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                      >
                        إلغاء · Cancel
                      </button>
                    )}

                    <button
                      type="submit"
                      disabled={isSaving}
                      className="inline-flex min-h-[40px] sm:min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2D3B22] px-4 py-1.5 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] disabled:opacity-60 disabled:cursor-not-allowed shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                    >
                      {isSaving ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>حفظ... · Saving</span>
                        </>
                      ) : editingId ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="font-arabic-cairo">حفظ التعديل · Save</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="font-arabic-cairo">حفظ · Save</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Editor Body */}
                <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4 flex flex-col">
                  {/* Context Tag Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {attachedContext ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE5D3] bg-[#EEF2E9] px-2.5 py-1 text-[11px] font-semibold text-[#2D3B22] max-w-full">
                        {attachedContext.type === 'lesson' ? (
                          <BookOpen className="h-3 w-3 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                        ) : (
                          <Layers className="h-3 w-3 shrink-0 text-[#9A6F14]" aria-hidden="true" />
                        )}
                        <span dir="auto" className="truncate max-w-[280px]">
                          {attachedContext.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => setAttachedContext(undefined)}
                          title="Remove context tag"
                          aria-label="Remove context tag"
                          className="ml-0.5 rounded p-0.5 text-[#5A6552] hover:bg-[#DCE5D3] hover:text-[#1F2718] cursor-pointer"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-[#5A6552]">
                        <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>General note (no tag)</span>
                        {activeContext && (
                          <button
                            type="button"
                            onClick={() => setAttachedContext(activeContext)}
                            className="font-semibold text-[#2D3B22] hover:underline cursor-pointer"
                          >
                            + ربط السياق · Attach
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label htmlFor="study-note-title" className="sr-only">
                      Note Title (Optional)
                    </label>
                    <input
                      id="study-note-title"
                      type="text"
                      dir="auto"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="عنوان الملاحظة (اختياري) · Note title (optional)"
                      className="w-full rounded-xl border border-[#DCE5D3] bg-white px-4 py-2.5 text-base font-semibold text-[#1F2718] placeholder:font-normal placeholder:text-[#6B7861] focus:border-[#2D3B22] focus:outline-none focus:ring-2 focus:ring-[#2D3B22]/15"
                    />
                  </div>

                  <div className="flex-1 flex flex-col min-h-[220px]">
                    <label htmlFor="study-note-body" className="sr-only">
                      Study Note Content
                    </label>
                    <textarea
                      id="study-note-body"
                      dir="auto"
                      value={body}
                      onChange={(e) => {
                        setBody(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="اكتب ملاحظاتك، القواعد النحوية، أو معاني الكلمات هنا... Write your study note here..."
                      className="flex-1 min-h-[220px] w-full resize-y rounded-xl border border-[#DCE5D3] bg-white px-4 py-3 text-base sm:text-[15px] leading-relaxed text-[#1F2718] placeholder:text-[#6B7861] focus:border-[#D4A338] focus:outline-none focus:ring-2 focus:ring-[#D4A338]/20"
                    />
                  </div>
                </div>
              </form>
            ) : selectedNote ? (
              /* READER MODE */
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Reader Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE5D3] bg-white px-4 sm:px-6 py-3 shrink-0">
                  <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => setMobileView('list')}
                      className="md:hidden inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-3 py-1.5 text-xs font-semibold text-[#2D3B22] hover:bg-[#EEF2E9] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">كل الملاحظات · All</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleStartNewNote}
                      className="md:hidden inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#2D3B22] px-3 py-1.5 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="font-arabic-cairo">جديدة · New</span>
                    </button>

                    <span className="hidden md:inline-flex items-center gap-1.5 text-xs text-[#5A6552] font-mono tabular-nums">
                      <Clock className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                      <span>{formatNoteFullDateTime(selectedNote.updatedAt)}</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleStartEdit(selectedNote)}
                      className="inline-flex min-h-[40px] sm:min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#2D3B22] hover:border-[#2D3B22] hover:bg-[#EEF2E9]/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                    >
                      <Pencil className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                      <span className="font-arabic-cairo">تعديل</span>
                      <span>· Edit</span>
                    </button>

                    {confirmDeleteId === selectedNote.id ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === selectedNote.id}
                          onClick={() => void handleConfirmDelete(selectedNote.id)}
                          className="min-h-[40px] sm:min-h-[36px] rounded-xl bg-[#C2410C] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#9A3412] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                        >
                          {deletingId === selectedNote.id ? 'حذف... · Deleting' : 'تأكيد الحذف · Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[40px] sm:min-h-[36px] rounded-xl border border-[#DCE5D3] bg-white px-3 py-1.5 text-xs font-semibold text-[#5A6552] hover:bg-[#EEF2E9] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                        >
                          إلغاء · Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedNote.id)}
                        className="inline-flex min-h-[40px] sm:min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#6B7861] hover:border-orange-300 hover:bg-[#FEF2E8] hover:text-[#C2410C] transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="font-arabic-cairo">حذف · Delete</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Full Reading Canvas */}
                <article className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-8 space-y-5">
                  <header className="space-y-2.5 border-b border-[#E3EAD9] pb-4">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A6552]">
                      {selectedNote.context?.label && (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#2D3B22]">
                          {selectedNote.context.type === 'lesson' ? (
                            <BookOpen className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                          ) : (
                            <Layers className="h-3.5 w-3.5 text-[#9A6F14]" aria-hidden="true" />
                          )}
                          <span dir="auto">{selectedNote.context.label}</span>
                        </span>
                      )}
                      {selectedNote.context?.label && (
                        <span className="md:hidden" aria-hidden="true">
                          ·
                        </span>
                      )}
                      <span className="md:hidden font-mono tabular-nums">
                        {formatNoteFullDateTime(selectedNote.updatedAt)}
                      </span>
                    </div>

                    <h3
                      dir="auto"
                      className="font-display text-xl sm:text-2xl font-bold text-[#1F2718] leading-snug"
                    >
                      {selectedNote.title?.trim() || 'ملاحظة دراسية · Study Note'}
                    </h3>

                    {selectedNote.createdAt !== selectedNote.updatedAt && (
                      <p className="text-[11px] text-[#6B7861] font-mono tabular-nums">
                        Created {formatNoteFullDateTime(selectedNote.createdAt)} · Last edited{' '}
                        {formatNoteFullDateTime(selectedNote.updatedAt)}
                      </p>
                    )}
                  </header>

                  <div
                    dir="auto"
                    className="whitespace-pre-wrap text-base leading-[1.8] text-[#242E1B] max-w-prose"
                  >
                    {selectedNote.body}
                  </div>
                </article>
              </div>
            ) : (
              /* EMPTY RIGHT PANE FALLBACK */
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EEF2E9] text-[#2D3B22]">
                  <NotebookPen className="h-7 w-7" aria-hidden="true" />
                </div>
                <div className="space-y-1.5 max-w-sm">
                  <p dir="rtl" lang="ar" className="font-arabic-cairo text-lg font-bold text-[#2D3B22]">
                    اختر ملاحظة لقراءتها أو اكتب ملاحظة جديدة
                  </p>
                  <p className="text-xs text-[#5A6552]">
                    Select any note from the list on the left or start a fresh note.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleStartNewNote}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] hover:bg-[#3B4D2B] transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span className="font-arabic-cairo">ملاحظة جديدة</span>
                  <span>· New Note</span>
                </button>
              </div>
            )}
          </main>
        </div>

        {/* One-Handed Mobile Bottom Action Bar */}
        <footer className="md:hidden flex items-center justify-between gap-2.5 border-t border-[#DCE5D3] bg-white/95 backdrop-blur-xs px-3.5 py-2.5 shrink-0">
          {mobileView === 'detail' ? (
            <button
              type="button"
              onClick={handleMobileBackToList}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#DCE5D3] bg-[#F4F7EF] px-4 py-2 text-xs font-bold text-[#2D3B22] active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer touch-manipulation"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-arabic-cairo">القائمة · List</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartNewNote}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#2D3B22] px-4 py-2 text-xs font-bold text-[#FACC15] active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer touch-manipulation shadow-xs"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="font-arabic-cairo">ملاحظة جديدة · New</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close My Notes"
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE5D3] bg-[#FAFBF8] px-4 py-2 text-xs font-bold text-[#5A6552] hover:bg-[#EEF2E9] hover:text-[#1F2718] active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
          >
            <X className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="font-arabic-cairo">إغلاق · Close</span>
          </button>
        </footer>
      </section>
    </div>
  );
}
