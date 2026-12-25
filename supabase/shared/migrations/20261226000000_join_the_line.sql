-- Anyone at the venue can put themselves in line at an open table. Until now
-- only people already in it, or a manager, could add someone.

-- What join_table did, without its check of who is asking. The caller has
-- locked the event. Internal.
CREATE FUNCTION public.add_to_line(p_event events, p_players jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_team int;
  v_old int;
BEGIN
  IF p_event.kind <> 'open_table' OR p_event.status <> 'active' THEN RAISE EXCEPTION 'This event is over'; END IF;
  SELECT 1 + max(team) INTO v_team FROM event_players WHERE event_id = p_event.id;
  IF v_team > 128 THEN RAISE EXCEPTION 'This table is full'; END IF;
  UPDATE events SET state = jsonb_set(state, '{queue}', (state -> 'queue') || to_jsonb(v_team)) WHERE id = p_event.id;
  PERFORM add_event_players(p_event.id, (
    SELECT jsonb_agg(p || jsonb_build_object('team', v_team)) FROM jsonb_array_elements(p_players) p));

  -- Someone who comes back keeps their old place in the scores
  SELECT o.team INTO v_old FROM (
    SELECT ep.team, array_agg(person_of(ep) ORDER BY person_of(ep)) AS people
    FROM event_players ep WHERE ep.event_id = p_event.id GROUP BY ep.team
  ) o JOIN (
    SELECT array_agg(person_of(ep) ORDER BY person_of(ep)) AS people
    FROM event_players ep WHERE ep.event_id = p_event.id AND ep.team = v_team
  ) n ON n.people = o.people WHERE o.team <> v_team;
  IF v_old IS NOT NULL THEN
    DELETE FROM event_players WHERE event_id = p_event.id AND team = v_team;
    UPDATE events SET state = jsonb_set(state, '{queue}', (state -> 'queue') - -1 || to_jsonb(v_old)) WHERE id = p_event.id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_table(p_event_id uuid, p_players jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM add_to_line(lock_event(p_event_id), p_players);
END;
$$;

-- Adds the person asking. Pairs also need p_partner: {profile_id} or {guest_id}.
CREATE FUNCTION public.join_line(p_event_id uuid, p_partner jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event events%ROWTYPE;
BEGIN
  PERFORM lock_place(place_id) FROM events WHERE id = p_event_id;
  SELECT * INTO v_event FROM events WHERE id = p_event_id FOR UPDATE;
  IF v_event.id IS NULL OR place_role(v_event.place_id) IS NULL THEN
    RAISE EXCEPTION 'You are not a member of this venue';
  END IF;
  PERFORM add_to_line(v_event, jsonb_build_array(jsonb_build_object('profile_id', auth_profile_id()))
    || CASE WHEN p_partner IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(p_partner) END);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.add_to_line(events, jsonb), public.join_line(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.join_line(uuid, jsonb) TO authenticated;
