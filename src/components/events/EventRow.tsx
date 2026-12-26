import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import Badge from '@/components/ui/Badge';
import { KIND_LABELS, formatLabel, rotationLabel, type EventSummary, type GameType } from '@/lib/venues/events';
import { formatDateTime } from '@/lib/utils';
import GameIcon from './GameIcon';

export default function EventRow({ placeId, event, types }: { placeId: string; event: EventSummary; types: GameType[] }) {
  const type = types.find((t) => t.name === event.game);
  // Without names to show, the game says what it was: "Euchre King of the Table"
  const kind = type?.sport === 'cards' && event.rotation ? rotationLabel(event.rotation) : KIND_LABELS[event.kind];
  const title = event.sides ? event.sides.map((s) => s.name).join(' v ') : event.name ?? `${event.game} ${kind}`;
  const details = [
    ...(event.sides || event.name ? [event.game] : []),
    event.kind === 'match' ? formatLabel(event.format, event.target)
      : event.rotation === 'two_teams' && event.sides ? event.sides.map((s) => s.score).join(' to ') : `${event.players} players`,
    ...(event.status === 'active' ? [] : [formatDateTime(event.created_at)]),
  ];
  return (
    <Link href={`/venues/${placeId}/events/${event.id}`} className="flex items-center gap-3 p-4">
      <GameIcon type={type} className="h-6 w-6 shrink-0 text-gray-400" />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-sm font-medium text-gray-900 dark:text-white">{title}</span>
        <span className="block text-xs text-gray-500">{details.join(' · ')}</span>
        {event.winner && (
          <span className="block truncate text-xs font-medium text-green-700 dark:text-green-400">
            {event.winner} won{event.sides && event.format !== 'single' &&
              ` ${[...event.sides].sort((a, b) => b.score - a.score).map((s) => s.score).join('–')}`}
          </span>
        )}
      </span>
      {event.status === 'active' && <Badge variant="success">{event.kind === 'open_table' && event.rotation !== 'two_teams' ? 'Open to join' : 'Playing'}</Badge>}
      <ChevronRight className="w-4 h-4 shrink-0 text-gray-400" />
    </Link>
  );
}
