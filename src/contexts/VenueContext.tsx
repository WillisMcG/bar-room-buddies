'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import { CURRENT_VENUE_KEY, getVenueBranding, type VenueBranding } from '@/lib/venues/api';

const DEFAULT_ACCENT = '#22c55e';

interface VenueContextType {
  /** The venue on screen, or the last one opened. Undefined until known. */
  venueId: string | null | undefined;
  branding: VenueBranding | null;
  refreshBranding: () => Promise<void>;
}

const VenueContext = createContext<VenueContextType | undefined>(undefined);

export function VenueProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const profileId = profile?.id;
  const inPath = usePathname().match(/^\/venues\/([0-9a-f-]{36})/)?.[1];
  const [venueId, setVenueId] = useState<string | null | undefined>(undefined);
  const [branding, setBranding] = useState<VenueBranding | null>(null);

  useEffect(() => {
    setVenueId(inPath ?? window.localStorage.getItem(CURRENT_VENUE_KEY));
  }, [inPath]);

  const refreshBranding = useCallback(async () => {
    if (!venueId || !profileId) {
      setBranding(null);
      return;
    }
    try {
      const next = await getVenueBranding(venueId);
      setBranding(next);
      if (next) {
        window.localStorage.setItem(CURRENT_VENUE_KEY, venueId);
      } else {
        // Not a member any more, or someone else signed in on this device
        window.localStorage.removeItem(CURRENT_VENUE_KEY);
        setVenueId(null);
      }
    } catch {
      // Keep what is on screen; the page itself shows connection problems
    }
  }, [venueId, profileId]);

  useEffect(() => { void refreshBranding(); }, [refreshBranding]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent-color', branding?.accent_color ?? DEFAULT_ACCENT);
  }, [branding]);

  return <VenueContext.Provider value={{ venueId, branding, refreshBranding }}>{children}</VenueContext.Provider>;
}

export function useVenue() {
  const context = useContext(VenueContext);
  if (context === undefined) throw new Error('useVenue must be used within a VenueProvider');
  return context;
}
