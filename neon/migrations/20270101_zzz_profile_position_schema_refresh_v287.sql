-- Restore only the caller's optional shortcuts, including legacy preferences.
-- No role, permission, department, signed document or stored profile is altered.
CREATE OR REPLACE FUNCTION public.restore_user_menu_preferences_v287()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $function$
DECLARE
  caller uuid := public.current_profile_id();
  legacy_caller uuid := public.current_legacy_user_id();
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'Sessão não autenticada.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.user_menu_preferences
     SET hidden_items = '{}'::text[], updated_at = now()
   WHERE (profile_id = caller OR (profile_id IS NULL AND user_id = legacy_caller))
     AND cardinality(hidden_items) > 0;
  RETURN jsonb_build_object('restored', true);
END;
$function$;
REVOKE ALL ON FUNCTION public.restore_user_menu_preferences_v287() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.restore_user_menu_preferences_v287() TO authenticated;
-- Refresh the REST schema after the V286 RPC was installed.
NOTIFY pgrst, 'reload schema';
