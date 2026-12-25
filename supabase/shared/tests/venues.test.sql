-- Tries to break every venue rule. Stops at the first failure; rolls back.
\set QUIET 1
\pset tuples_only on
\pset format unaligned
BEGIN;

CREATE FUNCTION pg_temp.id(k text) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5('venue-test-' || k)::uuid $$;
INSERT INTO auth.users (id, email, raw_user_meta_data)
SELECT pg_temp.id(k), k || '@example.test', jsonb_build_object('full_name', initcap(k))
FROM unnest(ARRAY['owner', 'manager', 'player', 'friend', 'rival', 'stranger']) k;

CREATE FUNCTION pg_temp.login(k text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', pg_temp.id(k)::text, true),
         set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', pg_temp.id(k))::text, true)
$$;
-- Runs q as a signed-in person ('anon' = signed out); returns its value, or the error.
CREATE FUNCTION pg_temp.run(who text, q text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE r text; n int;
BEGIN
  IF who = 'anon' THEN
    PERFORM set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '{"role":"anon"}', true);
    SET LOCAL ROLE anon;
  ELSE
    PERFORM pg_temp.login(who);
    SET LOCAL ROLE authenticated;
  END IF;
  BEGIN
    IF q ~* '^\s*select' THEN EXECUTE q INTO r;
    ELSE EXECUTE q; GET DIAGNOSTICS n = ROW_COUNT; r := n || ' rows'; END IF;
  EXCEPTION WHEN OTHERS THEN r := 'ERROR ' || sqlerrm;
  END;
  RESET ROLE;
  RETURN r;
END $$;
CREATE FUNCTION pg_temp.expect(label text, who text, q text, want text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE got text := pg_temp.run(who, q);
BEGIN
  IF coalesce(got, '<null>') NOT LIKE want THEN
    RAISE EXCEPTION 'FAILED: % (wanted %, got %)', label, want, coalesce(got, '<null>');
  END IF;
  RETURN 'ok  ' || label;
END $$;
CREATE TEMP TABLE v (k text PRIMARY KEY, val text);
CREATE FUNCTION pg_temp.v(key text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT quote_literal(val) FROM v WHERE k = key $$;
CREATE FUNCTION pg_temp.p(key text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT quote_literal(id) FROM public.profiles WHERE auth_user_id = pg_temp.id(key) $$;

-- Two venues: "house" (owner, manager, player, friend) and "bar" (rival).
INSERT INTO v SELECT 'house', pg_temp.run('owner', $q$select create_place('Test House')$q$);
INSERT INTO v SELECT 'bar', pg_temp.run('rival', $q$select create_place('Test Bar', 'business')$q$);
INSERT INTO v SELECT 'code', code FROM place_codes WHERE place_id = (SELECT val::uuid FROM v WHERE k = 'house');
SELECT pg_temp.expect(k || ' joins with the code', k, format('select join_place(%s)::text', pg_temp.v('code')), (SELECT val FROM v WHERE v.k = 'house')) FROM unnest(ARRAY['manager', 'player', 'friend']) k;
SELECT pg_temp.expect('code works in lower case, and joining twice is harmless', 'player', format('select join_place(lower(%s))::text', pg_temp.v('code')), (SELECT val FROM v WHERE k = 'house'));
SELECT pg_temp.expect('profile name comes from the sign-in', 'player', 'select name from profiles where auth_user_id = auth.uid()', 'Player');
SELECT pg_temp.expect('owner makes a manager', 'owner', format('select set_place_role(%s, %s, ''manager'')::text', pg_temp.v('house'), pg_temp.p('manager')), '');
SELECT pg_temp.run('stranger', 'select ensure_profile()');
SELECT pg_temp.expect('player adds a guest', 'player', format('insert into place_guests (place_id, name) values (%s, ''Dave'')', pg_temp.v('house')), '1 rows');
INSERT INTO v SELECT 'guest', id::text FROM place_guests WHERE name = 'Dave';

-- Signed out: nothing at all
SELECT pg_temp.expect('signed out cannot read ' || t, 'anon', 'select count(*) from ' || t, 'ERROR permission denied%') FROM unnest(ARRAY['places', 'place_members', 'place_codes', 'place_guests']) t;
SELECT pg_temp.expect('signed out cannot join', 'anon', format('select join_place(%s)', pg_temp.v('code')), 'ERROR permission denied%');
SELECT pg_temp.expect('signed out cannot create', 'anon', $q$select create_place('X')$q$, 'ERROR permission denied%');

-- Another venue's owner, and someone with no venue
SELECT pg_temp.expect(w || ' cannot see the house: ' || t, w, format('select count(*) from %s where %s = %s', t, CASE t WHEN 'places' THEN 'id' ELSE 'place_id' END, pg_temp.v('house')), '0')
FROM unnest(ARRAY['rival', 'stranger']) w, unnest(ARRAY['places', 'place_members', 'place_codes', 'place_guests']) t;
SELECT pg_temp.expect('rival gets an empty roster', 'rival', format('select count(*) from place_roster(%s)', pg_temp.v('house')), '0');
SELECT pg_temp.expect('rival cannot rename the house', 'rival', format('update places set name = ''Mine'' where id = %s', pg_temp.v('house')), '0 rows');
SELECT pg_temp.expect('rival cannot add a guest there', 'rival', format('insert into place_guests (place_id, name) values (%s, ''X'')', pg_temp.v('house')), 'ERROR%row-level security%');
SELECT pg_temp.expect('rival cannot rename a guest there', 'rival', format('update place_guests set name = ''X'' where id = %s', pg_temp.v('guest')), '0 rows');
SELECT pg_temp.expect('rival cannot delete a guest there', 'rival', format('delete from place_guests where id = %s', pg_temp.v('guest')), '0 rows');
SELECT pg_temp.expect('rival cannot link a guest there', 'rival', format('select link_place_guest(%s, %s)', pg_temp.v('guest'), pg_temp.p('rival')), 'ERROR Only owners%');
SELECT pg_temp.expect('rival cannot reset the code', 'rival', format('select reset_place_code(%s)', pg_temp.v('house')), 'ERROR Only owners%');
SELECT pg_temp.expect('rival cannot change roles there', 'rival', format('select set_place_role(%s, %s, ''owner'')', pg_temp.v('house'), pg_temp.p('rival')), 'ERROR Only owners%');
SELECT pg_temp.expect('rival cannot remove people there', 'rival', format('select remove_place_member(%s, %s)', pg_temp.v('house'), pg_temp.p('player')), 'ERROR You cannot%');
SELECT pg_temp.expect('rival cannot close the house', 'rival', format('select close_place(%s)', pg_temp.v('house')), 'ERROR Only owners%');
SELECT pg_temp.expect('stranger cannot probe a removal', 'stranger', format('select remove_place_member(%s, %s)', pg_temp.v('house'), pg_temp.p('stranger')), 'ERROR You cannot%');
SELECT pg_temp.expect('a wrong code fails', 'stranger', $q$select join_place('AAAAAAAAAA')$q$, 'ERROR That code%');

-- Player limits
SELECT pg_temp.expect('player sees the roster', 'player', format('select string_agg(name || '':'' || role, '','' order by name) from place_roster(%s)', pg_temp.v('house')), 'Friend:player,Manager:manager,Owner:owner,Player:player');
SELECT pg_temp.expect('player cannot read other profiles or emails', 'player', 'select count(*) from profiles where auth_user_id <> auth.uid()', '0');
SELECT pg_temp.expect('player cannot see the code', 'player', 'select count(*) from place_codes', '0');
SELECT pg_temp.expect('player cannot edit own role directly', 'player', 'update place_members set role = ''owner''', 'ERROR permission denied%');
SELECT pg_temp.expect('player cannot insert a membership', 'player', format('insert into place_members (place_id, profile_id) values (%s, %s)', pg_temp.v('bar'), pg_temp.p('player')), 'ERROR permission denied%');
SELECT pg_temp.expect('player cannot promote self', 'player', format('select set_place_role(%s, %s, ''owner'')', pg_temp.v('house'), pg_temp.p('player')), 'ERROR Only owners%');
SELECT pg_temp.expect('player cannot remove others', 'player', format('select remove_place_member(%s, %s)', pg_temp.v('house'), pg_temp.p('friend')), 'ERROR You cannot%');
SELECT pg_temp.expect('player cannot rename the venue', 'player', 'update places set name = ''X''', '0 rows');
SELECT pg_temp.expect('player cannot rename guests', 'player', 'update place_guests set name = ''X''', '0 rows');
SELECT pg_temp.expect('player cannot fake who added a guest', 'player', format('insert into place_guests (place_id, name, added_by) values (%s, ''X'', %s)', pg_temp.v('house'), pg_temp.p('owner')), 'ERROR permission denied%');
SELECT pg_temp.expect('player cannot claim a guest', 'player', format('select link_place_guest(%s, %s)', pg_temp.v('guest'), pg_temp.p('player')), 'ERROR Only owners%');

-- Manager limits
SELECT pg_temp.expect('manager sees the code', 'manager', 'select code from place_codes', (SELECT val FROM v WHERE k = 'code'));
SELECT pg_temp.expect('manager cannot change roles', 'manager', format('select set_place_role(%s, %s, ''owner'')', pg_temp.v('house'), pg_temp.p('manager')), 'ERROR Only owners%');
SELECT pg_temp.expect('manager cannot remove the owner', 'manager', format('select remove_place_member(%s, %s)', pg_temp.v('house'), pg_temp.p('owner')), 'ERROR You cannot%');
SELECT pg_temp.expect('manager cannot change privacy', 'manager', 'update places set leaderboard_visibility = ''public''', '0 rows');
SELECT pg_temp.expect('manager cannot close the venue', 'manager', format('select close_place(%s)', pg_temp.v('house')), 'ERROR Only owners%');
SELECT pg_temp.expect('manager links a guest', 'manager', format('select link_place_guest(%s, %s)::text', pg_temp.v('guest'), pg_temp.p('player')), '');
SELECT pg_temp.expect('guest links only to members', 'manager', format('select link_place_guest(%s, %s)', pg_temp.v('guest'), pg_temp.p('rival')), 'ERROR That person%');

-- Owner limits
SELECT pg_temp.expect('owner changes privacy', 'owner', 'update places set leaderboard_visibility = ''public''', '1 rows');
SELECT pg_temp.expect('owner cannot switch venue type', 'owner', 'update places set kind = ''business''', 'ERROR permission denied%');
SELECT pg_temp.expect('last owner cannot step down', 'owner', format('select set_place_role(%s, %s, ''player'')', pg_temp.v('house'), pg_temp.p('owner')), 'ERROR A venue needs%');
SELECT pg_temp.expect('last owner cannot leave', 'owner', format('select remove_place_member(%s, %s)', pg_temp.v('house'), pg_temp.p('owner')), 'ERROR A venue needs%');
SELECT pg_temp.expect('made-up roles are refused', 'owner', format('select set_place_role(%s, %s, ''boss'')', pg_temp.v('house'), pg_temp.p('player')), 'ERROR%check constraint%');

-- Removal, coming back, and code reset
SELECT pg_temp.expect('manager removes a player', 'manager', format('select remove_place_member(%s, %s)::text', pg_temp.v('house'), pg_temp.p('friend')), '');
SELECT pg_temp.expect('removed person sees nothing', 'friend', 'select (select count(*) from places) + (select count(*) from place_guests)', '0');
SELECT pg_temp.expect('removed person cannot rejoin', 'friend', format('select join_place(%s)', pg_temp.v('code')), 'ERROR Ask a manager%');
SELECT pg_temp.expect('players do not see who was removed', 'player', format('select count(*) from place_roster(%s)', pg_temp.v('house')), '3');
SELECT pg_temp.expect('manager resets the code', 'manager', format('select length(reset_place_code(%s))', pg_temp.v('house')), '10');
SELECT pg_temp.expect('old code stops working', 'stranger', format('select join_place(%s)', pg_temp.v('code')), 'ERROR That code%');
UPDATE v SET val = (SELECT code FROM place_codes WHERE place_id = (SELECT val::uuid FROM v WHERE k = 'house')) WHERE k = 'code';
SELECT pg_temp.expect('removed person cannot use the new code either', 'friend', format('select join_place(%s)', pg_temp.v('code')), 'ERROR Ask a manager%');
SELECT pg_temp.expect('removed person cannot let self back in', 'friend', format('select allow_place_member(%s, %s)', pg_temp.v('house'), pg_temp.p('friend')), 'ERROR Only owners%');
SELECT pg_temp.expect('manager allows them back', 'manager', format('select allow_place_member(%s, %s)::text', pg_temp.v('house'), pg_temp.p('friend')), '');
SELECT pg_temp.expect('then the code works', 'friend', format('select join_place(%s)::text', pg_temp.v('code')), (SELECT val FROM v WHERE k = 'house'));
SELECT pg_temp.expect('manager leaves', 'manager', format('select remove_place_member(%s, %s)::text', pg_temp.v('house'), pg_temp.p('manager')), '');
SELECT pg_temp.run('manager', format('select join_place(%s)', pg_temp.v('code'))) IS NOT NULL \g /dev/null
SELECT pg_temp.expect('and rejoins as a player, not a manager', 'manager', format('select place_role(%s)', pg_temp.v('house')), 'player');

-- Handing over and closing
SELECT pg_temp.expect('owner hands over', 'owner', format('select set_place_role(%s, %s, ''owner'')::text', pg_temp.v('house'), pg_temp.p('player')), '');
SELECT pg_temp.expect('then can leave', 'owner', format('select remove_place_member(%s, %s)::text', pg_temp.v('house'), pg_temp.p('owner')), '');
SELECT pg_temp.expect('new owner closes the venue', 'player', format('select close_place(%s)::text', pg_temp.v('house')), '');
SELECT pg_temp.expect('nobody joins a closed venue', 'stranger', format('select join_place(%s)', pg_temp.v('code')), 'ERROR That code%');
SELECT pg_temp.expect('no guests at a closed venue', 'player', format('insert into place_guests (place_id, name) values (%s, ''X'')', pg_temp.v('house')), 'ERROR%row-level security%');

-- Leagues and venues do not mix
SELECT pg_temp.expect('venue roles give no league access', 'rival', 'select (select count(*) from organizations) + (select count(*) from memberships)', '0');
ROLLBACK;
\echo ALL PASSED
