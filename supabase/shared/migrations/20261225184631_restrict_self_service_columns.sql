-- Row policies decide WHICH rows a user may update, not which columns, so users
-- could set is_super_admin on their own profile and league admins could change
-- their own subscription. Limit updates to the columns people may edit.
-- Billing and SECURITY DEFINER functions don't use these grants.
REVOKE UPDATE ON public.profiles FROM anon, authenticated;
GRANT UPDATE (name, phone, avatar_url) ON public.profiles TO authenticated;

REVOKE UPDATE ON public.organizations FROM anon, authenticated;
GRANT UPDATE (name) ON public.organizations TO authenticated;
