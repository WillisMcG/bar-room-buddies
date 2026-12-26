-- Double elimination takes two losses, for everyone. The player from the
-- winners side reaches the grand final without one, so if they lose it, a
-- second final decides the tournament.
CREATE OR REPLACE FUNCTION public.settle_event(p_event_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_kind text;
  v_done boolean;
  v_one uuid;
  v_two uuid;
  v_final games%ROWTYPE;
BEGIN
  SELECT kind INTO v_kind FROM events WHERE id = p_event_id AND NOT ended_early;
  IF v_kind IS NULL OR v_kind = 'open_table' THEN RETURN; END IF;

  SELECT * INTO v_final FROM games WHERE event_id = p_event_id AND bracket = 'final' AND round = 1;
  IF v_final.status = 'completed' AND v_final.winner_game IS NULL
    AND EXISTS (SELECT 1 FROM game_sides WHERE game_id = v_final.id AND side = 2 AND won) THEN
    v_one := add_game(p_event_id, v_final.position + 1, 2, 'final');
    UPDATE games SET winner_game = v_one, winner_side = 2, loser_game = v_one, loser_side = 1 WHERE id = v_final.id;
    PERFORM advance_game(v_final.id);
  ELSIF v_final.status = 'scheduled' THEN
    -- The first final was taken back. undo_rack has checked that the second has not started.
    DELETE FROM games WHERE id = v_final.winner_game;
  END IF;

  v_done := NOT EXISTS (SELECT 1 FROM games WHERE event_id = p_event_id AND status = 'scheduled' AND NOT is_decider);
  IF v_kind = 'team_round_robin' AND v_done THEN
    v_done := event_winner(p_event_id) IS NOT NULL;
    v_one := top_scorer(p_event_id, 1);
    v_two := top_scorer(p_event_id, 2);
    -- A correction can break the tie, or change who the top scorers are.
    DELETE FROM games g WHERE g.event_id = p_event_id AND g.is_decider AND g.status = 'scheduled'
      AND (v_done OR EXISTS (SELECT 1 FROM game_players WHERE game_id = g.id AND event_player_id NOT IN (v_one, v_two)));
    IF NOT v_done AND NOT EXISTS (SELECT 1 FROM games WHERE event_id = p_event_id AND is_decider) THEN
      PERFORM add_player_game(p_event_id, NULL, NULL, true, v_one, v_two);
    END IF;
  END IF;

  UPDATE events SET
    status = CASE WHEN v_done THEN 'completed' ELSE 'active' END,
    completed_at = CASE WHEN v_done THEN coalesce(completed_at, now()) END
  WHERE id = p_event_id;
END;
$$;
