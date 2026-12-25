'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useVenue } from '@/contexts/VenueContext';

/** Opens the last venue, or the list when there is none. */
export default function HomePage() {
  const router = useRouter();
  const { venueId } = useVenue();
  useEffect(() => {
    if (venueId !== undefined) router.replace(venueId ? `/venues/${venueId}` : '/venues');
  }, [venueId, router]);
  return <p className="text-sm text-gray-500 text-center py-12">Loading...</p>;
}
