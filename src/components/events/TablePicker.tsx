import Section from '@/components/ui/Section';
import type { TableStatus } from '@/lib/venues/events';

/** All tables, or the first free one for an event that keeps a single table. */
export const defaultTables = (tables: TableStatus[], single = false) =>
  single ? tables.filter((t) => !t.in_use).slice(0, 1).map((t) => t.id) : tables.map((t) => t.id);

interface TablePickerProps {
  tables: TableStatus[];
  value: string[];
  onChange: (ids: string[]) => void;
  /** An open table keeps one table, which must be free. */
  single?: boolean;
}

/** Which of the venue's tables an event may use. Shows nothing when the venue has none. */
export default function TablePicker({ tables, value, onChange, single = false }: TablePickerProps) {
  if (tables.length === 0) return null;
  return (
    <Section title={single ? 'Table' : 'Tables to use'}>
      <div className="grid grid-cols-2 gap-2">
        {tables.map((t) => {
          const on = value.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              disabled={single && t.in_use && !on}
              onClick={() => onChange(on ? value.filter((id) => id !== t.id) : single ? [t.id] : [...value, t.id])}
              className={`rounded-lg border p-3 text-left disabled:opacity-50 ${
                on ? 'border-green-600 ring-1 ring-green-600' : 'border-gray-300 dark:border-gray-600'
              }`}
            >
              <span className="block truncate text-sm font-medium text-gray-900 dark:text-white">{t.name}</span>
              <span className="block text-xs text-gray-500">{t.in_use ? 'In use now' : 'Free'}</span>
            </button>
          );
        })}
      </div>
      {!single && (
        <p className="mt-2 text-xs text-gray-500">
          {value.length === 0 ? 'No tables picked, so games are not put on tables.' : 'Games go on these tables as they become free.'}
        </p>
      )}
    </Section>
  );
}
