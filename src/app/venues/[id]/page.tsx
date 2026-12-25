'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ChevronRight, Plus } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import EventRow from '@/components/events/EventRow';
import BackLink from '@/components/ui/BackLink';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import LoadState from '@/components/ui/LoadState';
import Section from '@/components/ui/Section';
import { useAuth } from '@/contexts/AuthContext';
import { useLoad } from '@/hooks/useLoad';
import { checkIn, checkOut, getVenue, peopleIn } from '@/lib/venues/api';
import { countGames, listEvents } from '@/lib/venues/events';

export default function VenueHomePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [checkInError, setCheckInError] = useState('');
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [details, active, recent, games] = await Promise.all([
      getVenue(id), listEvents(id, { active: true, limit: 50 }), listEvents(id, { limit: 10 }), countGames(id),
    ]);
    return { details, active, recent: recent.filter((e) => e.status !== 'active'), games };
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
      <h1 className="text-xl font-bold text-gray-900 dark:text-white break-words">{venue.name}</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
        {people} player{people === 1 ? '' : 's'} · {data.games} game{data.games === 1 ? '' : 's'} played
      </p>

      {venue.closed_at ? (
        <Card padding="sm" className="mb-6">
          <p className="text-sm text-gray-600 dark:text-gray-300">This venue is closed. No new games can be started.</p>
        </Card>
      ) : (
        <Button size="lg" className="w-full mb-6" onClick={() => router.push(`/venues/${id}/play`)}>
          <Plus className="w-5 h-5 mr-1" /> New Game
        </Button>
      )}

      {!venue.closed_at && (
        <Section
          title={`Here now (${here.length})`}
          action={(
            <Button size="sm" variant={amHere ? 'secondary' : 'primary'} disabled={busy} onClick={() => void toggleCheckIn()}>
              {amHere ? 'Check Out' : 'Check In'}
            </Button>
          )}
        >
          <Card padding="sm" data-testid="here">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {here.map((m) => (m.profile_id === profile?.id ? `${m.name} (you)` : m.name)).join(', ') || 'Nobody has checked in yet.'}
            </p>
          </Card>
          {checkInError && <p role="alert" className="mt-2 text-sm text-red-500">{checkInError}</p>}
        </Section>
      )}

      {data.active.length > 0 && (
        <Section title="Playing now">
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
            {data.active.map((e) => <EventRow key={e.id} placeId={id} event={e} />)}
          </Card>
        </Section>
      )}

      <Section
        title="Recent games"
        action={data.recent.length > 0 && <Link href={`/venues/${id}/history`} className="text-sm font-medium text-green-700 dark:text-green-400">See all</Link>}
      >
        <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
          {data.recent.length === 0 && <p className="p-4 text-sm text-gray-500">No finished games yet.</p>}
          {data.recent.map((e) => <EventRow key={e.id} placeId={id} event={e} />)}
        </Card>
      </Section>

      <Card padding="none">
        <Link href={`/venues/${id}/manage`} className="flex items-center justify-between p-4">
          <span>
            <span className="block text-sm font-medium text-gray-900 dark:text-white">{role === 'player' ? 'About This Venue' : 'Manage Venue'}</span>
            <span className="block text-xs text-gray-500">{role === 'player' ? 'Members, guests and leaving' : 'QR code, members, guests and settings'}</span>
          </span>
          <ChevronRight className="w-4 h-4 text-gray-400" />
        </Link>
      </Card>
    </PageWrapper>
  );
}
