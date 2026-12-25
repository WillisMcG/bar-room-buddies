import { Trophy } from 'lucide-react';
import { TEAM_COLORS } from '@/components/events/TeamScore';
import { versus, type EventDetail, type SideNumber } from '@/lib/venues/events';
import FitName from './FitName';
import { FooterCard, Panel, TEAM_TONES } from './parts';

/** The team's total, then what each of its players scored. */
function Team({ event, team }: { event: EventDetail; team: SideNumber }) {
  const { points, wins } = event.totals![team - 1];
  const players = event.entries.find((e) => e.entry === team)?.players ?? [];
  const twoColumns = players.length > 6;
  return (
    <Panel tone={TEAM_TONES[team]} data-testid={`team-score-${team}`} className="flex flex-col px-5 py-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className={`text-3xl font-black ${TEAM_COLORS[team]}`}>Team {team}</p>
          <p className="text-xl text-gray-300">{wins} win{wins === 1 ? '' : 's'}</p>
        </div>
        <p data-testid={`points-${team}`} className="text-8xl font-black leading-none tabular-nums">{points}</p>
      </div>
      <ul className={`mt-3 min-h-0 flex-1 ${twoColumns ? 'grid grid-cols-2 gap-x-5 text-xl' : 'flex flex-col text-2xl'}`}>
        {players.map((p, i) => (
          <li key={i} data-testid="team-player" className="flex max-h-14 min-h-0 flex-1 items-center justify-between gap-3 border-t border-white/10 font-semibold leading-tight">
            <FitName>{p.name}</FitName>
            <span className="font-bold tabular-nums">{p.points}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Middle({ event }: { event: EventDetail }) {
  const [one, two] = event.totals!.map((t) => t.points);
  const waiting = event.games.filter((g) => g.status === 'scheduled');
  const decider = waiting.find((g) => g.is_decider);
  if (event.status !== 'active') {
    return (
      <div className="my-auto text-center text-5xl font-black">
        {event.winner && <Trophy className="mx-auto mb-5 h-24 w-24 text-yellow-400" />}
        {event.winner ? <><span className={TEAM_COLORS[event.winner as SideNumber]}>Team {event.winner}</span> wins</> : 'Ended level'}
      </div>
    );
  }
  const tables = event.tables.slice(0, 6);
  return (
    <>
      <p className="text-center text-3xl font-bold">
        {decider ? 'All level!' : one === two ? 'Level' : <><span className={TEAM_COLORS[one > two ? 1 : 2]}>Team {one > two ? 1 : 2}</span> leads by {Math.abs(one - two)}</>}
      </p>
      {one + two > 0 && (
        <div className="flex h-4 shrink-0 gap-1 overflow-hidden rounded-full">
          <span className="bg-sky-500" style={{ width: `${(100 * one) / (one + two)}%` }} />
          <span className="flex-1 bg-orange-500" />
        </div>
      )}
      {decider ? <p className="my-auto text-center text-4xl font-bold">Decider: {versus(decider)}</p> : tables.length === 0 && (
        <p className="my-auto text-center">
          <span className="block text-8xl font-black tabular-nums">{waiting.length}</span>
          <span className="text-2xl text-gray-300">game{waiting.length === 1 ? '' : 's'} left</span>
        </p>
      )}
      {tables.length > 0 && (
        <>
          <div className={`grid min-h-0 flex-1 auto-rows-fr gap-3 ${tables.length > 3 ? 'grid-cols-2' : ''}`}>
            {tables.map((t) => {
              const game = waiting.find((g) => g.table_id === t.id);
              return (
                <Panel key={t.id} data-testid="tv-table" tone={game ? 'green' : 'plain'} className={`flex max-h-36 px-4 leading-tight ${tables.length === 3 ? 'items-center gap-4' : 'flex-col justify-center'}`}>
                  <p className={`truncate font-bold text-green-400 ${tables.length === 3 ? 'w-28 shrink-0 text-lg' : tables.length > 4 ? 'text-sm' : 'text-lg'}`}>{t.name}</p>
                  <div className={`min-w-0 font-bold ${tables.length === 3 ? 'flex-1 text-2xl' : tables.length > 4 ? 'text-lg leading-tight' : tables.length > 2 ? 'text-xl' : 'text-3xl'}`}>
                    {game ? game.sides.map((s) => <div key={s.side} className={TEAM_COLORS[s.side]}><FitName>{s.name}</FitName></div>)
                      : <p className="text-gray-400">{t.in_use ? 'Other game' : 'No game'}</p>}
                  </div>
                </Panel>
              );
            })}
          </div>
          <p className="text-center text-xl text-gray-300">{waiting.length} game{waiting.length === 1 ? '' : 's'} left</p>
        </>
      )}
    </>
  );
}

export function RoundRobinSlide({ event }: { event: EventDetail }) {
  return (
    <div className="grid h-full grid-cols-3 gap-6">
      <Team event={event} team={1} />
      <div className="flex min-h-0 min-w-0 flex-col gap-3"><Middle event={event} /></div>
      <Team event={event} team={2} />
    </div>
  );
}

/** Once it is over: who scored the most. */
export function TopScorers({ event }: { event: EventDetail }) {
  const top = event.entries
    .flatMap((e) => e.players.map((p) => ({ name: p.name, points: p.points ?? 0, team: e.entry as SideNumber })))
    .sort((a, b) => b.points - a.points).slice(0, 4);
  return (
    <>
      {top.map((p, i) => (
        <FooterCard key={i} label={i === 0 ? 'Top scorer' : `#${i + 1}`} tone={i === 0 ? 'gold' : 'plain'}>
          <div className={TEAM_COLORS[p.team]}><FitName>{p.name}</FitName></div>
          <p className="text-xl tabular-nums text-gray-300">{p.points} points</p>
        </FooterCard>
      ))}
    </>
  );
}
