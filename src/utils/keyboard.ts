/**
 * Returns true if the keyboard event originates from a text input, textarea,
 * select dropdown, or contentEditable surface where global shortcuts must not fire.
 */
export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  ) {
    return true;
  }
  if (target.isContentEditable) return true;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

/**
 * Returns true if a modifier key (Ctrl, Cmd, Alt) is held, indicating a browser
 * or OS shortcut rather than an in-app single-key shortcut.
 */
export function hasSystemModifierKey(e: KeyboardEvent): boolean {
  return e.ctrlKey || e.metaKey || e.altKey;
}

/**
 * Returns true when an accessible modal dialog is currently mounted above the page,
 * preventing background views (e.g. quiz or focus cards) from intercepting shortcuts.
 */
export function hasActiveModalDialog(): boolean {
  if (typeof document === 'undefined') return false;
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}
