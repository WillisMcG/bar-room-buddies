'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import Avatar from '@/components/ui/Avatar';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import LoadState from '@/components/ui/LoadState';
import AddGuest from '@/components/venues/AddGuest';
import { useLoad } from '@/hooks/useLoad';
import { getVenue, peopleIn } from '@/lib/venues/api';
import { listRecords } from '@/lib/venues/events';

export default function PlayersPage() {
  const { id } = useParams<{ id: string }>();
  const [search, setSearch] = useState('');
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [details, records] = await Promise.all([getVenue(id), listRecords(id)]);
    return { details, records: new Map(records.map((r) => [r.person, r])) };
  }, [id]));

  if (!data?.details) {
    return (
      <PageWrapper title="Players">
        <LoadState error={error || (data ? 'You are not a member of this venue.' : '')} retry={() => void reload()} />
      </PageWrapper>
    );
  }
  const everyone = peopleIn(data.details);
  const people = everyone.filter((p) => p.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <PageWrapper title="Players" subtitle={data.details.venue.name}>
      {everyone.length > 8 && (
        <div className="mb-3">
          <Input aria-label="Search players" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      )}
      <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
        {!data.details.venue.closed_at && <AddGuest placeId={id} onAdded={reload} />}
        {people.map((p) => {
          const record = data.records.get(p.id);
          return (
            <Link key={p.id} href={`/venues/${id}/players/${p.id}`} className="flex items-center gap-3 p-4">
              <Avatar name={p.name} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-gray-900 dark:text-white">{p.name}</span>
                <span className="block text-xs text-gray-500">
                  {p.kind === 'guest' && 'Guest · '}{record ? `${record.wins} won, ${record.losses} lost` : 'No games yet'}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-gray-400" />
            </Link>
          );
        })}
        {people.length === 0 && <p className="p-4 text-sm text-gray-500">Nobody by that name.</p>}
      </Card>
    </PageWrapper>
  );
}
