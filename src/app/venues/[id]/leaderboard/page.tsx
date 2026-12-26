'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import PageWrapper from '@/components/layout/PageWrapper';
import Card from '@/components/ui/Card';
import LoadState from '@/components/ui/LoadState';
import Section from '@/components/ui/Section';
import Select from '@/components/ui/Select';
import { useLoad } from '@/hooks/useLoad';
import { listGameTypes, listRecords, type PersonRecord, type Sport } from '@/lib/venues/events';
import { winRate } from '@/lib/venues/stats';

const MIN_GAMES = 3;
const isSport = (value: string): value is Sport => value === 'pool' || value === 'cards';
const PERIODS = [
  { value: '', label: 'All time' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
];

export default function LeaderboardPage() {
  const { id } = useParams<{ id: string }>();
  const [typeId, setTypeId] = useState('pool');
  const [days, setDays] = useState('');
  const { data: types } = useLoad(useCallback(() => listGameTypes(id), [id]));
  const { data: records, error, reload } = useLoad(useCallback(
    () => listRecords(id, isSport(typeId) ? null : typeId || null, days ? new Date(Date.now() - Number(days) * 86_400_000).toISOString() : null, isSport(typeId) ? typeId : null),
    [id, typeId, days]
  ));

  const games = (r: PersonRecord) => r.wins + r.losses;
  const ranked = (records ?? []).filter((r) => games(r) >= MIN_GAMES)
    .sort((a, b) => winRate(b) - winRate(a) || games(b) - games(a));
  const others = (records ?? []).filter((r) => games(r) < MIN_GAMES).sort((a, b) => games(b) - games(a));

  const row = (r: PersonRecord, place?: number) => (
    <Link key={r.person} href={`/venues/${id}/players/${r.person}`} data-testid={place ? 'ranked' : undefined} className="flex items-center gap-3 px-4 py-3">
      {place && <span className={`w-6 text-center tabular-nums font-bold ${place <= 3 ? 'text-yellow-600 dark:text-yellow-500' : 'text-gray-500'}`}>{place}</span>}
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900 dark:text-white">{r.name}</span>
      <span className="text-xs tabular-nums text-gray-500">{r.wins}–{r.losses}</span>
      {place && <span className="w-14 text-right text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{winRate(r)}%</span>}
    </Link>
  );

  return (
    <PageWrapper title="Rankings">
      <div className="grid grid-cols-2 gap-2 mb-4">
        <Select
          aria-label="Game"
          value={typeId}
          onChange={(e) => setTypeId(e.target.value)}
          options={[{ value: 'pool', label: 'All pool' }, { value: 'cards', label: 'All cards' }, { value: '', label: 'All games' }, ...(types ?? []).map((t) => ({ value: t.id, label: t.name }))]}
        />
        <Select aria-label="Period" value={days} onChange={(e) => setDays(e.target.value)} options={PERIODS} />
      </div>
      {!records || error ? <LoadState error={error} retry={() => void reload()} /> : (
        <>
          <Section title="Best win rate">
            <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
              {ranked.length === 0 && <p className="p-4 text-sm text-gray-500">Nobody has played {MIN_GAMES} games yet.</p>}
              {ranked.map((r, i) => row(r, i + 1))}
            </Card>
          </Section>
          {others.length > 0 && (
            <Section title={`Fewer than ${MIN_GAMES} games`}>
              <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">{others.map((r) => row(r))}</Card>
            </Section>
          )}
        </>
      )}
    </PageWrapper>
  );
}
