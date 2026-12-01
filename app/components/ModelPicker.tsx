import { useId } from 'react';
import { MODELS, type ModelId } from '@/app/chat/constants';

export function ModelPicker({ label, value, onChange, inherited, description, disabled }: {
  label: string;
  value: ModelId | '';
  onChange: (value: ModelId | '') => void;
  inherited?: string;
  description?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const descriptionId = description ? `${id}-description` : undefined;

  return (
    <div className="desk-model-picker">
      <label htmlFor={id}>{label}</label>
      <select id={id} aria-describedby={descriptionId} value={value} disabled={disabled}
        onChange={(event) => onChange(event.target.value as ModelId | '')}>
        {inherited && <option value="">{inherited}</option>}
        {MODELS.map((model) => <option key={model} value={model}>{model}</option>)}
      </select>
      {description && <small id={descriptionId} className="desk-model-picker-description">{description}</small>}
    </div>
  );
}
