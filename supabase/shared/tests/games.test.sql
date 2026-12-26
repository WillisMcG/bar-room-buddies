-- Tries to break the game record and match, open table, tournament and stats rules. Rolls back.
\set QUIET 1
\pset tuples_only on
\pset format unaligned
BEGIN;
\ir helpers.psql

INSERT INTO v SELECT 'house', pg_temp.run('owner', $q$select create_place('Test House')$q$);
INSERT INTO v SELECT 'bar', pg_temp.run('rival', $q$select create_place('Test Bar')$q$);
SELECT pg_temp.run(k, format('select join_place(%L)', (SELECT code FROM place_codes WHERE place_id = (SELECT val::uuid FROM v WHERE v.k = 'house')))) IS NULL FROM unnest(ARRAY['manager', 'player', 'friend', 'stranger']) k \g /dev/null
SELECT pg_temp.run('owner', format('select set_place_role(%s, %s, ''manager'')', pg_temp.v('house'), pg_temp.p('manager'))) \g /dev/null
INSERT INTO place_guests (id, place_id, name) SELECT pg_temp.id('g' || n), (SELECT val::uuid FROM v WHERE k = 'house'), 'Guest ' || n FROM generate_series(1, 12) n;
INSERT INTO place_guests (id, place_id, name) SELECT pg_temp.id('bar guest'), (SELECT val::uuid FROM v WHERE k = 'bar'), 'Bar guest';

CREATE FUNCTION pg_temp.m(k text, team int) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('profile_id', id, 'team', team) FROM public.profiles WHERE auth_user_id = pg_temp.id(k) $$;
CREATE FUNCTION pg_temp.g(k text, team int) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('guest_id', pg_temp.id(k), 'team', team) $$;
CREATE FUNCTION pg_temp.start(kind text, opts text, VARIADIC p jsonb[]) RETURNS text LANGUAGE sql AS $$ SELECT format('select start_event(gen_random_uuid(), %s, %L, ''f9b74ca6-316e-4abf-960b-c55c388fb633'', %L%s)', pg_temp.v('house'), kind, to_jsonb(p), opts) $$;
CREATE FUNCTION pg_temp.game(key text, n int) RETURNS text LANGUAGE sql AS $$ SELECT quote_literal(g.id) FROM public.games g JOIN v ON v.k = key AND g.event_id = v.val::uuid WHERE g.position = n AND g.status <> 'voided' $$;
CREATE FUNCTION pg_temp.rack(key text, game int, n int, side int) RETURNS text LANGUAGE sql AS $$ SELECT format('select record_rack(%s, %s, %s)::text', pg_temp.game(key, game), n, side) $$;
CREATE FUNCTION pg_temp.unrack(key text, game int, n int) RETURNS text LANGUAGE sql AS $$ SELECT format('select undo_rack(%s, %s)::text', pg_temp.game(key, game), n) $$;
CREATE FUNCTION pg_temp.play(key text, n int, winner int, loser int) RETURNS text LANGUAGE sql AS $$ SELECT format('select record_table_game(%s, %s, %s, %s)::text', pg_temp.v(key), n, winner, loser) $$;
CREATE FUNCTION pg_temp.detail(key text, path text) RETURNS text LANGUAGE sql AS $$ SELECT format('select event_detail(%s) #>> %L', pg_temp.v(key), path) $$;
CREATE FUNCTION pg_temp.line(key text) RETURNS text LANGUAGE sql AS $$ SELECT format('select concat(event_detail(%s) #>> ''{state,table}'', event_detail(%1$s) #>> ''{state,queue}'')', pg_temp.v(key)) $$;

-- Matches
INSERT INTO v SELECT 'm', pg_temp.run('player', pg_temp.start('match', ', ''singles'', ''race_to'', 2', pg_temp.m('player', 1), pg_temp.m('friend', 2)));
SELECT pg_temp.expect('outsider cannot start', 'rival', pg_temp.start('match', '', pg_temp.g('g1', 1), pg_temp.g('g2', 2)), 'ERROR You cannot%');
SELECT pg_temp.expect('signed out cannot start', 'anon', pg_temp.start('match', '', pg_temp.g('g1', 1), pg_temp.g('g2', 2)), 'ERROR permission denied%');
SELECT pg_temp.expect('three sides are refused', 'player', pg_temp.start('match', '', pg_temp.g('g1', 1), pg_temp.g('g2', 2), pg_temp.g('g3', 3)), 'ERROR Pick two%');
SELECT pg_temp.expect('best of an even number is refused', 'player', pg_temp.start('match', ', ''singles'', ''best_of'', 4', pg_temp.g('g1', 1), pg_temp.g('g2', 2)), 'ERROR Best of%');
SELECT pg_temp.expect('a pair needs two players', 'player', pg_temp.start('match', ', ''doubles''', pg_temp.g('g1', 1), pg_temp.g('g2', 1), pg_temp.g('g3', 2)), 'ERROR Every team%');
SELECT pg_temp.expect('singles cannot have pairs', 'player', pg_temp.start('match', '', pg_temp.g('g1', 1), pg_temp.g('g2', 1), pg_temp.g('g3', 2)), 'ERROR Every team%');
SELECT pg_temp.expect('a member not in the match cannot score', 'stranger', pg_temp.rack('m', 1, 1, 1), 'ERROR You cannot%');
SELECT pg_temp.expect('rack 1', 'player', pg_temp.rack('m', 1, 1, 1), '');
SELECT pg_temp.expect('sending it twice counts once', 'player', pg_temp.rack('m', 1, 1, 1), '');
SELECT pg_temp.expect('someone else is told', 'friend', pg_temp.rack('m', 1, 1, 1), 'ERROR Someone already%');
SELECT pg_temp.expect('racks cannot be skipped', 'player', pg_temp.rack('m', 1, 3, 1), 'ERROR The score%');
SELECT pg_temp.expect('no third side', 'player', pg_temp.rack('m', 1, 2, 3), 'ERROR The score%');
SELECT pg_temp.expect('rack 2', 'friend', pg_temp.rack('m', 1, 2, 2), '');
SELECT pg_temp.expect('not over yet', 'player', pg_temp.detail('m', '{status}'), 'active');
SELECT pg_temp.expect('undo the wrong rack is refused', 'player', pg_temp.unrack('m', 1, 1), 'ERROR The score%');
SELECT pg_temp.expect('either player can undo while playing', 'player', pg_temp.unrack('m', 1, 2), '');
SELECT pg_temp.expect('rack 2 again wins it', 'player', pg_temp.rack('m', 1, 2, 1), '');
SELECT pg_temp.expect('winner', 'player', pg_temp.detail('m', '{winner}'), '1');
SELECT pg_temp.expect('no racks after the end', 'player', pg_temp.rack('m', 1, 3, 1), 'ERROR The score%');
SELECT pg_temp.expect('the loser cannot undo a finished match', 'friend', pg_temp.unrack('m', 1, 2), 'ERROR Ask an owner%');
SELECT pg_temp.expect('a player cannot void it', 'player', format('select end_event(%s, true)::text', pg_temp.v('m')), 'ERROR This event is over');
SELECT pg_temp.expect('whoever entered it can undo', 'player', pg_temp.unrack('m', 1, 2), '');
SELECT pg_temp.expect('which reopens it', 'player', pg_temp.detail('m', '{status}'), 'active');
SELECT pg_temp.expect('and nothing counts yet', 'player', format('select person_games(%s, %s)', pg_temp.v('house'), pg_temp.p('player')), '[]');
SELECT pg_temp.expect('finish', 'player', pg_temp.rack('m', 1, 2, 1), '');
SELECT pg_temp.expect('undone results are kept', 'player', 'select count(*) from game_corrections', '2');
SELECT pg_temp.expect('a race counts as one win', 'friend', format('select r ->> ''wins'' from jsonb_array_elements(place_records(%s)) r where r ->> ''name'' = ''Player''', pg_temp.v('house')), '1');
SELECT pg_temp.expect('manager voids it', 'manager', format('select end_event(%s, true)::text', pg_temp.v('m')), '');
SELECT pg_temp.expect('and it no longer counts', 'player', format('select place_records(%s)', pg_temp.v('house')), '[]');
SELECT pg_temp.expect('a voided match cannot be undone back', 'player', pg_temp.unrack('m', 1, 2), 'ERROR%');
INSERT INTO v SELECT 'a', pg_temp.run('player', pg_temp.start('match', ', ''singles'', ''race_to'', 5', pg_temp.m('player', 1), pg_temp.m('friend', 2)));
SELECT pg_temp.expect('stopping a match part way', 'player', format('select end_event(%s)::text', pg_temp.v('a')), '');
SELECT pg_temp.expect('leaves no result', 'player', format('select status from events where id = %s', pg_temp.v('a')), 'cancelled');
SELECT pg_temp.run('player', format('select start_event(%L, %s, ''match'', ''f9b74ca6-316e-4abf-960b-c55c388fb633'', %L)', pg_temp.id('twice'), pg_temp.v('house'), jsonb_build_array(pg_temp.g('g1', 1), pg_temp.g('g2', 2)))) FROM generate_series(1, 2) \g /dev/null
SELECT pg_temp.expect('pressing start twice makes one match', 'player', format('select count(*) from events where id = %L', pg_temp.id('twice')), '1');
SELECT pg_temp.expect('another person cannot reuse an event id', 'friend', format('select start_event(%L, %s, ''match'', ''f9b74ca6-316e-4abf-960b-c55c388fb633'', %L)', pg_temp.id('twice'), pg_temp.v('house'), jsonb_build_array(pg_temp.g('g1', 1), pg_temp.g('g2', 2))), 'ERROR duplicate%');

-- Pairs and team names
INSERT INTO v SELECT 'p', pg_temp.run('player', pg_temp.start('match', ', ''doubles''', pg_temp.m('player', 1) || '{"team_name": "The Sharks"}', pg_temp.g('g1', 1), pg_temp.m('friend', 2), pg_temp.g('g2', 2)));
SELECT pg_temp.expect('pair name', 'stranger', pg_temp.detail('p', '{entries,0,name}'), 'The Sharks');
SELECT pg_temp.expect('pair without one', 'stranger', pg_temp.detail('p', '{entries,1,name}'), 'Friend & Guest 2');
SELECT pg_temp.expect('rename', 'friend', format('select name_pair(%s, 2, ''Rail Riders'')::text', pg_temp.v('p')), '');
SELECT pg_temp.expect('stranger cannot rename', 'stranger', format('select name_pair(%s, 2, ''Nope'')::text', pg_temp.v('p')), 'ERROR You cannot%');
INSERT INTO v SELECT 'p2', pg_temp.run('player', pg_temp.start('match', ', ''doubles''', pg_temp.g('g2', 1) || '{"team_name": "Ignored"}', pg_temp.m('friend', 1), pg_temp.g('g3', 2), pg_temp.g('g4', 2)));
SELECT pg_temp.expect('a pair keeps its name in either order', 'player', pg_temp.detail('p2', '{entries,0,name}'), 'Rail Riders');
SELECT pg_temp.expect('pair wins', 'player', pg_temp.rack('p', 1, 1, 2), '');
SELECT pg_temp.expect('both partners get the win', 'player', format('select string_agg(r ->> ''name'', '','') from jsonb_array_elements(place_records(%s)) r where r ->> ''wins'' = ''1''', pg_temp.v('house')), 'Friend,Guest 2');
SELECT pg_temp.expect('partner and opponents', 'player', format('select concat(g #>> ''{partners,0,name}'', ''|'', g #>> ''{opponents,1,name}'', ''|'', g ->> ''won'') from jsonb_array_elements(person_games(%s, %s)) g', pg_temp.v('house'), pg_temp.p('friend')), 'Guest 2|Guest 1|true');
SELECT pg_temp.expect('outsider reads no stats', 'rival', format('select concat(place_records(%s), person_games(%1$s, %s), place_events(%1$s))', pg_temp.v('house'), pg_temp.p('friend')), '[][][]');
SELECT pg_temp.run('owner', format('select link_place_guest(%L, %s)', pg_temp.id('g2'), pg_temp.p('stranger'))) \g /dev/null
SELECT pg_temp.expect('linking a guest moves their wins to the account', 'stranger', format('select g ->> ''won'' from jsonb_array_elements(person_games(%s, %s)) g', pg_temp.v('house'), pg_temp.p('stranger')), 'true');

-- Open table: entries 1 and 2 start, 3 and 4 wait
INSERT INTO v SELECT r, pg_temp.run('player', pg_temp.start('open_table', format(', p_option => %L', r), pg_temp.m('player', 1), pg_temp.m('friend', 2), pg_temp.g('g3', 3), pg_temp.g('g4', 4))) FROM unnest(ARRAY['king_of_table', 'winners_out', 'round_robin', 'straight_rotation']) r;
SELECT pg_temp.expect(r || ' game 1', 'player', pg_temp.play(r, 1, 1, 2), '') FROM unnest(ARRAY['king_of_table', 'winners_out', 'round_robin', 'straight_rotation']) r;
SELECT pg_temp.expect('king: winner stays', 'player', pg_temp.line('king_of_table'), '[1, 3][4, 2]');
SELECT pg_temp.expect('winners out: loser stays', 'player', pg_temp.line('winners_out'), '[3, 2][4, 1]');
SELECT pg_temp.expect('round robin: next two', 'player', pg_temp.line('round_robin'), '[3, 4][1, 2]');
SELECT pg_temp.expect('straight: next two', 'player', pg_temp.line('straight_rotation'), '[3, 4][1, 2]');
SELECT pg_temp.expect('sending a game twice counts once', 'player', pg_temp.play('king_of_table', 1, 1, 2), '');
SELECT pg_temp.expect('second scorer is told', 'friend', pg_temp.play('king_of_table', 1, 1, 2), 'ERROR Someone already%');
SELECT pg_temp.expect('only who is on the table can win', 'player', pg_temp.play('king_of_table', 2, 4, 1), 'ERROR The table%');
SELECT pg_temp.expect('someone joins', 'friend', format('select join_table(%s, %L)::text', pg_temp.v('king_of_table'), jsonb_build_array(pg_temp.g('g5', 0))), '');
SELECT pg_temp.expect('nobody joins twice', 'friend', format('select join_table(%s, %L)::text', pg_temp.v('king_of_table'), jsonb_build_array(pg_temp.g('g5', 0))), 'ERROR Everyone%');
SELECT pg_temp.expect('someone leaves', 'friend', format('select leave_table(%s, 4)::text', pg_temp.v('king_of_table')), '');
SELECT pg_temp.expect('not while on the table', 'friend', format('select leave_table(%s, 3)::text', pg_temp.v('king_of_table')), 'ERROR They are%');
SELECT pg_temp.expect('the line', 'player', pg_temp.line('king_of_table'), '[1, 3][2, 5]');
SELECT pg_temp.expect('undo keeps who joined and left', 'friend', format('select undo_table_game(%s, 1)::text', pg_temp.v('king_of_table')), '');
SELECT pg_temp.expect('the line after undo', 'player', pg_temp.line('king_of_table'), '[1, 2][3, 5]');
SELECT pg_temp.expect('undo again finds nothing', 'friend', format('select undo_table_game(%s, 1)::text', pg_temp.v('king_of_table')), 'ERROR The table%');
SELECT pg_temp.expect('coming back keeps the same place in the scores', 'friend', format('select join_table(%s, %L)::text', pg_temp.v('king_of_table'), jsonb_build_array(pg_temp.g('g4', 0))), '');
SELECT pg_temp.expect('the line with them back', 'player', pg_temp.line('king_of_table'), '[1, 2][3, 5, 4]');
SELECT pg_temp.expect('pick who plays', 'player', format('select set_table(%s, 5, 1)::text', pg_temp.v('king_of_table')), '');
SELECT pg_temp.expect('the line after picking', 'player', pg_temp.line('king_of_table'), '[5, 1][2, 3, 4]');
SELECT pg_temp.expect('cannot pick someone who is not here', 'player', format('select set_table(%s, 5, 9)::text', pg_temp.v('king_of_table')), 'ERROR Pick two%');
SELECT pg_temp.expect('a member not playing cannot touch it', 'stranger', format('select set_table(%s, 5, 1)::text', pg_temp.v('king_of_table')), 'ERROR You cannot%');

-- Joining the line yourself
SELECT pg_temp.expect('a member not in it cannot add others', 'stranger', format('select join_table(%s, %L)::text', pg_temp.v('king_of_table'), jsonb_build_array(pg_temp.g('g6', 0))), 'ERROR You cannot%');
SELECT pg_temp.expect('someone from another venue cannot join', 'rival', format('select join_line(%s)::text', pg_temp.v('king_of_table')), 'ERROR You are not%');
SELECT pg_temp.expect('signed out cannot join', 'anon', format('select join_line(%s)::text', pg_temp.v('king_of_table')), 'ERROR permission denied%');
SELECT pg_temp.expect('singles takes no partner', 'stranger', format('select join_line(%s, %L)::text', pg_temp.v('king_of_table'), pg_temp.g('g6', 0)), 'ERROR Every team%');
SELECT pg_temp.expect('a member joins', 'stranger', format('select join_line(%s)::text', pg_temp.v('king_of_table')), '');
SELECT pg_temp.expect('at the back of the line', 'player', pg_temp.line('king_of_table'), '[5, 1][2, 3, 4, 6]');
SELECT pg_temp.expect('but only once', 'stranger', format('select join_line(%s)::text', pg_temp.v('king_of_table')), 'ERROR Everyone%');
SELECT pg_temp.expect('nor while on the table', 'player', format('select join_line(%s)::text', pg_temp.v('king_of_table')), 'ERROR Everyone%');
SELECT pg_temp.expect('they can leave', 'stranger', format('select leave_table(%s, 6)::text', pg_temp.v('king_of_table')), '');
SELECT pg_temp.expect('and come back as the same entry', 'stranger', format('select join_line(%s)::text', pg_temp.v('king_of_table')), '');
SELECT pg_temp.expect('the line with the newcomer', 'player', pg_temp.line('king_of_table'), '[5, 1][2, 3, 4, 6]');
SELECT pg_temp.expect('a match has no line', 'stranger', format('select join_line(%s)::text', pg_temp.v('m')), 'ERROR This event%');
INSERT INTO v SELECT 'pairs', pg_temp.run('player', pg_temp.start('open_table', ', p_mode => ''doubles'', p_option => ''king_of_table''', pg_temp.m('player', 1), pg_temp.g('g1', 1), pg_temp.g('g5', 2), pg_temp.g('g3', 2)));
SELECT pg_temp.expect('pairs need a partner', 'stranger', format('select join_line(%s)::text', pg_temp.v('pairs')), 'ERROR Every team%');
SELECT pg_temp.expect('not one already playing', 'stranger', format('select join_line(%s, %L)::text', pg_temp.v('pairs'), pg_temp.g('g1', 0)), 'ERROR Everyone%');
SELECT pg_temp.expect('not one from elsewhere', 'stranger', format('select join_line(%s, %L)::text', pg_temp.v('pairs'), pg_temp.g('bar guest', 0)), 'ERROR Everyone%');
SELECT pg_temp.expect('a pair joins', 'stranger', format('select join_line(%s, %L)::text', pg_temp.v('pairs'), pg_temp.g('g4', 0)), '');
SELECT pg_temp.expect('the pairs in line', 'player', pg_temp.line('pairs'), '[1, 2][3]');
SELECT pg_temp.expect('game 1 again', 'player', pg_temp.play('king_of_table', 1, 1, 5), '');
SELECT pg_temp.expect('end the night', 'player', format('select end_event(%s)::text', pg_temp.v('king_of_table')), '');
SELECT pg_temp.expect('it kept its games', 'player', pg_temp.detail('king_of_table', '{games,0,sides,1,won}'), 'true');
SELECT pg_temp.expect('no scoring after the end', 'player', pg_temp.play('king_of_table', 2, 1, 2), 'ERROR The table%');
SELECT pg_temp.expect('a player cannot resume it', 'friend', format('select resume_event(%s)::text', pg_temp.v('king_of_table')), 'ERROR Only%');
SELECT pg_temp.expect('the starter resumes', 'player', format('select resume_event(%s)::text', pg_temp.v('king_of_table')), '');
SELECT pg_temp.expect('and plays on', 'player', pg_temp.play('king_of_table', 2, 1, 2), '');

-- A table nobody uses ends by itself
CREATE FUNCTION pg_temp.idle(p_key text, p_for interval) RETURNS text LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  ALTER TABLE events DISABLE TRIGGER events_updated_at;
  EXECUTE format('UPDATE events SET updated_at = now() - %L::interval WHERE id = %s', p_for, pg_temp.v(p_key));
  ALTER TABLE events ENABLE TRIGGER events_updated_at;
  PERFORM close_idle_tables();
  EXECUTE format('SELECT status || CASE WHEN completed_at < now() - interval ''3 hours'' THEN '' then'' ELSE '''' END FROM events WHERE id = %s', pg_temp.v(p_key)) INTO s;
  RETURN s;
END;
$$;
DO $$ BEGIN
  ASSERT pg_temp.idle('king_of_table', '2 hours 59 minutes') = 'active', 'still in use';
  ASSERT pg_temp.idle('king_of_table', '3 hours 1 minute') = 'completed then', 'ends when it was last used';
  ASSERT pg_temp.idle('pairs', '4 hours') = 'cancelled then', 'no games, so nothing to keep';
  ASSERT pg_temp.idle('m', '9 hours') NOT LIKE '%then', 'only open tables end';
  ASSERT (SELECT count(*) FROM cron.job WHERE jobname = 'close-idle-tables' AND active) = 1, 'it is scheduled';
END $$;
SELECT pg_temp.expect('it kept its games again', 'player', pg_temp.detail('king_of_table', '{games,1,sides,0,won}'), '%');
SELECT pg_temp.expect('nobody can call it', 'owner', 'select close_idle_tables()::text', 'ERROR permission%');
SELECT pg_temp.expect('resume after it ended', 'player', format('select resume_event(%s)::text', pg_temp.v('king_of_table')), '');
SELECT close_idle_tables();
SELECT pg_temp.expect('resuming starts the 3 hours again', 'player', pg_temp.play('king_of_table', 3, 3, 4), 'ERROR The table%');
SELECT pg_temp.expect('it is open', 'player', pg_temp.detail('king_of_table', '{status}'), 'active');

-- Two players just keep playing; with three, round robin gives everyone the same games
DO $$
DECLARE e text; tab int[]; n int; r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['king_of_table', 'winners_out', 'round_robin', 'straight_rotation'] LOOP
    FOR n IN 2..6 LOOP
      e := pg_temp.run('owner', (SELECT format('select start_event(gen_random_uuid(), %s, ''open_table'', ''f9b74ca6-316e-4abf-960b-c55c388fb633'', %L, p_option => %L)', pg_temp.v('house'), jsonb_agg(pg_temp.g('g' || i, i)), r) FROM generate_series(1, n) i));
      FOR i IN 1..n * (n - 1) LOOP
        SELECT ARRAY[(state #>> '{table,0}')::int, (state #>> '{table,1}')::int] INTO tab FROM events WHERE id = e::uuid;
        PERFORM pg_temp.run('owner', format('select record_table_game(%L, %s, %s, %s)', e, i, tab[1 + i % 2], tab[2 - i % 2]));
        -- Everyone is in exactly one place
        IF (SELECT array_agg(x::int ORDER BY x::int) FROM events, jsonb_array_elements_text((state -> 'table') || (state -> 'queue')) x WHERE id = e::uuid) <> ARRAY(SELECT generate_series(1, n)) THEN
          RAISE EXCEPTION 'FAILED: % lost someone with % players', r, n;
        END IF;
      END LOOP;
      IF (SELECT count(*) FROM games WHERE event_id = e::uuid AND status = 'completed') <> n * (n - 1) THEN RAISE EXCEPTION 'FAILED: games not saved'; END IF;
      IF r = 'round_robin' AND EXISTS (
        SELECT 1 FROM games g JOIN game_sides a ON a.game_id = g.id AND a.side = 1 JOIN game_sides b ON b.game_id = g.id AND b.side = 2
        WHERE g.event_id = e::uuid GROUP BY least(a.entry, b.entry), greatest(a.entry, b.entry) HAVING count(*) <> 2
      ) THEN RAISE EXCEPTION 'FAILED: round robin is uneven with % players', n; END IF;
    END LOOP;
  END LOOP;
END $$;
\echo ok  open table never loses anyone, and round robin is even

-- Tournaments
INSERT INTO place_guests (id, place_id, name) SELECT pg_temp.id('t' || n), (SELECT val::uuid FROM v WHERE k = 'house'), 'T' || n FROM generate_series(1, 65) n;
SELECT pg_temp.expect('a player cannot run a tournament', 'player', pg_temp.start('tournament', '', pg_temp.g('t1', 1), pg_temp.g('t2', 2)), 'ERROR Only owners%');
SELECT pg_temp.expect('double needs three', 'manager', pg_temp.start('tournament', ', p_option => ''double''', pg_temp.g('t1', 1), pg_temp.g('t2', 2)), 'ERROR Double%');
CREATE FUNCTION pg_temp.snapshot(e uuid) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(concat_ws(',', g.position, g.status, s.side, s.entry, s.is_empty, s.score, s.won, (SELECT count(*) FROM public.game_players p WHERE p.game_id = g.id AND p.side = s.side)), ';' ORDER BY g.position, s.side)
  FROM public.games g JOIN public.game_sides s ON s.game_id = g.id WHERE g.event_id = e $$;
DO $$
DECLARE e uuid; g record; b text; n int; mode text; before text; total int; i int;
BEGIN
  PERFORM setseed(0.42);
  FOREACH b IN ARRAY ARRAY['single', 'double'] LOOP
    FOREACH n IN ARRAY ARRAY[2,3,4,5,6,7,8,9,10,11,12,13,16,17,24,33,64] LOOP
      CONTINUE WHEN b = 'double' AND n = 2;
      FOREACH mode IN ARRAY ARRAY['favourites', 'random'] LOOP
        e := pg_temp.run('manager', (SELECT format('select start_event(gen_random_uuid(), %s, ''tournament'', ''f9b74ca6-316e-4abf-960b-c55c388fb633'', %L, p_option => %L)', pg_temp.v('house'), jsonb_agg(pg_temp.g('t' || x, x)), b) FROM generate_series(1, n) x))::uuid;
        before := pg_temp.snapshot(e);
        total := 0;
        LOOP
          SELECT y.id, CASE WHEN mode = 'random' THEN 1 + (random() > 0.5)::int WHEN s1.entry < s2.entry THEN 1 ELSE 2 END AS side INTO g
          FROM games y JOIN game_sides s1 ON s1.game_id = y.id AND s1.side = 1 JOIN game_sides s2 ON s2.game_id = y.id AND s2.side = 2
          WHERE y.event_id = e AND y.status = 'scheduled' AND s1.entry IS NOT NULL AND s2.entry IS NOT NULL
          ORDER BY CASE WHEN mode = 'random' THEN random() ELSE y.position END LIMIT 1;
          EXIT WHEN g.id IS NULL;
          PERFORM pg_temp.run('manager', format('select record_rack(%L, 1, %s)', g.id, g.side));
          total := total + 1;
        END LOOP;
        IF (SELECT status FROM events WHERE id = e) <> 'completed' OR event_winner(e) IS NULL THEN RAISE EXCEPTION 'FAILED: % with % never finished', b, n; END IF;
        IF total <> (CASE b WHEN 'single' THEN n - 1 ELSE 2 * n - 2 + (SELECT count(*) FROM games y WHERE y.event_id = e AND y.bracket = 'final' AND y.round = 2) END) THEN RAISE EXCEPTION 'FAILED: % with % took % games', b, n, total; END IF;
        -- Everyone but the winner has lost once, or twice in double
        IF EXISTS (SELECT 1 FROM generate_series(1, n) x LEFT JOIN (SELECT s.entry, count(*) AS losses FROM games y JOIN game_sides s ON s.game_id = y.id AND NOT s.won WHERE y.event_id = e GROUP BY 1) l ON l.entry = x
          WHERE x <> event_winner(e) AND coalesce(l.losses, 0) <> (CASE b WHEN 'single' THEN 1 ELSE 2 END))
          THEN RAISE EXCEPTION 'FAILED: % with %: wrong number of losses', b, n; END IF;
        IF mode = 'favourites' AND (event_winner(e) <> 1 OR NOT EXISTS (SELECT 1 FROM games y JOIN game_sides s ON s.game_id = y.id WHERE y.event_id = e AND y.winner_game IS NULL AND s.entry = 2 AND y.status = 'completed'))
          THEN RAISE EXCEPTION 'FAILED: % with %: top seeds did not meet in the final', b, n; END IF;
        -- Undo everything, newest first, and it is as it was
        IF mode = 'random' AND n <= 17 THEN
          LOOP
            SELECT y.id INTO g FROM games y WHERE y.event_id = e AND y.status = 'completed'
              AND NOT EXISTS (SELECT 1 FROM games z WHERE z.event_id = e AND z.status = 'completed' AND z.id <> y.id AND EXISTS (
                SELECT 1 FROM game_sides a JOIN game_sides c ON c.game_id = z.id AND c.entry = a.entry WHERE a.game_id = y.id AND z.position > y.position)) LIMIT 1;
            EXIT WHEN g.id IS NULL;
            i := length(pg_temp.run('manager', format('select undo_rack(%L, 1)::text', g.id)));
            IF i > 0 THEN RAISE EXCEPTION 'FAILED: undo %: %', n, pg_temp.run('manager', format('select undo_rack(%L, 1)::text', g.id)); END IF;
          END LOOP;
          IF pg_temp.snapshot(e) <> before THEN RAISE EXCEPTION 'FAILED: undo with % left something behind', n; END IF;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;
\echo ok  every bracket from 2 to 64 finishes with the right number of games, and undoes cleanly
INSERT INTO v SELECT 'b', pg_temp.run('manager', pg_temp.start('tournament', ', p_name => ''Friday''', pg_temp.m('player', 1), pg_temp.g('t2', 2), pg_temp.g('t3', 3), pg_temp.m('friend', 4)));
SELECT pg_temp.expect('seeds 1 and 4 meet first', 'player', pg_temp.detail('b', '{games,0,sides,1,name}'), 'Friend');
SELECT pg_temp.expect('the final cannot start early', 'player', pg_temp.rack('b', 3, 1, 1), 'ERROR The score%');
SELECT pg_temp.expect('semi 1', 'player', pg_temp.rack('b', 1, 1, 1), '');
SELECT pg_temp.expect('semi 2', 'player', pg_temp.rack('b', 2, 1, 1), '');
SELECT pg_temp.expect('final', 'player', pg_temp.rack('b', 3, 1, 1), '');
SELECT pg_temp.expect('a semi cannot be undone after the final', 'manager', pg_temp.unrack('b', 1, 1), 'ERROR The next match%');
SELECT pg_temp.expect('undo the final', 'manager', pg_temp.unrack('b', 3, 1), '');
SELECT pg_temp.expect('ending early keeps what was played', 'manager', format('select end_event(%s)::text', pg_temp.v('b')), '');
SELECT pg_temp.expect('with no champion', 'player', pg_temp.detail('b', '{winner}'), '<null>');
SELECT pg_temp.expect('no undo after ending early', 'manager', pg_temp.unrack('b', 1, 1), 'ERROR This event%');

INSERT INTO v SELECT 'd', pg_temp.run('manager', pg_temp.start('tournament', ', p_option => ''double''', pg_temp.m('player', 1), pg_temp.g('t2', 2), pg_temp.g('t3', 3), pg_temp.g('t4', 4)));
SELECT pg_temp.expect('double game ' || n, 'manager', pg_temp.rack('d', n, 1, 1), '') FROM generate_series(1, 5) n;
SELECT pg_temp.expect('six games to start with', 'player', pg_temp.detail('d', '{games,6,round}'), '<null>');
SELECT pg_temp.expect('the unbeaten player wins the final', 'manager', pg_temp.rack('d', 6, 1, 1), '');
SELECT pg_temp.expect('and the tournament', 'player', pg_temp.detail('d', '{winner}'), '1');
SELECT pg_temp.expect('that was wrong', 'manager', pg_temp.unrack('d', 6, 1), '');
SELECT pg_temp.expect('they lost it', 'manager', pg_temp.rack('d', 6, 1, 2), '');
SELECT pg_temp.expect('so it goes on', 'player', pg_temp.detail('d', '{status}'), 'active');
SELECT pg_temp.expect('with a second final', 'player', pg_temp.detail('d', '{games,6,round}'), '2');
SELECT pg_temp.expect('same sides', 'player', pg_temp.detail('d', '{games,6,sides,0,entry}'), '1');
SELECT pg_temp.expect('take the first one back', 'manager', pg_temp.unrack('d', 6, 1), '');
SELECT pg_temp.expect('and the second is gone', 'player', pg_temp.detail('d', '{games,6,round}'), '<null>');
SELECT pg_temp.expect('lost it again', 'manager', pg_temp.rack('d', 6, 1, 2), '');
SELECT pg_temp.expect('second final', 'manager', pg_temp.rack('d', 7, 1, 1), '');
SELECT pg_temp.expect('one loss is not out', 'player', pg_temp.detail('d', '{winner}'), '1');
SELECT pg_temp.expect('the first final stands now', 'manager', pg_temp.unrack('d', 6, 1), 'ERROR The next match%');
SELECT pg_temp.expect('undo the second', 'manager', pg_temp.unrack('d', 7, 1), '');
SELECT pg_temp.expect('the other one wins it', 'manager', pg_temp.rack('d', 7, 1, 2), '');
SELECT pg_temp.expect('it is over', 'player', pg_temp.detail('d', '{status}'), 'completed');

-- Game types
SELECT pg_temp.expect('manager adds a game', 'manager', format('insert into game_types (place_id, name) values (%s, ''Banks'')', pg_temp.v('house')), '1 rows');
SELECT pg_temp.expect('not the same name twice', 'manager', format('insert into game_types (place_id, name) values (%s, ''banks '')', pg_temp.v('house')), 'ERROR duplicate%');
SELECT pg_temp.expect('player cannot', 'player', format('insert into game_types (place_id, name) values (%s, ''Mine'')', pg_temp.v('house')), 'ERROR%row-level%');
SELECT pg_temp.expect('nobody adds one for everyone', 'owner', 'insert into game_types (name) values (''Mine'')', 'ERROR%row-level%');
SELECT pg_temp.expect('nobody edits the built-in ones', 'owner', 'update game_types set name = ''X'' where place_id is null', '0 rows');
SELECT pg_temp.expect('another venue does not see it', 'rival', 'select count(*) from game_types where name = ''Banks''', '0');
SELECT pg_temp.expect('or play it', 'rival', format('select start_event(gen_random_uuid(), %s, ''match'', %L, ''[]'')', pg_temp.v('bar'), (SELECT id FROM game_types WHERE name = 'Banks')), 'ERROR Pick a game');
SELECT pg_temp.expect('internal steps are closed: ' || f, 'owner', 'select ' || f, 'ERROR permission denied%') FROM unnest(ARRAY['settle_event(null)', 'advance_game(null)', 'seat_entry(null, 1, 1)', 'add_event_players(null, null)', 'lock_event(null)', 'build_bracket(null)', 'log_correction(null)', 'add_to_line(null, null)']) f;
ROLLBACK;
\echo ALL PASSED
