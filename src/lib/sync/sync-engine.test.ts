import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Minimal in-memory stand-in for the Supabase query builder
const remote = vi.hoisted(() => ({
  tables: {} as Record<string, any[]>,
  onUpsert: null as null | ((table: string) => Promise<void>),
  rejectIds: new Set<string>(),
}));

vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    from: (table: string) => ({
      upsert: async (input: any) => {
        const rows = structuredClone(Array.isArray(input) ? input : [input]);
        await remote.onUpsert?.(table);
        if (rows.some((r: any) => remote.rejectIds.has(r.id))) {
          return { error: { message: 'rejected' } };
        }
        const existing = remote.tables[table] ?? [];
        const ids = new Set(rows.map((r: any) => r.id));
        remote.tables[table] = [...existing.filter((r) => !ids.has(r.id)), ...rows];
        return { error: null };
      },
      select: () => {
        let rows = [...(remote.tables[table] ?? [])];
        const query = {
          gte: (col: string, value: string) => {
            rows = rows.filter((r) => r[col] >= value);
            return query;
          },
          order: (col: string) => {
            rows.sort((a, b) => (a[col] < b[col] ? -1 : 1));
            return query;
          },
          range: async (from: number, to: number) => ({
            data: structuredClone(rows.slice(from, to + 1)),
            error: null,
          }),
        };
        return query;
      },
    }),
  }),
}));

import { db } from '@/lib/db/dexie';
import { updateTeamName } from '@/lib/team-utils';
import { SyncEngine } from './sync-engine';

const team = (id: string, extra = {}) => ({
  id,
  player_1_id: `${id}-a`,
  player_2_id: `${id}-b`,
  team_name: 'Original',
  created_at: '2026-01-01T00:00:00.000Z',
  venue_id: null,
  synced: false,
  ...extra,
});

beforeEach(async () => {
  vi.stubGlobal('navigator', { onLine: true });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  remote.tables = {};
  remote.onUpsert = null;
  remote.rejectIds.clear();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('SyncEngine', () => {
  it('uploads records stored with synced: false', async () => {
    await db.teams.add(team('t1'));
    const engine = new SyncEngine();
    expect(await engine.getPendingCount()).toBe(1);

    await engine.syncAll();

    expect(remote.tables.teams).toHaveLength(1);
    expect((await db.teams.get('t1'))?.synced).toBe(true);
    expect(await engine.getPendingCount()).toBe(0);
  });

  it('keeps an edit made while its upload is in flight', async () => {
    await db.teams.add(team('t1'));
    remote.onUpsert = async () => {
      remote.onUpsert = null;
      await updateTeamName('t1', 'Edited');
    };
    const engine = new SyncEngine();

    await engine.syncAll();
    expect(await db.teams.get('t1')).toMatchObject({ team_name: 'Edited', synced: false });

    await engine.syncAll();
    expect(remote.tables.teams[0].team_name).toBe('Edited');
  });

  it('leaves only the rejected record pending', async () => {
    await db.teams.bulkAdd([team('good'), team('bad')]);
    remote.rejectIds.add('bad');

    await new SyncEngine().syncAll();

    expect((await db.teams.get('good'))?.synced).toBe(true);
    expect((await db.teams.get('bad'))?.synced).toBe(false);
  });

  it('re-uploads a renamed team', async () => {
    await db.teams.add(team('t1', { synced: true }));
    await updateTeamName('t1', 'Renamed');
    await new SyncEngine().syncAll();
    expect(remote.tables.teams[0].team_name).toBe('Renamed');
  });

  it('downloads more than one page', async () => {
    remote.tables.teams = Array.from({ length: 1201 }, (_, i) =>
      team(`t${String(i).padStart(4, '0')}`));
    await new SyncEngine().syncAll();
    expect(await db.teams.count()).toBe(1201);
  });

  it('round-trips doubles session teams as arrays', async () => {
    await db.sessions.add({
      id: 's1', game_type_id: 'g', session_mode: 'doubles', rotation_mode: 'king_of_table',
      status: 'active', started_at: '2026-01-01T00:00:00.000Z', completed_at: null,
      participant_ids: ['a', 'b', 'c', 'd'], table_player_ids: null, waiting_queue: [],
      teams: [['a', 'b'], ['c', 'd']], table_team_ids: [['a', 'b'], ['c', 'd']],
      waiting_team_queue: [], venue_id: null, synced: false,
      local_updated_at: '2026-01-01T00:00:00.000Z',
    } as any);
    await new SyncEngine().syncAll();
    expect(remote.tables.sessions[0].teams).toEqual([['a', 'b'], ['c', 'd']]);

    await db.sessions.clear();
    await db.syncMeta.clear();
    await new SyncEngine().syncAll();
    expect((await db.sessions.get('s1'))?.teams).toEqual([['a', 'b'], ['c', 'd']]);
  });
});
