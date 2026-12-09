import { useId } from 'react';
import { MODELS, type ModelId } from '@/app/chat/constants';

export function ModelPicker({ label, value, onChange, inherited, disabled }: {
  label: string;
  value: ModelId | '';
  onChange: (value: ModelId | '') => void;
  inherited?: string;
  disabled?: boolean;
}) {
  const id = useId();

  return (
    <div className="desk-model-picker">
      <label htmlFor={id}>{label}</label>
      <span className="desk-model-select">
        <select id={id} value={value} disabled={disabled}
          onChange={(event) => onChange(event.target.value as ModelId | '')}>
          {inherited && <option value="">{inherited}</option>}
          {MODELS.map((model) => <option key={model} value={model}>{model}</option>)}
        </select>
      </span>
    </div>
  );
}
