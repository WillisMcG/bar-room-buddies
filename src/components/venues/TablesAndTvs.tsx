'use client';

import { useCallback, useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import LoadState from '@/components/ui/LoadState';
import Modal from '@/components/ui/Modal';
import Section from '@/components/ui/Section';
import Select from '@/components/ui/Select';
import { useLoad } from '@/hooks/useLoad';
import { KIND_LABELS, SPORT_LABELS, addTable, deleteTable, listEvents, listTables, renameTable, type Sport, type Table, type TableStatus } from '@/lib/venues/events';
import { disconnectTv, listTvs, pinTv } from '@/lib/venues/tv';

/** The next unused "Table N" or "Card Table N". */
const nextName = (tables: TableStatus[], sport: Sport) => {
  const word = sport === 'cards' ? 'Card Table' : 'Table';
  const names = tables.map((t) => t.name.toLowerCase());
  let n = tables.filter((t) => t.sport === sport).length + 1;
  while (names.includes(`${word} ${n}`.toLowerCase())) n++;
  return `${word} ${n}`;
};

/** For owners and managers. */
export default function TablesAndTvs({ placeId }: { placeId: string }) {
  const { data, error: loadError, reload } = useLoad(useCallback(async () => {
    const [tables, tvs, events] = await Promise.all([listTables(placeId), listTvs(placeId), listEvents(placeId, { active: true, limit: 50 })]);
    return { tables, tvs, events };
  }, [placeId]));
  const [sport, setSport] = useState<Sport>('pool');
  const [name, setName] = useState<string | null>(null);
  const [editing, setEditing] = useState<Table | null>(null);
  const [editedName, setEditedName] = useState('');
  const [origin, setOrigin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);

  if (!data) return <LoadState error={loadError} retry={() => void reload()} />;

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      setEditing(null);
      setName(null);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const newName = name ?? nextName(data.tables, sport);
  const views = [
    { value: '', label: 'Everything in turn' },
    { value: 'tables', label: 'Tables only' },
    ...data.events.map((e) => ({ value: e.id, label: e.name ?? KIND_LABELS[e.kind] })),
  ];
  const errorText = error && <p role="alert" className="p-3 text-sm text-red-500">{error}</p>;

  return (
    <>
      <Section title={`Tables (${data.tables.length})`}>
        <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
          <form className="flex gap-2 p-4" onSubmit={(e) => { e.preventDefault(); void run(() => addTable(placeId, newName.trim(), sport)); }}>
            <Select
              aria-label="Kind of table"
              value={sport}
              options={[{ value: 'pool', label: 'Pool' }, { value: 'cards', label: 'Cards' }]}
              onChange={(e) => { setSport(e.target.value as Sport); setName(null); }}
            />
            <Input aria-label="Table name" value={newName} onChange={(e) => setName(e.target.value)} maxLength={30} />
            <Button type="submit" disabled={busy || !newName.trim()} className="shrink-0">Add Table</Button>
          </form>
          {data.tables.map((t) => (
            <button
              key={t.id}
              data-testid="venue-table"
              onClick={() => { setError(''); setEditedName(t.name); setEditing(t); }}
              className="flex w-full items-center justify-between gap-3 p-4 text-left text-sm"
            >
              <span className="truncate font-medium text-gray-900 dark:text-white">{t.name}</span>
              <span className="shrink-0 text-gray-500">{t.sport === 'cards' && `${SPORT_LABELS.cards} · `}{t.in_use ? 'In use' : 'Free'}</span>
            </button>
          ))}
          {!editing && errorText}
        </Card>
      </Section>

      <div id="tvs">
        <Section title={`TVs (${data.tvs.length})`}>
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
            {data.tvs.map((tv) => (
              <div key={tv.id} data-testid="tv" className="p-4">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <span className="truncate text-sm font-medium text-gray-900 dark:text-white">{tv.name}</span>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => disconnectTv(tv.id))}>Disconnect</Button>
                </div>
                <Select
                  id={`tv-${tv.id}`}
                  label="Shows"
                  value={views.some((v) => v.value === tv.pinned) ? tv.pinned! : ''}
                  options={views}
                  disabled={busy}
                  onChange={(e) => void run(() => pinTv(tv.id, e.target.value || null))}
                />
              </div>
            ))}
            <p className="p-4 text-sm text-gray-600 dark:text-gray-300">
              To add a TV, open <span className="break-all font-medium text-gray-900 dark:text-white">{origin}/tv</span> in its web browser and scan the code it shows.
            </p>
          </Card>
        </Section>
      </div>

      <Modal isOpen={!!editing} onClose={() => { setEditing(null); setError(''); }} title="Table">
        {editing && (
          <>
            <form className="mb-4 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => renameTable(editing.id, editedName.trim())); }}>
              <Input id="table-name" label="Name" value={editedName} onChange={(e) => setEditedName(e.target.value)} maxLength={30} />
              <Button type="submit" variant="secondary" disabled={busy || !editedName.trim() || editedName.trim() === editing.name}>Save</Button>
            </form>
            <p className="mb-2 text-xs text-gray-500">A game on it now goes back in line for another table.</p>
            <Button variant="danger" className="w-full" disabled={busy} onClick={() => void run(() => deleteTable(editing.id))}>Delete Table</Button>
            {errorText}
          </>
        )}
      </Modal>
    </>
  );
}
