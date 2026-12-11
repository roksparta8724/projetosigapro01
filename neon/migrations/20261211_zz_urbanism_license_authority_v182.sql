-- V182: the licensing authority follows the existing municipal Urbanism designation.
-- No fixture IDs, user grants, legal-policy changes, or historical rewrites.
BEGIN;
CREATE OR REPLACE FUNCTION private.license_urbanism_authority_v182(m uuid, authority uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public,private SET row_security TO off AS $eligible$
 SELECT EXISTS(SELECT 1 FROM public.profiles p
 WHERE p.id=authority AND p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL
 AND p.role='prefeitura_supervisor'
 AND NOT coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false)
 AND (public._municipal_urbanism_authority_title_v1(p.id,m,'diretoria') IS NOT NULL
 OR public._municipal_urbanism_authority_title_v1(p.id,m,'secretaria') IS NOT NULL))
$eligible$;
REVOKE ALL ON FUNCTION private.license_urbanism_authority_v182(uuid,uuid) FROM PUBLIC,anonymous,authenticated;
CREATE TABLE IF NOT EXISTS private.license_authority_audit_v182(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 request_id uuid NOT NULL REFERENCES public.municipal_license_requests_v97(id),
 previous_authority_id uuid REFERENCES public.profiles(id),
 new_authority_id uuid NOT NULL REFERENCES public.profiles(id),
 actor_profile_id uuid REFERENCES public.profiles(id),
 database_actor text NOT NULL DEFAULT session_user,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 5 AND 5000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE private.license_authority_audit_v182 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.license_authority_audit_v182 FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE FUNCTION private.guard_license_authority_v182()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $guard$
DECLARE reason_text text;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NOT private.license_urbanism_authority_v182(NEW.municipality_id,NEW.authority_id) THEN RAISE EXCEPTION 'Configure a autoridade competente de Urbanismo.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.authority_id IS DISTINCT FROM OLD.authority_id THEN
  IF NOT private.license_urbanism_authority_v182(NEW.municipality_id,NEW.authority_id) OR NEW.authority_id=NEW.author_id OR NEW.authority_id=NEW.reviewer_id THEN RAISE EXCEPTION 'Autoridade de Urbanismo distinta dos participantes obrigatória.' USING ERRCODE='42501'; END IF;
  IF OLD.status IN ('deferido','indeferido','emitido') THEN RAISE EXCEPTION 'Decisão ou emissão histórica não pode ser alterada por esta operação.' USING ERRCODE='42501'; END IF;
  reason_text:=nullif(btrim(current_setting('sigapro.license_authority_reason',true)),'');
  IF reason_text IS NULL THEN reason_text:='Encaminhamento à autoridade competente de Urbanismo.';END IF;
  INSERT INTO private.license_authority_audit_v182(municipality_id,request_id,previous_authority_id,new_authority_id,actor_profile_id,reason)
  VALUES(NEW.municipality_id,NEW.id,OLD.authority_id,NEW.authority_id,public.current_profile_id(),reason_text);
 END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('deferido','indeferido','emitido') THEN
  IF NOT private.license_urbanism_authority_v182(NEW.municipality_id,NEW.authority_id)
   OR NEW.authority_id=NEW.author_id OR NEW.authority_id=NEW.reviewer_id
   OR public.current_profile_id() IS DISTINCT FROM NEW.authority_id
   OR NEW.approved_by IS DISTINCT FROM NEW.authority_id
   OR (NEW.status='emitido' AND NEW.issued_by IS DISTINCT FROM NEW.authority_id)
  THEN RAISE EXCEPTION 'Decisão e emissão exclusivas da autoridade competente de Urbanismo.' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION private.guard_license_authority_v182() FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE TRIGGER guard_license_authority_v182 BEFORE INSERT OR UPDATE OF authority_id,status ON public.municipal_license_requests_v97 FOR EACH ROW EXECUTE FUNCTION private.guard_license_authority_v182();
CREATE OR REPLACE FUNCTION private.license_route_ready_v116(m uuid,dept uuid,authority uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $route$
 SELECT EXISTS(SELECT 1 FROM public.departments d WHERE d.id=dept AND d.municipality_id=m AND d.is_active AND upper(d.code)<>'PROT')
 AND private.license_urbanism_authority_v182(m,authority)
 AND EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_id=dept AND u.profile_id IS DISTINCT FROM authority AND u.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (u.department_code NOT IN('FIN','TRIB') OR u.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor')))
$route$;
-- Patch only the effective RPC; retain V137, V141, V175 and all other installed rules.
DO $migration$
DECLARE original text; changed text; old_part text; new_part text; pairs jsonb;
BEGIN
 original:=pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure);
 IF position('canReassignAuthority' IN original)>0 THEN RETURN;END IF;
 pairs:=jsonb_build_array(
 jsonb_build_array($a$z.role IN('prefeitura_admin','prefeitura_supervisor')$a$,$b$private.license_urbanism_authority_v182(m,z.id)$b$),
 jsonb_build_array($a$p.role IN('prefeitura_admin','prefeitura_supervisor')$a$,$b$private.license_urbanism_authority_v182(m,p.id)$b$),
 jsonb_build_array($a$p.role NOT IN('prefeitura_admin','prefeitura_supervisor')$a$,$b$NOT private.license_urbanism_authority_v182(m,p.id)$b$),
 jsonb_build_array($a$can_decide:=d.authority_id=p.id AND private.license_urbanism_authority_v182(m,p.id)$a$,$b$can_decide:=d.authority_id=p.id AND d.author_id IS DISTINCT FROM p.id AND private.license_urbanism_authority_v182(m,p.id)$b$),
 jsonb_build_array($a$can_issue:=d.authority_id=p.id AND private.license_urbanism_authority_v182(m,p.id)$a$,$b$can_issue:=d.authority_id=p.id AND d.author_id IS DISTINCT FROM p.id AND d.reviewer_id IS DISTINCT FROM p.id AND private.license_urbanism_authority_v182(m,p.id)$b$),
 jsonb_build_array($a$ can_edit:=d.author_id=p.id$a$,$b$ IF a='reassign_authority' THEN
  IF mode<>'admin' OR d.status NOT IN('rascunho','triagem','fiscalizacao','pendencia','retorno') OR d.approved_by IS NOT NULL OR d.issued_at IS NOT NULL THEN RAISE EXCEPTION 'Correção administrativa disponível apenas antes da decisão.' USING ERRCODE='42501';END IF;
  target_authority:=nullif(payload->>'authorityId','')::uuid; note:=btrim(coalesce(payload->>'note',''));
  IF NOT private.license_urbanism_authority_v182(m,target_authority) OR target_authority=d.author_id OR target_authority=d.reviewer_id OR length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Selecione autoridade competente distinta e registre justificativa.' USING ERRCODE='42501';END IF;
  IF target_authority=d.authority_id THEN RETURN jsonb_build_object('request',to_jsonb(d));END IF;
  PERFORM set_config('sigapro.license_authority_reason',note,true);
  UPDATE public.municipal_license_requests_v97 SET authority_id=target_authority,updated_at=clock_timestamp() WHERE id=d.id AND municipality_id=m RETURNING * INTO d;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'reassign_authority','Autoridade de Urbanismo corrigida. '||note);
  RETURN jsonb_build_object('request',to_jsonb(d));
 END IF;
 can_edit:=d.author_id=p.id$b$),
 jsonb_build_array($a$'canDecide',can_decide,'canIssue',can_issue,$a$,$b$'canDecide',can_decide,'canIssue',can_issue,'canReassignAuthority',mode='admin' AND d.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND d.approved_by IS NULL AND d.issued_at IS NULL,'authorityEligible',private.license_urbanism_authority_v182(m,d.authority_id),'authorityChanges',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',h.id,'reason',h.reason,'at',h.created_at) ORDER BY h.created_at,h.id),'[]'::jsonb) FROM private.license_authority_audit_v182 h WHERE h.request_id=d.id AND h.municipality_id=m),$b$)
 );
 changed:=original;
 FOR old_part,new_part IN SELECT value->>0,value->>1 FROM jsonb_array_elements(pairs) LOOP
  IF position(old_part IN changed)=0 THEN RAISE EXCEPTION 'V182: contrato da função mudou, revisão necessária: %',left(old_part,120); END IF;
  changed:=replace(changed,old_part,new_part);
 END LOOP;
 EXECUTE changed;
END $migration$;
COMMIT;
