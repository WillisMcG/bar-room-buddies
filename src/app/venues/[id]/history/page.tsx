'use client';

import { useCallback, useState } from 'react';
import { useParams } from 'next/navigation';
import PageWrapper from '@/components/layout/PageWrapper';
import EventRow from '@/components/events/EventRow';
import BackLink from '@/components/ui/BackLink';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import LoadState from '@/components/ui/LoadState';
import { useLoad } from '@/hooks/useLoad';
import { listEvents, listGameTypes, type EventSummary } from '@/lib/venues/events';

const PAGE = 25;

export default function HistoryPage() {
  const { id } = useParams<{ id: string }>();
  const { data: first, error, reload } = useLoad(useCallback(() => listEvents(id, { limit: PAGE }), [id]));
  const { data: types } = useLoad(useCallback(() => listGameTypes(id), [id]));
  const [older, setOlder] = useState<EventSummary[][]>([]);
  const [moreError, setMoreError] = useState('');
  const [busy, setBusy] = useState(false);
  const pages = first ? [first, ...older] : [];
  const events = pages.flat();

  const more = async () => {
    setBusy(true);
    setMoreError('');
    try {
      const next = await listEvents(id, { limit: PAGE, before: events[events.length - 1].created_at });
      setOlder([...older, next]);
    } catch (err) {
      setMoreError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageWrapper>
      <BackLink href={`/venues/${id}`}>Venue</BackLink>
      <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-4">History</h1>
      {!first ? <LoadState error={error} retry={() => void reload()} /> : (
        <>
          <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700 mb-4">
            {events.length === 0 && <p className="p-4 text-sm text-gray-500">No games yet.</p>}
            {events.map((e) => <EventRow key={e.id} placeId={id} event={e} types={types ?? []} />)}
          </Card>
          {moreError && <p role="alert" className="text-sm text-red-500 text-center mb-3">{moreError}</p>}
          {pages[pages.length - 1].length === PAGE && (
            <Button variant="secondary" className="w-full" disabled={busy} onClick={() => void more()}>Show Older</Button>
          )}
        </>
      )}
    </PageWrapper>
  );
}
