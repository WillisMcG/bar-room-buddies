'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import LoadState from '@/components/ui/LoadState';
import Modal from '@/components/ui/Modal';
import Section from '@/components/ui/Section';
import Stepper from '@/components/ui/Stepper';
import type { EventActions } from '@/hooks/useEvent';
import { useLoad } from '@/hooks/useLoad';
import {
  MOST_CARD_TABLES, inLine, listTables, setCardTables, setEventTables, setGameTable, versus, type EventDetail, type EventGame, type Table,
} from '@/lib/venues/events';
import TablePicker from './TablePicker';

function ChangeTables({ event, actions, onDone }: { event: EventDetail; actions: EventActions; onDone: () => void }) {
  const { data: tables, error, reload } = useLoad(useCallback(() => listTables(event.place_id), [event.place_id]));
  const [picked, setPicked] = useState(event.tables.map((t) => t.id));
  if (!tables) return <LoadState error={error} retry={() => void reload()} />;
  return (
    <>
      <TablePicker tables={tables.filter((t) => t.sport === event.sport)} single={event.kind === 'open_table'} value={picked} onChange={setPicked} />
      <Button
        className="w-full"
        disabled={actions.busy}
        onClick={async () => { if (await actions.run(() => setEventTables(event.id, picked))) onDone(); }}
      >
        Save
      </Button>
    </>
  );
}

/** Card games only ask how many tables. */
export function CardTableCount({ event, actions, max = MOST_CARD_TABLES }: { event: EventDetail; actions: EventActions; max?: number }) {
  if (event.status !== 'active' || !event.can_manage) return null;
  return (
    <Card padding="sm" className="mb-4">
      <Stepper
        label="Tables"
        value={event.state ? event.state.table.length / 2 : event.tables.length}
        min={1}
        max={Math.min(max, MOST_CARD_TABLES)}
        disabled={actions.busy}
        onChange={(count) => void actions.run(() => setCardTables(event.id, count))}
      />
    </Card>
  );
}

/** Which table each game is on. Whoever runs the event can change it. */
export default function EventTables({ event, actions, hrefOf }: {
  event: EventDetail;
  actions: EventActions;
  hrefOf?: (game: EventGame) => string;
}) {
  // A table to put another game on, or 'tables' to change which ones are used
  const [dialog, setDialog] = useState<Table | 'tables' | null>(null);
  if (event.status !== 'active' || !event.has_tables || (event.tables.length === 0 && !event.can_manage)) return null;

  const isMatch = event.kind === 'match';
  const counted = event.sport === 'cards' && !isMatch;
  const canMove = event.can_manage && !isMatch && event.kind !== 'open_table';
  const open = (next: typeof dialog) => { actions.clearError(); setDialog(next); };
  const close = () => open(null);
  const gameOn = (table: Table) => event.games.find((g) => g.table_id === table.id);
  const playing = event.games.filter((g) => g.table_id);
  // A match and an open table have one game, so only its table matters
  const shown = isMatch && playing.length > 0 ? event.tables.filter(gameOn) : event.tables;
  const choices = typeof dialog === 'object' && dialog
    ? [...inLine(event.games), ...playing.filter((g) => g.table_id !== dialog.id)] : [];

  return (
    <Section
      title={canMove ? 'Tables' : 'Table'}
      action={event.can_manage && !counted && <Button size="sm" variant="secondary" onClick={() => open('tables')}>Change</Button>}
    >
      {counted && <CardTableCount event={event} actions={actions} />}
      <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700" data-testid="event-tables">
        {event.tables.length === 0 && <p className="p-3 text-sm text-gray-500">No table picked.</p>}
        {isMatch && event.tables.length > 0 && playing.length === 0 ? (
          <p className="p-3 text-sm text-gray-500">Waiting for {event.tables.map((t) => t.name).join(' or ')}.</p>
        ) : shown.map((table) => {
          const game = gameOn(table);
          const text = game ? versus(game) : event.kind === 'open_table' ? '' : table.in_use ? 'In use by another event' : 'No game';
          return (
            <div key={table.id} data-testid="event-table" className="flex items-center gap-3 px-3 py-2 min-h-[3rem]">
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-green-700 dark:text-green-500">{table.name}</span>
                {!isMatch && text && (game && hrefOf
                  ? <Link href={hrefOf(game)} className="block truncate text-sm font-medium text-gray-900 dark:text-white">{text}</Link>
                  : <span className={`block truncate text-sm ${game ? 'font-medium text-gray-900 dark:text-white' : 'text-gray-500'}`}>{text}</span>)}
              </span>
              {canMove && <Button size="sm" variant="ghost" onClick={() => open(table)}>Switch Game</Button>}
            </div>
          );
        })}
      </Card>

      <Modal isOpen={!!dialog} onClose={close} title={dialog && dialog !== 'tables' ? `Next on ${dialog.name}` : 'Change tables'}>
        {dialog === 'tables' && <ChangeTables event={event} actions={actions} onDone={close} />}
        {dialog && dialog !== 'tables' && (
          <>
            {gameOn(dialog) && <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">The game there now goes back in line, or swaps tables.</p>}
            <div className="max-h-[50vh] space-y-2 overflow-y-auto">
              {choices.length === 0 && <p className="text-sm text-gray-500">No other games are ready.</p>}
              {choices.map((game) => (
                <button
                  key={game.id}
                  disabled={actions.busy}
                  onClick={async () => { if (await actions.run(() => setGameTable(game.id, dialog.id))) close(); }}
                  className="w-full rounded-lg border border-gray-300 p-3 text-left text-sm font-medium text-gray-900 dark:border-gray-600 dark:text-white"
                >
                  {versus(game)}
                  {game.table_id && <span className="block text-xs font-normal text-gray-500">{event.tables.find((t) => t.id === game.table_id)?.name}</span>}
                </button>
              ))}
            </div>
          </>
        )}
        {actions.error && <p role="alert" className="mt-3 text-sm text-red-500">{actions.error}</p>}
      </Modal>
    </Section>
  );
}
