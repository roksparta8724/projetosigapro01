-- V176: allow an authenticated uploader to reopen an unregistered protocol draft.
-- Registered, invalidated or hidden documents continue through the existing process authorization.
CREATE OR REPLACE FUNCTION public.authorize_unregistered_protocol_attachment_v176(_object_key text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
SET row_security TO 'off'
AS $function$
DECLARE
  _parts text[];
  _actor uuid := public.current_profile_id();
  _uuid constant text := '[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
BEGIN
  IF _actor IS NULL OR _object_key IS NULL OR length(_object_key)>500 OR position('..' in _object_key)>0 THEN RETURN false; END IF;
  _parts := regexp_match(_object_key, '^municipalities/(' || _uuid || ')/(?:protocols|habite-se)/(' || _uuid || ')/' || _uuid || '-[A-Za-z0-9._-]{1,180}$', 'i');
  IF _parts IS NULL OR _parts[2]::uuid IS DISTINCT FROM _actor
     OR public.has_tenant_access(_parts[1]::uuid) IS NOT TRUE
     OR public.is_municipality_admin() IS NOT FALSE OR public.is_master() IS NOT FALSE THEN RETURN false; END IF;
  -- The definer sees even revoked, invalidated and RLS-hidden rows.
  RETURN NOT EXISTS (SELECT 1 FROM public.process_documents d WHERE d.file_path IN (_object_key,'r2:' || _object_key));
END;
$function$;
REVOKE ALL ON FUNCTION public.authorize_unregistered_protocol_attachment_v176(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.authorize_unregistered_protocol_attachment_v176(text) TO authenticated;
