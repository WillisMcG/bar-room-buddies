'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSyncEngine, SYNC_CHANGED_EVENT } from '@/lib/sync/sync-engine';
import { db } from '@/lib/db/dexie';

/** Sync status for display. Syncing itself is started by AuthProvider. */
export function useSync() {
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [pendingChanges, setPendingChanges] = useState(0);

  const refresh = useCallback(async () => {
    const meta = await db.syncMeta.get('lastSynced');
    setLastSynced(meta?.value ?? null);
    setPendingChanges(await getSyncEngine().getPendingCount());
  }, []);

  useEffect(() => {
    void refresh();
    const interval = setInterval(refresh, 5000);
    return () => clearInterval(interval);
  }, [refresh]);

  const syncNow = useCallback(async () => {
    setIsSyncing(true);
    try {
      await getSyncEngine().syncAll();
      await refresh();
    } finally {
      setIsSyncing(false);
    }
  }, [refresh]);

  return { isSyncing, lastSynced, pendingChanges, syncNow };
}

/** Changes whenever sync brings in data; add it to an effect's deps to reload. */
export function useSyncVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    window.addEventListener(SYNC_CHANGED_EVENT, bump);
    return () => window.removeEventListener(SYNC_CHANGED_EVENT, bump);
  }, []);
  return version;
}
