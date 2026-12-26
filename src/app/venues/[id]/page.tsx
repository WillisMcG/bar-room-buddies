'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Info, SlidersHorizontal } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import EventRow from '@/components/events/EventRow';
import GameTiles from '@/components/events/GameTiles';
import BackLink from '@/components/ui/BackLink';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import LoadState from '@/components/ui/LoadState';
import Section from '@/components/ui/Section';
import { useAuth } from '@/contexts/AuthContext';
import { useLoad } from '@/hooks/useLoad';
import { checkIn, checkOut, getVenue, peopleIn } from '@/lib/venues/api';
import { countGames, listEvents, listGameTypes } from '@/lib/venues/events';

export default function VenueHomePage() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [checkInError, setCheckInError] = useState('');
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [details, active, recent, games, types] = await Promise.all([
      getVenue(id), listEvents(id, { active: true, limit: 50 }), listEvents(id, { limit: 10 }), countGames(id), listGameTypes(id),
    ]);
    return { details, active, recent: recent.filter((e) => e.status !== 'active'), games, types };
  }, [id]));

  const back = <BackLink href="/venues">My Venues</BackLink>;
  if (!data?.details) {
    return (
      <PageWrapper>
        {back}
        {data ? <p className="text-sm text-gray-500 text-center py-12">You are not a member of this venue.</p>
          : <LoadState error={error} retry={() => void reload()} />}
      </PageWrapper>
    );
  }

  const { venue, role, ...rest } = data.details;
  const people = peopleIn(rest).length;
  const here = rest.members.filter((m) => rest.here.includes(m.profile_id));
  const amHere = here.some((m) => m.profile_id === profile?.id);
  const toggleCheckIn = async () => {
    setBusy(true);
    setCheckInError('');
    try {
      await (amHere ? checkOut(id) : checkIn(id));
      await reload();
    } catch (err) {
      setCheckInError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <PageWrapper>
      {back}
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white break-words">{venue.name}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {people} player{people === 1 ? '' : 's'} · {data.games} game{data.games === 1 ? '' : 's'} played
          </p>
        </div>
        <Link
          href={`/venues/${id}/manage`}
          aria-label={role === 'player' ? 'About This Venue' : 'Manage Venue'}
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-gray-300 px-3 text-sm font-medium text-gray-700 dark:border-gray-600 dark:text-gray-200"
        >
          {role === 'player' ? <><Info className="h-4 w-4" /> About</> : <><SlidersHorizontal className="h-4 w-4" /> Manage</>}
        </Link>
      </div>

      {venue.closed_at && (
        <Card padding="sm" className="mb-6">
          <p className="text-sm text-gray-600 dark:text-gray-300">This venue is closed. No new games can be started.</p>
        </Card>
      )}

      {data.active.length > 0 && (
        <Section title="Playing now">
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
            {data.active.map((e) => <EventRow key={e.id} placeId={id} event={e} types={data.types} />)}
          </Card>
        </Section>
      )}

      {!venue.closed_at && (
        <Section title="Start a game">
          <GameTiles placeId={id} types={data.types} active={data.active} />
        </Section>
      )}

      {!venue.closed_at && (
        <div className="mb-6">
          <Card padding="sm" data-testid="here" className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Here now ({here.length})</h2>
              <p className="text-sm text-gray-700 dark:text-gray-300">
                {here.map((m) => (m.profile_id === profile?.id ? `${m.name} (you)` : m.name)).join(', ') || 'Nobody has checked in yet.'}
              </p>
            </div>
            <Button size="sm" variant="secondary" className="shrink-0" disabled={busy} onClick={() => void toggleCheckIn()}>
              {amHere ? 'Check Out' : 'Check In'}
            </Button>
          </Card>
          {checkInError && <p role="alert" className="mt-2 text-sm text-red-500">{checkInError}</p>}
        </div>
      )}

      <Section
        title="Recent games"
        action={data.recent.length > 0 && <Link href={`/venues/${id}/history`} className="text-sm font-medium text-green-700 dark:text-green-400">See all</Link>}
      >
        <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
          {data.recent.length === 0 && <p className="p-4 text-sm text-gray-500">No finished games yet.</p>}
          {data.recent.slice(0, 5).map((e) => <EventRow key={e.id} placeId={id} event={e} types={data.types} />)}
        </Card>
      </Section>
    </PageWrapper>
  );
}
