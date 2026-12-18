-- V214: personnel with multiple authorized assignments act only in their current operational context.
-- A TI grant never authorizes document confirmation. A separate, active unit assignment is required for a TI-linked employee.
CREATE OR REPLACE FUNCTION private.license_unit_confirmation_allowed_v213(m uuid, rid uuid, actor uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
 SELECT actor=public.current_profile_id() AND public.has_tenant_access(m) IS TRUE AND EXISTS(
 SELECT 1 FROM public.municipal_license_requests_v97 r JOIN public.profiles p ON p.id=actor AND p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL AND p.department_id=r.review_department_id
 JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=m AND d.is_active
 WHERE r.id=rid AND r.municipality_id=m AND r.status='retorno' AND r.approved_by IS NULL AND r.issued_at IS NULL
 AND p.role IN('setor_intersetorial','analista','fiscal','prefeitura_supervisor') AND NOT coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false) AND public.municipal_ti_active_sector_v1(m,p.id) IS NULL
 AND NOT EXISTS(SELECT 1 FROM public.municipal_ti_effective_grants_v1(m,p.id))
 AND (NOT public.municipal_ti_support_v1(m,p.id) OR EXISTS(SELECT 1 FROM public.municipal_staff_assignments sa WHERE sa.municipality_id=m AND sa.profile_id=p.id AND sa.department_id=r.review_department_id AND sa.role_code=p.role AND sa.is_active))
 AND EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles rr ON rr.id=tm.role_id WHERE tm.tenant_id=m AND tm.profile_id=p.id AND tm.is_active AND tm.deleted_at IS NULL AND rr.code::text=p.role)
 AND EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) s WHERE s.profile_id=p.id AND s.department_id=r.review_department_id AND s.role_code=p.role)
 AND p.id IS DISTINCT FROM r.author_id AND p.id IS DISTINCT FROM r.reviewer_id AND p.id IS DISTINCT FROM r.authority_id
 AND NOT private.license_technical_participant_v212(m,r.id,p.id)
 AND private.license_protocol_origin_v212(m,r.id) AND NOT private.license_technical_participant_v212(m,r.id,r.author_id)
 AND NOT private.license_administrative_origin_confirmed_v212(m,r.id,r.author_id,r.applicant))
$function$;
NOTIFY pgrst,'reload schema';
