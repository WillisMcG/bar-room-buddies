-- Profiles, including emails, were readable by anyone with the public key.
DROP POLICY IF EXISTS "profiles_select_all" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT TO authenticated USING (auth_user_id = (SELECT auth.uid()));
