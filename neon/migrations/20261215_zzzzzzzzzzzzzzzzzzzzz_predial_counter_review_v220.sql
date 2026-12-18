-- V220: separate third-party intake from technical acts; no historical backfill.
CREATE TABLE IF NOT EXISTS private.predial_intake_review_v220 (
 municipality_id uuid NOT NULL, request_id uuid NOT NULL, registrar_id uuid NOT NULL,
 reviewer_id uuid NOT NULL, fingerprint text NOT NULL, reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(municipality_id,request_id,registrar_id,fingerprint),
 CHECK (reviewer_id<>registrar_id AND fingerprint ~ '^[0-9a-f]{64}$')
);
REVOKE ALL ON private.predial_intake_review_v220 FROM PUBLIC,authenticated;
ALTER TABLE private.predial_intake_review_v220 ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.predial_gate_v220(
 technical boolean, conflict boolean, registrar boolean, counter_only boolean, reviewed boolean
) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $gate$
 SELECT CASE WHEN technical IS NOT FALSE THEN 'technical'
 WHEN conflict IS NOT FALSE THEN 'identity'
 WHEN registrar IS FALSE THEN 'eligible'
 WHEN registrar IS NULL OR counter_only IS NOT TRUE THEN 'origin'
 WHEN reviewed IS NOT TRUE THEN 'review'
 ELSE 'eligible' END
$gate$;
REVOKE ALL ON FUNCTION private.predial_gate_v220(boolean,boolean,boolean,boolean,boolean) FROM PUBLIC,authenticated;

CREATE OR REPLACE FUNCTION private.predial_review_v220(
 d public.municipal_service_requests, candidate uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public,private AS $review$
DECLARE
 who public.profiles%rowtype; technical boolean; only_intake boolean; proof text; fp text; reviewed boolean;
 conflict boolean; applicant_key text; signer_key text; digits text; gate text;
BEGIN
 SELECT * INTO who FROM public.profiles p WHERE p.municipality_id=d.municipality_id AND p.id=candidate
 AND p.account_status='active' AND p.deleted_at IS NULL;
 IF who.id IS NULL OR d.author_id IS NULL THEN RETURN jsonb_build_object('gate','origin'); END IF;
 SELECT coalesce(bool_or(e.action IN ('verify','report','complete','reject')),false),
  bool_and(coalesce(e.action IN ('rascunho','anexo','submit'),false)) AND bool_or(e.action='rascunho') AND bool_or(e.action='submit')
 INTO technical,only_intake FROM public.municipal_service_events e
 WHERE e.municipality_id=d.municipality_id AND e.request_id=d.id AND e.actor_id=candidate;
 applicant_key:=regexp_replace(translate(lower(d.applicant),'áàâãéêíóôõúüç','aaaaeeiooouuc'),'[^a-z0-9]','','g');
 signer_key:=regexp_replace(translate(lower(who.full_name),'áàâãéêíóôõúüç','aaaaeeiooouuc'),'[^a-z0-9]','','g');
 digits:=regexp_replace(d.applicant,'[^0-9]','','g');
 conflict:=coalesce(applicant_key,'')='' OR coalesce(signer_key,'')='' OR position(signer_key IN applicant_key)>0
 OR EXISTS(SELECT 1 FROM unnest(array[who.cpf::text,who.cpf_cnpj::text]) v
 WHERE length(regexp_replace(v,'[^0-9]','','g')) IN(11,14) AND position(regexp_replace(v,'[^0-9]','','g') IN digits)>0);
 IF candidate<>d.author_id AND EXISTS(SELECT 1 FROM public.profiles x
  WHERE x.id=d.author_id AND x.municipality_id=d.municipality_id AND
   (x.user_id=who.user_id OR (length(regexp_replace(coalesce(x.cpf,x.cpf_cnpj,''),'[^0-9]','','g'))=11
    AND regexp_replace(coalesce(x.cpf,x.cpf_cnpj,''),'[^0-9]','','g')=regexp_replace(coalesce(who.cpf,who.cpf_cnpj,''),'[^0-9]','','g')))) THEN
  conflict:=true;
 END IF;
 IF candidate=d.author_id THEN
  SELECT string_agg(x.id::text||':'||x.sha256,',' ORDER BY x.id) INTO proof
   FROM public.municipal_service_pdfs x WHERE x.municipality_id=d.municipality_id AND x.request_id=d.id
   AND x.document_kind='identificacao' AND x.sha256 ~ '^[0-9a-f]{64}$';
  fp:=encode(sha256(convert_to(jsonb_build_array(d.municipality_id,d.id,d.author_id,d.applicant,d.protocol_number,
    d.inscription,d.property_id,d.proposed_number,d.address,d.decision,d.registry_report,proof,who.full_name,who.user_id,who.cpf,who.cpf_cnpj)::text,'UTF8')),'hex');
  reviewed:=EXISTS(SELECT 1 FROM private.predial_intake_review_v220 c WHERE c.municipality_id=d.municipality_id
   AND c.request_id=d.id AND c.registrar_id=candidate AND c.reviewer_id<>candidate AND c.fingerprint=fp);
 END IF;
 gate:=private.predial_gate_v220(technical,conflict,candidate=d.author_id,
  d.intake_channel='balcao' AND only_intake AND EXISTS(SELECT 1 FROM public.municipal_service_events e WHERE e.municipality_id=d.municipality_id AND e.request_id=d.id AND e.action='verify' AND e.actor_id<>candidate) AND EXISTS(SELECT 1 FROM public.municipal_service_events e WHERE e.municipality_id=d.municipality_id AND e.request_id=d.id AND e.action='complete' AND e.actor_id<>candidate) AND proof IS NOT NULL AND d.status='concluido' AND d.protocol_number IS NOT NULL,reviewed);
 RETURN jsonb_build_object('gate',gate,'fingerprint',fp);
END $review$;
REVOKE ALL ON FUNCTION private.predial_review_v220(public.municipal_service_requests,uuid) FROM PUBLIC,authenticated;
-- Keep the existing RPC and all its plan, reauthentication, storage and publication checks.
DO $patch$
DECLARE
 f text:=pg_get_functiondef('public.municipal_predial_certificate_v184(uuid,text,jsonb)'::regprocedure);
 old_text text; new_text text;
BEGIN
 IF position('private.predial_review_v220' IN f)>0 THEN RETURN; END IF;
 old_text:=$old$IF a NOT IN ('get','prepare','publish')$old$;
 IF position(old_text IN f)=0 THEN RAISE EXCEPTION 'V220 action anchor'; END IF;
 f:=replace(f,old_text,$new$IF a NOT IN ('get','prepare','publish','confirm_intake')$new$);
 old_text:=$old$ready:=private.license_urbanism_authority_v182(m,p.id) AND d.author_id IS DISTINCT FROM p.id$old$;
 new_text:=$new$DECLARE
  gate text; review jsonb; can_review boolean:=false; authorized boolean;
 BEGIN
  authorized:=private.license_urbanism_authority_v182(m,p.id) IS TRUE AND nullif(btrim(signer_title),'') IS NOT NULL;
  IF authorized THEN
   gate:=private.predial_review_v220(d,p.id)->>'gate';
  END IF;
  IF p.role='prefeitura_admin' AND NOT coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false) AND d.author_id<>p.id AND existing.id IS NULL AND d.intake_channel='balcao'
    AND private.license_urbanism_authority_v182(m,d.author_id) THEN
   review:=private.predial_review_v220(d,d.author_id);
   can_review:=coalesce(review->>'gate'='review',false)
    AND NOT EXISTS(SELECT 1 FROM public.municipal_service_events e WHERE e.request_id=rid AND e.municipality_id=m
     AND e.actor_id=p.id AND e.action IN ('verify','report','complete','reject'))
    AND private.predial_review_v220(d,p.id)->>'gate'='eligible';
  END IF;
  IF a='confirm_intake' THEN
   IF can_review IS NOT TRUE OR payload->'confirmed' IS DISTINCT FROM 'true'::jsonb
    OR payload->>'fingerprint' IS DISTINCT FROM review->>'fingerprint' THEN
     RAISE EXCEPTION 'Conferência indisponível ou dados alterados. Consulte novamente.' USING ERRCODE='42501';
   END IF;
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Numeração predial',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
   INSERT INTO private.predial_intake_review_v220(municipality_id,request_id,registrar_id,reviewer_id,fingerprint)
    VALUES(m,rid,d.author_id,p.id,review->>'fingerprint');
   INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail)
    VALUES(rid,m,p.id,p.full_name,'conferencia_balcao','Identificação de terceiro conferida em atendimento de balcão. Registro: '||(review->>'fingerprint'));
   RETURN jsonb_build_object('confirmed',true);
  END IF;
  ready:=authorized AND coalesce(gate='eligible',false)$new$;
 IF (length(f)-length(replace(f,old_text,'')))<>length(old_text) THEN RAISE EXCEPTION 'V220 authority anchor'; END IF;
 f:=replace(f,old_text,new_text);
 old_text:=$old$IF a='get' THEN RETURN jsonb_build_object('canIssue',ready AND existing.id IS NULL,'certificate',CASE WHEN existing.id IS NULL THEN NULL ELSE to_jsonb(existing) END);END IF;$old$;
 new_text:=$new$IF a='get' THEN RETURN jsonb_build_object('canIssue',ready IS TRUE AND existing.id IS NULL,
    'certificate',CASE WHEN existing.id IS NULL THEN NULL ELSE to_jsonb(existing) END,
    'intakeReview',CASE WHEN can_review THEN review->>'fingerprint' END,
    'reason',CASE WHEN existing.id IS NOT NULL OR ready IS TRUE THEN NULL WHEN review->>'gate'='technical' THEN 'adminTechnical'
      WHEN review->>'gate'='eligible' THEN 'reviewed'
      WHEN authorized IS NOT TRUE THEN 'authority'
      WHEN gate='eligible' THEN 'requirements' ELSE gate END); END IF;
 END;$new$;
 IF position(old_text IN f)=0 THEN RAISE EXCEPTION 'V220 result anchor'; END IF;
 f:=replace(f,old_text,new_text);
 f:=replace(f,'IF NOT ready THEN RAISE EXCEPTION','IF ready IS NOT TRUE THEN RAISE EXCEPTION');
 IF position('IF ready IS NOT TRUE THEN RAISE EXCEPTION' IN f)=0 THEN RAISE EXCEPTION 'V220 readiness anchor'; END IF;
 EXECUTE f;
END $patch$;
DO $tests$
BEGIN
 IF EXISTS (
   SELECT 1 FROM (VALUES
    (false,false,true,true,true,'eligible'),
    (false,false,true,true,false,'review'),
    (false,false,true,false,true,'origin'),
    (false,true,true,true,true,'identity'),
    (true,false,true,true,true,'technical'),
    (true,false,false,false,false,'technical'),
    (false,false,false,false,false,'eligible'),
    (NULL,false,true,true,true,'technical'),
    (false,NULL,true,true,true,'identity'),
    (false,false,true,NULL,true,'origin'),
    (false,false,true,true,NULL,'review')
   ) AS tc(technical,conflict,registrar,counter_only,reviewed,expected)
   WHERE private.predial_gate_v220(technical,conflict,registrar,counter_only,reviewed) IS DISTINCT FROM expected
 ) THEN RAISE EXCEPTION 'V220: failed predial signature matrix'; END IF;
END $tests$;
NOTIFY pgrst,'reload schema';
