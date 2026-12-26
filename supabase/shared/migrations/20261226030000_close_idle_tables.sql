-- An open table ends by itself after 3 hours without anyone using it. Until
-- now it stayed open until someone ended it.

ALTER TABLE public.events ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE TRIGGER events_updated_at BEFORE UPDATE ON public.events
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Scoring, joining, leaving, undoing and resuming all update the event, so
-- each of them restarts the 3 hours.
CREATE FUNCTION public.close_idle_tables()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_event record;
BEGIN
  FOR v_event IN SELECT id, place_id FROM events
    WHERE kind = 'open_table' AND status = 'active' AND updated_at < now() - interval '3 hours'
  LOOP
    PERFORM lock_place(v_event.place_id);
    -- Checked again, as someone may have scored while this waited. The table
    -- ended when it was last used. One without games was never really played.
    UPDATE events SET completed_at = updated_at, status = CASE
      WHEN EXISTS (SELECT 1 FROM games WHERE event_id = v_event.id AND status = 'completed') THEN 'completed' ELSE 'cancelled' END
    WHERE id = v_event.id AND status = 'active' AND updated_at < now() - interval '3 hours';
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.close_idle_tables() FROM PUBLIC, anon, authenticated;

CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('close-idle-tables', '*/10 * * * *', 'SELECT public.close_idle_tables()');
