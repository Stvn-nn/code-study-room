import { useId, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { useModal } from './useModal.js';

const QUIET = 4;

/** One path for the dark modules, with horizontal runs merged. */
function qrShape(text) {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const { size } = modules;
  let path = '';
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      if (!modules.get(row, column)) continue;
      let end = column + 1;
      while (end < size && modules.get(row, end)) end += 1;
      path += `M${column + QUIET} ${row + QUIET}h${end - column}v1H${column + QUIET}z`;
      column = end;
    }
  }
  return { path, side: size + QUIET * 2 };
}

function JoinCard({ joinUrl, code, codeExpiresAt, loopbackOnly, onRotate, onClose, titleId }) {
  const linkId = useId();
  const link = useRef(null);
  const [copy, setCopy] = useState({ url: null, result: null });
  const shape = useMemo(() => {
    try { return qrShape(joinUrl); } catch { return null; }
  }, [joinUrl]);
  const copied = copy.url === joinUrl ? copy.result : null;

  const copyLink = async () => {
    try {
      // Absent on plain-HTTP addresses other than this computer.
      await navigator.clipboard.writeText(joinUrl);
      setCopy({ url: joinUrl, result: 'copied' });
    } catch {
      link.current.focus();
      link.current.select();
      setCopy({ url: joinUrl, result: 'manual' });
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={titleId} className="type-section">Join this room</h2>
        <button type="button" className="csr-btn csr-btn-quiet" onClick={onClose}>Close</button>
      </div>

      {loopbackOnly && (
        <p className="csr-notice">
          This address only works on this computer. A phone or another computer cannot open it.
        </p>
      )}

      {shape ? (
        <svg
          className="csr-qr" role="img" aria-label={`QR code for ${joinUrl}`}
          viewBox={`0 0 ${shape.side} ${shape.side}`} shapeRendering="crispEdges"
        >
          <path d={shape.path} fill="currentColor" />
        </svg>
      ) : <p className="csr-notice">The QR code could not be drawn. Use the link or the room code.</p>}

      <p className="text-center">
        <span className="block type-caption text-ink-muted">Room code</span>
        <span className="csr-code">{code}</span>
        {codeExpiresAt ? (
          <span className="block type-caption text-ink-muted">
            Works until {new Date(codeExpiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </span>
        ) : null}
      </p>

      <div className="flex min-w-0 flex-col gap-2">
        <label className="csr-label" htmlFor={linkId}>Join link</label>
        <input
          id={linkId} ref={link} className="csr-field csr-field-code" readOnly value={joinUrl}
          onFocus={(event) => event.target.select()}
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className="csr-btn csr-btn-primary" onClick={copyLink}>Copy link</button>
          {onRotate && <button type="button" className="csr-btn csr-btn-secondary" onClick={onRotate}>New code</button>}
        </div>
        <p role="status" className="type-caption text-ink-muted">
          {copied === 'copied' && 'Link copied.'}
          {copied === 'manual' && 'This browser did not allow copying. The link is selected: press Ctrl+C (Command+C on a Mac), or type it in.'}
        </p>
        {onRotate && <p className="type-caption text-ink-muted">A new code replaces this one. People already here stay.</p>}
      </div>
    </div>
  );
}

export default function QrJoinModal({ open, onClose, ...room }) {
  const titleId = useId();
  const dialog = useModal(open, onClose);
  return (
    <dialog {...dialog} className="csr-dialog" aria-labelledby={titleId}>
      {open && <JoinCard {...room} onClose={onClose} titleId={titleId} />}
    </dialog>
  );
}
