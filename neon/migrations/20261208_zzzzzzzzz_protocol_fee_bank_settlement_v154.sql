BEGIN;
-- V154: independent signed bank settlement for initial fees of standalone
-- municipal requests. The project ledger and documentary review remain intact.
CREATE TABLE IF NOT EXISTS public.protocol_fee_bank_receipts_v154(
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 module text NOT NULL CHECK(module IN ('servicos','licencas')),
 request_id uuid NOT NULL,
 guide_reference text NOT NULL UNIQUE,
 order_id text NOT NULL UNIQUE,payment_id text NOT NULL UNIQUE,
 request_header_id text NOT NULL,notification_id text NOT NULL,
 payload_sha256 text NOT NULL CHECK(payload_sha256 ~ '^[a-f0-9]{64}$'),
 guide_sha256 text NOT NULL CHECK(guide_sha256 ~ '^[a-f0-9]{64}$'),
 amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 10000000000),
 method text NOT NULL CHECK(method IN ('pix','boleto')),
 confirmed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(module,request_id),
 FOREIGN KEY(module,request_id) REFERENCES public.municipal_protocol_fee_v141(module,request_id)
);
ALTER TABLE public.protocol_fee_bank_receipts_v154 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.protocol_fee_bank_receipts_v154 FROM PUBLIC,anonymous,authenticated,sigapro_prod_webhook_worker;
DO $status$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.municipal_protocol_fee_v141'::regclass AND conname='municipal_protocol_fee_bank_status_v154') THEN
  ALTER TABLE public.municipal_protocol_fee_v141 DROP CONSTRAINT municipal_protocol_fee_v141_status_check;
  ALTER TABLE public.municipal_protocol_fee_v141 ADD CONSTRAINT municipal_protocol_fee_bank_status_v154 CHECK(status IN ('awaiting_guide','awaiting_payment','documented_payment','bank_confirmed','exempt','not_due'));
  ALTER TABLE public.municipal_protocol_fee_v141 ADD CONSTRAINT municipal_protocol_fee_bank_evidence_v154 CHECK(status<>'bank_confirmed' OR (paid_cents IS NOT NULL AND paid_cents=amount_cents AND guide_attachment_id IS NOT NULL AND guide_sha256 IS NOT NULL AND guide_sha256 ~ '^[a-f0-9]{64}$' AND guide_reference IS NOT NULL AND settlement_reference IS NOT NULL AND reviewer_id IS NULL AND proof_attachment_id IS NULL AND proof_sha256 IS NULL));
 END IF;
END $status$;
CREATE OR REPLACE FUNCTION private.protocol_fee_officialize_v141() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $official$
DECLARE mod text; k text; policy public.municipal_protocol_fee_policy_v141%rowtype; fee public.municipal_protocol_fee_v141%rowtype; actor uuid;
BEGIN
 IF NEW.protocol_number IS NULL OR OLD.protocol_number IS NOT NULL THEN RETURN NEW; END IF;
 mod:=CASE WHEN TG_TABLE_NAME='municipal_service_requests' THEN 'servicos' ELSE 'licencas' END;
 k:=CASE WHEN mod='servicos' THEN NEW.kind ELSE 'licenca:'||NEW.kind END;
 IF mod='servicos' AND k<>'numeracao' THEN RETURN NEW;END IF;
 SELECT * INTO fee FROM public.municipal_protocol_fee_v141 WHERE municipality_id=NEW.municipality_id AND module=mod AND request_id=NEW.id FOR UPDATE;
 SELECT * INTO policy FROM public.municipal_protocol_fee_policy_v141 WHERE municipality_id=NEW.municipality_id;
 IF fee.request_id IS NULL AND policy.municipality_id IS NULL THEN RETURN NEW;END IF;
 actor:=public.current_profile_id();
 IF fee.request_id IS NULL THEN
  IF k=ANY(policy.charged_kinds) THEN RAISE EXCEPTION 'Solicite e quite a taxa inicial de protocolo antes da oficialização.';END IF;
  INSERT INTO public.municipal_protocol_fee_v141(municipality_id,module,request_id,author_id,kind,applicant,amount_cents,source,status,official_protocol) VALUES(NEW.municipality_id,mod,NEW.id,NEW.author_id,k,NEW.applicant,0,policy.source,'not_due',NEW.protocol_number) RETURNING * INTO fee;
 ELSE
  IF fee.status NOT IN ('documented_payment','bank_confirmed','exempt','not_due') THEN RAISE EXCEPTION 'Aguarde a conferência financeira da taxa inicial de protocolo.';END IF;
  UPDATE public.municipal_protocol_fee_v141 SET official_protocol=NEW.protocol_number,updated_at=clock_timestamp() WHERE module=mod AND request_id=NEW.id RETURNING * INTO fee;
 END IF;
 INSERT INTO public.municipal_protocol_fee_events_v141(municipality_id,module,request_id,actor_id,action,snapshot) VALUES(NEW.municipality_id,mod,NEW.id,actor,'officialize',to_jsonb(fee));
 RETURN NEW;
END;
$official$;
CREATE OR REPLACE FUNCTION public.municipal_protocol_fee_v141(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $protocol$
DECLARE p public.profiles%rowtype; dep text; finance boolean; admin boolean; policy public.municipal_protocol_fee_policy_v141%rowtype; f public.municipal_protocol_fee_v141%rowtype; mod text; rid uuid; k text; author uuid; applicant_name text; req_status text; official text; cents bigint; source_text text; kinds text[]; detail jsonb; attachment uuid; hash text; reference text; due date; method text; proof uuid; received bigint; review_action text; justification text; settle_ref text; data jsonb; offset_value int; q text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501';END IF;
 SELECT upper(code) INTO dep FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 finance:=coalesce(dep IN ('FIN','TRIB') AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor'),false);admin:=p.role='prefeitura_admin';
 SELECT * INTO policy FROM public.municipal_protocol_fee_policy_v141 WHERE municipality_id=m;
 SELECT CASE WHEN taxa_protocolo>=0 AND taxa_protocolo<=100000000 AND taxa_protocolo=round(taxa_protocolo,2) THEN (taxa_protocolo*100)::bigint END INTO cents FROM public.tenant_settings WHERE tenant_id=m;
 IF a IN ('policy','save_policy','list') THEN
  IF NOT (finance OR admin) THEN RAISE EXCEPTION 'Acesso financeiro restrito.' USING ERRCODE='42501';END IF;
  PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN admin THEN 'module:Configurações' ELSE 'module:Financeiro' END,0);
  IF a='save_policy' THEN
   IF NOT admin THEN RAISE EXCEPTION 'Configuração restrita ao administrador.' USING ERRCODE='42501';END IF;
   source_text:=btrim(coalesce(payload->>'source',''));
   IF jsonb_typeof(payload->'kinds') IS DISTINCT FROM 'array' OR length(source_text) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe a base legal e as modalidades sujeitas à taxa.';END IF;
   SELECT coalesce(array_agg(DISTINCT x ORDER BY x),ARRAY[]::text[]) INTO kinds FROM jsonb_array_elements_text(payload->'kinds') x;
   IF EXISTS(SELECT 1 FROM unnest(kinds) x WHERE x<>'numeracao' AND NOT EXISTS(SELECT 1 FROM public.municipal_license_catalog_v97 c WHERE 'licenca:'||c.id=x)) THEN RAISE EXCEPTION 'Modalidade inválida.';END IF;
   IF cardinality(kinds)>0 AND (cents IS NULL OR cents<=0 OR NOT EXISTS(SELECT 1 FROM public.profiles u JOIN public.departments z ON z.id=u.department_id AND z.municipality_id=m AND z.is_active WHERE u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND upper(z.code) IN ('FIN','TRIB') AND u.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Configure taxa geral positiva e unidade financeira autorizada.';END IF;
   IF cardinality(kinds)>0 THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);END IF;
   INSERT INTO public.municipal_protocol_fee_policy_v141(municipality_id,charged_kinds,source,updated_by) VALUES(m,kinds,source_text,p.id) ON CONFLICT(municipality_id) DO UPDATE SET charged_kinds=excluded.charged_kinds,source=excluded.source,updated_by=p.id,updated_at=clock_timestamp();
   INSERT INTO public.municipal_protocol_fee_events_v141(municipality_id,module,request_id,actor_id,action,snapshot) VALUES(m,'policy',m,p.id,'save_policy',jsonb_build_object('kinds',kinds,'source',source_text,'amountCents',cents));
   RETURN jsonb_build_object('ok',true);
  ELSIF a='policy' THEN RETURN jsonb_build_object('mode',CASE WHEN admin THEN 'admin' ELSE 'finance' END,'configured',policy.municipality_id IS NOT NULL,'kinds',coalesce(to_jsonb(policy.charged_kinds),'[]'::jsonb),'source',policy.source,'amountCents',cents,'catalog',(SELECT jsonb_agg(jsonb_build_object('id','licenca:'||id,'title',title) ORDER BY title) FROM public.municipal_license_catalog_v97));
  ELSE
   offset_value:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));q:=left(btrim(coalesce(payload->>'search','')),100);
   SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO data FROM (SELECT * FROM public.municipal_protocol_fee_v141 f1 WHERE f1.municipality_id=m AND (q='' OR position(lower(q) IN lower(concat_ws(' ',f1.applicant,f1.official_protocol,f1.guide_reference,f1.request_id)))>0) ORDER BY f1.updated_at DESC,f1.request_id LIMIT 30 OFFSET offset_value) x;
   RETURN jsonb_build_object('rows',data,'mode',CASE WHEN admin THEN 'admin' ELSE 'finance' END);
  END IF;
 END IF;
 mod:=payload->>'module';rid:=nullif(payload->>'id','')::uuid;
 IF mod IS NULL OR mod NOT IN ('servicos','licencas') OR rid IS NULL THEN RAISE EXCEPTION 'Expediente inválido.';END IF;
 IF mod='servicos' THEN SELECT kind,author_id,applicant,status,protocol_number INTO k,author,applicant_name,req_status,official FROM public.municipal_service_requests WHERE municipality_id=m AND id=rid AND kind='numeracao' FOR UPDATE;
 ELSE SELECT 'licenca:'||kind,author_id,applicant,status,protocol_number INTO k,author,applicant_name,req_status,official FROM public.municipal_license_requests_v97 WHERE municipality_id=m AND id=rid FOR UPDATE;END IF;
 IF author IS NULL THEN RAISE EXCEPTION 'Expediente fora do escopo.' USING ERRCODE='42501';END IF;
 SELECT * INTO f FROM public.municipal_protocol_fee_v141 WHERE municipality_id=m AND module=mod AND request_id=rid FOR UPDATE;
 IF a IN ('quote','reserve') THEN
  IF NOT (finance AND f.request_id IS NOT NULL OR admin) THEN
   IF mod='servicos' THEN detail:=public.municipal_service_v1(m,'detail',jsonb_build_object('id',rid));ELSE detail:=public.municipal_license_v97(m,'detail',jsonb_build_object('id',rid));END IF;
  END IF;
  IF a='quote' THEN RETURN jsonb_build_object('configured',policy.municipality_id IS NOT NULL OR f.request_id IS NOT NULL,'required',CASE WHEN f.request_id IS NOT NULL THEN f.amount_cents>0 ELSE coalesce(k=ANY(policy.charged_kinds),false) AND official IS NULL END,'amountCents',coalesce(f.amount_cents,cents),'source',coalesce(f.source,policy.source),'record',CASE WHEN f.request_id IS NULL THEN NULL ELSE to_jsonb(f) END,'ready',CASE WHEN official IS NOT NULL THEN true WHEN f.request_id IS NOT NULL THEN f.status IN ('documented_payment','bank_confirmed','exempt','not_due') ELSE NOT coalesce(k=ANY(policy.charged_kinds),false) END);END IF;
  IF author<>p.id OR official IS NOT NULL OR req_status<>'rascunho' OR coalesce((detail->>'canEdit')::boolean,false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Solicitação de taxa não autorizada.' USING ERRCODE='42501';END IF;
  IF f.request_id IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'record',to_jsonb(f));END IF;
  IF NOT coalesce(k=ANY(policy.charged_kinds),false) OR cents IS NULL OR cents<=0 THEN RAISE EXCEPTION 'Taxa não configurada para este requerimento.';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN mod='servicos' THEN coalesce(detail->'requiredKinds','[]'::jsonb) ELSE coalesce(detail->'request'->'required_kinds','[]'::jsonb) END) required WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(detail->'attachments','[]'::jsonb)) doc WHERE doc->>'document_kind'=required)) THEN RAISE EXCEPTION 'Complete a documentação obrigatória antes de solicitar a guia.';END IF;
  INSERT INTO public.municipal_protocol_fee_v141(municipality_id,module,request_id,author_id,kind,applicant,amount_cents,source,status) VALUES(m,mod,rid,author,k,applicant_name,cents,policy.source,'awaiting_guide') RETURNING * INTO f;
 ELSIF a IN ('register_guide','review') THEN
  IF NOT finance OR f.request_id IS NULL OR author=p.id OR official IS NOT NULL OR req_status<>'rascunho' OR f.status NOT IN ('awaiting_guide','awaiting_payment') THEN RAISE EXCEPTION 'Operação financeira não autorizada.' USING ERRCODE='42501';END IF;
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);
  IF a='register_guide' THEN
   reference:=btrim(coalesce(payload->>'reference',''));due:=nullif(payload->>'dueDate','')::date;method:=payload->>'method';attachment:=nullif(payload->>'attachmentId','')::uuid;
   IF f.status<>'awaiting_guide' OR length(reference) NOT BETWEEN 5 AND 120 OR due IS NULL OR due<(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date OR method IS NULL OR method NOT IN ('pix','boleto','both') OR nullif(payload->>'amountCents','')::bigint IS DISTINCT FROM f.amount_cents THEN RAISE EXCEPTION 'Confira a guia original e o valor reservado.';END IF;
   IF mod='servicos' THEN SELECT sha256 INTO hash FROM public.municipal_service_pdfs WHERE municipality_id=m AND request_id=rid AND id=attachment AND document_kind='guia_protocolo' AND author_id=p.id;
   ELSE SELECT sha256 INTO hash FROM public.municipal_license_pdfs_v97 WHERE municipality_id=m AND request_id=rid AND id=attachment AND document_kind='guia_protocolo' AND author_id=p.id;END IF;
   IF hash IS NULL THEN RAISE EXCEPTION 'Anexe a guia original.';END IF;
   UPDATE public.municipal_protocol_fee_v141 SET status='awaiting_payment',guide_reference=reference,guide_attachment_id=attachment,guide_sha256=hash,due_date=due,payment_method=method,updated_at=clock_timestamp() WHERE module=mod AND request_id=rid RETURNING * INTO f;
  ELSE
   review_action:=payload->>'status';justification:=btrim(coalesce(payload->>'note',''));settle_ref:=btrim(coalesce(payload->>'reference',''));
   IF review_action IS NULL OR review_action NOT IN ('documented_payment','exempt') OR length(justification) NOT BETWEEN 10 AND 5000 OR length(settle_ref) NOT BETWEEN 5 AND 120 THEN RAISE EXCEPTION 'Informe a referência oficial e o fundamento da conferência.';END IF;
   IF review_action='documented_payment' THEN
    received:=nullif(payload->>'paidCents','')::bigint;proof:=nullif(payload->>'proofId','')::uuid;
    IF f.status<>'awaiting_payment' OR received IS DISTINCT FROM f.amount_cents OR payload->>'guideReference' IS DISTINCT FROM f.guide_reference THEN RAISE EXCEPTION 'Pagamento divergente da guia reservada.';END IF;
    IF mod='servicos' THEN SELECT sha256 INTO hash FROM public.municipal_service_pdfs WHERE municipality_id=m AND request_id=rid AND id=proof AND document_kind='comprovante_protocolo';
    ELSE SELECT sha256 INTO hash FROM public.municipal_license_pdfs_v97 WHERE municipality_id=m AND request_id=rid AND id=proof AND document_kind='comprovante_protocolo';END IF;
    IF hash IS NULL THEN RAISE EXCEPTION 'Comprovante original não localizado.';END IF;
   ELSE IF f.guide_reference IS NOT NULL THEN RAISE EXCEPTION 'A dispensa após emissão requer cancelamento da cobrança no arrecadador; não registre dispensa nesta etapa.';END IF;received:=NULL;proof:=NULL;hash:=NULL;END IF;
   UPDATE public.municipal_protocol_fee_v141 SET status=review_action,proof_attachment_id=proof,proof_sha256=hash,paid_cents=received,settlement_reference=settle_ref,reviewer_id=p.id,review_note=justification,updated_at=clock_timestamp() WHERE module=mod AND request_id=rid RETURNING * INTO f;
  END IF;
 ELSE RAISE EXCEPTION 'Operação inválida.';END IF;
 INSERT INTO public.municipal_protocol_fee_events_v141(municipality_id,module,request_id,actor_id,action,snapshot) VALUES(m,mod,rid,p.id,a,to_jsonb(f));
 RETURN jsonb_build_object('ok',true,'record',to_jsonb(f));
END;
$protocol$;
CREATE OR REPLACE FUNCTION public.protocol_fee_signed_settlement_v154(
 m uuid, order_value text, payment_value text, event_request text, event_notification text, event_hash text, observation jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $settle$
DECLARE f public.municipal_protocol_fee_v141%rowtype; prior public.protocol_fee_bank_receipts_v154%rowtype; ref text; mod text; rid uuid; method_value text; role_value text; target_url text; cents bigint; expected_hash text;
BEGIN
 -- Only the restricted worker may call this function, after HMAC and fresh bank GET.
 IF session_user<>'sigapro_prod_webhook_worker' THEN RAISE EXCEPTION 'Worker restrito obrigatório.' USING ERRCODE='42501';END IF;
 IF public.mp_prod_webhook_connection_v1(m) IS NULL THEN RETURN jsonb_build_object('status','bank_not_active','settled',false);END IF;
 ref:=observation->>'reference';
 IF ref IS NULL OR ref !~ '^SIGAPRO-AVULSO-V154-(servicos|licencas)-[a-f0-9]{32}$' THEN RETURN jsonb_build_object('status','unrecognized_reference','settled',false);END IF;
 mod:=split_part(ref,'-',4);rid:=split_part(ref,'-',5)::uuid;
 IF ref IS DISTINCT FROM 'SIGAPRO-AVULSO-V154-'||mod||'-'||replace(rid::text,'-','') THEN RETURN jsonb_build_object('status','unrecognized_reference','settled',false);END IF;
 IF coalesce(order_value,'') !~ '^[A-Za-z0-9_-]{6,100}$' OR coalesce(payment_value,'') !~ '^[A-Za-z0-9_-]{6,100}$'
 OR coalesce(event_request,'') !~ '^[A-Za-z0-9_-]{8,128}$' OR coalesce(length(event_notification),0) NOT BETWEEN 1 AND 128 OR coalesce(event_hash,'') !~ '^[a-f0-9]{64}$' THEN RETURN jsonb_build_object('status','invalid_evidence','settled',false);END IF;
 IF observation->'fetched' IS DISTINCT FROM 'true'::jsonb OR observation->'accredited' IS DISTINCT FROM 'true'::jsonb OR observation->>'paymentId' IS DISTINCT FROM payment_value OR observation->>'currency' IS DISTINCT FROM 'BRL' OR observation->>'status' IS DISTINCT FROM 'processed' OR observation->>'statusDetail' IS DISTINCT FROM 'accredited' OR observation->>'transactionStatus' IS DISTINCT FROM 'processed' OR observation->>'transactionStatusDetail' IS DISTINCT FROM 'accredited' THEN RETURN jsonb_build_object('status','awaiting_accreditation','settled',false);END IF;
 method_value:=observation->>'paymentMethod';
 IF method_value IS NULL OR method_value NOT IN ('pix','boleto') THEN RETURN jsonb_build_object('status','invalid_evidence','settled',false);END IF;
 -- Same lock order as V141: request before fee. Never generate a project.
 IF mod='servicos' THEN PERFORM 1 FROM public.municipal_service_requests WHERE id=rid AND municipality_id=m AND kind='numeracao' FOR UPDATE;
 ELSE PERFORM 1 FROM public.municipal_license_requests_v97 WHERE id=rid AND municipality_id=m FOR UPDATE;END IF;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','request_not_found','settled',false);END IF;
 SELECT * INTO f FROM public.municipal_protocol_fee_v141 WHERE municipality_id=m AND module=mod AND request_id=rid FOR UPDATE;
 IF f.request_id IS NULL THEN RETURN jsonb_build_object('status','fee_not_found','settled',false);END IF;
 SELECT * INTO prior FROM public.protocol_fee_bank_receipts_v154 WHERE module=mod AND request_id=rid;
 IF prior.request_id IS NOT NULL THEN
  IF prior.municipality_id=m AND prior.order_id=order_value AND prior.payment_id=payment_value AND f.status='bank_confirmed' THEN RETURN jsonb_build_object('status','already_settled','settled',true);END IF;
  RETURN jsonb_build_object('status','bank_identity_conflict','settled',false);
 END IF;
 IF f.status='awaiting_guide' THEN RETURN jsonb_build_object('status','awaiting_original_pdf','settled',false);END IF;
 IF f.status<>'awaiting_payment' OR f.official_protocol IS NOT NULL OR f.guide_reference IS DISTINCT FROM ref OR f.payment_method IS NULL OR f.payment_method NOT IN (method_value,'both') OR f.amount_cents<=0 THEN RETURN jsonb_build_object('status','fee_not_eligible','settled',false);END IF;
 cents:=f.amount_cents;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['amount','paidAmount','transactionAmount','transactionPaidAmount']) k WHERE jsonb_typeof(observation->k) IS DISTINCT FROM 'number' OR (observation->>k)::numeric IS DISTINCT FROM cents::numeric/100) THEN RETURN jsonb_build_object('status','amount_mismatch','settled',false);END IF;
 IF mod='servicos' THEN SELECT sha256 INTO expected_hash FROM public.municipal_service_pdfs WHERE id=f.guide_attachment_id AND municipality_id=m AND request_id=rid AND document_kind='guia_protocolo';
 ELSE SELECT sha256 INTO expected_hash FROM public.municipal_license_pdfs_v97 WHERE id=f.guide_attachment_id AND municipality_id=m AND request_id=rid AND document_kind='guia_protocolo';END IF;
 IF expected_hash IS NULL OR expected_hash !~ '^[a-f0-9]{64}$' OR expected_hash IS DISTINCT FROM f.guide_sha256 THEN RETURN jsonb_build_object('status','awaiting_original_pdf','settled',false);END IF;
 IF EXISTS(SELECT 1 FROM public.payment_guides WHERE bank_reference=order_value OR bank_payment_id=payment_value OR guide_number=ref) OR EXISTS(SELECT 1 FROM public.protocol_fee_bank_receipts_v154 WHERE order_id=order_value OR payment_id=payment_value) THEN RETURN jsonb_build_object('status','bank_identity_conflict','settled',false);END IF;
 INSERT INTO public.protocol_fee_bank_receipts_v154(municipality_id,module,request_id,guide_reference,order_id,payment_id,request_header_id,notification_id,payload_sha256,guide_sha256,amount_cents,method)
 VALUES(m,mod,rid,ref,order_value,payment_value,event_request,event_notification,event_hash,expected_hash,cents,method_value);
 UPDATE public.municipal_protocol_fee_v141 SET status='bank_confirmed',paid_cents=cents,settlement_reference='MP:'||payment_value,updated_at=clock_timestamp() WHERE municipality_id=m AND module=mod AND request_id=rid;
 SELECT p.role INTO role_value FROM public.profiles p WHERE p.id=f.author_id AND p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL;
 IF role_value IS NOT NULL THEN
  target_url:=CASE WHEN role_value IN ('profissional_externo','property_owner','proprietario_consulta') THEN '/externo/' ELSE '/prefeitura/' END||CASE WHEN mod='licencas' THEN 'alvaras?secao=detalhe&id='||rid::text ELSE 'servicos' END;
  PERFORM public.enqueue_notification_v1(f.author_id,'Pagamento confirmado pelo banco','A taxa inicial foi compensada pelo arrecadador. Acesse sua solicitação para protocolar.','info',NULL,target_url,'financeiro','normal',NULL,'protocol-fee-bank-v154:'||m||':'||mod||':'||rid,jsonb_build_object('module',mod,'request_id',rid,'fee_status','bank_confirmed'));
 END IF;
 RETURN jsonb_build_object('status','bank_confirmed','settled',true);
END $settle$;
REVOKE ALL ON FUNCTION public.protocol_fee_signed_settlement_v154(uuid,text,text,text,text,text,jsonb) FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION public.protocol_fee_signed_settlement_v154(uuid,text,text,text,text,text,jsonb) TO sigapro_prod_webhook_worker;
COMMIT;
