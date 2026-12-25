import { notFound } from 'next/navigation';
import { usesSharedDb } from '@/lib/venues/api';

export default function VenuesLayout({ children }: { children: React.ReactNode }) {
  if (!usesSharedDb) notFound();
  return children;
}
