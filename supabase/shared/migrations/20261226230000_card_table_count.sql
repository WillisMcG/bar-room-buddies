-- Card games ask how many tables, starting at one, instead of having the venue
-- set tables up first. King of the table can run several tables from one line.

-- An open table's state.table lists the two sides of each of its tables in
-- turn, and state.places has the id of each table, in the same order.

-- Which of an event's tables an entry is playing on, from 0. Null if none.
CREATE FUNCTION public.table_slot(p_state jsonb, p_entry int)
RETURNS int LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT ((n - 1) / 2)::int FROM jsonb_array_elements_text(p_state -> 'table') WITH ORDINALITY u(entry, n) WHERE entry::int = p_entry
$$;

CREATE OR REPLACE FUNCTION public.next_table(p_event_id uuid, p_state jsonb, p_winner int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rotation text := p_state ->> 'rotation';
  v_table int[] := ARRAY(SELECT jsonb_array_elements_text(p_state -> 'table')::int);
  v_queue int[] := ARRAY(SELECT jsonb_array_elements_text(p_state -> 'queue')::int);
  v_out int;
  v_first int := 2 * table_slot(p_state, p_winner) + 1;
  v_pair int[];
BEGIN
  -- With several tables, only the one that just finished changes
  IF v_rotation IN ('king_of_table', 'winners_out') THEN
    -- One leaves and goes to the back; the next in line takes their side.
    v_out := array_position(v_table, p_winner);
    IF v_rotation = 'king_of_table' THEN v_out := CASE WHEN v_out % 2 = 1 THEN v_out + 1 ELSE v_out - 1 END; END IF;
    v_queue := v_queue || v_table[v_out];
    v_table[v_out] := v_queue[1];
    v_queue := v_queue[2:];
  ELSE
    v_queue := v_queue || v_table[v_first:v_first + 1];
    v_pair := v_queue[1:2];
    IF v_rotation = 'round_robin' THEN
      -- The pair that has met least, then whoever has waited longest.
      SELECT ARRAY[a.entry, b.entry]::int[] INTO v_pair
      FROM unnest(v_queue) WITH ORDINALITY a(entry, n)
      JOIN unnest(v_queue) WITH ORDINALITY b(entry, n) ON b.n > a.n
      ORDER BY (
        SELECT count(*) FROM games g
        JOIN game_sides x ON x.game_id = g.id AND x.entry = a.entry
        JOIN game_sides y ON y.game_id = g.id AND y.entry = b.entry
        WHERE g.event_id = p_event_id AND g.status = 'completed'
      ), a.n + b.n, a.n LIMIT 1;
    END IF;
    v_queue := ARRAY(SELECT q FROM unnest(v_queue) WITH ORDINALITY u(q, n) WHERE NOT q = ANY (v_pair) ORDER BY n);
    v_table[v_first] := v_pair[1];
    v_table[v_first + 1] := v_pair[2];
  END IF;
  RETURN p_state || jsonb_build_object('table', to_jsonb(v_table), 'queue', to_jsonb(v_queue));
END;
$$;

CREATE OR REPLACE FUNCTION public.record_table_game(p_event_id uuid, p_number int, p_winner int, p_loser int,
  p_winner_score int DEFAULT NULL, p_loser_score int DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
  v_game uuid;
  v_next int;
  v_slot int;
BEGIN
  -- p_number is the game this person expected to be next. Other tables may have
  -- finished since, so only games with these players in them matter.
  IF EXISTS (SELECT 1 FROM games g JOIN game_sides w ON w.game_id = g.id AND w.won AND w.entry = p_winner
             JOIN game_sides l ON l.game_id = g.id AND NOT l.won AND l.entry = p_loser
             WHERE g.event_id = p_event_id AND g.status = 'completed' AND g.position >= p_number
               AND g.recorded_by = auth_profile_id()) THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM games g JOIN game_sides s ON s.game_id = g.id AND s.entry IN (p_winner, p_loser)
             WHERE g.event_id = p_event_id AND g.status = 'completed' AND g.position >= p_number) THEN
    RAISE EXCEPTION 'Someone already scored this game';
  END IF;
  v_next := 1 + (SELECT count(*) FROM games WHERE event_id = p_event_id AND status = 'completed');
  v_slot := table_slot(v_event.state, p_winner);
  IF v_event.kind <> 'open_table' OR v_event.status <> 'active' OR v_slot IS NULL OR p_winner = p_loser
    OR v_slot IS DISTINCT FROM table_slot(v_event.state, p_loser) OR p_number IS NULL OR p_number NOT BETWEEN 1 AND v_next THEN
    RAISE EXCEPTION 'The table has changed. Check it and try again';
  END IF;

  PERFORM check_final_score(v_event, p_winner_score, p_loser_score);
  v_game := add_game(p_event_id, v_next);
  PERFORM seat_entry(v_game, 1, (v_event.state -> 'table' ->> (2 * v_slot))::int);
  PERFORM seat_entry(v_game, 2, (v_event.state -> 'table' ->> (2 * v_slot + 1))::int);
  UPDATE game_sides SET won = entry = p_winner, score = CASE WHEN NOT has_final_score(v_event) THEN (entry = p_winner)::int
    WHEN entry = p_winner THEN p_winner_score ELSE p_loser_score END WHERE game_id = v_game;
  UPDATE games SET status = 'completed', completed_at = clock_timestamp(), recorded_by = auth_profile_id(), previous_state = v_event.state
  WHERE id = v_game;
  UPDATE events SET state = next_table(p_event_id, v_event.state, p_winner) WHERE id = p_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.undo_table_game(p_event_id uuid, p_number int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
  v_game games%ROWTYPE;
  v_here int[];
  v_before int[];
  v_rest int[];
  v_table int[];
  v_size int;
BEGIN
  SELECT * INTO v_game FROM games WHERE event_id = p_event_id AND status = 'completed' ORDER BY position DESC LIMIT 1;
  IF v_event.kind <> 'open_table' OR v_game.position IS DISTINCT FROM p_number THEN
    RAISE EXCEPTION 'The table has changed. Check it and try again';
  END IF;
  IF v_event.status <> 'active' OR NOT can_change_result(p_event_id, v_game.recorded_by) THEN
    RAISE EXCEPTION 'This event is over';
  END IF;

  -- Everyone goes back to their own side. Someone who has left since is replaced
  -- by the next in line.
  v_here := ARRAY(SELECT jsonb_array_elements_text((v_event.state -> 'table') || (v_event.state -> 'queue'))::int);
  v_before := ARRAY(SELECT jsonb_array_elements_text(v_game.previous_state -> 'table')::int);
  v_size := jsonb_array_length(v_event.state -> 'table');
  v_rest := ARRAY(SELECT e FROM (
    SELECT DISTINCT ON (e) e, place, n FROM (
      SELECT e, 1 AS place, n FROM unnest(v_before[v_size + 1:]) WITH ORDINALITY u(e, n)
      UNION ALL SELECT e::int, 2, n FROM jsonb_array_elements_text(v_game.previous_state -> 'queue') WITH ORDINALITY u(e, n)
      UNION ALL SELECT e, 3, n FROM unnest(v_here) WITH ORDINALITY u(e, n)
    ) q WHERE e = ANY (v_here) AND NOT e = ANY (v_before[1:v_size]) ORDER BY e, place, n
  ) s ORDER BY place, n);
  FOR i IN 1 .. v_size LOOP
    IF v_before[i] = ANY (v_here) THEN v_table[i] := v_before[i];
    ELSE v_table[i] := v_rest[1]; v_rest := v_rest[2:];
    END IF;
  END LOOP;
  UPDATE games SET status = 'voided' WHERE id = v_game.id;
  UPDATE events SET state = v_event.state || jsonb_build_object('table', to_jsonb(v_table), 'queue', to_jsonb(v_rest))
  WHERE id = p_event_id;
END;
$$;

-- Chooses who plays now on one of the tables, counted from 1. Whoever steps off is next in line.
DROP FUNCTION public.set_table(uuid, int, int);
CREATE FUNCTION public.set_table(p_event_id uuid, p_one int, p_two int, p_table int DEFAULT 1)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
  v_table int[] := ARRAY(SELECT jsonb_array_elements_text(v_event.state -> 'table')::int);
  v_all int[] := v_table || ARRAY(SELECT jsonb_array_elements_text(v_event.state -> 'queue')::int);
BEGIN
  IF v_event.kind <> 'open_table' OR v_event.status <> 'active' OR p_one = p_two
    OR NOT coalesce(v_all @> ARRAY[p_one, p_two], false) THEN
    RAISE EXCEPTION 'Pick two who are playing tonight';
  END IF;
  IF p_table IS NULL OR p_table NOT BETWEEN 1 AND cardinality(v_table) / 2
    OR coalesce(table_slot(v_event.state, p_one), p_table - 1) <> p_table - 1
    OR coalesce(table_slot(v_event.state, p_two), p_table - 1) <> p_table - 1 THEN
    RAISE EXCEPTION 'They are playing on another table';
  END IF;
  v_table[2 * p_table - 1] := p_one;
  v_table[2 * p_table] := p_two;
  UPDATE events SET state = v_event.state || jsonb_build_object('table', to_jsonb(v_table),
    'queue', to_jsonb(ARRAY(SELECT e FROM unnest(v_all) WITH ORDINALITY u(e, n) WHERE NOT e = ANY (v_table) ORDER BY n)))
  WHERE id = p_event_id;
END;
$$;

-- ── How many tables ──────────────────────────────────────────────────────

-- Card tables nobody is using, adding new ones when there are too few. The
-- caller has locked the venue. Internal.
CREATE FUNCTION public.card_tables(p_place_id uuid, p_count int)
RETURNS uuid[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_ids uuid[] := ARRAY(
    SELECT q.id FROM place_equipment q WHERE q.place_id = p_place_id AND q.sport = 'cards' AND NOT table_in_use(q.id)
      AND NOT EXISTS (SELECT 1 FROM event_equipment ee JOIN events e ON e.id = ee.event_id
                      WHERE ee.equipment_id = q.id AND e.status = 'active')
    ORDER BY q.position LIMIT p_count);
  v_id uuid;
  v_n int := 1;
BEGIN
  WHILE cardinality(v_ids) < p_count LOOP
    INSERT INTO place_equipment (place_id, sport, name) VALUES (p_place_id, 'cards', 'Card Table ' || v_n)
    ON CONFLICT DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN v_ids := v_ids || v_id; END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_ids;
END;
$$;

-- Adds or removes tables while a card game is on. An added table takes the next
-- two teams in line. The last table's teams go to the front of the line when it
-- is removed.
CREATE FUNCTION public.set_card_tables(p_event_id uuid, p_count int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_tables uuid[];
  v_table int[];
  v_queue int[];
BEGIN
  PERFORM lock_place(place_id) FROM events WHERE id = p_event_id;
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_event.id IS NULL OR NOT can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only the person who started this, or a manager, can change its tables';
  END IF;
  IF v_event.status <> 'active' THEN RAISE EXCEPTION 'This event is over'; END IF;
  IF p_count IS NULL OR p_count NOT BETWEEN 1 AND 8 THEN RAISE EXCEPTION 'Pick 1 to 8 tables'; END IF;
  IF NOT EXISTS (SELECT 1 FROM game_types WHERE id = v_event.game_type_id AND sport = 'cards') THEN
    RAISE EXCEPTION 'Pick the tables for this game instead';
  END IF;

  IF v_event.kind <> 'open_table' THEN
    -- Tables with a game on them are the last to go
    v_tables := ARRAY(SELECT ee.equipment_id FROM event_equipment ee JOIN place_equipment q ON q.id = ee.equipment_id
      WHERE ee.event_id = p_event_id
      ORDER BY EXISTS (SELECT 1 FROM games g WHERE g.event_id = p_event_id AND g.equipment_id = q.id AND g.status = 'scheduled') DESC, q.position
      LIMIT p_count);
    IF cardinality(v_tables) < p_count THEN
      v_tables := v_tables || card_tables(v_event.place_id, p_count - cardinality(v_tables));
    END IF;
    PERFORM set_event_tables(p_event_id, v_tables);
    RETURN;
  END IF;

  IF v_event.state ->> 'rotation' = 'two_teams' AND p_count <> 1 THEN RAISE EXCEPTION 'Start another game for the other table'; END IF;
  v_table := ARRAY(SELECT jsonb_array_elements_text(v_event.state -> 'table')::int);
  v_queue := ARRAY(SELECT jsonb_array_elements_text(v_event.state -> 'queue')::int);
  IF 2 * p_count > cardinality(v_table) + cardinality(v_queue) THEN
    RAISE EXCEPTION 'Each table needs two teams';
  END IF;
  v_tables := coalesce(
    (SELECT array_agg(p::uuid ORDER BY n) FROM jsonb_array_elements_text(v_event.state -> 'places') WITH ORDINALITY u(p, n)),
    ARRAY(SELECT equipment_id FROM event_equipment WHERE event_id = p_event_id LIMIT 1));
  v_tables := v_tables[1:p_count];
  IF cardinality(v_tables) < p_count THEN
    v_tables := v_tables || card_tables(v_event.place_id, p_count - cardinality(v_tables));
  END IF;
  v_queue := v_table[2 * p_count + 1:] || v_queue;
  v_table := v_table[1:2 * p_count];
  v_table := v_table || v_queue[1:2 * p_count - cardinality(v_table)];
  v_queue := ARRAY(SELECT e FROM unnest(v_queue) WITH ORDINALITY u(e, n) WHERE NOT e = ANY (v_table) ORDER BY n);
  DELETE FROM event_equipment WHERE event_id = p_event_id AND NOT equipment_id = ANY (v_tables);
  INSERT INTO event_equipment (event_id, equipment_id) SELECT p_event_id, t FROM unnest(v_tables) t ON CONFLICT DO NOTHING;
  UPDATE events SET state = v_event.state || jsonb_build_object('table', to_jsonb(v_table), 'queue', to_jsonb(v_queue), 'places', to_jsonb(v_tables))
  WHERE id = p_event_id;
  PERFORM assign_tables(v_event.place_id);
END;
$$;

-- Starts a card game on p_count tables. p_style is 'two_teams', 'king_of_table'
-- or 'tournament'. For two teams each table is a game of its own: teams 1 and 2
-- are on the first, 3 and 4 on the next. Returns the first one.
CREATE FUNCTION public.start_cards(
  p_id uuid, p_place_id uuid, p_game_type_id uuid, p_style text, p_players jsonb, p_mode text, p_count int DEFAULT 1,
  p_name text DEFAULT NULL, p_bracket text DEFAULT 'single')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM events WHERE id = p_id AND created_by = auth_profile_id()) THEN RETURN p_id; END IF;
  PERFORM lock_place(p_place_id);
  IF p_style IS NULL OR p_style NOT IN ('two_teams', 'king_of_table', 'tournament') OR p_mode NOT IN ('doubles', 'triples') THEN
    RAISE EXCEPTION 'Pick how to play';
  END IF;
  IF p_count IS NULL OR p_count NOT BETWEEN 1 AND 8 THEN RAISE EXCEPTION 'Pick 1 to 8 tables'; END IF;
  IF p_style = 'two_teams' THEN
    IF 2 * p_count <> (SELECT count(DISTINCT p ->> 'team') FROM jsonb_array_elements(p_players) p) THEN
      RAISE EXCEPTION 'Each table needs two teams';
    END IF;
    FOR i IN 1 .. p_count LOOP
      v_id := CASE WHEN i = 1 THEN p_id ELSE gen_random_uuid() END;
      PERFORM create_event(v_id, p_place_id, 'open_table', p_game_type_id, (
        SELECT coalesce(jsonb_agg(p || jsonb_build_object('team', (p ->> 'team')::int - 2 * (i - 1)) ORDER BY n), '[]')
        FROM jsonb_array_elements(p_players) WITH ORDINALITY u(p, n) WHERE (p ->> 'team')::int IN (2 * i - 1, 2 * i)),
        p_mode, p_option => p_style);
      PERFORM set_card_tables(v_id, 1);
    END LOOP;
  ELSE
    PERFORM create_event(p_id, p_place_id, CASE p_style WHEN 'tournament' THEN 'tournament' ELSE 'open_table' END, p_game_type_id,
      p_players, p_mode, p_name => p_name, p_option => CASE p_style WHEN 'tournament' THEN p_bracket ELSE p_style END);
    PERFORM set_card_tables(p_id, p_count);
  END IF;
  RETURN p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_event_tables(p_event_id uuid, p_tables uuid[])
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
    IF jsonb_array_length(v_event.state -> 'table') > 2 THEN RAISE EXCEPTION 'Change the number of tables instead'; END IF;
    UPDATE events SET state = state - 'places' WHERE id = p_event_id;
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

-- ── Reading ──────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.place_events(p_place_id uuid, p_limit int DEFAULT 20, p_before timestamptz DEFAULT NULL, p_active boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'kind', e.kind, 'name', e.name, 'game', gt.name, 'rotation', e.state ->> 'rotation', 'status', e.status, 'created_at', e.created_at,
    'format', e.format, 'target', e.target,
    'players', (SELECT count(DISTINCT person_of(ep)) FROM event_players ep WHERE ep.event_id = e.id),
    'winner', CASE WHEN e.status = 'completed' AND event_winner(e.id) IS NOT NULL THEN
      CASE WHEN e.kind = 'team_round_robin' THEN 'Team ' || event_winner(e.id) ELSE entry_name(e.id, event_winner(e.id)) END END,
    'sides', CASE WHEN e.kind = 'match' THEN (
      SELECT jsonb_agg(jsonb_build_object('name', entry_name(e.id, s.entry), 'score', s.score, 'won', s.won) ORDER BY s.side)
      FROM game_sides s JOIN games g ON g.id = s.game_id WHERE g.event_id = e.id)
      WHEN e.state ->> 'rotation' = 'two_teams' THEN (
        SELECT jsonb_agg(jsonb_build_object('name', entry_name(e.id, t), 'won', NULL, 'score', (
          SELECT coalesce(sum(s.score), 0) FROM game_sides s JOIN games g ON g.id = s.game_id
          WHERE g.event_id = e.id AND g.status = 'completed' AND s.entry = t)) ORDER BY t) FROM generate_series(1, 2) t) END
  ) ORDER BY e.created_at DESC), '[]')
  FROM (
    SELECT * FROM events
    WHERE place_id = p_place_id AND place_role(p_place_id) IS NOT NULL AND status <> 'cancelled'
      AND (p_before IS NULL OR created_at < p_before) AND (NOT p_active OR status = 'active')
    ORDER BY created_at DESC LIMIT least(greatest(p_limit, 1), 100)
  ) e JOIN game_types gt ON gt.id = e.game_type_id
$$;

CREATE OR REPLACE FUNCTION public.tv_screen(p_token text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'venue', jsonb_build_object('name', p.name, 'accent_color', p.accent_color, 'logo_url', p.logo_url),
    'code', CASE WHEN p.closed_at IS NULL THEN (SELECT c.code FROM place_codes c WHERE c.place_id = p.id) END,
    'pinned', t.pinned,
    'tables', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'sport', q.sport) ORDER BY q.position), '[]')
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
  public.table_slot(jsonb, int), public.set_table(uuid, int, int, int), public.card_tables(uuid, int), public.set_card_tables(uuid, int),
  public.start_cards(uuid, uuid, uuid, text, jsonb, text, int, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.set_table(uuid, int, int, int), public.set_card_tables(uuid, int),
  public.start_cards(uuid, uuid, uuid, text, jsonb, text, int, text, text)
  TO authenticated;
