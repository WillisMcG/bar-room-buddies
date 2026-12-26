'use client';

import { useCallback, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Shuffle } from 'lucide-react';
import { v4 as uuid } from 'uuid';
import PageWrapper from '@/components/layout/PageWrapper';
import PlayerPicker from '@/components/events/PlayerPicker';
import BackLink from '@/components/ui/BackLink';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Choice from '@/components/ui/Choice';
import Input from '@/components/ui/Input';
import LoadState from '@/components/ui/LoadState';
import Section from '@/components/ui/Section';
import Stepper from '@/components/ui/Stepper';
import { useLoad } from '@/hooks/useLoad';
import { generateTeamName } from '@/lib/team-names';
import { getVenue, peopleIn } from '@/lib/venues/api';
import {
  MOST_CARD_TABLES, listGameTypes, listPairNames, pairKey, startCards, teamSize, type BracketType, type CardStyle, type Mode,
} from '@/lib/venues/events';
import { inGroups, shuffle } from '@/lib/venues/setup';

const STYLES: { value: CardStyle; label: string; hint: string }[] = [
  { value: 'two_teams', label: 'Two Teams', hint: 'Running total all night' },
  { value: 'king_of_table', label: 'King of the Table', hint: 'Winners stay, next in line plays' },
  { value: 'tournament', label: 'Tournament', hint: 'A bracket until one team is left' },
];

export default function PlayCardsPage() {
  const { id, typeId } = useParams<{ id: string; typeId: string }>();
  const router = useRouter();
  const { data, error: loadError, reload } = useLoad(useCallback(async () => {
    const [details, types, pairNames] = await Promise.all([getVenue(id), listGameTypes(id), listPairNames(id)]);
    return { details, type: types.find((t) => t.id === typeId && t.sport === 'cards'), pairNames };
  }, [id, typeId]));

  const [eventId] = useState(uuid);
  const [tables, setTables] = useState(1);
  const [style, setStyle] = useState<CardStyle>('two_teams');
  const [mode, setMode] = useState<Mode>('doubles');
  const [bracket, setBracket] = useState<BracketType>('single');
  const [picked, setPicked] = useState<string[]>([]);
  /** Names for teams that do not have one here yet. */
  const [newNames, setNewNames] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const back = <BackLink href={`/venues/${id}/play`}>New Game</BackLink>;
  const blocked = data && (!data.details ? 'You are not a member of this venue.'
    : data.details.venue.closed_at ? 'This venue is closed. No new games can be started.'
      : !data.type ? 'This game is not here any more.' : '');
  if (!data || blocked) {
    return (
      <PageWrapper>
        {back}
        {blocked ? <p className="text-sm text-gray-500 text-center py-12">{blocked}</p>
          : <LoadState error={loadError} retry={() => void reload()} />}
      </PageWrapper>
    );
  }

  const type = data.type!;
  const people = peopleIn(data.details!);
  const size = teamSize(mode);
  const chosen = picked.flatMap((personId) => people.find((p) => p.id === personId) ?? []);
  const teams = inGroups(chosen, size);
  const perTable = 2 * size;
  const on = tables === 1 ? '' : ` for ${tables} tables`;
  const fewest = style === 'tournament' ? (bracket === 'double' ? 3 : 2) * size : tables * perTable;

  const problem = style === 'two_teams' && chosen.length !== fewest ? `Pick ${fewest} players${on} (${chosen.length} so far)`
    : chosen.length < fewest ? `Pick at least ${fewest} players${style === 'tournament' ? '' : on}`
      : chosen.length % size !== 0 ? (size === 3 ? 'Every team needs 3 players' : 'Someone needs a partner')
        : teams.length > 64 ? 'Pick 64 teams at most' : '';

  // A team keeps the name it already has at this venue
  const savedName = (ids: string[]) => data.pairNames.get(pairKey(ids));
  const change = (next: string[], teamOf = size) => {
    setPicked(next);
    const names = { ...newNames };
    for (const team of inGroups(next, teamOf)) {
      if (team.length === teamOf && !savedName(team)) names[pairKey(team)] ??= generateTeamName('cards');
    }
    setNewNames(names);
  };

  const start = async () => {
    setBusy(true);
    setError('');
    try {
      await startCards({
        id: eventId, placeId: id, gameTypeId: type.id, style, tables, mode, bracket,
        teams: teams.map((players) => ({ players, name: newNames[pairKey(players.map((p) => p.id))] })),
        name: style === 'tournament' ? `${type.name} Tournament` : undefined,
      });
      // Two teams on several tables are several games, all listed on the venue's page
      router.replace(style === 'two_teams' && tables > 1 ? `/venues/${id}` : `/venues/${id}/events/${eventId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const canRunTournament = data.details!.role !== 'player';
  return (
    <PageWrapper>
      {back}
      <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-4">Play {type.name}</h1>

      <Card className="mb-6 space-y-5">
        <Stepper label="How many tables?" value={tables} min={1} max={MOST_CARD_TABLES} onChange={setTables} />
        <Choice label="How to play" options={canRunTournament ? STYLES : STYLES.slice(0, 2)} value={style} onChange={setStyle} />
        <Choice
          label="Players at a table"
          options={[
            { value: 'doubles' as Mode, label: '4 handed', hint: 'Teams of two' },
            { value: 'triples' as Mode, label: '6 handed', hint: 'Teams of three' },
          ]}
          value={mode}
          onChange={(next) => { setMode(next); change(picked, teamSize(next)); }}
        />
        {style === 'tournament' && (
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

      <Section title="Players, partners one after the other">
        <PlayerPicker placeId={id} people={people} picked={picked} onChange={change} reload={reload} />
      </Section>

      {chosen.length > 1 && (
        <Section
          title="Teams"
          action={(
            <Button variant="secondary" size="sm" onClick={() => change(shuffle(picked))}>
              <Shuffle className="w-4 h-4 mr-1" /> Shuffle
            </Button>
          )}
        >
          {style === 'king_of_table' && <p className="text-xs text-gray-500 mb-2">The first {tables * 2} teams start, and the rest wait in this order.</p>}
          {style === 'tournament' && <p className="text-xs text-gray-500 mb-2">Number 1 is the top seed. Shuffle for a random draw.</p>}
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700" data-testid="lineup">
            {teams.map((players, i) => {
              const ids = players.map((p) => p.id);
              const names = players.map((p) => p.name);
              const saved = savedName(ids);
              return (
                <div key={ids.join()}>
                  {tables > 1 && style !== 'tournament' && i % 2 === 0 && i < 2 * tables && (
                    <p className="px-4 pt-3 text-xs font-semibold text-green-700 dark:text-green-400">Table {i / 2 + 1}</p>
                  )}
                  {tables > 1 && style === 'king_of_table' && i === 2 * tables && <p className="px-4 pt-3 text-xs font-semibold text-gray-500">In line</p>}
                  <div data-testid="entry" className="flex items-center gap-3 px-4 py-3">
                    <span className="w-5 text-sm tabular-nums text-gray-500">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-900 dark:text-white">{names.join(' & ')}</p>
                      {players.length === size && (saved ? <p className="truncate text-xs text-gray-500">{saved}</p> : (
                        <Input
                          aria-label={`Team name for ${names.join(' and ')}`}
                          className="mt-1"
                          maxLength={60}
                          value={newNames[pairKey(ids)] ?? ''}
                          onChange={(e) => setNewNames({ ...newNames, [pairKey(ids)]: e.target.value })}
                        />
                      ))}
                    </div>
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
