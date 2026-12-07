BEGIN;
CREATE OR REPLACE FUNCTION public.list_municipal_identity_badges_v1(_municipality_id uuid, _profile_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE actor public.profiles%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.municipality_id IS DISTINCT FROM _municipality_id OR coalesce(cardinality(_profile_ids),0)>100 OR coalesce(cardinality(_profile_ids),0)=0 OR (actor.role<>'prefeitura_admin' AND NOT public.municipal_ti_shared_grant_v1(_municipality_id,'servidores',false) AND EXISTS(SELECT 1 FROM unnest(_profile_ids) i WHERE i IS DISTINCT FROM actor.id)) THEN RAISE EXCEPTION 'Consulta institucional fora do escopo.'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object(
 'profileId',p.id,'municipalityId',p.municipality_id,
 'departmentId',CASE WHEN p.role='prefeitura_admin' THEN NULL ELSE coalesce(primary_unit.id,fixed_unit.id,department.id) END,
 'code',CASE WHEN p.role='prefeitura_admin' THEN 'ADM-PREF' ELSE coalesce(nullif(btrim(primary_unit.code),''),nullif(btrim(fixed_unit.code),''),nullif(btrim(department.code),''),CASE p.role WHEN 'prefeitura_supervisor' THEN 'SUP' WHEN 'analista' THEN 'ANL' WHEN 'financeiro' THEN 'FIN' WHEN 'fiscal' THEN 'FISC' WHEN 'setor_intersetorial' THEN 'SERV' END) END,
 'name',CASE WHEN p.role='prefeitura_admin' THEN 'Administrador da Prefeitura' WHEN coalesce(nullif(btrim(primary_unit.code),''),nullif(btrim(fixed_unit.code),''),nullif(btrim(department.code),'')) IS NOT NULL THEN coalesce(primary_unit.name,fixed_unit.name,department.name) ELSE (CASE p.role WHEN 'prefeitura_supervisor' THEN 'Supervisão municipal' WHEN 'analista' THEN 'Analista técnico' WHEN 'financeiro' THEN 'Financeiro' WHEN 'fiscal' THEN 'Fiscalização' WHEN 'setor_intersetorial' THEN 'Servidor administrativo' END)||' — lotação ou sigla a regularizar no organograma' END,
 'kind',CASE WHEN p.role='prefeitura_admin' THEN 'administrador_municipal' WHEN coalesce(nullif(btrim(primary_unit.code),''),nullif(btrim(fixed_unit.code),''),nullif(btrim(department.code),'')) IS NULL THEN 'perfil_sem_sigla_oficial' ELSE coalesce(primary_unit.unit_type,fixed_unit.unit_type,department.unit_type,'') END,
 'fixed',p.role='prefeitura_admin' OR primary_unit.id IS NOT NULL OR fixed_unit.id IS NOT NULL,'authority',p.role<>'prefeitura_admin' AND primary_unit.id IS NOT NULL) ORDER BY p.id),'[]'::jsonb)
 FROM public.profiles p
 LEFT JOIN public.departments department ON department.id=p.department_id AND department.municipality_id=p.municipality_id AND department.is_active
 LEFT JOIN LATERAL(SELECT d.* FROM public.municipal_authority_designations a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id AND d.unit_type=a.authority_kind WHERE a.profile_id=p.id AND a.municipality_id=p.municipality_id AND a.is_active AND a.is_primary AND d.is_active LIMIT 1) primary_unit ON true
 LEFT JOIN LATERAL(SELECT d.* FROM public.municipal_staff_identity_primary f JOIN public.departments d ON d.id=f.department_id AND d.municipality_id=f.municipality_id AND d.is_active WHERE f.profile_id=p.id AND f.municipality_id=p.municipality_id AND (p.department_id=f.department_id OR EXISTS(SELECT 1 FROM public.municipal_staff_assignments a WHERE a.profile_id=p.id AND a.municipality_id=p.municipality_id AND a.department_id=f.department_id AND a.is_active)) LIMIT 1) fixed_unit ON true
 WHERE p.id=ANY(_profile_ids) AND p.municipality_id=_municipality_id AND p.deleted_at IS NULL AND p.role IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial'));
END $function$;
COMMIT;
