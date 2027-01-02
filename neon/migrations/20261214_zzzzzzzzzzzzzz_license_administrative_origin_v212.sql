-- V212: distinguish administrative registrar from interested party; require independent confirmation.
CREATE TABLE IF NOT EXISTS private.license_opening_context_v212(municipality_id uuid NOT NULL,request_id uuid NOT NULL,registrar_id uuid NOT NULL,department_id uuid NOT NULL,role_code text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(municipality_id,request_id));

CREATE TABLE IF NOT EXISTS private.license_administrative_confirmation_v212(municipality_id uuid NOT NULL,request_id uuid NOT NULL,registrar_id uuid NOT NULL,applicant_snapshot text NOT NULL,identity_snapshot text NOT NULL,attachment_id uuid NOT NULL,attachment_hash text NOT NULL,confirmed_by uuid NOT NULL,reason text NOT NULL,confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(municipality_id,request_id),CHECK(confirmed_by<>registrar_id));

REVOKE ALL ON private.license_opening_context_v212,private.license_administrative_confirmation_v212 FROM PUBLIC,authenticated;

CREATE OR REPLACE FUNCTION private.capture_license_opening_context_v212() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
BEGIN
 INSERT INTO private.license_opening_context_v212(municipality_id,request_id,registrar_id,department_id,role_code)
 SELECT NEW.municipality_id,NEW.id,p.id,p.department_id,p.role FROM public.profiles p JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=p.municipality_id AND d.is_active AND upper(d.code)='PROT'
 WHERE p.id=NEW.author_id AND p.id=public.current_profile_id() AND p.municipality_id=NEW.municipality_id AND p.account_status='active' AND p.deleted_at IS NULL AND p.role IN('setor_intersetorial','prefeitura_supervisor') AND public.has_tenant_access(NEW.municipality_id);
 RETURN NEW;
END $f$;

REVOKE ALL ON FUNCTION private.capture_license_opening_context_v212() FROM PUBLIC,authenticated;

DROP TRIGGER IF EXISTS capture_license_opening_context_v212 ON public.municipal_license_requests_v97;

CREATE TRIGGER capture_license_opening_context_v212 AFTER INSERT ON public.municipal_license_requests_v97 FOR EACH ROW EXECUTE FUNCTION private.capture_license_opening_context_v212();

CREATE OR REPLACE FUNCTION private.license_protocol_origin_v212(m uuid,rid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 r WHERE r.municipality_id=m AND r.id=rid
 AND (EXISTS(SELECT 1 FROM private.license_opening_context_v212 c WHERE c.municipality_id=m AND c.request_id=rid AND c.registrar_id=r.author_id)
 OR (EXISTS(SELECT 1 FROM public.municipal_license_events_v97 e WHERE e.municipality_id=m AND e.request_id=rid AND e.actor_id=r.author_id AND e.action='create')
 AND EXISTS(SELECT 1 FROM (SELECT l.details FROM public.account_logs l WHERE l.profile_id=r.author_id AND l.action='PROFILE_UPDATED' AND l.created_at<=r.created_at AND l.details#>>'{new,municipality_id}'=m::text ORDER BY l.created_at DESC LIMIT 1) x JOIN public.departments d ON d.id::text=x.details#>>'{new,department_id}' AND d.municipality_id=m WHERE upper(d.code)='PROT' AND x.details#>>'{new,role}' IN('setor_intersetorial','prefeitura_supervisor')))))
$f$;

CREATE OR REPLACE FUNCTION private.license_identity_snapshot_v212(m uuid,rid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT encode(sha256(convert_to(coalesce(string_agg(x.id::text||':'||x.sha256,',' ORDER BY x.id),''),'UTF8')),'hex') FROM public.municipal_license_pdfs_v97 x WHERE x.municipality_id=m AND x.request_id=rid AND x.document_kind='identificacao'
$f$;

CREATE OR REPLACE FUNCTION private.license_technical_participant_v212(m uuid,rid uuid,actor uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT EXISTS(SELECT 1 FROM public.municipal_license_events_v97 e WHERE e.municipality_id=m AND e.request_id=rid AND e.actor_id=actor AND e.action IN('report','inspection_save','finance_review','fee_guide_register'))
$f$;

CREATE OR REPLACE FUNCTION private.license_administrative_origin_confirmed_v212(m uuid,rid uuid,registrar uuid,applicant_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT EXISTS(SELECT 1 FROM private.license_administrative_confirmation_v212 c JOIN public.municipal_license_pdfs_v97 x ON x.id=c.attachment_id AND x.municipality_id=c.municipality_id AND x.request_id=c.request_id AND x.sha256=c.attachment_hash AND x.document_kind='identificacao'
 WHERE c.municipality_id=m AND c.request_id=rid AND c.registrar_id=registrar AND c.confirmed_by<>registrar AND c.applicant_snapshot=applicant_name AND c.identity_snapshot=private.license_identity_snapshot_v212(m,rid))
$f$;

CREATE OR REPLACE FUNCTION private.license_actor_conflict_v212(m uuid,rid uuid,registrar uuid,reviewer uuid,candidate uuid,applicant_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
 SELECT candidate IS NULL OR candidate IS NOT DISTINCT FROM reviewer OR private.license_technical_participant_v212(m,rid,candidate) OR (candidate IS NOT DISTINCT FROM registrar AND NOT private.license_administrative_origin_confirmed_v212(m,rid,registrar,applicant_name))
$f$;

REVOKE ALL ON FUNCTION private.license_protocol_origin_v212(uuid,uuid),private.license_identity_snapshot_v212(uuid,uuid),private.license_technical_participant_v212(uuid,uuid,uuid),private.license_administrative_origin_confirmed_v212(uuid,uuid,uuid,text),private.license_actor_conflict_v212(uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC,authenticated;

CREATE OR REPLACE FUNCTION private.guard_license_authority_v182()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
DECLARE reason_text text;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NOT private.license_urbanism_authority_v182(NEW.municipality_id,NEW.authority_id) THEN RAISE EXCEPTION 'Configure a autoridade competente de Urbanismo.' USING ERRCODE='42501'; END IF;
  RETURN NEW;
 END IF;
 IF NEW.authority_id IS DISTINCT FROM OLD.authority_id THEN
  IF NOT private.license_urbanism_authority_v182(NEW.municipality_id,NEW.authority_id) OR private.license_actor_conflict_v212(NEW.municipality_id,NEW.id,NEW.author_id,NEW.reviewer_id,NEW.authority_id,NEW.applicant) THEN RAISE EXCEPTION 'Autoridade de Urbanismo distinta dos participantes obrigatória.' USING ERRCODE='42501'; END IF;
  IF OLD.status IN ('deferido','indeferido','emitido') THEN RAISE EXCEPTION 'Decisão ou emissão histórica não pode ser alterada por esta operação.' USING ERRCODE='42501'; END IF;
  reason_text:=nullif(btrim(current_setting('sigapro.license_authority_reason',true)),'');
  IF reason_text IS NULL THEN reason_text:='Encaminhamento à autoridade competente de Urbanismo.';END IF;
  INSERT INTO private.license_authority_audit_v182(municipality_id,request_id,previous_authority_id,new_authority_id,actor_profile_id,reason)
  VALUES(NEW.municipality_id,NEW.id,OLD.authority_id,NEW.authority_id,public.current_profile_id(),reason_text);
 END IF;
 IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('deferido','indeferido','emitido') THEN
  IF NOT private.license_urbanism_authority_v182(NEW.municipality_id,NEW.authority_id)
   OR private.license_actor_conflict_v212(NEW.municipality_id,NEW.id,NEW.author_id,NEW.reviewer_id,NEW.authority_id,NEW.applicant)
   OR public.current_profile_id() IS DISTINCT FROM NEW.authority_id
   OR NEW.approved_by IS DISTINCT FROM NEW.authority_id
   OR (NEW.status='emitido' AND NEW.issued_by IS DISTINCT FROM NEW.authority_id)
  THEN RAISE EXCEPTION 'Decisão e emissão exclusivas da autoridade competente de Urbanismo.' USING ERRCODE='42501'; END IF;
 END IF;
 RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION private.reconcile_license_succession_v210(m uuid, actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
DECLARE actor public.profiles%rowtype; candidates uuid[]; successor uuid; w private.license_workflow_settings_v116%rowtype; w_new private.license_workflow_settings_v116%rowtype; pol public.municipal_license_policy_v97%rowtype; pol_new public.municipal_license_policy_v97%rowtype; r public.municipal_license_requests_v97%rowtype; nw int:=0; np int:=0; nr int:=0; remaining int; available uuid[]; case_successor uuid; pending_reason text; pending_message text; changed int; reason_text text:='Substituição institucional automática após desligamento ou revogação formal da autoridade.'; previous_reason text;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=actor_id AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR actor.id IS DISTINCT FROM public.current_profile_id() OR public.has_tenant_access(m) IS DISTINCT FROM true OR (actor.role<>'prefeitura_admin' AND NOT (private.license_formal_urbanism_grant_v209(m,actor.id) AND private.license_urbanism_authority_v182(m,actor.id)) AND NOT private.license_ti_staff_operator_v211(m,actor.id)) THEN RAISE EXCEPTION 'Sucessão institucional não autorizada.' USING ERRCODE='42501'; END IF;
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
  SELECT array_agg(c ORDER BY c) INTO available FROM unnest(coalesce(candidates,ARRAY[]::uuid[])) c WHERE NOT private.license_actor_conflict_v212(m,r.id,r.author_id,r.reviewer_id,c,r.applicant) AND c IS DISTINCT FROM r.authority_id;
  case_successor:=NULL;
  IF coalesce(cardinality(available),0)=1 AND private.license_formal_urbanism_grant_v209(m,available[1]) AND private.license_urbanism_authority_v182(m,available[1]) THEN case_successor:=available[1]; END IF;
  IF case_successor IS NOT NULL THEN
   UPDATE public.municipal_license_requests_v97 SET authority_id=case_successor,updated_at=clock_timestamp() WHERE id=r.id AND municipality_id=m;
   INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(r.id,m,actor.id,actor.full_name,'reassign_authority',reason_text);
   nr:=nr+1;
  ELSE
   pending_reason:=CASE WHEN coalesce(cardinality(candidates),0)=0 THEN 'no_designation' WHEN coalesce(cardinality(available),0)=0 THEN 'participant_conflict' WHEN cardinality(available)>1 THEN 'multiple_successors' ELSE 'awaiting_context' END;
   pending_message:=CASE pending_reason WHEN 'no_designation' THEN 'Urbanismo: aguarda designação formal de autoridade competente.' WHEN 'participant_conflict' THEN 'Urbanismo: participação técnica ou cadastramento administrativo não confirmado. Aguarda conferência independente ou outro titular competente.' WHEN 'multiple_successors' THEN 'Urbanismo: há mais de um sucessor possível. Aguarda definição administrativa.' ELSE 'Urbanismo: aguarda habilitação ou ativação do contexto competente do sucessor.' END;
   INSERT INTO private.license_succession_queue_v210(municipality_id,request_id,previous_authority_id,reason_code,reason,recorded_by)
   VALUES(m,r.id,r.authority_id,pending_reason,pending_message,actor.id)
   ON CONFLICT(municipality_id,request_id) DO UPDATE SET previous_authority_id=excluded.previous_authority_id,reason_code=excluded.reason_code,reason=excluded.reason,recorded_by=excluded.recorded_by,updated_at=clock_timestamp(),resolved_at=NULL
   WHERE private.license_succession_queue_v210.resolved_at IS NOT NULL OR private.license_succession_queue_v210.reason_code IS DISTINCT FROM excluded.reason_code OR private.license_succession_queue_v210.reason IS DISTINCT FROM excluded.reason OR private.license_succession_queue_v210.previous_authority_id IS DISTINCT FROM excluded.previous_authority_id;
   GET DIAGNOSTICS changed=ROW_COUNT;
   IF changed>0 THEN INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(r.id,m,actor.id,actor.full_name,'authority_succession_pending',pending_message||' Protocolo, etapa, documentos e parecer preservados.'); END IF;
  END IF;
 END LOOP;
 PERFORM set_config('sigapro.license_authority_reason',coalesce(previous_reason,''),true);
 SELECT count(*) INTO remaining FROM public.municipal_license_requests_v97 z WHERE z.municipality_id=m AND z.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND z.approved_by IS NULL AND z.issued_at IS NULL AND private.license_retired_authority_v209(m,z.authority_id);
 RETURN jsonb_build_object('status',CASE WHEN remaining>0 THEN 'requires_review' WHEN successor IS NULL THEN 'requires_designation' ELSE 'reconciled' END,'workflows',nw,'policies',np,'transferred',nr,'remaining',remaining);
END $function$;

CREATE OR REPLACE FUNCTION public.municipal_license_v97(m uuid, a text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
DECLARE p public.profiles%rowtype; d public.municipal_license_requests_v97%rowtype; c public.municipal_license_catalog_v97%rowtype; pol public.municipal_license_policy_v97%rowtype; att public.municipal_license_pdfs_v97%rowtype;
 dep text; mode text; target_dept uuid; target_authority uuid; q text; off int; lim int; rows jsonb; req text[]; k text; note text; nm text; sz int; aid uuid; h text; obj text; key_id uuid; st text; prefix text; official text; expires date; start_on date; end_on date; audience int; can_edit boolean; can_triage boolean; can_review boolean; can_decide boolean; can_issue boolean; rules jsonb; config jsonb; cond record; fee_cents bigint; checklist jsonb; prior uuid; lifecycle text; can_finance boolean; finance_status text; paid_cents bigint; ref text; signed_hash text; signed_snapshot jsonb; can_proof boolean; guide_method text; guide_due date; wf private.license_workflow_settings_v116%rowtype; simple boolean; can_message boolean; allowed_docs text[]; requested_docs text[]; legal_basis text; fee_choice text; readiness_v118 boolean; plan_v118 jsonb;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 SELECT upper(code) INTO dep FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 mode:=CASE WHEN p.role='prefeitura_admin' THEN 'admin' WHEN p.role IN('profissional_externo','property_owner','proprietario_consulta') THEN 'externo' WHEN dep='PROT' AND p.role IN('setor_intersetorial','prefeitura_supervisor') THEN 'protocolo' WHEN dep IN('FIN','TRIB') AND p.role IN('financeiro','setor_intersetorial','prefeitura_supervisor') THEN 'finance' WHEN p.role IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 q WHERE q.municipality_id=m AND q.active AND(q.review_department_id=p.department_id OR q.authority_id=p.id)) OR EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 q WHERE q.municipality_id=m AND(q.review_department_id=p.department_id OR q.authority_id=p.id OR q.reviewer_id=p.id))) THEN 'fiscal' ELSE 'none' END;
 IF mode='none' AND p.role IN('prefeitura_supervisor','setor_intersetorial','fiscal','analista','financeiro') THEN mode:='consulta';END IF;
 IF mode='none' OR (mode='consulta' AND a<>'context') THEN RAISE EXCEPTION 'Sua unidade ainda não possui atribuição operacional de licenciamento.' USING ERRCODE='42501'; END IF;
 SELECT * INTO wf FROM private.license_workflow_settings_v116 WHERE municipality_id=m;
 IF wf.workflow='simplified' THEN
  plan_v118:=private.plan_entitlements_snapshot_v111(m);
  readiness_v118:=coalesce((plan_v118->>'contractActive')::boolean,false)
   AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['Protocolo digital','Analise tecnica','Assinatura','Financeiro']) AS required_module(name)
    WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(plan_v118->'modules','[]'::jsonb)) AS contracted(name)
      WHERE public.normalize_plan_module_key_v1(contracted.name)=public.normalize_plan_module_key_v1(required_module.name)))
   AND private.license_route_ready_v116(m,wf.review_department_id,wf.authority_id)
   AND EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor'));
 END IF;
 IF a='workflow_save' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Somente a administração municipal pode escolher o modelo.' USING ERRCODE='42501'; END IF;
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Configurações',0);
  IF coalesce(payload->>'workflow','') NOT IN('regulated','simplified') THEN RAISE EXCEPTION 'Modelo inválido.';END IF;
  target_dept:=nullif(payload->>'reviewDepartmentId','')::uuid;target_authority:=nullif(payload->>'authorityId','')::uuid;
  IF payload->>'workflow'='simplified' THEN
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Analise tecnica',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);
   IF NOT private.license_route_ready_v116(m,target_dept,target_authority) OR NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'Defina unidade de análise, autoridade distinta do analista e Protocolo com lotação ativa.';END IF;
  ELSE target_dept:=wf.review_department_id;target_authority:=wf.authority_id;END IF;
  INSERT INTO private.license_workflow_settings_v116(municipality_id,workflow,review_department_id,authority_id,updated_by) VALUES(m,payload->>'workflow',target_dept,target_authority,p.id)
  ON CONFLICT(municipality_id) DO UPDATE SET workflow=excluded.workflow,review_department_id=excluded.review_department_id,authority_id=excluded.authority_id,updated_by=excluded.updated_by,updated_at=clock_timestamp() RETURNING * INTO wf;
  INSERT INTO private.license_workflow_history_v116(municipality_id,actor_id,settings) VALUES(m,p.id,to_jsonb(wf));
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='initialize_culture_health' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Somente o administrador municipal pode criar unidades.' USING ERRCODE='42501';END IF;
  RETURN private.ensure_culture_health_units_v104(m);
 END IF;
 IF mode='externo' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Acesso externo',0); END IF;
 IF mode='protocolo' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0); END IF;
 IF mode='fiscal' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Analise tecnica',0); END IF;
 IF mode='finance' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0); END IF;
 IF a='context' THEN RETURN jsonb_build_object('mode',mode,'workflow',coalesce(wf.workflow,'regulated'),'workflowReady',CASE WHEN wf.workflow='simplified' THEN coalesce(readiness_v118,false) ELSE true END,'defaultDepartmentId',CASE WHEN mode IN('admin','protocolo') THEN wf.review_department_id END,'defaultAuthorityId',CASE WHEN mode IN('admin','protocolo') THEN wf.authority_id END,'catalog',(SELECT jsonb_agg(to_jsonb(ca)||jsonb_build_object('active',CASE WHEN wf.workflow='simplified' THEN coalesce(readiness_v118,false) ELSE coalesce(po.active,false) END,'requiredKinds',CASE WHEN wf.workflow='simplified' THEN ARRAY['identificacao']::text[] ELSE coalesce(po.required_kinds,ca.suggested) END,'source',CASE WHEN wf.workflow='simplified' THEN NULL ELSE po.source END,'taxRequired',CASE WHEN wf.workflow='simplified' THEN false ELSE coalesce(po.tax_required,false) END,'options',CASE WHEN wf.workflow='simplified' THEN jsonb_build_object('workflow','simplified') ELSE coalesce(po.options_v99,'{}'::jsonb) END,'reviewDepartmentId',CASE WHEN mode='admin' THEN po.review_department_id END,'authorityId',CASE WHEN mode='admin' THEN po.authority_id END) ORDER BY ca.category,ca.title) FROM public.municipal_license_catalog_v97 ca LEFT JOIN public.municipal_license_policy_v97 po ON po.municipality_id=m AND po.kind=ca.id),'departments',CASE WHEN mode IN('admin','protocolo') THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',z.id,'name',z.name) ORDER BY z.name),'[]') FROM public.departments z WHERE z.municipality_id=m AND z.is_active AND upper(z.code)<>'PROT') ELSE '[]'::jsonb END,'authorities',CASE WHEN mode IN('admin','protocolo') THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',z.id,'name',z.full_name) ORDER BY z.full_name),'[]') FROM public.profiles z WHERE z.municipality_id=m AND z.deleted_at IS NULL AND z.account_status='active' AND private.license_urbanism_authority_v182(m,z.id)) ELSE '[]'::jsonb END); END IF;
 IF a='policy_save' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Configuração restrita ao administrador municipal.' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=payload->>'kind';
  IF c.id IS NULL OR jsonb_typeof(payload->'requiredKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Tipo ou checklist inválido.';END IF;
  SELECT array_agg(DISTINCT value ORDER BY value) INTO req FROM jsonb_array_elements_text(payload->'requiredKinds');
  note:=btrim(coalesce(payload->>'source',''));
  IF req IS NULL OR NOT(req<@c.documents) OR NOT('identificacao'=ANY(req)) OR length(note) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe a norma local e selecione os documentos, incluindo identificação.'; END IF;
  target_dept:=nullif(payload->>'reviewDepartmentId','')::uuid;target_authority:=nullif(payload->>'authorityId','')::uuid;
  IF (target_dept IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.departments z WHERE z.id=target_dept AND z.municipality_id=m)) OR (target_authority IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=target_authority AND z.municipality_id=m)) THEN RAISE EXCEPTION 'Unidade ou autoridade fora do município.' USING ERRCODE='42501';END IF;
  IF coalesce((payload->>'active')::boolean,false) AND (target_dept IS NULL OR target_authority IS NULL OR NOT EXISTS(SELECT 1 FROM public.departments z WHERE z.id=target_dept AND z.municipality_id=m AND z.is_active AND upper(z.code)<>'PROT') OR NOT EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=target_authority AND z.municipality_id=m AND z.deleted_at IS NULL AND z.account_status='active' AND private.license_urbanism_authority_v182(m,z.id))) THEN RAISE EXCEPTION 'Selecione a unidade técnica e a autoridade legalmente designada.';END IF;
  IF coalesce((payload->>'active')::boolean,false) AND NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'Cadastre um servidor autorizado no Protocolo antes de habilitar a modalidade.';END IF;
  IF coalesce((payload->>'active')::boolean,false) AND NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_id=target_dept AND u.profile_id IS DISTINCT FROM target_authority AND u.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (u.department_code NOT IN('FIN','TRIB') OR u.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Cadastre um servidor habilitado na unidade técnica, distinto da autoridade, antes de habilitar a modalidade.';END IF;
  config:=coalesce(payload->'options','{}'::jsonb);
  IF config ? 'workflow' THEN RAISE EXCEPTION 'Modelo definido pela configuração municipal, não pela modalidade.';END IF;
  IF jsonb_typeof(config)<>'object' OR octet_length(config::text)>20000 THEN RAISE EXCEPTION 'Configuração complementar inválida.';END IF;
  rules:=coalesce(config->'conditional','{}'::jsonb);
  IF jsonb_typeof(rules)<>'object' THEN RAISE EXCEPTION 'Regras condicionais inválidas.';END IF;
  FOR cond IN SELECT * FROM jsonb_each(rules) LOOP
   IF cond.key NOT IN('publicArea','food','structures','sound') OR jsonb_typeof(cond.value)<>'array' THEN RAISE EXCEPTION 'Condição inválida.';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(cond.value) v WHERE NOT(v=ANY(c.documents))) THEN RAISE EXCEPTION 'Documento condicional fora da modalidade.';END IF;
  END LOOP;
  fee_cents:=nullif(config->>'feeCents','')::bigint;
  IF coalesce((payload->>'active')::boolean,false) AND coalesce((payload->>'taxRequired')::boolean,false) AND NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) f JOIN private.license_staff_readiness_v110(m) v ON v.department_id=target_dept AND v.profile_id IS DISTINCT FROM f.profile_id AND v.profile_id IS DISTINCT FROM target_authority AND v.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (v.department_code NOT IN('FIN','TRIB') OR v.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor')) WHERE f.department_code IN('FIN','TRIB') AND f.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor') AND f.profile_id IS DISTINCT FROM target_authority AND f.department_id IS DISTINCT FROM target_dept) THEN RAISE EXCEPTION 'Cadastre um responsável financeiro ativo e distinto da autoridade para habilitar esta modalidade com taxa.';END IF;
  IF fee_cents IS NOT NULL AND fee_cents NOT BETWEEN 0 AND 10000000000 THEN RAISE EXCEPTION 'Valor de referência inválido.';END IF;
  IF length(coalesce(config->>'exemptions',''))>2000 OR length(coalesce(config->>'templateTitle',''))>150 OR length(coalesce(config->>'templateText',''))>4000 THEN RAISE EXCEPTION 'Texto de configuração muito longo.';END IF;
  checklist:=coalesce(config->'inspection','[]'::jsonb);
  IF jsonb_typeof(checklist)<>'array' THEN RAISE EXCEPTION 'Checklist de vistoria inválido.';END IF;
  IF jsonb_array_length(checklist)>30 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(checklist) v WHERE length(btrim(v)) NOT BETWEEN 3 AND 200) OR (SELECT count(DISTINCT v) FROM jsonb_array_elements_text(checklist) v)<>jsonb_array_length(checklist) THEN RAISE EXCEPTION 'Revise os itens de vistoria.';END IF;
  INSERT INTO public.municipal_license_policy_v97(municipality_id,kind,active,required_kinds,source,tax_required,updated_by,review_department_id,authority_id,options_v99) VALUES(m,c.id,coalesce((payload->>'active')::boolean,false),req,note,coalesce((payload->>'taxRequired')::boolean,false),p.id,target_dept,target_authority,config)
  ON CONFLICT(municipality_id,kind) DO UPDATE SET active=excluded.active,required_kinds=excluded.required_kinds,source=excluded.source,tax_required=excluded.tax_required,review_department_id=excluded.review_department_id,authority_id=excluded.authority_id,options_v99=excluded.options_v99,updated_by=excluded.updated_by,updated_at=clock_timestamp();
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='list' THEN
  q:=left(btrim(coalesce(payload->>'search','')),120);off:=greatest(0,least(1000000,coalesce((payload->>'offset')::int,0)));lim:=greatest(1,least(50,coalesce((payload->>'limit')::int,25)));
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.updated_at DESC,x.id),'[]') INTO rows FROM (
   SELECT r.id,r.kind,r.protocol_number,r.status,r.title,r.applicant,r.address,r.updated_at,r.valid_until,r.lifecycle_v99,r.fee_review_v100->>'status' AS fee_review_status FROM public.municipal_license_requests_v97 r
   WHERE r.municipality_id=m AND (mode='admin' OR (mode='finance' AND r.tax_required AND r.status IN('retorno','deferido','emitido','indeferido')) OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode IN('fiscal','finance') AND ((r.review_department_id=p.department_id AND r.status IN('fiscalizacao','retorno','deferido','emitido','indeferido')) OR r.reviewer_id=p.id OR (r.authority_id=p.id AND r.status IN('retorno','deferido','emitido','indeferido')))))
   AND (coalesce(payload->>'kind','')='' OR r.kind=payload->>'kind') AND (coalesce(payload->>'status','')='' OR (CASE WHEN r.status='emitido' AND r.lifecycle_v99='revoked' THEN 'cassado' WHEN r.status='emitido' AND r.lifecycle_v99='suspended' THEN 'suspenso' WHEN r.status='emitido' AND r.valid_until<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'vencido' ELSE r.status END)=payload->>'status')
   AND (q='' OR position(lower(q) IN lower(concat_ws(' ',r.protocol_number,r.title,r.applicant,r.address)))>0)
   ORDER BY r.updated_at DESC,r.id LIMIT lim+1 OFFSET off
  ) x;
  RETURN jsonb_build_object('rows',CASE WHEN jsonb_array_length(rows)>lim THEN rows-lim ELSE rows END,'hasMore',jsonb_array_length(rows)>lim);
 END IF;
 IF a='create' THEN
  IF mode NOT IN('externo','protocolo') THEN RAISE EXCEPTION 'Abertura restrita ao requerente ou Protocolo.' USING ERRCODE='42501';END IF;
  key_id:=(payload->>'clientKey')::uuid;
  IF key_id IS NULL THEN RAISE EXCEPTION 'Identificador de criação necessário.';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(m::text||':'||p.id::text||':'||key_id::text,97));
  SELECT * INTO d FROM public.municipal_license_requests_v97 WHERE municipality_id=m AND author_id=p.id AND client_key=key_id;
  IF d.id IS NOT NULL THEN RETURN jsonb_build_object('request',to_jsonb(d));END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=payload->>'kind';
  IF c.id IS NULL THEN RAISE EXCEPTION 'Modalidade inválida.';END IF;
  IF wf.workflow='simplified' THEN
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
   IF NOT coalesce(readiness_v118,false) THEN RAISE EXCEPTION 'Configuração do modelo simplificado precisa de revisão pela Prefeitura: confira contrato, Protocolo, unidade e autoridade.';END IF;
   pol.kind:=c.id;pol.required_kinds:=ARRAY['identificacao'];pol.source:='Base legal a registrar no parecer do caso concreto.';pol.tax_required:=false;pol.review_department_id:=wf.review_department_id;pol.authority_id:=wf.authority_id;pol.options_v99:=jsonb_build_object('workflow','simplified');
  ELSE
   SELECT * INTO pol FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=c.id AND active;
   IF pol.kind IS NULL OR pol.review_department_id IS NULL OR pol.authority_id IS NULL THEN RAISE EXCEPTION 'Tipo ainda não habilitado pela Prefeitura.';END IF;
  END IF;
 ELSIF a='update_draft' THEN
  SELECT * INTO d FROM public.municipal_license_requests_v97 WHERE id=(payload->>'id')::uuid AND municipality_id=m AND author_id=p.id AND status IN('rascunho','pendencia') FOR UPDATE;
  IF d.id IS NULL OR mode NOT IN('externo','protocolo') THEN RAISE EXCEPTION 'Rascunho não autorizado.' USING ERRCODE='42501';END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=d.kind;
 END IF;
 IF a IN('create','update_draft') THEN
  IF length(btrim(coalesce(payload->>'applicant',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'title',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 OR length(btrim(coalesce(payload->>'activity',''))) NOT BETWEEN 5 AND 4000 THEN RAISE EXCEPTION 'Confira requerente, atividade, local e descrição.';END IF;
  start_on:=nullif(payload->>'startDate','')::date;end_on:=nullif(payload->>'endDate','')::date;audience:=nullif(payload->>'publicEstimate','')::int;
  IF (c.period AND (start_on IS NULL OR end_on IS NULL)) OR (end_on IS NOT NULL AND (start_on IS NULL OR end_on<start_on)) OR (audience IS NOT NULL AND audience NOT BETWEEN 0 AND 10000000) THEN RAISE EXCEPTION 'Confira as datas e o público estimado.';END IF;
  IF a='create' THEN
   prior:=nullif(payload->>'renewalOf','')::uuid;
   IF prior IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 z WHERE z.id=prior AND z.municipality_id=m AND z.author_id=p.id AND z.kind=c.id AND z.status='emitido' AND z.lifecycle_v99='active') THEN RAISE EXCEPTION 'Licença anterior não autorizada para renovação.' USING ERRCODE='42501';END IF;
   INSERT INTO public.municipal_license_requests_v97(municipality_id,author_id,kind,client_key,applicant,title,address,activity,start_date,end_date,public_estimate,public_area,food,structures,sound,required_kinds,policy_source,tax_required,review_department_id,authority_id,options_v99,base_required_v99,renewal_of_v99)
   VALUES(m,p.id,c.id,key_id,btrim(payload->>'applicant'),btrim(payload->>'title'),btrim(payload->>'address'),btrim(payload->>'activity'),start_on,end_on,audience,coalesce((payload->>'publicArea')::boolean,false),coalesce((payload->>'food')::boolean,false),coalesce((payload->>'structures')::boolean,false),coalesce((payload->>'sound')::boolean,false),pol.required_kinds,pol.source,pol.tax_required,pol.review_department_id,pol.authority_id,pol.options_v99,pol.required_kinds,prior) RETURNING * INTO d;
  ELSE
   UPDATE public.municipal_license_requests_v97 SET applicant=btrim(payload->>'applicant'),title=btrim(payload->>'title'),address=btrim(payload->>'address'),activity=btrim(payload->>'activity'),start_date=start_on,end_date=end_on,public_estimate=audience,public_area=coalesce((payload->>'publicArea')::boolean,false),food=coalesce((payload->>'food')::boolean,false),structures=coalesce((payload->>'structures')::boolean,false),sound=coalesce((payload->>'sound')::boolean,false),updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
  END IF;
  req:=coalesce(d.base_required_v99,d.required_kinds);
  IF d.options_v99->>'workflow'='simplified' THEN req:=req||d.required_kinds;END IF;
  FOR cond IN SELECT * FROM jsonb_each(coalesce(d.options_v99->'conditional','{}'::jsonb)) LOOP
   IF (CASE cond.key WHEN 'publicArea' THEN d.public_area WHEN 'food' THEN d.food WHEN 'structures' THEN d.structures WHEN 'sound' THEN d.sound ELSE false END) THEN req:=req||ARRAY(SELECT jsonb_array_elements_text(cond.value));END IF;
  END LOOP;
  UPDATE public.municipal_license_requests_v97 SET required_kinds=ARRAY(SELECT DISTINCT unnest(req) ORDER BY 1) WHERE id=d.id RETURNING * INTO d;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,CASE WHEN a='create' THEN 'Solicitação criada.' ELSE 'Dados retificados.' END);
  RETURN jsonb_build_object('request',to_jsonb(d));
 END IF;
 SELECT * INTO d FROM public.municipal_license_requests_v97 r WHERE r.id=(payload->>'id')::uuid AND r.municipality_id=m AND (mode='admin' OR (mode='finance' AND (r.tax_required AND r.status IN('retorno','deferido','emitido','indeferido') OR private.protocol_fee_access_v141(m,'licencas',r.id,p.id,'finance_read'))) OR(mode='externo' AND r.author_id=p.id) OR(mode='protocolo' AND(r.status<>'rascunho' OR r.author_id=p.id)) OR(mode IN('fiscal','finance') AND ((r.review_department_id=p.department_id AND r.status IN('fiscalizacao','retorno','deferido','emitido','indeferido')) OR r.reviewer_id=p.id OR (r.authority_id=p.id AND r.status IN('retorno','deferido','emitido','indeferido'))))) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Solicitação fora do escopo.' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=d.kind;
 simple:=coalesce(d.options_v99->>'workflow','regulated')='simplified';
 allowed_docs:=c.documents||CASE WHEN simple THEN ARRAY['identificacao','art_rrt','complementar'] ELSE ARRAY[]::text[] END;
 IF a='reassign_authority' THEN
  IF mode<>'admin' OR d.status NOT IN('rascunho','triagem','fiscalizacao','pendencia','retorno') OR d.approved_by IS NOT NULL OR d.issued_at IS NOT NULL THEN RAISE EXCEPTION 'Correção administrativa disponível apenas antes da decisão.' USING ERRCODE='42501';END IF;
  target_authority:=nullif(payload->>'authorityId','')::uuid; note:=btrim(coalesce(payload->>'note',''));
  IF NOT private.license_urbanism_authority_v182(m,target_authority) OR private.license_actor_conflict_v212(m,d.id,d.author_id,d.reviewer_id,target_authority,d.applicant) OR length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Selecione autoridade competente distinta e registre justificativa.' USING ERRCODE='42501';END IF;
  IF target_authority=d.authority_id THEN RETURN jsonb_build_object('request',to_jsonb(d));END IF;
  PERFORM set_config('sigapro.license_authority_reason',note,true);
  UPDATE public.municipal_license_requests_v97 SET authority_id=target_authority,updated_at=clock_timestamp() WHERE id=d.id AND municipality_id=m RETURNING * INTO d;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'reassign_authority','Autoridade de Urbanismo corrigida. '||note);
  RETURN jsonb_build_object('request',to_jsonb(d));
 END IF;
 can_edit:=d.author_id=p.id AND mode IN('externo','protocolo') AND d.status IN('rascunho','pendencia');
 can_triage:=mode='protocolo' AND d.status='triagem';
 can_review:=mode IN('fiscal','finance') AND dep IS NOT NULL AND d.review_department_id=p.department_id AND d.authority_id IS DISTINCT FROM p.id AND d.status='fiscalizacao';
 can_decide:=d.authority_id=p.id AND NOT private.license_actor_conflict_v212(m,d.id,d.author_id,d.reviewer_id,p.id,d.applicant) AND private.license_urbanism_authority_v182(m,p.id) AND d.status='retorno';
 can_finance:=mode='finance' AND d.tax_required AND d.status='retorno' AND d.authority_id IS DISTINCT FROM p.id AND d.author_id IS DISTINCT FROM p.id AND d.reviewer_id IS DISTINCT FROM p.id AND d.review_department_id IS DISTINCT FROM p.department_id;
 can_proof:=d.author_id=p.id AND mode IN('externo','protocolo') AND d.tax_required AND d.status='retorno' AND d.fee_guide_v102 IS NOT NULL AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt');
 can_issue:=d.authority_id=p.id AND NOT private.license_actor_conflict_v212(m,d.id,d.author_id,d.reviewer_id,p.id,d.applicant) AND private.license_urbanism_authority_v182(m,p.id) AND d.status='deferido' AND d.approved_by=p.id;
 can_message:=simple AND d.status IN('triagem','pendencia','fiscalizacao','retorno','deferido') AND (d.author_id=p.id OR can_triage OR can_review OR can_decide OR can_finance OR can_issue);
 IF a='message' AND can_message THEN
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
  note:=btrim(coalesce(payload->>'note',''));key_id:=nullif(payload->>'messageKey','')::uuid;
  IF length(note) NOT BETWEEN 2 AND 5000 OR key_id IS NULL THEN RAISE EXCEPTION 'Informe a manifestação.';END IF;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail,message_key_v116) VALUES(d.id,m,p.id,p.full_name,'message',note,key_id)
  ON CONFLICT(request_id,actor_id,message_key_v116) WHERE message_key_v116 IS NOT NULL DO NOTHING;
  UPDATE public.municipal_license_requests_v97 SET updated_at=clock_timestamp() WHERE id=d.id;
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='fee_guide_register' AND can_finance THEN
  IF d.fee_guide_v102 IS NOT NULL OR coalesce(d.fee_review_v100->>'status','') IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Guia já registrada ou taxa encerrada. Não emita outra cobrança.';END IF;
  ref:=btrim(coalesce(payload->>'feeReference',''));guide_method:=payload->>'guideMethod';paid_cents:=nullif(payload->>'paidCents','')::bigint;guide_due:=nullif(payload->>'guideDue','')::date;
  IF length(ref) NOT BETWEEN 5 AND 120 OR guide_method IS NULL OR guide_method NOT IN('pix','boleto','both') OR paid_cents IS NULL OR paid_cents NOT BETWEEN 1 AND 10000000000 OR guide_due IS NULL OR guide_due<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Confira referência, modalidade, valor e vencimento da guia oficial.';END IF;
  IF nullif(d.options_v99->>'feeCents','') IS NOT NULL AND paid_cents IS DISTINCT FROM (d.options_v99->>'feeCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da taxa configurada.';END IF;
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=(payload->>'attachmentId')::uuid AND x.request_id=d.id AND x.municipality_id=m AND x.document_kind='guia_taxa' AND x.author_id=p.id;
  IF att.id IS NULL THEN RAISE EXCEPTION 'Anexe a guia original emitida no sistema de arrecadação da Prefeitura.';END IF;
  UPDATE public.municipal_license_requests_v97 SET fee_guide_v102=jsonb_build_object('reference',ref,'method',guide_method,'amountCents',paid_cents,'dueDate',guide_due,'attachmentId',att.id,'documentHash',att.sha256,'registeredBy',p.id,'registeredAt',clock_timestamp(),'source','municipal_original'),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Guia original de arrecadação vinculada. Não representa pagamento.');
  PERFORM public.enqueue_notification_v1(d.author_id,'Guia de licença disponível','Consulte a guia original e seu vencimento no SIGAPRO.','info',NULL,CASE WHEN EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=d.author_id AND z.role IN('profissional_externo','property_owner','proprietario_consulta')) THEN '/externo/alvaras' ELSE '/prefeitura/alvaras' END||'?secao=detalhe&id='||d.id::text,'licenciamento','normal',p.id,'license-guide:'||d.id::text,jsonb_build_object('license_id',d.id));
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='finance_review' AND can_finance THEN
  finance_status:=payload->>'feeStatus';note:=btrim(coalesce(payload->>'note',''));ref:=btrim(coalesce(payload->>'feeReference',''));paid_cents:=nullif(payload->>'paidCents','')::bigint;
  IF finance_status IS NULL OR finance_status NOT IN('documented_payment','exempt','rejected') OR length(note) NOT BETWEEN 5 AND 5000 OR length(ref) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe situação, referência documental e fundamento da conferência.';END IF;
  IF finance_status='documented_payment' AND (paid_cents IS NULL OR paid_cents NOT BETWEEN 1 AND 10000000000) THEN RAISE EXCEPTION 'Informe o valor documentalmente conferido.';END IF;
  IF finance_status='documented_payment' AND nullif(d.options_v99->>'feeCents','') IS NOT NULL AND paid_cents IS DISTINCT FROM (d.options_v99->>'feeCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da taxa configurada. Revise a cobrança conforme a legislação.';END IF;
  IF finance_status='documented_payment' AND d.fee_guide_v102 IS NOT NULL AND paid_cents IS DISTINCT FROM (d.fee_guide_v102->>'amountCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da guia registrada.';END IF;
  IF finance_status='documented_payment' AND NOT EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 x WHERE x.request_id=d.id AND x.municipality_id=m AND x.document_kind='comprovante_taxa') THEN RAISE EXCEPTION 'Anexe o comprovante da taxa antes de concluir a conferência.';END IF;
  UPDATE public.municipal_license_requests_v97 SET fee_review_v100=jsonb_build_object('status',finance_status,'reference',ref,'note',note,'paidCents',CASE WHEN finance_status='documented_payment' THEN paid_cents END,'reviewerId',p.id,'reviewerName',p.full_name,'at',clock_timestamp(),'method','documentary'),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Conferência financeira documental: '||finance_status);
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='inspection_save' AND can_review THEN
  checklist:=coalesce(d.options_v99->'inspection','[]'::jsonb);config:=payload->'inspectionResults';note:=btrim(coalesce(payload->>'note',''));
  IF jsonb_typeof(config) IS DISTINCT FROM 'object' OR length(note) NOT BETWEEN 5 AND 5000 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(checklist) v WHERE coalesce(config->>v,'') NOT IN('conforme','nao_conforme','nao_aplicavel')) OR EXISTS(SELECT 1 FROM jsonb_object_keys(config) v WHERE NOT(checklist ? v)) THEN RAISE EXCEPTION 'Preencha todos os itens da vistoria e o parecer.';END IF;
  UPDATE public.municipal_license_requests_v97 SET inspection_v99=jsonb_build_object('results',config,'note',note,'at',clock_timestamp(),'by',p.full_name),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Vistoria registrada.');RETURN jsonb_build_object('ok',true);
 END IF;
 IF a IN('suspend','restore','revoke') THEN
  IF d.authority_id IS DISTINCT FROM p.id OR NOT private.license_urbanism_authority_v182(m,p.id) OR d.status<>'emitido' THEN RAISE EXCEPTION 'Alteração de vigência não autorizada.' USING ERRCODE='42501';END IF;
  note:=btrim(coalesce(payload->>'note',''));IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Fundamente a decisão.';END IF;
  lifecycle:=CASE WHEN a='suspend' AND d.lifecycle_v99='active' THEN 'suspended' WHEN a='restore' AND d.lifecycle_v99='suspended' AND d.valid_until>=current_date THEN 'active' WHEN a='revoke' AND d.lifecycle_v99 IN('active','suspended') THEN 'revoked' ELSE NULL END;
  IF lifecycle IS NULL THEN RAISE EXCEPTION 'Transição de vigência inválida.';END IF;
  UPDATE public.municipal_license_requests_v97 SET lifecycle_v99=lifecycle,updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d),'canEdit',can_edit,'canMessage',can_message,'canAddDocuments',can_edit OR (simple AND can_message),'canTriage',can_triage,'canReview',can_review,'canDecide',can_decide,'canIssue',can_issue,'administrativeOriginConfirmed',private.license_administrative_origin_confirmed_v212(m,d.id,d.author_id,d.applicant) AND NOT private.license_technical_participant_v212(m,d.id,d.author_id),'canConfirmAdministrativeOrigin',mode='admin' AND p.id<>d.author_id AND p.id IS DISTINCT FROM d.reviewer_id AND d.status='retorno' AND d.approved_by IS NULL AND d.issued_at IS NULL AND private.license_protocol_origin_v212(m,d.id) AND NOT private.license_technical_participant_v212(m,d.id,d.author_id) AND NOT private.license_administrative_origin_confirmed_v212(m,d.id,d.author_id,d.applicant),'canReassignAuthority',mode='admin' AND d.status IN('rascunho','triagem','fiscalizacao','pendencia','retorno') AND d.approved_by IS NULL AND d.issued_at IS NULL,'authorityEligible',private.license_urbanism_authority_v182(m,d.authority_id),'authorityChanges',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',h.id,'reason',h.reason,'at',h.created_at) ORDER BY h.created_at,h.id),'[]'::jsonb) FROM private.license_authority_audit_v182 h WHERE h.request_id=d.id AND h.municipality_id=m),'canFinance',can_finance,'canSubmitPaymentProof',can_proof,'canManageValidity',d.authority_id=p.id AND private.license_urbanism_authority_v182(m,p.id) AND d.status='emitido','canRenew',d.author_id=p.id AND mode IN('externo','protocolo') AND d.status='emitido' AND d.lifecycle_v99='active','events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id),'[]') FROM public.municipal_license_events_v97 e WHERE e.request_id=d.id AND e.municipality_id=m),'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'filename',x.filename,'size_bytes',x.size_bytes,'sha256',x.sha256,'document_kind',x.document_kind) ORDER BY x.created_at,x.id),'[]') FROM public.municipal_license_pdfs_v97 x WHERE x.request_id=d.id AND x.municipality_id=m AND(x.document_kind<>'licenca_assinada' OR mode<>'externo' OR d.status='emitido') AND (x.document_kind<>'guia_taxa' OR mode<>'externo' OR (d.fee_guide_v102->>'attachmentId')=x.id::text) AND (x.document_kind<>'guia_protocolo' OR mode IN ('admin','finance') OR private.protocol_fee_access_v141(m,'licencas',d.id,p.id,'published_guide',x.id::text))));END IF;
 IF a='read' THEN
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=(payload->>'attachmentId')::uuid AND x.request_id=d.id AND x.municipality_id=m AND(x.document_kind<>'licenca_assinada' OR mode<>'externo' OR d.status='emitido') AND (x.document_kind<>'guia_taxa' OR mode<>'externo' OR (d.fee_guide_v102->>'attachmentId')=x.id::text) AND (x.document_kind<>'guia_protocolo' OR mode IN ('admin','finance') OR private.protocol_fee_access_v141(m,'licencas',d.id,p.id,'published_guide',x.id::text));
  IF att.id IS NULL THEN RAISE EXCEPTION 'Anexo fora do escopo.' USING ERRCODE='42501';END IF;
  RETURN to_jsonb(att);
 END IF;
 IF a IN('authorize_upload','register') THEN
  k:=coalesce(payload->>'documentKind','');nm:=btrim(coalesce(payload->>'filename',''));sz:=(payload->>'sizeBytes')::int;
  IF NOT(((can_edit OR (simple AND can_message)) AND k=ANY(allowed_docs)) OR(can_review AND k='complementar') OR(can_finance AND k='comprovante_taxa' AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt')) OR(can_finance AND k='guia_taxa' AND d.fee_guide_v102 IS NULL AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt')) OR(can_proof AND k='comprovante_taxa') OR(can_issue AND k='licenca_assinada') OR(k IN ('guia_protocolo','comprovante_protocolo') AND private.protocol_fee_access_v141(m,'licencas',d.id,p.id,'upload',k))) THEN RAISE EXCEPTION 'Anexo não autorizado nesta etapa.' USING ERRCODE='42501';END IF;
  IF sz IS NULL OR sz NOT BETWEEN 6 AND 3000000 OR length(nm) NOT BETWEEN 1 AND 180 OR nm !~* '[.]pdf$' OR nm~'[[:cntrl:]/]' OR position(chr(92) in nm)>0 THEN RAISE EXCEPTION 'PDF inválido.';END IF;
  IF (SELECT count(*) FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND document_kind<>'licenca_assinada')>=20 AND k<>'licenca_assinada' THEN RAISE EXCEPTION 'Limite de 20 PDFs.';END IF;
  IF k='licenca_assinada' AND EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND document_kind=k) THEN RAISE EXCEPTION 'Já existe um documento final vinculado.';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(m::text,7132026));
  PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',sz);
  IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true);END IF;
  IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado.' USING ERRCODE='42501';END IF;
  aid:=(payload->>'attachmentId')::uuid;h:=payload->>'sha256';obj:=payload->>'objectKey';
  IF aid IS NULL OR coalesce(h,'')!~'^[a-f0-9]{64}$' OR obj IS DISTINCT FROM 'municipalities/'||m::text||'/service-pdfs/'||d.id::text||'/'||aid::text||'.pdf' THEN RAISE EXCEPTION 'Referência inválida.';END IF;
  INSERT INTO public.municipal_license_pdfs_v97(id,request_id,municipality_id,author_id,document_kind,filename,object_key,sha256,size_bytes) VALUES(aid,d.id,m,p.id,k,nm,obj,h,sz);
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'anexo',k||': '||nm);
  RETURN jsonb_build_object('ok',true,'id',aid);
 END IF;
 note:=btrim(coalesce(payload->>'note',''));
 IF a='submit' AND can_edit THEN
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
  IF NOT private.license_route_ready_v116(m,d.review_department_id,d.authority_id) OR NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'A Prefeitura precisa regularizar as lotações responsáveis pelo expediente antes do protocolo.';END IF;
  IF NOT simple AND NOT EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=d.kind AND active) THEN RAISE EXCEPTION 'Tipo desabilitado; procure o Protocolo.';END IF;
  IF EXISTS(SELECT 1 FROM unnest(d.required_kinds) x WHERE NOT EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 f WHERE f.request_id=d.id AND f.municipality_id=m AND f.document_kind=x)) THEN RAISE EXCEPTION 'Checklist documental incompleto.';END IF;
  IF d.protocol_number IS NULL THEN
   SELECT nullif(btrim(ms.protocol_prefix),'') INTO prefix FROM public.municipality_settings ms WHERE ms.municipality_id=m LIMIT 1;
   d.year:=extract(year from current_date)::int;official:=public.next_tenant_protocol_number(m,coalesce(prefix,'PM'),d.year);
   IF EXISTS(SELECT 1 FROM public.processes x WHERE x.tenant_id=m AND x.protocol_number=official) OR EXISTS(SELECT 1 FROM public.municipal_service_requests x WHERE x.municipality_id=m AND x.protocol_number=official) OR EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 x WHERE x.municipality_id=m AND x.protocol_number=official) THEN RAISE EXCEPTION 'Sequência oficial já utilizada.';END IF;
   d.protocol_number:=official;
  END IF;
  st:='triagem';note:='Solicitação protocolada.';
 ELSIF a='forward' AND can_triage THEN
  IF simple THEN
   target_dept:=coalesce(nullif(payload->>'reviewDepartmentId','')::uuid,d.review_department_id);
   target_authority:=coalesce(nullif(payload->>'authorityId','')::uuid,d.authority_id);
   IF NOT private.license_route_ready_v116(m,target_dept,target_authority) THEN RAISE EXCEPTION 'Unidade ou autoridade sem habilitação para este expediente.';END IF;
   d.review_department_id:=target_dept;d.authority_id:=target_authority;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_id=d.review_department_id AND u.profile_id IS DISTINCT FROM d.authority_id AND u.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (u.department_code NOT IN('FIN','TRIB') OR u.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Unidade técnica sem servidor habilitado e distinto da autoridade.';END IF;
  st:='fiscalizacao';
 ELSIF a='pending' AND (can_triage OR can_review) THEN
  IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa da exigência documental.';END IF;
  IF simple AND payload ? 'requestedKinds' THEN
   IF jsonb_typeof(payload->'requestedKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Lista de documentos inválida.';END IF;
   requested_docs:=ARRAY(SELECT DISTINCT value FROM jsonb_array_elements_text(payload->'requestedKinds'));
   IF NOT(requested_docs<@allowed_docs) THEN RAISE EXCEPTION 'Documento fora do catálogo.';END IF;
   d.required_kinds:=ARRAY(SELECT DISTINCT unnest(d.required_kinds||requested_docs) ORDER BY 1);
   d.base_required_v99:=d.required_kinds;
   IF cardinality(requested_docs)>0 THEN note:=note||' · Documentos adicionais solicitados: '||array_to_string(requested_docs,', ');END IF;
  END IF;
  st:='pendencia';d.inspection_v99:=NULL;d.fee_review_v100:=NULL;
 ELSIF a='report' AND can_review THEN
  IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre o parecer técnico.';END IF;
  IF simple THEN
   legal_basis:=btrim(coalesce(payload->>'legalBasis',''));fee_choice:=coalesce(payload->>'feeChoice','');
   IF length(legal_basis) NOT BETWEEN 5 AND 2000 OR fee_choice NOT IN('required','not_applicable') THEN RAISE EXCEPTION 'Registre a base legal do caso e a incidência da taxa.';END IF;
   IF fee_choice='required' THEN
    PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);
    IF NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) f WHERE f.department_code IN('FIN','TRIB') AND f.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor') AND f.profile_id NOT IN(p.id,d.authority_id,d.author_id) AND f.department_id IS DISTINCT FROM d.review_department_id) THEN RAISE EXCEPTION 'Vincule servidor financeiro habilitado e distinto dos participantes.';END IF;
   END IF;
   d.policy_source:=legal_basis;d.tax_required:=fee_choice='required';d.options_v99:=d.options_v99||jsonb_build_object('feeChoice',fee_choice);
   note:=note||' · Base legal: '||legal_basis||' · Taxa: '||CASE WHEN d.tax_required THEN 'exigida' ELSE 'não incidente conforme parecer' END;
  END IF;
  IF jsonb_array_length(coalesce(d.options_v99->'inspection','[]'::jsonb))>0 AND d.inspection_v99 IS NULL THEN RAISE EXCEPTION 'Registre a vistoria antes do parecer.';END IF;st:='retorno';d.fiscal_report:=note;d.reviewer_id:=p.id;
 ELSIF a IN('approve','reject') AND can_decide THEN
  IF simple AND (coalesce(d.options_v99->>'feeChoice','') NOT IN('required','not_applicable') OR d.policy_source='Base legal a registrar no parecer do caso concreto.') THEN RAISE EXCEPTION 'Parecer precisa definir base legal e incidência da taxa.';END IF;
  IF d.fiscal_report IS NULL THEN RAISE EXCEPTION 'Parecer obrigatório ausente.';END IF;
  IF a='approve' AND d.tax_required AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Aguarde a conferência documental do Financeiro ou da dispensa legal.';END IF;
  d.fee_evidence:=CASE WHEN a='approve' AND d.tax_required THEN d.fee_review_v100->>'reference' ELSE NULL END;
  d.decision:=note;d.approved_by:=p.id;IF a='approve' THEN d.verification_v99:=coalesce(d.verification_v99,gen_random_uuid());END IF;st:=CASE WHEN a='approve' THEN 'deferido' ELSE 'indeferido' END;
 ELSIF a='issue' AND can_issue THEN
  IF payload->>'consent' IS DISTINCT FROM 'true' OR public.current_auth_subject() IS NULL OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject() OR coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' OR coalesce(payload->>'reauthEpoch','')!~'^[0-9]{10,11}$' THEN RAISE EXCEPTION 'Confirmação institucional de identidade obrigatória.' USING ERRCODE='42501';END IF;
  IF abs(extract(epoch from clock_timestamp())-(payload->>'reauthEpoch')::bigint)>120 THEN RAISE EXCEPTION 'Confirmação de identidade expirada.' USING ERRCODE='42501';END IF;
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND municipality_id=m AND document_kind='licenca_assinada' AND author_id=p.id;
  IF att.id IS NULL OR att.sha256 IS DISTINCT FROM payload->>'documentHash' THEN RAISE EXCEPTION 'Confira o PDF final antes de confirmar a emissão.';END IF;
  IF d.tax_required AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Conferência financeira pendente.';END IF;
  expires:=nullif(payload->>'validUntil','')::date;
  IF expires IS NULL OR expires<current_date OR(d.end_date IS NOT NULL AND expires>d.end_date) THEN RAISE EXCEPTION 'Informe a validade autorizada, respeitando o período da solicitação.';END IF;
  d.verification_v99:=coalesce(d.verification_v99,gen_random_uuid());d.valid_until:=expires;d.issued_at:=clock_timestamp();d.issued_by:=p.id;st:='emitido';
  signed_snapshot:=jsonb_build_object('requestId',d.id,'municipalityId',m,'protocol',d.protocol_number,'verification',d.verification_v99,'documentHash',att.sha256,'attachmentId',att.id,'validUntil',expires,'issuedAt',d.issued_at,'authorityId',p.id,'authorityName',p.full_name,'decision',d.decision,'note',note,'method','password_reauthenticated_publication');
  signed_hash:=encode(sha256(convert_to(signed_snapshot::text,'UTF8')),'hex');d.publication_v100:=jsonb_build_object('snapshot',signed_snapshot,'sha256',signed_hash);
 ELSE RAISE EXCEPTION 'Movimentação não autorizada para esta etapa.' USING ERRCODE='42501';END IF;
 IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa ou parecer.';END IF;
 UPDATE public.municipal_license_requests_v97 SET status=st,review_department_id=d.review_department_id,authority_id=d.authority_id,required_kinds=d.required_kinds,base_required_v99=d.base_required_v99,policy_source=d.policy_source,tax_required=d.tax_required,options_v99=d.options_v99,publication_v100=d.publication_v100,fee_review_v100=d.fee_review_v100,verification_v99=d.verification_v99,inspection_v99=d.inspection_v99,protocol_number=d.protocol_number,year=d.year,fiscal_report=d.fiscal_report,reviewer_id=d.reviewer_id,decision=d.decision,approved_by=d.approved_by,fee_evidence=d.fee_evidence,valid_until=d.valid_until,issued_at=d.issued_at,issued_by=d.issued_by,updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);
 RETURN jsonb_build_object('request',to_jsonb(d));
END $function$;

CREATE OR REPLACE FUNCTION public.confirm_license_administrative_origin_v212(m uuid,rid uuid,attachment_id uuid,reason text,independent_confirmation boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE p public.profiles%rowtype; d public.municipal_license_requests_v97%rowtype; att public.municipal_license_pdfs_v97%rowtype; note text:=btrim(coalesce(reason,''));
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND role='prefeitura_admin' AND account_status='active' AND deleted_at IS NULL;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Conferência administrativa não autorizada.' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(m::text,209));
 SELECT * INTO d FROM public.municipal_license_requests_v97 WHERE id=rid AND municipality_id=m FOR UPDATE;
 IF d.id IS NULL OR p.id=d.author_id OR p.id=d.reviewer_id OR d.status<>'retorno' OR d.approved_by IS NOT NULL OR d.issued_at IS NOT NULL OR NOT private.license_protocol_origin_v212(m,d.id) OR independent_confirmation IS DISTINCT FROM true OR private.license_technical_participant_v212(m,d.id,d.author_id) THEN RAISE EXCEPTION 'Conferência independente restrita ao cadastramento administrativo antes da decisão.' USING ERRCODE='42501'; END IF;
 SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=attachment_id AND x.request_id=d.id AND x.municipality_id=m AND x.document_kind='identificacao' AND x.sha256~'^[a-f0-9]{64}$';
 IF length(note) NOT BETWEEN 20 AND 2000 OR att.id IS NULL THEN RAISE EXCEPTION 'Identifique o documento conferido e registre a justificativa.' USING ERRCODE='22023'; END IF;
 IF NOT private.license_administrative_origin_confirmed_v212(m,d.id,d.author_id,d.applicant) THEN
 INSERT INTO private.license_administrative_confirmation_v212(municipality_id,request_id,registrar_id,applicant_snapshot,identity_snapshot,attachment_id,attachment_hash,confirmed_by,reason) VALUES(m,d.id,d.author_id,d.applicant,private.license_identity_snapshot_v212(m,d.id),att.id,att.sha256,p.id,note)
 ON CONFLICT(municipality_id,request_id) DO UPDATE SET registrar_id=excluded.registrar_id,applicant_snapshot=excluded.applicant_snapshot,identity_snapshot=excluded.identity_snapshot,attachment_id=excluded.attachment_id,attachment_hash=excluded.attachment_hash,confirmed_by=excluded.confirmed_by,reason=excluded.reason,confirmed_at=clock_timestamp();
 INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'administrative_origin_confirmed','Conferência independente: cadastramento administrativo para terceiro. '||note);
 END IF;
 RETURN private.reconcile_license_succession_v210(m,p.id);
END $f$;

REVOKE ALL ON FUNCTION public.confirm_license_administrative_origin_v212(uuid,uuid,uuid,text,boolean) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.confirm_license_administrative_origin_v212(uuid,uuid,uuid,text,boolean) TO authenticated;

NOTIFY pgrst,'reload schema';
