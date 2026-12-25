'use client';

import Card from '@/components/ui/Card';
import AddGuest from '@/components/venues/AddGuest';
import type { Person } from '@/lib/venues/events';

interface PlayerPickerProps {
  placeId: string;
  people: Person[];
  /** Ids in the order they were picked. */
  picked: string[];
  onChange: (picked: string[]) => void;
  /** Loads the people again after a guest is added. */
  reload: () => Promise<unknown>;
}

/** Tick people in the order they play. Each one shows their number. Whoever is checked in comes first. */
export default function PlayerPicker({ placeId, people, picked, onChange, reload }: PlayerPickerProps) {
  const toggle = (id: string) => onChange(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);
  const here = people.filter((p) => p.here);
  const ordered = [...here, ...people.filter((p) => !p.here)];
  return (
    <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
      {ordered.map((p) => {
        const place = picked.indexOf(p.id) + 1;
        return (
          <button
            key={p.id}
            type="button"
            role="checkbox"
            aria-checked={place > 0}
            aria-label={p.name}
            onClick={() => toggle(p.id)}
            className="w-full flex items-center gap-3 px-4 py-3 text-left"
          >
            <span
              className={`w-6 h-6 shrink-0 rounded-full border flex items-center justify-center text-xs font-bold tabular-nums ${
                place ? 'bg-green-600 border-green-600 text-white' : 'border-gray-400 dark:border-gray-500'
              }`}
            >
              {place || ''}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900 dark:text-white">{p.name}</span>
            {p.here ? <span className="text-xs text-green-700 dark:text-green-400">Here</span>
              : p.kind === 'guest' && <span className="text-xs text-gray-500">Guest</span>}
          </button>
        );
      })}
      <AddGuest
        placeId={placeId}
        onAdded={async (id) => {
          await reload();
          onChange([...picked, id]);
        }}
      />
    </Card>
  );
}
