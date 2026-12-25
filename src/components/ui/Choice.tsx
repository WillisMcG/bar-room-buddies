interface ChoiceProps<T extends string> {
  label: string;
  options: { value: T; label: string; hint?: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** Pick one of a few options, all visible. */
export default function Choice<T extends string>({ label, options, value, onChange }: ChoiceProps<T>) {
  const columns = options.length === 3 && !options[0].hint ? 'grid-cols-3' : 'grid-cols-2';
  return (
    <fieldset>
      <legend className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{label}</legend>
      <div className={`grid ${columns} gap-2`}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={`rounded-lg border p-3 ${option.hint ? 'text-left' : 'text-center'} ${
              value === option.value ? 'border-green-600 ring-1 ring-green-600' : 'border-gray-300 dark:border-gray-600'
            }`}
          >
            <span className="block text-sm font-medium text-gray-900 dark:text-white">{option.label}</span>
            {option.hint && <span className="block text-xs text-gray-500">{option.hint}</span>}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
