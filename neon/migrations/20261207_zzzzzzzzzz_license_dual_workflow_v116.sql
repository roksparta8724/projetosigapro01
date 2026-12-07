-- V116: separate, audited municipal workflow choice; snapshot per request, same protocol and publication safeguards.
BEGIN;
CREATE TABLE IF NOT EXISTS private.license_workflow_settings_v116 (
 municipality_id uuid PRIMARY KEY REFERENCES public.municipalities(id), workflow text NOT NULL CHECK(workflow IN('regulated','simplified')), review_department_id uuid REFERENCES public.departments(id), authority_id uuid REFERENCES public.profiles(id), updated_by uuid NOT NULL REFERENCES public.profiles(id), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(workflow='regulated' OR (review_department_id IS NOT NULL AND authority_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS private.license_workflow_history_v116 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), municipality_id uuid NOT NULL REFERENCES public.municipalities(id), actor_id uuid NOT NULL REFERENCES public.profiles(id), settings jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

REVOKE ALL ON private.license_workflow_settings_v116,private.license_workflow_history_v116 FROM PUBLIC,authenticated,anonymous;

ALTER TABLE public.municipal_license_events_v97 ADD COLUMN IF NOT EXISTS message_key_v116 uuid;

CREATE UNIQUE INDEX IF NOT EXISTS municipal_license_message_idempotency_v116 ON public.municipal_license_events_v97(request_id,actor_id,message_key_v116) WHERE message_key_v116 IS NOT NULL;

CREATE OR REPLACE FUNCTION private.license_route_ready_v116(m uuid, dept uuid, authority uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $ready$
 SELECT EXISTS(SELECT 1 FROM public.departments d WHERE d.id=dept AND d.municipality_id=m AND d.is_active AND upper(d.code)<>'PROT')
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=authority AND p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL AND p.role IN('prefeitura_admin','prefeitura_supervisor'))
 AND EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_id=dept AND u.profile_id IS DISTINCT FROM authority AND u.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (u.department_code NOT IN('FIN','TRIB') OR u.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor')))
$ready$;

REVOKE ALL ON FUNCTION private.license_route_ready_v116(uuid,uuid,uuid) FROM PUBLIC,authenticated,anonymous;

DO $migration$
DECLARE def text;
BEGIN
 SELECT pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure) INTO def;
 IF position('license_workflow_settings_v116' in def)>0 THEN RETURN;END IF;
 IF position($old0$guide_due date;
BEGIN$old0$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 0 incompatível';END IF;
 def:=replace(def,$old0$guide_due date;
BEGIN$old0$,$new0$guide_due date; wf private.license_workflow_settings_v116%rowtype; simple boolean; can_message boolean; allowed_docs text[]; requested_docs text[]; legal_basis text; fee_choice text;
BEGIN$new0$);
 IF position($old1$ IF a='initialize_culture_health' THEN$old1$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 1 incompatível';END IF;
 def:=replace(def,$old1$ IF a='initialize_culture_health' THEN$old1$,$new1$ SELECT * INTO wf FROM private.license_workflow_settings_v116 WHERE municipality_id=m;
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
 IF a='initialize_culture_health' THEN$new1$);
 IF position($old2$jsonb_build_object('mode',mode,'catalog',$old2$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 2 incompatível';END IF;
 def:=replace(def,$old2$jsonb_build_object('mode',mode,'catalog',$old2$,$new2$jsonb_build_object('mode',mode,'workflow',coalesce(wf.workflow,'regulated'),'defaultDepartmentId',CASE WHEN mode IN('admin','protocolo') THEN wf.review_department_id END,'defaultAuthorityId',CASE WHEN mode IN('admin','protocolo') THEN wf.authority_id END,'catalog',$new2$);
 IF position($old3$'active',coalesce(po.active,false),'requiredKinds',coalesce(po.required_kinds,ca.suggested),'source',po.source,'taxRequired',coalesce(po.tax_required,false),'options',coalesce(po.options_v99,'{}'::jsonb)$old3$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 3 incompatível';END IF;
 def:=replace(def,$old3$'active',coalesce(po.active,false),'requiredKinds',coalesce(po.required_kinds,ca.suggested),'source',po.source,'taxRequired',coalesce(po.tax_required,false),'options',coalesce(po.options_v99,'{}'::jsonb)$old3$,$new3$'active',CASE WHEN wf.workflow='simplified' THEN true ELSE coalesce(po.active,false) END,'requiredKinds',CASE WHEN wf.workflow='simplified' THEN ARRAY['identificacao']::text[] ELSE coalesce(po.required_kinds,ca.suggested) END,'source',CASE WHEN wf.workflow='simplified' THEN NULL ELSE po.source END,'taxRequired',CASE WHEN wf.workflow='simplified' THEN false ELSE coalesce(po.tax_required,false) END,'options',CASE WHEN wf.workflow='simplified' THEN jsonb_build_object('workflow','simplified') ELSE coalesce(po.options_v99,'{}'::jsonb) END$new3$);
 IF position($old4$'departments',CASE WHEN mode='admin' THEN$old4$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 4 incompatível';END IF;
 def:=replace(def,$old4$'departments',CASE WHEN mode='admin' THEN$old4$,$new4$'departments',CASE WHEN mode IN('admin','protocolo') THEN$new4$);
 IF position($old5$'authorities',CASE WHEN mode='admin' THEN$old5$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 5 incompatível';END IF;
 def:=replace(def,$old5$'authorities',CASE WHEN mode='admin' THEN$old5$,$new5$'authorities',CASE WHEN mode IN('admin','protocolo') THEN$new5$);
 IF position($old6$config:=coalesce(payload->'options','{}'::jsonb);$old6$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 6 incompatível';END IF;
 def:=replace(def,$old6$config:=coalesce(payload->'options','{}'::jsonb);$old6$,$new6$config:=coalesce(payload->'options','{}'::jsonb);
  IF config ? 'workflow' THEN RAISE EXCEPTION 'Modelo definido pela configuração municipal, não pela modalidade.';END IF;$new6$);
 IF position($old7$  SELECT * INTO pol FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=c.id AND active;
  IF pol.kind IS NULL OR pol.review_department_id IS NULL OR pol.authority_id IS NULL THEN RAISE EXCEPTION 'Tipo ainda não habilitado pela Prefeitura.';END IF;$old7$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 7 incompatível';END IF;
 def:=replace(def,$old7$  SELECT * INTO pol FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=c.id AND active;
  IF pol.kind IS NULL OR pol.review_department_id IS NULL OR pol.authority_id IS NULL THEN RAISE EXCEPTION 'Tipo ainda não habilitado pela Prefeitura.';END IF;$old7$,$new7$  IF c.id IS NULL THEN RAISE EXCEPTION 'Modalidade inválida.';END IF;
  IF wf.workflow='simplified' THEN
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
   IF NOT private.license_route_ready_v116(m,wf.review_department_id,wf.authority_id) THEN RAISE EXCEPTION 'Configuração do modelo simplificado precisa de revisão pela Prefeitura.';END IF;
   pol.kind:=c.id;pol.required_kinds:=ARRAY['identificacao'];pol.source:='Base legal a registrar no parecer do caso concreto.';pol.tax_required:=false;pol.review_department_id:=wf.review_department_id;pol.authority_id:=wf.authority_id;pol.options_v99:=jsonb_build_object('workflow','simplified');
  ELSE
   SELECT * INTO pol FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=c.id AND active;
   IF pol.kind IS NULL OR pol.review_department_id IS NULL OR pol.authority_id IS NULL THEN RAISE EXCEPTION 'Tipo ainda não habilitado pela Prefeitura.';END IF;
  END IF;$new7$);
 IF position($old8$  req:=coalesce(d.base_required_v99,d.required_kinds);$old8$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 8 incompatível';END IF;
 def:=replace(def,$old8$  req:=coalesce(d.base_required_v99,d.required_kinds);$old8$,$new8$  req:=coalesce(d.base_required_v99,d.required_kinds);
  IF d.options_v99->>'workflow'='simplified' THEN req:=req||d.required_kinds;END IF;$new8$);
 IF position($old9$ can_edit:=d.author_id=p.id$old9$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 9 incompatível';END IF;
 def:=replace(def,$old9$ can_edit:=d.author_id=p.id$old9$,$new9$ simple:=coalesce(d.options_v99->>'workflow','regulated')='simplified';
 allowed_docs:=c.documents||CASE WHEN simple THEN ARRAY['identificacao','art_rrt','complementar'] ELSE ARRAY[]::text[] END;
 can_edit:=d.author_id=p.id$new9$);
 IF position($old10$ IF a='fee_guide_register' AND can_finance THEN$old10$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 10 incompatível';END IF;
 def:=replace(def,$old10$ IF a='fee_guide_register' AND can_finance THEN$old10$,$new10$ can_message:=simple AND d.status IN('triagem','pendencia','fiscalizacao','retorno','deferido') AND (d.author_id=p.id OR can_triage OR can_review OR can_decide OR can_finance OR can_issue);
 IF a='message' AND can_message THEN
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
  note:=btrim(coalesce(payload->>'note',''));key_id:=nullif(payload->>'messageKey','')::uuid;
  IF length(note) NOT BETWEEN 2 AND 5000 OR key_id IS NULL THEN RAISE EXCEPTION 'Informe a manifestação.';END IF;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail,message_key_v116) VALUES(d.id,m,p.id,p.full_name,'message',note,key_id)
  ON CONFLICT(request_id,actor_id,message_key_v116) WHERE message_key_v116 IS NOT NULL DO NOTHING;
  UPDATE public.municipal_license_requests_v97 SET updated_at=clock_timestamp() WHERE id=d.id;
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='fee_guide_register' AND can_finance THEN$new10$);
 IF position($old11$'canEdit',can_edit,'canTriage',can_triage$old11$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 11 incompatível';END IF;
 def:=replace(def,$old11$'canEdit',can_edit,'canTriage',can_triage$old11$,$new11$'canEdit',can_edit,'canMessage',can_message,'canAddDocuments',can_edit OR (simple AND can_message),'canTriage',can_triage$new11$);
 IF position($old12$(can_edit AND k=ANY(c.documents))$old12$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 12 incompatível';END IF;
 def:=replace(def,$old12$(can_edit AND k=ANY(c.documents))$old12$,$new12$((can_edit OR (simple AND can_message)) AND k=ANY(allowed_docs))$new12$);
 IF position($old13$IF NOT EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=d.kind AND active) THEN$old13$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 13 incompatível';END IF;
 def:=replace(def,$old13$IF NOT EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=d.kind AND active) THEN$old13$,$new13$IF NOT simple AND NOT EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=d.kind AND active) THEN$new13$);
 IF position($old14$ ELSIF a='forward' AND can_triage THEN
$old14$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 14 incompatível';END IF;
 def:=replace(def,$old14$ ELSIF a='forward' AND can_triage THEN
$old14$,$new14$ ELSIF a='forward' AND can_triage THEN
  IF simple THEN
   target_dept:=coalesce(nullif(payload->>'reviewDepartmentId','')::uuid,d.review_department_id);
   target_authority:=coalesce(nullif(payload->>'authorityId','')::uuid,d.authority_id);
   IF NOT private.license_route_ready_v116(m,target_dept,target_authority) THEN RAISE EXCEPTION 'Unidade ou autoridade sem habilitação para este expediente.';END IF;
   d.review_department_id:=target_dept;d.authority_id:=target_authority;
  END IF;
$new14$);
 IF position($old15$ ELSIF a='pending' AND (can_triage OR can_review) THEN st:='pendencia';d.inspection_v99:=NULL;d.fee_review_v100:=NULL;$old15$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 15 incompatível';END IF;
 def:=replace(def,$old15$ ELSIF a='pending' AND (can_triage OR can_review) THEN st:='pendencia';d.inspection_v99:=NULL;d.fee_review_v100:=NULL;$old15$,$new15$ ELSIF a='pending' AND (can_triage OR can_review) THEN
  IF simple AND payload ? 'requestedKinds' THEN
   IF jsonb_typeof(payload->'requestedKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Lista de documentos inválida.';END IF;
   requested_docs:=ARRAY(SELECT DISTINCT value FROM jsonb_array_elements_text(payload->'requestedKinds'));
   IF NOT(requested_docs<@allowed_docs) THEN RAISE EXCEPTION 'Documento fora do catálogo.';END IF;
   d.required_kinds:=ARRAY(SELECT DISTINCT unnest(d.required_kinds||requested_docs) ORDER BY 1);
   d.base_required_v99:=d.required_kinds;
   IF cardinality(requested_docs)>0 THEN note:=note||' · Documentos adicionais solicitados: '||array_to_string(requested_docs,', ');END IF;
  END IF;
  st:='pendencia';d.inspection_v99:=NULL;d.fee_review_v100:=NULL;$new15$);
 IF position($old16$ ELSIF a='report' AND can_review THEN IF jsonb_array_length$old16$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 16 incompatível';END IF;
 def:=replace(def,$old16$ ELSIF a='report' AND can_review THEN IF jsonb_array_length$old16$,$new16$ ELSIF a='report' AND can_review THEN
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
  IF jsonb_array_length$new16$);
 IF position($old17$  IF d.fiscal_report IS NULL THEN$old17$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 17 incompatível';END IF;
 def:=replace(def,$old17$  IF d.fiscal_report IS NULL THEN$old17$,$new17$  IF simple AND (coalesce(d.options_v99->>'feeChoice','') NOT IN('required','not_applicable') OR d.policy_source='Base legal a registrar no parecer do caso concreto.') THEN RAISE EXCEPTION 'Parecer precisa definir base legal e incidência da taxa.';END IF;
  IF d.fiscal_report IS NULL THEN$new17$);
 IF position($old18$ SET status=st,publication_v100=d.publication_v100$old18$ in def)=0 THEN RAISE EXCEPTION 'V116: âncora 18 incompatível';END IF;
 def:=replace(def,$old18$ SET status=st,publication_v100=d.publication_v100$old18$,$new18$ SET status=st,review_department_id=d.review_department_id,authority_id=d.authority_id,required_kinds=d.required_kinds,base_required_v99=d.base_required_v99,policy_source=d.policy_source,tax_required=d.tax_required,options_v99=d.options_v99,publication_v100=d.publication_v100$new18$);
 EXECUTE def;
END $migration$;

NOTIFY pgrst,'reload schema';
COMMIT;
