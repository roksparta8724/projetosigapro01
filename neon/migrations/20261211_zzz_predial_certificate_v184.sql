-- V184: certidão de numeração vinculada ao requerimento concluído e ao PDF original.
-- No fixture records, automatic signing, grant or historical mutation.
BEGIN;
CREATE TABLE IF NOT EXISTS private.predial_certificate_v184(
 id uuid PRIMARY KEY,
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 request_id uuid NOT NULL UNIQUE REFERENCES public.municipal_service_requests(id),
 signer_id uuid NOT NULL REFERENCES public.profiles(id),
 snapshot jsonb NOT NULL,
 snapshot_sha256 text NOT NULL CHECK(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 pdf_sha256 text NOT NULL CHECK(pdf_sha256 ~ '^[a-f0-9]{64}$'),
 pdf_bytes integer NOT NULL CHECK(pdf_bytes BETWEEN 6 AND 3000000),
 object_key text NOT NULL UNIQUE,
 signed_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE private.predial_certificate_v184 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.predial_certificate_v184 FROM PUBLIC,anonymous,authenticated;

-- Reuse the authorized service view; the Urbanism supervisor gets a read-only
-- queue of completed numbering requests, never a protocol/finance permission.
DO $migration$
DECLARE original text; changed text; old_part text; new_part text; pairs jsonb;
BEGIN
 original:=pg_get_functiondef('public.municipal_service_v1(uuid,text,jsonb)'::regprocedure);
 IF position($a$mode='authority'$a$ IN original)>0 THEN RETURN;END IF;
 pairs:=jsonb_build_array(
 jsonb_build_array($a$ IF mode='none' THEN RAISE EXCEPTION$a$,$b$ IF mode='none' AND private.license_urbanism_authority_v182(m,p.id) THEN mode:='authority';END IF;
 IF mode='authority' AND a NOT IN ('context','list','detail','read') THEN RAISE EXCEPTION 'Autoridade possui consulta e emissão de certidão, não tramitação operacional.' USING ERRCODE='42501';END IF;
 IF mode='none' THEN RAISE EXCEPTION$b$),
 jsonb_build_array($a$WHEN 'externo' THEN 'module:Acesso externo' ELSE 'module:Protocolo digital'$a$,$b$WHEN 'externo' THEN 'module:Acesso externo' WHEN 'authority' THEN 'module:Numeração predial' ELSE 'module:Protocolo digital'$b$),
 jsonb_build_array($a$mode='admin' OR (mode='finance' AND$a$,$b$mode='admin' OR (mode='authority' AND r.kind='numeracao' AND r.status='concluido') OR (mode='finance' AND$b$)
 );
 changed:=original;
 FOR old_part,new_part IN SELECT value->>0,value->>1 FROM jsonb_array_elements(pairs) LOOP
  IF position(old_part IN changed)=0 THEN RAISE EXCEPTION 'V184: contrato de serviço mudou: %',left(old_part,100);END IF;
  changed:=replace(changed,old_part,new_part);
 END LOOP;
 EXECUTE changed;
END $migration$;

CREATE OR REPLACE FUNCTION public.municipal_predial_certificate_v184(m uuid,a text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $cert$
DECLARE p public.profiles%rowtype; d public.municipal_service_requests%rowtype; existing private.predial_certificate_v184%rowtype;
 rid uuid; cert_id uuid; core jsonb; snap jsonb; signed_stamp timestamptz; stamp text; sha text; pdf_hash text; pdf_length integer; object_path text;
 ready boolean:=false; signer_title text; scope_detail jsonb;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501';END IF;
 IF a NOT IN ('get','prepare','publish') OR a IS NULL THEN RAISE EXCEPTION 'Operação inválida.';END IF;
 rid:=nullif(payload->>'id','')::uuid;
 IF rid IS NULL THEN RAISE EXCEPTION 'Requerimento obrigatório.';END IF;
 scope_detail:=public.municipal_service_v1(m,'detail',jsonb_build_object('id',rid));
 IF scope_detail#>>'{request,id}' IS DISTINCT FROM rid::text THEN RAISE EXCEPTION 'Requerimento fora do escopo.' USING ERRCODE='42501';END IF;
 SELECT * INTO d FROM public.municipal_service_requests WHERE id=rid AND municipality_id=m AND kind='numeracao' FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Certidão restrita à Numeração Predial.' USING ERRCODE='42501';END IF;
 SELECT * INTO existing FROM private.predial_certificate_v184 WHERE municipality_id=m AND request_id=rid;
 signer_title:=coalesce(public._municipal_urbanism_authority_title_v1(p.id,m,'diretoria'),public._municipal_urbanism_authority_title_v1(p.id,m,'secretaria'));
 ready:=private.license_urbanism_authority_v182(m,p.id) AND d.author_id IS DISTINCT FROM p.id
  AND d.status='concluido' AND nullif(btrim(d.protocol_number),'') IS NOT NULL
  AND d.property_id IS NOT NULL AND nullif(btrim(d.inscription),'') IS NOT NULL
  AND nullif(btrim(d.proposed_number),'') IS NOT NULL AND nullif(btrim(d.registry_report),'') IS NOT NULL AND nullif(btrim(d.decision),'') IS NOT NULL
  AND EXISTS(SELECT 1 FROM public.properties x WHERE x.id=d.property_id AND x.municipality_id=m AND x.tenant_id=m AND x.iptu_code=d.inscription)
  AND (coalesce(d.fee_snapshot_v140->>'required','false')<>'true' OR coalesce(d.fee_review_v140->>'status','') IN ('documented_payment','exempt'))
  AND NOT EXISTS(SELECT 1 FROM public.municipal_protocol_fee_v141 f WHERE f.municipality_id=m AND f.module='servicos' AND f.request_id=rid AND (f.status NOT IN ('documented_payment','bank_confirmed','exempt','not_due') OR f.official_protocol IS DISTINCT FROM d.protocol_number));
 IF ready THEN
  BEGIN
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Numeração predial',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
  EXCEPTION WHEN raise_exception OR insufficient_privilege THEN ready:=false;
  END;
 END IF;
 IF a='get' THEN RETURN jsonb_build_object('canIssue',ready AND existing.id IS NULL,'certificate',CASE WHEN existing.id IS NULL THEN NULL ELSE to_jsonb(existing) END);END IF;
 IF NOT ready THEN RAISE EXCEPTION 'A emissão exige autoridade competente, cadastro concluído e situação financeira regular.' USING ERRCODE='42501';END IF;
 IF existing.id IS NOT NULL THEN RETURN jsonb_build_object('certificate',to_jsonb(existing),'alreadyIssued',true);END IF;
 core:=jsonb_build_object('municipalityId',m,'municipalityName',(SELECT name FROM public.municipalities WHERE id=m),'caseId',rid,'protocol',d.protocol_number,'applicant',d.applicant,'address',d.address,'inscription',d.inscription,'number',d.proposed_number,'signerId',p.id,'signerName',p.full_name,'signerTitle',signer_title,'method','password_reauthenticated_sigapro','documentType','certidao_numeracao_predial');
 IF a='prepare' THEN
  snap:=core||jsonb_build_object('certificateId',gen_random_uuid(),'signedAt',clock_timestamp());
  RETURN jsonb_build_object('snapshot',snap,'snapshotHash',encode(sha256(convert_to(snap::text,'UTF8')),'hex'));
 END IF;
 IF payload->>'consent' IS DISTINCT FROM 'true' OR coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' OR coalesce(payload->>'reauthEpoch','') !~ '^[0-9]{10,11}$' OR public.current_auth_subject() IS NULL OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject() THEN RAISE EXCEPTION 'Confirmação institucional de identidade obrigatória.' USING ERRCODE='42501';END IF;
 IF abs(extract(epoch FROM clock_timestamp())-(payload->>'reauthEpoch')::bigint)>120 THEN RAISE EXCEPTION 'Confirmação expirada.' USING ERRCODE='42501';END IF;
 snap:=payload->'snapshot';cert_id:=nullif(snap->>'certificateId','')::uuid;signed_stamp:=nullif(snap->>'signedAt','')::timestamptz;
 sha:=payload->>'snapshotHash';pdf_hash:=payload->>'pdfHash';pdf_length:=nullif(payload->>'pdfBytes','')::integer;object_path:=payload->>'objectKey';
 IF snap IS NULL OR (snap-'certificateId'-'signedAt') IS DISTINCT FROM core OR cert_id IS NULL OR signed_stamp IS NULL OR abs(extract(epoch FROM clock_timestamp()-signed_stamp))>120 OR sha IS DISTINCT FROM encode(sha256(convert_to(snap::text,'UTF8')),'hex') OR coalesce(pdf_hash,'') !~ '^[a-f0-9]{64}$' OR pdf_length IS NULL OR pdf_length NOT BETWEEN 6 AND 3000000 OR object_path IS DISTINCT FROM ('municipalities/'||m||'/predial-certificates/'||rid||'/'||pdf_hash||'.pdf') THEN RAISE EXCEPTION 'Original ou dados da certidão divergentes.' USING ERRCODE='42501';END IF;
 INSERT INTO private.predial_certificate_v184(id,municipality_id,request_id,signer_id,snapshot,snapshot_sha256,pdf_sha256,pdf_bytes,object_key,signed_at)
 VALUES(cert_id,m,rid,p.id,snap,sha,pdf_hash,pdf_length,object_path,signed_stamp) RETURNING * INTO existing;
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail)
 VALUES(rid,m,p.id,p.full_name,'certidao_emitida','Certidão de Numeração Predial assinada institucionalmente. Identificador: '||cert_id||' · SHA-256 do original: '||pdf_hash);
 RETURN jsonb_build_object('certificate',to_jsonb(existing));
END $cert$;
REVOKE ALL ON FUNCTION public.municipal_predial_certificate_v184(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_predial_certificate_v184(uuid,text,jsonb) TO authenticated;
COMMIT;
