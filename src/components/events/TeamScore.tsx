import type { EventDetail, SideNumber } from '@/lib/venues/events';

export const TEAM_COLORS: Record<SideNumber, string> = {
  1: 'text-sky-600 dark:text-sky-400',
  2: 'text-orange-600 dark:text-orange-400',
};

/** Team round robin: a team's total, then what each of its players scored. */
export default function TeamScore({ event, team, large = false }: { event: EventDetail; team: SideNumber; large?: boolean }) {
  const { points, wins } = event.totals![team - 1];
  const players = event.entries.find((e) => e.entry === team)?.players ?? [];
  return (
    <div className="min-w-0 px-3" data-testid={`team-score-${team}`}>
      <div className="text-center">
        <p className={`font-semibold ${large ? 'text-3xl' : 'text-sm'} ${TEAM_COLORS[team]}`}>Team {team}</p>
        <p data-testid={`points-${team}`} className={`font-bold tabular-nums text-gray-900 dark:text-white ${large ? 'text-8xl leading-none my-2' : 'text-4xl'}`}>
          {points}
        </p>
        <p className={`text-gray-500 dark:text-gray-400 ${large ? 'text-xl' : 'text-xs'}`}>{wins} win{wins === 1 ? '' : 's'}</p>
      </div>
      <ul className={large ? `mt-5 ${players.length > 8 ? 'space-y-1 text-xl' : 'space-y-3 text-3xl'}` : 'mt-2 space-y-1 text-sm'}>
        {players.map((p, i) => (
          <li key={i} data-testid="team-player" className="flex justify-between gap-2 text-gray-900 dark:text-white">
            <span className="min-w-0 truncate">{p.name}</span>
            <span className="font-semibold tabular-nums">{p.points}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
