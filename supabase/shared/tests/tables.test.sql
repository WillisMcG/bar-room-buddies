-- Tries to break table assignment and TV access. Rolls back.
\set QUIET 1
\pset tuples_only on
\pset format unaligned
BEGIN;
\ir helpers.psql

INSERT INTO v SELECT 'house', pg_temp.run('owner', $q$select create_place('Test House')$q$);
INSERT INTO v SELECT 'bar', pg_temp.run('rival', $q$select create_place('Test Bar')$q$);
SELECT pg_temp.run(k, format('select join_place(%L)', (SELECT code FROM place_codes WHERE place_id = (SELECT val::uuid FROM v WHERE v.k = 'house')))) IS NULL FROM unnest(ARRAY['manager', 'player', 'friend']) k \g /dev/null
SELECT pg_temp.run('owner', format('select set_place_role(%s, %s, ''manager'')', pg_temp.v('house'), pg_temp.p('manager'))) \g /dev/null
INSERT INTO place_guests (id, place_id, name) SELECT pg_temp.id('g' || n), (SELECT val::uuid FROM v WHERE k = 'house'), 'G' || n FROM generate_series(1, 20) n;

-- Tables
CREATE FUNCTION pg_temp.add(place text, name text) RETURNS text LANGUAGE sql AS $$ SELECT format('insert into place_equipment (place_id, name) values (%s, %L)', pg_temp.v(place), name) $$;
SELECT pg_temp.expect('owner adds a table', 'owner', pg_temp.add('house', 'T1'), '1 rows');
SELECT pg_temp.expect('manager adds a table', 'manager', pg_temp.add('house', 'T2'), '1 rows');
SELECT pg_temp.expect('the same name twice', 'owner', pg_temp.add('house', ' t1 '), 'ERROR duplicate%');
SELECT pg_temp.expect(w || ' cannot add a table', w, pg_temp.add('house', 'X'), 'ERROR new row violates%') FROM unnest(ARRAY['player', 'rival', 'stranger']) w;
SELECT pg_temp.expect('player cannot rename a table', 'player', 'update place_equipment set name = ''X''', '0 rows');
SELECT pg_temp.expect('player cannot delete a table', 'player', 'select delete_table(id)::text from place_equipment', 'ERROR Only owners%');
SELECT pg_temp.expect('a table cannot change venue', 'owner', format('update place_equipment set place_id = %s', pg_temp.v('bar')), 'ERROR permission denied%');
SELECT pg_temp.expect('rival adds one at the bar', 'rival', pg_temp.add('bar', 'Bar table'), '1 rows');
SELECT pg_temp.expect('members see their tables only', 'player', 'select string_agg(name, '','' order by position) from place_equipment', 'T1,T2');
SELECT pg_temp.expect('outsiders get no list', 'stranger', format('select place_tables(%s)::text', pg_temp.v('house')), '[]');
INSERT INTO v SELECT name, id FROM place_equipment;

CREATE FUNCTION pg_temp.tables(VARIADIC names text[]) RETURNS text LANGUAGE sql AS $$ SELECT quote_literal('{' || string_agg(v.val, ',') || '}') FROM unnest(names) n JOIN v ON v.k = n $$;
-- people: one per team, or for the round robin a team number after the colon
CREATE FUNCTION pg_temp.start(key text, kind text, people text[], tables text, opt text DEFAULT NULL, format text DEFAULT 'single', target int DEFAULT NULL) RETURNS text LANGUAGE sql AS $$
  SELECT format('select start_event(%s, %s, %L, ''22acd847-51b5-43f4-98c0-ebff66f23a51'', %L, ''singles'', %L, %L, %L, %L, %s)::text',
    pg_temp.v(key), pg_temp.v('house'), kind, jsonb_agg(CASE WHEN split_part(x, ':', 1) ~ '^g' THEN jsonb_build_object('guest_id', pg_temp.id(split_part(x, ':', 1)))
      ELSE jsonb_build_object('profile_id', (SELECT id FROM public.profiles WHERE auth_user_id = pg_temp.id(split_part(x, ':', 1)))) END
      || jsonb_build_object('team', coalesce(nullif(split_part(x, ':', 2), '')::int, n)) ORDER BY n), format, target, key, opt, tables)
  FROM unnest(people) WITH ORDINALITY u(x, n) $$;
INSERT INTO v SELECT k, gen_random_uuid() FROM unnest(ARRAY['cup', 'rr', 'open', 'open2', 'm1', 'm2', 'm3', 'bad', 'race', 'cup2', 'rr2']) k;
-- What is on each table now, as "T1 A-B"
CREATE FUNCTION pg_temp.board() RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(q.name || ' ' || (SELECT string_agg(player_name(ep), '-' ORDER BY gp.side) FROM game_players gp JOIN event_players ep ON ep.id = gp.event_player_id WHERE gp.game_id = g.id), ', ' ORDER BY q.position), 'empty')
  FROM games g JOIN place_equipment q ON q.id = g.equipment_id WHERE g.status = 'scheduled' $$;
CREATE FUNCTION pg_temp.board_is(label text, want text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN IF pg_temp.board() <> want THEN RAISE EXCEPTION 'FAILED: % (wanted %, got %)', label, want, pg_temp.board(); END IF; RETURN 'ok  ' || label; END $$;
CREATE FUNCTION pg_temp.game(a text, b text) RETURNS text LANGUAGE sql AS $$
  SELECT quote_literal(g.id) FROM games g WHERE g.status IN ('scheduled', 'completed') AND (SELECT string_agg(player_name(ep), '-' ORDER BY gp.side) FROM game_players gp JOIN event_players ep ON ep.id = gp.event_player_id WHERE gp.game_id = g.id) = a || '-' || b ORDER BY g.status DESC, g.completed_at DESC LIMIT 1 $$;
CREATE FUNCTION pg_temp.win(a text, b text, side int DEFAULT 1, n int DEFAULT 1) RETURNS text LANGUAGE sql AS $$ SELECT format('select record_rack(%s, %s, %s)::text', pg_temp.game(a, b), n, side) $$;
CREATE FUNCTION pg_temp.put(a text, b text, t text) RETURNS text LANGUAGE sql AS $$ SELECT format('select set_game_table(%s, %s)::text', pg_temp.game(a, b), pg_temp.v(t)) $$;
CREATE FUNCTION pg_temp.use(key text, tables text) RETURNS text LANGUAGE sql AS $$ SELECT format('select set_event_tables(%s, %s)::text', pg_temp.v(key), tables) $$;

SELECT pg_temp.expect('rival cannot delete the house''s table', 'rival', format('select delete_table(%s)::text', pg_temp.v('T1')), 'ERROR Only owners%');
SELECT pg_temp.expect('nobody deletes one directly', 'owner', 'delete from place_equipment', 'ERROR permission denied%');

-- Tournament: first in line gets the first free table
SELECT pg_temp.expect('another venue''s table is refused', 'owner', pg_temp.start('bad', 'match', '{g1,g2}', pg_temp.tables('Bar table')), 'ERROR The tables have changed%');
SELECT pg_temp.expect('and nothing is left behind', 'owner', format('select count(*) from events where id = %s', pg_temp.v('bad')), '0');
SELECT pg_temp.expect('tournament on two tables', 'owner', pg_temp.start('cup', 'tournament', '{g1,g2,g3,g4,g5,g6,g7,g8}', pg_temp.tables('T1', 'T2'), 'single'), '%-%');
SELECT pg_temp.board_is('two games go on', 'T1 G1-G8, T2 G4-G5');
SELECT pg_temp.expect('starting it again changes nothing', 'owner', pg_temp.start('cup', 'tournament', '{g1,g2,g3,g4,g5,g6,g7,g8}', '''{}''', 'single'), '%-%');
SELECT pg_temp.board_is('still the same two', 'T1 G1-G8, T2 G4-G5');
SELECT pg_temp.expect('T2 finishes first', 'owner', pg_temp.win('G4', 'G5'), '');
SELECT pg_temp.board_is('next game goes on T2', 'T1 G1-G8, T2 G2-G7');
SELECT pg_temp.expect('undo it', 'owner', format('select undo_rack(%s, 1)::text', pg_temp.game('G4', 'G5')), '');
SELECT pg_temp.board_is('it gets its table back', 'T1 G1-G8, T2 G4-G5');
SELECT pg_temp.expect('T2 again', 'owner', pg_temp.win('G4', 'G5'), '');
SELECT pg_temp.expect('T1 finishes', 'owner', pg_temp.win('G1', 'G8'), '');
SELECT pg_temp.board_is('a first round game goes before the semi-final', 'T1 G3-G6, T2 G2-G7');
SELECT pg_temp.expect('the semi-final is next in line', 'player', format('select g ->> ''turn'' from jsonb_array_elements(event_detail(%s) -> ''games'') g where g #>> ''{sides,0,name}'' = ''G1'' and g ->> ''round'' = ''2''', pg_temp.v('cup')), '1');
SELECT pg_temp.expect('and members see tables on games', 'player', format('select count(*) from jsonb_array_elements(event_detail(%s) -> ''games'') g where g ->> ''table_id'' is not null', pg_temp.v('cup')), '2');

-- Moving games by hand
SELECT pg_temp.expect('player cannot move a game', 'player', pg_temp.put('G1', 'G4', 'T1'), 'ERROR Only the person%');
SELECT pg_temp.expect('manager puts the semi-final on T1', 'manager', pg_temp.put('G1', 'G4', 'T1'), '');
SELECT pg_temp.board_is('the other game waits', 'T1 G1-G4, T2 G2-G7');
SELECT pg_temp.expect('swap the two tables', 'manager', pg_temp.put('G1', 'G4', 'T2'), '');
SELECT pg_temp.board_is('swapped', 'T1 G2-G7, T2 G1-G4');
SELECT pg_temp.expect('not on a table it does not use', 'manager', pg_temp.put('G1', 'G4', 'Bar table'), 'ERROR This event does not use%');
SELECT pg_temp.expect('a finished game cannot go on', 'manager', pg_temp.put('G4', 'G5', 'T1'), 'ERROR This game cannot%');

-- Changing an event's tables
SELECT pg_temp.expect('player cannot change tables', 'player', pg_temp.use('cup', pg_temp.tables('T1')), 'ERROR Only the person%');
SELECT pg_temp.expect('take T1 away', 'manager', pg_temp.use('cup', pg_temp.tables('T2')), '');
SELECT pg_temp.board_is('only T2 is used', 'T2 G1-G4');
SELECT pg_temp.expect('T1 comes back', 'manager', pg_temp.use('cup', pg_temp.tables('T1', 'T2')), '');
SELECT pg_temp.board_is('and is filled', 'T1 G2-G7, T2 G1-G4');
SELECT pg_temp.expect('T1 is deleted', 'owner', 'select delete_table(id)::text from place_equipment where name = ''T1''', '');
SELECT pg_temp.board_is('its game waits', 'T2 G1-G4');
SELECT pg_temp.expect('T1 is added again', 'owner', pg_temp.add('house', 'T1'), '1 rows');
UPDATE v SET val = (SELECT id FROM place_equipment WHERE name = 'T1') WHERE k = 'T1';
SELECT pg_temp.board_is('a new table is not used until picked', 'T2 G1-G4');

-- Sharing tables with another event
SELECT pg_temp.expect('a match wants T1 or T2', 'player', pg_temp.start('m1', 'match', '{player,friend}', pg_temp.tables('T1', 'T2')), '%-%');
SELECT pg_temp.board_is('it gets the free one', 'T2 G1-G4, T1 Player-Friend');
SELECT pg_temp.expect('a second match waits', 'player', pg_temp.start('m2', 'match', '{g10,g11}', pg_temp.tables('T2')), '%-%');
SELECT pg_temp.board_is('nothing moves', 'T2 G1-G4, T1 Player-Friend');
SELECT pg_temp.expect('player cannot push out the tournament', 'player', pg_temp.put('G10', 'G11', 'T2'), 'ERROR That table is in use by another%');
SELECT pg_temp.expect('T2 finishes', 'manager', pg_temp.win('G1', 'G4'), '');
SELECT pg_temp.board_is('events take turns', 'T2 G10-G11, T1 Player-Friend');
SELECT pg_temp.expect('the match is stopped', 'player', format('select end_event(%s, true)::text', pg_temp.v('m2')), '');
SELECT pg_temp.board_is('its table goes to the next', 'T2 G2-G7, T1 Player-Friend');
SELECT pg_temp.expect('discard the tournament', 'owner', format('select end_event(%s, true)::text', pg_temp.v('cup')), '');
SELECT pg_temp.expect('finish the match', 'player', pg_temp.win('Player', 'Friend'), '');
SELECT pg_temp.board_is('all tables are free', 'empty');
SELECT pg_temp.expect('over is over', 'owner', pg_temp.use('m1', pg_temp.tables('T1')), 'ERROR This event is over%');

-- Round robin: nobody is on two tables at once
SELECT pg_temp.expect('2 v 2 on two tables', 'owner', pg_temp.start('rr', 'team_round_robin', '{g1:1,g2:1,g3:2,g4:2}', pg_temp.tables('T1', 'T2')), '%-%');
SELECT pg_temp.board_is('round one', 'T2 G1-G3, T1 G2-G4');
SELECT pg_temp.expect('one finishes', 'owner', format('select record_game_result(%s, 1, 3)::text', pg_temp.game('G1', 'G3')), '');
SELECT pg_temp.board_is('everyone left is busy, so T2 waits', 'T1 G2-G4');
SELECT pg_temp.expect('cannot force it', 'owner', pg_temp.put('G1', 'G4', 'T2'), 'ERROR Someone in that game%');
SELECT pg_temp.expect('the other finishes', 'owner', format('select record_game_result(%s, 2, 9.5)::text', pg_temp.game('G2', 'G4')), '');
SELECT pg_temp.board_is('round two', 'T2 G1-G4, T1 G2-G3');
SELECT pg_temp.expect('each player''s points are shown', 'player', format($q$select string_agg(p ->> 'name' || ' ' || (p ->> 'points'), ',') from jsonb_array_elements(event_detail(%s) -> 'entries') e, jsonb_array_elements(e -> 'players') p$q$, pg_temp.v('rr')), 'G1 10.0,G2 9.5,G3 3.0,G4 10.0');
SELECT pg_temp.expect('G1 also starts a match', 'owner', pg_temp.start('m3', 'match', '{g1,g12}', pg_temp.tables('T2')), '%-%');
SELECT pg_temp.expect('a result comes in without its table', 'owner', format('select record_game_result(%s, 1, 0)::text', pg_temp.game('G2', 'G3')), '');
SELECT pg_temp.board_is('G1 stays on one table', 'T2 G1-G4');
SELECT pg_temp.expect('the last game', 'owner', format('select record_game_result(%s, 1, 7)::text', pg_temp.game('G1', 'G4')), '');
SELECT pg_temp.board_is('now the match goes on', 'T2 G1-G12');
SELECT pg_temp.expect('end it', 'owner', format('select end_event(%s, true)::text', pg_temp.v('m3')), '');

-- A tie goes to a playoff, which needs a table too
SELECT pg_temp.expect('1 v 1 round robin', 'owner', pg_temp.start('rr2', 'team_round_robin', '{g1:1,g2:1,g3:2,g4:2}', pg_temp.tables('T2')), '%-%');
SELECT pg_temp.run('owner', format('select record_game_result(%s, %s, 0)', pg_temp.game(a, b), w)) FROM (VALUES ('G1', 'G3', 1), ('G2', 'G4', 2), ('G1', 'G4', 1), ('G2', 'G3', 2)) q(a, b, w) \g /dev/null
SELECT CASE WHEN pg_temp.board() LIKE 'T2 G1-G_' THEN 'ok  the playoff gets a table' ELSE 'FAILED playoff ' || pg_temp.board() END;
SELECT pg_temp.expect('end it', 'owner', format('select end_event(%s, true)::text', pg_temp.v('rr2')), '');

-- Open table keeps its table
SELECT pg_temp.expect('one table only', 'player', pg_temp.start('bad', 'open_table', '{g1,g2,g3}', pg_temp.tables('T1', 'T2'), 'king_of_table'), 'ERROR An open table uses one%');
SELECT pg_temp.expect('open table on T1', 'player', pg_temp.start('open', 'open_table', '{g1,g2,g3}', pg_temp.tables('T1'), 'king_of_table'), '%-%');
SELECT pg_temp.expect('a second one there is refused', 'player', pg_temp.start('open2', 'open_table', '{g4,g5}', pg_temp.tables('T1'), 'king_of_table'), 'ERROR That table is in use%');
SELECT pg_temp.expect('it shows as in use', 'player', format('select string_agg(t ->> ''name'' || (t ->> ''in_use''), '','' order by t ->> ''name'') from jsonb_array_elements(place_tables(%s)) t', pg_temp.v('house')), 'T1true,T2false');
SELECT pg_temp.expect('a race wants both', 'owner', pg_temp.start('race', 'match', '{g8,g9}', pg_temp.tables('T1', 'T2'), NULL, 'race_to', 3), '%-%');
SELECT pg_temp.board_is('and gets the other', 'T2 G8-G9');
SELECT pg_temp.expect('nobody can put it on the open table', 'owner', pg_temp.put('G8', 'G9', 'T1'), 'ERROR That table is in use%');
SELECT pg_temp.expect('a rack does not lose the table', 'owner', pg_temp.win('G8', 'G9'), '');
SELECT pg_temp.board_is('still on', 'T2 G8-G9');
SELECT pg_temp.expect('the open table ends', 'player', format('select end_event(%s)::text', pg_temp.v('open')), '');
INSERT INTO v VALUES ('m4', gen_random_uuid());
SELECT pg_temp.expect('a match takes T1', 'player', pg_temp.start('m4', 'match', '{g15,g17}', pg_temp.tables('T1')), '%-%');
SELECT pg_temp.board_is('T1 is taken', 'T2 G8-G9, T1 G15-G17');
SELECT pg_temp.expect('the open table resumes', 'player', format('select resume_event(%s)::text', pg_temp.v('open')), '');
SELECT pg_temp.board_is('without pushing the match out', 'T2 G8-G9, T1 G15-G17');
SELECT pg_temp.expect('so it has no table', 'player', format('select event_detail(%s) ->> ''tables''', pg_temp.v('open')), '[]');

-- TVs
INSERT INTO v VALUES ('hash', encode(sha256('the tv secret'), 'hex'));
CREATE FUNCTION pg_temp.tv(path text) RETURNS text LANGUAGE sql AS $$ SELECT format('select tv_screen(''the tv secret'') #>> %L', path) $$;
CREATE FUNCTION pg_temp.connect(place text) RETURNS text LANGUAGE sql AS $$ SELECT format('select connect_tv(%s, %s, ''Bar TV'')::text', pg_temp.v('hash'), pg_temp.v(place)) $$;
SELECT pg_temp.expect('a new TV sees nothing', 'anon', pg_temp.tv('{}'), '<null>');
SELECT pg_temp.expect(w || ' cannot connect a TV', w, pg_temp.connect('house'), 'ERROR Only owners%') FROM unnest(ARRAY['player', 'rival', 'stranger']) w;
SELECT pg_temp.expect('signed out cannot connect a TV', 'anon', pg_temp.connect('house'), 'ERROR permission denied%');
SELECT pg_temp.expect('manager connects it', 'manager', pg_temp.connect('house'), '');
SELECT pg_temp.expect('twice is harmless', 'manager', pg_temp.connect('house'), '');
SELECT pg_temp.expect('another venue cannot take it', 'rival', pg_temp.connect('bar'), 'ERROR This TV is connected%');
SELECT pg_temp.expect('it shows the venue', 'anon', pg_temp.tv('{venue,name}'), 'Test House');
SELECT pg_temp.expect('and what is on', 'anon', format('select jsonb_array_length(tv_screen(''the tv secret'') -> ''events'')'), '4');
SELECT pg_temp.expect('it may not score', 'anon', format('select bool_or((e ->> ''can_score'')::boolean or (e ->> ''can_manage'')::boolean)::text from jsonb_array_elements(tv_screen(''the tv secret'') -> ''events'') e'), 'false');
SELECT pg_temp.expect('the hash is not a password', 'anon', format('select tv_screen(%s)::text', pg_temp.v('hash')), '<null>');
SELECT pg_temp.expect('a TV cannot read events another way', 'anon', format('select event_view(%s)::text', pg_temp.v('open')), 'ERROR permission denied%');
SELECT pg_temp.expect('nor can a member skip the check', 'rival', format('select event_view(%s)::text', pg_temp.v('open')), 'ERROR permission denied%');
SELECT pg_temp.expect('nor start events the old way', 'player', format('select create_event(%s, %s, ''match'', null, ''[]'')::text', pg_temp.v('bad'), pg_temp.v('house')), 'ERROR permission denied%');
SELECT pg_temp.expect('managers see TVs', 'manager', 'select string_agg(name, '','') from place_tvs', 'Bar TV');
SELECT pg_temp.expect('players do not', 'player', 'select count(*) from place_tvs', '0');
SELECT pg_temp.expect('nobody reads the hash', 'manager', 'select token_hash from place_tvs', 'ERROR permission denied%');
SELECT pg_temp.expect('player cannot pin', 'player', 'update place_tvs set pinned = ''tables''', '0 rows');
SELECT pg_temp.expect('manager pins', 'manager', 'update place_tvs set pinned = ''tables''', '1 rows');
SELECT pg_temp.expect('the TV hears about it', 'anon', pg_temp.tv('{pinned}'), 'tables');
SELECT pg_temp.expect('rival cannot disconnect it', 'rival', 'delete from place_tvs', '0 rows');
SELECT pg_temp.expect('manager disconnects it', 'manager', 'delete from place_tvs', '1 rows');
SELECT pg_temp.expect('and it goes dark', 'anon', pg_temp.tv('{}'), '<null>');
\echo ALL PASSED
ROLLBACK;
