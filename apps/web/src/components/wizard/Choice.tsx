import type { ReactNode, Ref } from 'react';
import { CheckIcon } from '../icons/Icons';
import './Choice.css';

/**
 * The wizard's selection controls. Each wraps a real (visually hidden) radio or checkbox,
 * so the browser gives the semantics and the keys: Tab between groups, arrows inside a
 * radio group, Space to toggle. Selected is shown by fill AND a check mark, not color alone.
 */

type ChoiceCardProps = {
  type: 'radio' | 'checkbox';
  /** radio: the group's shared name. */
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  icon: ReactNode;
  label: string;
  /** 'tile': an icon over the label (grids); 'row': one line (lists). */
  variant?: 'tile' | 'row';
  describedBy?: string;
  inputRef?: Ref<HTMLInputElement>;
};

export function ChoiceCard({
  type,
  name,
  value,
  checked,
  onChange,
  icon,
  label,
  variant = 'tile',
  describedBy,
  inputRef,
}: ChoiceCardProps) {
  return (
    <label className={`choice-card choice-card-${variant}${checked ? ' is-selected' : ''}`}>
      <input
        ref={inputRef}
        className="choice-input"
        type={type}
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        aria-describedby={describedBy}
      />
      <span className="choice-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="choice-label">{label}</span>
      <span className="choice-mark" aria-hidden="true">
        {checked && <CheckIcon size={16} />}
      </span>
    </label>
  );
}

type ChipProps = {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  label: string;
};

/** A multi-select chip (a checkbox). */
export function Chip({ name, value, checked, onChange, label }: ChipProps) {
  return (
    <label className={`choice-chip${checked ? ' is-selected' : ''}`}>
      <input
        className="choice-input"
        type="checkbox"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
      />
      {checked && <CheckIcon size={14} />}
      <span>{label}</span>
    </label>
  );
}
