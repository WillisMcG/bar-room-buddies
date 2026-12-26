'use client';

import { useCallback, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Shuffle } from 'lucide-react';
import { v4 as uuid } from 'uuid';
import PageWrapper from '@/components/layout/PageWrapper';
import PlayerPicker from '@/components/events/PlayerPicker';
import TablePicker, { defaultTables } from '@/components/events/TablePicker';
import BackLink from '@/components/ui/BackLink';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import LoadState from '@/components/ui/LoadState';
import { useLoad } from '@/hooks/useLoad';
import { getVenue, peopleIn } from '@/lib/venues/api';
import { EIGHT_BALL, listTables, startEvent, type Person } from '@/lib/venues/events';
import { shuffleTeams } from '@/lib/venues/setup';

export default function NewRoundRobinPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data, error: loadError, reload } = useLoad(useCallback(async () => {
    const [details, tables] = await Promise.all([getVenue(id), listTables(id)]);
    return { details, tables: tables.filter((t) => t.sport === 'pool') };
  }, [id]));
  const details = data?.details;
  const [eventId] = useState(uuid);
  const [picked, setPicked] = useState<string[]>([]);
  const [teams, setTeams] = useState<[Person[], Person[]] | null>(null);
  /** Null until someone changes the tables. */
  const [tableIds, setTableIds] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const people = details ? peopleIn(details) : [];
  const chosen = people.filter((p) => picked.includes(p.id));

  const chosenTables = tableIds ?? defaultTables(data?.tables ?? []);

  const start = async () => {
    if (!teams) return;
    setBusy(true);
    setError('');
    try {
      await startEvent({
        id: eventId, placeId: id, kind: 'team_round_robin', gameTypeId: EIGHT_BALL,
        teams: teams.map((players) => ({ players })),
        tableIds: chosenTables,
      });
      router.replace(`/venues/${id}/events/${eventId}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const errorText = error && <p role="alert" className="mb-3 text-sm text-red-500 text-center">{error}</p>;

  return (
    <PageWrapper>
      <BackLink href={`/venues/${id}/play/pool`}>Pool</BackLink>
      <h1 className="text-xl font-bold text-gray-900 dark:text-white">Team Round Robin</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
        8-Ball. Everyone plays each person on the other team once.
      </p>

      {!details ? (
        <LoadState error={loadError || (details === null ? 'You are not a member of this venue.' : '')} retry={() => void reload()} />
      ) : teams ? (
        <>
          <div className="grid grid-cols-2 gap-3 mb-4">
            {teams.map((team, i) => (
              <Card key={i} padding="sm" data-testid={`team-${i + 1}`}>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">Team {i + 1}</h2>
                <ul className="space-y-1">
                  {team.map((p) => (
                    <li key={p.id} className="truncate text-sm text-gray-700 dark:text-gray-300">{p.name}</li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
          <p className="text-sm text-gray-500 text-center mb-4">
            {teams[0].length * teams[1].length} game{teams[0].length * teams[1].length === 1 ? '' : 's'}
            {teams[0].length !== teams[1].length &&
              '. Team 2 is a player short, so each of them plays one more game.'}
          </p>
          <TablePicker tables={data!.tables} value={chosenTables} onChange={setTableIds} />
          {errorText}
          <div className="space-y-2">
            <Button size="lg" className="w-full" disabled={busy} onClick={() => void start()}>
              {busy ? 'Starting...' : 'Start'}
            </Button>
            <Button variant="secondary" className="w-full" disabled={busy} onClick={() => setTeams(shuffleTeams(chosen))}>
              <Shuffle className="w-4 h-4 mr-1" /> Shuffle Again
            </Button>
            <Button variant="ghost" className="w-full" disabled={busy} onClick={() => { setTeams(null); setError(''); }}>
              Change Players
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="mb-4">
            <PlayerPicker placeId={id} people={people} picked={picked} onChange={setPicked} reload={reload} />
          </div>
          <Button
            size="lg"
            className="w-full"
            disabled={chosen.length < 2 || chosen.length > 24}
            onClick={() => setTeams(shuffleTeams(chosen))}
          >
            <Shuffle className="w-4 h-4 mr-2" />
            {chosen.length < 2 ? 'Pick at least 2 players' : chosen.length > 24 ? '24 players at most' : `Shuffle ${chosen.length} Players`}
          </Button>
        </>
      )}
    </PageWrapper>
  );
}
