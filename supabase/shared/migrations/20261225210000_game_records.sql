-- One record for every game played at a venue, and the team round robin event.
-- A game has sides, and each side has players, so doubles and games with more
-- than two sides fit later. All changes go through the functions below.

CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('team_round_robin')),
  -- cancelled: started by mistake; none of its games count.
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  ended_early boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX events_place_idx ON public.events (place_id, created_at DESC);

-- Both columns are null once someone deletes their account.
CREATE TABLE public.event_players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  team smallint NOT NULL,
  seat smallint NOT NULL,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  guest_id uuid REFERENCES public.place_guests(id),
  UNIQUE (event_id, team, seat),
  CHECK (num_nonnulls(profile_id, guest_id) <= 1)
);
CREATE INDEX event_players_profile_idx ON public.event_players (profile_id);
CREATE INDEX event_players_guest_idx ON public.event_players (guest_id);

CREATE TABLE public.games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  event_id uuid REFERENCES public.events(id) ON DELETE CASCADE,
  sport text NOT NULL DEFAULT 'pool',
  game text NOT NULL,
  round smallint,
  position smallint,
  is_decider boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'voided')),
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE INDEX games_event_idx ON public.games (event_id);
CREATE INDEX games_place_idx ON public.games (place_id, completed_at DESC);

CREATE TABLE public.game_sides (
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  side smallint NOT NULL,
  points numeric(6, 1),
  won boolean,
  PRIMARY KEY (game_id, side)
);

CREATE TABLE public.game_players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL,
  side smallint NOT NULL,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  guest_id uuid REFERENCES public.place_guests(id),
  FOREIGN KEY (game_id, side) REFERENCES public.game_sides(game_id, side) ON DELETE CASCADE,
  CHECK (num_nonnulls(profile_id, guest_id) <= 1)
);
CREATE INDEX game_players_game_idx ON public.game_players (game_id, side);
CREATE INDEX game_players_profile_idx ON public.game_players (profile_id);
CREATE INDEX game_players_guest_idx ON public.game_players (guest_id);

CREATE TABLE public.game_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  previous jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX game_corrections_game_idx ON public.game_corrections (game_id);

-- ── Row rules: members read their venue's games; nobody writes directly ──
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_sides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_corrections ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.events, public.event_players, public.games, public.game_sides,
  public.game_players, public.game_corrections FROM anon, authenticated;
GRANT SELECT ON public.events, public.event_players, public.games, public.game_sides,
  public.game_players, public.game_corrections TO authenticated;

CREATE POLICY events_select ON public.events FOR SELECT TO authenticated
  USING (place_role(place_id) IS NOT NULL OR is_super_admin());
CREATE POLICY event_players_select ON public.event_players FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events e WHERE e.id = event_id));
CREATE POLICY games_select ON public.games FOR SELECT TO authenticated
  USING (place_role(place_id) IS NOT NULL OR is_super_admin());
CREATE POLICY game_sides_select ON public.game_sides FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM games g WHERE g.id = game_id));
CREATE POLICY game_players_select ON public.game_players FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM games g WHERE g.id = game_id));
CREATE POLICY game_corrections_select ON public.game_corrections FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM games g WHERE g.id = game_id));

-- ── Internal helpers ─────────────────────────────────────────────────────

-- Who may score an event: anyone playing in it, whoever started it, and the
-- venue's owners and managers. They must still be members.
CREATE FUNCTION public.can_score_event(p_event_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM events e
    WHERE e.id = p_event_id
      AND place_role(e.place_id) IS NOT NULL
      AND (place_role(e.place_id) IN ('owner', 'manager')
        OR e.created_by = auth_profile_id()
        OR EXISTS (SELECT 1 FROM event_players p WHERE p.event_id = e.id AND p.profile_id = auth_profile_id()))
  )
$$;

CREATE FUNCTION public.can_manage_event(p_event_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM events e
    WHERE e.id = p_event_id
      AND place_role(e.place_id) IS NOT NULL
      AND (place_role(e.place_id) IN ('owner', 'manager') OR e.created_by = auth_profile_id())
  )
$$;

-- Team totals. The deciding game only breaks a tie, so it is left out.
CREATE FUNCTION public.event_totals(p_event_id uuid)
RETURNS TABLE (team smallint, points numeric, wins bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.team::smallint, coalesce(sum(s.points), 0), count(*) FILTER (WHERE s.won)
  FROM (VALUES (1), (2)) t(team)
  LEFT JOIN (
    SELECT gs.* FROM game_sides gs JOIN games g ON g.id = gs.game_id
    WHERE g.event_id = p_event_id AND g.status = 'completed' AND NOT g.is_decider
  ) s ON s.side = t.team
  GROUP BY t.team ORDER BY t.team
$$;

-- Most points wins, then most game wins, then the deciding game. Null: level.
CREATE FUNCTION public.event_leader(p_event_id uuid)
RETURNS smallint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN (a.points, a.wins) > (b.points, b.wins) THEN 1::smallint
    WHEN (a.points, a.wins) < (b.points, b.wins) THEN 2::smallint
    ELSE (SELECT gs.side FROM game_sides gs JOIN games g ON g.id = gs.game_id
          WHERE g.event_id = p_event_id AND g.is_decider AND g.status = 'completed' AND gs.won)
  END
  FROM event_totals(p_event_id) a, event_totals(p_event_id) b
  WHERE a.team = 1 AND b.team = 2
$$;

CREATE FUNCTION public.add_event_game(p_event_id uuid, p_round int, p_position int, p_decider boolean, p_player_one uuid, p_player_two uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_game uuid;
BEGIN
  INSERT INTO games (place_id, event_id, game, round, position, is_decider)
  SELECT place_id, id, '8-ball', p_round, p_position, p_decider FROM events WHERE id = p_event_id
  RETURNING id INTO v_game;
  INSERT INTO game_sides (game_id, side) VALUES (v_game, 1), (v_game, 2);
  INSERT INTO game_players (game_id, side, profile_id, guest_id)
  SELECT v_game, team, profile_id, guest_id FROM event_players WHERE id IN (p_player_one, p_player_two);
  RETURN v_game;
END;
$$;

-- Completes the event once every game is played and someone is ahead.
CREATE FUNCTION public.settle_event(p_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_done boolean;
BEGIN
  SELECT NOT EXISTS (SELECT 1 FROM games WHERE event_id = p_event_id AND status = 'scheduled' AND NOT is_decider)
    AND event_leader(p_event_id) IS NOT NULL INTO v_done;
  -- A correction can break the tie before the deciding game is played.
  IF v_done THEN
    DELETE FROM games WHERE event_id = p_event_id AND is_decider AND status = 'scheduled';
  END IF;
  UPDATE events SET
    status = CASE WHEN v_done THEN 'completed' ELSE 'active' END,
    completed_at = CASE WHEN v_done THEN coalesce(completed_at, now()) END
  WHERE id = p_event_id AND NOT ended_early;
END;
$$;

CREATE FUNCTION public.write_result(p_game_id uuid, p_winner int, p_loser_points numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_winner IS NULL OR p_winner NOT IN (1, 2) THEN RAISE EXCEPTION 'Choose who won'; END IF;
  IF p_loser_points IS NULL OR p_loser_points NOT IN (0, 1, 2, 3, 4, 5, 6, 7, 9.5) THEN
    RAISE EXCEPTION 'The loser gets 0 to 7 points, or 9.5';
  END IF;
  UPDATE game_sides SET won = (side = p_winner),
    points = CASE WHEN side = p_winner THEN 10 ELSE p_loser_points END
  WHERE game_id = p_game_id;
END;
$$;

-- ── Actions ──────────────────────────────────────────────────────────────

-- p_players: [{"profile_id": "…", "team": 1}, {"guest_id": "…", "team": 2}, …]
CREATE FUNCTION public.start_team_round_robin(p_place_id uuid, p_players jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event uuid;
  v_one uuid[];
  v_two uuid[];
  v_size int;
  v_position int := 0;
BEGIN
  IF place_role(p_place_id) IS NULL OR NOT place_is_open(p_place_id) THEN
    RAISE EXCEPTION 'You cannot start games at this venue';
  END IF;
  IF jsonb_typeof(p_players) IS DISTINCT FROM 'array' OR jsonb_array_length(p_players) NOT BETWEEN 2 AND 24 THEN
    RAISE EXCEPTION 'Pick 2 to 24 players';
  END IF;

  INSERT INTO events (place_id, kind, created_by)
  VALUES (p_place_id, 'team_round_robin', auth_profile_id()) RETURNING id INTO v_event;

  -- The joins drop anyone who is not an active member or guest of this venue.
  INSERT INTO event_players (event_id, team, seat, profile_id, guest_id)
  SELECT v_event, (x.p ->> 'team')::smallint,
    row_number() OVER (PARTITION BY x.p ->> 'team' ORDER BY x.n) - 1, m.profile_id, g.id
  FROM jsonb_array_elements(p_players) WITH ORDINALITY x(p, n)
  LEFT JOIN place_members m ON m.place_id = p_place_id AND m.status = 'active'
    AND m.profile_id = (x.p ->> 'profile_id')::uuid
  LEFT JOIN place_guests g ON g.place_id = p_place_id AND g.id = (x.p ->> 'guest_id')::uuid
  WHERE num_nonnulls(m.profile_id, g.id) = 1 AND (x.p ->> 'team') IN ('1', '2');

  -- A guest linked to an account is the same person as that account.
  IF (SELECT count(DISTINCT coalesce(p.profile_id, g.linked_profile_id, g.id))
      FROM event_players p LEFT JOIN place_guests g ON g.id = p.guest_id
      WHERE p.event_id = v_event) <> jsonb_array_length(p_players) THEN
    RAISE EXCEPTION 'Everyone must be at this venue, and picked only once';
  END IF;

  SELECT array_agg(id ORDER BY seat) FILTER (WHERE team = 1), array_agg(id ORDER BY seat) FILTER (WHERE team = 2)
  INTO v_one, v_two FROM event_players WHERE event_id = v_event;
  IF abs(coalesce(cardinality(v_one), 0) - coalesce(cardinality(v_two), 0)) > 1
    OR v_one IS NULL OR v_two IS NULL THEN
    RAISE EXCEPTION 'Teams must be even, or one player apart';
  END IF;

  -- Each round shifts team two along by one, so nobody plays twice in a round.
  -- With uneven teams, meeting the empty seat means sitting out.
  v_size := greatest(cardinality(v_one), cardinality(v_two));
  FOR r IN 0 .. v_size - 1 LOOP
    FOR i IN 0 .. v_size - 1 LOOP
      CONTINUE WHEN i >= cardinality(v_one) OR (i + r) % v_size >= cardinality(v_two);
      v_position := v_position + 1;
      PERFORM add_event_game(v_event, r + 1, v_position, false, v_one[i + 1], v_two[(i + r) % v_size + 1]);
    END LOOP;
  END LOOP;
  RETURN v_event;
END;
$$;

-- The first entry counts. Sending the same result again is harmless, so the
-- app can retry when it never heard back.
CREATE FUNCTION public.record_game_result(p_game_id uuid, p_winner int, p_loser_points numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_game games%ROWTYPE;
BEGIN
  SELECT e.* INTO v_event FROM events e JOIN games g ON g.event_id = e.id WHERE g.id = p_game_id FOR UPDATE OF e;
  IF v_event.id IS NULL OR NOT can_score_event(v_event.id) THEN RAISE EXCEPTION 'You cannot score this game'; END IF;

  SELECT * INTO v_game FROM games WHERE id = p_game_id;
  IF v_game.status = 'completed' THEN
    IF v_game.recorded_by = auth_profile_id() AND EXISTS (
      SELECT 1 FROM game_sides w JOIN game_sides l ON l.game_id = w.game_id AND NOT l.won
      WHERE w.game_id = p_game_id AND w.won AND w.side = p_winner AND l.points = p_loser_points
    ) THEN RETURN; END IF;
    RAISE EXCEPTION 'Someone already scored this game';
  END IF;
  IF v_event.status <> 'active' OR v_game.status <> 'scheduled' THEN RAISE EXCEPTION 'This event is over'; END IF;

  PERFORM write_result(p_game_id, p_winner, p_loser_points);
  UPDATE games SET status = 'completed', completed_at = now(), recorded_by = auth_profile_id() WHERE id = p_game_id;
  PERFORM settle_event(v_event.id);
END;
$$;

-- Whoever entered a score can fix it while the event is running. After that,
-- or for someone else's entry, it takes an owner or manager.
CREATE FUNCTION public.can_correct_game(p_game_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM games g JOIN events e ON e.id = g.event_id
    WHERE g.id = p_game_id AND g.status = 'completed' AND e.status <> 'cancelled'
      AND (place_role(g.place_id) IN ('owner', 'manager')
        OR (place_role(g.place_id) IS NOT NULL AND g.recorded_by = auth_profile_id() AND e.status = 'active'))
  )
$$;

CREATE FUNCTION public.correct_game_result(p_game_id uuid, p_winner int, p_loser_points numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event uuid;
BEGIN
  SELECT e.id INTO v_event FROM events e JOIN games g ON g.event_id = e.id WHERE g.id = p_game_id FOR UPDATE OF e;
  IF NOT can_correct_game(p_game_id) THEN RAISE EXCEPTION 'Ask an owner or manager to change this score'; END IF;

  INSERT INTO game_corrections (game_id, changed_by, previous)
  SELECT p_game_id, auth_profile_id(),
    jsonb_agg(jsonb_build_object('side', side, 'points', points, 'won', won) ORDER BY side)
  FROM game_sides WHERE game_id = p_game_id;
  PERFORM write_result(p_game_id, p_winner, p_loser_points);
  PERFORM settle_event(v_event);
END;
$$;

CREATE FUNCTION public.add_deciding_game(p_event_id uuid, p_player_one uuid, p_player_two uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_status IS NULL OR NOT can_score_event(p_event_id) THEN RAISE EXCEPTION 'You cannot score this event'; END IF;
  -- Still active with nothing left to play means the teams are level.
  IF v_status <> 'active' OR EXISTS (SELECT 1 FROM games WHERE event_id = p_event_id AND status = 'scheduled') THEN
    RAISE EXCEPTION 'A deciding game is only for a tie';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM event_players WHERE id = p_player_one AND event_id = p_event_id AND team = 1)
    OR NOT EXISTS (SELECT 1 FROM event_players WHERE id = p_player_two AND event_id = p_event_id AND team = 2) THEN
    RAISE EXCEPTION 'Pick one player from each team';
  END IF;
  RETURN add_event_game(p_event_id, NULL, NULL, true, p_player_one, p_player_two);
END;
$$;

-- Ending keeps the games played so far; the team ahead wins. Discarding is for
-- an event started by mistake: none of its games count.
CREATE FUNCTION public.end_event(p_event_id uuid, p_discard boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_status text;
BEGIN
  SELECT status INTO v_status FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_status IS NULL OR NOT can_manage_event(p_event_id) THEN
    RAISE EXCEPTION 'Only the person who started this, or a manager, can end it';
  END IF;
  IF v_status <> 'active' THEN RAISE EXCEPTION 'This event is over'; END IF;

  UPDATE games SET status = 'voided'
  WHERE event_id = p_event_id AND (p_discard OR status = 'scheduled');
  UPDATE events SET status = CASE WHEN p_discard THEN 'cancelled' ELSE 'completed' END,
    ended_early = true, completed_at = now()
  WHERE id = p_event_id;
END;
$$;

-- Everything the event screen shows, in one call. Includes names, which
-- members cannot read from the profiles table.
CREATE FUNCTION public.event_detail(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'id', e.id, 'place_id', e.place_id, 'place_name', pl.name, 'kind', e.kind,
    'status', e.status, 'ended_early', e.ended_early, 'created_at', e.created_at,
    'can_score', can_score_event(e.id), 'can_manage', can_manage_event(e.id),
    'winner', CASE WHEN e.status = 'completed' THEN event_leader(e.id) END,
    'totals', (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.team) FROM event_totals(e.id) t),
    'players', (
      SELECT jsonb_agg(jsonb_build_object('id', ep.id, 'team', ep.team,
        'name', coalesce(p.name, g.name, 'Former player')) ORDER BY ep.team, ep.seat)
      FROM event_players ep
      LEFT JOIN profiles p ON p.id = ep.profile_id
      LEFT JOIN place_guests g ON g.id = ep.guest_id
      WHERE ep.event_id = e.id),
    'games', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', gm.id, 'round', gm.round, 'is_decider', gm.is_decider, 'status', gm.status,
        'can_correct', can_correct_game(gm.id),
        'sides', (
          SELECT jsonb_agg(jsonb_build_object('side', s.side, 'points', s.points, 'won', s.won,
            'name', coalesce(p.name, g.name, 'Former player')) ORDER BY s.side)
          FROM game_sides s
          JOIN game_players gp ON gp.game_id = s.game_id AND gp.side = s.side
          LEFT JOIN profiles p ON p.id = gp.profile_id
          LEFT JOIN place_guests g ON g.id = gp.guest_id
          WHERE s.game_id = gm.id)
      ) ORDER BY gm.is_decider, gm.position), '[]')
      FROM games gm WHERE gm.event_id = e.id)
  )
  FROM events e JOIN places pl ON pl.id = e.place_id
  WHERE e.id = p_event_id AND place_role(e.place_id) IS NOT NULL
$$;

REVOKE EXECUTE ON FUNCTION
  public.can_score_event(uuid), public.can_manage_event(uuid), public.event_totals(uuid),
  public.event_leader(uuid), public.add_event_game(uuid, int, int, boolean, uuid, uuid),
  public.settle_event(uuid), public.write_result(uuid, int, numeric), public.can_correct_game(uuid),
  public.start_team_round_robin(uuid, jsonb), public.record_game_result(uuid, int, numeric),
  public.correct_game_result(uuid, int, numeric), public.add_deciding_game(uuid, uuid, uuid),
  public.end_event(uuid, boolean), public.event_detail(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.start_team_round_robin(uuid, jsonb), public.record_game_result(uuid, int, numeric),
  public.correct_game_result(uuid, int, numeric), public.add_deciding_game(uuid, uuid, uuid),
  public.end_event(uuid, boolean), public.event_detail(uuid)
  TO authenticated;
