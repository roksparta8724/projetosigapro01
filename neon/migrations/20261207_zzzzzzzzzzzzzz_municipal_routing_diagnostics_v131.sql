BEGIN;
CREATE OR REPLACE FUNCTION public.municipal_routing_diagnostics_v131(m uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO pg_catalog, public, private
SET row_security TO off
AS $diagnostics$
DECLARE p public.profiles%rowtype;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501';
 END IF;
 IF p.role IS DISTINCT FROM 'prefeitura_admin' AND NOT (
  coalesce(public.municipal_ti_support_v1(m,p.id),false)
  AND coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false)
  AND coalesce(public.municipal_ti_shared_grant_v1(m,'diagnostico_integracoes',false),false)
 ) THEN RAISE EXCEPTION 'Diagnóstico reservado à administração municipal e ao TI autorizado.' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('municipalityId',m,'checkedAt',now(),'units',(
  SELECT jsonb_agg(jsonb_build_object('code',u.code,'registered',EXISTS(SELECT 1 FROM public.departments d WHERE d.municipality_id=m AND upper(d.code)=u.code AND d.is_active),'ready',private.municipal_service_unit_ready_v2(m,u.code)) ORDER BY u.ord)
  FROM unnest(ARRAY['PROT','FISC','IPTU']::text[]) WITH ORDINALITY AS u(code,ord)
 ));
END;
$diagnostics$;
REVOKE ALL ON FUNCTION public.municipal_routing_diagnostics_v131(uuid) FROM PUBLIC, anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_routing_diagnostics_v131(uuid) TO authenticated;
COMMIT;
