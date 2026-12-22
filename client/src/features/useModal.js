import { useEffect, useRef } from 'react';

/**
 * Drive a native <dialog> from an `open` prop. showModal gives the focus trap and Escape.
 * Focus returns to whatever opened it. Returns the props to spread on the dialog.
 */
export function useModal(open, onClose) {
  const ref = useRef(null);
  const closing = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return undefined;
    const opener = document.activeElement;
    if (!dialog.open) dialog.showModal();
    return () => {
      closing.current = true;
      if (dialog.open) dialog.close();
      closing.current = false;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);

  return {
    ref,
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
