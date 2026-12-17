-- V205: administrative appointment is the single explicit management grant.
-- Reconcile audited appointments without prior management decisions; never override revocation or grant signing authority.
BEGIN;
CREATE OR REPLACE FUNCTION public.set_municipal_department_leadership_v191(m uuid, p uuid, d uuid, k text, enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE actor public.profiles%rowtype; target public.profiles%rowtype; unit public.departments%rowtype; changed uuid;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.municipality_id IS DISTINCT FROM m OR actor.role<>'prefeitura_admin' OR actor.id=p OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Somente o administrador desta Prefeitura pode designar outros servidores.' USING ERRCODE='42501'; END IF;
 IF k IS NULL OR k NOT IN('diretoria','secretaria','diretoria_adjunta','secretaria_adjunta') OR enabled IS NULL THEN RAISE EXCEPTION 'Tipo de designação inválido.'; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p AND municipality_id=m AND deleted_at IS NULL FOR UPDATE;
 IF target.id IS NULL OR (enabled AND (target.account_status IS DISTINCT FROM 'active' OR target.role NOT IN('prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial'))) THEN RAISE EXCEPTION 'Servidor interno elegível não encontrado.' USING ERRCODE='42501'; END IF;
 SELECT * INTO unit FROM public.departments WHERE id=d AND municipality_id=m;
 IF unit.id IS NULL OR (enabled AND (NOT unit.is_active OR (unit.unit_type='secretaria' AND k NOT IN('secretaria','secretaria_adjunta')) OR (unit.unit_type='diretoria' AND k NOT IN('diretoria','diretoria_adjunta')))) THEN RAISE EXCEPTION 'Selecione uma unidade ativa e um cargo compatível com o organograma da Prefeitura.' USING ERRCODE='42501'; END IF;
 IF enabled THEN
 INSERT INTO public.municipal_department_leadership_v191(municipality_id,profile_id,department_id,kind,updated_by) VALUES(m,p,d,k,actor.id)
 ON CONFLICT(municipality_id,profile_id,department_id,kind) DO UPDATE SET is_active=true,updated_by=actor.id,updated_at=now() WHERE NOT public.municipal_department_leadership_v191.is_active RETURNING id INTO changed;
 ELSE
 UPDATE public.municipal_department_leadership_v191 SET is_active=false,urbanism_authorized=false,updated_by=actor.id,updated_at=now() WHERE municipality_id=m AND profile_id=p AND department_id=d AND kind=k AND is_active RETURNING id INTO changed;
 END IF;
 IF changed IS NOT NULL THEN
  INSERT INTO public.municipal_department_leadership_audit_v191(designation_id,municipality_id,actor_profile_id,event) VALUES(changed,m,actor.id,CASE WHEN enabled THEN 'grant' ELSE 'revoke' END);
  IF enabled AND ((target.role IN('analista','financeiro','fiscal','setor_intersetorial') AND EXISTS(SELECT 1 FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=s.municipality_id AND sd.is_active WHERE s.profile_id=target.id AND s.municipality_id=target.municipality_id AND s.department_id=target.department_id AND s.role_code=target.role AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code)
 AND (SELECT count(*) FROM public.tenant_memberships tm WHERE tm.profile_id=target.id AND tm.tenant_id=target.municipality_id AND tm.is_active AND tm.deleted_at IS NULL)=1
 AND EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles r ON r.id=tm.role_id WHERE tm.profile_id=target.id AND tm.tenant_id=target.municipality_id AND tm.is_active AND tm.deleted_at IS NULL AND r.code::text=target.role)
 AND NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm WHERE tm.profile_id IS NULL AND tm.user_id=target.user_id AND tm.tenant_id=target.municipality_id AND tm.is_active AND tm.deleted_at IS NULL)) OR (target.role='prefeitura_supervisor' AND EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=target.id AND c.municipality_id=m AND c.department_id=target.department_id AND c.base_role IS NOT NULL))) THEN
   PERFORM public.set_municipal_leadership_management_v203(m,p,changed,true);
  END IF;
 END IF;
 RETURN public.list_municipal_department_leadership_v191(m,p);
END $function$;
WITH eligible AS (
 SELECT l.id,l.profile_id,l.municipality_id,last_grant.actor_profile_id
 FROM public.municipal_department_leadership_v191 l
 JOIN public.profiles t ON t.id=l.profile_id AND t.municipality_id=l.municipality_id AND t.account_status='active' AND t.deleted_at IS NULL
 JOIN public.departments d ON d.id=l.department_id AND d.municipality_id=l.municipality_id AND d.is_active
 JOIN LATERAL (SELECT a.actor_profile_id,a.event FROM public.municipal_department_leadership_audit_v191 a WHERE a.designation_id=l.id AND a.municipality_id=l.municipality_id ORDER BY a.created_at DESC,a.id DESC LIMIT 1) last_grant ON last_grant.event='grant'
 JOIN public.profiles administrator ON administrator.id=last_grant.actor_profile_id AND administrator.municipality_id=l.municipality_id AND administrator.role='prefeitura_admin' AND administrator.account_status='active' AND administrator.deleted_at IS NULL AND administrator.id<>t.id
 WHERE l.is_active AND NOT l.management_authorized
 AND NOT EXISTS(SELECT 1 FROM private.municipal_leadership_management_audit_v203 a WHERE a.designation_id=l.id)
 AND (d.unit_type NOT IN('secretaria','diretoria') OR (d.unit_type='secretaria' AND l.kind IN('secretaria','secretaria_adjunta')) OR (d.unit_type='diretoria' AND l.kind IN('diretoria','diretoria_adjunta')))
 AND (t.role IN('analista','financeiro','fiscal','setor_intersetorial') AND EXISTS(SELECT 1 FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=s.municipality_id AND sd.is_active WHERE s.profile_id=t.id AND s.municipality_id=t.municipality_id AND s.department_id=t.department_id AND s.role_code=t.role AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code)
 AND (SELECT count(*) FROM public.tenant_memberships tm WHERE tm.profile_id=t.id AND tm.tenant_id=t.municipality_id AND tm.is_active AND tm.deleted_at IS NULL)=1
 AND EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles r ON r.id=tm.role_id WHERE tm.profile_id=t.id AND tm.tenant_id=t.municipality_id AND tm.is_active AND tm.deleted_at IS NULL AND r.code::text=t.role)
 AND NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm WHERE tm.profile_id IS NULL AND tm.user_id=t.user_id AND tm.tenant_id=t.municipality_id AND tm.is_active AND tm.deleted_at IS NULL))
), granted AS (
 UPDATE public.municipal_department_leadership_v191 l SET management_authorized=true,updated_by=e.actor_profile_id,updated_at=now()
 FROM eligible e WHERE l.id=e.id AND l.is_active AND NOT l.management_authorized
 RETURNING l.id,l.municipality_id,l.profile_id,l.updated_by
)
INSERT INTO private.municipal_leadership_management_audit_v203(municipality_id,profile_id,designation_id,actor_profile_id,event)
SELECT municipality_id,profile_id,id,updated_by,'grant' FROM granted;
COMMIT;
NOTIFY pgrst,'reload schema';
