'use client';

import { useCallback, useState } from 'react';
import { notFound, useParams, useRouter } from 'next/navigation';
import { Shuffle } from 'lucide-react';
import { v4 as uuid } from 'uuid';
import PageWrapper from '@/components/layout/PageWrapper';
import FormatFields, { parseTarget, type FormatValue } from '@/components/events/FormatFields';
import PlayerPicker from '@/components/events/PlayerPicker';
import TablePicker, { defaultTables } from '@/components/events/TablePicker';
import BackLink from '@/components/ui/BackLink';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Choice from '@/components/ui/Choice';
import Input from '@/components/ui/Input';
import LoadState from '@/components/ui/LoadState';
import Section from '@/components/ui/Section';
import Select from '@/components/ui/Select';
import { useLoad } from '@/hooks/useLoad';
import { generateTeamName } from '@/lib/team-names';
import { getVenue, peopleIn } from '@/lib/venues/api';
import {
  ROTATIONS, listGameTypes, listPairNames, listTables, pairKey, startEvent, teamSize,
  type BracketType, type EventKind, type GameType, type Mode, type Rotation, type Sport,
} from '@/lib/venues/events';
import { inGroups, shuffle } from '@/lib/venues/setup';

const KINDS: Record<string, { kind: EventKind; title: string; order: string; sport?: Sport; rotation?: Rotation }> = {
  match: { kind: 'match', title: 'New Match', order: '' },
  'open-table': { kind: 'open_table', title: 'New Open Table', order: 'The first two start, and the rest wait in this order.' },
  tournament: { kind: 'tournament', title: 'New Tournament', order: 'Number 1 is the top seed. Shuffle for a random draw.' },
  'card-teams': { kind: 'open_table', title: 'Two Teams', order: '', sport: 'cards', rotation: 'two_teams' },
  'card-table': { kind: 'open_table', title: 'King of the Table', order: 'The first two start, and the rest wait in this order.', sport: 'cards', rotation: 'king_of_table' },
  'card-tournament': { kind: 'tournament', title: 'New Card Tournament', order: 'Number 1 is the top seed. Shuffle for a random draw.', sport: 'cards' },
};

// A card game's target is a score, not a number of games
const formatOf = (type: GameType): FormatValue => ({ format: type.format, target: type.sport === 'cards' ? '3' : String(type.target ?? '') });

export default function NewGamePage() {
  const { id, kind: path } = useParams<{ id: string; kind: string }>();
  const setup = KINDS[path];
  if (!setup) notFound();
  const { kind, sport = 'pool' } = setup;
  const twoTeams = setup.rotation === 'two_teams';
  const router = useRouter();
  const { data, error: loadError, reload } = useLoad(useCallback(async () => {
    const [details, types, pairNames, tables] = await Promise.all([getVenue(id), listGameTypes(id), listPairNames(id), listTables(id)]);
    return { details, types: types.filter((t) => t.sport === sport), pairNames, tables: tables.filter((t) => t.sport === sport) };
  }, [id, sport]));

  const [eventId] = useState(uuid);
  const [typeId, setTypeId] = useState('');
  const [format, setFormat] = useState<FormatValue | null>(null);
  const [mode, setMode] = useState<Mode>(sport === 'cards' ? 'doubles' : 'singles');
  const [rotation, setRotation] = useState<Rotation>(setup.rotation ?? 'king_of_table');
  const [bracket, setBracket] = useState<BracketType>('single');
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  /** Names for teams that do not have one here yet. */
  const [newNames, setNewNames] = useState<Record<string, string>>({});
  /** Null until someone changes the tables. */
  const [tableIds, setTableIds] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const back = <BackLink href={`/venues/${id}/play`}>New Game</BackLink>;
  const blocked = data && (!data.details ? 'You are not a member of this venue.'
    : data.details.venue.closed_at ? 'This venue is closed. No new games can be started.'
      : kind === 'tournament' && data.details.role === 'player' ? 'Only owners and managers can run tournaments.' : '');
  if (!data || blocked) {
    return (
      <PageWrapper>
        {back}
        {blocked ? <p className="text-sm text-gray-500 text-center py-12">{blocked}</p>
          : <LoadState error={loadError} retry={() => void reload()} />}
      </PageWrapper>
    );
  }

  const type = data.types.find((t) => t.id === typeId) ?? data.types[0];
  const chosenFormat = format ?? formatOf(type);
  const chosenTables = tableIds ?? defaultTables(data.tables, kind === 'open_table');
  const target = parseTarget(chosenFormat);
  const people = peopleIn(data.details!);
  const size = teamSize(mode);
  const chosen = picked.flatMap((personId) => people.find((p) => p.id === personId) ?? []);
  const entries = inGroups(chosen, size);
  const fewest = kind === 'tournament' && bracket === 'double' ? 3 : 2;
  const most = kind === 'match' || twoTeams ? 2 : 64;
  const unit = size === 1 ? 'player' : size === 2 && !twoTeams ? 'pair' : 'team';

  const problem = chosen.length % size !== 0 ? size === 3 ? 'Every team needs 3 players' : 'Someone needs a partner'
    : entries.length < fewest ? `Pick ${most === 2 ? '' : 'at least '}${fewest} ${unit}s`
      : entries.length > most ? `Pick ${most} ${unit}s${most === 2 ? '' : ' at most'}`
        : kind !== 'open_table' && target === undefined ? 'Check the format' : '';

  // A team keeps the name it already has at this venue
  const savedName = (ids: string[]) => data.pairNames.get(pairKey(ids));

  const change = (next: string[]) => {
    setPicked(next);
    if (size === 1) return;
    const names = { ...newNames };
    for (const pair of inGroups(next, size)) {
      if (pair.length === size && !savedName(pair)) names[pairKey(pair)] ??= generateTeamName(sport);
    }
    setNewNames(names);
  };

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      await startEvent({
        id: eventId, placeId: id, kind, gameTypeId: type.id, mode,
        ...(kind === 'open_table' ? {} : { format: chosenFormat.format, target }),
        teams: entries.map((players) => ({ players, name: size > 1 ? newNames[pairKey(players.map((p) => p.id))] : undefined })),
        name: kind === 'tournament' ? name.trim() || `${type.name} Tournament` : undefined,
        tableIds: chosenTables,
        option: kind === 'open_table' ? rotation : kind === 'tournament' ? bracket : undefined,
      });
      router.replace(`/venues/${id}/events/${eventId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <PageWrapper>
      {back}
      <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-4">{setup.title}</h1>

      <Card className="mb-6 space-y-5">
        {kind === 'tournament' && (
          <Input id="event-name" label="Name" placeholder={`${type.name} Tournament`} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
        )}
        <Select
          id="game-type"
          label="Game"
          value={type.id}
          options={data.types.map((t) => ({ value: t.id, label: t.name }))}
          onChange={(e) => {
            setTypeId(e.target.value);
            setFormat(null);
          }}
        />
        <Choice
          label="Players"
          options={sport === 'cards' ? [
            { value: 'doubles' as Mode, label: '4 handed', hint: 'Teams of two' },
            { value: 'triples' as Mode, label: '6 handed', hint: 'Teams of three' },
          ] : [
            { value: 'singles' as Mode, label: 'Singles' },
            { value: 'doubles' as Mode, label: 'Doubles' },
            ...(kind === 'match' ? [{ value: 'scotch_doubles' as Mode, label: 'Scotch' }] : []),
          ]}
          value={mode}
          onChange={(next) => { setMode(next); setPicked([]); }}
        />
        {twoTeams ? null : kind === 'open_table'
          ? <Choice label="After each game" options={ROTATIONS} value={rotation} onChange={setRotation} />
          : <FormatFields value={chosenFormat} onChange={setFormat} />}
        {kind === 'tournament' && (
          <Choice
            label="Bracket"
            options={[
              { value: 'single', label: 'Single', hint: 'Out after one loss' },
              { value: 'double', label: 'Double', hint: 'Out after two losses' },
            ]}
            value={bracket}
            onChange={setBracket}
          />
        )}
      </Card>

      <TablePicker tables={data.tables} single={kind === 'open_table'} value={chosenTables} onChange={setTableIds} />

      <Section title={size === 1 ? 'Players' : 'Players, partners one after the other'}>
        <PlayerPicker placeId={id} people={people} picked={picked} onChange={change} reload={reload} />
      </Section>

      {chosen.length > 1 && (size > 1 || kind !== 'match') && (
        <Section
          title={size === 1 ? 'Order' : size === 2 && !twoTeams ? 'Pairs' : 'Teams'}
          action={(
            <Button variant="secondary" size="sm" onClick={() => change(shuffle(picked))}>
              <Shuffle className="w-4 h-4 mr-1" /> Shuffle
            </Button>
          )}
        >
          {setup.order && <p className="text-xs text-gray-500 mb-2">{setup.order}</p>}
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700" data-testid="lineup">
            {entries.map((players, i) => {
              const ids = players.map((p) => p.id);
              const saved = savedName(ids);
              return (
                <div key={ids.join()} data-testid="entry" className="flex items-center gap-3 px-4 py-3">
                  <span className="w-5 text-sm tabular-nums text-gray-500">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-900 dark:text-white">{players.map((p) => p.name).join(' & ')}</p>
                    {players.length === size && size > 1 && (saved ? <p className="truncate text-xs text-gray-500">{saved}</p> : (
                      <Input
                        aria-label={`Team name for ${players.map((p) => p.name).join(' and ')}`}
                        className="mt-1"
                        maxLength={60}
                        value={newNames[pairKey(ids)] ?? ''}
                        onChange={(e) => setNewNames({ ...newNames, [pairKey(ids)]: e.target.value })}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </Card>
        </Section>
      )}

      {error && <p role="alert" className="mb-3 text-sm text-red-500 text-center">{error}</p>}
      <Button size="lg" className="w-full" disabled={busy || !!problem} onClick={() => void start()}>
        {busy ? 'Starting...' : problem || 'Start'}
      </Button>
    </PageWrapper>
  );
}
