-- Who is at a venue right now. Scanning a venue's QR code joins it and checks
-- the person in. A person is at one venue at a time, so checking in somewhere
-- else moves them. It ends 6 hours after the last game they played there.
CREATE TABLE public.check_ins (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  place_id uuid NOT NULL REFERENCES public.places(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '6 hours'
);
CREATE INDEX check_ins_place_idx ON public.check_ins (place_id);

ALTER TABLE public.check_ins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.check_ins FROM anon, authenticated;
GRANT SELECT ON public.check_ins TO authenticated;
CREATE POLICY check_ins_select ON public.check_ins FOR SELECT TO authenticated
  USING (expires_at > now() AND place_role(place_id) IS NOT NULL);

CREATE FUNCTION public.check_in(p_place_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF place_role(p_place_id) IS NULL THEN RAISE EXCEPTION 'You are not a member of this venue'; END IF;
  IF NOT place_is_open(p_place_id) THEN RAISE EXCEPTION 'This venue is closed'; END IF;
  INSERT INTO check_ins (profile_id, place_id) VALUES (auth_profile_id(), p_place_id)
  ON CONFLICT (profile_id) DO UPDATE SET place_id = excluded.place_id, expires_at = excluded.expires_at;
END;
$$;

-- Names the venue, so leaving one that is no longer current does nothing.
CREATE FUNCTION public.check_out(p_place_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  DELETE FROM check_ins WHERE profile_id = auth_profile_id() AND place_id = p_place_id
$$;

-- Being picked for a game, and finishing one, keep a check-in going. They never
-- start one: that is up to the person.
CREATE FUNCTION public.extend_check_ins()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'event_players' THEN
    UPDATE check_ins c SET expires_at = now() + interval '6 hours'
    FROM events e
    WHERE e.id = NEW.event_id AND c.place_id = e.place_id AND c.profile_id = NEW.profile_id AND c.expires_at > now();
  ELSE
    UPDATE check_ins c SET expires_at = now() + interval '6 hours'
    FROM game_players gp JOIN event_players ep ON ep.id = gp.event_player_id
    WHERE gp.game_id = NEW.id AND c.place_id = NEW.place_id AND c.profile_id = ep.profile_id AND c.expires_at > now();
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER event_players_extend_check_ins AFTER INSERT ON public.event_players
  FOR EACH ROW EXECUTE FUNCTION public.extend_check_ins();
CREATE TRIGGER games_extend_check_ins AFTER UPDATE OF status ON public.games
  FOR EACH ROW WHEN (NEW.status = 'completed' AND OLD.status <> 'completed')
  EXECUTE FUNCTION public.extend_check_ins();

-- Leaving or being removed ends a check-in too.
CREATE FUNCTION public.end_check_in()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM check_ins WHERE profile_id = NEW.profile_id AND place_id = NEW.place_id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER place_members_end_check_in AFTER UPDATE OF status ON public.place_members
  FOR EACH ROW WHEN (NEW.status <> 'active') EXECUTE FUNCTION public.end_check_in();

-- What someone who scanned the code sees before signing in: the venue's name
-- and look, and nothing else.
CREATE FUNCTION public.place_for_code(p_code text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('name', p.name, 'accent_color', p.accent_color, 'logo_url', p.logo_url)
  FROM place_codes c JOIN places p ON p.id = c.place_id
  WHERE c.code = upper(btrim(p_code)) AND p.closed_at IS NULL
$$;

REVOKE EXECUTE ON FUNCTION
  public.check_in(uuid), public.check_out(uuid), public.extend_check_ins(), public.end_check_in(),
  public.place_for_code(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_in(uuid), public.check_out(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.place_for_code(text) TO anon, authenticated;
