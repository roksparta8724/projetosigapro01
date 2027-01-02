-- V203: optional management grants for operational staff. Legacy supervisors retain V200 behavior.
-- No role promotion, data backfill or signature grant at migration time.
BEGIN;
ALTER TABLE public.municipal_department_leadership_v191 ADD COLUMN IF NOT EXISTS management_authorized boolean NOT NULL DEFAULT false;

ALTER TABLE private.municipal_leadership_active_context_v200 ADD COLUMN IF NOT EXISTS base_role text CHECK(base_role IN('analista','financeiro','fiscal','setor_intersetorial'));

CREATE TABLE IF NOT EXISTS private.municipal_leadership_management_audit_v203(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),municipality_id uuid NOT NULL,profile_id uuid NOT NULL,designation_id uuid NOT NULL,actor_profile_id uuid NOT NULL,event text NOT NULL CHECK(event IN('grant','revoke')),created_at timestamptz NOT NULL DEFAULT now());

ALTER TABLE private.municipal_leadership_management_audit_v203 ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.municipal_leadership_management_audit_v203 FROM PUBLIC,anonymous,authenticated;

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
 IF v_target=v_actor AND v_target_role='prefeitura_supervisor' AND NOT EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=v_target AND c.municipality_id=v_municipality AND c.department_id=v_current_department AND c.base_role IS NOT NULL) THEN RETURN '[]'::jsonb; END IF;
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

CREATE OR REPLACE FUNCTION public.list_municipal_department_leadership_v191(m uuid, p uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE actor public.profiles%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.municipality_id IS DISTINCT FROM m OR (actor.role<>'prefeitura_admin' AND actor.id IS DISTINCT FROM p) OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Consulta restrita ao próprio servidor ou à administração da Prefeitura.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles t WHERE t.id=p AND t.municipality_id=m AND t.deleted_at IS NULL) THEN RAISE EXCEPTION 'Servidor fora da Prefeitura.' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'municipalityId',a.municipality_id,'profileId',a.profile_id,'departmentId',a.department_id,'departmentName',d.name,'departmentCode',d.code,'urbanismAuthorized',a.urbanism_authorized AND private.is_urbanism_leadership_unit_v200(a.municipality_id,a.department_id),'urbanismEligible',a.kind IN('diretoria','secretaria') AND private.is_urbanism_leadership_unit_v200(a.municipality_id,a.department_id),'managementAuthorized',a.management_authorized,'canConfigureMixed',((t.role IN('analista','financeiro','fiscal','setor_intersetorial') AND EXISTS(SELECT 1 FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=s.municipality_id AND sd.is_active WHERE s.profile_id=t.id AND s.municipality_id=t.municipality_id AND s.department_id=t.department_id AND s.role_code=t.role AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code)) OR (t.role='prefeitura_supervisor' AND EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=t.id AND c.municipality_id=t.municipality_id AND c.department_id=t.department_id AND c.base_role IS NOT NULL))),'canManage',(((t.role='prefeitura_supervisor' AND EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles rr ON rr.id=tm.role_id WHERE tm.profile_id=t.id AND tm.tenant_id=a.municipality_id AND tm.is_active AND tm.deleted_at IS NULL AND rr.code::text='prefeitura_supervisor')) AND (NOT (t.role='prefeitura_supervisor' AND EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=t.id AND c.municipality_id=t.municipality_id AND c.department_id=t.department_id AND c.base_role IS NOT NULL)) OR a.management_authorized)) OR (a.management_authorized AND (t.role IN('analista','financeiro','fiscal','setor_intersetorial') AND EXISTS(SELECT 1 FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=s.municipality_id AND sd.is_active WHERE s.profile_id=t.id AND s.municipality_id=t.municipality_id AND s.department_id=t.department_id AND s.role_code=t.role AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code)))),'isCurrent',t.role='prefeitura_supervisor' AND t.department_id=d.id AND a.id=coalesce(
 (SELECT c.designation_id FROM private.municipal_leadership_active_context_v200 c JOIN public.municipal_department_leadership_v191 x ON x.id=c.designation_id AND x.is_active WHERE c.profile_id=t.id AND c.municipality_id=t.municipality_id AND c.department_id=t.department_id LIMIT 1),
 (SELECT x.id FROM public.municipal_department_leadership_v191 x WHERE x.profile_id=t.id AND x.municipality_id=t.municipality_id AND x.department_id=t.department_id AND x.is_active AND (d.unit_type NOT IN('secretaria','diretoria') OR (d.unit_type='secretaria' AND x.kind IN('secretaria','secretaria_adjunta')) OR (d.unit_type='diretoria' AND x.kind IN('diretoria','diretoria_adjunta'))) ORDER BY CASE WHEN x.kind='diretoria' THEN 0 WHEN x.kind='secretaria' THEN 1 ELSE 2 END,x.id LIMIT 1)),'kind',a.kind,'isActive',d.is_active AND t.account_status='active' AND t.deleted_at IS NULL AND (d.unit_type NOT IN('secretaria','diretoria') OR (d.unit_type='secretaria' AND a.kind IN('secretaria','secretaria_adjunta')) OR (d.unit_type='diretoria' AND a.kind IN('diretoria','diretoria_adjunta')))) ORDER BY d.name,a.kind),'[]'::jsonb)
 FROM public.municipal_department_leadership_v191 a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id JOIN public.profiles t ON t.id=a.profile_id AND t.municipality_id=a.municipality_id
 WHERE a.municipality_id=m AND a.profile_id=p AND a.is_active);
END $function$;

CREATE OR REPLACE FUNCTION private.enter_mixed_management_v203(p uuid,m uuid,unit_name text,original_role text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $enter203$
DECLARE supervisor_id uuid; membership_id uuid;
BEGIN
 IF original_role NOT IN('analista','financeiro','fiscal','setor_intersetorial') THEN RAISE EXCEPTION 'Papel operacional inválido.' USING ERRCODE='42501'; END IF;
 IF (SELECT count(*) FROM public.tenant_memberships tm WHERE tm.profile_id=p AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL)<>1
 OR NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles r ON r.id=tm.role_id WHERE tm.profile_id=p AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL AND r.code::text=original_role)
 OR EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.profiles x ON x.id=p AND x.user_id=tm.user_id WHERE tm.profile_id IS NULL AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL) THEN RAISE EXCEPTION 'Vínculo institucional ambíguo; solicite revisão do cadastro.' USING ERRCODE='42501'; END IF;
 SELECT id INTO STRICT supervisor_id FROM public.roles WHERE code::text='prefeitura_supervisor';
 SELECT id INTO membership_id FROM public.tenant_memberships WHERE profile_id=p AND tenant_id=m AND role_id=supervisor_id ORDER BY updated_at DESC NULLS LAST,id LIMIT 1 FOR UPDATE;
 UPDATE public.profiles SET role='prefeitura_supervisor',updated_at=now() WHERE id=p AND municipality_id=m AND role=original_role AND account_status='active' AND deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Perfil operacional não confirmado.' USING ERRCODE='42501'; END IF;
 UPDATE public.tenant_memberships SET is_active=false,deleted_at=now(),updated_at=now() WHERE profile_id=p AND tenant_id=m AND role_id<>supervisor_id AND is_active AND deleted_at IS NULL;
 IF membership_id IS NULL THEN INSERT INTO public.tenant_memberships(profile_id,tenant_id,role_id,department,is_active) VALUES(p,m,supervisor_id,unit_name,true);
 ELSE UPDATE public.tenant_memberships SET department=unit_name,is_active=true,deleted_at=NULL,updated_at=now() WHERE id=membership_id; END IF;
END $enter203$;

CREATE OR REPLACE FUNCTION public.set_municipal_leadership_management_v203(m uuid,p uuid,designation uuid,enabled boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $grant203$
DECLARE actor public.profiles%rowtype; t public.profiles%rowtype; a public.municipal_department_leadership_v191%rowtype; d public.departments%rowtype;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.role<>'prefeitura_admin' OR actor.municipality_id IS DISTINCT FROM m OR actor.id=p OR public.has_tenant_access(m) IS DISTINCT FROM true OR enabled IS NULL THEN RAISE EXCEPTION 'Gestão restrita ao administrador desta Prefeitura.' USING ERRCODE='42501'; END IF;
 SELECT * INTO t FROM public.profiles WHERE id=p AND municipality_id=m AND deleted_at IS NULL AND account_status='active' FOR UPDATE;
 SELECT * INTO a FROM public.municipal_department_leadership_v191 WHERE id=designation AND profile_id=p AND municipality_id=m AND is_active FOR UPDATE;
 IF t.id IS NULL OR a.id IS NULL THEN RAISE EXCEPTION 'Designação ativa não encontrada.' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM public.departments WHERE id=a.department_id AND municipality_id=m AND is_active;
 IF enabled AND (d.id IS NULL OR (d.unit_type='secretaria' AND a.kind NOT IN('secretaria','secretaria_adjunta')) OR (d.unit_type='diretoria' AND a.kind NOT IN('diretoria','diretoria_adjunta')) OR NOT ((t.role IN('analista','financeiro','fiscal','setor_intersetorial') AND EXISTS(SELECT 1 FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=s.municipality_id AND sd.is_active WHERE s.profile_id=t.id AND s.municipality_id=t.municipality_id AND s.department_id=t.department_id AND s.role_code=t.role AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code)) OR (t.role='prefeitura_supervisor' AND EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=t.id AND c.municipality_id=t.municipality_id AND c.department_id=t.department_id AND c.base_role IS NOT NULL)))) THEN RAISE EXCEPTION 'Configure uma lotação operacional ativa antes de habilitar gestão alternável.' USING ERRCODE='42501'; END IF;
 IF a.management_authorized IS DISTINCT FROM enabled THEN
  UPDATE public.municipal_department_leadership_v191 SET management_authorized=enabled,urbanism_authorized=CASE WHEN enabled THEN urbanism_authorized ELSE false END,updated_by=actor.id,updated_at=now() WHERE id=a.id;
  INSERT INTO private.municipal_leadership_management_audit_v203(municipality_id,profile_id,designation_id,actor_profile_id,event) VALUES(m,p,a.id,actor.id,CASE WHEN enabled THEN 'grant' ELSE 'revoke' END);
 END IF;
 RETURN public.list_municipal_department_leadership_v191(m,p);
END $grant203$;

CREATE OR REPLACE FUNCTION public.activate_municipal_leadership_context_v200(designation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
 DECLARE actor public.profiles%rowtype; link public.municipal_department_leadership_v191%rowtype; unit public.departments%rowtype; base_role_value text; entering boolean;
 BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL FOR UPDATE;
 IF actor.id IS NULL OR actor.role NOT IN('prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') OR public.has_tenant_access(actor.municipality_id) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Configure primeiro o perfil institucional de gestão.' USING ERRCODE='42501'; END IF;
 entering:=actor.role<>'prefeitura_supervisor';
 SELECT c.base_role INTO base_role_value FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=actor.id AND c.municipality_id=actor.municipality_id AND c.department_id=actor.department_id;
 IF NOT entering AND NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles r ON r.id=tm.role_id WHERE tm.profile_id=actor.id AND tm.tenant_id=actor.municipality_id AND tm.is_active AND tm.deleted_at IS NULL AND r.code::text='prefeitura_supervisor') THEN RAISE EXCEPTION 'Perfil de gestão não confirmado.' USING ERRCODE='42501'; END IF;
 SELECT * INTO link FROM public.municipal_department_leadership_v191 WHERE id=designation AND profile_id=actor.id AND municipality_id=actor.municipality_id AND is_active FOR UPDATE;
 SELECT * INTO unit FROM public.departments WHERE id=link.department_id AND municipality_id=actor.municipality_id AND is_active;
 IF link.id IS NULL OR unit.id IS NULL OR (unit.unit_type='secretaria' AND link.kind NOT IN('secretaria','secretaria_adjunta')) OR (unit.unit_type='diretoria' AND link.kind NOT IN('diretoria','diretoria_adjunta')) THEN RAISE EXCEPTION 'Cargo revogado, incompatível ou fora da Prefeitura.' USING ERRCODE='42501'; END IF;
 IF (entering OR base_role_value IS NOT NULL) AND NOT link.management_authorized THEN RAISE EXCEPTION 'Gestão não autorizada para este cargo.' USING ERRCODE='42501'; END IF;
 IF entering THEN
  IF NOT EXISTS(SELECT 1 FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=s.municipality_id AND sd.is_active WHERE s.profile_id=actor.id AND s.municipality_id=actor.municipality_id AND s.department_id=actor.department_id AND s.role_code=actor.role AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code) THEN RAISE EXCEPTION 'Lotação operacional de origem não confirmada.' USING ERRCODE='42501'; END IF;
  PERFORM private.enter_mixed_management_v203(actor.id,actor.municipality_id,unit.name,actor.role);
  base_role_value:=actor.role;
 END IF;
 INSERT INTO private.municipal_leadership_active_context_v200(profile_id,municipality_id,designation_id,department_id,base_department_id,base_role) VALUES(actor.id,actor.municipality_id,link.id,unit.id,actor.department_id,base_role_value)
 ON CONFLICT(profile_id) DO UPDATE SET municipality_id=excluded.municipality_id,designation_id=excluded.designation_id,department_id=excluded.department_id,base_department_id=CASE WHEN NOT entering AND private.municipal_leadership_active_context_v200.municipality_id=excluded.municipality_id AND private.municipal_leadership_active_context_v200.department_id=actor.department_id THEN private.municipal_leadership_active_context_v200.base_department_id ELSE actor.department_id END,base_role=excluded.base_role,updated_at=now();
 UPDATE public.profiles SET department_id=unit.id,updated_at=now() WHERE id=actor.id AND municipality_id=actor.municipality_id AND role='prefeitura_supervisor';
 UPDATE public.tenant_memberships tm SET department=unit.name,updated_at=now() FROM public.roles r WHERE r.id=tm.role_id AND r.code::text='prefeitura_supervisor' AND tm.profile_id=actor.id AND tm.tenant_id=actor.municipality_id AND tm.is_active AND tm.deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Vínculo institucional não confirmado.' USING ERRCODE='42501'; END IF;
 INSERT INTO private.municipal_leadership_context_audit_v200(municipality_id,profile_id,designation_id,from_department_id,to_department_id,event,actor_profile_id) VALUES(actor.municipality_id,actor.id,link.id,actor.department_id,unit.id,'switch',actor.id);
 RETURN jsonb_build_object('ok',true,'profileId',actor.id,'municipalityId',actor.municipality_id,'departmentId',unit.id,'departmentName',unit.name,'role','prefeitura_supervisor');
 END $function$;

CREATE OR REPLACE FUNCTION public.activate_municipal_staff_assignment_v1(_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
 v_actor uuid := public.current_profile_id();
 v_profile public.profiles%rowtype;
 v_assignment record;
 v_previous_role text;
 v_previous_department uuid;
 v_mixed boolean;
BEGIN
 IF v_actor IS NULL THEN RAISE EXCEPTION 'Sessão não autenticada'; END IF;
 SELECT * INTO v_profile FROM public.profiles
 WHERE id=v_actor AND account_status='active' AND deleted_at IS NULL FOR UPDATE;
 v_mixed:=v_profile.role='prefeitura_supervisor' AND EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=v_actor AND c.municipality_id=v_profile.municipality_id AND c.department_id=v_profile.department_id AND c.base_role IS NOT NULL);
 IF v_profile.id IS NULL OR (v_profile.role NOT IN('analista','financeiro','fiscal','setor_intersetorial') AND NOT coalesce(v_mixed,false)) OR public.has_tenant_access(v_profile.municipality_id) IS DISTINCT FROM true THEN
   RAISE EXCEPTION 'A troca é exclusiva de funcionário operacional autorizado';
 END IF;
 SELECT a.id,a.municipality_id,a.profile_id,a.department_id,a.role_code,
        d.name AS department_name
 INTO v_assignment
 FROM public.municipal_staff_assignments a
 JOIN public.departments d ON d.id=a.department_id
 AND d.municipality_id=a.municipality_id AND d.is_active
 WHERE a.id=_assignment_id AND a.profile_id=v_actor
   AND a.municipality_id=v_profile.municipality_id AND a.is_active;
 IF v_assignment.id IS NULL THEN RAISE EXCEPTION 'Lotação não autorizada ou revogada'; END IF;
 v_previous_role:=v_profile.role;
 v_previous_department:=v_profile.department_id;
 IF v_mixed THEN UPDATE public.profiles SET role=v_assignment.role_code,updated_at=now() WHERE id=v_actor AND municipality_id=v_profile.municipality_id AND role='prefeitura_supervisor'; END IF;
 PERFORM public._apply_staff_context_v1(v_actor,v_profile.municipality_id,v_assignment.department_id,v_assignment.role_code);
 IF v_mixed THEN DELETE FROM private.municipal_leadership_active_context_v200 WHERE profile_id=v_actor AND municipality_id=v_profile.municipality_id; END IF;
 INSERT INTO public.municipal_staff_assignment_audit(
   municipality_id,profile_id,actor_profile_id,assignment_id,event,
   from_department_id,to_department_id,from_role,to_role)
 VALUES(v_profile.municipality_id,v_actor,v_actor,v_assignment.id,'switch',
        v_previous_department,v_assignment.department_id,
        v_previous_role,v_assignment.role_code);
 RETURN jsonb_build_object('ok',true,'profileId',v_actor,
   'municipalityId',v_profile.municipality_id,'departmentId',v_assignment.department_id,
   'departmentName',v_assignment.department_name,
   'role',v_assignment.role_code);
END;
$function$;

CREATE OR REPLACE FUNCTION private.restore_revoked_leadership_context_v200(p uuid, designation uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
 DECLARE c private.municipal_leadership_active_context_v200%rowtype; target public.profiles%rowtype; fallback public.departments%rowtype; operational record;
 BEGIN
 SELECT * INTO c FROM private.municipal_leadership_active_context_v200 WHERE profile_id=p AND designation_id=designation;
 IF c.profile_id IS NULL THEN RETURN; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p AND municipality_id=c.municipality_id FOR UPDATE;
 IF target.role='prefeitura_supervisor' AND target.department_id=c.department_id AND c.base_role IS NOT NULL THEN
  SELECT s.department_id,s.role_code INTO operational FROM public.municipal_staff_assignments s JOIN public.departments sd ON sd.id=s.department_id AND sd.municipality_id=s.municipality_id AND sd.is_active WHERE s.profile_id=p AND s.municipality_id=c.municipality_id AND s.is_active AND public._staff_role_for_department_v1(sd.name)=s.role_code ORDER BY (s.department_id=c.base_department_id AND s.role_code=c.base_role) DESC,s.created_at,s.id LIMIT 1;
  IF target.account_status='active' AND target.deleted_at IS NULL AND operational.department_id IS NOT NULL THEN
   UPDATE public.profiles SET role=operational.role_code,updated_at=now() WHERE id=p AND municipality_id=c.municipality_id;
   PERFORM public._apply_staff_context_v1(p,c.municipality_id,operational.department_id,operational.role_code);
  ELSE
   UPDATE public.profiles SET role=c.base_role,department_id=NULL,updated_at=now() WHERE id=p AND municipality_id=c.municipality_id;
   UPDATE public.tenant_memberships SET is_active=false,deleted_at=now(),updated_at=now() WHERE profile_id=p AND tenant_id=c.municipality_id AND is_active AND deleted_at IS NULL;
  END IF;
 ELSIF target.role='prefeitura_supervisor' AND target.department_id=c.department_id THEN
 SELECT * INTO fallback FROM public.departments WHERE id=c.base_department_id AND municipality_id=c.municipality_id AND is_active AND id<>c.department_id;
 UPDATE public.profiles SET department_id=fallback.id,updated_at=now() WHERE id=p AND municipality_id=c.municipality_id;
 UPDATE public.tenant_memberships tm SET department=fallback.name,updated_at=now() FROM public.roles r WHERE r.id=tm.role_id AND r.code::text='prefeitura_supervisor' AND tm.profile_id=p AND tm.tenant_id=c.municipality_id AND tm.is_active AND tm.deleted_at IS NULL;
 END IF;
 DELETE FROM private.municipal_leadership_active_context_v200 x WHERE x.profile_id=p AND x.designation_id=designation;
 END $function$;

CREATE OR REPLACE FUNCTION public.set_municipal_leadership_urbanism_v200(m uuid, p uuid, designation uuid, enabled boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
 DECLARE actor public.profiles%rowtype; target public.profiles%rowtype; link public.municipal_department_leadership_v191%rowtype;
 BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.role<>'prefeitura_admin' OR actor.municipality_id IS DISTINCT FROM m OR actor.id=p OR public.has_tenant_access(m) IS DISTINCT FROM true OR enabled IS NULL THEN RAISE EXCEPTION 'Competência restrita ao administrador desta Prefeitura.' USING ERRCODE='42501'; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p AND municipality_id=m AND deleted_at IS NULL FOR UPDATE;
 SELECT * INTO link FROM public.municipal_department_leadership_v191 WHERE id=designation AND profile_id=p AND municipality_id=m AND is_active FOR UPDATE;
 IF target.id IS NULL OR link.id IS NULL THEN RAISE EXCEPTION 'Designação ativa não encontrada.' USING ERRCODE='42501'; END IF;
 IF enabled AND (target.account_status<>'active' OR (target.role<>'prefeitura_supervisor' AND NOT (target.role IN('analista','financeiro','fiscal','setor_intersetorial') AND link.management_authorized)) OR link.kind NOT IN('diretoria','secretaria') OR NOT private.is_urbanism_leadership_unit_v200(m,link.department_id)
 OR (NOT link.management_authorized AND (EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=target.id AND c.municipality_id=target.municipality_id AND c.department_id=target.department_id AND c.base_role IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles rr ON rr.id=tm.role_id WHERE tm.profile_id=p AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL AND rr.code::text='prefeitura_supervisor')))) THEN RAISE EXCEPTION 'Competência exige titular de Urbanismo com perfil de gestão ativo.' USING ERRCODE='42501'; END IF;
 IF link.urbanism_authorized IS DISTINCT FROM enabled THEN
 UPDATE public.municipal_department_leadership_v191 SET urbanism_authorized=enabled,updated_by=actor.id,updated_at=now() WHERE id=link.id;
 INSERT INTO private.municipal_leadership_context_audit_v200(municipality_id,profile_id,designation_id,from_department_id,to_department_id,event,actor_profile_id) VALUES(m,p,link.id,target.department_id,link.department_id,CASE WHEN enabled THEN 'competence_grant' ELSE 'competence_revoke' END,actor.id);
 END IF;
 RETURN public.list_municipal_department_leadership_v191(m,p);
 END $function$;

CREATE OR REPLACE FUNCTION private.clear_revoked_management_v203() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $before203$ BEGIN IF NOT NEW.is_active THEN NEW.management_authorized:=false; NEW.urbanism_authorized:=false; END IF; RETURN NEW; END $before203$;

CREATE OR REPLACE FUNCTION private.restore_revoked_management_v203() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $after203$ BEGIN IF OLD.management_authorized AND NOT NEW.management_authorized AND EXISTS(SELECT 1 FROM private.municipal_leadership_active_context_v200 c WHERE c.profile_id=OLD.profile_id AND c.designation_id=OLD.id AND c.base_role IS NOT NULL) THEN PERFORM private.restore_revoked_leadership_context_v200(OLD.profile_id,OLD.id); END IF; RETURN NEW; END $after203$;

REVOKE ALL ON FUNCTION private.enter_mixed_management_v203(uuid,uuid,text,text) FROM PUBLIC,anonymous,authenticated;

REVOKE ALL ON FUNCTION private.clear_revoked_management_v203() FROM PUBLIC,anonymous,authenticated;

REVOKE ALL ON FUNCTION private.restore_revoked_management_v203() FROM PUBLIC,anonymous,authenticated;

REVOKE ALL ON FUNCTION public.set_municipal_leadership_management_v203(uuid,uuid,uuid,boolean) FROM PUBLIC,anonymous;

GRANT EXECUTE ON FUNCTION public.set_municipal_leadership_management_v203(uuid,uuid,uuid,boolean) TO authenticated;

CREATE OR REPLACE TRIGGER leadership_clear_management_v203 BEFORE UPDATE OF is_active ON public.municipal_department_leadership_v191 FOR EACH ROW EXECUTE FUNCTION private.clear_revoked_management_v203();

CREATE OR REPLACE TRIGGER leadership_restore_management_v203 AFTER UPDATE OF management_authorized ON public.municipal_department_leadership_v191 FOR EACH ROW WHEN (OLD.management_authorized IS DISTINCT FROM NEW.management_authorized) EXECUTE FUNCTION private.restore_revoked_management_v203();
COMMIT;
NOTIFY pgrst,'reload schema';
