import { formatLabel, type EventDetail, type EventGame } from '@/lib/venues/events';
import FitName from './FitName';
import { FooterCard, Names, Panel, Versus } from './parts';

/** Two sides and the score, as large as they go. */
export function MatchSlide({ event, game }: { event: EventDetail; game: EventGame }) {
  const side = (i: 0 | 1) => {
    const { entry, score } = game.sides[i];
    const ahead = score > game.sides[1 - i].score;
    return (
      <Panel tone={ahead ? 'green' : 'plain'} className="flex flex-col items-center justify-center gap-4 px-10 py-4 text-center">
        <Names event={event} entry={entry!} />
        {event.format !== 'single' && <p className={`text-[9rem] font-black leading-none tabular-nums ${ahead ? 'text-green-400' : ''}`}>{score}</p>}
      </Panel>
    );
  };
  return <Versus>{side(0)}{side(1)}</Versus>;
}

/** Who won each game so far. */
export function matchFooter(event: EventDetail, game: EventGame) {
  if (event.format === 'single') return null;
  const recent = game.racks.slice(-12);
  const first = game.racks.length - recent.length;
  return (
    <FooterCard wide label={formatLabel(event.format, event.target)}>
      {recent.length === 0 ? 'No games finished yet' : (
        <div className="space-y-1">
          {game.sides.map((s) => (
            <div key={s.side} className="flex items-center gap-2 text-xl">
              <span className="w-56 shrink-0"><FitName>{s.name}</FitName></span>
              {recent.map((winner, i) => (
                <span key={i} className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base tabular-nums ${winner === s.side ? 'bg-green-600' : 'bg-gray-800 text-gray-600'}`}>
                  {first + i + 1}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
    </FooterCard>
  );
}
