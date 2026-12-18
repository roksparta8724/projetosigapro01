BEGIN;
-- Consolidate only the initial read. The existing function remains the
-- authority for every context, list, tenant and role decision.
CREATE OR REPLACE FUNCTION public.municipal_license_workspace_v137(m uuid,payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path TO pg_catalog, public
AS $workspace$
DECLARE c jsonb; result jsonb;
BEGIN
 c:=public.municipal_license_v97(m,'context','{}'::jsonb);
 IF c->>'mode' IN ('admin','externo','protocolo','fiscal','finance') THEN
  result:=public.municipal_license_v97(m,'list',coalesce(payload,'{}'::jsonb));
 ELSE
  result:=NULL;
 END IF;
 RETURN jsonb_build_object('context',c,'list',result);
END;
$workspace$;
REVOKE ALL ON FUNCTION public.municipal_license_workspace_v137(uuid,jsonb) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_license_workspace_v137(uuid,jsonb) TO authenticated;
COMMIT;
