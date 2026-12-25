'use client';

import { useCallback, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import PageWrapper from '@/components/layout/PageWrapper';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Choice from '@/components/ui/Choice';
import Input from '@/components/ui/Input';
import LoadState from '@/components/ui/LoadState';
import { useAuth } from '@/contexts/AuthContext';
import { useLoad } from '@/hooks/useLoad';
import { listVenues } from '@/lib/venues/api';
import { connectTv, tvLabel } from '@/lib/venues/tv';

/** Where a TV's QR code leads: a manager gives it one of their venues to show. */
export default function ConnectTvPage() {
  const { hash } = useParams<{ hash: string }>();
  const { profile } = useAuth();
  const profileId = profile?.id;
  const router = useRouter();
  const { data, error: loadError, reload } = useLoad(useCallback(
    async () => (profileId ? listVenues(profileId) : undefined), [profileId]));
  const [venueId, setVenueId] = useState('');
  const [name, setName] = useState('TV');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!data) return <PageWrapper><LoadState error={loadError} retry={() => void reload()} /></PageWrapper>;
  const venues = data.filter((v) => v.role !== 'player' && !v.venue.closed_at).map((v) => v.venue);
  const chosen = venueId || venues[0]?.id;

  return (
    <PageWrapper>
      <h1 className="mb-4 mt-4 text-xl font-bold text-gray-900 dark:text-white">Connect a TV</h1>
      {venues.length === 0 ? (
        <p className="text-sm text-gray-600 dark:text-gray-300">Only a venue&apos;s owner or managers can connect a TV.</p>
      ) : (
        <Card className="space-y-5">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Check that the TV says <span className="font-mono font-bold text-gray-900 dark:text-white">{tvLabel(hash)}</span>.
            It will show the games, player names and check-in code of the venue you pick.
          </p>
          <Choice label="Venue" options={venues.map((v) => ({ value: v.id, label: v.name }))} value={chosen} onChange={setVenueId} />
          <Input id="tv-name" label="Name for this TV" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} />
          <Button
            className="w-full"
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              setError('');
              try {
                await connectTv(hash, chosen, name);
                router.replace(`/venues/${chosen}/manage#tvs`);
              } catch (err) {
                setError((err as Error).message);
                setBusy(false);
              }
            }}
          >
            {busy ? 'Connecting...' : 'Connect'}
          </Button>
          {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        </Card>
      )}
    </PageWrapper>
  );
}
