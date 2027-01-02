-- V260: independent Caixa Pix by key, with explicit manual statement reconciliation.
-- The existing Mercado Pago boleto and historical MP Pix remain untouched.
BEGIN;
CREATE TABLE IF NOT EXISTS sigapro_private.caixa_pix_v260(
 guide_id uuid PRIMARY KEY, municipality_id uuid NOT NULL, process_id uuid NOT NULL,
 txid text NOT NULL UNIQUE CHECK(txid ~ '^[A-Z0-9]{25}$'),
 payload text NOT NULL, amount numeric NOT NULL CHECK(amount>0),
 issued_by uuid NOT NULL, issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 end_to_end_id text UNIQUE, confirmed_by uuid, confirmed_at timestamptz, received_at timestamptz,
 CHECK((end_to_end_id IS NULL AND confirmed_by IS NULL AND confirmed_at IS NULL AND received_at IS NULL) OR
 (end_to_end_id ~ '^E[A-Za-z0-9]{31}$' AND confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL AND received_at IS NOT NULL))
);
REVOKE ALL ON sigapro_private.caixa_pix_v260 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION sigapro_private.pix_tlv_v260(k text,v text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $tlv$
BEGIN
 IF octet_length(v) NOT BETWEEN 1 AND 99 OR k !~ '^[0-9]{2}$' THEN RAISE EXCEPTION 'Campo Pix inválido'; END IF;
 RETURN k||lpad(octet_length(v)::text,2,'0')||v;
END $tlv$;
REVOKE ALL ON FUNCTION sigapro_private.pix_tlv_v260(text,text) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION sigapro_private.pix_crc_v260(v text) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $crc$
DECLARE raw bytea:=convert_to(v,'UTF8'); crc integer:=65535; i integer; j integer;
BEGIN
 FOR i IN 0..length(raw)-1 LOOP
  crc:=crc # (get_byte(raw,i)<<8);
  FOR j IN 1..8 LOOP
   crc:=CASE WHEN (crc & 32768)<>0 THEN ((crc<<1) # 4129) & 65535 ELSE (crc<<1) & 65535 END;
  END LOOP;
 END LOOP;
 RETURN upper(lpad(to_hex(crc),4,'0'));
END $crc$;
REVOKE ALL ON FUNCTION sigapro_private.pix_crc_v260(text) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION sigapro_private.pix_text_v260(v text,n integer) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $norm$
 SELECT left(btrim(regexp_replace(regexp_replace(translate(upper(v),'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','AAAAAEEEEIIIIOOOOOUUUUC'),'[^A-Z0-9 ]',' ','g'),' +',' ','g')),n)
$norm$;
REVOKE ALL ON FUNCTION sigapro_private.pix_text_v260(text,integer) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION public.get_active_municipal_collection_configuration_v1(_municipality_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $function$
DECLARE c public.municipal_collection_configurations; bank_ready boolean:=false; pix_route text; pix_ready boolean:=false;
BEGIN
 IF public.current_profile_id() IS NULL OR NOT (public.is_master() OR public.has_tenant_access(_municipality_id)) THEN
 RAISE EXCEPTION 'Sem acesso à modalidade de arrecadação desta Prefeitura'; END IF;
 SELECT * INTO c FROM public.municipal_collection_configurations WHERE municipality_id=_municipality_id AND status='active' ORDER BY version DESC LIMIT 1;
 IF c.id IS NULL THEN RETURN jsonb_build_object('municipality_id',_municipality_id,'mode','sigapro','status','not_configured','enabled',false,'bank_ready',false); END IF;
 IF c.mode='sigapro' AND c.environment='production' THEN
   SELECT EXISTS(SELECT 1 FROM public.municipal_payment_provider_connections p
   WHERE p.municipality_id=_municipality_id AND p.provider='mercado_pago' AND p.environment='production'
     AND p.status='active' AND p.last_test_status='ok' AND p.credentials_ciphertext IS NOT NULL AND p.webhook_secret_ciphertext IS NOT NULL) INTO bank_ready;
 END IF;
 SELECT CASE WHEN general_settings->>'bank_code'='104' THEN 'caixa_pix_chave' ELSE 'mercado_pago' END,
  coalesce(general_settings->>'bank_code'='104' AND general_settings->>'bank_collection_mode'='manual' AND general_settings->>'pix_enabled'='true' AND length(btrim(coalesce(general_settings->>'pix_key',''))) BETWEEN 1 AND 77 AND length(btrim(coalesce(general_settings->>'settlement_beneficiary','')))>0 AND length(btrim(coalesce(general_settings->>'pix_merchant_city','')))>0 AND length(regexp_replace(coalesce(general_settings->>'bank_beneficiary_document',''),'[^0-9]','','g')) IN (11,14),false)
 INTO pix_route,pix_ready FROM public.municipality_settings WHERE municipality_id=_municipality_id;
 RETURN jsonb_build_object('municipality_id',_municipality_id,'mode',c.mode,'status',c.status,'enabled',true,'supplier_code',c.supplier_code,
 'supplier_name',c.supplier_name,'integration_type',c.integration_type,'version',c.version,'environment',c.environment,'bank_ready',bank_ready,'pix_provider',coalesce(pix_route,'mercado_pago'),'pix_key_ready',coalesce(pix_ready,false) AND c.mode='sigapro' AND c.environment='production');
END $function$;
REVOKE ALL ON FUNCTION public.get_active_municipal_collection_configuration_v1(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_municipal_collection_configuration_v1(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.reserve_payment_guide_instrument_v254(_municipality_id uuid,_guide_code text,_method text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off'
AS $reserve$
DECLARE g public.payment_guides; c public.municipal_collection_configurations; ctx jsonb;
BEGIN
 IF _method IS NULL OR _method NOT IN ('boleto','pix') THEN RAISE EXCEPTION 'Modalidade bancária inválida'; END IF;
 IF _method='pix' AND EXISTS(SELECT 1 FROM public.municipality_settings s WHERE s.municipality_id=_municipality_id AND s.general_settings->>'bank_code'='104') THEN RAISE EXCEPTION 'Pix da Caixa utiliza a chave cadastrada, não o Mercado Pago'; END IF;
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code FOR UPDATE;
 PERFORM public.assert_dam_writer_v1(g);
 IF NOT public.authorize_payment_guide_charge_v1(_municipality_id,_guide_code)
 OR g.bank_payment_id IS NOT NULL OR g.municipal_external_document_id IS NOT NULL
 OR nullif(btrim(g.pix_code),'') IS NOT NULL OR nullif(btrim(g.barcode),'') IS NOT NULL OR nullif(btrim(g.digitable_line),'') IS NOT NULL
 OR g.collection_mode_snapshot='municipal_system' OR g.amount<=0 OR g.provider_environment='test'
 THEN RAISE EXCEPTION 'Guia já possui cobrança, documento ou configuração incompatível'; END IF;
 ctx:=public.get_payment_guide_payer_v251(_municipality_id,_guide_code);
 IF ctx->>'bankReady' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Arrecadação bancária de produção não habilitada'; END IF;
 SELECT * INTO STRICT c FROM public.municipal_collection_configurations WHERE municipality_id=_municipality_id AND status='active' AND mode='sigapro' AND environment='production' ORDER BY version DESC LIMIT 1 FOR SHARE;
 IF g.provider_issue_method IS NOT NULL AND g.provider_issue_method<>_method THEN RAISE EXCEPTION 'Esta guia já possui uma modalidade bancária reservada. Consulte a mesma cobrança.'; END IF;
 -- A lost network response must never lead to a new charge after the safe
 -- retry window. Finance must reconcile the original reference with the bank.
 IF g.provider_issue_reserved_at IS NOT NULL AND g.provider_issue_reserved_at<clock_timestamp()-interval '15 minutes' THEN
   RAISE EXCEPTION 'Emissão anterior pendente de conferência financeira. Não será criada outra cobrança.';
 END IF;
 UPDATE public.payment_guides SET provider_issue_method=_method,
 provider_issue_reserved_at=coalesce(provider_issue_reserved_at,clock_timestamp()),
 collection_configuration_id=coalesce(collection_configuration_id,c.id),
 collection_mode_snapshot=coalesce(collection_mode_snapshot,c.mode),
 collection_provider_snapshot=coalesce(collection_provider_snapshot,c.supplier_code),
 collection_configuration_version=coalesce(collection_configuration_version,c.version),
 collection_capabilities_snapshot=coalesce(collection_capabilities_snapshot,c.capabilities),
 collection_public_parameters_snapshot=coalesce(collection_public_parameters_snapshot,c.public_parameters)
 WHERE id=g.id RETURNING * INTO g;
 RETURN to_jsonb(g);
END $reserve$;
REVOKE ALL ON FUNCTION public.reserve_payment_guide_instrument_v254(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reserve_payment_guide_instrument_v254(uuid,text,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.protect_payment_guide_instrument_v254()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','sigapro_private' AS $guard$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.payment_provider='caixa_pix_chave' THEN RAISE EXCEPTION 'Emissão Pix por chave exige guia existente'; END IF;
   RETURN NEW;
 END IF;
 IF OLD.document_snapshot IS NULL AND NEW.document_snapshot IS NOT NULL AND NOT (coalesce(OLD.payment_provider,'')='caixa_pix_chave' AND EXISTS(SELECT 1 FROM sigapro_private.caixa_pix_v260 x WHERE x.guide_id=OLD.id AND x.payload=OLD.pix_code AND x.amount=OLD.amount)) AND (
   OLD.collection_mode_snapshot='municipal_system' OR OLD.payment_provider IS DISTINCT FROM 'mercado_pago'
   OR OLD.provider_environment IS NULL OR OLD.provider_environment NOT IN ('test','production')
   OR OLD.bank_reference IS NULL OR OLD.provider_charge_saved_at IS NULL
   OR NOT ((coalesce(OLD.barcode,'') ~ '^[0-9]{44}$' AND coalesce(OLD.digitable_line,'') ~ '^[0-9]{47,48}$')
       OR (OLD.bank_payment_id IS NOT NULL AND coalesce(OLD.pix_code,'') ~ '^000201.*BR\.GOV\.BCB\.PIX.*6304[0-9A-Fa-f]{4}$'))
 ) THEN RAISE EXCEPTION 'Documento DAM exige instrumento bancário registrado'; END IF;
 IF (OLD.provider_issue_method IS NOT NULL OR OLD.municipal_external_document_id IS NOT NULL)
 AND ROW(NEW.guide_number,NEW.amount,NEW.created_at,NEW.due_date,NEW.process_id,NEW.municipality_id) IS DISTINCT FROM ROW(OLD.guide_number,OLD.amount,OLD.created_at,OLD.due_date,OLD.process_id,OLD.municipality_id) THEN RAISE EXCEPTION 'Identidade da guia reservada imutável'; END IF;
 IF NEW.provider_attempt_generation IS DISTINCT FROM OLD.provider_attempt_generation OR
 (OLD.provider_issue_method IS NOT NULL AND (NEW.provider_issue_method IS DISTINCT FROM OLD.provider_issue_method OR NEW.provider_issue_reserved_at IS DISTINCT FROM OLD.provider_issue_reserved_at)) THEN
 IF NOT (OLD.provider_issue_method IS NOT NULL AND NEW.provider_issue_method IS NULL AND NEW.provider_issue_reserved_at IS NULL
   AND NEW.provider_attempt_generation=OLD.provider_attempt_generation+1
   AND OLD.bank_reference IS NULL AND OLD.bank_payment_id IS NULL
   AND EXISTS(SELECT 1 FROM sigapro_private.bank_attempt_recovery_v258 a WHERE a.guide_id=OLD.id
       AND a.generation=OLD.provider_attempt_generation AND a.reserved_at=OLD.provider_issue_reserved_at))
 THEN RAISE EXCEPTION 'Reserva de cobrança imutável'; END IF;
 END IF;
 IF OLD.provider_issue_method='pix' AND (nullif(NEW.barcode,'') IS NOT NULL OR nullif(NEW.digitable_line,'') IS NOT NULL) THEN RAISE EXCEPTION 'Guia Pix não pode receber boleto'; END IF;
 IF OLD.provider_issue_method='boleto' AND nullif(NEW.pix_code,'') IS NOT NULL THEN RAISE EXCEPTION 'Guia boleto não pode receber Pix'; END IF;
 IF OLD.municipal_external_document_id IS NOT NULL AND (NEW.municipal_external_document_id IS DISTINCT FROM OLD.municipal_external_document_id OR NEW.municipal_external_reference IS DISTINCT FROM OLD.municipal_external_reference OR NEW.municipal_external_pdf_sha256 IS DISTINCT FROM OLD.municipal_external_pdf_sha256 OR NEW.collection_mode_snapshot IS DISTINCT FROM OLD.collection_mode_snapshot) THEN RAISE EXCEPTION 'Guia municipal original imutável'; END IF;
 IF OLD.municipal_external_document_id IS NOT NULL AND (nullif(NEW.bank_reference,'') IS NOT NULL OR nullif(NEW.pix_code,'') IS NOT NULL OR nullif(NEW.barcode,'') IS NOT NULL OR nullif(NEW.digitable_line,'') IS NOT NULL) THEN RAISE EXCEPTION 'Guia municipal não admite instrumento SIGAPRO paralelo'; END IF;
 IF OLD.payment_provider='caixa_pix_chave' THEN
   IF ROW(NEW.payment_provider,NEW.provider_environment,NEW.pix_code,NEW.bank_reference,NEW.bank_payment_id,NEW.barcode,NEW.digitable_line,NEW.payment_method,NEW.bank_status,NEW.bank_status_detail,NEW.bank_authenticated_at,NEW.provider_charge_saved_at,NEW.ticket_url) IS DISTINCT FROM ROW(OLD.payment_provider,OLD.provider_environment,OLD.pix_code,OLD.bank_reference,OLD.bank_payment_id,OLD.barcode,OLD.digitable_line,OLD.payment_method,OLD.bank_status,OLD.bank_status_detail,OLD.bank_authenticated_at,OLD.provider_charge_saved_at,OLD.ticket_url) THEN RAISE EXCEPTION 'Pix por chave da Caixa é imutável'; END IF;
   IF (NEW.paid IS TRUE OR lower(coalesce(NEW.status,'')) IN ('compensada','confirmed','paid','pago','confirmado')) AND OLD.paid IS NOT TRUE AND NOT EXISTS(SELECT 1 FROM sigapro_private.caixa_pix_v260 x WHERE x.guide_id=OLD.id AND x.end_to_end_id IS NOT NULL AND x.confirmed_by IS NOT NULL) THEN RAISE EXCEPTION 'Conferência do extrato da Caixa obrigatória'; END IF;
 END IF;
 IF NEW.payment_provider='caixa_pix_chave' AND NOT EXISTS(SELECT 1 FROM sigapro_private.caixa_pix_v260 x WHERE x.guide_id=NEW.id AND x.municipality_id=NEW.municipality_id AND x.payload=NEW.pix_code AND x.amount=NEW.amount) THEN RAISE EXCEPTION 'Pix sem registro canônico'; END IF;
 RETURN NEW;
END $guard$;
CREATE OR REPLACE TRIGGER protect_caixa_pix_insert_v260 BEFORE INSERT ON public.payment_guides FOR EACH ROW EXECUTE FUNCTION public.protect_payment_guide_instrument_v254();


CREATE OR REPLACE FUNCTION public.issue_caixa_pix_by_key_v260(_municipality_id uuid,_guide_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','sigapro_private' SET row_security TO 'off' AS $issue$
DECLARE g public.payment_guides; s jsonb; c public.municipal_collection_configurations; tx text; payload text; k text; nm text; city text;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code FOR UPDATE;
 PERFORM public.assert_dam_writer_v1(g);
 IF g.payment_provider='caixa_pix_chave' AND EXISTS(SELECT 1 FROM sigapro_private.caixa_pix_v260 x WHERE x.guide_id=g.id AND x.payload=g.pix_code) THEN RETURN to_jsonb(g); END IF;
 IF g.guide_kind IS DISTINCT FROM 'protocolo' THEN RAISE EXCEPTION 'Pix por chave disponível para a guia inicial de protocolo; consulte o Financeiro para as demais taxas'; END IF;
 IF g.paid IS DISTINCT FROM false OR lower(coalesce(g.status,'')) NOT IN ('pendente','pending','aguardando_pagamento') OR g.provider_issue_method IS NOT NULL OR g.bank_reference IS NOT NULL OR g.bank_payment_id IS NOT NULL OR g.bank_status IS NOT NULL OR g.bank_status_detail IS NOT NULL OR g.bank_authenticated_at IS NOT NULL OR g.provider_charge_saved_at IS NOT NULL OR g.ticket_url IS NOT NULL OR g.document_snapshot IS NOT NULL OR g.original_pdf_key IS NOT NULL OR g.municipal_external_document_id IS NOT NULL OR nullif(g.pix_code,'') IS NOT NULL OR nullif(g.barcode,'') IS NOT NULL OR nullif(g.digitable_line,'') IS NOT NULL OR g.provider_environment='test' OR g.collection_mode_snapshot='municipal_system' OR g.amount<=0 OR g.amount<>round(g.amount,2) OR g.amount>=10000000000 OR g.due_date<(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Guia vencida, já emitida ou tentativa bancária pendente. Confira a guia existente.'; END IF;
 SELECT * INTO STRICT c FROM public.municipal_collection_configurations WHERE municipality_id=_municipality_id AND status='active' AND mode='sigapro' AND environment='production' ORDER BY version DESC LIMIT 1 FOR SHARE;
 SELECT general_settings INTO STRICT s FROM public.municipality_settings WHERE municipality_id=_municipality_id FOR SHARE;
 IF s->>'bank_code' IS DISTINCT FROM '104' OR s->>'bank_collection_mode' IS DISTINCT FROM 'manual' OR s->>'pix_enabled' IS DISTINCT FROM 'true' OR length(regexp_replace(coalesce(s->>'bank_beneficiary_document',''),'[^0-9]','','g')) NOT IN (11,14) THEN RAISE EXCEPTION 'Pix por chave da Caixa não habilitado pela Prefeitura'; END IF;
 k:=btrim(s->>'pix_key'); nm:=sigapro_private.pix_text_v260(s->>'settlement_beneficiary',25); city:=sigapro_private.pix_text_v260(s->>'pix_merchant_city',15);
 IF k IS NULL OR k !~ '^[!-~]{1,77}$' OR coalesce(nm,'')='' OR coalesce(city,'')='' OR NOT coalesce((coalesce(s->>'pix_key_type','')='email' AND k ~ '^[^@ ]+@[^@ ]+\.[^@ ]+$' OR s->>'pix_key_type'='cpf' AND k ~ '^[0-9]{11}$' OR s->>'pix_key_type'='cnpj' AND k ~ '^[0-9]{14}$' OR s->>'pix_key_type'='phone' AND k ~ '^\+55[0-9]{10,11}$' OR s->>'pix_key_type'='random' AND k ~ '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$'),false) THEN RAISE EXCEPTION 'Dados da chave Pix, titularidade cadastrada ou cidade inválidos'; END IF;
 tx:=upper(left(replace(g.id::text,'-',''),25));
 payload:='000201'||sigapro_private.pix_tlv_v260('26',sigapro_private.pix_tlv_v260('00','BR.GOV.BCB.PIX')||sigapro_private.pix_tlv_v260('01',k))||'520400005303986'||sigapro_private.pix_tlv_v260('54',to_char(g.amount,'FM9999999990.00'))||'5802BR'||sigapro_private.pix_tlv_v260('59',nm)||sigapro_private.pix_tlv_v260('60',city)||sigapro_private.pix_tlv_v260('62',sigapro_private.pix_tlv_v260('05',tx))||'6304';
 payload:=payload||sigapro_private.pix_crc_v260(payload);
 INSERT INTO sigapro_private.caixa_pix_v260(guide_id,municipality_id,process_id,txid,payload,amount,issued_by) VALUES(g.id,g.municipality_id,g.process_id,tx,payload,g.amount,public.current_profile_id());
 UPDATE public.payment_guides SET payment_provider='caixa_pix_chave',provider_environment='production',payment_method='pix',pix_code=payload,provider_issue_method='pix',provider_issue_reserved_at=clock_timestamp(),collection_mode_snapshot='sigapro',collection_configuration_id=coalesce(collection_configuration_id,c.id),collection_configuration_version=coalesce(collection_configuration_version,c.version) WHERE id=g.id RETURNING * INTO g;
 RETURN to_jsonb(g);
END $issue$;
REVOKE ALL ON FUNCTION public.issue_caixa_pix_by_key_v260(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.issue_caixa_pix_by_key_v260(uuid,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.list_caixa_pix_reconciliation_v260(_municipality_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','sigapro_private' SET row_security TO 'off' AS $list$
BEGIN
 IF public.current_profile_id() IS NULL OR public.has_tenant_access(_municipality_id) IS DISTINCT FROM true OR public.current_role_code() IS DISTINCT FROM 'financeiro' OR public.profile_operational_area(public.current_profile_id()) IS DISTINCT FROM 'financeiro' THEN RAISE EXCEPTION 'Somente o Financeiro do município pode conferir o extrato'; END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('guide_id',x.guide_id,'txid',x.txid,'amount',x.amount,'issued_at',x.issued_at,'archive_ready',g.original_pdf_key IS NOT NULL,'reference',coalesce(p.preprotocol_display_number,p.protocol_number),'guide',g.guide_number) ORDER BY x.issued_at DESC) FROM sigapro_private.caixa_pix_v260 x JOIN public.payment_guides g ON g.id=x.guide_id JOIN public.processes p ON p.id=x.process_id WHERE x.municipality_id=_municipality_id AND g.paid IS FALSE AND x.end_to_end_id IS NULL),'[]'::jsonb);
END $list$;
REVOKE ALL ON FUNCTION public.list_caixa_pix_reconciliation_v260(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_caixa_pix_reconciliation_v260(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.confirm_caixa_pix_statement_v260(_municipality_id uuid,_guide_id uuid,_txid text,_end_to_end_id text,_amount numeric,_received_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','sigapro_private' SET row_security TO 'off' AS $confirm$
DECLARE g public.payment_guides; x sigapro_private.caixa_pix_v260; actor uuid:=public.current_profile_id();
BEGIN
 IF actor IS NULL OR public.has_tenant_access(_municipality_id) IS DISTINCT FROM true OR public.current_role_code() IS DISTINCT FROM 'financeiro' OR public.profile_operational_area(actor) IS DISTINCT FROM 'financeiro' THEN RAISE EXCEPTION 'Somente o Financeiro do município pode confirmar Pix pelo extrato'; END IF;
 SELECT * INTO STRICT g FROM public.payment_guides WHERE id=_guide_id AND municipality_id=_municipality_id FOR UPDATE;
 SELECT * INTO STRICT x FROM sigapro_private.caixa_pix_v260 WHERE guide_id=g.id AND municipality_id=_municipality_id FOR UPDATE;
 IF g.guide_kind IS DISTINCT FROM 'protocolo' OR g.payment_provider IS DISTINCT FROM 'caixa_pix_chave' OR g.paid IS DISTINCT FROM false OR lower(coalesce(g.status,'')) NOT IN ('pendente','pending','aguardando_pagamento') OR g.original_pdf_key IS NULL OR g.original_pdf_sha256 IS NULL OR x.end_to_end_id IS NOT NULL OR g.pix_code IS DISTINCT FROM x.payload OR _txid IS DISTINCT FROM x.txid OR _amount IS DISTINCT FROM x.amount OR _end_to_end_id IS NULL OR _end_to_end_id !~ '^E[A-Za-z0-9]{31}$' OR _received_at IS NULL OR _received_at<x.issued_at OR _received_at>clock_timestamp()+interval '5 minutes' THEN RAISE EXCEPTION 'Extrato não corresponde à guia, valor, horário ou identificador Pix; confirme o PDF original'; END IF;
 UPDATE sigapro_private.caixa_pix_v260 SET end_to_end_id=_end_to_end_id,received_at=_received_at,confirmed_by=actor,confirmed_at=clock_timestamp() WHERE guide_id=g.id;
 UPDATE public.payment_guides SET paid=true,status='compensada',paid_at=_received_at AT TIME ZONE 'UTC' WHERE id=g.id;
 INSERT INTO public.process_audit_entries(tenant_id,process_id,actor_user_id,actor_profile_id,category,title,detail,visible_to_external,created_at,municipality_id) VALUES(_municipality_id,g.process_id,public.current_legacy_user_id(),actor,'financeiro','Pix Caixa confirmado por extrato','Conferência humana do extrato bancário; TXID '||x.txid||'; EndToEndId '||_end_to_end_id||'; valor R$ '||x.amount::text,false,clock_timestamp(),_municipality_id);
 RETURN jsonb_build_object('ok',true,'guide_id',g.id,'method','statement_manual');
END $confirm$;
REVOKE ALL ON FUNCTION public.confirm_caixa_pix_statement_v260(uuid,uuid,text,text,numeric,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_caixa_pix_statement_v260(uuid,uuid,text,text,numeric,timestamptz) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
