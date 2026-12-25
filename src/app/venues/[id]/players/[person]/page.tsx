'use client';

import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import PageWrapper from '@/components/layout/PageWrapper';
import Avatar from '@/components/ui/Avatar';
import BackLink from '@/components/ui/BackLink';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import LoadState from '@/components/ui/LoadState';
import Section from '@/components/ui/Section';
import { useLoad } from '@/hooks/useLoad';
import { formatDateTime } from '@/lib/utils';
import { getVenue } from '@/lib/venues/api';
import { KIND_LABELS, listRecords } from '@/lib/venues/events';
import { listPersonGames, summarize, winRate, type WinLoss } from '@/lib/venues/stats';

const PAGE = 25;

function Tile({ label, value }: { label: string; value: string | number }) {
  return (
    <Card padding="sm" className="text-center">
      <p className="text-xl font-bold tabular-nums text-gray-900 dark:text-white">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </Card>
  );
}

function RecordRow({ name, href, record }: { name: string; href?: string; record: WinLoss }) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
      {href ? <Link href={href} className="min-w-0 truncate font-medium text-gray-900 dark:text-white underline-offset-2 underline decoration-gray-300 dark:decoration-gray-600">{name}</Link>
        : <span className="min-w-0 truncate font-medium text-gray-900 dark:text-white">{name}</span>}
      <span className="shrink-0 tabular-nums text-gray-600 dark:text-gray-300">{record.wins}–{record.losses} · {winRate(record)}%</span>
    </div>
  );
}

export default function PersonPage() {
  const { id, person } = useParams<{ id: string; person: string }>();
  const [shown, setShown] = useState(PAGE);
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [details, games, records] = await Promise.all([getVenue(id), listPersonGames(id, person), listRecords(id)]);
    const name = details?.members.find((m) => m.profile_id === person)?.name
      ?? details?.guests.find((g) => g.id === person)?.name
      ?? records.find((r) => r.person === person)?.name;
    return { name, games };
  }, [id, person]));
  const stats = useMemo(() => summarize(data?.games ?? []), [data]);

  const back = <BackLink href={`/venues/${id}/players`}>Players</BackLink>;
  if (!data?.name) {
    return (
      <PageWrapper>
        {back}
        {data ? <p className="text-sm text-gray-500 text-center py-12">This player is not at this venue.</p>
          : <LoadState error={error} retry={() => void reload()} />}
      </PageWrapper>
    );
  }
  const { games, name } = data;
  const others = [['Against', stats.opponents], ['With', stats.partners]] as const;

  return (
    <PageWrapper>
      {back}
      <div className="flex items-center gap-3 mb-4">
        <Avatar name={name} size="lg" />
        <h1 className="text-xl font-bold text-gray-900 dark:text-white break-words min-w-0">{name}</h1>
      </div>
      {games.length === 0 ? <p className="text-sm text-gray-500 text-center py-8">No games at this venue yet.</p> : (
        <>
          <div className="grid grid-cols-3 gap-2 mb-6">
            <Tile label="Won" value={stats.wins} />
            <Tile label="Lost" value={stats.losses} />
            <Tile label="Win rate" value={`${winRate(stats)}%`} />
            <Tile label={stats.streak!.won ? 'Wins in a row' : 'Losses in a row'} value={stats.streak!.length} />
            <Tile label="Best win streak" value={stats.bestStreak} />
            <Tile label="Games" value={games.length} />
          </div>

          <Section title="By game">
            <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700" data-testid="by-game">
              {stats.byGame.map((g) => <RecordRow key={g.name} name={g.name} record={g} />)}
            </Card>
          </Section>
          {others.map(([title, list]) => list.length > 0 && (
            <Section key={title} title={title}>
              <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700" data-testid={title.toLowerCase()}>
                {list.map((o) => <RecordRow key={o.person} name={o.name} href={`/venues/${id}/players/${o.person}`} record={o} />)}
              </Card>
            </Section>
          ))}

          <Section title="History">
            <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
              {games.slice(0, shown).map((g) => (
                <Link key={g.game_id} href={`/venues/${id}/events/${g.event_id}`} className="flex items-center gap-3 p-4">
                  <span className={`w-6 h-6 shrink-0 rounded flex items-center justify-center text-xs font-bold text-white ${g.won ? 'bg-green-600' : 'bg-gray-500'}`}>
                    {g.won ? 'W' : 'L'}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-gray-900 dark:text-white">
                      {g.partners.length > 0 && `with ${g.partners.map((p) => p.name).join(', ')} `}v {g.opponents.map((o) => o.name).join(' & ')}
                    </span>
                    <span className="block truncate text-xs text-gray-500">
                      {g.game} · {g.event_name ?? KIND_LABELS[g.kind]} · {formatDateTime(g.at)}
                    </span>
                  </span>
                  <span className="text-sm tabular-nums text-gray-600 dark:text-gray-300">{g.score}–{g.other_score}</span>
                </Link>
              ))}
            </Card>
          </Section>
          {games.length > shown && (
            <Button variant="secondary" className="w-full" onClick={() => setShown(shown + PAGE)}>Show Older</Button>
          )}
        </>
      )}
    </PageWrapper>
  );
}
