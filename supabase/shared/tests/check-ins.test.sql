-- Checking in, who can see it, and when it ends. Stops at the first failure; rolls back.
\set QUIET 1
\pset tuples_only on
\pset format unaligned
BEGIN;

\ir helpers.psql

INSERT INTO v SELECT 'house', pg_temp.run('owner', $q$select create_place('Test House')$q$);
INSERT INTO v SELECT 'bar', pg_temp.run('rival', $q$select create_place('Test Bar', 'business')$q$);
INSERT INTO v SELECT 'code', code FROM place_codes WHERE place_id = (SELECT val::uuid FROM v WHERE k = 'house');
INSERT INTO v SELECT 'barcode', code FROM place_codes WHERE place_id = (SELECT val::uuid FROM v WHERE k = 'bar');
SELECT pg_temp.expect(k || ' joins', k, format('select join_place(%s)::text', pg_temp.v('code')), '%-%') FROM unnest(ARRAY['manager', 'player', 'friend']) k;
SELECT pg_temp.run('stranger', 'select ensure_profile()');
SELECT pg_temp.expect('owner makes a manager', 'owner', format('select set_place_role(%s, %s, ''manager'')::text', pg_temp.v('house'), pg_temp.p('manager')), '');
CREATE FUNCTION pg_temp.here(place text) RETURNS text LANGUAGE sql AS $$
  SELECT format('select coalesce(string_agg(r.name, '','' order by r.name), ''nobody'') from check_ins c join place_roster(%s) r using (profile_id) where c.place_id = %1$s', pg_temp.v(place)) $$;
CREATE FUNCTION pg_temp.age(gap interval) RETURNS void LANGUAGE sql AS $$ UPDATE check_ins SET expires_at = now() + gap $$;

-- Before signing in
SELECT pg_temp.expect('a scanned code shows the name and look only', 'anon', format('select place_for_code(%s)::text', pg_temp.v('code')), '{"name": "Test House", "logo_url": null, "accent_color": null}');
SELECT pg_temp.expect('works in lower case', 'anon', format('select place_for_code(lower(%s)) ->> ''name''', pg_temp.v('code')), 'Test House');
SELECT pg_temp.expect('a wrong code shows nothing', 'anon', $q$select place_for_code('AAAAAAAAAA')::text$q$, '<null>');
SELECT pg_temp.expect('a pattern is not a code', 'anon', $q$select place_for_code('%')::text$q$, '<null>');
SELECT pg_temp.expect('signed out cannot check in', 'anon', format('select check_in(%s)', pg_temp.v('house')), 'ERROR permission denied%');
SELECT pg_temp.expect('signed out cannot check out', 'anon', format('select check_out(%s)', pg_temp.v('house')), 'ERROR permission denied%');
SELECT pg_temp.expect('signed out cannot see who is here', 'anon', 'select count(*) from check_ins', 'ERROR permission denied%');

-- Checking in
SELECT pg_temp.expect('joining alone does not check in', 'owner', pg_temp.here('house'), 'nobody');
SELECT pg_temp.expect('player checks in', 'player', format('select check_in(%s)::text', pg_temp.v('house')), '');
SELECT pg_temp.expect('twice is harmless', 'player', format('select check_in(%s)::text', pg_temp.v('house')), '');
SELECT pg_temp.expect('friend checks in', 'friend', format('select check_in(%s)::text', pg_temp.v('house')), '');
SELECT pg_temp.expect('members see who is here', 'owner', pg_temp.here('house'), 'Friend,Player');
SELECT pg_temp.expect(w || ' cannot see who is here', w, 'select count(*) from check_ins', '0') FROM unnest(ARRAY['rival', 'stranger']) w;
SELECT pg_temp.expect(w || ' cannot check in without joining', w, format('select check_in(%s)', pg_temp.v('house')), 'ERROR You are not a member%') FROM unnest(ARRAY['rival', 'stranger']) w;
SELECT pg_temp.expect('nobody can write one directly', 'player', format('insert into check_ins (profile_id, place_id) values (%s, %s)', pg_temp.p('owner'), pg_temp.v('house')), 'ERROR permission denied%');
SELECT pg_temp.expect('nobody can make one last', 'player', 'update check_ins set expires_at = ''2099-01-01''', 'ERROR permission denied%');
SELECT pg_temp.expect('nobody can delete another', 'player', 'delete from check_ins', 'ERROR permission denied%');

-- One venue at a time
SELECT pg_temp.expect('player also joins the bar', 'player', format('select join_place(%s)::text', pg_temp.v('barcode')), '%-%');
SELECT pg_temp.expect('player checks in there', 'player', format('select check_in(%s)::text', pg_temp.v('bar')), '');
SELECT pg_temp.expect('so has left the house', 'owner', pg_temp.here('house'), 'Friend');
SELECT pg_temp.expect('and is at the bar', 'rival', pg_temp.here('bar'), 'Player');
SELECT pg_temp.expect('checking out of the house changes nothing', 'player', format('select check_out(%s)::text', pg_temp.v('house')), '<null>');
SELECT pg_temp.expect('still at the bar', 'rival', pg_temp.here('bar'), 'Player');
SELECT pg_temp.expect('player checks out', 'player', format('select check_out(%s)::text', pg_temp.v('bar')), '<null>');
SELECT pg_temp.expect('nobody at the bar', 'rival', pg_temp.here('bar'), 'nobody');

-- When it ends
SELECT pg_temp.run('player', format('select check_in(%s)', pg_temp.v('house')));
SELECT pg_temp.expect('lasts 6 hours', 'player', format('select bool_and(expires_at = now() + interval ''6 hours'') from check_ins where place_id = %s', pg_temp.v('house')), 't%');
SELECT pg_temp.age('1 minute');
INSERT INTO v VALUES ('match', gen_random_uuid());
SELECT pg_temp.expect('player starts a match with the owner', 'player', format('select start_event(%s, %s, ''match'', ''22acd847-51b5-43f4-98c0-ebff66f23a51'', %L::jsonb)::text', pg_temp.v('match'), pg_temp.v('house'),
  json_build_array(json_build_object('team', 1, 'profile_id', (SELECT id FROM profiles WHERE auth_user_id = pg_temp.id('player'))), json_build_object('team', 2, 'profile_id', (SELECT id FROM profiles WHERE auth_user_id = pg_temp.id('owner'))))), '%-%');
CREATE FUNCTION pg_temp.left_at_house() RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(p.name || ' ' || extract(epoch FROM c.expires_at - now())::int / 60, ',' ORDER BY p.name) FROM check_ins c JOIN profiles p ON p.id = c.profile_id $$;
CREATE FUNCTION pg_temp.same(label text, got text, want text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAILED: % (wanted %, got %)', label, want, got; END IF; RETURN 'ok  ' || label; END $$;
SELECT pg_temp.same('being picked extends only the picked, and checks nobody in', pg_temp.left_at_house(), 'Friend 1,Player 360');
SELECT pg_temp.age('1 minute');
SELECT pg_temp.expect('the match is won', 'player', format('select record_rack((select id from games where event_id = %s), 1, 2)::text', pg_temp.v('match')), '');
SELECT pg_temp.same('finishing a game extends its players', pg_temp.left_at_house(), 'Friend 1,Player 360');
SELECT pg_temp.age('-1 minute');
SELECT pg_temp.expect('an ended check-in is not shown', 'owner', pg_temp.here('house'), 'nobody');
SELECT pg_temp.expect('undo still works after it ended', 'player', format('select undo_rack((select id from games where event_id = %s), 1)::text', pg_temp.v('match')), '');
SELECT pg_temp.expect('and scoring again', 'player', format('select record_rack((select id from games where event_id = %s), 1, 1)::text', pg_temp.v('match')), '');
SELECT pg_temp.same('playing does not bring back an ended one', pg_temp.left_at_house(), 'Friend -1,Player -1');
SELECT pg_temp.expect(k || ' checks in again', k, format('select check_in(%s)::text', pg_temp.v('house')), '') FROM unnest(ARRAY['manager', 'player', 'friend']) k;
SELECT pg_temp.expect('player leaves the venue', 'player', format('select remove_place_member(%s, %s)::text', pg_temp.v('house'), pg_temp.p('player')), '');
SELECT pg_temp.expect('manager removes the friend', 'manager', format('select remove_place_member(%s, %s)::text', pg_temp.v('house'), pg_temp.p('friend')), '');
SELECT pg_temp.expect('neither is here any more', 'owner', 'select count(*) from check_ins', '1');
SELECT pg_temp.expect('a removed person cannot check in', 'friend', format('select check_in(%s)', pg_temp.v('house')), 'ERROR You are not a member%');
SELECT pg_temp.expect('a role change keeps the check-in', 'owner', format('select set_place_role(%s, %s, ''player'')::text', pg_temp.v('house'), pg_temp.p('manager')), '');
SELECT pg_temp.expect('manager still here', 'owner', pg_temp.here('house'), 'Manager');

-- Reset and closed
SELECT pg_temp.expect('owner resets the code', 'owner', format('select reset_place_code(%s)', pg_temp.v('house')), '%');
SELECT pg_temp.expect('the printed code stops working', 'anon', format('select place_for_code(%s)::text', pg_temp.v('code')), '<null>');
SELECT pg_temp.expect('owner closes the house', 'owner', format('select close_place(%s)::text', pg_temp.v('house')), '');
SELECT pg_temp.expect('no check-in when closed', 'owner', format('select check_in(%s)', pg_temp.v('house')), 'ERROR This venue is closed%');
SELECT pg_temp.same('a closed venue''s code shows nothing', (SELECT place_for_code(code)::text FROM place_codes WHERE place_id = (SELECT val::uuid FROM v WHERE k = 'house')), NULL);
SELECT 'ALL PASSED';
ROLLBACK;
