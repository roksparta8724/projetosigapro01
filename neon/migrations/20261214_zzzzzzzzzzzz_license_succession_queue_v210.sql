-- V210: institutional exception queue; never changes authorship, review, fees or decisions.
CREATE TABLE IF NOT EXISTS private.license_succession_queue_v210(
 municipality_id uuid NOT NULL, request_id uuid NOT NULL, previous_authority_id uuid NOT NULL,
 reason_code text NOT NULL CHECK(reason_code IN('no_designation','participant_conflict','multiple_successors','awaiting_context')),
 reason text NOT NULL, recorded_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), resolved_at timestamptz,
 PRIMARY KEY(municipality_id,request_id)
);
REVOKE ALL ON private.license_succession_queue_v210 FROM PUBLIC,authenticated;
CREATE INDEX IF NOT EXISTS license_succession_queue_open_v210 ON private.license_succession_queue_v210(municipality_id,updated_at,request_id) WHERE resolved_at IS NULL;
CREATE OR REPLACE FUNCTION private.reconcile_license_succession_v210(m uuid,actor_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE actor public.profiles%rowtype; candidates uuid[]; successor uuid; w private.license_workflow_settings_v116%rowtype; w_new private.license_workflow_settings_v116%rowtype; pol public.municipal_license_policy_v97%rowtype; pol_new public.municipal_license_policy_v97%rowtype; r public.municipal_license_requests_v97%rowtype; nw int:=0; np int:=0; nr int:=0; remaining int; available uuid[]; case_successor uuid; pending_reason text; pending_message text; changed int; reason_text text:='Substituição institucional automática após desligamento ou revogação formal da autoridade.'; previous_reason text;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=actor_id AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.id IS DISTINCT FROM public.current_profile_id() OR public.has_tenant_access(m) IS DISTINCT FROM true OR (actor.role<>'prefeitura_admin' AND NOT (private.license_formal_urbanism_grant_v209(m,actor.id) AND private.license_urbanism_authority_v182(m,actor.id))) THEN RAISE EXCEPTION 'Sucessão institucional não autorizada.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(m::text,209));
 SELECT array_agg(z.id ORDER BY z.id) INTO candidates FROM public.profiles z WHERE z.municipality_id=m AND z.account_status='active' AND z.deleted_at IS NULL AND (private.license_urbanism_authority_v182(m,z.id) OR private.license_formal_urbanism_grant_v209(m,z.id));
 IF coalesce(cardinality(candidates),0)=1 THEN successor:=candidates[1]; END IF;
 IF successor IS NULL OR NOT private.license_formal_urbanism_grant_v209(m,successor) OR NOT private.license_urbanism_authority_v182(m,successor) THEN successor:=NULL; END IF;
 IF successor IS NOT NULL THEN
 FOR w IN SELECT * FROM private.license_workflow_settings_v116 z WHERE z.municipality_id=m AND z.authority_id IS DISTINCT FROM successor AND private.license_retired_authority_v209(m,z.authority_id) AND private.license_route_ready_v116(m,z.review_department_id,successor) FOR UPDATE LOOP
  UPDATE private.license_workflow_settings_v116 SET authority_id=successor,updated_by=actor.id,updated_at=clock_timestamp() WHERE municipality_id=m RETURNING * INTO w_new;
  INSERT INTO private.license_workflow_history_v116(municipality_id,actor_id,settings) VALUES(m,actor.id,to_jsonb(w_new));
  INSERT INTO private.license_succession_configuration_audit_v209(municipality_id,actor_profile_id,source,previous_authority_id,new_authority_id,previous_settings,new_settings) VALUES(m,actor.id,'workflow',w.authority_id,successor,to_jsonb(w),to_jsonb(w_new));
  nw:=nw+1;
 END LOOP;
 FOR pol IN SELECT * FROM public.municipal_license_policy_v97 z WHERE z.municipality_id=m AND z.active AND z.authority_id IS DISTINCT FROM successor AND private.license_retired_authority_v209(m,z.authority_id) AND private.license_route_ready_v116(m,z.review_department_id,successor) FOR UPDATE LOOP
  UPDATE public.municipal_license_policy_v97 SET authority_id=successor,updated_by=actor.id,updated_at=clock_timestamp() WHERE municipality_id=m AND kind=pol.kind RETURNING * INTO pol_new;
  INSERT INTO private.license_succession_configuration_audit_v209(municipality_id,actor_profile_id,source,previous_authority_id,new_authority_id,previous_settings,new_settings) VALUES(m,actor.id,'policy',pol.authority_id,successor,to_jsonb(pol),to_jsonb(pol_new));
  np:=np+1;
 END LOOP;
 END IF;
 previous_reason:=current_setting('sigapro.license_authority_reason',true);
 PERFORM set_config('sigapro.license_authority_reason',reason_text,true);
 -- Determine eligibility per expediente, not only by the global count of officeholders.
 FOR r IN SELECT * FROM public.municipal_license_requests_v97 z WHERE z.municipality_id=m AND z.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND z.approved_by IS NULL AND z.issued_at IS NULL AND private.license_retired_authority_v209(m,z.authority_id) ORDER BY z.id FOR UPDATE LOOP
  SELECT array_agg(c ORDER BY c) INTO available FROM unnest(coalesce(candidates,ARRAY[]::uuid[])) c WHERE c IS DISTINCT FROM r.author_id AND c IS DISTINCT FROM r.reviewer_id AND c IS DISTINCT FROM r.authority_id;
  case_successor:=NULL;
  IF coalesce(cardinality(available),0)=1 AND private.license_formal_urbanism_grant_v209(m,available[1]) AND private.license_urbanism_authority_v182(m,available[1]) THEN case_successor:=available[1]; END IF;
  IF case_successor IS NOT NULL THEN
   UPDATE public.municipal_license_requests_v97 SET authority_id=case_successor,updated_at=clock_timestamp() WHERE id=r.id AND municipality_id=m;
   INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(r.id,m,actor.id,actor.full_name,'reassign_authority',reason_text);
   nr:=nr+1;
  ELSE
   pending_reason:=CASE WHEN coalesce(cardinality(candidates),0)=0 THEN 'no_designation' WHEN coalesce(cardinality(available),0)=0 THEN 'participant_conflict' WHEN cardinality(available)>1 THEN 'multiple_successors' ELSE 'awaiting_context' END;
   pending_message:=CASE pending_reason WHEN 'no_designation' THEN 'Urbanismo: aguarda designação formal de autoridade competente.' WHEN 'participant_conflict' THEN 'Urbanismo: titular disponível participou da abertura ou do parecer. Aguarda autoridade distinta e competente.' WHEN 'multiple_successors' THEN 'Urbanismo: há mais de um sucessor possível. Aguarda definição administrativa.' ELSE 'Urbanismo: aguarda habilitação ou ativação do contexto competente do sucessor.' END;
   INSERT INTO private.license_succession_queue_v210(municipality_id,request_id,previous_authority_id,reason_code,reason,recorded_by)
   VALUES(m,r.id,r.authority_id,pending_reason,pending_message,actor.id)
   ON CONFLICT(municipality_id,request_id) DO UPDATE SET previous_authority_id=excluded.previous_authority_id,reason_code=excluded.reason_code,reason=excluded.reason,recorded_by=excluded.recorded_by,updated_at=clock_timestamp(),resolved_at=NULL
   WHERE private.license_succession_queue_v210.resolved_at IS NOT NULL OR private.license_succession_queue_v210.reason_code IS DISTINCT FROM excluded.reason_code OR private.license_succession_queue_v210.previous_authority_id IS DISTINCT FROM excluded.previous_authority_id;
   GET DIAGNOSTICS changed=ROW_COUNT;
   IF changed>0 THEN INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(r.id,m,actor.id,actor.full_name,'authority_succession_pending',pending_message||' Protocolo, etapa, documentos e parecer preservados.'); END IF;
  END IF;
 END LOOP;
 PERFORM set_config('sigapro.license_authority_reason',coalesce(previous_reason,''),true);
 SELECT count(*) INTO remaining FROM public.municipal_license_requests_v97 z WHERE z.municipality_id=m AND z.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND z.approved_by IS NULL AND z.issued_at IS NULL AND private.license_retired_authority_v209(m,z.authority_id);
 RETURN jsonb_build_object('status',CASE WHEN remaining>0 THEN 'requires_review' WHEN successor IS NULL THEN 'requires_designation' ELSE 'reconciled' END,'workflows',nw,'policies',np,'transferred',nr,'remaining',remaining);
END $f$;

REVOKE ALL ON FUNCTION private.reconcile_license_succession_v210(uuid,uuid) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION public.reconcile_municipal_license_succession_v209(m uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE actor uuid;
BEGIN
 SELECT p.id INTO actor FROM public.profiles p WHERE p.id=public.current_profile_id() AND p.municipality_id=m AND p.role='prefeitura_admin' AND p.account_status='active' AND p.deleted_at IS NULL;
 IF actor IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Sucessão restrita à Administração desta Prefeitura.' USING ERRCODE='42501'; END IF;
 RETURN private.reconcile_license_succession_v210(m,actor);
END $f$;
REVOKE ALL ON FUNCTION public.reconcile_municipal_license_succession_v209(uuid) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_municipal_license_succession_v209(uuid) TO authenticated;
-- A reassignment (automatic or manual) closes the exception, without deleting its history.
CREATE OR REPLACE FUNCTION private.close_license_succession_queue_v210() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
BEGIN
 IF NEW.authority_id IS DISTINCT FROM OLD.authority_id OR NEW.status IN('deferido','indeferido','emitido') THEN
  UPDATE private.license_succession_queue_v210 SET resolved_at=clock_timestamp(),updated_at=clock_timestamp() WHERE municipality_id=NEW.municipality_id AND request_id=NEW.id AND resolved_at IS NULL;
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.close_license_succession_queue_v210() FROM PUBLIC,authenticated;
DROP TRIGGER IF EXISTS close_license_succession_queue_v210 ON public.municipal_license_requests_v97;
CREATE TRIGGER close_license_succession_queue_v210 AFTER UPDATE OF authority_id,status ON public.municipal_license_requests_v97 FOR EACH ROW EXECUTE FUNCTION private.close_license_succession_queue_v210();
-- A formally appointed successor can become eligible later by activating the right context.
-- No RPC allows the successor to choose a target or bypass the existing issuance guards.
CREATE OR REPLACE FUNCTION private.resume_license_succession_context_v210() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
BEGIN
 IF NEW.id=public.current_profile_id() AND public.has_tenant_access(NEW.municipality_id) IS TRUE AND private.license_formal_urbanism_grant_v209(NEW.municipality_id,NEW.id) AND private.license_urbanism_authority_v182(NEW.municipality_id,NEW.id) THEN
  PERFORM private.reconcile_license_succession_v210(NEW.municipality_id,NEW.id);
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION private.resume_license_succession_context_v210() FROM PUBLIC,authenticated;
DROP TRIGGER IF EXISTS resume_license_succession_context_v210 ON public.profiles;
CREATE CONSTRAINT TRIGGER resume_license_succession_context_v210 AFTER UPDATE ON public.profiles DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.department_id IS DISTINCT FROM NEW.department_id OR OLD.role IS DISTINCT FROM NEW.role) EXECUTE FUNCTION private.resume_license_succession_context_v210();
-- The institutional queue does not expose applicant identity, documents or decision actions.
CREATE OR REPLACE FUNCTION public.list_license_succession_queue_v210(m uuid,off int DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE actor public.profiles%rowtype; items jsonb; total int;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true OR (actor.role<>'prefeitura_admin' AND NOT private.license_urbanism_authority_v182(m,actor.id)) THEN RETURN jsonb_build_object('authorized',false,'rows','[]'::jsonb,'total',0); END IF;
 SELECT count(*) INTO total FROM private.license_succession_queue_v210 q JOIN public.municipal_license_requests_v97 r ON r.id=q.request_id AND r.municipality_id=q.municipality_id WHERE q.municipality_id=m AND q.resolved_at IS NULL AND r.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND r.approved_by IS NULL AND r.issued_at IS NULL;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.updated_at DESC,x.id),'[]'::jsonb) INTO items FROM (
 SELECT r.id,r.protocol_number,r.status,q.reason,q.reason_code,q.updated_at FROM private.license_succession_queue_v210 q JOIN public.municipal_license_requests_v97 r ON r.id=q.request_id AND r.municipality_id=q.municipality_id WHERE q.municipality_id=m AND q.resolved_at IS NULL AND r.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND r.approved_by IS NULL AND r.issued_at IS NULL ORDER BY q.updated_at DESC,r.id LIMIT 25 OFFSET greatest(0,least(coalesce(off,0),1000000))) x;
 RETURN jsonb_build_object('authorized',true,'rows',items,'total',total);
END $f$;
REVOKE ALL ON FUNCTION public.list_license_succession_queue_v210(uuid,int) FROM PUBLIC,authenticated;
GRANT EXECUTE ON FUNCTION public.list_license_succession_queue_v210(uuid,int) TO authenticated;
