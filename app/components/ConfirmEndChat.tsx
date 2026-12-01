'use client';

import { useEffect, useId, useRef } from 'react';

export function ConfirmEndChat({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);
  return (
    <dialog ref={dialog} className="workspace-dialog" onClose={onCancel} aria-labelledby={id}>
      <h2 id={id}>Finish this conversation?</h2>
      <p>You can still read the conversation until the session expires.</p>
      <div className="workspace-actions">
        <button type="button" className="workspace-button" autoFocus onClick={onCancel}>Keep chatting</button>
        <button type="button" className="desk-primary" onClick={onConfirm}>End chat</button>
      </div>
    </dialog>
  );
}
