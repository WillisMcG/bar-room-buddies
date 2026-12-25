'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ChevronRight, Repeat, Swords, Trophy, Users } from 'lucide-react';
import PageWrapper from '@/components/layout/PageWrapper';
import BackLink from '@/components/ui/BackLink';
import Card from '@/components/ui/Card';

const OPTIONS = [
  { path: 'match', label: 'Match', hint: 'Two players or two pairs', icon: Swords },
  { path: 'open-table', label: 'Open Table', hint: 'A line of players taking turns all night', icon: Repeat },
  { path: 'tournament', label: 'Tournament', hint: 'Single or double elimination. Owners and managers only', icon: Trophy },
  { path: 'round-robin', label: 'Team Round Robin', hint: '8-Ball for points, two random teams', icon: Users },
];

export default function PlayPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <PageWrapper>
      <BackLink href={`/venues/${id}`}>Venue</BackLink>
      <h1 className="text-xl font-bold text-gray-900 dark:text-white mb-4">New Game</h1>
      <Card padding="none" className="divide-y divide-gray-100 dark:divide-gray-700 mb-4">
        {OPTIONS.map((option) => (
          <Link key={option.path} href={`/venues/${id}/play/${option.path}`} className="flex items-center gap-4 p-4">
            <option.icon className="w-6 h-6 text-green-600 dark:text-green-400" />
            <span className="flex-1">
              <span className="block font-medium text-gray-900 dark:text-white">{option.label}</span>
              <span className="block text-xs text-gray-500">{option.hint}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-gray-400" />
          </Link>
        ))}
      </Card>
      <Link href={`/venues/${id}/game-types`} className="block text-sm text-center font-medium text-green-700 dark:text-green-400 py-2">
        Games and rules
      </Link>
    </PageWrapper>
  );
}
