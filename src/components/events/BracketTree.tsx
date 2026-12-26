import Link from 'next/link';
import { isBye, isReady, type BracketRound } from '@/lib/venues/bracket';
import { playersOf, type EventDetail, type EventGame } from '@/lib/venues/events';
import TeamPlayers from './TeamPlayers';

function GameCard({ event, game, href }: { event: EventDetail; game: EventGame; href?: string }) {
  if (isBye(game)) {
    const entry = game.sides.find((s) => s.entry !== null);
    return (
      <div className="w-full rounded-md border border-dashed border-gray-300 dark:border-gray-700 px-2 py-1.5 text-xs text-gray-500 truncate">
        {entry ? `${entry.name}, no game` : 'No game'}
      </div>
    );
  }
  const ready = isReady(game);
  const started = game.racks.length > 0;
  const table = event.tables.find((t) => t.id === game.table_id);
  const waiting = event.tables.length > 0 && !table && !started;
  const card = (
    <span className={`block w-full rounded-md border bg-white dark:bg-gray-800 overflow-hidden ${
      ready && !waiting ? 'border-green-600' : 'border-gray-200 dark:border-gray-700'
    }`}>
      {game.sides.map((s) => (
        <span key={s.side} className={`flex items-center gap-1.5 px-2 min-h-[1.75rem] text-xs ${s.side === 2 ? 'border-t border-gray-100 dark:border-gray-700' : ''}`}>
          <span className="w-4 shrink-0 text-right tabular-nums text-gray-400">{s.entry ?? ''}</span>
          <span className={`min-w-0 flex-1 truncate ${s.won ? 'font-bold text-green-700 dark:text-green-400' : s.name ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
            {s.name ?? 'To be decided'}
            <TeamPlayers event={event} entry={s.entry} className="truncate pb-0.5 !text-[10px] leading-tight" />
          </span>
          {started && <span className={`tabular-nums ${s.won ? 'font-bold text-green-700 dark:text-green-400' : 'text-gray-500'}`}>{s.score}</span>}
        </span>
      ))}
      {ready && (
        <span className={`block truncate px-1 text-[10px] font-semibold text-center py-0.5 ${
          waiting ? 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' : 'bg-green-600 text-white'
        }`}>
          {table ? table.name : waiting ? 'Waiting for a table' : started ? 'Playing' : 'Ready to play'}
        </span>
      )}
    </span>
  );
  return href && (ready || game.status === 'completed') ? <Link href={href} className="block w-full" data-testid="bracket-game">{card}</Link> : card;
}

interface BracketProps {
  rounds: BracketRound[];
  event: EventDetail;
  /** Without it, games are not links. */
  hrefOf?: (game: EventGame) => string;
}

/**
 * Rounds side by side. Every game sits in the middle of an equal share of the
 * height, which lines it up with the two games that lead to it.
 */
function BracketColumns({ event, rounds, hrefOf }: BracketProps) {
  const hasTeamNames = event.entries.some((e) => playersOf(event, e.entry));
  return (
    <div className="inline-flex gap-8">
      {rounds.map((round, r) => {
        const next = rounds[r + 1]?.games.length;
        const merges = next !== undefined && next < round.games.length;
        return (
          <div key={round.title} className="w-44 shrink-0 flex flex-col">
            <h3 className="text-xs font-medium text-gray-500 text-center mb-2">{round.title}</h3>
            <div className="flex-1 flex flex-col">
              {round.games.map((game, i) => (
                <div key={game.id} className={`relative flex-1 flex items-center ${hasTeamNames ? 'min-h-[7rem]' : 'min-h-[5.75rem]'}`}>
                  <GameCard event={event} game={game} href={hrefOf?.(game)} />
                  {r > 0 && <span className="absolute right-full top-1/2 w-4 bracket-hline" />}
                  {next !== undefined && (merges ? (
                    <span className={`absolute left-full w-4 border-r-2 border-gray-300 dark:border-gray-600 ${
                      i % 2 === 0 ? 'top-1/2 bottom-0 border-t-2' : 'top-0 bottom-1/2 border-b-2'
                    }`} />
                  ) : <span className="absolute left-full top-1/2 w-4 bracket-hline" />)}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function BracketTree(props: BracketProps) {
  return <div className="overflow-x-auto pb-2 -mx-4 px-4"><BracketColumns {...props} /></div>;
}
