import { useId } from 'react';
import type { GeminiModel, ModelId } from '@/lib/gemini-models';

export function ModelPicker({ label, models, value, onChange, inherited, disabled }: {
  label: string;
  models: readonly GeminiModel[];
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
          onChange={(event) => onChange(event.target.value)}>
          {inherited && <option value="">{inherited}</option>}
          {models.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </span>
    </div>
  );
}
