-- Already applied to the hosted project on 2026-02-15 but never committed.
-- Placeholder that keeps migration history aligned; the function itself is
-- replaced by the private-accounts migration that follows.
CREATE OR REPLACE FUNCTION public.reset_account_data()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'reset_account_data is defined by a later migration';
END;
$$;
