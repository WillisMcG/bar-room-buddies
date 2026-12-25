-- Tables, which games are on them, and TVs that show it all.
--
-- An event uses the tables picked for it. Whenever a table is free, the next
-- game in line goes on it. An open table keeps its one table until it ends.

CREATE TABLE public.place_equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  sport text NOT NULL DEFAULT 'pool',
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 30),
  -- The order they were added in
  position int GENERATED ALWAYS AS IDENTITY
);
CREATE UNIQUE INDEX place_equipment_name_idx ON public.place_equipment (place_id, lower(btrim(name)));

CREATE TABLE public.event_equipment (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  equipment_id uuid NOT NULL REFERENCES public.place_equipment(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, equipment_id)
);
CREATE INDEX event_equipment_equipment_idx ON public.event_equipment (equipment_id);

-- A scheduled game with a table is on it now. A finished one keeps it as history.
ALTER TABLE public.games
  ADD COLUMN equipment_id uuid REFERENCES public.place_equipment(id) ON DELETE SET NULL,
  ADD COLUMN on_table_at timestamptz;
CREATE INDEX games_equipment_idx ON public.games (equipment_id) WHERE status = 'scheduled';

-- A TV makes up a secret and shows its hash as a QR code. A manager who scans it
-- connects the TV to their venue. After that the secret lets it read the venue's
-- screen, and nothing else.
CREATE TABLE public.place_tvs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  name text NOT NULL DEFAULT 'TV' CHECK (char_length(btrim(name)) BETWEEN 1 AND 30),
  -- null: take turns. 'tables', or an event's id: stay on that.
  pinned text CHECK (char_length(pinned) <= 36)
);
CREATE INDEX place_tvs_place_idx ON public.place_tvs (place_id);

ALTER TABLE public.place_equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.place_tvs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.place_equipment, public.event_equipment, public.place_tvs FROM anon, authenticated;
GRANT SELECT, INSERT (place_id, name), UPDATE (name) ON public.place_equipment TO authenticated;
GRANT SELECT ON public.event_equipment TO authenticated;
GRANT SELECT (id, place_id, name, pinned), UPDATE (name, pinned), DELETE ON public.place_tvs TO authenticated;

CREATE POLICY place_equipment_select ON public.place_equipment FOR SELECT TO authenticated
  USING (place_role(place_id) IS NOT NULL OR is_super_admin());
CREATE POLICY place_equipment_insert ON public.place_equipment FOR INSERT TO authenticated
  WITH CHECK (place_role(place_id) IN ('owner', 'manager'));
CREATE POLICY place_equipment_update ON public.place_equipment FOR UPDATE TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'));
CREATE POLICY event_equipment_select ON public.event_equipment FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events x WHERE x.id = event_id));
CREATE POLICY place_tvs_select ON public.place_tvs FOR SELECT TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'));
CREATE POLICY place_tvs_update ON public.place_tvs FOR UPDATE TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'));
CREATE POLICY place_tvs_delete ON public.place_tvs FOR DELETE TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'));

-- ── Taking turns ─────────────────────────────────────────────────────────

-- One result can move another event's games, so everything that changes games at
-- a venue waits its turn here. Always before locking an event: locking in one
-- order is what keeps two scorers from blocking each other.
CREATE FUNCTION public.lock_place(p_place_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT 1 FROM places WHERE id = p_place_id FOR NO KEY UPDATE
$$;

-- As before, plus the venue's turn.
CREATE OR REPLACE FUNCTION public.lock_event(p_event_id uuid)
RETURNS public.events LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
BEGIN
  PERFORM lock_place(place_id) FROM events WHERE id = p_event_id;
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_event.id IS NULL OR NOT can_score_event(p_event_id) THEN
    RAISE EXCEPTION 'You cannot score this game';
  END IF;
  RETURN v_event;
END;
$$;

CREATE OR REPLACE FUNCTION public.correct_game_result(p_game_id uuid, p_winner int, p_loser_points numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_game games%ROWTYPE;
BEGIN
  PERFORM lock_place(place_id) FROM games WHERE id = p_game_id;
  SELECT * INTO v_game FROM games WHERE id = p_game_id;
  SELECT * INTO v_event FROM events WHERE id = v_game.event_id FOR UPDATE;
  IF v_event.kind IS DISTINCT FROM 'team_round_robin' OR v_game.status <> 'completed'
    OR NOT can_change_result(v_event.id, v_game.recorded_by) THEN
    RAISE EXCEPTION 'Ask an owner or manager to change this score';
  END IF;
  PERFORM log_correction(p_game_id);
  PERFORM write_result(p_game_id, p_winner, p_loser_points);
  PERFORM settle_event(v_event.id);
END;
$$;

CREATE OR REPLACE FUNCTION public.end_event(p_event_id uuid, p_discard boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_discard boolean;
BEGIN
  PERFORM lock_place(place_id) FROM events WHERE id = p_event_id;
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_event.id IS NULL OR NOT can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only the person who started this, or a manager, can end it';
  END IF;
  IF v_event.status = 'cancelled' OR (v_event.status = 'completed'
      AND NOT (p_discard AND place_role(v_event.place_id) IN ('owner', 'manager'))) THEN
    RAISE EXCEPTION 'This event is over';
  END IF;
  v_discard := p_discard OR v_event.kind = 'match';

  UPDATE games SET status = 'voided' WHERE event_id = p_event_id AND (v_discard OR status = 'scheduled');
  UPDATE events SET status = CASE WHEN v_discard THEN 'cancelled' ELSE 'completed' END,
    ended_early = v_discard OR kind <> 'open_table', completed_at = now()
  WHERE id = p_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.resume_event(p_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Only the person who started this, or a manager, can resume it'; END IF;
  PERFORM lock_place(place_id) FROM events WHERE id = p_event_id;
  UPDATE events SET status = 'active', completed_at = NULL
  WHERE id = p_event_id AND kind = 'open_table' AND status = 'completed';
END;
$$;

-- ── Who goes on which table ──────────────────────────────────────────────

CREATE FUNCTION public.table_in_use(p_equipment_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM games WHERE equipment_id = p_equipment_id AND status = 'scheduled')
    OR EXISTS (SELECT 1 FROM event_equipment ee JOIN events e ON e.id = ee.event_id
               WHERE ee.equipment_id = p_equipment_id AND e.kind = 'open_table' AND e.status = 'active')
$$;

-- Whether someone in this game is on a table in another one.
CREATE FUNCTION public.players_busy(p_game_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM games me
    JOIN game_players a ON a.game_id = me.id JOIN event_players pa ON pa.id = a.event_player_id
    JOIN games g ON g.place_id = me.place_id AND g.id <> me.id AND g.status = 'scheduled' AND g.equipment_id IS NOT NULL
    JOIN game_players b ON b.game_id = g.id JOIN event_players pb ON pb.id = b.event_player_id
    WHERE me.id = p_game_id AND person_of(pa) = person_of(pb)
  )
$$;

-- Games waiting for a table, in order. Games that can start come first, events
-- sharing tables take turns, and within an event the longest wait goes first.
CREATE FUNCTION public.game_line(p_place_id uuid)
RETURNS TABLE (game_id uuid, event_id uuid, turn bigint, can_start boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH waiting AS (
    SELECT g.id, g.event_id, g.position, e.created_at, NOT players_busy(g.id) AS can_start,
      coalesce((SELECT max(f.completed_at) FROM games f WHERE f.winner_game = g.id OR f.loser_game = g.id), e.created_at) AS since,
      (SELECT count(*) FROM games x WHERE x.event_id = e.id AND x.status = 'scheduled' AND x.equipment_id IS NOT NULL) AS on_tables
    FROM games g JOIN events e ON e.id = g.event_id
    WHERE g.place_id = p_place_id AND e.status = 'active' AND g.status = 'scheduled' AND g.equipment_id IS NULL
      AND EXISTS (SELECT 1 FROM event_equipment ee WHERE ee.event_id = e.id)
      AND NOT EXISTS (SELECT 1 FROM game_sides s WHERE s.game_id = g.id AND s.entry IS NULL)
  ), ranked AS (
    SELECT w.*, w.on_tables + row_number() OVER (PARTITION BY w.event_id, w.can_start ORDER BY w.since, w.position) AS share FROM waiting w
  )
  SELECT r.id, r.event_id, row_number() OVER (ORDER BY r.can_start DESC, r.share, r.since, r.created_at, r.position, r.id), r.can_start
  FROM ranked r
$$;

-- Fills the free tables. Callers hold the venue's lock.
CREATE FUNCTION public.assign_tables(p_place_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_game uuid;
  v_table uuid;
BEGIN
  -- After an undo, a game can lose a player, or find the next one on its table.
  -- The game that was there first gets it back.
  UPDATE games g SET equipment_id = NULL, on_table_at = NULL
  WHERE g.place_id = p_place_id AND g.status = 'scheduled' AND g.equipment_id IS NOT NULL
    AND (EXISTS (SELECT 1 FROM game_sides s WHERE s.game_id = g.id AND s.entry IS NULL)
      OR EXISTS (SELECT 1 FROM event_equipment ee JOIN events e ON e.id = ee.event_id
                 WHERE ee.equipment_id = g.equipment_id AND e.kind = 'open_table' AND e.status = 'active')
      OR EXISTS (SELECT 1 FROM games x WHERE x.equipment_id = g.equipment_id AND x.status = 'scheduled' AND x.id <> g.id
                 AND (x.on_table_at, x.id) < (g.on_table_at, g.id)));

  LOOP
    SELECT l.game_id, q.id INTO v_game, v_table
    FROM game_line(p_place_id) l
    JOIN event_equipment ee ON ee.event_id = l.event_id
    JOIN place_equipment q ON q.id = ee.equipment_id
    WHERE l.can_start AND NOT table_in_use(q.id)
    -- Leave the tables other events need until last
    ORDER BY l.turn, (SELECT count(*) FROM event_equipment x JOIN events y ON y.id = x.event_id AND y.status = 'active'
                      WHERE x.equipment_id = q.id), q.position
    LIMIT 1;
    EXIT WHEN v_game IS NULL;
    UPDATE games SET equipment_id = v_table, on_table_at = clock_timestamp() WHERE id = v_game;
  END LOOP;
END;
$$;

-- Every change to results ends by setting the event's status, even to what it
-- was (see settle_event), so this is where tables are given out again.
CREATE FUNCTION public.reassign_after_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- An open table being resumed may find its table taken
  IF NEW.kind = 'open_table' AND NEW.status = 'active' AND OLD.status <> 'active' THEN
    DELETE FROM event_equipment ee WHERE ee.event_id = NEW.id AND (
      EXISTS (SELECT 1 FROM games g WHERE g.equipment_id = ee.equipment_id AND g.status = 'scheduled')
      OR EXISTS (SELECT 1 FROM event_equipment x JOIN events e ON e.id = x.event_id
                 WHERE x.equipment_id = ee.equipment_id AND e.id <> NEW.id AND e.kind = 'open_table' AND e.status = 'active'));
  END IF;
  PERFORM assign_tables(NEW.place_id);
  RETURN NULL;
END;
$$;
CREATE TRIGGER events_reassign_tables AFTER UPDATE OF status ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.reassign_after_event();

CREATE FUNCTION public.delete_table(p_equipment_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_place uuid := (SELECT place_id FROM place_equipment WHERE id = p_equipment_id);
BEGIN
  IF coalesce(place_role(v_place), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'Only owners and managers can delete tables';
  END IF;
  PERFORM lock_place(v_place);
  DELETE FROM place_equipment WHERE id = p_equipment_id;
  PERFORM assign_tables(v_place);
END;
$$;

-- Picks the tables an event uses. Games on a table that is taken away go back in line.
CREATE FUNCTION public.set_event_tables(p_event_id uuid, p_tables uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_tables uuid[] := ARRAY(SELECT DISTINCT t FROM unnest(p_tables) t);
BEGIN
  PERFORM lock_place(place_id) FROM events WHERE id = p_event_id;
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_event.id IS NULL OR NOT can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only the person who started this, or a manager, can change its tables';
  END IF;
  IF v_event.status <> 'active' THEN RAISE EXCEPTION 'This event is over'; END IF;
  IF cardinality(v_tables) <> (SELECT count(*) FROM place_equipment WHERE id = ANY (v_tables) AND place_id = v_event.place_id) THEN
    RAISE EXCEPTION 'The tables have changed. Pick them again';
  END IF;

  DELETE FROM event_equipment WHERE event_id = p_event_id AND NOT equipment_id = ANY (v_tables);
  UPDATE games SET equipment_id = NULL, on_table_at = NULL
  WHERE event_id = p_event_id AND status = 'scheduled' AND NOT equipment_id = ANY (v_tables);
  IF v_event.kind = 'open_table' THEN
    IF cardinality(v_tables) > 1 THEN RAISE EXCEPTION 'An open table uses one table'; END IF;
    IF EXISTS (SELECT 1 FROM unnest(v_tables) t WHERE table_in_use(t)
               AND NOT EXISTS (SELECT 1 FROM event_equipment WHERE event_id = p_event_id AND equipment_id = t)) THEN
      RAISE EXCEPTION 'That table is in use. Pick another one';
    END IF;
  END IF;
  INSERT INTO event_equipment (event_id, equipment_id) SELECT p_event_id, t FROM unnest(v_tables) t ON CONFLICT DO NOTHING;
  PERFORM assign_tables(v_event.place_id);
END;
$$;

-- Puts a game on a table by hand. A game already there swaps with it, or goes
-- back in line.
CREATE FUNCTION public.set_game_table(p_game_id uuid, p_equipment_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_game games%ROWTYPE;
  v_other games%ROWTYPE;
BEGIN
  PERFORM lock_place(place_id) FROM games WHERE id = p_game_id;
  SELECT * INTO v_event FROM events WHERE id = (SELECT event_id FROM games WHERE id = p_game_id) FOR UPDATE;
  IF v_event.id IS NULL OR NOT can_manage_event(v_event.id) THEN
    RAISE EXCEPTION 'Only the person who started this, or a manager, can move games';
  END IF;
  SELECT * INTO v_game FROM games WHERE id = p_game_id;
  IF v_event.status <> 'active' OR v_game.status <> 'scheduled'
    OR EXISTS (SELECT 1 FROM game_sides WHERE game_id = p_game_id AND entry IS NULL) THEN
    RAISE EXCEPTION 'This game cannot be played now';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM event_equipment WHERE event_id = v_event.id AND equipment_id = p_equipment_id) THEN
    RAISE EXCEPTION 'This event does not use that table';
  END IF;
  IF v_game.equipment_id = p_equipment_id THEN RETURN; END IF;

  SELECT * INTO v_other FROM games WHERE equipment_id = p_equipment_id AND status = 'scheduled';
  IF (v_other.id IS NULL AND table_in_use(p_equipment_id)) OR (v_other.event_id <> v_event.id AND NOT can_manage_event(v_other.event_id)) THEN
    RAISE EXCEPTION 'That table is in use by another event';
  END IF;
  UPDATE games g SET equipment_id = ee.equipment_id, on_table_at = CASE WHEN ee.equipment_id IS NOT NULL THEN g.on_table_at END
  FROM games same LEFT JOIN event_equipment ee ON ee.event_id = same.event_id AND ee.equipment_id = v_game.equipment_id
  WHERE same.id = v_other.id AND g.id = same.id;
  UPDATE games SET equipment_id = p_equipment_id, on_table_at = coalesce(on_table_at, clock_timestamp()) WHERE id = p_game_id;
  IF players_busy(p_game_id) THEN RAISE EXCEPTION 'Someone in that game is playing on another table'; END IF;
  PERFORM assign_tables(v_event.place_id);
END;
$$;

-- Starting an event now takes its tables too.
ALTER FUNCTION public.start_event(uuid, uuid, text, uuid, jsonb, text, text, int, text, text) RENAME TO create_event;
CREATE FUNCTION public.start_event(
  p_id uuid, p_place_id uuid, p_kind text, p_game_type_id uuid, p_players jsonb,
  p_mode text DEFAULT 'singles', p_format text DEFAULT 'single', p_target int DEFAULT NULL,
  p_name text DEFAULT NULL, p_option text DEFAULT NULL, p_tables uuid[] DEFAULT '{}')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM events WHERE id = p_id AND created_by = auth_profile_id()) THEN RETURN p_id; END IF;
  PERFORM lock_place(p_place_id);
  PERFORM create_event(p_id, p_place_id, p_kind, p_game_type_id, p_players, p_mode, p_format, p_target, p_name, p_option);
  IF cardinality(p_tables) > 0 THEN PERFORM set_event_tables(p_id, p_tables); END IF;
  RETURN p_id;
END;
$$;

-- ── Reading ──────────────────────────────────────────────────────────────

-- A venue's tables, and what is on each one.
CREATE FUNCTION public.place_tables(p_place_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'in_use', table_in_use(q.id)) ORDER BY q.position), '[]')
  FROM place_equipment q WHERE q.place_id = p_place_id AND place_role(p_place_id) IS NOT NULL
$$;

-- Everything an event's screen shows. For the functions below, which decide who may see it.
CREATE FUNCTION public.event_view(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'id', e.id, 'place_id', e.place_id, 'kind', e.kind, 'name', e.name, 'game', gt.name,
    'mode', e.mode, 'format', e.format, 'target', e.target, 'bracket', e.bracket, 'state', e.state,
    'status', e.status, 'ended_early', e.ended_early, 'created_at', e.created_at, 'completed_at', e.completed_at,
    'can_score', can_score_event(e.id), 'can_manage', can_manage_event(e.id),
    'can_void', place_role(e.place_id) IN ('owner', 'manager'),
    'has_tables', EXISTS (SELECT 1 FROM place_equipment q WHERE q.place_id = e.place_id),
    'tables', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'in_use', table_in_use(q.id)) ORDER BY q.position), '[]')
      FROM event_equipment ee JOIN place_equipment q ON q.id = ee.equipment_id WHERE ee.event_id = e.id),
    'winner', CASE WHEN e.status = 'completed' THEN event_winner(e.id) END,
    'totals', CASE WHEN e.kind = 'team_round_robin' THEN
      (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.team) FROM event_totals(e.id) t) END,
    'entries', (
      SELECT jsonb_agg(jsonb_build_object('entry', t.team,
        'name', CASE WHEN e.kind = 'team_round_robin' THEN 'Team ' || t.team ELSE entry_name(e.id, t.team) END,
        'players', t.players) ORDER BY t.team)
      FROM (SELECT ep.team, jsonb_agg(jsonb_build_object('person', person_of(ep), 'name', player_name(ep),
              -- Team round robin: adds up to the team's points, so without the playoff
              'points', CASE WHEN e.kind = 'team_round_robin' THEN (
                SELECT coalesce(sum(s.points), 0) FROM game_players gp
                JOIN game_sides s ON s.game_id = gp.game_id AND s.side = gp.side
                JOIN games g ON g.id = gp.game_id AND g.status = 'completed' AND NOT g.is_decider
                WHERE gp.event_player_id = ep.id) END) ORDER BY ep.seat) AS players
            FROM event_players ep WHERE ep.event_id = e.id GROUP BY ep.team) t),
    'games', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', g.id, 'position', g.position, 'round', g.round, 'bracket', g.bracket, 'is_decider', g.is_decider,
        'status', g.status, 'completed_at', g.completed_at, 'winner_game', g.winner_game,
        'table_id', CASE WHEN g.status = 'scheduled' THEN g.equipment_id END, 'turn', l.turn,
        'can_change', CASE WHEN g.status = 'completed' THEN can_change_result(e.id, g.recorded_by)
          ELSE can_score_event(e.id) END,
        'racks', (SELECT coalesce(jsonb_agg(r.side ORDER BY r.number), '[]') FROM racks r WHERE r.game_id = g.id),
        'sides', (
          SELECT jsonb_agg(jsonb_build_object('side', s.side, 'entry', s.entry, 'is_empty', s.is_empty, 'score', s.score, 'points', s.points, 'won', s.won,
            'name', CASE WHEN e.kind = 'team_round_robin' THEN
                (SELECT player_name(ep) FROM game_players gp JOIN event_players ep ON ep.id = gp.event_player_id
                 WHERE gp.game_id = s.game_id AND gp.side = s.side)
              ELSE entry_name(e.id, s.entry) END) ORDER BY s.side)
          FROM game_sides s WHERE s.game_id = g.id)
      ) ORDER BY g.is_decider, g.position), '[]')
      FROM games g LEFT JOIN game_line(e.place_id) l ON l.game_id = g.id WHERE g.event_id = e.id AND g.status <> 'voided')
  )
  FROM events e JOIN game_types gt ON gt.id = e.game_type_id
  WHERE e.id = p_event_id
$$;

CREATE OR REPLACE FUNCTION public.event_detail(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT event_view(e.id) FROM events e WHERE e.id = p_event_id AND place_role(e.place_id) IS NOT NULL
$$;

CREATE FUNCTION public.connect_tv(p_token_hash text, p_place_id uuid, p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(place_role(p_place_id), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'Only owners and managers can connect a TV';
  END IF;
  IF p_token_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Scan the code on the TV again'; END IF;
  -- A TV that belongs to another venue has to be disconnected there first
  INSERT INTO place_tvs (place_id, token_hash, name) VALUES (p_place_id, p_token_hash, coalesce(nullif(left(btrim(p_name), 30), ''), 'TV'))
  ON CONFLICT (token_hash) DO UPDATE SET name = excluded.name WHERE place_tvs.place_id = excluded.place_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This TV is connected to another venue'; END IF;
END;
$$;

-- What a TV shows. Null until a manager connects it. Finished tournaments and
-- round robins stay up for half an hour.
CREATE FUNCTION public.tv_screen(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'venue', jsonb_build_object('name', p.name, 'accent_color', p.accent_color, 'logo_url', p.logo_url),
    'code', CASE WHEN p.closed_at IS NULL THEN (SELECT c.code FROM place_codes c WHERE c.place_id = p.id) END,
    'pinned', t.pinned,
    'tables', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name) ORDER BY q.position), '[]')
      FROM place_equipment q WHERE q.place_id = p.id),
    'events', (SELECT coalesce(jsonb_agg(event_view(e.id) ORDER BY e.created_at), '[]') FROM events e
      WHERE e.place_id = p.id AND (e.status = 'active'
        OR (e.status = 'completed' AND e.completed_at > now() - interval '30 minutes'
          -- A tournament stopped early has holes in its bracket
          AND (e.kind = 'team_round_robin' OR (e.kind = 'tournament' AND NOT e.ended_early))))))
  FROM place_tvs t JOIN places p ON p.id = t.place_id
  WHERE t.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;

REVOKE EXECUTE ON FUNCTION
  public.lock_place(uuid), public.table_in_use(uuid), public.players_busy(uuid), public.game_line(uuid), public.assign_tables(uuid),
  public.reassign_after_event(), public.delete_table(uuid), public.set_event_tables(uuid, uuid[]),
  public.set_game_table(uuid, uuid),
  public.create_event(uuid, uuid, text, uuid, jsonb, text, text, int, text, text),
  public.start_event(uuid, uuid, text, uuid, jsonb, text, text, int, text, text, uuid[]),
  public.place_tables(uuid), public.event_view(uuid), public.connect_tv(text, uuid, text), public.tv_screen(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.set_event_tables(uuid, uuid[]), public.set_game_table(uuid, uuid),
  public.start_event(uuid, uuid, text, uuid, jsonb, text, text, int, text, text, uuid[]),
  public.delete_table(uuid), public.place_tables(uuid), public.connect_tv(text, uuid, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.tv_screen(text) TO anon, authenticated;
