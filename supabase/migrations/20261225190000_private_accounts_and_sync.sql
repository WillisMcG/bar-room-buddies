-- ============================================================
-- Private accounts + sync support
-- ============================================================
-- 1. Every row belongs to one signed-in account; nobody else can see it.
-- 2. Server-side change stamps so devices can ask "what changed since X?".
-- 3. Deletions are recorded so they reach the account's other devices.
-- 4. Profiles and venues are created by a signup trigger rather than by
--    functions anyone could call for any user.
-- ============================================================

-- ---------- System game types: same IDs everywhere ----------
-- These are the IDs already in the hosted project; the app ships with them.
UPDATE public.game_types SET id = '22acd847-51b5-43f4-98c0-ebff66f23a51' WHERE is_system AND name = '8-Ball';
UPDATE public.game_types SET id = 'f9b74ca6-316e-4abf-960b-c55c388fb633' WHERE is_system AND name = '9-Ball';
UPDATE public.game_types SET id = 'c6a5e65f-35b2-4251-984a-15962157432b' WHERE is_system AND name = '10-Ball';
UPDATE public.game_types SET id = '42e63c45-5a73-4bf8-88a7-5a2deec93f29' WHERE is_system AND name = 'Straight Pool (14.1)';

-- ---------- Row ownership ----------
ALTER TABLE public.profiles ADD COLUMN owner_user_id UUID DEFAULT auth.uid()
  REFERENCES auth.users(id) ON DELETE CASCADE;
UPDATE public.profiles SET owner_user_id = auth_user_id;
ALTER TABLE public.profiles ALTER COLUMN owner_user_id SET NOT NULL;

ALTER TABLE public.venues ADD COLUMN owner_user_id UUID DEFAULT auth.uid()
  REFERENCES auth.users(id) ON DELETE CASCADE;
UPDATE public.venues v SET owner_user_id = p.auth_user_id
  FROM public.profiles p WHERE p.id = v.owner_id;
ALTER TABLE public.venues ALTER COLUMN owner_user_id SET NOT NULL;

-- Null only for system game types, which everyone shares
ALTER TABLE public.game_types ADD COLUMN owner_user_id UUID DEFAULT auth.uid()
  REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.game_types ADD CONSTRAINT game_types_owner
  CHECK (is_system = (owner_user_id IS NULL));

-- These tables are empty in the hosted project. NOT NULL makes this migration
-- fail, rather than guess at an owner, if that ever stops being true.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['matches','games','sessions','session_games','tournaments',
    'tournament_participants','tournament_matches','tournament_games','teams']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN owner_user_id UUID NOT NULL DEFAULT auth.uid()
      REFERENCES auth.users(id) ON DELETE CASCADE', t);
  END LOOP;
END $$;

-- ---------- Deletion log ----------
CREATE TABLE public.deleted_records (
  id UUID PRIMARY KEY,               -- id of the deleted row
  table_name TEXT NOT NULL,
  owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  server_updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_deleted_records_sync ON public.deleted_records(owner_user_id, server_updated_at);
ALTER TABLE public.deleted_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own_select" ON public.deleted_records
  FOR SELECT TO authenticated USING (owner_user_id = (SELECT auth.uid()));

CREATE FUNCTION public.record_deletion() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- The user is already gone when a whole account is being deleted
  INSERT INTO public.deleted_records (id, table_name, owner_user_id)
  SELECT OLD.id, TG_TABLE_NAME, OLD.owner_user_id
  WHERE EXISTS (SELECT 1 FROM auth.users u WHERE u.id = OLD.owner_user_id)
  ON CONFLICT (id) DO NOTHING;
  RETURN NULL;
END;
$$;

-- ---------- Change stamps ----------
-- Trigger argument 'lww' = table has local_updated_at, so the last write wins.
CREATE FUNCTION public.stamp_sync() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- A device that was offline must not bring back a deleted row
    IF EXISTS (SELECT 1 FROM public.deleted_records d
               WHERE d.id = NEW.id AND d.owner_user_id = NEW.owner_user_id) THEN
      RETURN NULL;
    END IF;
  ELSIF TG_NARGS > 0 AND NEW.local_updated_at < OLD.local_updated_at THEN
    -- Stale edit: keep the newer row, but restamp it so the sender gets it back
    NEW := OLD;
  END IF;
  NEW.server_updated_at := clock_timestamp();
  RETURN NEW;
END;
$$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','venues','game_types','matches','games','sessions',
    'session_games','tournaments','tournament_participants','tournament_matches',
    'tournament_games','teams']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN server_updated_at TIMESTAMPTZ NOT NULL DEFAULT now()', t);
    EXECUTE format('CREATE INDEX %I ON public.%I(owner_user_id, server_updated_at)', 'idx_' || t || '_sync', t);
    EXECUTE format('CREATE TRIGGER stamp_sync BEFORE INSERT OR UPDATE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.stamp_sync(%s)', t,
      CASE WHEN t IN ('matches','sessions','tournaments','tournament_matches') THEN '''lww''' ELSE '' END);
    EXECUTE format('CREATE TRIGGER record_deletion AFTER DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.record_deletion()', t);
  END LOOP;
END $$;

-- ---------- Foreign keys: RESTRICT -> NO ACTION ----------
-- Still blocks deleting a player who has matches, but is checked at the end of
-- the statement, so deleting a whole account can cascade.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT conname, conrelid::regclass AS tbl, pg_get_constraintdef(oid) AS def
           FROM pg_constraint
           WHERE connamespace = 'public'::regnamespace AND contype = 'f' AND confdeltype = 'r'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tbl, c.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', c.tbl, c.conname,
      replace(c.def, 'ON DELETE RESTRICT', ''));
  END LOOP;
END $$;

-- ---------- Policies: owner only ----------
DO $$
DECLARE p RECORD; t TEXT;
BEGIN
  FOR p IN SELECT tablename, policyname FROM pg_policies
           WHERE schemaname = 'public' AND tablename <> 'deleted_records'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['matches','games','sessions','session_games','tournaments',
    'tournament_participants','tournament_matches','tournament_games','teams']
  LOOP
    EXECUTE format('CREATE POLICY "own_all" ON public.%I FOR ALL TO authenticated
      USING (owner_user_id = (SELECT auth.uid()))
      WITH CHECK (owner_user_id = (SELECT auth.uid()))', t);
  END LOOP;
END $$;

CREATE POLICY "own_select" ON public.profiles FOR SELECT TO authenticated
  USING (owner_user_id = (SELECT auth.uid()));
CREATE POLICY "own_insert" ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (owner_user_id = (SELECT auth.uid())
    AND (auth_user_id IS NULL OR auth_user_id = (SELECT auth.uid())));
CREATE POLICY "own_update" ON public.profiles FOR UPDATE TO authenticated
  USING (owner_user_id = (SELECT auth.uid()))
  WITH CHECK (owner_user_id = (SELECT auth.uid())
    AND (auth_user_id IS NULL OR auth_user_id = (SELECT auth.uid())));
-- Guests can be deleted; the account's own profile can't
CREATE POLICY "own_delete_guests" ON public.profiles FOR DELETE TO authenticated
  USING (owner_user_id = (SELECT auth.uid()) AND auth_user_id IS NULL);

CREATE POLICY "own_all" ON public.venues FOR ALL TO authenticated
  USING (owner_user_id = (SELECT auth.uid()))
  WITH CHECK (owner_user_id = (SELECT auth.uid()));

CREATE POLICY "system_or_own_select" ON public.game_types FOR SELECT TO authenticated
  USING (is_system OR owner_user_id = (SELECT auth.uid()));
CREATE POLICY "own_insert" ON public.game_types FOR INSERT TO authenticated
  WITH CHECK (NOT is_system AND owner_user_id = (SELECT auth.uid()));
CREATE POLICY "own_update" ON public.game_types FOR UPDATE TO authenticated
  USING (NOT is_system AND owner_user_id = (SELECT auth.uid()))
  WITH CHECK (NOT is_system AND owner_user_id = (SELECT auth.uid()));
CREATE POLICY "own_delete" ON public.game_types FOR DELETE TO authenticated
  USING (NOT is_system AND owner_user_id = (SELECT auth.uid()));

-- Signed-out visitors get nothing at all
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.deleted_records FROM authenticated;

-- ---------- Signup ----------
DROP FUNCTION IF EXISTS public.create_profile_for_user(UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.create_venue_for_profile(UUID, TEXT, TEXT);

CREATE FUNCTION public.handle_new_user() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_profile_id UUID;
  v_venue_name TEXT := NULLIF(trim(NEW.raw_user_meta_data ->> 'venue_name'), '');
BEGIN
  INSERT INTO public.profiles (auth_user_id, owner_user_id, email, display_name, is_local, device_id)
  VALUES (NEW.id, NEW.id, NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''),
             NULLIF(split_part(NEW.email, '@', 1), ''), 'Player'),
    false, NEW.raw_user_meta_data ->> 'device_id')
  RETURNING id INTO v_profile_id;

  IF v_venue_name IS NOT NULL THEN
    INSERT INTO public.venues (name, owner_id, owner_user_id)
    VALUES (v_venue_name, v_profile_id, NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---------- Remaining functions ----------
-- The old version also deleted every other account's rows that had no venue
CREATE OR REPLACE FUNCTION public.reset_account_data() RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;
  DELETE FROM public.tournaments WHERE owner_user_id = v_uid;
  DELETE FROM public.sessions WHERE owner_user_id = v_uid;
  DELETE FROM public.matches WHERE owner_user_id = v_uid;
  DELETE FROM public.teams WHERE owner_user_id = v_uid;
  DELETE FROM public.profiles WHERE owner_user_id = v_uid AND auth_user_id IS NULL;
END;
$$;

-- Run as the caller, so the policies above apply inside them too
ALTER FUNCTION public.merge_profiles(UUID, UUID) SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.get_player_stats(UUID, UUID) SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.get_head_to_head(UUID, UUID, UUID) SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.get_leaderboard(UUID, INTEGER, INTEGER) SECURITY INVOKER SET search_path = public;
ALTER FUNCTION public.update_updated_at() SET search_path = '';

REVOKE EXECUTE ON FUNCTION
  public.merge_profiles(UUID, UUID), public.get_player_stats(UUID, UUID),
  public.get_head_to_head(UUID, UUID, UUID), public.get_leaderboard(UUID, INTEGER, INTEGER),
  public.reset_account_data(), public.handle_new_user(), public.record_deletion(),
  public.stamp_sync(), public.update_updated_at()
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.merge_profiles(UUID, UUID), public.get_player_stats(UUID, UUID),
  public.get_head_to_head(UUID, UUID, UUID), public.get_leaderboard(UUID, INTEGER, INTEGER),
  public.reset_account_data()
TO authenticated;

-- ---------- Storage ----------
-- Previously anyone could upload, replace or delete any file. Both buckets are
-- empty and unused by the app; future uploads go in a folder named for the user.
DROP POLICY IF EXISTS "avatars_select" ON storage.objects;
DROP POLICY IF EXISTS "avatars_insert" ON storage.objects;
DROP POLICY IF EXISTS "avatars_update" ON storage.objects;
DROP POLICY IF EXISTS "avatars_delete" ON storage.objects;
DROP POLICY IF EXISTS "venue_logos_select" ON storage.objects;
DROP POLICY IF EXISTS "venue_logos_insert" ON storage.objects;
DROP POLICY IF EXISTS "venue_logos_update" ON storage.objects;
DROP POLICY IF EXISTS "venue_logos_delete" ON storage.objects;

CREATE POLICY "own_folder_all" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id IN ('avatars', 'venue-logos')
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)
  WITH CHECK (bucket_id IN ('avatars', 'venue-logos')
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
