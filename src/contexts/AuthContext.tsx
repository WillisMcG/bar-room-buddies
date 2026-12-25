'use client';

import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { getDeviceId, selectAccountDatabase } from '@/lib/db/dexie';
import { saveRemoteRow } from '@/lib/sync/local-store';
import { getSyncEngine } from '@/lib/sync/sync-engine';
import { usesSharedDb } from '@/lib/venues/api';
import type { Profile } from '@/types';
import type { LocalVenue } from '@/lib/db/dexie';
import type { User } from '@supabase/supabase-js';

interface AuthContextType {
  user: User | null;
  profile: Profile | null;
  venue: LocalVenue | null;
  venueId: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  signUp: (email: string, password: string, displayName: string, venueName?: string) => Promise<{ error: string | null }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [venue, setVenue] = useState<LocalVenue | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const supabase = createClient();

  const fetchVenue = useCallback(async (profileId: string) => {
    try {
      const { data } = await supabase
        .from('venues')
        .select('*')
        .eq('owner_id', profileId)
        .single();

      if (data) {
        setVenue(data as LocalVenue);
        // Cache in local DB
        await saveRemoteRow('venues', data);
      }
    } catch (error) {
      // User might not have a venue yet, which is fine
      console.debug('Venue fetch info:', error);
    }
  }, [supabase]);

  const fetchProfile = useCallback(async (authUser: User) => {
    if (usesSharedDb) {
      // First sign-in creates the profile. Games and sync move to this database
      // in stage 2, so nothing is cached locally yet.
      await supabase.rpc('ensure_profile');
      const { data } = await supabase
        .from('profiles')
        .select('id, name, email, created_at')
        .eq('auth_user_id', authUser.id)
        .maybeSingle();
      if (data) setProfile({ ...data, display_name: data.name } as unknown as Profile);
      return;
    }

    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('auth_user_id', authUser.id)
      .single();

    if (data) {
      setProfile(data as Profile);
      // Also cache in local DB
      await saveRemoteRow('profiles', data);
      // Fetch associated venue
      await fetchVenue(data.id);
    }
  }, [supabase, fetchVenue]);

  const refreshProfile = useCallback(async () => {
    if (user) {
      await fetchProfile(user);
    }
  }, [user, fetchProfile]);

  // Keep this account's data synced while it is signed in
  const userId = user?.id;
  useEffect(() => {
    if (!userId || usesSharedDb) return;
    const engine = getSyncEngine();
    engine.start(userId);
    return () => engine.stop();
  }, [userId]);

  useEffect(() => {
    const initAuth = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          if (!selectAccountDatabase(session.user.id)) {
            window.location.reload();
            return;
          }
          setUser(session.user);
          await fetchProfile(session.user);
        }
      } catch (error) {
        console.error('Auth init error:', error);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (session?.user) {
          const authUser = session.user;
          if (!selectAccountDatabase(authUser.id)) {
            window.location.reload();
            return;
          }
          setUser(authUser);
          // Supabase calls made inside this callback can deadlock, so defer them
          setTimeout(() => { void fetchProfile(authUser); }, 0);
        } else {
          setUser(null);
          setProfile(null);
          setVenue(null);
        }
      }
    );

    return () => subscription.unsubscribe();
  }, [supabase, fetchProfile]);

  const signUp = async (email: string, password: string, displayName: string, venueName?: string) => {
    try {
      // A database trigger creates the profile and venue from this metadata
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: displayName,
            venue_name: venueName,
            device_id: getDeviceId(),
          },
        },
      });

      if (error) return { error: error.message };
      if (!data.session) {
        return { error: 'Check your email to confirm your account, then sign in.' };
      }

      return { error: null };
    } catch (err) {
      return { error: 'An unexpected error occurred' };
    }
  };

  const signIn = async (email: string, password: string) => {
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) return { error: error.message };
      return { error: null };
    } catch (err) {
      return { error: 'An unexpected error occurred' };
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setVenue(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        venue,
        venueId: venue?.id ?? null,
        isLoading,
        isAuthenticated: !!user,
        signUp,
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}