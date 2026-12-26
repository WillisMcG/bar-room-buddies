import { Minus, Plus } from 'lucide-react';

interface StepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}

/** A number with buttons for one less and one more. */
export default function Stepper({ label, value, min, max, onChange, disabled = false }: StepperProps) {
  const button = (change: number, Icon: typeof Plus, name: string) => (
    <button
      type="button"
      aria-label={name}
      disabled={disabled || value + change < min || value + change > max}
      onClick={() => onChange(value + change)}
      className="flex h-11 w-11 items-center justify-center rounded-lg border border-gray-300 text-gray-900 disabled:opacity-40 dark:border-gray-600 dark:text-white"
    >
      <Icon className="h-5 w-5" />
    </button>
  );
  return (
    <div role="group" aria-label={label} className="flex items-center justify-between gap-3">
      <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
      <div className="flex items-center gap-2">
        {button(-1, Minus, 'One less')}
        <output data-testid="stepper-value" className="w-10 text-center text-2xl font-bold tabular-nums text-gray-900 dark:text-white">{value}</output>
        {button(1, Plus, 'One more')}
      </div>
    </div>
  );
}
