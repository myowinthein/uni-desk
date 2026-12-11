import { useId } from 'react';
import { geminiModels, type ModelId } from '@/lib/gemini-models';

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
          onChange={(event) => onChange(event.target.value)}>
          {inherited && <option value="">{inherited}</option>}
          {geminiModels.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
        </select>
      </span>
    </div>
  );
}
