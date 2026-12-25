-- Venues ("places"), their members and guests.
-- Tables are readable through row rules. Membership, roles and codes change
-- only through the functions below, so nobody can edit their own role.

CREATE TABLE public.places (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  kind text NOT NULL DEFAULT 'private' CHECK (kind IN ('private', 'business')),
  leaderboard_visibility text NOT NULL DEFAULT 'members'
    CHECK (leaderboard_visibility IN ('members', 'public')),
  accent_color text CHECK (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  logo_url text,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.place_members (
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'player' CHECK (role IN ('owner', 'manager', 'player')),
  -- left: may rejoin with the code. removed: may not until a manager allows it.
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left', 'removed')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (place_id, profile_id)
);
CREATE INDEX place_members_profile_idx ON public.place_members (profile_id);

CREATE TABLE public.place_codes (
  place_id uuid PRIMARY KEY REFERENCES public.places(id) ON DELETE CASCADE,
  code text NOT NULL UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.place_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  linked_profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  added_by uuid DEFAULT public.auth_profile_id() REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX place_guests_place_idx ON public.place_guests (place_id);
CREATE INDEX place_guests_linked_idx ON public.place_guests (linked_profile_id);

CREATE TRIGGER places_updated_at BEFORE UPDATE ON public.places
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER place_members_updated_at BEFORE UPDATE ON public.place_members
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER place_codes_updated_at BEFORE UPDATE ON public.place_codes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER place_guests_updated_at BEFORE UPDATE ON public.place_guests
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- The caller's role at a venue, or null when they are not an active member.
CREATE FUNCTION public.place_role(p_place_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM place_members
  WHERE place_id = p_place_id AND profile_id = auth_profile_id() AND status = 'active'
$$;

CREATE FUNCTION public.place_is_open(p_place_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM places WHERE id = p_place_id AND closed_at IS NULL)
$$;

-- ── Row rules ────────────────────────────────────────────────────────────
ALTER TABLE public.places ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.place_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.place_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.place_guests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.places, public.place_members, public.place_codes, public.place_guests
  FROM anon, authenticated;
GRANT SELECT ON public.places, public.place_members, public.place_codes, public.place_guests
  TO authenticated;
-- kind is left out: it will decide billing.
GRANT UPDATE (name, accent_color, logo_url, leaderboard_visibility) ON public.places TO authenticated;
GRANT INSERT (id, place_id, name), UPDATE (name), DELETE ON public.place_guests TO authenticated;

CREATE POLICY places_select ON public.places FOR SELECT TO authenticated
  USING (place_role(id) IS NOT NULL OR is_super_admin());
CREATE POLICY places_update ON public.places FOR UPDATE TO authenticated
  USING (place_role(id) = 'owner') WITH CHECK (place_role(id) = 'owner');

CREATE POLICY place_members_select ON public.place_members FOR SELECT TO authenticated
  USING (
    profile_id = (SELECT auth_profile_id())
    OR (status = 'active' AND place_role(place_id) IS NOT NULL)
    OR place_role(place_id) IN ('owner', 'manager')
    OR is_super_admin()
  );

CREATE POLICY place_codes_select ON public.place_codes FOR SELECT TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'));

CREATE POLICY place_guests_select ON public.place_guests FOR SELECT TO authenticated
  USING (place_role(place_id) IS NOT NULL OR is_super_admin());
CREATE POLICY place_guests_insert ON public.place_guests FOR INSERT TO authenticated
  WITH CHECK (place_role(place_id) IS NOT NULL AND place_is_open(place_id));
CREATE POLICY place_guests_update ON public.place_guests FOR UPDATE TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'))
  WITH CHECK (place_role(place_id) IN ('owner', 'manager'));
CREATE POLICY place_guests_delete ON public.place_guests FOR DELETE TO authenticated
  USING (place_role(place_id) IN ('owner', 'manager'));

-- ── Actions ──────────────────────────────────────────────────────────────

-- Gives a signed-in person a profile. League signup makes its own, so this
-- leaves an existing one alone.
CREATE FUNCTION public.ensure_profile(p_name text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in first'; END IF;

  INSERT INTO profiles (auth_user_id, email, name)
  SELECT u.id, coalesce(u.email, ''),
    left(coalesce(
      nullif(btrim(p_name), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
      'Player'), 80)
  FROM auth.users u WHERE u.id = auth.uid()
  ON CONFLICT (auth_user_id) DO NOTHING;

  SELECT id INTO v_id FROM profiles WHERE auth_user_id = auth.uid();
  RETURN v_id;
END;
$$;

-- Ten characters from 32 easy-to-read ones, so codes cannot be guessed.
CREATE FUNCTION public.new_place_code()
RETURNS text LANGUAGE sql VOLATILE SET search_path = public AS $$
  SELECT string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', get_byte(b, i) % 32 + 1, 1), '')
  FROM (SELECT extensions.gen_random_bytes(10) AS b) r, generate_series(0, 9) i
$$;

CREATE FUNCTION public.create_place(p_name text, p_kind text DEFAULT 'private')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile uuid := ensure_profile();
  v_place uuid;
BEGIN
  INSERT INTO places (name, kind) VALUES (btrim(p_name), p_kind) RETURNING id INTO v_place;
  INSERT INTO place_members (place_id, profile_id, role) VALUES (v_place, v_profile, 'owner');
  INSERT INTO place_codes (place_id, code) VALUES (v_place, new_place_code());
  RETURN v_place;
END;
$$;

CREATE FUNCTION public.join_place(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_profile uuid := ensure_profile();
  v_place uuid;
  v_status text;
BEGIN
  SELECT c.place_id INTO v_place
  FROM place_codes c JOIN places p ON p.id = c.place_id
  WHERE c.code = upper(btrim(p_code)) AND p.closed_at IS NULL;
  IF v_place IS NULL THEN RAISE EXCEPTION 'That code does not work'; END IF;

  -- Someone who left comes back as a player, whatever they were before.
  INSERT INTO place_members AS m (place_id, profile_id) VALUES (v_place, v_profile)
  ON CONFLICT (place_id, profile_id) DO UPDATE
    SET status = 'active', role = 'player', joined_at = now()
    WHERE m.status = 'left';

  SELECT status INTO v_status FROM place_members
  WHERE place_id = v_place AND profile_id = v_profile;
  IF v_status <> 'active' THEN RAISE EXCEPTION 'Ask a manager to let you back in'; END IF;
  RETURN v_place;
END;
$$;

CREATE FUNCTION public.reset_place_code(p_place_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code text;
BEGIN
  IF coalesce(place_role(p_place_id), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'Only owners and managers can reset the code';
  END IF;
  UPDATE place_codes SET code = new_place_code() WHERE place_id = p_place_id RETURNING code INTO v_code;
  RETURN v_code;
END;
$$;

CREATE FUNCTION public.set_place_role(p_place_id uuid, p_profile_id uuid, p_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Locking the venue makes two owners stepping down at once wait in turn.
  PERFORM 1 FROM places WHERE id = p_place_id FOR UPDATE;
  IF coalesce(place_role(p_place_id), '') <> 'owner' THEN
    RAISE EXCEPTION 'Only owners can change roles';
  END IF;

  UPDATE place_members SET role = p_role
  WHERE place_id = p_place_id AND profile_id = p_profile_id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'That person is not a member'; END IF;

  IF NOT EXISTS (SELECT 1 FROM place_members
                 WHERE place_id = p_place_id AND role = 'owner' AND status = 'active') THEN
    RAISE EXCEPTION 'A venue needs at least one owner';
  END IF;
END;
$$;

-- Remove someone, or leave when it is yourself.
CREATE FUNCTION public.remove_place_member(p_place_id uuid, p_profile_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_mine text;
  v_theirs text;
  v_self boolean := p_profile_id = auth_profile_id();
BEGIN
  PERFORM 1 FROM places WHERE id = p_place_id FOR UPDATE;
  v_mine := coalesce(place_role(p_place_id), '');
  SELECT role INTO v_theirs FROM place_members
  WHERE place_id = p_place_id AND profile_id = p_profile_id AND status = 'active';

  IF v_mine = '' OR NOT (coalesce(v_self, false) OR v_mine = 'owner'
      OR (v_mine = 'manager' AND coalesce(v_theirs, 'player') = 'player')) THEN
    RAISE EXCEPTION 'You cannot remove this person';
  END IF;
  IF v_theirs IS NULL THEN RAISE EXCEPTION 'That person is not a member'; END IF;

  UPDATE place_members
  SET status = CASE WHEN v_self THEN 'left' ELSE 'removed' END, role = 'player'
  WHERE place_id = p_place_id AND profile_id = p_profile_id;

  IF NOT EXISTS (SELECT 1 FROM place_members
                 WHERE place_id = p_place_id AND role = 'owner' AND status = 'active') THEN
    RAISE EXCEPTION 'A venue needs at least one owner';
  END IF;
END;
$$;

-- Lets a removed person use the code again. It does not add them back itself.
CREATE FUNCTION public.allow_place_member(p_place_id uuid, p_profile_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(place_role(p_place_id), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'Only owners and managers can do this';
  END IF;
  UPDATE place_members SET status = 'left'
  WHERE place_id = p_place_id AND profile_id = p_profile_id AND status = 'removed';
END;
$$;

-- Links a guest's history to a member's account; null undoes a wrong link.
CREATE FUNCTION public.link_place_guest(p_guest_id uuid, p_profile_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_place uuid;
BEGIN
  SELECT place_id INTO v_place FROM place_guests WHERE id = p_guest_id;
  IF coalesce(place_role(v_place), '') NOT IN ('owner', 'manager') THEN
    RAISE EXCEPTION 'Only owners and managers can link guests';
  END IF;
  IF p_profile_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM place_members
    WHERE place_id = v_place AND profile_id = p_profile_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'That person is not a member';
  END IF;
  UPDATE place_guests SET linked_profile_id = p_profile_id WHERE id = p_guest_id;
END;
$$;

CREATE FUNCTION public.close_place(p_place_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(place_role(p_place_id), '') <> 'owner' THEN
    RAISE EXCEPTION 'Only owners can close a venue';
  END IF;
  UPDATE places SET closed_at = coalesce(closed_at, now()) WHERE id = p_place_id;
END;
$$;

-- Names for the member list. Profiles also hold emails and phone numbers, so
-- members get this instead of access to the profiles table.
CREATE FUNCTION public.place_roster(p_place_id uuid)
RETURNS TABLE (profile_id uuid, name text, avatar_url text, role text, status text, joined_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.profile_id, p.name, p.avatar_url, m.role, m.status, m.joined_at
  FROM place_members m JOIN profiles p ON p.id = m.profile_id
  WHERE m.place_id = p_place_id
    AND place_role(p_place_id) IS NOT NULL
    AND (m.status = 'active' OR place_role(p_place_id) IN ('owner', 'manager'))
  ORDER BY p.name
$$;

-- Signed-in people only; new_place_code is internal.
REVOKE EXECUTE ON FUNCTION
  public.place_role(uuid), public.place_is_open(uuid), public.ensure_profile(text),
  public.new_place_code(), public.create_place(text, text), public.join_place(text),
  public.reset_place_code(uuid), public.set_place_role(uuid, uuid, text),
  public.remove_place_member(uuid, uuid), public.allow_place_member(uuid, uuid),
  public.link_place_guest(uuid, uuid), public.close_place(uuid), public.place_roster(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.place_role(uuid), public.place_is_open(uuid), public.ensure_profile(text),
  public.create_place(text, text), public.join_place(text),
  public.reset_place_code(uuid), public.set_place_role(uuid, uuid, text),
  public.remove_place_member(uuid, uuid), public.allow_place_member(uuid, uuid),
  public.link_place_guest(uuid, uuid), public.close_place(uuid), public.place_roster(uuid)
  TO authenticated;
