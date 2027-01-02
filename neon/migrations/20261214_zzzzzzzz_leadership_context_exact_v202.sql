-- V202: preserve exact effective role on assignment reads and prevent legacy authority leakage across an explicit management context.
-- No data backfill, no new grants, no role promotion; legacy accounts without an activated leadership context retain their existing behavior.
BEGIN;
CREATE OR REPLACE FUNCTION public.list_municipal_staff_assignments_v1(_profile_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
 v_actor uuid := public.current_profile_id();
 v_target uuid := coalesce(_profile_id,v_actor);
 v_municipality uuid;
 v_actor_municipality uuid;
 v_actor_role text;
 v_target_status text;
 v_target_role text;
 v_current_department uuid;
 v_result jsonb;
BEGIN
 IF v_actor IS NULL THEN RAISE EXCEPTION 'Sessão não autenticada'; END IF;
 SELECT municipality_id,role INTO v_actor_municipality,v_actor_role
 FROM public.profiles WHERE id=v_actor AND deleted_at IS NULL AND account_status='active';
 SELECT municipality_id,account_status,department_id,role
 INTO v_municipality,v_target_status,v_current_department,v_target_role
 FROM public.profiles WHERE id=v_target AND deleted_at IS NULL;
 IF v_municipality IS NULL OR v_target_status<>'active' THEN
   RAISE EXCEPTION 'Servidor indisponível';
 END IF;
 IF v_target<>v_actor AND NOT (
   public.is_master() OR
   (v_actor_role='prefeitura_admin' AND v_actor_municipality=v_municipality)
 ) THEN RAISE EXCEPTION 'Sem permissão para consultar lotações'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',a.id,'municipalityId',a.municipality_id,'profileId',a.profile_id,
   'departmentId',d.id,'departmentName',d.name,'departmentCode',coalesce(d.code,''),
   'role',a.role_code,'isCurrent',coalesce(a.department_id=v_current_department AND a.role_code=v_target_role,false),
   'isActive',a.is_active
 ) ORDER BY d.sort_order,d.name),'[]'::jsonb) INTO v_result
 FROM public.municipal_staff_assignments a
 JOIN public.departments d ON d.id=a.department_id
   AND d.municipality_id=a.municipality_id AND d.is_active
 WHERE a.profile_id=v_target AND a.municipality_id=v_municipality AND a.is_active;
 RETURN v_result;
END;
$function$;

CREATE OR REPLACE FUNCTION public._municipal_urbanism_authority_title_v1(_profile_id uuid, _municipality_id uuid, _kind text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE result text;
BEGIN
 IF _kind NOT IN ('diretoria','secretaria') OR _municipality_id IS NULL OR _profile_id IS NULL THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_profile_id AND p.municipality_id=_municipality_id AND p.account_status='active' AND p.deleted_at IS NULL AND p.role='prefeitura_supervisor') THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles r ON r.id=tm.role_id WHERE tm.profile_id=_profile_id AND tm.tenant_id=_municipality_id AND tm.is_active AND tm.deleted_at IS NULL AND r.code::text='prefeitura_supervisor') THEN RETURN NULL; END IF;
 -- Department leadership grants apply only in the current designated Urbanism unit.
 SELECT (CASE _kind WHEN 'diretoria' THEN 'Diretor(a) — ' ELSE 'Secretário(a) — ' END)||d.name INTO result
 FROM public.municipal_department_leadership_v191 a
 JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id
 JOIN public.profiles p ON p.id=a.profile_id AND p.department_id=d.id
 WHERE a.profile_id=_profile_id AND a.municipality_id=_municipality_id AND a.kind=_kind
 AND a.is_active AND a.urbanism_authorized AND d.is_active
 AND private.is_urbanism_leadership_unit_v200(_municipality_id,d.id)
 AND (NOT EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=_profile_id AND c.municipality_id=_municipality_id)
      OR EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=_profile_id AND c.municipality_id=_municipality_id AND c.designation_id=a.id AND c.department_id=d.id))
 ORDER BY a.updated_at DESC,a.id LIMIT 1;
 IF result IS NOT NULL THEN RETURN result; END IF;
 -- A switched leadership context must never inherit a different, legacy or inactive designation.
 IF EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=_profile_id AND c.municipality_id=_municipality_id) THEN RETURN NULL; END IF;
 -- Once an administrator uses the new designation registry, free-form title
 -- text can never grant or restore a signing permission, even after revocation.
 IF EXISTS(SELECT 1 FROM public.municipal_authority_designations a WHERE a.profile_id=_profile_id AND a.municipality_id=_municipality_id) THEN
 SELECT (CASE _kind WHEN 'diretoria' THEN 'Diretor(a) — ' ELSE 'Secretário(a) — ' END)||d.name INTO result
 FROM public.municipal_authority_designations a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id AND d.unit_type=a.authority_kind
 WHERE a.profile_id=_profile_id AND a.municipality_id=_municipality_id AND a.authority_kind=_kind AND a.is_active AND a.urbanism_authorized AND d.is_active
 ORDER BY a.is_primary DESC,a.updated_at DESC,a.id LIMIT 1;
 RETURN result;
 END IF;
 IF EXISTS(SELECT 1 FROM public.municipal_department_leadership_v191 a WHERE a.profile_id=_profile_id AND a.municipality_id=_municipality_id) THEN RETURN NULL; END IF;
 -- Existing urbanism supervisors with formally configured legacy positions
 -- remain compatible until their administrator migrates their designations.
 IF public.profile_operational_area(_profile_id)<>'analise' THEN RETURN NULL; END IF;
 SELECT coalesce(nullif(btrim(tm.position_title),''),nullif(btrim(tm.profile_label),'')) INTO result
 FROM public.tenant_memberships tm WHERE tm.profile_id=_profile_id AND tm.tenant_id=_municipality_id AND tm.is_active AND tm.deleted_at IS NULL
 AND (( _kind='diretoria' AND (lower(coalesce(tm.position_title,'')) ~ '\mdiretor(a)?\M' OR lower(coalesce(tm.profile_label,'')) ~ '\mdiretor(a)?\M'))
 OR (_kind='secretaria' AND (lower(coalesce(tm.position_title,'')) ~ '\msecret[aá]ri[oa]\M' OR lower(coalesce(tm.profile_label,'')) ~ '\msecret[aá]ri[oa]\M'))) ORDER BY tm.updated_at DESC NULLS LAST LIMIT 1;
 RETURN result;
END $function$;
COMMIT;
NOTIFY pgrst,'reload schema';
