-- One format for every game played at a venue.
--
-- An event is something people start: a match, an open table night, a
-- tournament or a team round robin. It has entries (one player, or a pair) and
-- games. A game counts once in everyone's stats; a race to 5 is one game made
-- of several racks. All changes go through the functions below.

CREATE TABLE public.game_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- null: available everywhere
  place_id uuid REFERENCES public.places(id) ON DELETE CASCADE,
  sport text NOT NULL DEFAULT 'pool',
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  format text NOT NULL DEFAULT 'single' CHECK (format IN ('single', 'race_to', 'best_of')),
  target int CHECK (target BETWEEN 1 AND 500),
  rules text CHECK (char_length(rules) <= 2000)
);
CREATE UNIQUE INDEX game_types_name_idx ON public.game_types (place_id, lower(btrim(name))) NULLS NOT DISTINCT;

INSERT INTO public.game_types (id, name, format, target, rules) VALUES
  ('22acd847-51b5-43f4-98c0-ebff66f23a51', '8-Ball', 'race_to', 5, 'Standard 8-ball rules. Pocket your group (solids or stripes) then the 8-ball.'),
  ('f9b74ca6-316e-4abf-960b-c55c388fb633', '9-Ball', 'race_to', 7, 'Balls must be hit in numerical order (1-9). The player who legally pockets the 9-ball wins.'),
  ('c6a5e65f-35b2-4251-984a-15962157432b', '10-Ball', 'race_to', 7, 'Call-shot version of 9-ball using balls 1-10. Must call every shot.'),
  ('42e63c45-5a73-4bf8-88a7-5a2deec93f29', 'Straight Pool (14.1)', 'race_to', 100, 'Call-shot game. Each legally pocketed ball is 1 point. Play to an agreed-upon score.');

CREATE TABLE public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('match', 'open_table', 'tournament', 'team_round_robin')),
  name text CHECK (char_length(name) <= 80),
  game_type_id uuid NOT NULL REFERENCES public.game_types(id),
  mode text NOT NULL DEFAULT 'singles' CHECK (mode IN ('singles', 'doubles', 'scotch_doubles')),
  format text NOT NULL DEFAULT 'single' CHECK (format IN ('single', 'race_to', 'best_of')),
  target int CHECK (target BETWEEN 1 AND 500),
  bracket text CHECK (bracket IN ('single', 'double')),
  -- Open table only: {"rotation": …, "table": [entry, entry], "queue": [entry, …]}
  state jsonb,
  -- cancelled: thrown away or voided; none of its games count.
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  ended_early boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK ((format = 'single') = (target IS NULL)),
  CHECK (format <> 'best_of' OR target % 2 = 1),
  CHECK ((kind = 'open_table') = (state IS NOT NULL)),
  CHECK ((kind = 'tournament') = (bracket IS NOT NULL))
);
CREATE INDEX events_place_idx ON public.events (place_id, created_at DESC);
CREATE INDEX events_game_type_idx ON public.events (game_type_id);

-- Who is playing. team is the entry number (the seed, in a tournament). Both
-- people columns are null once someone deletes their account.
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
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  position smallint,
  round smallint,
  bracket text CHECK (bracket IN ('winners', 'losers', 'final')),
  is_decider boolean NOT NULL DEFAULT false,
  -- bye: a tournament slot with nobody to play. It never counts.
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'completed', 'bye', 'voided')),
  -- Tournament: where the winner and the loser go next
  winner_game uuid REFERENCES public.games(id) ON DELETE SET NULL,
  winner_side smallint,
  loser_game uuid REFERENCES public.games(id) ON DELETE SET NULL,
  loser_side smallint,
  -- Open table: who was on the table and waiting before this game, for undo
  previous_state jsonb,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  completed_at timestamptz
);
CREATE UNIQUE INDEX games_event_idx ON public.games (event_id, position) WHERE status <> 'voided';
CREATE INDEX games_place_idx ON public.games (place_id, completed_at DESC);
CREATE INDEX games_winner_game_idx ON public.games (winner_game);
CREATE INDEX games_loser_game_idx ON public.games (loser_game);

CREATE TABLE public.game_sides (
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  side smallint NOT NULL,
  entry smallint,
  -- Tournament: nobody will ever fill this side
  is_empty boolean NOT NULL DEFAULT false,
  score smallint NOT NULL DEFAULT 0,
  points numeric(6, 1),
  won boolean,
  PRIMARY KEY (game_id, side)
);

CREATE TABLE public.game_players (
  game_id uuid NOT NULL,
  side smallint NOT NULL,
  event_player_id uuid NOT NULL REFERENCES public.event_players(id),
  PRIMARY KEY (game_id, event_player_id),
  FOREIGN KEY (game_id, side) REFERENCES public.game_sides(game_id, side) ON DELETE CASCADE
);
CREATE INDEX game_players_player_idx ON public.game_players (event_player_id);

CREATE TABLE public.racks (
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  number smallint NOT NULL,
  side smallint NOT NULL,
  recorded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, number)
);

CREATE TABLE public.game_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  previous jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX game_corrections_game_idx ON public.game_corrections (game_id);

-- A pair keeps its team name at a venue. The ids are profiles or guests, the
-- smaller one first.
CREATE TABLE public.place_pairs (
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  person_a uuid NOT NULL,
  person_b uuid NOT NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  PRIMARY KEY (place_id, person_a, person_b)
);

-- A venue's logo is stored in the row, so keep it small and an image.
ALTER TABLE public.places ADD CONSTRAINT places_logo_check
  CHECK (logo_url ~ '^data:image/(png|jpeg|webp);base64,' AND char_length(logo_url) <= 100000);

-- ── Row rules: members read their venue's games; nobody writes directly ──
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_sides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.racks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.place_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_types ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.events, public.event_players, public.games, public.game_sides, public.game_players, public.racks, public.game_corrections, public.place_pairs, public.game_types
  FROM anon, authenticated;
GRANT SELECT ON public.events, public.event_players, public.games, public.game_sides, public.game_players, public.racks, public.game_corrections, public.place_pairs, public.game_types
  TO authenticated;
GRANT INSERT (place_id, name, format, target, rules), UPDATE (name, format, target, rules), DELETE
  ON public.game_types TO authenticated;

CREATE POLICY events_select ON public.events FOR SELECT TO authenticated
  USING (place_role(place_id) IS NOT NULL OR is_super_admin());
CREATE POLICY games_select ON public.games FOR SELECT TO authenticated
  USING (place_role(place_id) IS NOT NULL OR is_super_admin());
CREATE POLICY place_pairs_select ON public.place_pairs FOR SELECT TO authenticated
  USING (place_role(place_id) IS NOT NULL OR is_super_admin());
CREATE POLICY event_players_select ON public.event_players FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM events x WHERE x.id = event_id));
CREATE POLICY game_sides_select ON public.game_sides FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM games x WHERE x.id = game_id));
CREATE POLICY game_players_select ON public.game_players FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM games x WHERE x.id = game_id));
CREATE POLICY racks_select ON public.racks FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM games x WHERE x.id = game_id));
CREATE POLICY game_corrections_select ON public.game_corrections FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM games x WHERE x.id = game_id));
CREATE POLICY game_types_select ON public.game_types FOR SELECT TO authenticated
  USING (place_id IS NULL OR place_role(place_id) IS NOT NULL OR is_super_admin());
CREATE POLICY game_types_insert ON public.game_types FOR INSERT TO authenticated
  WITH CHECK (place_role(place_id) IN ('owner', 'manager'));
CREATE POLICY game_types_update ON public.game_types FOR UPDATE TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'));
CREATE POLICY game_types_delete ON public.game_types FOR DELETE TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'));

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

-- One id per person: a guest linked to an account is that account.
CREATE FUNCTION public.person_of(p_player public.event_players)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(p_player.profile_id,
    (SELECT coalesce(g.linked_profile_id, g.id) FROM place_guests g WHERE g.id = p_player.guest_id))
$$;

CREATE FUNCTION public.player_name(p_player public.event_players)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT name FROM profiles WHERE id = p_player.profile_id),
    (SELECT name FROM place_guests WHERE id = p_player.guest_id),
    'Former player')
$$;

-- A player's name, or a pair's team name.
CREATE FUNCTION public.entry_name(p_event_id uuid, p_team int)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((
      SELECT pp.name FROM place_pairs pp JOIN events e ON e.place_id = pp.place_id
      WHERE e.id = p_event_id AND q.people = 2 AND pp.person_a = q.person_a::uuid AND pp.person_b = q.person_b::uuid
    ), q.names)
  FROM (
    SELECT string_agg(player_name(ep), ' & ' ORDER BY ep.seat) AS names, count(coalesce(ep.profile_id, ep.guest_id)) AS people,
      min(coalesce(ep.profile_id, ep.guest_id)::text) AS person_a, max(coalesce(ep.profile_id, ep.guest_id)::text) AS person_b
    FROM event_players ep WHERE ep.event_id = p_event_id AND ep.team = p_team
  ) q
$$;

-- Adds people to an event. p_players: [{"team": 1, "profile_id": "…"},
-- {"team": 2, "guest_id": "…", "team_name": "…"}, …]
CREATE FUNCTION public.add_event_players(p_event_id uuid, p_players jsonb)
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
    HAVING count(*) <> CASE v_event.mode WHEN 'singles' THEN 1 ELSE 2 END
  ) THEN
    RAISE EXCEPTION 'Every team needs two players';
  END IF;

  IF v_event.mode <> 'singles' THEN
    INSERT INTO place_pairs (place_id, person_a, person_b, name)
    SELECT v_event.place_id, min(coalesce(ep.profile_id, ep.guest_id)::text)::uuid,
      max(coalesce(ep.profile_id, ep.guest_id)::text)::uuid, left(btrim(n.name), 60)
    FROM event_players ep
    JOIN (SELECT p ->> 'team' AS team, max(p ->> 'team_name') AS name
          FROM jsonb_array_elements(p_players) p GROUP BY 1) n ON n.team = ep.team::text
    WHERE ep.event_id = p_event_id AND btrim(n.name) <> ''
    GROUP BY ep.team, n.name
    ON CONFLICT DO NOTHING;
  END IF;
END;
$$;

CREATE FUNCTION public.add_game(p_event_id uuid, p_position int, p_round int DEFAULT NULL, p_bracket text DEFAULT NULL, p_decider boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_game uuid;
BEGIN
  INSERT INTO games (event_id, place_id, position, round, bracket, is_decider)
  SELECT id, place_id, p_position, p_round, p_bracket, p_decider FROM events WHERE id = p_event_id
  RETURNING id INTO v_game;
  INSERT INTO game_sides (game_id, side) VALUES (v_game, 1), (v_game, 2);
  RETURN v_game;
END;
$$;

-- Puts an entry on one side of a game; null takes it off again.
CREATE FUNCTION public.seat_entry(p_game_id uuid, p_side int, p_entry int)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE game_sides SET entry = p_entry WHERE game_id = p_game_id AND side = p_side;
  DELETE FROM game_players WHERE game_id = p_game_id AND side = p_side;
  INSERT INTO game_players (game_id, side, event_player_id)
  SELECT p_game_id, p_side, ep.id FROM event_players ep JOIN games g ON g.event_id = ep.event_id
  WHERE g.id = p_game_id AND ep.team = p_entry;
$$;

-- A round robin game: one named player from each team.
CREATE FUNCTION public.add_player_game(p_event_id uuid, p_position int, p_round int, p_decider boolean, p_one uuid, p_two uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_game uuid := add_game(p_event_id, p_position, p_round, NULL, p_decider);
BEGIN
  UPDATE game_sides SET entry = side WHERE game_id = v_game;
  INSERT INTO game_players (game_id, side, event_player_id) VALUES (v_game, 1, p_one), (v_game, 2, p_two);
END;
$$;

-- ── Tournaments ──────────────────────────────────────────────────────────

-- Moves whoever is due out of a finished game, or out of one that turns out to
-- have nobody to play. Byes can follow byes, so this repeats down the bracket.
CREATE FUNCTION public.advance_game(p_game_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_game games%ROWTYPE;
  v_winner smallint;
  v_loser smallint;
BEGIN
  SELECT * INTO v_game FROM games WHERE id = p_game_id;
  IF v_game.status = 'scheduled' THEN
    -- Wait for anyone still to come, and leave a real game to be played.
    IF EXISTS (SELECT 1 FROM game_sides WHERE game_id = p_game_id AND entry IS NULL AND NOT is_empty)
      OR NOT EXISTS (SELECT 1 FROM game_sides WHERE game_id = p_game_id AND is_empty) THEN
      RETURN;
    END IF;
    UPDATE games SET status = 'bye' WHERE id = p_game_id;
    SELECT entry INTO v_winner FROM game_sides WHERE game_id = p_game_id AND entry IS NOT NULL;
  ELSE
    SELECT entry INTO v_winner FROM game_sides WHERE game_id = p_game_id AND won;
    SELECT entry INTO v_loser FROM game_sides WHERE game_id = p_game_id AND NOT won;
  END IF;

  IF v_game.winner_game IS NOT NULL THEN
    PERFORM seat_entry(v_game.winner_game, v_game.winner_side, v_winner);
    UPDATE game_sides SET is_empty = v_winner IS NULL WHERE game_id = v_game.winner_game AND side = v_game.winner_side;
    PERFORM advance_game(v_game.winner_game);
  END IF;
  IF v_game.loser_game IS NOT NULL THEN
    PERFORM seat_entry(v_game.loser_game, v_game.loser_side, v_loser);
    UPDATE game_sides SET is_empty = v_loser IS NULL WHERE game_id = v_game.loser_game AND side = v_game.loser_side;
    PERFORM advance_game(v_game.loser_game);
  END IF;
END;
$$;

-- Undoes advance_game for a result being taken back.
CREATE FUNCTION public.retract_side(p_game_id uuid, p_side int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_game games%ROWTYPE;
BEGIN
  IF p_game_id IS NULL THEN RETURN; END IF;
  SELECT * INTO v_game FROM games WHERE id = p_game_id;
  IF v_game.status = 'completed' OR EXISTS (SELECT 1 FROM racks WHERE game_id = p_game_id) THEN
    RAISE EXCEPTION 'The next match has already started, so this cannot be undone';
  END IF;
  IF v_game.status = 'bye' THEN
    PERFORM retract_side(v_game.winner_game, v_game.winner_side);
    PERFORM retract_side(v_game.loser_game, v_game.loser_side);
    UPDATE games SET status = 'scheduled' WHERE id = p_game_id;
  END IF;
  PERFORM seat_entry(p_game_id, p_side, NULL);
  UPDATE game_sides SET is_empty = false WHERE game_id = p_game_id AND side = p_side;
END;
$$;

-- Lays out the whole bracket. Entry 1 is the top seed. Empty places are filled
-- with byes, which go to the top seeds.
CREATE FUNCTION public.build_bracket(p_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_double boolean;
  v_entries int;
  v_rounds int := 1;
  v_size int;
  v_seeds int[] := ARRAY[1];
  v_position int := 0;
  v_games int;
  v_final uuid;
  v_ids jsonb := '{}';  -- "W<round>:<slot>" or "L<round>:<slot>" to game id
  v_to text;
BEGIN
  SELECT bracket = 'double', (SELECT max(team) FROM event_players WHERE event_id = e.id)
  INTO v_double, v_entries FROM events e WHERE id = p_event_id;
  WHILE 2 ^ v_rounds < v_entries LOOP v_rounds := v_rounds + 1; END LOOP;
  v_size := 2 ^ v_rounds;

  -- 1; 1 2; 1 4 2 3; … so the best seeds meet as late as possible
  WHILE cardinality(v_seeds) < v_size LOOP
    SELECT array_agg(s ORDER BY n, k) INTO v_seeds FROM (
      SELECT n, k, CASE k WHEN 1 THEN seed ELSE 2 * cardinality(v_seeds) + 1 - seed END AS s
      FROM unnest(v_seeds) WITH ORDINALITY u(seed, n), (VALUES (1), (2)) c(k)
    ) q;
  END LOOP;

  FOR r IN 1 .. v_rounds LOOP
    FOR i IN 0 .. v_size / (2 ^ r)::int - 1 LOOP
      v_position := v_position + 1;
      v_ids := v_ids || jsonb_build_object('W' || r || ':' || i, add_game(p_event_id, v_position, r, 'winners'));
    END LOOP;
  END LOOP;
  IF v_double THEN
    -- Odd rounds are played among losers' bracket players. Even rounds bring in
    -- the losers of the next winners' round.
    FOR r IN 1 .. 2 * (v_rounds - 1) LOOP
      v_games := v_size / (2 ^ ((r + 1) / 2 + 1))::int;
      FOR i IN 0 .. v_games - 1 LOOP
        v_position := v_position + 1;
        v_ids := v_ids || jsonb_build_object('L' || r || ':' || i, add_game(p_event_id, v_position, r, 'losers'));
      END LOOP;
    END LOOP;
    v_final := add_game(p_event_id, v_position + 1, 1, 'final');
  END IF;

  FOR r IN 1 .. v_rounds LOOP
    FOR i IN 0 .. v_size / (2 ^ r)::int - 1 LOOP
      UPDATE games SET
        winner_game = CASE WHEN r = v_rounds THEN v_final ELSE (v_ids ->> ('W' || (r + 1) || ':' || i / 2))::uuid END,
        winner_side = CASE WHEN r = v_rounds THEN 1 ELSE i % 2 + 1 END
      WHERE id = (v_ids ->> ('W' || r || ':' || i))::uuid;
      IF v_double THEN
        -- Later losers drop in from the opposite end, which puts off rematches.
        v_to := CASE WHEN r = 1 THEN 'L1:' || i / 2
          ELSE 'L' || 2 * (r - 1) || ':' || (v_size / (2 ^ r)::int - 1 - i) END;
        UPDATE games SET loser_game = (v_ids ->> v_to)::uuid, loser_side = CASE WHEN r = 1 THEN i % 2 + 1 ELSE 2 END
        WHERE id = (v_ids ->> ('W' || r || ':' || i))::uuid;
      END IF;
    END LOOP;
  END LOOP;
  IF v_double THEN
    FOR r IN 1 .. 2 * (v_rounds - 1) LOOP
      FOR i IN 0 .. v_size / (2 ^ ((r + 1) / 2 + 1))::int - 1 LOOP
        UPDATE games SET
          winner_game = CASE WHEN r = 2 * (v_rounds - 1) THEN v_final
            WHEN r % 2 = 1 THEN (v_ids ->> ('L' || (r + 1) || ':' || i))::uuid
            ELSE (v_ids ->> ('L' || (r + 1) || ':' || i / 2))::uuid END,
          winner_side = CASE WHEN r = 2 * (v_rounds - 1) THEN 2 WHEN r % 2 = 1 THEN 1 ELSE i % 2 + 1 END
        WHERE id = (v_ids ->> ('L' || r || ':' || i))::uuid;
      END LOOP;
    END LOOP;
  END IF;

  FOR i IN 0 .. v_size - 1 LOOP
    IF v_seeds[i + 1] <= v_entries THEN
      PERFORM seat_entry((v_ids ->> ('W1:' || i / 2))::uuid, i % 2 + 1, v_seeds[i + 1]);
    ELSE
      UPDATE game_sides SET is_empty = true WHERE game_id = (v_ids ->> ('W1:' || i / 2))::uuid AND side = i % 2 + 1;
    END IF;
  END LOOP;
  FOR i IN 0 .. v_size / 2 - 1 LOOP
    PERFORM advance_game((v_ids ->> ('W1:' || i))::uuid);
  END LOOP;
END;
$$;

-- ── Open table ───────────────────────────────────────────────────────────

-- Who plays next, given who just won.
CREATE FUNCTION public.next_table(p_event_id uuid, p_state jsonb, p_winner int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rotation text := p_state ->> 'rotation';
  v_table int[] := ARRAY(SELECT jsonb_array_elements_text(p_state -> 'table')::int);
  v_queue int[] := ARRAY(SELECT jsonb_array_elements_text(p_state -> 'queue')::int);
  v_out int;
BEGIN
  IF v_rotation IN ('king_of_table', 'winners_out') THEN
    -- One leaves and goes to the back; the next in line takes their side.
    v_out := CASE WHEN (v_table[1] = p_winner) = (v_rotation = 'king_of_table') THEN 2 ELSE 1 END;
    v_queue := v_queue || v_table[v_out];
    v_table[v_out] := v_queue[1];
    v_queue := v_queue[2:];
  ELSE
    v_queue := v_queue || v_table;
    v_table := v_queue[1:2];
    IF v_rotation = 'round_robin' THEN
      -- The pair that has met least, then whoever has waited longest.
      SELECT ARRAY[a.entry, b.entry]::int[] INTO v_table
      FROM unnest(v_queue) WITH ORDINALITY a(entry, n)
      JOIN unnest(v_queue) WITH ORDINALITY b(entry, n) ON b.n > a.n
      ORDER BY (
        SELECT count(*) FROM games g
        JOIN game_sides x ON x.game_id = g.id AND x.entry = a.entry
        JOIN game_sides y ON y.game_id = g.id AND y.entry = b.entry
        WHERE g.event_id = p_event_id AND g.status = 'completed'
      ), a.n + b.n, a.n LIMIT 1;
    END IF;
    v_queue := ARRAY(SELECT q FROM unnest(v_queue) WITH ORDINALITY u(q, n) WHERE NOT q = ANY (v_table) ORDER BY n);
  END IF;
  RETURN p_state || jsonb_build_object('table', to_jsonb(v_table), 'queue', to_jsonb(v_queue));
END;
$$;

-- ── Results ──────────────────────────────────────────────────────────────

-- Team round robin totals. The playoff only breaks a tie, so it is left out.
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

-- The winning entry, or null while nobody has won. An open table has no winner.
-- Team round robin: most points, then most games won, then the playoff.
CREATE FUNCTION public.event_winner(p_event_id uuid)
RETURNS smallint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE e.kind
    WHEN 'team_round_robin' THEN (
      SELECT CASE
        WHEN (a.points, a.wins) > (b.points, b.wins) THEN 1::smallint
        WHEN (a.points, a.wins) < (b.points, b.wins) THEN 2::smallint
        ELSE (SELECT gs.side FROM game_sides gs JOIN games g ON g.id = gs.game_id
              WHERE g.event_id = e.id AND g.is_decider AND g.status = 'completed' AND gs.won)
      END
      FROM event_totals(e.id) a, event_totals(e.id) b WHERE a.team = 1 AND b.team = 2)
    WHEN 'open_table' THEN NULL
    ELSE (SELECT gs.entry FROM game_sides gs JOIN games g ON g.id = gs.game_id
          WHERE g.event_id = e.id AND g.status = 'completed' AND g.winner_game IS NULL AND gs.won)
  END
  FROM events e WHERE e.id = p_event_id
$$;

-- A round robin team's highest scorer, then their wins, then the shuffle order.
CREATE FUNCTION public.top_scorer(p_event_id uuid, p_team int)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ep.id FROM event_players ep
  JOIN game_players gp ON gp.event_player_id = ep.id
  JOIN game_sides gs ON gs.game_id = gp.game_id AND gs.side = gp.side
  JOIN games g ON g.id = gp.game_id AND g.status = 'completed' AND NOT g.is_decider
  WHERE ep.event_id = p_event_id AND ep.team = p_team
  GROUP BY ep.id ORDER BY sum(gs.points) DESC, count(*) FILTER (WHERE gs.won) DESC, ep.seat LIMIT 1
$$;

-- Completes or reopens an event after any change to its results.
CREATE FUNCTION public.settle_event(p_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_kind text;
  v_done boolean;
  v_one uuid;
  v_two uuid;
BEGIN
  SELECT kind INTO v_kind FROM events WHERE id = p_event_id AND NOT ended_early;
  IF v_kind IS NULL OR v_kind = 'open_table' THEN RETURN; END IF;

  v_done := NOT EXISTS (SELECT 1 FROM games WHERE event_id = p_event_id AND status = 'scheduled' AND NOT is_decider);
  IF v_kind = 'team_round_robin' AND v_done THEN
    v_done := event_winner(p_event_id) IS NOT NULL;
    v_one := top_scorer(p_event_id, 1);
    v_two := top_scorer(p_event_id, 2);
    -- A correction can break the tie, or change who the top scorers are.
    DELETE FROM games g WHERE g.event_id = p_event_id AND g.is_decider AND g.status = 'scheduled'
      AND (v_done OR EXISTS (SELECT 1 FROM game_players WHERE game_id = g.id AND event_player_id NOT IN (v_one, v_two)));
    IF NOT v_done AND NOT EXISTS (SELECT 1 FROM games WHERE event_id = p_event_id AND is_decider) THEN
      PERFORM add_player_game(p_event_id, NULL, NULL, true, v_one, v_two);
    END IF;
  END IF;

  UPDATE events SET
    status = CASE WHEN v_done THEN 'completed' ELSE 'active' END,
    completed_at = CASE WHEN v_done THEN coalesce(completed_at, now()) END
  WHERE id = p_event_id;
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

CREATE FUNCTION public.log_correction(p_game_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO game_corrections (game_id, changed_by, previous)
  SELECT p_game_id, auth_profile_id(), jsonb_agg(jsonb_build_object(
    'side', side, 'entry', entry, 'score', score, 'points', points, 'won', won) ORDER BY side)
  FROM game_sides WHERE game_id = p_game_id
$$;

-- While an event is running, its scorers can take back a mistake. After that,
-- only the person who entered it, or a manager. Round robin scores can be
-- changed in any order, so there it is always one of those two.
CREATE FUNCTION public.can_change_result(p_event_id uuid, p_recorded_by uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM events e
    WHERE e.id = p_event_id AND e.status <> 'cancelled'
      AND place_role(e.place_id) IS NOT NULL
      AND (place_role(e.place_id) IN ('owner', 'manager')
        OR CASE e.kind
          WHEN 'team_round_robin' THEN e.status = 'active' AND p_recorded_by = auth_profile_id()
          WHEN 'open_table' THEN e.status = 'active' AND can_score_event(e.id)
          ELSE p_recorded_by = auth_profile_id() OR (e.status = 'active' AND can_score_event(e.id))
        END)
  )
$$;

-- Locks the event so scorers take turns, and checks this person may score it.
CREATE FUNCTION public.lock_event(p_event_id uuid)
RETURNS public.events LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
BEGIN
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_event.id IS NULL OR NOT can_score_event(p_event_id) THEN
    RAISE EXCEPTION 'You cannot score this game';
  END IF;
  RETURN v_event;
END;
$$;

-- ── Actions ──────────────────────────────────────────────────────────────

-- The app picks the id, so pressing Start again after a lost reply returns the
-- same event. p_option is the open table rotation or the tournament bracket.
CREATE FUNCTION public.start_event(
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
  IF p_kind = 'open_table' AND coalesce(p_option, '') NOT IN ('king_of_table', 'winners_out', 'round_robin', 'straight_rotation') THEN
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
  IF v_entries < 2 OR (p_kind = 'match' AND v_entries > 2) THEN RAISE EXCEPTION 'Pick two sides'; END IF;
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

-- Every scoring function treats the same entry sent twice as one, so the app
-- can retry when it never heard back. Otherwise the first entry counts.

-- Match or tournament: p_side won rack p_number.
CREATE FUNCTION public.record_rack(p_game_id uuid, p_number int, p_side int)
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

  INSERT INTO racks (game_id, number, side, recorded_by) VALUES (p_game_id, p_number, p_side, auth_profile_id());
  UPDATE game_sides SET score = score + 1 WHERE game_id = p_game_id AND side = p_side RETURNING score INTO v_score;
  IF v_score >= (CASE v_event.format WHEN 'single' THEN 1 WHEN 'race_to' THEN v_event.target ELSE (v_event.target + 1) / 2 END) THEN
    UPDATE game_sides SET won = side = p_side WHERE game_id = p_game_id;
    UPDATE games SET status = 'completed', completed_at = now(), recorded_by = auth_profile_id() WHERE id = p_game_id;
    PERFORM advance_game(p_game_id);
    PERFORM settle_event(v_event.id);
  END IF;
END;
$$;

-- Takes back the last rack. p_number says which one the person was looking at.
CREATE FUNCTION public.undo_rack(p_game_id uuid, p_number int)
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
  UPDATE game_sides SET score = score - 1 WHERE game_id = p_game_id AND side = v_rack.side;
  PERFORM settle_event(v_event.id);
END;
$$;

-- Open table: p_winner beat p_loser in game p_number.
CREATE FUNCTION public.record_table_game(p_event_id uuid, p_number int, p_winner int, p_loser int)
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

  v_game := add_game(p_event_id, p_number);
  PERFORM seat_entry(v_game, 1, (v_event.state #>> '{table,0}')::int);
  PERFORM seat_entry(v_game, 2, (v_event.state #>> '{table,1}')::int);
  UPDATE game_sides SET won = entry = p_winner, score = (entry = p_winner)::int WHERE game_id = v_game;
  UPDATE games SET status = 'completed', completed_at = clock_timestamp(), recorded_by = auth_profile_id(), previous_state = v_event.state
  WHERE id = v_game;
  UPDATE events SET state = next_table(p_event_id, v_event.state, p_winner) WHERE id = p_event_id;
END;
$$;

-- Voids the last game and puts the table back. Anyone who joined or left since
-- then stays joined or left.
CREATE FUNCTION public.undo_table_game(p_event_id uuid, p_number int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
  v_game games%ROWTYPE;
  v_order int[];
BEGIN
  SELECT * INTO v_game FROM games WHERE event_id = p_event_id AND status = 'completed' ORDER BY position DESC LIMIT 1;
  IF v_event.kind <> 'open_table' OR v_game.position IS DISTINCT FROM p_number THEN
    RAISE EXCEPTION 'The table has changed. Check it and try again';
  END IF;
  IF v_event.status <> 'active' OR NOT can_change_result(p_event_id, v_game.recorded_by) THEN
    RAISE EXCEPTION 'This event is over';
  END IF;

  SELECT array_agg(entry ORDER BY place, n) INTO v_order FROM (
    SELECT DISTINCT ON (entry) entry::int, place, n FROM (
      SELECT entry, 1 AS place, n FROM jsonb_array_elements_text(v_game.previous_state -> 'table') WITH ORDINALITY u(entry, n)
      UNION ALL
      SELECT entry, 2, n FROM jsonb_array_elements_text(v_game.previous_state -> 'queue') WITH ORDINALITY u(entry, n)
      UNION ALL
      SELECT entry, 3, n FROM jsonb_array_elements_text((v_event.state -> 'table') || (v_event.state -> 'queue')) WITH ORDINALITY u(entry, n)
    ) q
    WHERE (v_event.state -> 'table') || (v_event.state -> 'queue') @> to_jsonb(entry::int)
    ORDER BY entry, place, n
  ) s;
  UPDATE games SET status = 'voided' WHERE id = v_game.id;
  UPDATE events SET state = v_event.state || jsonb_build_object('table', to_jsonb(v_order[1:2]), 'queue', to_jsonb(v_order[3:]))
  WHERE id = p_event_id;
END;
$$;

-- Open table: choose who plays now. Whoever steps off is next in line.
CREATE FUNCTION public.set_table(p_event_id uuid, p_one int, p_two int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
  v_all jsonb := (v_event.state -> 'table') || (v_event.state -> 'queue');
BEGIN
  IF v_event.kind <> 'open_table' OR v_event.status <> 'active' OR p_one = p_two
    OR NOT coalesce(v_all @> jsonb_build_array(p_one, p_two), false) THEN
    RAISE EXCEPTION 'Pick two who are playing tonight';
  END IF;
  UPDATE events SET state = v_event.state || jsonb_build_object('table', jsonb_build_array(p_one, p_two),
    'queue', to_jsonb(ARRAY(SELECT e::int FROM jsonb_array_elements_text(v_all) WITH ORDINALITY u(e, n)
                            WHERE e::int NOT IN (p_one, p_two) ORDER BY n)))
  WHERE id = p_event_id;
END;
$$;

-- Open table: p_players is one player, or a pair for doubles. They join the
-- back of the line. The same player or pair coming back keeps their wins.
CREATE FUNCTION public.join_table(p_event_id uuid, p_players jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
  v_team int;
  v_old int;
BEGIN
  IF v_event.kind <> 'open_table' OR v_event.status <> 'active' THEN RAISE EXCEPTION 'This event is over'; END IF;
  SELECT 1 + max(team) INTO v_team FROM event_players WHERE event_id = p_event_id;
  IF v_team > 128 THEN RAISE EXCEPTION 'This table is full'; END IF;
  v_event.state := jsonb_set(v_event.state, '{queue}', (v_event.state -> 'queue') || to_jsonb(v_team));
  UPDATE events SET state = v_event.state WHERE id = p_event_id;
  PERFORM add_event_players(p_event_id, (
    SELECT jsonb_agg(p || jsonb_build_object('team', v_team)) FROM jsonb_array_elements(p_players) p));

  SELECT o.team INTO v_old FROM (
    SELECT ep.team, array_agg(person_of(ep) ORDER BY person_of(ep)) AS people
    FROM event_players ep WHERE ep.event_id = p_event_id GROUP BY ep.team
  ) o JOIN (
    SELECT array_agg(person_of(ep) ORDER BY person_of(ep)) AS people
    FROM event_players ep WHERE ep.event_id = p_event_id AND ep.team = v_team
  ) n ON n.people = o.people WHERE o.team <> v_team;
  IF v_old IS NOT NULL THEN
    DELETE FROM event_players WHERE event_id = p_event_id AND team = v_team;
    UPDATE events SET state = jsonb_set(state, '{queue}', (state -> 'queue') - -1 || to_jsonb(v_old)) WHERE id = p_event_id;
  END IF;
END;
$$;

CREATE FUNCTION public.leave_table(p_event_id uuid, p_entry int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
BEGIN
  IF v_event.kind <> 'open_table' OR v_event.status <> 'active' THEN RAISE EXCEPTION 'This event is over'; END IF;
  IF v_event.state -> 'table' @> to_jsonb(p_entry) THEN RAISE EXCEPTION 'They are on the table. Pick someone else to play first'; END IF;
  UPDATE events SET state = jsonb_set(state, '{queue}', to_jsonb(ARRAY(
    SELECT e::int FROM jsonb_array_elements_text(state -> 'queue') WITH ORDINALITY u(e, n) WHERE e::int <> p_entry ORDER BY n)))
  WHERE id = p_event_id;
END;
$$;

CREATE FUNCTION public.resume_event(p_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT can_manage_event(p_event_id) THEN RAISE EXCEPTION 'Only the person who started this, or a manager, can resume it'; END IF;
  UPDATE events SET status = 'active', completed_at = NULL
  WHERE id = p_event_id AND kind = 'open_table' AND status = 'completed';
END;
$$;

-- Team round robin: who won, and the loser's points.
CREATE FUNCTION public.record_game_result(p_game_id uuid, p_winner int, p_loser_points numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event((SELECT event_id FROM games WHERE id = p_game_id));
  v_game games%ROWTYPE;
BEGIN
  SELECT * INTO v_game FROM games WHERE id = p_game_id;
  IF v_game.status = 'completed' THEN
    IF v_game.recorded_by = auth_profile_id() AND EXISTS (
      SELECT 1 FROM game_sides w JOIN game_sides l ON l.game_id = w.game_id AND NOT l.won
      WHERE w.game_id = p_game_id AND w.won AND w.side = p_winner AND l.points = p_loser_points
    ) THEN RETURN; END IF;
    RAISE EXCEPTION 'Someone already scored this game';
  END IF;
  IF v_event.kind <> 'team_round_robin' OR v_event.status <> 'active' OR v_game.status <> 'scheduled' THEN
    RAISE EXCEPTION 'This event is over';
  END IF;

  PERFORM write_result(p_game_id, p_winner, p_loser_points);
  UPDATE games SET status = 'completed', completed_at = now(), recorded_by = auth_profile_id() WHERE id = p_game_id;
  PERFORM settle_event(v_event.id);
END;
$$;

CREATE FUNCTION public.correct_game_result(p_game_id uuid, p_winner int, p_loser_points numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_game games%ROWTYPE;
BEGIN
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

-- Ending keeps the games played so far. Discarding means none of them count: for
-- something started by mistake, or a manager voiding a finished result. An
-- unfinished match has no result to keep, so it is always discarded.
CREATE FUNCTION public.end_event(p_event_id uuid, p_discard boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
  v_discard boolean;
BEGIN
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

CREATE FUNCTION public.name_pair(p_event_id uuid, p_team int, p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE := lock_event(p_event_id);
BEGIN
  IF btrim(coalesce(p_name, '')) = '' THEN RAISE EXCEPTION 'Type a team name'; END IF;
  INSERT INTO place_pairs (place_id, person_a, person_b, name)
  SELECT v_event.place_id, min(coalesce(profile_id, guest_id)::text)::uuid, max(coalesce(profile_id, guest_id)::text)::uuid,
    left(btrim(p_name), 60)
  FROM event_players WHERE event_id = p_event_id AND team = p_team HAVING count(coalesce(profile_id, guest_id)) = 2
  ON CONFLICT (place_id, person_a, person_b) DO UPDATE SET name = excluded.name;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only pairs can have a team name'; END IF;
END;
$$;

-- ── Reading ──────────────────────────────────────────────────────────────
-- These include names, which members cannot read from the profiles table.

-- Everything an event's screen shows, in one call.
CREATE FUNCTION public.event_detail(p_event_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'id', e.id, 'place_id', e.place_id, 'kind', e.kind, 'name', e.name, 'game', gt.name,
    'mode', e.mode, 'format', e.format, 'target', e.target, 'bracket', e.bracket, 'state', e.state,
    'status', e.status, 'ended_early', e.ended_early, 'created_at', e.created_at, 'completed_at', e.completed_at,
    'can_score', can_score_event(e.id), 'can_manage', can_manage_event(e.id),
    'can_void', place_role(e.place_id) IN ('owner', 'manager'),
    'winner', CASE WHEN e.status = 'completed' THEN event_winner(e.id) END,
    'totals', CASE WHEN e.kind = 'team_round_robin' THEN
      (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.team) FROM event_totals(e.id) t) END,
    'entries', (
      SELECT jsonb_agg(jsonb_build_object('entry', t.team,
        'name', CASE WHEN e.kind = 'team_round_robin' THEN 'Team ' || t.team ELSE entry_name(e.id, t.team) END,
        'players', t.players) ORDER BY t.team)
      FROM (SELECT ep.team, jsonb_agg(jsonb_build_object('person', person_of(ep), 'name', player_name(ep)) ORDER BY ep.seat) AS players
            FROM event_players ep WHERE ep.event_id = e.id GROUP BY ep.team) t),
    'games', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', g.id, 'position', g.position, 'round', g.round, 'bracket', g.bracket, 'is_decider', g.is_decider,
        'status', g.status, 'completed_at', g.completed_at, 'winner_game', g.winner_game,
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
      FROM games g WHERE g.event_id = e.id AND g.status <> 'voided')
  )
  FROM events e JOIN game_types gt ON gt.id = e.game_type_id
  WHERE e.id = p_event_id AND place_role(e.place_id) IS NOT NULL
$$;

-- A venue's events, newest first, without the discarded ones.
CREATE FUNCTION public.place_events(p_place_id uuid, p_limit int DEFAULT 20, p_before timestamptz DEFAULT NULL, p_active boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id, 'kind', e.kind, 'name', e.name, 'game', gt.name, 'status', e.status, 'created_at', e.created_at,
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

-- Wins and losses for everyone who has played here.
CREATE FUNCTION public.place_records(p_place_id uuid, p_game_type_id uuid DEFAULT NULL, p_since timestamptz DEFAULT NULL)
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
        AND (p_since IS NULL OR g.completed_at >= p_since)
    ) q
    WHERE q.person IS NOT NULL GROUP BY q.person
  ) r
$$;

-- One person's games at a venue, newest first.
CREATE FUNCTION public.person_games(p_place_id uuid, p_person uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'game_id', g.id, 'event_id', e.id, 'kind', e.kind, 'event_name', e.name, 'game', gt.name, 'at', g.completed_at, 'won', mine.won,
    'score', coalesce(mine.points, mine.score), 'other_score', coalesce(other.points, other.score),
    'partners', (SELECT coalesce(jsonb_agg(jsonb_build_object('person', person_of(x), 'name', player_name(x))), '[]')
      FROM game_players y JOIN event_players x ON x.id = y.event_player_id
      WHERE y.game_id = g.id AND y.side = mine.side AND x.id <> ep.id),
    'opponents', (SELECT coalesce(jsonb_agg(jsonb_build_object('person', person_of(x), 'name', player_name(x)) ORDER BY x.seat), '[]')
      FROM game_players y JOIN event_players x ON x.id = y.event_player_id
      WHERE y.game_id = g.id AND y.side = other.side)
  ) ORDER BY g.completed_at DESC, g.position DESC), '[]')
  FROM games g
  JOIN events e ON e.id = g.event_id
  JOIN game_types gt ON gt.id = e.game_type_id
  JOIN game_players gp ON gp.game_id = g.id
  JOIN event_players ep ON ep.id = gp.event_player_id
  JOIN game_sides mine ON mine.game_id = g.id AND mine.side = gp.side
  JOIN game_sides other ON other.game_id = g.id AND other.side <> gp.side
  WHERE g.place_id = p_place_id AND place_role(p_place_id) IS NOT NULL AND g.status = 'completed'
    AND (ep.profile_id = p_person OR ep.guest_id = p_person
      OR ep.guest_id IN (SELECT id FROM place_guests WHERE linked_profile_id = p_person))
$$;

REVOKE EXECUTE ON FUNCTION
  public.can_score_event(uuid),
  public.can_manage_event(uuid),
  public.person_of(public.event_players),
  public.player_name(public.event_players),
  public.entry_name(uuid, int),
  public.add_event_players(uuid, jsonb),
  public.add_game(uuid, int, int, text, boolean),
  public.seat_entry(uuid, int, int),
  public.add_player_game(uuid, int, int, boolean, uuid, uuid),
  public.advance_game(uuid),
  public.retract_side(uuid, int),
  public.build_bracket(uuid),
  public.next_table(uuid, jsonb, int),
  public.event_totals(uuid),
  public.event_winner(uuid),
  public.top_scorer(uuid, int),
  public.settle_event(uuid),
  public.write_result(uuid, int, numeric),
  public.log_correction(uuid),
  public.can_change_result(uuid, uuid),
  public.lock_event(uuid),
  public.start_event(uuid, uuid, text, uuid, jsonb, text, text, int, text, text),
  public.record_rack(uuid, int, int),
  public.undo_rack(uuid, int),
  public.record_table_game(uuid, int, int, int),
  public.undo_table_game(uuid, int),
  public.set_table(uuid, int, int),
  public.join_table(uuid, jsonb),
  public.leave_table(uuid, int),
  public.resume_event(uuid),
  public.record_game_result(uuid, int, numeric),
  public.correct_game_result(uuid, int, numeric),
  public.end_event(uuid, boolean),
  public.name_pair(uuid, int, text),
  public.event_detail(uuid),
  public.place_events(uuid, int, timestamptz, boolean),
  public.place_records(uuid, uuid, timestamptz),
  public.person_games(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.start_event(uuid, uuid, text, uuid, jsonb, text, text, int, text, text),
  public.record_rack(uuid, int, int),
  public.undo_rack(uuid, int),
  public.record_table_game(uuid, int, int, int),
  public.undo_table_game(uuid, int),
  public.set_table(uuid, int, int),
  public.join_table(uuid, jsonb),
  public.leave_table(uuid, int),
  public.resume_event(uuid),
  public.record_game_result(uuid, int, numeric),
  public.correct_game_result(uuid, int, numeric),
  public.end_event(uuid, boolean),
  public.name_pair(uuid, int, text),
  public.event_detail(uuid),
  public.place_events(uuid, int, timestamptz, boolean),
  public.place_records(uuid, uuid, timestamptz),
  public.person_games(uuid, uuid)
  TO authenticated;
