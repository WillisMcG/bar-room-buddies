import type { ReactNode } from 'react';
import { Trophy } from 'lucide-react';
import { BracketColumns } from '@/components/events/BracketTree';
import TeamScore, { TEAM_COLORS } from '@/components/events/TeamScore';
import JoinQr from '@/components/venues/JoinQr';
import { bracketPages, bracketRounds, isBye, isReady } from '@/lib/venues/bracket';
import {
  KIND_LABELS, formatLabel, inLine, versus, type EventDetail, type EventGame, type Table,
} from '@/lib/venues/events';
import type { TvScreen } from '@/lib/venues/tv';
import Fit from './Fit';

export interface Slide {
  key: string;
  /** What a pinned TV stays on: 'tables' or an event's id. */
  topic: string;
  title: string;
  subtitle: string;
  body: ReactNode;
}

const nameOf = (event: EventDetail, entry: number) => event.entries.find((e) => e.entry === entry)?.name ?? '';
const titleOf = (event: EventDetail) => event.name ?? KIND_LABELS[event.kind];

/** Where a waiting game will be played, as far as anyone can know. */
const placeFor = (event: EventDetail) => (event.tables.length === 1 ? event.tables[0].name : 'First free table');

function Side({ name, score, won, color }: { name: string | null; score?: number; won?: boolean | null; color?: string }) {
  return (
    <p className={`flex justify-between gap-4 ${won ? 'text-green-400' : ''}`}>
      <span className={`min-w-0 truncate ${color ?? ''}`}>{name}</span>
      {score !== undefined && <span className="tabular-nums">{score}</span>}
    </p>
  );
}

function TableCard({ label, event, game, large }: { label: string; event?: EventDetail; game?: EventGame; large: boolean }) {
  const state = event?.kind === 'open_table' ? event.state : null;
  return (
    <div data-testid="tv-table" className={`flex min-h-0 min-w-0 flex-col justify-center overflow-hidden rounded-xl border-2 p-4 ${game || state ? 'border-green-600 bg-gray-900' : 'border-gray-800'}`}>
      <p className="flex justify-between gap-3 text-lg">
        <span className="truncate font-bold text-green-500">{label}</span>
        {event && <span className="truncate text-gray-400">{event.kind === 'match' ? `${event.game}, ${formatLabel(event.format, event.target)}` : titleOf(event)}</span>}
      </p>
      <div className={`mt-2 font-semibold ${large ? 'text-4xl leading-snug' : 'text-2xl'}`}>
        {game && game.sides.map((s) => (
          <Side
            key={s.side}
            name={s.name}
            score={event!.format === 'single' ? undefined : s.score}
            color={event!.kind === 'team_round_robin' ? TEAM_COLORS[s.side] : undefined}
          />
        ))}
        {state && state.table.map((entry) => <Side key={entry} name={nameOf(event!, entry)} />)}
        {!game && !state && <p className="text-gray-500">Free</p>}
      </div>
      {state && (
        <p className="mt-2 truncate text-lg text-gray-400">
          {state.queue.length > 0 ? `Next: ${state.queue.slice(0, 3).map((entry) => nameOf(event!, entry)).join(', ')}` : 'Nobody waiting'}
        </p>
      )}
    </div>
  );
}

const columnsFor = (count: number) => (count <= 1 ? 1 : count <= 6 ? 2 : count <= 12 ? 3 : 4);

function TablesSlide({ data }: { data: TvScreen }) {
  const live = data.events.filter((e) => e.status === 'active');
  const onTable = (table: Table) => {
    for (const event of live) {
      const game = event.games.find((g) => g.table_id === table.id);
      if (game || (event.kind === 'open_table' && event.tables.some((t) => t.id === table.id))) return { event, game };
    }
    return {};
  };
  // Matches and open tables that were started without picking a table
  const loose = live.filter((e) => e.tables.length === 0 && (e.kind === 'open_table' || e.kind === 'match'));
  const next = live.flatMap((event) => inLine(event.games).map((game) => ({ event, game })))
    .sort((a, b) => a.game.turn! - b.game.turn!).slice(0, data.code ? 4 : 8);
  const count = data.tables.length + loose.length;

  return (
    <div className="grid h-full grid-cols-[1fr_20rem] gap-6">
      {count === 0 ? <p className="self-center text-center text-4xl text-gray-400">No games on right now</p> : (
        <div className="grid min-h-0 auto-rows-fr gap-4" style={{ gridTemplateColumns: `repeat(${columnsFor(count)}, minmax(0, 1fr))` }}>
          {data.tables.map((table) => <TableCard key={table.id} large={count <= 6} label={table.name} {...onTable(table)} />)}
          {loose.map((event) => <TableCard key={event.id} large={count <= 6} label={KIND_LABELS[event.kind]} event={event} game={event.games.find((g) => g.status === 'scheduled')} />)}
        </div>
      )}
      <div className="flex min-h-0 flex-col justify-between gap-4 overflow-hidden">
        <div data-testid="tv-next">
          <h2 className="mb-3 text-2xl font-bold">Up next</h2>
          {next.length === 0 && <p className="text-lg text-gray-400">Nobody waiting for a table</p>}
          <ol className="space-y-3">
            {next.map(({ event, game }) => (
              <li key={game.id} className="text-xl">
                <span className="block truncate font-semibold">{versus(game)}</span>
                <span className="block truncate text-base text-gray-400">{placeFor(event)}</span>
              </li>
            ))}
          </ol>
        </div>
        {data.code && (
          <div className="text-center">
            <JoinQr code={data.code} className="mx-auto w-52 overflow-hidden rounded-lg" />
            <p className="mt-2 text-lg">Scan to check in</p>
          </div>
        )}
      </div>
    </div>
  );
}

/** One line under the bracket: what is on each table, and who is next. */
function NowAndNext({ event }: { event: EventDetail }) {
  if (event.status !== 'active') return null;
  const now = event.tables.length > 0 ? event.tables.flatMap((t) => event.games.find((g) => g.table_id === t.id) ?? [])
    : event.games.filter((g) => g.status === 'scheduled' && g.racks.length > 0);
  const next = event.tables.length > 0 ? inLine(event.games) : event.games.filter((g) => isReady(g) && g.racks.length === 0);
  return (
    <div data-testid="tv-strip" className="mt-4 flex gap-3 border-t border-gray-800 pt-4">
      {now.slice(0, 4).map((g) => (
        <div key={g.id} className="min-w-0 flex-1 rounded-lg border-2 border-green-600 px-3 py-2">
          <p className="truncate text-base font-bold text-green-500">{event.tables.find((t) => t.id === g.table_id)?.name ?? 'Playing'}</p>
          <div className="text-lg font-semibold">
            {g.sides.map((s) => <Side key={s.side} name={s.name} score={event.format === 'single' ? undefined : s.score} />)}
          </div>
        </div>
      ))}
      {next.slice(0, 2).map((g, i) => (
        <div key={g.id} className="min-w-0 flex-1 rounded-lg border-2 border-gray-700 px-3 py-2">
          <p className="truncate text-base font-bold text-gray-400">
            {i === 0 ? 'Up next' : 'Then'}{event.tables.length > 0 && `, ${event.tables.length === 1 ? placeFor(event) : placeFor(event).toLowerCase()}`}
          </p>
          <div className="text-lg font-semibold">{g.sides.map((s) => <Side key={s.side} name={s.name} />)}</div>
        </div>
      ))}
    </div>
  );
}

function tournamentSlides(event: EventDetail): Slide[] {
  const { winners, losers, final } = bracketRounds(event.games);
  const real = event.games.filter((g) => !isBye(g));
  const subtitle = `${event.game}, ${formatLabel(event.format, event.target)}`;
  const progress = `${real.filter((g) => g.status === 'completed').length} of ${real.length} games played`;
  const last = final ? [{ title: 'Grand final', games: [final] }] : [];
  const parts = [
    ...bracketPages(winners).map((rounds) => ({ label: final ? 'Winners bracket' : '', rounds })),
    ...bracketPages(losers).map((rounds) => ({ label: 'Losers bracket', rounds })),
    ...(final && final.sides.every((s) => s.entry !== null) ? [{ label: 'Grand final', rounds: last }] : []),
    // Nobody has got that far yet
  ].filter(({ rounds }) => rounds.some((r) => r.games.some((g) => g.sides.some((s) => s.entry !== null))));
  return parts.map(({ label, rounds }, i) => ({
    key: `${event.id}-${i}`,
    topic: event.id,
    title: titleOf(event),
    subtitle: [label, subtitle, event.winner ? '' : progress].filter(Boolean).join(' · '),
    body: (
      <div className="flex h-full flex-col">
        {event.winner && (
          <p className="mb-4 flex items-center justify-center gap-3 text-4xl font-bold">
            <Trophy className="h-10 w-10 text-yellow-500" /> {nameOf(event, event.winner)} wins
          </p>
        )}
        <div className="min-h-0 flex-1"><Fit><BracketColumns rounds={rounds} tables={event.tables} /></Fit></div>
        <NowAndNext event={event} />
      </div>
    ),
  }));
}

function RoundRobinSlide({ event }: { event: EventDetail }) {
  const waiting = event.games.filter((g) => g.status === 'scheduled');
  const hasTables = event.tables.length > 0;
  const now = waiting.filter((g) => g.table_id);
  const next = hasTables ? inLine(event.games) : waiting;
  const pair = (g: EventGame) => g.sides.map((s) => <Side key={s.side} name={s.name} color={TEAM_COLORS[s.side]} />);
  return (
    <div className="grid h-full grid-cols-[1fr_1.1fr_1fr] gap-6">
      <TeamScore event={event} team={1} large />
      <div className="flex min-h-0 flex-col gap-4 overflow-hidden border-x border-gray-800 px-6">
        {event.status !== 'active' ? (
          <p className="my-auto text-center text-5xl font-bold">
            {event.winner && <Trophy className="mx-auto mb-4 h-16 w-16 text-yellow-500" />}
            {event.winner ? `Team ${event.winner} wins` : 'Ended level'}
          </p>
        ) : (
          <>
            {hasTables && event.tables.slice(0, 4).map((t) => {
              const game = now.find((g) => g.table_id === t.id);
              return (
                <div key={t.id} data-testid="tv-table" className={`rounded-xl border-2 px-4 py-3 ${game ? 'border-green-600 bg-gray-900' : 'border-gray-800'}`}>
                  <p className="truncate text-lg font-bold text-green-500">{t.name}</p>
                  <div className="text-2xl font-semibold">{game ? pair(game) : <p className="text-gray-500">{t.in_use ? 'Other game' : 'No game'}</p>}</div>
                </div>
              );
            })}
            {next.length > 0 && (
              <div data-testid="tv-next">
                <h2 className="mb-2 text-xl font-bold text-gray-400">
                  {waiting.some((g) => g.is_decider) ? 'Playoff' : `Up next${hasTables ? `, ${event.tables.length === 1 ? placeFor(event) : placeFor(event).toLowerCase()}` : ''}`}
                </h2>
                <div className="space-y-3 text-xl font-semibold">
                  {next.slice(0, event.tables.length > 2 ? 2 : 3).map((g) => <div key={g.id}>{pair(g)}</div>)}
                </div>
              </div>
            )}
            <p className="mt-auto text-center text-lg text-gray-400">{waiting.length} game{waiting.length === 1 ? '' : 's'} left</p>
          </>
        )}
      </div>
      <TeamScore event={event} team={2} large />
    </div>
  );
}

/** Everything the TV can show now. */
export function slidesFor(data: TvScreen): Slide[] {
  const slides: Slide[] = data.events.flatMap((event) =>
    event.kind === 'tournament' ? tournamentSlides(event)
      : event.kind === 'team_round_robin' ? [{
        key: event.id, topic: event.id, title: titleOf(event), subtitle: event.game, body: <RoundRobinSlide event={event} />,
      }] : []);
  const needsTables = data.tables.length > 0 || slides.length === 0
    || data.events.some((e) => e.kind === 'match' || e.kind === 'open_table');
  if (needsTables) slides.unshift({ key: 'tables', topic: 'tables', title: 'Tables', subtitle: '', body: <TablesSlide data={data} /> });
  const pinned = slides.filter((s) => s.topic === data.pinned);
  return pinned.length > 0 ? pinned : slides;
}
