import { useId } from 'react';
import type { SelectHTMLAttributes } from 'react';

interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'children' | 'value' | 'defaultValue' | 'multiple'> {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
}

export function Select({ label, id, className = '', value, options, ...props }: SelectProps) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  return (
    <div className={`field ${className}`.trim()}>
      <label className="field__label" htmlFor={selectId}>{label}</label>
      <div className="field__select">
        <select className="field__input field__input--select" id={selectId} value={value} {...props}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        {/* Переносим длинный текст; управление и доступное значение остаются у нативного select. */}
        <span className="field__select-value" aria-hidden="true">{options.find((option) => option.value === value)?.label}</span>
      </div>
    </div>
  );
}
