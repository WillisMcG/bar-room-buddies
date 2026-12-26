import type { ReactNode } from 'react';
import { playersOf, type EventDetail, type SideNumber } from '@/lib/venues/events';
import FitName from './FitName';

export const nameOf = (event: EventDetail, entry: number) => event.entries.find((e) => e.entry === entry)?.name ?? '';

export type Tone = 'plain' | 'gold' | 'green' | 'blue' | 'orange';
const TONES: Record<Tone, string> = {
  plain: 'border-gray-700 bg-gray-900/80',
  gold: 'border-yellow-500 bg-gradient-to-b from-yellow-600/40 to-gray-900/80',
  green: 'border-green-600 bg-green-950/80',
  blue: 'border-sky-500 bg-gradient-to-b from-sky-700/40 to-gray-900/80',
  orange: 'border-orange-500 bg-gradient-to-b from-orange-700/40 to-gray-900/80',
};
export const TEAM_TONES: Record<SideNumber, Tone> = { 1: 'blue', 2: 'orange' };

export function Panel({ tone = 'plain', className = '', children, ...rest }: { tone?: Tone; className?: string; children: ReactNode; 'data-testid'?: string }) {
  return <div {...rest} className={`min-h-0 min-w-0 rounded-2xl border-2 ${TONES[tone]} ${className}`}>{children}</div>;
}

/** Who is on a team, for under its name. Nothing when the name already says it. */
export function Players({ event, entry, className = 'text-lg' }: { event: EventDetail; entry: number | null; className?: string }) {
  const players = playersOf(event, entry);
  return players && <div className={`font-semibold leading-tight text-gray-300 ${className}`}><FitName>{players}</FitName></div>;
}

/** A player, a pair with one name on each line, or a team name with its players. */
export function Names({ event, entry }: { event: EventDetail; entry: number }) {
  const found = event.entries.find((e) => e.entry === entry);
  const players = found?.players.map((p) => p.name) ?? [];
  const lines = players.length === 2 && !playersOf(event, entry) ? players : [found?.name ?? ''];
  return (
    <div className={`w-full font-extrabold leading-tight ${lines.length === 2 ? 'text-5xl' : 'text-6xl'}`}>
      {lines.map((line, i) => <div key={i}><FitName>{line}</FitName></div>)}
      <Players event={event} entry={entry} className="mt-2 text-3xl" />
    </div>
  );
}

/** Two sides facing each other. */
export function Versus({ children }: { children: ReactNode }) {
  return (
    <div className="relative grid h-full min-w-0 grid-cols-2 gap-6">
      {children}
      <span className="absolute left-1/2 top-1/2 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-gray-600 bg-gray-950 text-2xl font-black text-gray-300">
        VS
      </span>
    </div>
  );
}

/** One of the boxes along the bottom. */
export function FooterCard({ label, icon, tone, wide = false, children }: { label: string; icon?: ReactNode; tone?: Tone; wide?: boolean; children: ReactNode }) {
  return (
    <Panel tone={tone} className={`flex flex-1 flex-col justify-center px-4 py-3 ${wide ? '' : 'max-w-[24rem]'}`}>
      <p className={`flex items-center gap-2 text-lg font-bold leading-tight ${tone === 'gold' ? 'text-yellow-400' : tone === 'green' ? 'text-green-400' : 'text-gray-400'}`}>
        {icon}{label}
      </p>
      <div className="mt-1 text-3xl font-bold leading-tight">{children}</div>
    </Panel>
  );
}
