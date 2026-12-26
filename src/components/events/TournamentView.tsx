'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronRight, Trophy } from 'lucide-react';
import Card from '@/components/ui/Card';
import Section from '@/components/ui/Section';
import type { EventActions } from '@/hooks/useEvent';
import { bracketRounds, isBye, isReady, standings } from '@/lib/venues/bracket';
import { formatLabel, inLine, type EventDetail, type EventGame } from '@/lib/venues/events';
import BracketTree from './BracketTree';
import EndEvent from './EndEvent';
import EventTables from './EventTables';
import RenamePair from './RenamePair';
import TeamPlayers from './TeamPlayers';

const TABS = [['bracket', 'Bracket'], ['games', 'Games'], ['places', 'Places']] as const;

function GameList({ event, title, games, hrefOf }: { event: EventDetail; title: string; games: EventGame[]; hrefOf: (game: EventGame) => string }) {
  if (games.length === 0) return null;
  return (
    <Section title={title}>
      <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700">
        {games.map((game) => (
          <Link key={game.id} href={hrefOf(game)} data-testid="list-game" className="flex items-center gap-3 p-3">
            <span className="min-w-0 flex-1">
              {game.sides.map((s) => (
                <span key={s.side} className="flex justify-between gap-3 text-sm">
                  <span className="min-w-0">
                    <span className={`block truncate text-gray-900 dark:text-white ${s.won ? 'font-bold' : ''}`}>{s.name}</span>
                    <TeamPlayers event={event} entry={s.entry} />
                  </span>
                  <span className="tabular-nums text-gray-600 dark:text-gray-300">{game.racks.length > 0 ? s.score : ''}</span>
                </span>
              ))}
            </span>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </Link>
        ))}
      </Card>
    </Section>
  );
}

export default function TournamentView({ event, actions }: { event: EventDetail; actions: EventActions }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('bracket');
  const { winners, losers, finals } = bracketRounds(event.games);
  const real = event.games.filter((g) => !isBye(g));
  const done = real.filter((g) => g.status === 'completed');
  const nameOf = (entry: number) => event.entries.find((e) => e.entry === entry)?.name;
  const hrefOf = (game: EventGame) => `/venues/${event.place_id}/events/${event.id}/${game.id}`;
  const places = standings(event);

  return (
    <>
      <h1 className="text-xl font-bold text-gray-900 dark:text-white break-words">{event.name ?? 'Tournament'}</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
        {event.game} · {formatLabel(event.format, event.target)} · {event.bracket === 'double' ? 'Double' : 'Single'} elimination
      </p>

      <Card padding="sm" className="mb-4 text-center">
        {event.winner ? (
          <p className="inline-flex items-center gap-2 font-semibold text-gray-900 dark:text-white">
            <Trophy className="w-5 h-5 text-yellow-500" /> <span>{nameOf(event.winner)} wins the tournament<TeamPlayers event={event} entry={event.winner} /></span>
          </p>
        ) : event.status !== 'active' ? (
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {event.status === 'cancelled' ? 'Discarded. These games do not count.' : 'Ended early, with no winner.'}
          </p>
        ) : (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-2">{done.length} of {real.length} games played</p>
            <div className="h-1.5 rounded-full bg-gray-200 dark:bg-gray-700 overflow-hidden">
              <div className="h-full bg-green-600" style={{ width: `${(done.length / real.length) * 100}%` }} />
            </div>
          </>
        )}
      </Card>
      {actions.error && <p role="alert" className="text-sm text-red-500 text-center mb-4">{actions.error}</p>}

      <EventTables event={event} actions={actions} hrefOf={hrefOf} />

      <div role="tablist" className="grid grid-cols-3 rounded-lg bg-gray-200 dark:bg-gray-800 p-1 mb-4">
        {TABS.map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={tab === value}
            onClick={() => setTab(value)}
            className={`rounded-md py-1.5 text-sm font-medium text-gray-900 dark:text-white ${tab === value ? 'bg-white dark:bg-gray-600 shadow-sm' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'bracket' && (
        <>
          {losers.length === 0 ? <BracketTree event={event} rounds={winners} hrefOf={hrefOf} /> : (
            <>
              <Section title="Winners side"><BracketTree event={event} rounds={winners} hrefOf={hrefOf} /></Section>
              <Section title="Losers side"><BracketTree event={event} rounds={losers} hrefOf={hrefOf} /></Section>
              {finals.length > 0 && (
                <Section title="Grand final">
                  <p className="mb-2 text-xs text-gray-500">
                    {finals.length > 1 ? 'Both have lost once, so the second final decides it.' : 'If the player from the winners side loses, a second final decides it.'}
                  </p>
                  <BracketTree event={event} rounds={finals.map((game, i) => ({ title: i === 0 ? 'Final' : 'Second final', games: [game] }))} hrefOf={hrefOf} />
                </Section>
              )}
            </>
          )}
        </>
      )}
      {tab === 'games' && (
        <>
          {event.tables.length > 0 ? (
            <>
              <GameList event={event} title="On the tables" games={real.filter((g) => g.table_id)} hrefOf={hrefOf} />
              <GameList event={event} title="Up next" games={inLine(real)} hrefOf={hrefOf} />
            </>
          ) : <GameList event={event} title="Ready to play" games={real.filter(isReady)} hrefOf={hrefOf} />}
          <GameList event={event} title="Finished" games={[...done].sort((a, b) => b.completed_at!.localeCompare(a.completed_at!))} hrefOf={hrefOf} />
        </>
      )}
      {tab === 'places' && (
        <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700 mb-6">
          {places.length === 0 && <p className="p-4 text-sm text-gray-500">Nobody is out yet.</p>}
          {places.map(({ place, entry }) => (
            <div key={entry} data-testid="place" className="flex gap-3 px-4 py-3 text-sm">
              <span className="w-6 text-right tabular-nums text-gray-500">{place}</span>
              <span className="min-w-0 font-medium text-gray-900 dark:text-white">
                <span className="block truncate">{nameOf(entry)}</span>
                <TeamPlayers event={event} entry={entry} />
              </span>
            </div>
          ))}
        </Card>
      )}

      <RenamePair event={event} actions={actions} />
      <EndEvent event={event} actions={actions} />
    </>
  );
}
