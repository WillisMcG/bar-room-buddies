'use client';

import { useCallback, useState } from 'react';
import { useParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import FormatFields, { parseTarget, type FormatValue } from '@/components/events/FormatFields';
import BackLink from '@/components/ui/BackLink';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Choice from '@/components/ui/Choice';
import Input from '@/components/ui/Input';
import LoadState from '@/components/ui/LoadState';
import Modal from '@/components/ui/Modal';
import { useLoad } from '@/hooks/useLoad';
import { getVenue } from '@/lib/venues/api';
import { SPORT_LABELS, deleteGameType, formatLabel, listGameTypes, saveGameType, type GameType, type Sport } from '@/lib/venues/events';

function Editor({ placeId, type, onDone }: { placeId: string; type: GameType | null; onDone: () => void }) {
  const [sport, setSport] = useState<Sport>(type?.sport ?? 'pool');
  /** Cards only: the score a game goes to. Empty when it varies. */
  const [playTo, setPlayTo] = useState(String(type?.target ?? ''));
  const [name, setName] = useState(type?.name ?? '');
  const [rules, setRules] = useState(type?.rules ?? '');
  const [format, setFormat] = useState<FormatValue>({ format: type?.format ?? 'single', target: String(type?.target ?? '') });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const target = sport === 'cards' ? (playTo === '' ? null : Number(playTo) >= 1 && Number(playTo) <= 500 ? Number(playTo) : undefined) : parseTarget(format);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (target === undefined) return;
        void run(() => saveGameType(placeId, type?.id ?? null, { sport, name: name.trim(), format: sport === 'cards' ? 'single' : format.format, target, rules: rules.trim() || null }));
      }}
    >
      <Input id="type-name" label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      {!type && (
        <Choice label="Kind" options={[{ value: 'pool', label: 'Pool' }, { value: 'cards', label: 'Cards' }]} value={sport} onChange={setSport} />
      )}
      {sport === 'cards' ? (
        <Input
          id="play-to"
          label="Played to (leave empty if it varies)"
          inputMode="numeric"
          value={playTo}
          onChange={(e) => setPlayTo(e.target.value.replace(/\D/g, '').slice(0, 3))}
          error={target === undefined ? 'Pick a number from 1 to 500' : undefined}
        />
      ) : <FormatFields value={format} onChange={setFormat} />}
      <div>
        <label htmlFor="type-rules" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Rules and how to win</label>
        <textarea
          id="type-rules"
          rows={4}
          maxLength={2000}
          value={rules}
          onChange={(e) => setRules(e.target.value)}
          className="w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 px-3 py-2 text-sm"
        />
      </div>
      {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy || !name.trim() || target === undefined}>Save</Button>
      {type && (
        <Button variant="ghost" type="button" className="w-full text-red-500" disabled={busy} onClick={() => void run(() => deleteGameType(type.id))}>
          Delete Game
        </Button>
      )}
    </form>
  );
}

export default function GameTypesPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [details, types] = await Promise.all([getVenue(id), listGameTypes(id)]);
    return { canEdit: details?.role === 'owner' || details?.role === 'manager', types };
  }, [id]));
  const [editing, setEditing] = useState<GameType | 'new' | null>(null);

  return (
    <PageWrapper>
      <BackLink href={`/venues/${id}/play`}>New Game</BackLink>
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-xl font-bold text-gray-900 dark:text-white">Games and Rules</h1>
        {data?.canEdit && <Button size="sm" onClick={() => setEditing('new')}><Plus className="w-4 h-4 mr-1" /> Add Game</Button>}
      </div>
      {!data ? <LoadState error={error} retry={() => void reload()} /> : (
        <div className="space-y-3">
          {data.types.map((t) => (
            <Card key={t.id} padding="sm" data-testid="game-type">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-medium text-gray-900 dark:text-white break-words">{t.name}</h2>
                  <p className="text-xs text-gray-500">{t.sport === 'cards' ? [SPORT_LABELS.cards, t.target && `to ${t.target}`].filter(Boolean).join(', ') : `Usually ${formatLabel(t.format, t.target).toLowerCase()}`}</p>
                </div>
                {t.place_id && data.canEdit && <Button variant="secondary" size="sm" onClick={() => setEditing(t)}>Edit</Button>}
              </div>
              {t.rules && <p className="text-sm text-gray-600 dark:text-gray-300 mt-2 whitespace-pre-line">{t.rules}</p>}
            </Card>
          ))}
        </div>
      )}
      <Modal isOpen={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add Game' : 'Edit Game'}>
        {editing && <Editor placeId={id} type={editing === 'new' ? null : editing} onDone={() => { setEditing(null); void reload(); }} />}
      </Modal>
    </PageWrapper>
  );
}
