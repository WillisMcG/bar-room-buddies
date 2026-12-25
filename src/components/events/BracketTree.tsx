import Link from 'next/link';
import { isBye, isReady, type BracketRound } from '@/lib/venues/bracket';
import type { EventGame } from '@/lib/venues/events';

function GameCard({ game, href }: { game: EventGame; href: string }) {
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
  const card = (
    <span className={`block w-full rounded-md border bg-white dark:bg-gray-800 overflow-hidden ${
      ready ? 'border-green-600' : 'border-gray-200 dark:border-gray-700'
    }`}>
      {game.sides.map((s) => (
        <span key={s.side} className={`flex items-center gap-1.5 px-2 h-7 text-xs ${s.side === 2 ? 'border-t border-gray-100 dark:border-gray-700' : ''}`}>
          <span className="w-4 shrink-0 text-right tabular-nums text-gray-400">{s.entry ?? ''}</span>
          <span className={`min-w-0 flex-1 truncate ${s.won ? 'font-bold text-green-700 dark:text-green-400' : s.name ? 'text-gray-900 dark:text-white' : 'text-gray-400'}`}>
            {s.name ?? 'To be decided'}
          </span>
          {started && <span className={`tabular-nums ${s.won ? 'font-bold text-green-700 dark:text-green-400' : 'text-gray-500'}`}>{s.score}</span>}
        </span>
      ))}
      {ready && (
        <span className="block bg-green-600 text-white text-[10px] font-semibold text-center py-0.5">
          {started ? 'Playing' : 'Ready to play'}
        </span>
      )}
    </span>
  );
  return ready || game.status === 'completed' ? <Link href={href} className="block w-full" data-testid="bracket-game">{card}</Link> : card;
}

/**
 * Rounds side by side. Every game sits in the middle of an equal share of the
 * height, which lines it up with the two games that lead to it.
 */
export default function BracketTree({ rounds, hrefOf }: { rounds: BracketRound[]; hrefOf: (game: EventGame) => string }) {
  return (
    <div className="overflow-x-auto pb-2 -mx-4 px-4">
      <div className="inline-flex gap-8">
        {rounds.map((round, r) => {
          const next = rounds[r + 1]?.games.length;
          const merges = next !== undefined && next < round.games.length;
          return (
            <div key={round.title} className="w-44 shrink-0 flex flex-col">
              <h3 className="text-xs font-medium text-gray-500 text-center mb-2">{round.title}</h3>
              <div className="flex-1 flex flex-col">
                {round.games.map((game, i) => (
                  <div key={game.id} className="relative flex-1 flex items-center min-h-[5.75rem]">
                    <GameCard game={game} href={hrefOf(game)} />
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
    </div>
  );
}
