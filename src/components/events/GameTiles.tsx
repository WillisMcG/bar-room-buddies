import Link from 'next/link';
import type { EventSummary, GameType } from '@/lib/venues/events';
import GameIcon from './GameIcon';

/** One big button for pool and one for each card game. Tapping one starts a new game. */
export default function GameTiles({ placeId, types, active }: { placeId: string; types: GameType[]; active: EventSummary[] }) {
  const cards = types.filter((t) => t.sport === 'cards');
  const on = (type?: GameType) => active.filter((e) => (type ? e.game === type.name : !cards.some((c) => c.name === e.game))).length;
  const tiles = [
    { path: 'pool', label: 'Pool', hint: 'Match, open table, tournament', type: undefined, count: on() },
    ...cards.map((type) => ({ path: `cards/${type.id}`, label: type.name, hint: 'Cards, 4 or 6 handed', type, count: on(type) })),
  ];
  return (
    <div className="grid grid-cols-2 gap-3" data-testid="games">
      {tiles.map((tile, i) => (
        <Link
          key={tile.path}
          href={`/venues/${placeId}/play/${tile.path}`}
          // With an odd number, pool gets the full width so no gap is left
          className={`flex min-w-0 rounded-xl border border-gray-200 bg-white p-4 shadow-sm active:bg-green-50 dark:border-gray-700 dark:bg-gray-800 dark:active:bg-green-900/30 ${
            i === 0 && tiles.length % 2 === 1 ? 'col-span-2 items-center gap-4' : 'flex-col gap-3'
          }`}
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-green-600 text-white">
            <GameIcon type={tile.type} className="h-6 w-6" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-lg font-bold leading-tight text-gray-900 dark:text-white">{tile.label}</span>
            {tile.count > 0 ? <span className="block text-xs font-medium text-green-700 dark:text-green-400">{tile.count} on now</span>
              : <span className="block text-xs text-gray-500 dark:text-gray-400">{tile.hint}</span>}
          </span>
        </Link>
      ))}
    </div>
  );
}
