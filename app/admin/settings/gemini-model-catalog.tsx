'use client';

import { useRef, useState } from 'react';
import { ConfirmationDialog } from '@/app/components/ConfirmationDialog';
import { GEMINI_MODEL_ID_MAX_LENGTH, GEMINI_MODEL_LABEL_MAX_LENGTH, type GeminiCatalog } from '@/lib/gemini-models';

export type ModelEdit = { action: 'add' | 'rename' | 'remove'; id: string; label: string };

export function GeminiModelCatalog({ catalog, disabled, pending, onUpdate }: {
  catalog: GeminiCatalog;
  disabled: boolean;
  pending: boolean;
  onUpdate: (edit: ModelEdit) => Promise<void>;
}) {
  const [edit, setEdit] = useState<ModelEdit>();
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const adding = edit?.action === 'add';
  const removing = edit?.action === 'remove';
  const actionLabel = adding ? 'Add model' : removing ? 'Remove model' : 'Save name';

  function open(change: ModelEdit) {
    setError('');
    setEdit(change);
  }

  async function save() {
    if (!edit || disabled) return;
    setError('');
    try {
      await onUpdate(edit);
      setEdit(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Couldn’t update the model list.');
    }
  }

  return <section className="workspace-page-section" aria-labelledby="gemini-model-catalog">
    <div className="workspace-heading-row">
      <h3 id="gemini-model-catalog" ref={heading} tabIndex={-1}>Gemini models</h3>
      <button type="button" className="workspace-button" aria-haspopup="dialog" disabled={disabled}
        onClick={() => open({ action: 'add', id: '', label: '' })}>Add model</button>
    </div>
    <div className="workspace-table gemini-model-catalog" role="region" aria-label="Gemini models" tabIndex={0}>
      <table>
        <thead><tr><th scope="col">Model</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody>{catalog.models.map(model => <tr key={model.id}>
          <th scope="row">
            {model.label}
            {model.label !== model.id && <div className="workspace-muted">{model.id}</div>}
            {model.id === catalog.model && <div className="workspace-muted">Platform default</div>}
          </th>
          <td><div className="workspace-actions">
            <button type="button" className="workspace-button" aria-label={`Rename ${model.label}`} aria-haspopup="dialog" disabled={disabled}
              onClick={() => open({ action: 'rename', ...model })}>Rename</button>
            <button type="button" className="workspace-button" aria-label={`Remove ${model.label}`} aria-haspopup="dialog"
              disabled={disabled || model.id === catalog.model}
              onClick={() => open({ action: 'remove', ...model })}>Remove</button>
          </div></td>
        </tr>)}</tbody>
      </table>
    </div>
    {edit && <ConfirmationDialog title={adding ? 'Add Gemini model' : removing ? `Remove ${edit.label}?` : `Rename ${edit.label}`}
      description={adding ? 'Enter the model ID from Gemini.' : removing
        ? 'Workspaces and chats using this model will inherit their default.'
        : 'Choose the name shown in model pickers.'}
      confirmLabel={actionLabel} confirmTone={removing ? 'danger' : 'primary'} pending={pending}
      pendingLabel={adding ? 'Adding…' : removing ? 'Removing…' : 'Saving…'} error={error}
      confirmDisabled={disabled || (adding && !edit.id.trim()) || (edit.action === 'rename' && !edit.label.trim())
        || (removing && edit.id === catalog.model)}
      fallbackFocus={heading} onCancel={() => setEdit(undefined)} onConfirm={save}>
      {adding && <label className="desk-model-picker">Model ID
        <input value={edit.id} maxLength={GEMINI_MODEL_ID_MAX_LENGTH} spellCheck={false} disabled={pending}
          onChange={event => setEdit({ ...edit, id: event.target.value })} />
      </label>}
      {!removing && <label className="desk-model-picker">{adding ? 'Display name (optional)' : 'Display name'}
        <input value={edit.label} maxLength={GEMINI_MODEL_LABEL_MAX_LENGTH} disabled={pending}
          onChange={event => setEdit({ ...edit, label: event.target.value })} />
      </label>}
    </ConfirmationDialog>}
  </section>;
}
