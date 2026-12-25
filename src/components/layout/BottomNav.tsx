'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Settings, Target, Trophy, Users } from 'lucide-react';
import { useVenue } from '@/contexts/VenueContext';
import { cn } from '@/lib/utils';

const ITEMS = [
  { path: '', label: 'Home', icon: Home, also: ['/events', '/history', '/manage'] },
  { path: '/play', label: 'Play', icon: Target, also: ['/game-types'] },
  { path: '/players', label: 'Players', icon: Users, also: [] },
  { path: '/leaderboard', label: 'Ranks', icon: Trophy, also: [] },
];

const isUnder = (pathname: string, path: string) => pathname === path || pathname.startsWith(`${path}/`);

export default function BottomNav() {
  const pathname = usePathname();
  const { venueId } = useVenue();
  // Without a venue there is nothing to play, so those tabs lead to the list
  const base = venueId ? `/venues/${venueId}` : '/venues';
  const items = [
    ...ITEMS.map(({ path, also, ...item }) => ({
      ...item,
      href: venueId ? base + path : base,
      isActive: path === ''
        ? pathname === base || also.some((p) => isUnder(pathname, base + p))
        : [path, ...also].some((p) => isUnder(pathname, base + p)),
    })),
    { label: 'Settings', icon: Settings, href: '/settings', isActive: pathname === '/settings' },
  ];

  return (
    <nav className="print:hidden fixed bottom-0 left-0 right-0 z-40 bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 safe-area-bottom">
      <div className="flex items-center justify-around h-16 max-w-lg mx-auto">
        {items.map((item) => (
          <Link
            key={item.label}
            href={item.href}
            aria-current={item.isActive ? 'page' : undefined}
            className={cn(
              'flex flex-col items-center justify-center w-full h-full gap-0.5 transition-colors',
              item.isActive ? 'text-green-600 dark:text-green-400' : 'text-gray-500 dark:text-gray-400'
            )}
          >
            <item.icon className="w-5 h-5" />
            <span className="text-[10px] font-medium">{item.label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
