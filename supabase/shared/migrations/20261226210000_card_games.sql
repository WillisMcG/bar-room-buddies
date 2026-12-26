-- Card games: euchre and pepper, teams of two or three, with the final score of
-- each game. Two teams can keep playing all night with a running total.

ALTER TABLE public.game_types ADD CONSTRAINT game_types_sport_check CHECK (sport IN ('pool', 'cards'));
ALTER TABLE public.place_equipment ADD CONSTRAINT place_equipment_sport_check CHECK (sport IN ('pool', 'cards'));
GRANT INSERT (sport) ON public.game_types, public.place_equipment TO authenticated;

-- For cards, target is the score a game is usually played to
INSERT INTO public.game_types (id, sport, name, format, target, rules) VALUES
  ('5f0b7c1e-3a64-4d0b-9c55-7e1f2f6f7a10', 'cards', 'Euchre', 'single', 10, 'First team to 10 points wins. Enter the final score of each game.'),
  ('b3d1c2a8-94e7-4f6d-8a1b-60c9d4be5a22', 'cards', 'Pepper', 'single', NULL, 'A team that misses its bid loses what it bid, so a score can be below zero. Enter the final score of each game.');

ALTER TABLE public.events DROP CONSTRAINT events_mode_check;
ALTER TABLE public.events ADD CONSTRAINT events_mode_check CHECK (mode IN ('singles', 'doubles', 'scotch_doubles', 'triples'));

-- ── Team names for three ─────────────────────────────────────────────────

-- The people on a team, smallest id first. person_c is null for a pair.
ALTER TABLE public.place_pairs ADD COLUMN person_c uuid;
ALTER TABLE public.place_pairs DROP CONSTRAINT place_pairs_pkey;
CREATE UNIQUE INDEX place_pairs_people_idx ON public.place_pairs (place_id, person_a, person_b, person_c) NULLS NOT DISTINCT;

CREATE FUNCTION public.team_people(p_event_id uuid, p_team int)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT array_agg(coalesce(profile_id, guest_id) ORDER BY coalesce(profile_id, guest_id))
    FILTER (WHERE coalesce(profile_id, guest_id) IS NOT NULL)
  FROM event_players WHERE event_id = p_event_id AND team = p_team
$$;

-- A player's name, or a team's name.
CREATE OR REPLACE FUNCTION public.entry_name(p_event_id uuid, p_team int)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((
      SELECT pp.name FROM place_pairs pp JOIN events e ON e.place_id = pp.place_id
      WHERE e.id = p_event_id AND cardinality(q.people) IN (2, 3)
        AND pp.person_a = q.people[1] AND pp.person_b = q.people[2] AND pp.person_c IS NOT DISTINCT FROM q.people[3]
    ), (SELECT string_agg(player_name(ep), ' & ' ORDER BY ep.seat) FROM event_players ep WHERE ep.event_id = p_event_id AND ep.team = p_team))
  FROM (SELECT team_people(p_event_id, p_team) AS people) q
$$;

CREATE OR REPLACE FUNCTION public.add_event_players(p_event_id uuid, p_players jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_added int;
BEGIN
  SELECT * INTO v_event FROM events WHERE id = p_event_id;
  IF jsonb_typeof(p_players) IS DISTINCT FROM 'array' OR jsonb_array_length(p_players) > 128 THEN
    RAISE EXCEPTION 'Pick the players first';
  END IF;

  -- The joins drop anyone who is not an active member or guest of this venue.
  INSERT INTO event_players (event_id, team, seat, profile_id, guest_id)
  SELECT p_event_id, (x.p ->> 'team')::smallint,
    row_number() OVER (PARTITION BY x.p ->> 'team' ORDER BY x.n) - 1, m.profile_id, g.id
  FROM jsonb_array_elements(p_players) WITH ORDINALITY x(p, n)
  LEFT JOIN place_members m ON m.place_id = v_event.place_id AND m.status = 'active'
    AND m.profile_id = (x.p ->> 'profile_id')::uuid
  LEFT JOIN place_guests g ON g.place_id = v_event.place_id AND g.id = (x.p ->> 'guest_id')::uuid
  WHERE num_nonnulls(m.profile_id, g.id) = 1 AND (x.p ->> 'team') ~ '^[0-9]{1,3}$';
  GET DIAGNOSTICS v_added = ROW_COUNT;
  IF v_added <> jsonb_array_length(p_players) OR EXISTS (
    SELECT 1 FROM event_players ep WHERE ep.event_id = p_event_id
      AND (v_event.state IS NULL OR v_event.state -> 'table' @> to_jsonb(ep.team)
        OR v_event.state -> 'queue' @> to_jsonb(ep.team))
    GROUP BY person_of(ep) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Everyone must be at this venue, and picked only once';
  END IF;
  IF v_event.kind <> 'team_round_robin' AND EXISTS (
    SELECT 1 FROM event_players WHERE event_id = p_event_id GROUP BY team
    HAVING count(*) <> CASE v_event.mode WHEN 'singles' THEN 1 WHEN 'triples' THEN 3 ELSE 2 END
  ) THEN
    RAISE EXCEPTION 'Every team needs % players', CASE v_event.mode WHEN 'triples' THEN 'three' ELSE 'two' END;
  END IF;

  IF v_event.mode <> 'singles' THEN
    INSERT INTO place_pairs (place_id, person_a, person_b, person_c, name)
    SELECT v_event.place_id, n.people[1], n.people[2], n.people[3], left(btrim(n.name), 60)
    FROM (SELECT team_people(p_event_id, (p ->> 'team')::int) AS people, max(p ->> 'team_name') AS name
          FROM jsonb_array_elements(p_players) p GROUP BY p ->> 'team') n
    WHERE btrim(n.name) <> ''
    ON CONFLICT DO NOTHING;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.name_pair(p_event_id uuid, p_team int, p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
BEGIN
  IF btrim(coalesce(p_name, '')) = '' THEN RAISE EXCEPTION 'Type a team name'; END IF;
  INSERT INTO place_pairs (place_id, person_a, person_b, person_c, name)
  SELECT v_event.place_id, q.people[1], q.people[2], q.people[3], left(btrim(p_name), 60)
  FROM (SELECT team_people(p_event_id, p_team) AS people) q WHERE cardinality(q.people) IN (2, 3)
  ON CONFLICT (place_id, person_a, person_b, person_c) DO UPDATE SET name = excluded.name;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only teams of two or three can have a team name'; END IF;
END;
$$;

-- ── Final scores ─────────────────────────────────────────────────────────

-- Whether each game has a final score: cards, unless a match is best of several.
CREATE FUNCTION public.has_final_score(p_event public.events)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_event.format = 'single' AND EXISTS (SELECT 1 FROM game_types WHERE id = p_event.game_type_id AND sport = 'cards')
$$;

CREATE FUNCTION public.check_final_score(p_event public.events, p_winner_score int, p_loser_score int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT has_final_score(p_event) THEN RETURN; END IF;
  IF p_winner_score IS NULL OR p_loser_score IS NULL THEN RAISE EXCEPTION 'Type the final score'; END IF;
  IF p_winner_score <= p_loser_score THEN RAISE EXCEPTION 'The winner needs the higher score'; END IF;
  IF p_winner_score > 999 OR p_loser_score < -999 THEN RAISE EXCEPTION 'That score is too large'; END IF;
END;
$$;

DROP FUNCTION public.record_rack(uuid, int, int);

-- Cards also need the final score.
CREATE FUNCTION public.record_rack(p_game_id uuid, p_number int, p_side int,
  p_winner_score int DEFAULT NULL, p_loser_score int DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event((SELECT event_id FROM games WHERE id = p_game_id));
  v_score int;
BEGIN
  IF EXISTS (SELECT 1 FROM racks WHERE game_id = p_game_id AND number = p_number) THEN
    IF EXISTS (SELECT 1 FROM racks WHERE game_id = p_game_id AND number = p_number AND side = p_side
               AND recorded_by = auth_profile_id()) THEN RETURN; END IF;
    RAISE EXCEPTION 'Someone already scored this rack';
  END IF;
  IF v_event.kind NOT IN ('match', 'tournament') OR v_event.status <> 'active' OR p_side NOT IN (1, 2)
    OR p_number IS DISTINCT FROM 1 + (SELECT count(*) FROM racks WHERE game_id = p_game_id)
    OR NOT EXISTS (SELECT 1 FROM games WHERE id = p_game_id AND status = 'scheduled')
    OR EXISTS (SELECT 1 FROM game_sides WHERE game_id = p_game_id AND entry IS NULL) THEN
    RAISE EXCEPTION 'The score has changed. Check it and try again';
  END IF;

  PERFORM check_final_score(v_event, p_winner_score, p_loser_score);
  INSERT INTO racks (game_id, number, side, recorded_by) VALUES (p_game_id, p_number, p_side, auth_profile_id());
  UPDATE game_sides SET score = score + 1 WHERE game_id = p_game_id AND side = p_side RETURNING score INTO v_score;
  IF v_score >= (CASE v_event.format WHEN 'single' THEN 1 WHEN 'race_to' THEN v_event.target ELSE (v_event.target + 1) / 2 END) THEN
    UPDATE game_sides SET won = side = p_side WHERE game_id = p_game_id;
    IF has_final_score(v_event) THEN
      UPDATE game_sides SET score = CASE WHEN side = p_side THEN p_winner_score ELSE p_loser_score END WHERE game_id = p_game_id;
    END IF;
    UPDATE games SET status = 'completed', completed_at = now(), recorded_by = auth_profile_id() WHERE id = p_game_id;
    PERFORM advance_game(p_game_id);
    PERFORM settle_event(v_event.id);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.undo_rack(p_game_id uuid, p_number int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event((SELECT event_id FROM games WHERE id = p_game_id));
  v_rack racks%ROWTYPE;
  v_game games%ROWTYPE;
BEGIN
  SELECT * INTO v_game FROM games WHERE id = p_game_id;
  SELECT * INTO v_rack FROM racks WHERE game_id = p_game_id ORDER BY number DESC LIMIT 1;
  IF v_rack.number IS DISTINCT FROM p_number THEN RAISE EXCEPTION 'The score has changed. Check it and try again'; END IF;
  IF NOT can_change_result(v_event.id, v_rack.recorded_by) THEN RAISE EXCEPTION 'Ask an owner or manager to change this score'; END IF;
  IF v_event.ended_early THEN RAISE EXCEPTION 'This event is over'; END IF;

  PERFORM log_correction(p_game_id);
  IF v_game.status = 'completed' THEN
    PERFORM retract_side(v_game.winner_game, v_game.winner_side);
    PERFORM retract_side(v_game.loser_game, v_game.loser_side);
    UPDATE games SET status = 'scheduled', completed_at = NULL, recorded_by = NULL WHERE id = p_game_id;
    UPDATE game_sides SET won = NULL WHERE game_id = p_game_id;
  END IF;
  DELETE FROM racks WHERE game_id = p_game_id AND number = p_number;
  UPDATE game_sides SET score = CASE WHEN v_event.format = 'single' THEN 0 ELSE score - (side = v_rack.side)::int END WHERE game_id = p_game_id;
  PERFORM settle_event(v_event.id);
END;
$$;

DROP FUNCTION public.record_table_game(uuid, int, int, int);

CREATE FUNCTION public.record_table_game(p_event_id uuid, p_number int, p_winner int, p_loser int,
  p_winner_score int DEFAULT NULL, p_loser_score int DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
  v_game uuid;
BEGIN
  SELECT id INTO v_game FROM games WHERE event_id = p_event_id AND position = p_number AND status = 'completed';
  IF v_game IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM games g JOIN game_sides s ON s.game_id = g.id AND s.won AND s.entry = p_winner
               WHERE g.id = v_game AND g.recorded_by = auth_profile_id()) THEN RETURN; END IF;
    RAISE EXCEPTION 'Someone already scored this game';
  END IF;
  IF v_event.kind <> 'open_table' OR v_event.status <> 'active' OR p_winner = p_loser
    OR NOT v_event.state -> 'table' @> jsonb_build_array(p_winner, p_loser)
    OR p_number IS DISTINCT FROM 1 + (SELECT count(*) FROM games WHERE event_id = p_event_id AND status = 'completed') THEN
    RAISE EXCEPTION 'The table has changed. Check it and try again';
  END IF;

  PERFORM check_final_score(v_event, p_winner_score, p_loser_score);
  v_game := add_game(p_event_id, p_number);
  PERFORM seat_entry(v_game, 1, (v_event.state #>> '{table,0}')::int);
  PERFORM seat_entry(v_game, 2, (v_event.state #>> '{table,1}')::int);
  UPDATE game_sides SET won = entry = p_winner, score = CASE WHEN NOT has_final_score(v_event) THEN (entry = p_winner)::int
    WHEN entry = p_winner THEN p_winner_score ELSE p_loser_score END WHERE game_id = v_game;
  UPDATE games SET status = 'completed', completed_at = clock_timestamp(), recorded_by = auth_profile_id(), previous_state = v_event.state
  WHERE id = v_game;
  UPDATE events SET state = next_table(p_event_id, v_event.state, p_winner) WHERE id = p_event_id;
END;
$$;

-- ── The same two teams all night ─────────────────────────────────────────

-- An open table whose rotation is 'two_teams' has no line: next_table puts the
-- same two back on.
CREATE OR REPLACE FUNCTION public.create_event(
  p_id uuid, p_place_id uuid, p_kind text, p_game_type_id uuid, p_players jsonb,
  p_mode text DEFAULT 'singles', p_format text DEFAULT 'single', p_target int DEFAULT NULL,
  p_name text DEFAULT NULL, p_option text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_entries int;
  v_ids uuid[];
  v_two uuid[];
  v_size int;
  v_position int := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM events WHERE id = p_id AND created_by = auth_profile_id()) THEN RETURN p_id; END IF;
  IF place_role(p_place_id) IS NULL OR NOT place_is_open(p_place_id) THEN
    RAISE EXCEPTION 'You cannot start games at this venue';
  END IF;
  IF p_kind = 'tournament' AND place_role(p_place_id) NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'Only owners and managers can run tournaments';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM game_types WHERE id = p_game_type_id AND (place_id IS NULL OR place_id = p_place_id)) THEN
    RAISE EXCEPTION 'Pick a game';
  END IF;
  IF p_format <> 'single' AND p_target IS NULL OR p_format = 'best_of' AND p_target % 2 = 0 THEN
    RAISE EXCEPTION 'Best of needs an odd number';
  END IF;
  IF p_kind = 'open_table' AND coalesce(p_option, '') NOT IN ('king_of_table', 'winners_out', 'round_robin', 'straight_rotation', 'two_teams') THEN
    RAISE EXCEPTION 'Pick who stays on the table';
  END IF;

  INSERT INTO events (id, place_id, kind, name, game_type_id, mode, format, target, bracket, state, created_by)
  VALUES (p_id, p_place_id, p_kind, nullif(btrim(p_name), ''),
    -- Team round robin is always single games of 8-ball
    CASE WHEN p_kind = 'team_round_robin' THEN '22acd847-51b5-43f4-98c0-ebff66f23a51' ELSE p_game_type_id END,
    CASE WHEN p_kind = 'team_round_robin' THEN 'singles' ELSE p_mode END,
    CASE WHEN p_kind IN ('match', 'tournament') THEN p_format ELSE 'single' END,
    CASE WHEN p_kind IN ('match', 'tournament') AND p_format <> 'single' THEN p_target END,
    CASE WHEN p_kind = 'tournament' THEN coalesce(p_option, 'single') END,
    CASE WHEN p_kind = 'open_table' THEN (
      SELECT jsonb_build_object('rotation', p_option,
        'table', coalesce(jsonb_agg(team ORDER BY team) FILTER (WHERE team <= 2), '[]'),
        'queue', coalesce(jsonb_agg(team ORDER BY team) FILTER (WHERE team > 2), '[]'))
      FROM (SELECT DISTINCT (p ->> 'team')::int AS team FROM jsonb_array_elements(p_players) p) t) END,
    auth_profile_id());
  PERFORM add_event_players(p_id, p_players);

  SELECT count(DISTINCT team) INTO v_entries FROM event_players WHERE event_id = p_id;
  IF v_entries < 2 OR ((p_kind = 'match' OR p_kind = 'open_table' AND p_option = 'two_teams') AND v_entries > 2) THEN RAISE EXCEPTION 'Pick two sides'; END IF;
  IF v_entries <> (SELECT max(team) FROM event_players WHERE event_id = p_id)
    OR EXISTS (SELECT 1 FROM event_players WHERE event_id = p_id AND team < 1) THEN
    RAISE EXCEPTION 'Pick two teams';
  END IF;

  IF p_kind = 'match' THEN
    PERFORM add_game(p_id, 1);
    PERFORM seat_entry(g.id, s.side, s.side) FROM games g, (VALUES (1), (2)) s(side) WHERE g.event_id = p_id;
  ELSIF p_kind = 'tournament' THEN
    IF v_entries > 64 THEN RAISE EXCEPTION 'A tournament can have up to 64 entries'; END IF;
    IF p_option = 'double' AND v_entries < 3 THEN RAISE EXCEPTION 'Double elimination needs at least 3'; END IF;
    PERFORM build_bracket(p_id);
  ELSIF p_kind = 'team_round_robin' THEN
    SELECT array_agg(id ORDER BY seat) FILTER (WHERE team = 1), array_agg(id ORDER BY seat) FILTER (WHERE team = 2)
    INTO v_ids, v_two FROM event_players WHERE event_id = p_id;
    IF v_entries <> 2 OR abs(cardinality(v_ids) - cardinality(v_two)) > 1 THEN
      RAISE EXCEPTION 'Teams must be even, or one player apart';
    END IF;
    IF cardinality(v_ids) > 12 OR cardinality(v_two) > 12 THEN RAISE EXCEPTION 'Pick up to 24 players'; END IF;
    -- Each round shifts team two along by one, so nobody plays twice in a round.
    -- With uneven teams, meeting the empty seat means sitting out.
    v_size := greatest(cardinality(v_ids), cardinality(v_two));
    FOR r IN 0 .. v_size - 1 LOOP
      FOR i IN 0 .. v_size - 1 LOOP
        CONTINUE WHEN i >= cardinality(v_ids) OR (i + r) % v_size >= cardinality(v_two);
        v_position := v_position + 1;
        PERFORM add_player_game(p_id, v_position, r + 1, false, v_ids[i + 1], v_two[(i + r) % v_size + 1]);
      END LOOP;
    END LOOP;
  END IF;
  RETURN p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_to_line(p_event events, p_players jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_team int;
  v_old int;
BEGIN
  IF p_event.kind <> 'open_table' OR p_event.status <> 'active' THEN RAISE EXCEPTION 'This event is over'; END IF;
  IF p_event.state ->> 'rotation' = 'two_teams' THEN RAISE EXCEPTION 'This game is only for these two teams'; END IF;
  SELECT 1 + max(team) INTO v_team FROM event_players WHERE event_id = p_event.id;
  IF v_team > 128 THEN RAISE EXCEPTION 'This table is full'; END IF;
  UPDATE events SET state = jsonb_set(state, '{queue}', (state -> 'queue') || to_jsonb(v_team)) WHERE id = p_event.id;
  PERFORM add_event_players(p_event.id, (
    SELECT jsonb_agg(p || jsonb_build_object('team', v_team)) FROM jsonb_array_elements(p_players) p));

  -- Someone who comes back keeps their old place in the scores
  SELECT o.team INTO v_old FROM (
    SELECT ep.team, array_agg(person_of(ep) ORDER BY person_of(ep)) AS people
    FROM event_players ep WHERE ep.event_id = p_event.id GROUP BY ep.team
  ) o JOIN (
    SELECT array_agg(person_of(ep) ORDER BY person_of(ep)) AS people
    FROM event_players ep WHERE ep.event_id = p_event.id AND ep.team = v_team
  ) n ON n.people = o.people WHERE o.team <> v_team;
  IF v_old IS NOT NULL THEN
    DELETE FROM event_players WHERE event_id = p_event.id AND team = v_team;
    UPDATE events SET state = jsonb_set(state, '{queue}', (state -> 'queue') - -1 || to_jsonb(v_old)) WHERE id = p_event.id;
  END IF;
END;
$$;

-- p_partner is one person, or a list for teams of three.
CREATE OR REPLACE FUNCTION public.join_line(p_event_id uuid, p_partner jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
BEGIN
  PERFORM lock_place(place_id) FROM events WHERE id = p_event_id;
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_event.id IS NULL OR place_role(v_event.place_id) IS NULL THEN
    RAISE EXCEPTION 'You are not a member of this venue';
  END IF;
  PERFORM add_to_line(v_event, jsonb_build_array(jsonb_build_object('profile_id', auth_profile_id()))
    || CASE WHEN p_partner IS NULL THEN '[]'::jsonb WHEN jsonb_typeof(p_partner) = 'array' THEN p_partner ELSE jsonb_build_array(p_partner) END);
END;
$$;

-- ── Reading ──────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.place_tables(p_place_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'sport', q.sport, 'in_use', table_in_use(q.id)) ORDER BY q.position), '[]')
  FROM place_equipment q WHERE q.place_id = p_place_id AND place_role(p_place_id) IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION public.event_view(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'id', e.id, 'place_id', e.place_id, 'kind', e.kind, 'name', e.name, 'game', gt.name, 'sport', gt.sport,
    'play_to', CASE WHEN has_final_score(e) THEN gt.target END,
    'mode', e.mode, 'format', e.format, 'target', e.target, 'bracket', e.bracket, 'state', e.state,
    'status', e.status, 'ended_early', e.ended_early, 'created_at', e.created_at, 'completed_at', e.completed_at,
    'can_score', can_score_event(e.id), 'can_manage', can_manage_event(e.id),
    'can_void', place_role(e.place_id) IN ('owner', 'manager'),
    'has_tables', EXISTS (SELECT 1 FROM place_equipment q WHERE q.place_id = e.place_id AND q.sport = gt.sport),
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
      FROM game_sides s JOIN games g ON g.id = s.game_id WHERE g.event_id = e.id) END
  ) ORDER BY e.created_at DESC), '[]')
  FROM (
    SELECT * FROM events
    WHERE place_id = p_place_id AND place_role(p_place_id) IS NOT NULL AND status <> 'cancelled'
      AND (p_before IS NULL OR created_at < p_before) AND (NOT p_active OR status = 'active')
    ORDER BY created_at DESC LIMIT least(greatest(p_limit, 1), 100)
  ) e JOIN game_types gt ON gt.id = e.game_type_id
$$;

DROP FUNCTION public.place_records(uuid, uuid, timestamptz);

CREATE FUNCTION public.place_records(p_place_id uuid, p_game_type_id uuid DEFAULT NULL, p_since timestamptz DEFAULT NULL, p_sport text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.name), '[]') FROM (
    SELECT q.person, coalesce((SELECT p.name FROM profiles p WHERE p.id = q.person), min(q.name)) AS name,
      count(*) FILTER (WHERE q.won) AS wins, count(*) FILTER (WHERE NOT q.won) AS losses
    FROM (
      SELECT person_of(ep) AS person, player_name(ep) AS name, s.won
      FROM games g
      JOIN events e ON e.id = g.event_id
      JOIN game_players gp ON gp.game_id = g.id
      JOIN game_sides s ON s.game_id = g.id AND s.side = gp.side
      JOIN event_players ep ON ep.id = gp.event_player_id
      WHERE g.place_id = p_place_id AND place_role(p_place_id) IS NOT NULL AND g.status = 'completed'
        AND (p_game_type_id IS NULL OR e.game_type_id = p_game_type_id)
        AND (p_sport IS NULL OR EXISTS (SELECT 1 FROM game_types gt WHERE gt.id = e.game_type_id AND gt.sport = p_sport))
        AND (p_since IS NULL OR g.completed_at >= p_since)
    ) q
    WHERE q.person IS NOT NULL GROUP BY q.person
  ) r
$$;

REVOKE EXECUTE ON FUNCTION
  public.team_people(uuid, int), public.has_final_score(events), public.check_final_score(events, int, int),
  public.record_rack(uuid, int, int, int, int), public.record_table_game(uuid, int, int, int, int, int),
  public.place_records(uuid, uuid, timestamptz, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.record_rack(uuid, int, int, int, int), public.record_table_game(uuid, int, int, int, int, int),
  public.place_records(uuid, uuid, timestamptz, text)
  TO authenticated;
