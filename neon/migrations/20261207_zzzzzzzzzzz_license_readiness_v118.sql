-- V118: verify current operational readiness and prevent incomplete administrative decisions.
BEGIN;
DO $migration$
DECLARE def text;
BEGIN
 SELECT pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure) INTO def;
 IF position('readiness_v118' in def)>0 THEN RETURN;END IF;
 IF position($old0$fee_choice text;
BEGIN$old0$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 0 incompatível';END IF;
 def:=replace(def,$old0$fee_choice text;
BEGIN$old0$,$new0$fee_choice text; readiness_v118 boolean; plan_v118 jsonb;
BEGIN$new0$);
 IF position($old1$ SELECT * INTO wf FROM private.license_workflow_settings_v116 WHERE municipality_id=m;$old1$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 1 incompatível';END IF;
 def:=replace(def,$old1$ SELECT * INTO wf FROM private.license_workflow_settings_v116 WHERE municipality_id=m;$old1$,$new1$ SELECT * INTO wf FROM private.license_workflow_settings_v116 WHERE municipality_id=m;
 IF wf.workflow='simplified' THEN
  plan_v118:=private.plan_entitlements_snapshot_v111(m);
  readiness_v118:=coalesce((plan_v118->>'contractActive')::boolean,false)
   AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['Protocolo digital','Analise tecnica','Assinatura','Financeiro']) AS required_module(name)
    WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(plan_v118->'modules','[]'::jsonb)) AS contracted(name)
      WHERE public.normalize_plan_module_key_v1(contracted.name)=public.normalize_plan_module_key_v1(required_module.name)))
   AND private.license_route_ready_v116(m,wf.review_department_id,wf.authority_id)
   AND EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor'));
 END IF;$new1$);
 IF position($old2$'workflow',coalesce(wf.workflow,'regulated'),'defaultDepartmentId'$old2$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 2 incompatível';END IF;
 def:=replace(def,$old2$'workflow',coalesce(wf.workflow,'regulated'),'defaultDepartmentId'$old2$,$new2$'workflow',coalesce(wf.workflow,'regulated'),'workflowReady',CASE WHEN wf.workflow='simplified' THEN coalesce(readiness_v118,false) ELSE true END,'defaultDepartmentId'$new2$);
 IF position($old3$'active',CASE WHEN wf.workflow='simplified' THEN true ELSE coalesce(po.active,false) END$old3$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 3 incompatível';END IF;
 def:=replace(def,$old3$'active',CASE WHEN wf.workflow='simplified' THEN true ELSE coalesce(po.active,false) END$old3$,$new3$'active',CASE WHEN wf.workflow='simplified' THEN coalesce(readiness_v118,false) ELSE coalesce(po.active,false) END$new3$);
 IF position($old4$IF NOT private.license_route_ready_v116(m,wf.review_department_id,wf.authority_id) THEN RAISE EXCEPTION 'Configuração do modelo simplificado precisa de revisão pela Prefeitura.';END IF;$old4$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 4 incompatível';END IF;
 def:=replace(def,$old4$IF NOT private.license_route_ready_v116(m,wf.review_department_id,wf.authority_id) THEN RAISE EXCEPTION 'Configuração do modelo simplificado precisa de revisão pela Prefeitura.';END IF;$old4$,$new4$IF NOT coalesce(readiness_v118,false) THEN RAISE EXCEPTION 'Configuração do modelo simplificado precisa de revisão pela Prefeitura: confira contrato, Protocolo, unidade e autoridade.';END IF;$new4$);
 IF position($old5$can_review:=mode IN('fiscal','finance') AND d.review_department_id=p.department_id$old5$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 5 incompatível';END IF;
 def:=replace(def,$old5$can_review:=mode IN('fiscal','finance') AND d.review_department_id=p.department_id$old5$,$new5$can_review:=mode IN('fiscal','finance') AND dep IS NOT NULL AND d.review_department_id=p.department_id$new5$);
 IF position($old6$ ELSIF a='pending' AND (can_triage OR can_review) THEN
$old6$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 6 incompatível';END IF;
 def:=replace(def,$old6$ ELSIF a='pending' AND (can_triage OR can_review) THEN
$old6$,$new6$ ELSIF a='pending' AND (can_triage OR can_review) THEN
  IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa da exigência documental.';END IF;
$new6$);
 IF position($old7$ ELSIF a='report' AND can_review THEN
$old7$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 7 incompatível';END IF;
 def:=replace(def,$old7$ ELSIF a='report' AND can_review THEN
$old7$,$new7$ ELSIF a='report' AND can_review THEN
  IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre o parecer técnico.';END IF;
$new7$);
 IF position($old8$ IF a='submit' AND can_edit THEN
$old8$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 8 incompatível';END IF;
 def:=replace(def,$old8$ IF a='submit' AND can_edit THEN
$old8$,$new8$ IF a='submit' AND can_edit THEN
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
  IF NOT private.license_route_ready_v116(m,d.review_department_id,d.authority_id) OR NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'A Prefeitura precisa regularizar as lotações responsáveis pelo expediente antes do protocolo.';END IF;
$new8$);
 IF position($old9$  IF coalesce((payload->>'active')::boolean,false) AND (target_dept IS NULL$old9$ in def)=0 THEN RAISE EXCEPTION 'V118: âncora 9 incompatível';END IF;
 def:=replace(def,$old9$  IF coalesce((payload->>'active')::boolean,false) AND (target_dept IS NULL$old9$,$new9$  IF (target_dept IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.departments z WHERE z.id=target_dept AND z.municipality_id=m)) OR (target_authority IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=target_authority AND z.municipality_id=m)) THEN RAISE EXCEPTION 'Unidade ou autoridade fora do município.' USING ERRCODE='42501';END IF;
  IF coalesce((payload->>'active')::boolean,false) AND (target_dept IS NULL$new9$);
 EXECUTE def;
END $migration$;

NOTIFY pgrst,'reload schema';
COMMIT;
