import { playersOf, type EventDetail } from '@/lib/venues/events';

/** Who is on a team, for under its name. Nothing when the name already says it. */
export default function TeamPlayers({ event, entry, className = '' }: { event: EventDetail; entry: number | null; className?: string }) {
  const players = playersOf(event, entry);
  return players && <span data-testid="team-players" className={`block break-words text-xs font-normal text-gray-500 dark:text-gray-400 ${className}`}>{players}</span>;
}
