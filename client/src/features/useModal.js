import { useEffect, useRef } from 'react';

/** Can this element take focus back: still on the page, shown and enabled. */
function focusable(element) {
  if (!(element instanceof HTMLElement) || element === document.body) return false;
  if (!element.isConnected || element.matches(':disabled')) return false;
  if (element.checkVisibility) return element.checkVisibility({ visibilityProperty: true });
  for (let node = element; node; node = node.parentElement) {
    const style = window.getComputedStyle(node);
    if (node.hidden || style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

/**
 * Drive a native <dialog> from an `open` prop. showModal gives the focus trap and Escape.
 * Focus returns to whatever opened it. When that cannot take focus any more, it goes to
 * `fallbackRef`, and then to the main content. Returns the props to spread on the dialog.
 */
export function useModal(open, onClose, fallbackRef) {
  const ref = useRef(null);
  const closing = useRef(false);
  const fallback = useRef(fallbackRef);
  useEffect(() => { fallback.current = fallbackRef; });

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return undefined;
    const opener = document.activeElement;
    if (!dialog.open) dialog.showModal();
    return () => {
      closing.current = true;
      if (dialog.open) dialog.close();
      closing.current = false;
      const target = [opener, fallback.current?.current].find(focusable) ?? document.getElementById('main');
      target?.focus();
    };
  }, [open]);

  return {
    ref,
    // A click on the backdrop never closes: only Escape and the dialog's own buttons do.
    closedby: 'closerequest',
    // Escape. The owner of `open` decides, so the element and the state cannot disagree.
    onCancel: (event) => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      onClose();
    },
    // Closed by the browser itself, for example a second Escape.
    onClose: (event) => {
      if (event.target === event.currentTarget && open && !closing.current && !event.currentTarget.open) onClose();
    },
  };
}
