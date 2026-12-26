import { Trophy } from 'lucide-react';
import { isBye, isReady, rowsOf, type BracketRound } from '@/lib/venues/bracket';
import { playersOf, type EventDetail, type EventGame } from '@/lib/venues/events';
import FitName from './FitName';
import { Players } from './parts';

interface BoxProps {
  event: EventDetail;
  game: EventGame;
  /** Shorter, for when there are many on one screen. */
  small?: boolean;
  /** Puts the players under a team's name instead of next to it. */
  stacked?: boolean;
}

function GameBox({ event, game, small, stacked }: BoxProps) {
  if (isBye(game)) {
    const entry = game.sides.find((s) => s.entry !== null);
    return <div className="w-full rounded-lg border-2 border-dashed border-gray-700 px-3 py-2 text-lg text-gray-400"><FitName>{entry ? `${entry.name}, no game` : 'No game'}</FitName></div>;
  }
  const started = game.racks.length > 0;
  const table = event.tables.find((t) => t.id === game.table_id);
  const playing = isReady(game) && (Boolean(table) || started);
  const tag = playing ? table?.name ?? 'Playing' : game.turn === 1 ? 'Up next' : null;
  const tall = stacked && !small && event.entries.some((e) => playersOf(event, e.entry));
  const height = small ? 'h-[1.6rem] text-lg' : tall ? 'h-9 text-lg' : 'h-8 text-xl';
  return (
    <div className={`relative w-full rounded-lg border-2 ${playing ? 'border-green-500 bg-green-950' : isReady(game) ? 'border-gray-500 bg-gray-900' : 'border-gray-700 bg-gray-900'}`}>
      {tag && (
        <span className={`absolute left-1/2 max-w-[60%] -translate-x-1/2 truncate rounded-full px-2 font-bold ${
          small || tall ? '-top-[0.7rem] text-xs leading-4' : '-top-3 text-sm leading-5'} ${playing ? 'bg-green-600' : 'bg-gray-600'}`}>{tag}</span>
      )}
      {game.sides.map((s) => (
        <div key={s.side} className={`flex items-center gap-2 px-3 font-semibold leading-none ${height} ${s.side === 2 ? 'border-t border-gray-700' : ''} ${
          s.won ? 'text-green-400' : s.won === false ? 'text-gray-400' : s.name ? '' : 'text-gray-500'
        }`}>
          {stacked ? (
            <div className="min-w-0 flex-1">
              <div><FitName>{s.name ?? 'To be decided'}</FitName></div>
              {!small && <Players event={event} entry={s.entry} className="text-sm !leading-none opacity-70" />}
            </div>
          ) : (
            <>
              <FitName>{s.name ?? 'To be decided'}</FitName>
              <Players event={event} entry={s.entry} className="min-w-0 max-w-[50%] flex-1 text-right text-base opacity-70" />
            </>
          )}
          {started && <span className="tabular-nums">{s.score}</span>}
        </div>
      ))}
    </div>
  );
}

/** A bracket that fills the space it has. Each game is level with the two that lead to it. */
export default function TvBracket({ event, rounds, wide, ...box }: Omit<BoxProps, 'game'> & {
  rounds: BracketRound[];
  /** Always uses the whole width, so the last round ends at the edge. */
  wide?: boolean;
}) {
  return (
    <div className="flex h-full gap-10">
      {rounds.map((round, r) => {
        const next = rounds[r + 1]?.games.length;
        const merges = next !== undefined && next < round.games.length;
        return (
          <div key={round.title} className={`flex min-w-0 flex-1 flex-col ${wide ? '' : 'max-w-[30rem]'}`}>
            <h2 className="mb-1 truncate text-center text-lg font-bold text-gray-400">{round.title}</h2>
            <div className="flex min-h-0 flex-1 flex-col">
              {round.games.map((game, i) => (
                <div key={game.id} className="relative flex min-h-0 flex-1 items-center">
                  <GameBox event={event} game={game} {...box} />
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

export function SideLabel({ side }: { side: 'winners' | 'losers' }) {
  return (
    <p className={`flex w-10 shrink-0 rotate-180 items-center justify-center rounded-lg text-xl font-black uppercase tracking-widest [writing-mode:vertical-rl] ${
      side === 'winners' ? 'bg-green-700' : 'bg-orange-700'
    }`}>
      {side === 'winners' ? 'Winners' : 'Losers'}
    </p>
  );
}

/**
 * Double elimination: the winners side above the losers side, and lines from
 * both to the grand final. The bottom right corner is left to the QR code.
 */
export function TvBothSides({ event, winners, losers, finals }: {
  event: EventDetail;
  winners: BracketRound[];
  losers: BracketRound[];
  finals: EventGame[];
}) {
  const rows = [rowsOf(winners), rowsOf(losers)];
  const box = { event, small: rows[0] + rows[1] > 6, stacked: true };
  const line = 'absolute border-gray-600';
  return (
    // Half a row more on each side, for the names of the rounds
    <div data-testid="tv-both-sides" className="grid h-full grid-cols-[minmax(0,1fr)] gap-4" style={{ gridTemplateRows: rows.map((n) => `minmax(0, ${n + 0.5}fr)`).join(' ') }}>
      <section className="flex min-h-0">
        <SideLabel side="winners" />
        <div className="ml-4 min-w-0 flex-1"><TvBracket {...box} rounds={winners} wide /></div>
        {/* As far down as the names of the rounds, to be level with the games */}
        <div className="relative mt-8 w-10 shrink-0">
          <span className={`${line} left-0 right-0 top-1/2 border-t-2`} />
          <span className={`${line} -bottom-4 left-1/2 top-1/2 border-l-2`} />
        </div>
        <div className="relative mt-8 flex w-60 shrink-0 items-center">
          <div className="absolute inset-x-0 bottom-[calc(50%+3.25rem)] flex items-center justify-center gap-2 text-2xl font-black text-yellow-400">
            <Trophy className="h-8 w-8" /> Grand final
          </div>
          <GameBox {...box} small={false} game={finals[0]} />
          {finals[1] && (
            <div className="absolute inset-x-0 top-[calc(50%+2.75rem)]">
              <p className="mb-3 text-center text-xl font-black text-yellow-400">Second final</p>
              <GameBox {...box} small={false} game={finals[1]} />
            </div>
          )}
        </div>
      </section>
      <section className="flex min-h-0">
        <SideLabel side="losers" />
        <div className="ml-4 min-w-0 flex-1"><TvBracket {...box} rounds={losers} wide /></div>
        <div className="relative w-10 shrink-0">
          {/* The middle of the games is 1rem below the middle of the section */}
          <span className={`${line} bottom-[calc(50%-1rem)] left-1/2 top-0 border-l-2`} />
          <span className={`${line} bottom-[calc(50%-1rem)] left-0 right-1/2 border-b-2`} />
        </div>
        <div className="w-60 shrink-0" />
      </section>
    </div>
  );
}
