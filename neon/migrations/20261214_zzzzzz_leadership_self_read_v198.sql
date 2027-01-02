-- V198: leitura dos próprios cargos, sem alteração de privilégios.
BEGIN;
CREATE OR REPLACE FUNCTION public.list_municipal_department_leadership_v191(m uuid,p uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $list$
DECLARE actor public.profiles%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.municipality_id IS DISTINCT FROM m OR (actor.role<>'prefeitura_admin' AND actor.id IS DISTINCT FROM p) OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Consulta restrita ao próprio servidor ou à administração da Prefeitura.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles t WHERE t.id=p AND t.municipality_id=m AND t.deleted_at IS NULL) THEN RAISE EXCEPTION 'Servidor fora da Prefeitura.' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'municipalityId',a.municipality_id,'profileId',a.profile_id,'departmentId',a.department_id,'departmentName',d.name,'departmentCode',d.code,'kind',a.kind,'isActive',d.is_active AND t.account_status='active' AND t.deleted_at IS NULL) ORDER BY d.name,a.kind),'[]'::jsonb)
 FROM public.municipal_department_leadership_v191 a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id JOIN public.profiles t ON t.id=a.profile_id AND t.municipality_id=a.municipality_id
 WHERE a.municipality_id=m AND a.profile_id=p AND a.is_active);
END $list$;
COMMIT;
NOTIFY pgrst,'reload schema';
