BEGIN;
-- Independent, case-bound signed manifestations. Never create fictitious projects
-- or widen the existing communication workspace's authorization.
CREATE TABLE IF NOT EXISTS private.municipal_case_manifestation_v163 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 case_module text NOT NULL CHECK(case_module IN ('servicos','licencas','reurb')),
 case_id uuid NOT NULL,
 service_id uuid REFERENCES public.municipal_service_requests(id),
 license_id uuid REFERENCES public.municipal_license_requests_v97(id),
 reurb_id uuid REFERENCES public.municipal_reurb_cases_v157(id),
 actor_id uuid NOT NULL REFERENCES public.profiles(id),
 client_key uuid NOT NULL,
 snapshot jsonb NOT NULL,
 sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),
 signed_at timestamptz NOT NULL,
 UNIQUE(municipality_id,case_module,case_id,actor_id,client_key),
 CHECK((case_module='servicos' AND service_id=case_id AND license_id IS NULL AND reurb_id IS NULL AND service_id IS NOT NULL)
 OR (case_module='licencas' AND license_id=case_id AND service_id IS NULL AND reurb_id IS NULL AND license_id IS NOT NULL)
 OR (case_module='reurb' AND reurb_id=case_id AND service_id IS NULL AND license_id IS NULL AND reurb_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS municipal_case_manifestation_lookup_v163 ON private.municipal_case_manifestation_v163(municipality_id,case_module,case_id,signed_at DESC,id DESC);
ALTER TABLE private.municipal_case_manifestation_v163 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.municipal_case_manifestation_v163 FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION public.municipal_case_manifestation_v163(m uuid,a text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,private SET row_security TO off AS $case$
DECLARE p public.profiles%rowtype; src jsonb; subject text; body text; module_name text; license_name text; case_ref uuid; request_key uuid; protocol text; can_sign boolean:=false; stamp timestamptz; snap jsonb; record_row private.municipal_case_manifestation_v163%rowtype; result_rows jsonb; offset_rows int; unit_name text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true OR p.role NOT IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') THEN RAISE EXCEPTION 'Comunicação interna não autorizada.' USING ERRCODE='42501'; END IF;
 IF p.role NOT IN ('prefeitura_admin','prefeitura_supervisor') AND NOT EXISTS(SELECT 1 FROM public.departments d WHERE d.id=p.department_id AND d.municipality_id=m AND d.is_active) THEN RAISE EXCEPTION 'Lotação operacional não autorizada.' USING ERRCODE='42501'; END IF;
 IF a NOT IN ('list','sign') OR a IS NULL THEN RAISE EXCEPTION 'Operação inválida.'; END IF;
 module_name:=payload->>'module'; case_ref:=nullif(payload->>'caseId','')::uuid;
 IF case_ref IS NULL THEN RAISE EXCEPTION 'Expediente obrigatório.'; END IF;
 -- Reuse each native detail RPC, including its current role/tenant/record checks.
 CASE module_name
 WHEN 'servicos' THEN src:=public.municipal_service_v1(m,'detail',jsonb_build_object('id',case_ref));license_name:=CASE src#>>'{request,kind}' WHEN 'numeracao' THEN 'Numeração predial' WHEN 'vistoria' THEN 'Fiscalização' END;
 WHEN 'licencas' THEN src:=public.municipal_license_v97(m,'detail',jsonb_build_object('id',case_ref));license_name:=CASE WHEN src#>>'{request,kind}'='sanitaria' THEN 'Vigilância Sanitária' ELSE 'Alvarás diversos' END;
 WHEN 'reurb' THEN src:=public.municipal_reurb_v157(m,'detail',jsonb_build_object('id',case_ref));license_name:='Habitação e REURB';
 ELSE RAISE EXCEPTION 'Módulo inválido.';
 END CASE;
 protocol:=nullif(btrim(src#>>'{request,protocol_number}'),'');
 IF src#>>'{request,id}' IS DISTINCT FROM case_ref::text OR src#>>'{request,municipality_id}' IS DISTINCT FROM m::text OR protocol IS NULL THEN RAISE EXCEPTION 'Vínculo exige expediente oficial autorizado.' USING ERRCODE='42501'; END IF;
 BEGIN
  IF license_name IS NULL THEN RAISE EXCEPTION 'Modalidade sem licença.'; END IF;
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Escopo municipal v1',0);
  PERFORM public.assert_municipality_entitlement_v1(m,'module:'||license_name,0);
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Comunicação vinculada',0);
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
  can_sign:=true;
 EXCEPTION WHEN raise_exception OR insufficient_privilege THEN can_sign:=false;
 END;
 IF a='list' THEN
  offset_rows:=greatest(0,least(coalesce((payload->>'offset')::int,0),100000));
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.signed_at DESC,x.id DESC),'[]'::jsonb) INTO result_rows FROM (SELECT id, snapshot,sha256,signed_at FROM private.municipal_case_manifestation_v163 WHERE municipality_id=m AND case_module=module_name AND case_id=case_ref ORDER BY signed_at DESC,id DESC LIMIT 31 OFFSET offset_rows) x;
  RETURN jsonb_build_object('protocol',protocol,'canSign',can_sign,'rows',result_rows);
 END IF;
 IF NOT can_sign THEN RAISE EXCEPTION 'Assinatura ou módulo não contratado.' USING ERRCODE='42501'; END IF;
 -- Same server-only proof and two-minute reauthentication window as existing SIGAPRO.
 IF payload->>'consent' IS DISTINCT FROM 'true' OR coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' OR coalesce(payload->>'reauthEpoch','') !~ '^[0-9]{10}$' THEN RAISE EXCEPTION 'Confirme sua identidade pelo serviço de assinatura.' USING ERRCODE='42501'; END IF;
 IF abs(extract(epoch FROM clock_timestamp())-(payload->>'reauthEpoch')::bigint)>120 OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject() THEN RAISE EXCEPTION 'Confirmação de identidade expirada ou divergente.' USING ERRCODE='42501'; END IF;
 request_key:=nullif(payload->>'clientKey','')::uuid;subject:=btrim(coalesce(payload->>'subject',''));body:=btrim(coalesce(payload->>'body',''));
 IF request_key IS NULL OR length(subject) NOT BETWEEN 3 AND 200 OR length(body) NOT BETWEEN 5 AND 10000 THEN RAISE EXCEPTION 'Informe assunto e conteúdo da manifestação.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('case-manifestation:'||m::text||':'||p.id::text||':'||request_key::text,0));
 SELECT * INTO record_row FROM private.municipal_case_manifestation_v163 WHERE municipality_id=m AND case_module=module_name AND case_id=case_ref AND actor_id=p.id AND client_key=request_key;
 IF record_row.id IS NOT NULL THEN
  IF record_row.snapshot->>'subject' IS DISTINCT FROM subject OR record_row.snapshot->>'body' IS DISTINCT FROM body THEN RAISE EXCEPTION 'Registro já assinado com outro conteúdo.'; END IF;
 ELSE
  stamp:=clock_timestamp(); SELECT name INTO unit_name FROM public.departments WHERE id=p.department_id AND municipality_id=m;
  snap:=jsonb_build_object('municipalityId',m,'module',module_name,'caseId',case_ref,'protocol',protocol,'subject',subject,'body',body,'actorId',p.id,'actorName',p.full_name,'role',p.role,'unit',unit_name,'signedAt',stamp,'method','password_reauthenticated_sigapro');
  INSERT INTO private.municipal_case_manifestation_v163(municipality_id,case_module,case_id,service_id,license_id,reurb_id,actor_id,client_key,snapshot,sha256,signed_at)
  VALUES(m,module_name,case_ref,CASE WHEN module_name='servicos' THEN case_ref END,CASE WHEN module_name='licencas' THEN case_ref END,CASE WHEN module_name='reurb' THEN case_ref END,p.id,request_key,snap,encode(sha256(convert_to(snap::text,'UTF8')),'hex'),stamp) RETURNING * INTO record_row;
 END IF;
 RETURN jsonb_build_object('id',record_row.id,'snapshot',record_row.snapshot,'sha256',record_row.sha256,'signed_at',record_row.signed_at);
END $case$;
REVOKE ALL ON FUNCTION public.municipal_case_manifestation_v163(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_case_manifestation_v163(uuid,text,jsonb) TO authenticated;
COMMIT;
