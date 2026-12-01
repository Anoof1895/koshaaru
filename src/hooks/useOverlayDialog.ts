import { useEffect, useRef, type RefObject } from 'react';

interface OverlayEntry {
  id: symbol;
  onClose: () => void;
}

const overlayStack: OverlayEntry[] = [];
let savedBodyOverflow: string | null = null;
let keyListenerAttached = false;

function handleGlobalKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape' || overlayStack.length === 0) return;
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopPropagation();
  top.onClose();
}

function pushOverlay(entry: OverlayEntry) {
  if (overlayStack.length === 0 && typeof document !== 'undefined') {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  overlayStack.push(entry);
  if (!keyListenerAttached && typeof window !== 'undefined') {
    window.addEventListener('keydown', handleGlobalKeyDown, true);
    keyListenerAttached = true;
  }
}

function removeOverlay(id: symbol) {
  const idx = overlayStack.findIndex((item) => item.id === id);
  if (idx >= 0) {
    overlayStack.splice(idx, 1);
  }
  if (overlayStack.length === 0) {
    if (typeof document !== 'undefined' && savedBodyOverflow !== null) {
      document.body.style.overflow = savedBodyOverflow;
      savedBodyOverflow = null;
    }
    if (keyListenerAttached && typeof window !== 'undefined') {
      window.removeEventListener('keydown', handleGlobalKeyDown, true);
      keyListenerAttached = false;
    }
  }
}

/**
 * Shared accessibility & UX hook for modals and slide-over drawers:
 * - Dismisses only the top-most open overlay on Escape
 * - Ref-counted body scroll lock (prevents double scrollbars & background scroll bleed)
 * - Moves focus into the dialog on open and restores focus on close
 */
export function useOverlayDialog(
  open: boolean,
  onClose: () => void,
  containerRef?: RefObject<HTMLElement | null>
) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    const id = Symbol('overlay');
    const previouslyFocused =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    pushOverlay({
      id,
      onClose: () => onCloseRef.current(),
    });

    const el = containerRef?.current;
    if (el && typeof document !== 'undefined' && !el.contains(document.activeElement)) {
      el.focus({ preventScroll: true });
    }

    return () => {
      removeOverlay(id);
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [open, containerRef]);
}
