import type { ReactNode } from 'react';
import { Crown, Trophy } from 'lucide-react';
import { TEAM_COLORS } from '@/components/events/TeamScore';
import { bothSides, bracketPages, bracketRounds, isBye, isReady, standings } from '@/lib/venues/bracket';
import {
  KIND_LABELS, formatLabel, inLine, rotationLabel, type EventDetail, type EventGame, type Table,
} from '@/lib/venues/events';
import { kingOf, pairsOf, tableRecords } from '@/lib/venues/open-table';
import type { TvScreen } from '@/lib/venues/tv';
import FitName from './FitName';
import { MatchSlide, matchFooter } from './MatchSlide';
import { ManyTablesSlide, OpenTableSlide, openTableFooter } from './OpenTableSlide';
import { RoundRobinSlide, TopScorers } from './RoundRobinSlide';
import TvBracket, { SideLabel, TvBothSides } from './TvBracket';
import { TwoTeamsSlide, twoTeamsFooter } from './TwoTeamsSlide';
import { FooterCard, Names, Panel, Players, nameOf } from './parts';

export interface Slide {
  key: string;
  /** What a pinned TV stays on: 'tables' or an event's id. */
  topic: string;
  title: string;
  subtitle: string;
  body: ReactNode;
  /** The bottom row, next to the QR code. */
  footer: ReactNode;
  /** Uses the bottom row too, and leaves room for the QR code itself. */
  fills?: boolean;
}

const titleOf = (event: EventDetail) =>
  event.name ?? rotationLabel(event.state?.rotation) ?? KIND_LABELS[event.kind];

/** Where a waiting game will be played, as far as anyone can know. */
const placeFor = (event: EventDetail) => (event.tables.length === 1 ? event.tables[0].name : 'First free table');

interface SideProps {
  event: EventDetail;
  entry: number | null;
  name: string | null;
  score?: number;
  color?: string;
  crown?: boolean;
}

function Side({ event, entry, name, score, color, crown }: SideProps) {
  return (
    <div className={`flex items-center justify-between gap-3 ${color ?? ''}`}>
      {crown && <Crown className="h-8 w-8 shrink-0 text-yellow-400" fill="currentColor" />}
      <div className="min-w-0 flex-1">
        <div><FitName>{name}</FitName></div>
        <Players event={event} entry={entry} className="text-base" />
      </div>
      {score !== undefined && <span className="tabular-nums text-white">{score}</span>}
    </div>
  );
}

function TableCard({ label, tableId, event, game, large }: { label: string; tableId?: string; event?: EventDetail; game?: EventGame; large: boolean }) {
  const state = event?.kind === 'open_table' ? event.state : null;
  const twoTeams = state?.rotation === 'two_teams';
  const totals = twoTeams ? tableRecords(event!) : [];
  // Which of the event's tables this is
  const tables = state ? pairsOf(event!) : [];
  const at = Math.max(tables.findIndex((t) => t.id === tableId), 0);
  const king = state && kingOf(event!, at)?.entry;
  return (
    <Panel data-testid="tv-table" tone={game || state ? 'green' : 'plain'} className="flex flex-col overflow-hidden p-4">
      <p className="flex items-baseline justify-between gap-3">
        <span className={`truncate font-black text-green-400 ${large ? 'text-3xl' : 'text-2xl'}`}>{label}</span>
        {event && <span className="truncate text-lg text-gray-300">{event.kind === 'match' ? `${event.game}, ${formatLabel(event.format, event.target)}` : titleOf(event)}</span>}
      </p>
      <div className={`my-auto font-bold ${large ? 'space-y-2 text-4xl leading-snug' : 'text-2xl'}`}>
        {game && game.sides.map((s) => (
          <Side
            key={s.side}
            event={event!}
            entry={s.entry}
            name={s.name}
            score={event!.format === 'single' ? undefined : s.score}
            color={event!.kind === 'team_round_robin' ? TEAM_COLORS[s.side] : undefined}
          />
        ))}
        {state && tables[at].sides.map((entry) => <Side key={entry} event={event!} entry={entry} name={nameOf(event!, entry)} crown={entry === king} score={totals.find((t) => t.entry === entry)?.points} />)}
        {!game && !state && <p className="text-center text-gray-500">Free</p>}
      </div>
      {state && !twoTeams && (
        <p className={`break-words leading-snug text-gray-300 ${large ? 'text-xl' : 'text-base'}`}>
          {state.queue.length > 0 ? `Next: ${state.queue.slice(0, large ? 3 : 1).map((entry) => nameOf(event!, entry)).join(', ')}` : 'Nobody waiting'}
        </p>
      )}
    </Panel>
  );
}

const columnsFor = (count: number) => (count <= 3 ? count : count === 4 ? 2 : count <= 6 ? 3 : 4);

/** Card tables come and go with their games, so a free one is not shown. */
const shownTables = (data: TvScreen) => data.tables.filter((table) => table.sport !== 'cards'
  || data.events.some((e) => e.status === 'active' && e.tables.some((t) => t.id === table.id)));

function TablesSlide({ data }: { data: TvScreen }) {
  const live = data.events.filter((e) => e.status === 'active');
  const tables = shownTables(data);
  const onTable = (table: Table) => {
    for (const event of live) {
      const game = event.games.find((g) => g.table_id === table.id);
      if (game || (event.kind === 'open_table' && event.tables.some((t) => t.id === table.id))) return { event, game };
    }
    return {};
  };
  // Matches and open tables that were started without picking a table
  const loose = live.filter((e) => e.tables.length === 0 && (e.kind === 'open_table' || e.kind === 'match'));
  const count = tables.length + loose.length;
  if (count === 0) return <p className="flex h-full items-center justify-center text-5xl font-bold text-gray-300">No games on right now</p>;
  return (
    <div className="grid h-full auto-rows-fr gap-4" style={{ gridTemplateColumns: `repeat(${columnsFor(count)}, minmax(0, 1fr))` }}>
      {tables.map((table) => <TableCard key={table.id} tableId={table.id} large={count <= 3} label={table.name} {...onTable(table)} />)}
      {loose.map((event) => <TableCard key={event.id} large={count <= 3} label={event.state?.rotation === 'two_teams' ? event.game : KIND_LABELS[event.kind]} event={event} game={event.games.find((g) => g.status === 'scheduled')} />)}
    </div>
  );
}

/** A game in the bottom row. */
function GameCard({ label, event, game, playing = false }: { label: string; event: EventDetail; game: EventGame; playing?: boolean }) {
  return (
    <FooterCard label={label} tone={playing ? 'green' : 'plain'}>
      {game.sides.map((s) => (
        <Side
          key={s.side}
          event={event}
          entry={s.entry}
          name={s.name}
          score={playing && event.format !== 'single' ? s.score : undefined}
          color={event.kind === 'team_round_robin' ? TEAM_COLORS[s.side] : undefined}
        />
      ))}
    </FooterCard>
  );
}

function NextGames({ games }: { games: { event: EventDetail; game: EventGame }[] }) {
  return (
    <>
      {games.map(({ event, game }, i) => (
        <GameCard key={game.id} event={event} game={game} label={`${i === 0 ? 'Up next' : 'Then'}${event.tables.length > 0 ? `: ${placeFor(event)}` : ''}`} />
      ))}
    </>
  );
}

function tablesFooter(data: TvScreen) {
  const next = data.events.filter((e) => e.status === 'active')
    .flatMap((event) => inLine(event.games).map((game) => ({ event, game })))
    .sort((a, b) => a.game.turn! - b.game.turn!);
  return next.length > 0 ? <NextGames games={next.slice(0, 4)} />
    : shownTables(data).length > 0 ? <p className="self-center text-2xl text-gray-300">Nobody waiting for a table</p> : null;
}

/** What is on each table, then who is next. */
function tournamentFooter(event: EventDetail) {
  if (event.status !== 'active') {
    return standings(event).slice(1, 5).map(({ place, entry }) => (
      <FooterCard key={entry} label={place === 2 ? '2nd place' : place === 3 ? '3rd place' : `${place}th place`}>
        <div><FitName>{nameOf(event, entry)}</FitName></div>
        <Players event={event} entry={entry} />
      </FooterCard>
    ));
  }
  const hasTables = event.tables.length > 0;
  const now = (hasTables ? event.tables.flatMap((t) => event.games.find((g) => g.table_id === t.id) ?? [])
    : event.games.filter((g) => g.status === 'scheduled' && g.racks.length > 0)).slice(0, 4);
  const next = hasTables ? inLine(event.games) : event.games.filter((g) => isReady(g) && g.racks.length === 0);
  return (
    <>
      {now.map((g) => <GameCard key={g.id} event={event} game={g} playing label={event.tables.find((t) => t.id === g.table_id)?.name ?? 'Playing'} />)}
      <NextGames games={next.slice(0, now.length > 3 ? 1 : 2).map((game) => ({ event, game }))} />
    </>
  );
}

function tournamentSlides(event: EventDetail): Slide[] {
  const { winners, losers, finals } = bracketRounds(event.games);
  const final = finals[finals.length - 1];
  const real = event.games.filter((g) => !isBye(g));
  const subtitle = `${event.game}, ${formatLabel(event.format, event.target)}`;
  const progress = `${real.filter((g) => g.status === 'completed').length} of ${real.length} games played`;
  const sides = final && !event.winner ? bothSides(winners, losers) : null;
  const parts: { label: string; body: ReactNode; fills?: boolean }[] = sides ? [
    { label: 'Double elimination', body: <TvBothSides event={event} {...sides} finals={finals} />, fills: true },
  ] : [
    ...bracketPages(winners).map((rounds) => ({ label: final ? 'Winners side' : '', rounds })),
    ...bracketPages(losers).map((rounds) => ({ label: 'Losers side', rounds })),
    // Leaves out the parts nobody has reached yet
  ].filter(({ rounds }) => rounds.some((r) => r.games.some((g) => g.sides.some((s) => s.entry !== null))))
    .map(({ label, rounds }) => ({
      label,
      body: label ? (
        <div className="flex h-full gap-4">
          <SideLabel side={label === 'Losers side' ? 'losers' : 'winners'} />
          <div className="min-w-0 flex-1"><TvBracket event={event} rounds={rounds} /></div>
        </div>
      ) : <TvBracket event={event} rounds={rounds} />,
    }));
  if (final && final.sides.every((s) => s.entry !== null)) {
    parts.push({ label: finals.length > 1 ? 'Second final' : 'Grand final', body: <MatchSlide event={event} game={final} /> });
  }
  return parts.map(({ label, body, fills }, i) => ({
    key: `${event.id}-${i}`,
    topic: event.id,
    title: titleOf(event),
    subtitle: [label, subtitle, event.winner ? '' : progress].filter(Boolean).join(' · '),
    body: event.winner ? (
      <div className="grid h-full grid-cols-[22rem_1fr] gap-8">
        <Panel tone="gold" className="flex flex-col items-center justify-center gap-4 p-6 text-center">
          <Trophy className="h-28 w-28 text-yellow-400" />
          <p className="text-2xl font-black uppercase tracking-widest text-yellow-400">Winner</p>
          <Names event={event} entry={event.winner} />
        </Panel>
        <div className="min-h-0 min-w-0">{body}</div>
      </div>
    ) : body,
    fills,
    footer: tournamentFooter(event),
  }));
}

function roundRobinFooter(event: EventDetail) {
  if (event.status !== 'active') return <TopScorers event={event} />;
  const next = event.tables.length > 0 ? inLine(event.games) : event.games.filter((g) => g.status === 'scheduled');
  return <NextGames games={next.slice(0, 4).map((game) => ({ event, game }))} />;
}

function eventSlides(event: EventDetail): Slide[] {
  if (event.kind === 'tournament') return tournamentSlides(event);
  const where = event.tables.length > 2 ? `${event.tables.length} tables` : event.tables.map((t) => t.name).join(', ');
  const slide = { key: event.id, topic: event.id, title: titleOf(event), subtitle: [event.game, where].filter(Boolean).join(' · ') };
  if (event.kind === 'team_round_robin') {
    return [{ ...slide, subtitle: event.game, body: <RoundRobinSlide event={event} />, footer: roundRobinFooter(event) }];
  }
  if (event.state?.rotation === 'two_teams') return [{ ...slide, body: <TwoTeamsSlide event={event} />, footer: twoTeamsFooter(event) }];
  if (event.kind === 'open_table') return [{ ...slide, body: event.state!.table.length > 2 ? <ManyTablesSlide event={event} /> : <OpenTableSlide event={event} />, footer: openTableFooter(event) }];
  const game = event.games[0];
  return game ? [{ ...slide, body: <MatchSlide event={event} game={game} />, footer: matchFooter(event, game) }] : [];
}

/** Everything the TV can show now. */
export function slidesFor(data: TvScreen): Slide[] {
  const slides = data.events.flatMap(eventSlides);
  // With one table, the event on it already says it all
  if (shownTables(data).length > 1 || slides.length === 0 || data.pinned === 'tables') {
    slides.unshift({ key: 'tables', topic: 'tables', title: 'Tables', subtitle: '', body: <TablesSlide data={data} />, footer: tablesFooter(data) });
  }
  const pinned = slides.filter((s) => s.topic === data.pinned);
  return pinned.length > 0 ? pinned : slides;
}
