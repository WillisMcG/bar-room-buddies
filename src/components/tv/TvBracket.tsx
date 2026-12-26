import { isBye, isReady, type BracketRound } from '@/lib/venues/bracket';
import type { EventDetail, EventGame } from '@/lib/venues/events';
import FitName from './FitName';
import { Players } from './parts';

function GameBox({ event, game }: { event: EventDetail; game: EventGame }) {
  if (isBye(game)) {
    const entry = game.sides.find((s) => s.entry !== null);
    return <div className="w-full rounded-lg border-2 border-dashed border-gray-700 px-3 py-2 text-lg text-gray-400"><FitName>{entry ? `${entry.name}, no game` : 'No game'}</FitName></div>;
  }
  const started = game.racks.length > 0;
  const table = event.tables.find((t) => t.id === game.table_id);
  const playing = isReady(game) && (Boolean(table) || started);
  return (
    <div className={`relative w-full rounded-lg border-2 ${playing ? 'border-green-500 bg-green-950' : isReady(game) ? 'border-gray-500 bg-gray-900' : 'border-gray-700 bg-gray-900'}`}>
      {playing && (
        <span className="absolute -top-3 left-1/2 max-w-[60%] -translate-x-1/2 truncate rounded-full bg-green-600 px-2 text-sm font-bold leading-5">{table?.name ?? 'Playing'}</span>
      )}
      {game.sides.map((s) => (
        <div key={s.side} className={`flex h-8 items-center gap-2 px-3 text-xl font-semibold leading-none ${s.side === 2 ? 'border-t border-gray-700' : ''} ${
          s.won ? 'text-green-400' : s.won === false ? 'text-gray-400' : s.name ? '' : 'text-gray-500'
        }`}>
          <FitName>{s.name ?? 'To be decided'}</FitName>
          <Players event={event} entry={s.entry} className="min-w-0 max-w-[50%] flex-1 text-right text-base opacity-70" />
          {started && <span className="tabular-nums">{s.score}</span>}
        </div>
      ))}
    </div>
  );
}

/** A bracket that fills the space it has. Each game is level with the two that lead to it. */
export default function TvBracket({ event, rounds }: { event: EventDetail; rounds: BracketRound[] }) {
  return (
    <div className="flex h-full gap-10">
      {rounds.map((round, r) => {
        const next = rounds[r + 1]?.games.length;
        const merges = next !== undefined && next < round.games.length;
        return (
          <div key={round.title} className="flex min-w-0 max-w-[30rem] flex-1 flex-col">
            <h2 className="mb-1 truncate text-center text-lg font-bold text-gray-400">{round.title}</h2>
            <div className="flex min-h-0 flex-1 flex-col">
              {round.games.map((game, i) => (
                <div key={game.id} className="relative flex min-h-0 flex-1 items-center">
                  <GameBox event={event} game={game} />
                  {r > 0 && <span className="absolute right-full top-1/2 w-5 border-t-2 border-gray-600" />}
                  {next !== undefined && (merges ? (
                    <span className={`absolute left-full w-5 border-r-2 border-gray-600 ${i % 2 === 0 ? 'bottom-0 top-1/2 border-t-2' : 'bottom-1/2 top-0 border-b-2'}`} />
                  ) : <span className="absolute left-full top-1/2 w-5 border-t-2 border-gray-600" />)}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
