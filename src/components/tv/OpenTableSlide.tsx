import { Crown, Flame } from 'lucide-react';
import { ROTATIONS, playersOf, type EventDetail } from '@/lib/venues/events';
import { kingOf, longestRun, tableRecords } from '@/lib/venues/open-table';
import FitName from './FitName';
import { FooterCard, Names, Panel, Players, Versus, nameOf } from './parts';

const wins = (count: number) => `${count} win${count === 1 ? '' : 's'}`;

function Line({ event }: { event: EventDetail }) {
  const { queue } = event.state!;
  // Team names need room for the players under them
  const most = queue.some((entry) => playersOf(event, entry)) ? 5 : 6;
  const shown = queue.length > most ? queue.slice(0, most - 1) : queue;
  return (
    <Panel className="flex flex-col p-4">
      <h2 className="mb-2 text-xl font-bold text-gray-400">In line</h2>
      {queue.length === 0 && <p className="my-auto text-center text-2xl text-gray-400">Nobody waiting</p>}
      <ol className="flex min-h-0 flex-1 flex-col gap-1.5">
        {shown.map((entry, i) => (
          <li key={entry} className={`flex max-h-16 min-h-0 flex-1 items-center gap-3 rounded-lg px-3 text-2xl font-bold leading-tight ${i === 0 ? 'bg-green-700' : 'bg-gray-800/80'}`}>
            <span className={`w-6 shrink-0 text-center tabular-nums ${i === 0 ? 'text-white' : 'text-gray-400'}`}>{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div><FitName>{nameOf(event, entry)}</FitName></div>
              <Players event={event} entry={entry} className="text-base" />
            </div>
          </li>
        ))}
        {queue.length > shown.length && <li className="flex max-h-14 flex-1 items-center px-3 text-xl text-gray-400">and {queue.length - shown.length} more</li>}
      </ol>
    </Panel>
  );
}

export function OpenTableSlide({ event }: { event: EventDetail }) {
  const { table } = event.state!;
  const king = kingOf(event);
  const records = tableRecords(event);
  // The king is always on the left
  const sides = king && table[1] === king.entry ? [table[1], table[0]] : table;
  const side = (entry: number) => {
    const isKing = entry === king?.entry;
    return (
      <Panel tone={isKing ? 'gold' : 'plain'} data-testid={isKing ? 'tv-king' : 'tv-side'} className="flex flex-col items-center justify-center gap-4 px-8 py-4 text-center">
        {isKing ? (
          <div className="text-yellow-400">
            <Crown className="mx-auto h-20 w-20" fill="currentColor" />
            <p className="text-2xl font-black uppercase tracking-widest">King</p>
          </div>
        ) : king && <p className="text-2xl font-black uppercase tracking-widest text-gray-400">Challenger</p>}
        <Names event={event} entry={entry} />
        {event.games.length > 0 && <p className="flex items-center gap-2 text-2xl font-semibold text-gray-300">
          {isKing && king.streak > 1 ? <><Flame className="h-8 w-8 text-orange-500" fill="currentColor" />{king.streak} in a row</> : wins(records.find((r) => r.entry === entry)?.wins ?? 0)}
        </p>}
      </Panel>
    );
  };
  return (
    <div className="grid h-full grid-cols-[1fr_21rem] gap-6">
      <Versus>{side(sides[0])}{side(sides[1])}</Versus>
      <Line event={event} />
    </div>
  );
}

/** The night's leaders. Before the first game, how it works. */
export function openTableFooter(event: EventDetail) {
  const { rotation } = event.state!;
  if (event.games.length === 0) {
    return <FooterCard wide label="First game">{ROTATIONS.find((r) => r.value === rotation)?.hint}</FooterCard>;
  }
  const best = rotation === 'king_of_table' ? longestRun(event) : null;
  const leaders = tableRecords(event).filter((r) => r.wins > 0).slice(0, best && best.streak > 1 ? 3 : 4);
  return (
    <>
      {leaders.map((r, i) => (
        <FooterCard key={r.entry} label={i === 0 ? 'Most wins' : `#${i + 1}`} tone={i === 0 ? 'green' : 'plain'}>
          <div><FitName>{r.name}</FitName></div>
          <Players event={event} entry={r.entry} />
          <p className="text-xl font-semibold tabular-nums text-gray-300">{wins(r.wins)}, {r.losses} loss{r.losses === 1 ? '' : 'es'}</p>
        </FooterCard>
      ))}
      {best && best.streak > 1 && (
        <FooterCard label="Longest run" tone="gold" icon={<Flame className="h-5 w-5" fill="currentColor" />}>
          <div><FitName>{nameOf(event, best.entry)}</FitName></div>
          <Players event={event} entry={best.entry} />
          <p className="text-xl font-semibold text-gray-300">{best.streak} in a row</p>
        </FooterCard>
      )}
    </>
  );
}
