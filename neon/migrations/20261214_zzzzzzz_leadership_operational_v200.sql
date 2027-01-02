-- V200: gestão por unidade real, sem promoção automática e competência urbanística explícita.
BEGIN;
ALTER TABLE public.municipal_department_leadership_v191 ADD COLUMN IF NOT EXISTS urbanism_authorized boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS private.municipal_leadership_context_audit_v200(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), municipality_id uuid NOT NULL, profile_id uuid NOT NULL,
 designation_id uuid NOT NULL, from_department_id uuid, to_department_id uuid NOT NULL, event text NOT NULL CHECK(event IN('switch','competence_grant','competence_revoke')), actor_profile_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.municipal_leadership_context_audit_v200 ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.municipal_leadership_context_audit_v200 FROM PUBLIC,anonymous,authenticated;

CREATE OR REPLACE FUNCTION private.is_urbanism_leadership_unit_v200(m uuid,d uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $u$
 SELECT EXISTS(SELECT 1 FROM public.departments u WHERE u.id=d AND u.municipality_id=m AND u.is_active
 AND NOT coalesce(public.is_municipal_ti_department_v1(m,u.id),false)
 AND (upper(btrim(coalesce(u.code,''))) IN ('URB','ANU','SEC-DU','DIR-DU')
 OR (public.operational_area_from_label(u.name)='analise' AND lower(translate(u.name,'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')) ~ '(urbanismo|urbanistic|desenvolvimento urbano)')))
$u$;

REVOKE ALL ON FUNCTION private.is_urbanism_leadership_unit_v200(uuid,uuid) FROM PUBLIC,anonymous,authenticated;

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
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',a.id,'municipalityId',a.municipality_id,'profileId',a.profile_id,'departmentId',a.department_id,'departmentName',d.name,'departmentCode',d.code,'urbanismAuthorized',a.urbanism_authorized AND private.is_urbanism_leadership_unit_v200(a.municipality_id,a.department_id),'urbanismEligible',a.kind IN('diretoria','secretaria') AND private.is_urbanism_leadership_unit_v200(a.municipality_id,a.department_id),'canManage',t.role='prefeitura_supervisor' AND EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles rr ON rr.id=tm.role_id WHERE tm.profile_id=t.id AND tm.tenant_id=a.municipality_id AND tm.is_active AND tm.deleted_at IS NULL AND rr.code::text='prefeitura_supervisor'),'isCurrent',t.role='prefeitura_supervisor' AND t.department_id=d.id AND a.id=coalesce(
 (SELECT c.designation_id FROM private.municipal_leadership_active_context_v200 c JOIN public.municipal_department_leadership_v191 x ON x.id=c.designation_id AND x.is_active WHERE c.profile_id=t.id AND c.municipality_id=t.municipality_id AND c.department_id=t.department_id LIMIT 1),
 (SELECT x.id FROM public.municipal_department_leadership_v191 x WHERE x.profile_id=t.id AND x.municipality_id=t.municipality_id AND x.department_id=t.department_id AND x.is_active AND (d.unit_type NOT IN('secretaria','diretoria') OR (d.unit_type='secretaria' AND x.kind IN('secretaria','secretaria_adjunta')) OR (d.unit_type='diretoria' AND x.kind IN('diretoria','diretoria_adjunta'))) ORDER BY CASE WHEN x.kind='diretoria' THEN 0 WHEN x.kind='secretaria' THEN 1 ELSE 2 END,x.id LIMIT 1)),'kind',a.kind,'isActive',d.is_active AND t.account_status='active' AND t.deleted_at IS NULL AND (d.unit_type NOT IN('secretaria','diretoria') OR (d.unit_type='secretaria' AND a.kind IN('secretaria','secretaria_adjunta')) OR (d.unit_type='diretoria' AND a.kind IN('diretoria','diretoria_adjunta')))) ORDER BY d.name,a.kind),'[]'::jsonb)
 FROM public.municipal_department_leadership_v191 a JOIN public.departments d ON d.id=a.department_id AND d.municipality_id=a.municipality_id JOIN public.profiles t ON t.id=a.profile_id AND t.municipality_id=a.municipality_id
 WHERE a.municipality_id=m AND a.profile_id=p AND a.is_active);
END $function$;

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
 IF changed IS NOT NULL THEN INSERT INTO public.municipal_department_leadership_audit_v191(designation_id,municipality_id,actor_profile_id,event) VALUES(changed,m,actor.id,CASE WHEN enabled THEN 'grant' ELSE 'revoke' END); END IF;
 RETURN public.list_municipal_department_leadership_v191(m,p);
END $function$;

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
 ORDER BY a.updated_at DESC,a.id LIMIT 1;
 IF result IS NOT NULL THEN RETURN result; END IF;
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

CREATE OR REPLACE FUNCTION public.can_supervise_process_analysis(_process_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare
  _actor uuid := public.current_profile_id();
  _actor_role text;
  _actor_municipality uuid;
  _process_municipality uuid;
begin
  if public.is_master() then return true; end if;
  if _actor is null then return false; end if;

  select p.role,p.municipality_id
    into _actor_role,_actor_municipality
  from public.profiles p
  where p.id=_actor
    and p.deleted_at is null
    and p.account_status='active';

  if _actor_role <> 'prefeitura_supervisor' then return false; end if;
  -- New designations authorize supervision only for an expressly designated urbanism director.

  select coalesce(p.municipality_id,p.tenant_id)
    into _process_municipality
  from public.processes p
  where p.id=_process_id;

  return _process_municipality is not null AND _actor_municipality=_process_municipality
     AND (CASE WHEN EXISTS(SELECT 1 FROM public.municipal_authority_designations a WHERE a.profile_id=_actor AND a.municipality_id=_actor_municipality) OR EXISTS(SELECT 1 FROM public.municipal_department_leadership_v191 a WHERE a.profile_id=_actor AND a.municipality_id=_actor_municipality) THEN public._municipal_urbanism_authority_title_v1(_actor,_process_municipality,'diretoria') IS NOT NULL ELSE public.profile_operational_area(_actor)='analise' END);
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_municipal_leadership_urbanism_v200(m uuid,p uuid,designation uuid,enabled boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $grant$
 DECLARE actor public.profiles%rowtype; target public.profiles%rowtype; link public.municipal_department_leadership_v191%rowtype;
 BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.role<>'prefeitura_admin' OR actor.municipality_id IS DISTINCT FROM m OR actor.id=p OR public.has_tenant_access(m) IS DISTINCT FROM true OR enabled IS NULL THEN RAISE EXCEPTION 'Competência restrita ao administrador desta Prefeitura.' USING ERRCODE='42501'; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p AND municipality_id=m AND deleted_at IS NULL FOR UPDATE;
 SELECT * INTO link FROM public.municipal_department_leadership_v191 WHERE id=designation AND profile_id=p AND municipality_id=m AND is_active FOR UPDATE;
 IF target.id IS NULL OR link.id IS NULL THEN RAISE EXCEPTION 'Designação ativa não encontrada.' USING ERRCODE='42501'; END IF;
 IF enabled AND (target.account_status<>'active' OR target.role<>'prefeitura_supervisor' OR link.kind NOT IN('diretoria','secretaria') OR NOT private.is_urbanism_leadership_unit_v200(m,link.department_id)
 OR NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles rr ON rr.id=tm.role_id WHERE tm.profile_id=p AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL AND rr.code::text='prefeitura_supervisor')) THEN RAISE EXCEPTION 'Competência exige titular de Urbanismo com perfil de gestão ativo.' USING ERRCODE='42501'; END IF;
 IF link.urbanism_authorized IS DISTINCT FROM enabled THEN
 UPDATE public.municipal_department_leadership_v191 SET urbanism_authorized=enabled,updated_by=actor.id,updated_at=now() WHERE id=link.id;
 INSERT INTO private.municipal_leadership_context_audit_v200(municipality_id,profile_id,designation_id,from_department_id,to_department_id,event,actor_profile_id) VALUES(m,p,link.id,target.department_id,link.department_id,CASE WHEN enabled THEN 'competence_grant' ELSE 'competence_revoke' END,actor.id);
 END IF;
 RETURN public.list_municipal_department_leadership_v191(m,p);
 END $grant$;

CREATE TABLE IF NOT EXISTS private.municipal_leadership_active_context_v200(
 profile_id uuid PRIMARY KEY, municipality_id uuid NOT NULL, designation_id uuid NOT NULL, department_id uuid NOT NULL, base_department_id uuid, updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.municipal_leadership_active_context_v200 ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.municipal_leadership_active_context_v200 FROM PUBLIC,anonymous,authenticated;

CREATE OR REPLACE FUNCTION private.restore_revoked_leadership_context_v200(p uuid,designation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $restore$
 DECLARE c private.municipal_leadership_active_context_v200%rowtype; target public.profiles%rowtype; fallback public.departments%rowtype;
 BEGIN
 SELECT * INTO c FROM private.municipal_leadership_active_context_v200 WHERE profile_id=p AND designation_id=designation;
 IF c.profile_id IS NULL THEN RETURN; END IF;
 SELECT * INTO target FROM public.profiles WHERE id=p AND municipality_id=c.municipality_id FOR UPDATE;
 IF target.role='prefeitura_supervisor' AND target.department_id=c.department_id THEN
 SELECT * INTO fallback FROM public.departments WHERE id=c.base_department_id AND municipality_id=c.municipality_id AND is_active AND id<>c.department_id;
 UPDATE public.profiles SET department_id=fallback.id,updated_at=now() WHERE id=p AND municipality_id=c.municipality_id;
 UPDATE public.tenant_memberships tm SET department=fallback.name,updated_at=now() FROM public.roles r WHERE r.id=tm.role_id AND r.code::text='prefeitura_supervisor' AND tm.profile_id=p AND tm.tenant_id=c.municipality_id AND tm.is_active AND tm.deleted_at IS NULL;
 END IF;
 DELETE FROM private.municipal_leadership_active_context_v200 x WHERE x.profile_id=p AND x.designation_id=designation;
 END $restore$;

CREATE OR REPLACE FUNCTION private.leadership_revocation_v200() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $revoke$
 BEGIN
 IF OLD.is_active AND NOT NEW.is_active THEN PERFORM private.restore_revoked_leadership_context_v200(OLD.profile_id,OLD.id); END IF;
 RETURN NEW;
 END $revoke$;

CREATE OR REPLACE FUNCTION private.leadership_unit_change_v200() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $unit$
 DECLARE x record;
 BEGIN
 FOR x IN SELECT c.profile_id,c.designation_id FROM private.municipal_leadership_active_context_v200 c JOIN public.municipal_department_leadership_v191 l ON l.id=c.designation_id WHERE c.department_id=NEW.id AND c.municipality_id=NEW.municipality_id AND (NOT NEW.is_active OR (NEW.unit_type='secretaria' AND l.kind NOT IN('secretaria','secretaria_adjunta')) OR (NEW.unit_type='diretoria' AND l.kind NOT IN('diretoria','diretoria_adjunta'))) LOOP
 PERFORM private.restore_revoked_leadership_context_v200(x.profile_id,x.designation_id);
 END LOOP;
 RETURN NEW;
 END $unit$;

REVOKE ALL ON FUNCTION private.restore_revoked_leadership_context_v200(uuid,uuid) FROM PUBLIC,anonymous,authenticated;

REVOKE ALL ON FUNCTION private.leadership_revocation_v200() FROM PUBLIC,anonymous,authenticated;

REVOKE ALL ON FUNCTION private.leadership_unit_change_v200() FROM PUBLIC,anonymous,authenticated;

CREATE OR REPLACE TRIGGER leadership_revocation_v200 AFTER UPDATE OF is_active ON public.municipal_department_leadership_v191 FOR EACH ROW WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active) EXECUTE FUNCTION private.leadership_revocation_v200();

CREATE OR REPLACE TRIGGER leadership_unit_change_v200 AFTER UPDATE OF is_active,unit_type ON public.departments FOR EACH ROW WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active OR OLD.unit_type IS DISTINCT FROM NEW.unit_type) EXECUTE FUNCTION private.leadership_unit_change_v200();

CREATE OR REPLACE FUNCTION public.activate_municipal_leadership_context_v200(designation uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $activate$
 DECLARE actor public.profiles%rowtype; link public.municipal_department_leadership_v191%rowtype; unit public.departments%rowtype;
 BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL FOR UPDATE;
 IF actor.id IS NULL OR actor.role<>'prefeitura_supervisor' OR public.has_tenant_access(actor.municipality_id) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Configure primeiro o perfil institucional de gestão.' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.tenant_memberships tm JOIN public.roles r ON r.id=tm.role_id WHERE tm.profile_id=actor.id AND tm.tenant_id=actor.municipality_id AND tm.is_active AND tm.deleted_at IS NULL AND r.code::text='prefeitura_supervisor') THEN RAISE EXCEPTION 'Perfil de gestão não confirmado.' USING ERRCODE='42501'; END IF;
 SELECT * INTO link FROM public.municipal_department_leadership_v191 WHERE id=designation AND profile_id=actor.id AND municipality_id=actor.municipality_id AND is_active FOR UPDATE;
 SELECT * INTO unit FROM public.departments WHERE id=link.department_id AND municipality_id=actor.municipality_id AND is_active;
 IF link.id IS NULL OR unit.id IS NULL OR (unit.unit_type='secretaria' AND link.kind NOT IN('secretaria','secretaria_adjunta')) OR (unit.unit_type='diretoria' AND link.kind NOT IN('diretoria','diretoria_adjunta')) THEN RAISE EXCEPTION 'Cargo revogado, incompatível ou fora da Prefeitura.' USING ERRCODE='42501'; END IF;
 INSERT INTO private.municipal_leadership_active_context_v200(profile_id,municipality_id,designation_id,department_id,base_department_id) VALUES(actor.id,actor.municipality_id,link.id,unit.id,actor.department_id)
 ON CONFLICT(profile_id) DO UPDATE SET municipality_id=excluded.municipality_id,designation_id=excluded.designation_id,department_id=excluded.department_id,base_department_id=CASE WHEN private.municipal_leadership_active_context_v200.municipality_id=excluded.municipality_id AND private.municipal_leadership_active_context_v200.department_id=actor.department_id THEN private.municipal_leadership_active_context_v200.base_department_id ELSE actor.department_id END,updated_at=now();
 UPDATE public.profiles SET department_id=unit.id,updated_at=now() WHERE id=actor.id AND municipality_id=actor.municipality_id AND role='prefeitura_supervisor';
 UPDATE public.tenant_memberships tm SET department=unit.name,updated_at=now() FROM public.roles r WHERE r.id=tm.role_id AND r.code::text='prefeitura_supervisor' AND tm.profile_id=actor.id AND tm.tenant_id=actor.municipality_id AND tm.is_active AND tm.deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Vínculo institucional não confirmado.' USING ERRCODE='42501'; END IF;
 INSERT INTO private.municipal_leadership_context_audit_v200(municipality_id,profile_id,designation_id,from_department_id,to_department_id,event,actor_profile_id) VALUES(actor.municipality_id,actor.id,link.id,actor.department_id,unit.id,'switch',actor.id);
 RETURN jsonb_build_object('ok',true,'profileId',actor.id,'municipalityId',actor.municipality_id,'departmentId',unit.id,'departmentName',unit.name,'role','prefeitura_supervisor');
 END $activate$;

REVOKE ALL ON FUNCTION public.set_municipal_leadership_urbanism_v200(uuid,uuid,uuid,boolean) FROM PUBLIC,anonymous;

GRANT EXECUTE ON FUNCTION public.set_municipal_leadership_urbanism_v200(uuid,uuid,uuid,boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.activate_municipal_leadership_context_v200(uuid) FROM PUBLIC,anonymous;

GRANT EXECUTE ON FUNCTION public.activate_municipal_leadership_context_v200(uuid) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
