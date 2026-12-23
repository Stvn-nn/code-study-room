import { useId } from 'react';
import Icon from '../Icon.jsx';
import { useModal } from './useModal.js';

/**
 * The host's settings over the dimmed room. Everything inside applies as it is chosen, so there is
 * nothing to save or cancel. The children are mounted only while it is open.
 */
export default function RoomSettings({ open, live, error = null, onClose, children }) {
  const titleId = useId();
  const dialog = useModal(open, onClose);
  return (
    <dialog {...dialog} className="csr-dialog csr-dialog-settings" aria-labelledby={titleId}>
      {open && (
        <>
          <div className="csr-dialog-head">
            <Icon name="sliders" />
            <h2 id={titleId}>Room settings</h2>
            <button type="button" className="csr-btn csr-btn-icon" aria-label="Close" onClick={onClose}>
              <Icon name="close" />
            </button>
          </div>
          <div className="csr-dialog-body">
            <div className="flex min-w-0 flex-col gap-4">{children}</div>
          </div>
          {/* Outside the scrolling body, so a message is seen wherever the host has scrolled to. */}
          {error && (
            <div className="csr-dialog-note">
              <p role="alert" className="csr-notice">{error.message}</p>
            </div>
          )}
          <div className="csr-dialog-foot">
            <p className="flex items-center gap-2 text-ink-muted">
              <span className={`csr-dot ${live ? 'csr-dot-active' : 'csr-dot-stale'}`} aria-hidden="true" />
              <span>{live ? 'Changes sync live' : 'Waiting for the connection'}</span>
            </p>
            <button type="button" className="csr-btn csr-btn-primary" onClick={onClose}>Done</button>
          </div>
        </>
      )}
    </dialog>
  );
}
