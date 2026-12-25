'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Check, Shuffle } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { getVenue } from '@/lib/venues/api';
import { TEAM_NAMES, shuffleTeams, startRoundRobin, type Person } from '@/lib/venues/round-robin';

export default function NewRoundRobinPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [teams, setTeams] = useState<[Person[], Person[]] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const details = await getVenue(id);
      if (!details) {
        setError('You are not a member of this venue.');
        return;
      }
      const members = details.members.filter((m) => m.status === 'active');
      const memberIds = new Set(members.map((m) => m.profile_id));
      setPeople([
        ...members.map((m) => ({ kind: 'member' as const, id: m.profile_id, name: m.name })),
        // A guest linked to a member is already in the list as that member
        ...details.guests
          .filter((g) => !g.linked_profile_id || !memberIds.has(g.linked_profile_id))
          .map((g) => ({ kind: 'guest' as const, id: g.id, name: g.name })),
      ]);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  const chosen = useMemo(() => (people ?? []).filter((p) => picked.has(p.id)), [people, picked]);

  const toggle = (personId: string) => {
    const next = new Set(picked);
    if (!next.delete(personId)) next.add(personId);
    setPicked(next);
  };

  const start = async () => {
    if (!teams) return;
    setBusy(true);
    setError('');
    try {
      router.replace(`/venues/${id}/round-robin/${await startRoundRobin(id, teams)}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const errorText = error && <p role="alert" className="mb-3 text-sm text-red-500 text-center">{error}</p>;

  return (
    <PageWrapper>
      <Link href={`/venues/${id}`} className="inline-flex items-center gap-1 text-sm text-gray-500 mt-2 mb-2">
        <ArrowLeft className="w-4 h-4" /> Venue
      </Link>
      <h1 className="text-xl font-bold text-gray-900 dark:text-white">Team Round Robin</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
        8-Ball. Everyone plays each person on the other team once.
      </p>

      {!people ? (
        <div className="text-center py-8">
          {errorText}
          {error ? (
            <Button variant="secondary" size="sm" onClick={() => void load()}>Try Again</Button>
          ) : (
            <p className="text-sm text-gray-500">Loading...</p>
          )}
        </div>
      ) : teams ? (
        <>
          <div className="grid grid-cols-2 gap-3 mb-4">
            {teams.map((team, i) => (
              <Card key={i} padding="sm" data-testid={`team-${i + 1}`}>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">{TEAM_NAMES[i === 0 ? 1 : 2]}</h2>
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
              `. ${TEAM_NAMES[2]} is a player short, so each of them plays one more game.`}
          </p>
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
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700 mb-4">
            {people.map((p) => (
              <button
                key={p.id}
                role="checkbox"
                aria-checked={picked.has(p.id)}
                onClick={() => toggle(p.id)}
                className="w-full flex items-center gap-3 p-4 text-left"
              >
                <span
                  className={`w-5 h-5 shrink-0 rounded border flex items-center justify-center ${
                    picked.has(p.id) ? 'bg-green-600 border-green-600' : 'border-gray-400 dark:border-gray-500'
                  }`}
                >
                  {picked.has(p.id) && <Check className="w-3.5 h-3.5 text-white" />}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900 dark:text-white">{p.name}</span>
                {p.kind === 'guest' && <span className="text-xs text-gray-500">Guest</span>}
              </button>
            ))}
          </Card>
          <p className="text-xs text-gray-500 text-center mb-4">Someone missing? Add them as a guest on the venue page.</p>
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
