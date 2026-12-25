import Choice from '@/components/ui/Choice';
import Input from '@/components/ui/Input';
import type { Format } from '@/lib/venues/events';

export interface FormatValue {
  format: Format;
  /** What is typed in the box, so it can be empty for a moment. */
  target: string;
}

/** The target as a number, null for a single game, or undefined when it is not usable. */
export function parseTarget({ format, target }: FormatValue): number | null | undefined {
  if (format === 'single') return null;
  const n = Number(target);
  if (!Number.isInteger(n) || n < 1 || n > 500 || (format === 'best_of' && n % 2 === 0)) return undefined;
  return n;
}

export default function FormatFields({ value, onChange }: { value: FormatValue; onChange: (value: FormatValue) => void }) {
  return (
    <div className="space-y-3">
      <Choice
        label="Format"
        options={[
          { value: 'single', label: 'One game' },
          { value: 'race_to', label: 'Race to' },
          { value: 'best_of', label: 'Best of' },
        ]}
        value={value.format}
        onChange={(format) => onChange({ format, target: value.target || '5' })}
      />
      {value.format !== 'single' && (
        <Input
          id="target"
          label={value.format === 'race_to' ? 'Wins needed' : 'Games at most'}
          inputMode="numeric"
          value={value.target}
          onChange={(e) => onChange({ ...value, target: e.target.value.replace(/\D/g, '').slice(0, 3) })}
          error={value.target && parseTarget(value) === undefined
            ? value.format === 'best_of' ? 'Pick an odd number' : 'Pick a number from 1 to 500' : undefined}
        />
      )}
    </div>
  );
}
