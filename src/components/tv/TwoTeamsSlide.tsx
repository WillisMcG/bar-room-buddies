import { hasFinalScore, type EventDetail, type SideNumber } from '@/lib/venues/events';
import { tableRecords } from '@/lib/venues/open-table';
import { TEAM_COLORS } from '@/components/events/TeamScore';
import FitName from './FitName';
import { FooterCard, Names, Panel, TEAM_TONES, Versus, nameOf } from './parts';

const games = (count: number) => `${count} game${count === 1 ? '' : 's'} won`;

/** The same two teams all night: everything they have scored, added up. */
export function TwoTeamsSlide({ event }: { event: EventDetail }) {
  const records = tableRecords(event);
  return (
    <Versus>
      {event.state!.table.map((entry, i) => {
        const record = records.find((r) => r.entry === entry);
        const side = (i + 1) as SideNumber;
        return (
          <Panel key={entry} tone={TEAM_TONES[side]} data-testid={`tv-team-${side}`} className="flex flex-col items-center justify-center gap-3 px-10 py-4 text-center">
            <Names event={event} entry={entry} />
            <p className="text-[8.5rem] font-black leading-none tabular-nums">{record?.points ?? 0}</p>
            <p className="text-3xl font-bold text-gray-300">{games(record?.wins ?? 0)}</p>
          </Panel>
        );
      })}
    </Versus>
  );
}

/** The last few games. */
export function twoTeamsFooter(event: EventDetail) {
  const last = event.games.slice(-3).reverse();
  if (last.length === 0) return <FooterCard wide label="First game">Scores add up all night</FooterCard>;
  const { table } = event.state!;
  return (
    <>
      {last.map((game, i) => (
        <FooterCard key={game.id} label={i === 0 ? `Last game (${game.position})` : `Game ${game.position}`} tone={i === 0 ? 'green' : 'plain'}>
          {table.map((entry, side) => {
            const result = game.sides.find((s) => s.entry === entry);
            return (
              <div key={entry} className={`flex items-center justify-between gap-3 text-2xl ${result?.won ? TEAM_COLORS[(side + 1) as SideNumber] : 'text-gray-400'}`}>
                <div className="min-w-0 flex-1"><FitName>{nameOf(event, entry)}</FitName></div>
                {hasFinalScore(event) && <span className="tabular-nums">{result?.score}</span>}
              </div>
            );
          })}
        </FooterCard>
      ))}
    </>
  );
}
