import { MODELS, type ModelId } from '@/app/chat/constants';

export function ModelPicker({ label, value, onChange, inherited, disabled }: {
  label: string;
  value: ModelId | '';
  onChange: (value: ModelId | '') => void;
  inherited?: string;
  disabled?: boolean;
}) {
  return (
    <label className="desk-model-picker">
      {label}
      <select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value as ModelId | '')}>
        {inherited && <option value="">{inherited}</option>}
        {MODELS.map((model) => <option key={model} value={model}>{model}</option>)}
      </select>
    </label>
  );
}
