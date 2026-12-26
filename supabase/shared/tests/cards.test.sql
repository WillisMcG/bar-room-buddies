-- Tries to break the card game rules: teams of three, final scores and the running total. Rolls back.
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
CREATE FUNCTION pg_temp.start(kind text, opts text, VARIADIC p jsonb[]) RETURNS text LANGUAGE sql AS $$ SELECT format('select start_event(gen_random_uuid(), %s, %L, ''b3d1c2a8-94e7-4f6d-8a1b-60c9d4be5a22'', %L%s)', pg_temp.v('house'), kind, to_jsonb(p), opts) $$;
CREATE FUNCTION pg_temp.game(key text, n int) RETURNS text LANGUAGE sql AS $$ SELECT quote_literal(g.id) FROM public.games g JOIN v ON v.k = key AND g.event_id = v.val::uuid WHERE g.position = n AND g.status <> 'voided' $$;
CREATE FUNCTION pg_temp.rack(key text, game int, n int, side int) RETURNS text LANGUAGE sql AS $$ SELECT format('select record_rack(%s, %s, %s)::text', pg_temp.game(key, game), n, side) $$;
CREATE FUNCTION pg_temp.unrack(key text, game int, n int) RETURNS text LANGUAGE sql AS $$ SELECT format('select undo_rack(%s, %s)::text', pg_temp.game(key, game), n) $$;
CREATE FUNCTION pg_temp.play(key text, n int, winner int, loser int) RETURNS text LANGUAGE sql AS $$ SELECT format('select record_table_game(%s, %s, %s, %s)::text', pg_temp.v(key), n, winner, loser) $$;
CREATE FUNCTION pg_temp.detail(key text, path text) RETURNS text LANGUAGE sql AS $$ SELECT format('select event_detail(%s) #>> %L', pg_temp.v(key), path) $$;
CREATE FUNCTION pg_temp.line(key text) RETURNS text LANGUAGE sql AS $$ SELECT format('select concat(event_detail(%s) #>> ''{state,table}'', event_detail(%1$s) #>> ''{state,queue}'')', pg_temp.v(key)) $$;

CREATE FUNCTION pg_temp.won(key text, n int, winner int, loser int, scores text) RETURNS text LANGUAGE sql AS $$ SELECT format('select record_table_game(%s, %s, %s, %s, %s)::text', pg_temp.v(key), n, winner, loser, scores) $$;
CREATE FUNCTION pg_temp.final(key text, game int, side int, scores text) RETURNS text LANGUAGE sql AS $$ SELECT format('select record_rack(%s, 1, %s, %s)::text', pg_temp.game(key, game), side, scores) $$;

-- Two teams of three with a running total
INSERT INTO v SELECT 't', pg_temp.run('player', pg_temp.start('open_table', ', ''triples'', p_option => ''two_teams''',
  pg_temp.m('player', 1) || '{"team_name": "The Bowers"}', pg_temp.g('g1', 1), pg_temp.g('g2', 1), pg_temp.m('friend', 2), pg_temp.g('g3', 2), pg_temp.g('g4', 2)));
SELECT pg_temp.expect('a team of three has a name', 'player', pg_temp.detail('t', '{entries,0,name}'), 'The Bowers');
SELECT pg_temp.expect('or lists all three', 'player', pg_temp.detail('t', '{entries,1,name}'), 'Friend & Guest 3 & Guest 4');
SELECT pg_temp.expect('rename a team of three', 'friend', format('select name_pair(%s, 2, ''Trump Tight'')::text', pg_temp.v('t')), '');
SELECT pg_temp.expect('renamed', 'player', pg_temp.detail('t', '{entries,1,name}'), 'Trump Tight');
SELECT pg_temp.expect('rename again', 'friend', format('select name_pair(%s, 2, ''Loners'')::text', pg_temp.v('t')), '');
SELECT pg_temp.expect('is the same team', 'player', format('select count(*) from place_pairs where place_id = %s', pg_temp.v('house')), '2');
SELECT pg_temp.expect('the app knows it is cards', 'player', pg_temp.detail('t', '{sport}'), 'cards');
SELECT pg_temp.expect('a score is needed', 'player', pg_temp.play('t', 1, 1, 2), 'ERROR Type the final%');
SELECT pg_temp.expect('the winner has more', 'player', pg_temp.won('t', 1, 1, 2, '10, 10'), 'ERROR The winner%');
SELECT pg_temp.expect('no silly scores', 'player', pg_temp.won('t', 1, 1, 2, '100000, 3'), 'ERROR That score%');
SELECT pg_temp.expect('game 1', 'player', pg_temp.won('t', 1, 1, 2, '42, -6'), '');
SELECT pg_temp.expect('sending it twice counts once', 'player', pg_temp.won('t', 1, 1, 2, '42, -6'), '');
SELECT pg_temp.expect('the same two stay on', 'player', pg_temp.line('t'), '[1, 2][]');
SELECT pg_temp.expect('game 2', 'friend', pg_temp.won('t', 2, 2, 1, '45, 30'), '');
SELECT pg_temp.expect('scores below zero count', 'player', pg_temp.detail('t', '{games,0,sides,1,score}'), '-6');
SELECT pg_temp.expect('winner of game 2', 'player', pg_temp.detail('t', '{games,1,sides,1,score}'), '45');
SELECT pg_temp.expect('undo', 'friend', format('select undo_table_game(%s, 2)::text', pg_temp.v('t')), '');
SELECT pg_temp.expect('and the same two are still on', 'player', pg_temp.line('t'), '[1, 2][]');
SELECT pg_temp.expect('a stranger cannot join', 'stranger', format('select join_line(%s)::text', pg_temp.v('t')), 'ERROR This game is only%');
SELECT pg_temp.expect('all three get the win', 'player', format('select count(*) from jsonb_array_elements(place_records(%s, p_sport => ''cards'')) r where r ->> ''wins'' = ''1''', pg_temp.v('house')), '3');
SELECT pg_temp.expect('not in pool', 'player', format('select place_records(%s, p_sport => ''pool'')', pg_temp.v('house')), '[]');
SELECT pg_temp.expect('two partners and three opponents', 'player', format('select concat(jsonb_array_length(g -> ''partners''), jsonb_array_length(g -> ''opponents'')) from jsonb_array_elements(person_games(%s, %s)) g', pg_temp.v('house'), pg_temp.p('player')), '23');
SELECT pg_temp.expect('only two teams', 'player', pg_temp.start('open_table', ', ''doubles'', p_option => ''two_teams''',
  pg_temp.g('g1', 1), pg_temp.g('g2', 1), pg_temp.g('g3', 2), pg_temp.g('g4', 2), pg_temp.g('g5', 3), pg_temp.g('g6', 3)), 'ERROR Pick two sides');
SELECT pg_temp.expect('three to a team', 'player', pg_temp.start('open_table', ', ''triples'', p_option => ''two_teams''',
  pg_temp.g('g1', 1), pg_temp.g('g2', 1), pg_temp.g('g3', 2), pg_temp.g('g4', 2)), 'ERROR Every team needs three%');

-- A pair and a team of three that share two people have different names
INSERT INTO v SELECT 'pair', pg_temp.run('player', pg_temp.start('open_table', ', ''doubles'', p_option => ''king_of_table''',
  pg_temp.m('player', 1), pg_temp.g('g1', 1), pg_temp.g('g5', 2), pg_temp.g('g6', 2)));
SELECT pg_temp.expect('a pair does not take the name of three', 'player', pg_temp.detail('pair', '{entries,0,name}'), 'Player & Guest 1');

-- King of the table, six handed
INSERT INTO v SELECT 'k', pg_temp.run('player', pg_temp.start('open_table', ', ''triples'', p_option => ''king_of_table''',
  pg_temp.m('player', 1), pg_temp.g('g1', 1), pg_temp.g('g2', 1), pg_temp.g('g3', 2), pg_temp.g('g4', 2), pg_temp.g('g5', 2)));
SELECT pg_temp.expect('one partner is not enough', 'stranger', format('select join_line(%s, %L)::text', pg_temp.v('k'), pg_temp.g('g6', 0)), 'ERROR Every team needs three%');
SELECT pg_temp.expect('join with two partners', 'stranger', format('select join_line(%s, %L)::text', pg_temp.v('k'), jsonb_build_array(pg_temp.g('g6', 0) || '{"team_name": "Late"}', pg_temp.g('g7', 0))), '');
SELECT pg_temp.expect('they are in line with a name', 'player', pg_temp.detail('k', '{entries,2,name}'), 'Late');
SELECT pg_temp.expect('king wins', 'player', pg_temp.won('k', 1, 1, 2, '10, 4'), '');
SELECT pg_temp.expect('next team is on', 'player', pg_temp.line('k'), '[1, 3][2]');

-- Tournament
INSERT INTO v SELECT 'c', pg_temp.run('owner', format('select start_event(gen_random_uuid(), %s, ''tournament'', ''5f0b7c1e-3a64-4d0b-9c55-7e1f2f6f7a10'', %L, ''doubles'', p_option => ''single'')', pg_temp.v('house'),
  (SELECT jsonb_agg(pg_temp.g('g' || n, (n + 1) / 2)) FROM generate_series(1, 8) n)));
SELECT pg_temp.expect('euchre is to 10', 'owner', pg_temp.detail('c', '{play_to}'), '10');
SELECT pg_temp.expect('a tournament game needs a score', 'owner', pg_temp.rack('c', 1, 1, 1), 'ERROR Type the final%');
SELECT pg_temp.expect('final score', 'owner', pg_temp.final('c', 1, 1, '10, 7'), '');
SELECT pg_temp.expect('kept', 'owner', pg_temp.detail('c', '{games,0,sides,1,score}'), '7');
SELECT pg_temp.expect('undo', 'owner', pg_temp.unrack('c', 1, 1), '');
SELECT pg_temp.expect('clears both scores', 'owner', format('select concat(event_detail(%s) #>> ''{games,0,sides,0,score}'', event_detail(%1$s) #>> ''{games,0,sides,1,score}'')', pg_temp.v('c')), '00');
SELECT pg_temp.expect('other side wins', 'owner', pg_temp.final('c', 1, 2, '10, 9'), '');
SELECT pg_temp.expect('game 2', 'owner', pg_temp.final('c', 2, 1, '10, 0'), '');
SELECT pg_temp.expect('final', 'owner', pg_temp.final('c', 3, 1, '10, 8'), '');
SELECT pg_temp.expect('and it is over', 'owner', pg_temp.detail('c', '{status}'), 'completed');

-- Best of three has no final scores
INSERT INTO v SELECT 'b', pg_temp.run('player', pg_temp.start('match', ', ''doubles'', ''best_of'', 3', pg_temp.m('player', 1), pg_temp.g('g1', 1), pg_temp.g('g2', 2), pg_temp.g('g3', 2)));
SELECT pg_temp.expect('best of three counts games', 'player', pg_temp.rack('b', 1, 1, 2), '');
SELECT pg_temp.expect('one game', 'player', pg_temp.detail('b', '{games,0,sides,1,score}'), '1');

-- Tables and games for cards
SELECT pg_temp.expect('no card tables yet', 'player', pg_temp.detail('b', '{has_tables}'), 'false');
SELECT pg_temp.expect('owner adds a card table', 'owner', format('insert into place_equipment (place_id, name, sport) values (%s, ''Card Table 1'', ''cards'')', pg_temp.v('house')), '1 rows');
SELECT pg_temp.expect('now there is one', 'player', pg_temp.detail('b', '{has_tables}'), 'true');
SELECT pg_temp.expect('the list says so', 'player', format('select place_tables(%s) #>> ''{0,sport}''', pg_temp.v('house')), 'cards');
SELECT pg_temp.expect('no made-up sports', 'owner', format('insert into place_equipment (place_id, name, sport) values (%s, ''X'', ''chess'')', pg_temp.v('house')), 'ERROR%');
SELECT pg_temp.expect('signed out cannot score', 'anon', pg_temp.won('t', 2, 1, 2, '10, 1'), 'ERROR permission denied%');
SELECT pg_temp.expect('helpers are private', 'player', format('select team_people(%s, 1)', pg_temp.v('t')), 'ERROR permission denied%');

-- Asking how many tables
INSERT INTO v SELECT 'bar2', pg_temp.run('owner', $q$select create_place('Card Bar')$q$);
INSERT INTO place_guests (id, place_id, name) SELECT pg_temp.id('n' || n), (SELECT val::uuid FROM v WHERE k = 'bar2'), 'N' || n FROM generate_series(1, 40) n;
CREATE FUNCTION pg_temp.cards(style text, tables int, teams int, size int DEFAULT 2) RETURNS text LANGUAGE sql AS $$
  SELECT format('select start_cards(gen_random_uuid(), %s, ''5f0b7c1e-3a64-4d0b-9c55-7e1f2f6f7a10'', %L, %L, %L, %s)', pg_temp.v('bar2'), style,
    (SELECT jsonb_agg(pg_temp.g('n' || n, (n - 1) / size + 1)) FROM generate_series(1, teams * size) n), CASE size WHEN 3 THEN 'triples' ELSE 'doubles' END, tables) $$;
CREATE FUNCTION pg_temp.names(key text) RETURNS text LANGUAGE sql AS $$ SELECT format('select string_agg(t ->> ''name'', '','') from jsonb_array_elements(event_detail(%s) -> ''tables'') t', pg_temp.v(key)) $$;
CREATE FUNCTION pg_temp.setn(key text, n int) RETURNS text LANGUAGE sql AS $$ SELECT format('select set_card_tables(%s, %s)::text', pg_temp.v(key), n) $$;
SELECT pg_temp.expect('outsider cannot start cards', 'rival', pg_temp.cards('two_teams', 1, 2), 'ERROR You cannot%');
SELECT pg_temp.expect('two tables need four teams', 'owner', pg_temp.cards('two_teams', 2, 3), 'ERROR Each table%');
SELECT pg_temp.expect('king too', 'owner', pg_temp.cards('king_of_table', 2, 3), 'ERROR Each table%');
SELECT pg_temp.expect('no 9 tables', 'owner', pg_temp.cards('king_of_table', 9, 18), 'ERROR Pick 1 to 8%');
SELECT pg_temp.expect('a failed start leaves no tables', 'owner', format('select count(*) from place_equipment where place_id = %s', pg_temp.v('bar2')), '0');
INSERT INTO v SELECT 'q1', pg_temp.run('owner', pg_temp.cards('two_teams', 1, 2));
SELECT pg_temp.expect('a table is made when needed', 'owner', pg_temp.names('q1'), 'Card Table 1');
INSERT INTO v SELECT 'q2', pg_temp.run('owner', pg_temp.cards('two_teams', 2, 4, 3));
SELECT pg_temp.expect('two tables are two games', 'owner', format('select count(*) from events where place_id = %s', pg_temp.v('bar2')), '3');
SELECT pg_temp.expect('on tables of their own', 'owner', format('select string_agg(q.name, '','' order by q.name) from event_equipment ee join place_equipment q on q.id = ee.equipment_id where q.place_id = %s', pg_temp.v('bar2')), 'Card Table 1,Card Table 2,Card Table 3');
SELECT pg_temp.expect('two teams stay on one table', 'owner', pg_temp.setn('q2', 2), 'ERROR Start another%');
SELECT pg_temp.expect('score', 'owner', pg_temp.won('q1', 1, 1, 2, '10, 6'), '');
SELECT pg_temp.expect('the list shows the total', 'owner', format('select string_agg(s ->> ''score'', ''-'') from jsonb_array_elements(place_events(%s)) e, jsonb_array_elements(e -> ''sides'') s where e ->> ''id'' = %s', pg_temp.v('bar2'), pg_temp.v('q1')), '10-6');
SELECT pg_temp.run('owner', format('select end_event(id, true) from events where place_id = %s', pg_temp.v('bar2'))) \g /dev/null

INSERT INTO v SELECT 'kk', pg_temp.run('owner', pg_temp.cards('king_of_table', 2, 6));
SELECT pg_temp.expect('one line, two tables', 'owner', pg_temp.line('kk'), '[1, 2, 3, 4][5, 6]');
SELECT pg_temp.expect('free tables are used again', 'owner', pg_temp.names('kk'), 'Card Table 1,Card Table 2');
SELECT pg_temp.expect('sides of different tables cannot meet', 'owner', pg_temp.won('kk', 1, 1, 3, '10, 6'), 'ERROR The table%');
SELECT pg_temp.expect('table 2 finishes', 'owner', pg_temp.won('kk', 1, 4, 3, '10, 6'), '');
SELECT pg_temp.expect('next team goes there', 'owner', pg_temp.line('kk'), '[1, 2, 5, 4][6, 3]');
SELECT pg_temp.expect('table 1 finishes, not having seen that', 'owner', pg_temp.won('kk', 1, 1, 2, '10, 8'), '');
SELECT pg_temp.expect('both count', 'owner', pg_temp.line('kk'), '[1, 6, 5, 4][3, 2]');
SELECT pg_temp.expect('sent again', 'owner', pg_temp.won('kk', 1, 1, 2, '10, 8'), '');
SELECT pg_temp.expect('counts once', 'owner', pg_temp.line('kk'), '[1, 6, 5, 4][3, 2]');
SELECT pg_temp.expect('two games', 'owner', format('select jsonb_array_length(event_detail(%s) -> ''games'')', pg_temp.v('kk')), '2');
SELECT pg_temp.expect('undo', 'owner', format('select undo_table_game(%s, 2)::text', pg_temp.v('kk')), '');
SELECT pg_temp.expect('only table 1 goes back', 'owner', pg_temp.line('kk'), '[1, 2, 5, 4][6, 3]');
SELECT pg_temp.expect('change who plays on table 2', 'owner', format('select set_table(%s, 6, 4, 2)::text', pg_temp.v('kk')), '');
SELECT pg_temp.expect('the other steps off', 'owner', pg_temp.line('kk'), '[1, 2, 6, 4][5, 3]');
SELECT pg_temp.expect('not from another table', 'owner', format('select set_table(%s, 1, 4, 2)::text', pg_temp.v('kk')), 'ERROR They are playing%');
SELECT pg_temp.expect('add a table', 'owner', pg_temp.setn('kk', 3), '');
SELECT pg_temp.expect('next two play', 'owner', pg_temp.line('kk'), '[1, 2, 6, 4, 5, 3][]');
SELECT pg_temp.expect('not enough for a fourth', 'owner', pg_temp.setn('kk', 4), 'ERROR Each table%');
SELECT pg_temp.expect('with no line the same two play again', 'owner', pg_temp.won('kk', 2, 5, 3, '10, 1'), '');
SELECT pg_temp.expect('same places', 'owner', pg_temp.line('kk'), '[1, 2, 6, 4, 5, 3][]');
SELECT pg_temp.expect('back to one', 'owner', pg_temp.setn('kk', 1), '');
SELECT pg_temp.expect('others are first in line', 'owner', pg_temp.line('kk'), '[1, 2][6, 4, 5, 3]');
SELECT pg_temp.expect('and their tables are free', 'owner', pg_temp.names('kk'), 'Card Table 1');
SELECT pg_temp.expect('a stranger cannot change tables', 'stranger', pg_temp.setn('kk', 2), 'ERROR Only the person%');
SELECT pg_temp.expect('undo after fewer tables', 'owner', format('select undo_table_game(%s, 2)::text', pg_temp.v('kk')), '');
SELECT pg_temp.expect('table 1 is not touched', 'owner', pg_temp.line('kk'), '[1, 2][6, 4, 5, 3]');

INSERT INTO v SELECT 'tt', pg_temp.run('owner', pg_temp.cards('tournament', 2, 5));
SELECT pg_temp.expect('a tournament gets its own tables', 'owner', pg_temp.names('tt'), 'Card Table 2,Card Table 3');
SELECT pg_temp.expect('more', 'owner', pg_temp.setn('tt', 3), '');
SELECT pg_temp.expect('fewer', 'owner', pg_temp.setn('tt', 1), '');
SELECT pg_temp.expect('one left, with a game on it', 'owner', format('select count(*) from games where event_id = %s and status = ''scheduled'' and equipment_id is not null', pg_temp.v('tt')), '1');
INSERT INTO v SELECT 'pool', pg_temp.run('owner', format('select start_event(gen_random_uuid(), %s, ''tournament'', ''22acd847-51b5-43f4-98c0-ebff66f23a51'', %L, p_option => ''single'')', pg_temp.v('bar2'), jsonb_build_array(pg_temp.g('n1', 1), pg_temp.g('n2', 2))));
SELECT pg_temp.expect('pool picks its tables', 'owner', pg_temp.setn('pool', 1), 'ERROR Pick the tables%');

-- Several tables, many games in any order: nobody is ever lost or in two places
DO $$
DECLARE e uuid; s jsonb; r text; slot int; w int; l int; n int; BEGIN
  FOREACH r IN ARRAY ARRAY['king_of_table', 'winners_out', 'round_robin', 'straight_rotation'] LOOP
    e := pg_temp.run('owner', pg_temp.cards('king_of_table', 3, 9))::uuid;
    UPDATE events SET state = state || jsonb_build_object('rotation', r) WHERE id = e;
    n := 0;
    FOR i IN 1 .. 60 LOOP
      SELECT state INTO s FROM events WHERE id = e;
      slot := floor(random() * jsonb_array_length(s -> 'table') / 2);
      w := s -> 'table' ->> (2 * slot + i % 2); l := s -> 'table' ->> (2 * slot + 1 - i % 2);
      IF i % 7 = 0 AND n > 0 THEN PERFORM pg_temp.run('owner', format('select undo_table_game(%L, %s)', e, n)); n := n - 1;
      ELSIF i % 11 = 0 THEN PERFORM pg_temp.run('owner', format('select set_card_tables(%L, %s)', e, 1 + i % 4));
      ELSE PERFORM pg_temp.run('owner', format('select record_table_game(%L, %s, %s, %s, 10, %s)', e, n + 1, w, l, i % 10)); n := n + 1;
      END IF;
      SELECT state INTO s FROM events WHERE id = e;
      IF (SELECT array_agg(x::int ORDER BY x::int) FROM jsonb_array_elements_text((s -> 'table') || (s -> 'queue')) x) IS DISTINCT FROM ARRAY[1, 2, 3, 4, 5, 6, 7, 8, 9]
        OR jsonb_array_length(s -> 'table') <> 2 * jsonb_array_length(s -> 'places')
        OR n <> (SELECT count(*) FROM games WHERE event_id = e AND status = 'completed') THEN
        RAISE EXCEPTION 'FAILED: % at step %: % after % games', r, i, s, n;
      END IF;
    END LOOP;
    PERFORM pg_temp.run('owner', format('select end_event(%L, true)', e));
  END LOOP;
END $$;
SELECT pg_temp.expect('internal steps are closed: ' || f, 'owner', 'select ' || f, 'ERROR permission denied%') FROM unnest(ARRAY['card_tables(null, 1)', 'table_slot(null, 1)']) f;
ROLLBACK;
\echo ALL PASSED
