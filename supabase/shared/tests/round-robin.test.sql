-- Tries to break the team round robin rules. Rolls back.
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
CREATE FUNCTION pg_temp.start(VARIADIC p jsonb[]) RETURNS text LANGUAGE sql AS $$ SELECT format('select start_event(gen_random_uuid(), %s, ''team_round_robin'', ''22acd847-51b5-43f4-98c0-ebff66f23a51'', %L)', pg_temp.v('house'), to_jsonb(p)) $$;
-- The nth game of the event stored under k
CREATE FUNCTION pg_temp.game(key text, n int) RETURNS text LANGUAGE sql AS $$ SELECT quote_literal(g.id) FROM public.games g JOIN v ON v.k = key AND g.event_id = v.val::uuid WHERE coalesce(g.position, 0) = n $$;
CREATE FUNCTION pg_temp.score(key text, n int, winner int, pts numeric) RETURNS text LANGUAGE sql AS $$ SELECT format('select record_game_result(%s, %s, %s)::text', pg_temp.game(key, n), winner, pts) $$;
CREATE FUNCTION pg_temp.fix(key text, n int, winner int, pts numeric) RETURNS text LANGUAGE sql AS $$ SELECT format('select correct_game_result(%s, %s, %s)::text', pg_temp.game(key, n), winner, pts) $$;
CREATE FUNCTION pg_temp.detail(key text, path text) RETURNS text LANGUAGE sql AS $$ SELECT format('select event_detail(%s) #>> %L', pg_temp.v(key), path) $$;

-- Schedules: every size from 1v1 to 6v6, and one player apart
DO $$
DECLARE a int; b int; e uuid; bad int;
BEGIN
  FOR a IN 1..6 LOOP FOR b IN greatest(1, a - 1)..least(6, a + 1) LOOP
    e := pg_temp.run('owner', (SELECT format('select start_event(gen_random_uuid(), %s, ''team_round_robin'', ''22acd847-51b5-43f4-98c0-ebff66f23a51'', %L)', pg_temp.v('house'), jsonb_agg(pg_temp.g('g' || n, CASE WHEN n <= a THEN 1 ELSE 2 END))) FROM generate_series(1, a + b) n))::uuid;
    -- everyone meets everyone on the other team exactly once
    SELECT count(*) INTO bad FROM (SELECT x.event_player_id, y.event_player_id FROM games g JOIN game_players x ON x.game_id = g.id AND x.side = 1 JOIN game_players y ON y.game_id = g.id AND y.side = 2 WHERE g.event_id = e GROUP BY 1, 2) q;
    IF bad <> a * b OR (SELECT count(*) FROM games WHERE event_id = e) <> a * b THEN RAISE EXCEPTION 'FAILED: schedule %v%', a, b; END IF;
    -- nobody plays twice in a round, and there are no extra rounds
    IF EXISTS (SELECT 1 FROM games g JOIN game_players p ON p.game_id = g.id WHERE g.event_id = e GROUP BY g.round, p.event_player_id HAVING count(*) > 1)
      OR (SELECT max(round) FROM games WHERE event_id = e) <> greatest(a, b) THEN RAISE EXCEPTION 'FAILED: rounds %v%', a, b; END IF;
  END LOOP; END LOOP;
END $$;
\echo ok  schedules are complete and fair for 1v1 to 6v6

-- Who and what can be started
SELECT pg_temp.expect('a player starts one', 'player', pg_temp.start(pg_temp.m('player', 1), pg_temp.g('g1', 1), pg_temp.m('friend', 2), pg_temp.g('g2', 2)), '%-%-%-%-%');
INSERT INTO v SELECT 'e', id::text FROM events WHERE created_by = (SELECT id FROM profiles WHERE auth_user_id = pg_temp.id('player'));
SELECT pg_temp.expect('outsider cannot start', 'rival', pg_temp.start(pg_temp.g('g1', 1), pg_temp.g('g2', 2)), 'ERROR You cannot%');
SELECT pg_temp.expect('signed out cannot start', 'anon', pg_temp.start(pg_temp.g('g1', 1), pg_temp.g('g2', 2)), 'ERROR permission denied%');
SELECT pg_temp.expect('another venue''s guest is refused', 'owner', pg_temp.start(pg_temp.g('g1', 1), pg_temp.g('bar guest', 2)), 'ERROR Everyone must%');
SELECT pg_temp.expect('a non-member is refused', 'owner', pg_temp.start(pg_temp.g('g1', 1), pg_temp.m('rival', 2)), 'ERROR Everyone must%');
SELECT pg_temp.expect('the same person twice is refused', 'owner', pg_temp.start(pg_temp.g('g1', 1), pg_temp.g('g1', 2)), 'ERROR Everyone must%');
SELECT pg_temp.expect('uneven teams are refused', 'owner', pg_temp.start(pg_temp.g('g1', 1), pg_temp.g('g2', 2), pg_temp.g('g3', 2), pg_temp.g('g4', 2)), 'ERROR Teams must%');
SELECT pg_temp.expect('one-sided teams are refused', 'owner', pg_temp.start(pg_temp.g('g1', 1), pg_temp.g('g2', 1)), 'ERROR Pick two%');
SELECT pg_temp.expect('a third team is refused', 'owner', pg_temp.start(pg_temp.g('g1', 1), pg_temp.g('g2', 2), pg_temp.g('g3', 3)), 'ERROR Teams must%');
SELECT pg_temp.expect('one player is refused', 'owner', pg_temp.start(pg_temp.g('g1', 1)), 'ERROR Pick two%');
UPDATE place_guests SET linked_profile_id = (SELECT id FROM profiles WHERE auth_user_id = pg_temp.id('friend')) WHERE id = pg_temp.id('g9');
SELECT pg_temp.expect('a guest and their own account count as one person', 'owner', pg_temp.start(pg_temp.g('g9', 1), pg_temp.m('friend', 2)), 'ERROR Everyone must%');

-- Reading
SELECT pg_temp.expect('outsider reads nothing: ' || t, 'rival', 'select count(*) from ' || t, '0') FROM unnest(ARRAY['events', 'event_players', 'games', 'game_sides', 'game_players', 'racks', 'game_corrections', 'place_pairs']) t;
SELECT pg_temp.expect('signed out reads nothing: ' || t, 'anon', 'select count(*) from ' || t, 'ERROR permission denied%') FROM unnest(ARRAY['events', 'event_players', 'games', 'game_sides', 'game_players', 'racks', 'game_corrections', 'place_pairs']) t;
SELECT pg_temp.expect('outsider gets no detail', 'rival', pg_temp.detail('e', '{id}'), '<null>');
SELECT pg_temp.expect('members see names', 'stranger', pg_temp.detail('e', '{entries,0,players,0,name}'), 'Player');
SELECT pg_temp.expect('nobody writes directly', 'owner', 'update game_sides set points = 99', 'ERROR permission denied%');
SELECT pg_temp.expect('internal steps are closed', 'owner', format('select write_result(%s, 1, 0)', pg_temp.game('e', 1)), 'ERROR permission denied%');

-- Scoring
SELECT pg_temp.expect('a member who is not playing cannot score', 'stranger', pg_temp.score('e', 1, 1, 3), 'ERROR You cannot%');
SELECT pg_temp.expect('outsider cannot score', 'rival', pg_temp.score('e', 1, 1, 3), 'ERROR You cannot%');
SELECT pg_temp.expect('points must be allowed: ' || n, 'player', pg_temp.score('e', 1, 1, n), 'ERROR The loser%') FROM unnest(ARRAY[-1, 8, 9, 10, 2.5, 9.4]) n;
SELECT pg_temp.expect('winner must be a side', 'player', pg_temp.score('e', 1, 3, 1), 'ERROR Choose%');
SELECT pg_temp.expect('player scores', 'player', pg_temp.score('e', 1, 1, 3), '');
SELECT pg_temp.expect('sending it again is harmless', 'player', pg_temp.score('e', 1, 1, 3), '');
SELECT pg_temp.expect('a second scorer is told', 'friend', pg_temp.score('e', 1, 2, 5), 'ERROR Someone already%');
SELECT pg_temp.expect('totals', 'friend', pg_temp.detail('e', '{totals}'), '[{"team": 1, "wins": 1, "points": 10.0}, {"team": 2, "wins": 0, "points": 3.0}]');
SELECT pg_temp.expect('someone else''s score needs a manager', 'friend', pg_temp.fix('e', 1, 2, 5), 'ERROR Ask an owner%');
SELECT pg_temp.expect('own mistake can be fixed', 'player', pg_temp.fix('e', 1, 2, 9.5), '');
SELECT pg_temp.expect('the original is kept', 'player', 'select previous #>> ''{1,points}'' from game_corrections', '3.0');
SELECT pg_temp.expect('no winner yet', 'player', pg_temp.detail('e', '{winner}'), '<null>');

-- Fewer wins but more points still wins: 1 win + 3 run-outs (38.5) beats 3 wins + 0 (30)
SELECT pg_temp.expect('game 2', 'friend', pg_temp.score('e', 2, 2, 9.5), '');
SELECT pg_temp.expect('game 3', 'friend', pg_temp.score('e', 3, 2, 9.5), '');
SELECT pg_temp.expect('game 4', 'friend', pg_temp.score('e', 4, 1, 0), '');
SELECT pg_temp.expect('more points beats more wins', 'player', pg_temp.detail('e', '{winner}'), '1');
SELECT pg_temp.expect('finished', 'player', pg_temp.detail('e', '{status}'), 'completed');
SELECT pg_temp.expect('scorer cannot change it once finished', 'friend', pg_temp.fix('e', 4, 1, 7), 'ERROR Ask an owner%');
SELECT pg_temp.expect('manager can, and the winner is worked out again', 'manager', pg_temp.fix('e', 4, 2, 0), '');
SELECT pg_temp.expect('new winner', 'player', pg_temp.detail('e', '{winner}'), '2');
SELECT pg_temp.expect('finished events cannot be ended', 'owner', format('select end_event(%s)', pg_temp.v('e')), 'ERROR This event is over');

-- A full tie: each team's top scorer plays off. Players 1.0 and 2.1 are made the top scorers.
INSERT INTO v SELECT 't', pg_temp.run('player', pg_temp.start(pg_temp.m('player', 1), pg_temp.g('g1', 1), pg_temp.m('friend', 2), pg_temp.g('g2', 2)));
CREATE FUNCTION pg_temp.playoff(key text) RETURNS text LANGUAGE sql AS $$ SELECT format('select string_agg(s ->> ''name'', '' v '' order by s ->> ''side'') from jsonb_array_elements(event_detail(%s) -> ''games'') g, jsonb_array_elements(g -> ''sides'') s where (g ->> ''is_decider'')::boolean', pg_temp.v(key)) $$;
-- games: 1 = player v friend, 2 = guest 1 v guest 2, 3 = player v guest 2, 4 = guest 1 v friend
SELECT pg_temp.expect('tie game 1', 'player', pg_temp.score('t', 1, 1, 2), '');
SELECT pg_temp.expect('tie game 2', 'player', pg_temp.score('t', 2, 2, 4), '');
SELECT pg_temp.expect('tie game 3', 'player', pg_temp.score('t', 3, 1, 6), '');
SELECT pg_temp.expect('no playoff before the end', 'player', pg_temp.playoff('t'), '<null>');
SELECT pg_temp.expect('tie game 4', 'player', pg_temp.score('t', 4, 2, 4), '');
SELECT pg_temp.expect('a tie stays open', 'player', pg_temp.detail('t', '{status}'), 'active');
SELECT pg_temp.expect('top scorers play off', 'player', pg_temp.playoff('t'), 'Player v Guest 2');
SELECT pg_temp.expect('a correction that keeps the tie can change who plays', 'player', pg_temp.fix('t', 1, 1, 6), '');
SELECT pg_temp.expect('now uneven, so it is over', 'player', pg_temp.detail('t', '{status}'), 'completed');
SELECT pg_temp.expect('and the playoff is gone', 'player', pg_temp.playoff('t'), '<null>');
SELECT pg_temp.expect('manager moves the points', 'manager', pg_temp.fix('t', 3, 1, 2), '');
SELECT pg_temp.expect('level again with a new top scorer', 'player', pg_temp.playoff('t'), 'Player v Friend');
SELECT pg_temp.expect('playoff is scored', 'friend', pg_temp.score('t', 0, 2, 7), '');
SELECT pg_temp.expect('playoff picks the winner', 'player', pg_temp.detail('t', '{winner}'), '2');
SELECT pg_temp.expect('without changing the totals', 'player', pg_temp.detail('t', '{totals,1,points}'), '28.0');
SELECT pg_temp.expect('but it counts in stats', 'player', format('select count(*) from jsonb_array_elements(person_games(%s, %s)) g where g ->> ''event_id'' = %s', pg_temp.v('house'), pg_temp.p('friend'), pg_temp.v('t')), '3');
-- Ending early, discarding, guests, and leaving
INSERT INTO v SELECT 'x', pg_temp.run('player', pg_temp.start(pg_temp.m('player', 1), pg_temp.g('g1', 1), pg_temp.m('friend', 2), pg_temp.g('g2', 2)));
SELECT pg_temp.expect('one game played', 'friend', pg_temp.score('x', 1, 2, 1), '');
SELECT pg_temp.expect('another player cannot end it', 'friend', format('select end_event(%s)', pg_temp.v('x')), 'ERROR Only the person%');
SELECT pg_temp.expect('the starter ends it early', 'player', format('select end_event(%s)::text', pg_temp.v('x')), '');
SELECT pg_temp.expect('the team ahead wins', 'player', pg_temp.detail('x', '{winner}'), '2');
SELECT pg_temp.expect('no scoring afterwards', 'player', pg_temp.score('x', 2, 1, 1), 'ERROR This event is over');
INSERT INTO v SELECT 'd', pg_temp.run('player', pg_temp.start(pg_temp.m('player', 1), pg_temp.m('friend', 2)));
SELECT pg_temp.expect('discard', 'manager', format('select end_event(%s, true)::text', pg_temp.v('d')), '');
SELECT pg_temp.expect('nothing in it counts', 'player', format('select count(*) from games where status <> ''voided'' and event_id = %s', pg_temp.v('d')), '0');
SELECT pg_temp.expect('a guest with games cannot be deleted', 'owner', format('delete from place_guests where id = %L', pg_temp.id('g1')), 'ERROR%foreign key%');
INSERT INTO v SELECT 'l', pg_temp.run('player', pg_temp.start(pg_temp.m('player', 1), pg_temp.m('friend', 2)));
SELECT pg_temp.run('manager', format('select remove_place_member(%s, %s)', pg_temp.v('house'), pg_temp.p('friend'))) \g /dev/null
SELECT pg_temp.expect('a removed player cannot score', 'friend', pg_temp.score('l', 1, 2, 0), 'ERROR You cannot%');
SELECT pg_temp.expect('but keeps their name in the event', 'player', pg_temp.detail('l', '{entries,1,players,0,name}'), 'Friend');
DELETE FROM auth.users WHERE id = pg_temp.id('friend');
SELECT pg_temp.expect('a deleted account becomes Former player', 'player', pg_temp.detail('e', '{entries,1,players,0,name}'), 'Former player');
SELECT pg_temp.expect('and the result stands', 'player', pg_temp.detail('e', '{winner}'), '2');
ROLLBACK;
\echo ALL PASSED
