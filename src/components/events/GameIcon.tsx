import { Club, Flame, Spade } from 'lucide-react';
import { EUCHRE, PEPPER, type GameType } from '@/lib/venues/events';

/** The picture for a game: an 8-ball for pool, a card suit for cards. */
export default function GameIcon({ type, className = 'w-5 h-5' }: { type?: Pick<GameType, 'id' | 'sport'>; className?: string }) {
  if (type?.sport === 'cards') {
    const Icon = type.id === EUCHRE ? Spade : type.id === PEPPER ? Flame : Club;
    return <Icon aria-hidden className={className} />;
  }
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <circle cx="12" cy="10.2" r="1.9" />
      <circle cx="12" cy="14.3" r="2.2" />
    </svg>
  );
}
