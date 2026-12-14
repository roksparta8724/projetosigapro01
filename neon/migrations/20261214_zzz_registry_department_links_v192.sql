-- V192: diretório municipal, vínculos existentes e sem alteração de permissões.
BEGIN;
CREATE OR REPLACE FUNCTION public.list_municipal_registry_department_links_v192(m uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $links$
DECLARE actor public.profiles%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF actor.id IS NULL OR actor.municipality_id IS DISTINCT FROM m OR NOT (coalesce(public.can_manage_municipality(m),false) OR coalesce(public.municipal_ti_shared_grant_v1(m,'servidores',false),false)) THEN
 RAISE EXCEPTION 'Consulta restrita ao cadastro autorizado da Prefeitura.' USING ERRCODE='42501';
 END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('profileId',l.profile_id,'departmentId',l.department_id) ORDER BY l.profile_id,l.department_id),'[]'::jsonb)
 FROM (
 SELECT p.id AS profile_id,p.department_id FROM public.profiles p WHERE p.municipality_id=m AND p.deleted_at IS NULL
 UNION SELECT a.profile_id,a.department_id FROM public.municipal_staff_assignments a WHERE a.municipality_id=m AND a.is_active
 UNION SELECT a.profile_id,a.department_id FROM public.municipal_authority_designations a WHERE a.municipality_id=m AND a.is_active
 UNION SELECT a.profile_id,a.department_id FROM public.municipal_department_leadership_v191 a WHERE a.municipality_id=m AND a.is_active
 ) l JOIN public.profiles p ON p.id=l.profile_id AND p.municipality_id=m AND p.deleted_at IS NULL
 JOIN public.departments d ON d.id=l.department_id AND d.municipality_id=m AND d.is_active
 WHERE p.role NOT IN ('master_admin','master_ops','admin_master'));
END $links$;
REVOKE ALL ON FUNCTION public.list_municipal_registry_department_links_v192(uuid) FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION public.list_municipal_registry_department_links_v192(uuid) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
