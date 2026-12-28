-- V254: reserve one official instrument per canonical guide, bind the original
-- municipal PDF, and persist only server-attested production Pix responses.
-- Additive: no existing guide, amount, settlement or historical PDF is rewritten.
BEGIN;
ALTER TABLE public.payment_guides
 ADD COLUMN IF NOT EXISTS provider_issue_method text CHECK (provider_issue_method IN ('boleto','pix')),
 ADD COLUMN IF NOT EXISTS provider_issue_reserved_at timestamptz,
 ADD COLUMN IF NOT EXISTS municipal_external_document_id uuid REFERENCES public.process_documents(id) ON DELETE RESTRICT,
 ADD COLUMN IF NOT EXISTS municipal_external_reference text,
 ADD COLUMN IF NOT EXISTS municipal_external_pdf_sha256 text;
CREATE UNIQUE INDEX IF NOT EXISTS payment_guides_external_document_v254 ON public.payment_guides(municipal_external_document_id) WHERE municipal_external_document_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payment_guides_external_reference_v254 ON public.payment_guides(municipality_id,collection_provider_snapshot,municipal_external_reference) WHERE municipal_external_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payment_guides_external_hash_v254 ON public.payment_guides(municipality_id,municipal_external_pdf_sha256) WHERE municipal_external_pdf_sha256 IS NOT NULL;

-- The professional who created a process may pay its released guides, never
-- issue charges for someone else's process or bypass ISS/Habite-se release.
CREATE OR REPLACE FUNCTION public.assert_dam_writer_v1(_guide public.payment_guides)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $writer$
DECLARE actor uuid:=public.current_profile_id(); released boolean:=false;
BEGIN
 IF actor IS NOT NULL AND public.current_role_code()='profissional_externo' THEN
 SELECT EXISTS (
   SELECT 1 FROM public.processes p WHERE p.id=_guide.process_id AND p.municipality_id=_guide.municipality_id
   AND p.tenant_id=_guide.municipality_id AND p.created_by_profile_id=actor AND p.archived_at IS NULL
   AND (
     (_guide.guide_kind='protocolo' AND p.officialized_at IS NULL)
     OR (p.officialized_at IS NOT NULL AND _guide.guide_kind IN ('aprovacao_final','final_approval'))
     OR (p.officialized_at IS NOT NULL AND _guide.guide_kind IN ('iss_obra','habite_se') AND EXISTS (
       SELECT 1 FROM public.process_messages m WHERE m.process_id=p.id AND m.tenant_id=p.tenant_id
       AND m.municipality_id=p.municipality_id AND m.audience IN ('externo','misto') AND m.sender_profile_id IS NOT NULL
       AND (
         (_guide.guide_kind='iss_obra' AND m.sender_role IN ('analista','analyst','prefeitura_supervisor','master_admin','master_ops','admin_master')
          AND strpos(m.message,'Guia de ISSQN / Projeto revisada e liberada pelo analista: '||_guide.guide_number||',')=1)
         OR (_guide.guide_kind='habite_se' AND m.sender_role IN ('financeiro','financial','master_admin','master_ops','admin_master')
          AND strpos(m.message,'Guia de Habite-se enviada pelo Setor Financeiro: '||_guide.guide_number||',')=1)
       )
     ))
   )
 ) INTO released;
 END IF;
 IF actor IS NULL OR NOT (public.is_master() OR (
   public.has_tenant_access(_guide.municipality_id) AND public.has_process_access(_guide.process_id)
   AND (public.is_internal_municipality_role() OR released)
 )) THEN RAISE EXCEPTION 'Sem permissão para emissão financeira desta Prefeitura ou guia ainda não liberada pelo setor responsável'; END IF;
 IF coalesce(_guide.collection_mode_snapshot,'')='municipal_system' OR (
   _guide.collection_mode_snapshot IS NULL AND EXISTS(SELECT 1 FROM public.municipal_collection_configurations c
   WHERE c.municipality_id=_guide.municipality_id AND c.status='active' AND c.mode='municipal_system')
 ) THEN RAISE EXCEPTION 'Arrecadação própria municipal: SIGAPRO não pode emitir cobrança paralela'; END IF;
END $writer$;
REVOKE ALL ON FUNCTION public.assert_dam_writer_v1(public.payment_guides) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.reserve_payment_guide_instrument_v254(_municipality_id uuid,_guide_code text,_method text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off'
AS $reserve$
DECLARE g public.payment_guides; c public.municipal_collection_configurations; ctx jsonb;
BEGIN
 IF _method IS NULL OR _method NOT IN ('boleto','pix') THEN RAISE EXCEPTION 'Modalidade bancária inválida'; END IF;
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

-- Same canonical row and receipt key as boleto, with a separate signature
-- domain covering the QR payload. The bank event alone can confirm payment.
CREATE OR REPLACE FUNCTION public.persist_payment_guide_provider_pix_v254(_municipality_id uuid,_guide_code text,_charge jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','sigapro_private','extensions' SET row_security TO 'off'
AS $pix$
DECLARE g public.payment_guides; receipt_key text; receipt_stamp bigint; signed_fields text[]; receipt_expected text; qr text; ref text; payment text;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code FOR UPDATE;
 PERFORM public.assert_dam_writer_v1(g);
 IF g.paid IS DISTINCT FROM false OR lower(coalesce(g.status,'')) NOT IN ('pendente','pending','aguardando_pagamento')
 OR g.collection_mode_snapshot IS DISTINCT FROM 'sigapro' OR g.provider_issue_method IS DISTINCT FROM 'pix'
 OR g.document_snapshot IS NOT NULL OR g.original_pdf_key IS NOT NULL OR g.municipal_external_document_id IS NOT NULL
 OR nullif(btrim(g.barcode),'') IS NOT NULL OR nullif(btrim(g.digitable_line),'') IS NOT NULL
 OR g.provider_environment='test' OR (g.payment_provider IS NOT NULL AND g.payment_provider<>'mercado_pago')
 THEN RAISE EXCEPTION 'Guia não admite vinculação de Pix oficial'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.municipal_payment_provider_connections c WHERE c.municipality_id=_municipality_id AND c.provider='mercado_pago' AND c.environment='production' AND c.status='active' AND c.last_test_status='ok' AND c.credentials_ciphertext IS NOT NULL AND c.webhook_secret_ciphertext IS NOT NULL)
 THEN RAISE EXCEPTION 'Provedor oficial não habilitado'; END IF;
 ref:=coalesce(_charge->>'orderId','');payment:=coalesce(_charge->>'paymentId','');qr:=coalesce(_charge->>'qrCode','');
 IF _charge IS NULL OR _charge->>'externalReference' IS DISTINCT FROM g.guide_number
 OR _charge->>'environment' IS DISTINCT FROM 'production' OR _charge->>'paymentMethod' IS DISTINCT FROM 'pix'
 OR ref !~ '^[A-Za-z0-9_-]{6,100}$' OR (payment<>'' AND payment !~ '^[A-Za-z0-9_-]{6,100}$')
 OR coalesce(_charge->>'amount','') !~ '^[0-9]+([.][0-9]{1,2})?$'
 OR (_charge->>'amount')::numeric IS DISTINCT FROM g.amount
 OR (qr<>'' AND (payment='' OR length(qr)>4096 OR qr !~ '^000201.*6304[0-9A-Fa-f]{4}$'))
 OR (g.bank_reference IS NOT NULL AND g.bank_reference<>ref)
 OR (g.bank_payment_id IS NOT NULL AND g.bank_payment_id IS DISTINCT FROM payment)
 OR (nullif(g.pix_code,'') IS NOT NULL AND g.pix_code<>qr)
 OR EXISTS(SELECT 1 FROM public.payment_guides other WHERE other.municipality_id=g.municipality_id AND other.id<>g.id AND (other.bank_reference=ref OR (payment<>'' AND other.bank_payment_id=payment)))
 THEN RAISE EXCEPTION 'Retorno Pix divergente da guia oficial'; END IF;
 IF coalesce(_charge->>'__receipt_epoch','') !~ '^[0-9]{10,11}$' OR coalesce(_charge->>'__receipt_mac','') !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Comprovação bancária assinada obrigatória'; END IF;
 receipt_stamp:=(_charge->>'__receipt_epoch')::bigint;
 IF abs(extract(epoch from clock_timestamp())::bigint-receipt_stamp)>300 THEN RAISE EXCEPTION 'Comprovação bancária expirada'; END IF;
 SELECT key_hex INTO receipt_key FROM sigapro_private.bank_charge_receipt_key WHERE singleton IS TRUE;
 IF receipt_key IS NULL THEN RAISE EXCEPTION 'Chave bancária ausente'; END IF;
 signed_fields:=ARRAY['sigapro-pix-charge-v254',g.municipality_id::text,g.guide_number,
 coalesce(_charge->>'externalReference',''),coalesce(_charge->>'amount',''),ref,'production',
 payment,coalesce(_charge->>'status',''),coalesce(_charge->>'statusDetail',''),coalesce(_charge->>'authenticatedAt',''),
 qr,coalesce(_charge->>'ticketUrl',''),_charge->>'__receipt_epoch'];
 IF EXISTS(SELECT 1 FROM unnest(signed_fields) f WHERE position(chr(10) in f)>0 OR position(chr(13) in f)>0) THEN RAISE EXCEPTION 'Comprovação inválida'; END IF;
 receipt_expected:=encode(extensions.hmac(convert_to(array_to_string(signed_fields,chr(10)),'UTF8'),decode(receipt_key,'hex'),'sha256'),'hex');
 IF receipt_expected IS DISTINCT FROM _charge->>'__receipt_mac' THEN RAISE EXCEPTION 'Comprovação bancária não corresponde ao retorno verificado'; END IF;
 -- Serialize provider identity binding across guides, without modifying old rows.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('provider-order:'||_municipality_id::text||':'||ref,0));
 IF EXISTS(SELECT 1 FROM public.payment_guides other WHERE other.municipality_id=g.municipality_id AND other.id<>g.id AND other.bank_reference=ref) THEN RAISE EXCEPTION 'Ordem já vinculada a outra guia'; END IF;
 UPDATE public.payment_guides SET bank_reference=ref,bank_payment_id=coalesce(nullif(payment,''),bank_payment_id),
 bank_status=coalesce(nullif(_charge->>'status',''),bank_status),bank_status_detail=coalesce(nullif(_charge->>'statusDetail',''),bank_status_detail),
 payment_method='pix',payment_provider='mercado_pago',provider_environment='production',
 pix_code=coalesce(nullif(qr,''),pix_code),ticket_url=coalesce(nullif(_charge->>'ticketUrl',''),ticket_url),
 provider_charge_saved_at=coalesce(provider_charge_saved_at,clock_timestamp())
 WHERE id=g.id RETURNING * INTO g;
 RETURN to_jsonb(g);
END $pix$;
REVOKE ALL ON FUNCTION public.persist_payment_guide_provider_pix_v254(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.persist_payment_guide_provider_pix_v254(uuid,text,jsonb) TO authenticated;

-- Keep old boleto callers from writing over a reserved Pix or municipal PDF.
CREATE OR REPLACE FUNCTION public.protect_payment_guide_instrument_v254()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $guard$
BEGIN
 IF OLD.document_snapshot IS NULL AND NEW.document_snapshot IS NOT NULL AND (
   OLD.collection_mode_snapshot='municipal_system' OR OLD.payment_provider IS DISTINCT FROM 'mercado_pago'
   OR OLD.provider_environment IS NULL OR OLD.provider_environment NOT IN ('test','production')
   OR OLD.bank_reference IS NULL OR OLD.provider_charge_saved_at IS NULL
   OR NOT ((coalesce(OLD.barcode,'') ~ '^[0-9]{44}$' AND coalesce(OLD.digitable_line,'') ~ '^[0-9]{47,48}$')
       OR (OLD.bank_payment_id IS NOT NULL AND coalesce(OLD.pix_code,'') ~ '^000201.*BR\.GOV\.BCB\.PIX.*6304[0-9A-Fa-f]{4}$'))
 ) THEN RAISE EXCEPTION 'Documento DAM exige instrumento bancário registrado'; END IF;
 IF (OLD.provider_issue_method IS NOT NULL OR OLD.municipal_external_document_id IS NOT NULL)
 AND ROW(NEW.guide_number,NEW.amount,NEW.created_at,NEW.due_date,NEW.process_id,NEW.municipality_id) IS DISTINCT FROM ROW(OLD.guide_number,OLD.amount,OLD.created_at,OLD.due_date,OLD.process_id,OLD.municipality_id) THEN RAISE EXCEPTION 'Identidade da guia reservada imutável'; END IF;
 IF OLD.provider_issue_method IS NOT NULL AND (NEW.provider_issue_method IS DISTINCT FROM OLD.provider_issue_method OR NEW.provider_issue_reserved_at IS DISTINCT FROM OLD.provider_issue_reserved_at) THEN RAISE EXCEPTION 'Reserva de cobrança imutável'; END IF;
 IF OLD.provider_issue_method='pix' AND (nullif(NEW.barcode,'') IS NOT NULL OR nullif(NEW.digitable_line,'') IS NOT NULL) THEN RAISE EXCEPTION 'Guia Pix não pode receber boleto'; END IF;
 IF OLD.provider_issue_method='boleto' AND nullif(NEW.pix_code,'') IS NOT NULL THEN RAISE EXCEPTION 'Guia boleto não pode receber Pix'; END IF;
 IF OLD.municipal_external_document_id IS NOT NULL AND (NEW.municipal_external_document_id IS DISTINCT FROM OLD.municipal_external_document_id OR NEW.municipal_external_reference IS DISTINCT FROM OLD.municipal_external_reference OR NEW.municipal_external_pdf_sha256 IS DISTINCT FROM OLD.municipal_external_pdf_sha256 OR NEW.collection_mode_snapshot IS DISTINCT FROM OLD.collection_mode_snapshot) THEN RAISE EXCEPTION 'Guia municipal original imutável'; END IF;
 IF OLD.municipal_external_document_id IS NOT NULL AND (nullif(NEW.bank_reference,'') IS NOT NULL OR nullif(NEW.pix_code,'') IS NOT NULL OR nullif(NEW.barcode,'') IS NOT NULL OR nullif(NEW.digitable_line,'') IS NOT NULL) THEN RAISE EXCEPTION 'Guia municipal não admite instrumento SIGAPRO paralelo'; END IF;
 RETURN NEW;
END $guard$;
DROP TRIGGER IF EXISTS protect_payment_guide_instrument_v254 ON public.payment_guides;
CREATE TRIGGER protect_payment_guide_instrument_v254 BEFORE UPDATE ON public.payment_guides FOR EACH ROW EXECUTE FUNCTION public.protect_payment_guide_instrument_v254();

CREATE OR REPLACE FUNCTION public.protect_payment_guide_delete_v254()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $delete_guard$
BEGIN
 IF OLD.provider_issue_method IS NOT NULL OR OLD.municipal_external_document_id IS NOT NULL
 THEN RAISE EXCEPTION 'Guia com cobrança reservada ou PDF municipal vinculado não pode ser excluída'; END IF;
 RETURN OLD;
END $delete_guard$;
DROP TRIGGER IF EXISTS protect_payment_guide_delete_v254 ON public.payment_guides;
CREATE TRIGGER protect_payment_guide_delete_v254 BEFORE DELETE ON public.payment_guides FOR EACH ROW EXECUTE FUNCTION public.protect_payment_guide_delete_v254();

-- Controlled import associates the exact immutable PDF and reference with one
-- canonical unpaid guide. The existing v1 validates department, role, PDF and
-- tenant; direct access to v1 is removed so every new import is linked.
CREATE OR REPLACE FUNCTION public.append_municipal_collection_guide_document_v254(_municipality_id uuid,_process_id uuid,_guide_code text,_reference text,_guide_kind text,_document jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off'
AS $attach$
DECLARE g public.payment_guides; c public.municipal_collection_configurations; doc_id uuid; result jsonb; ref text;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code AND process_id=_process_id FOR UPDATE;
 IF g.paid IS DISTINCT FROM false OR lower(coalesce(g.status,'')) NOT IN ('pendente','pending','aguardando_pagamento')
 OR g.provider_issue_method IS NOT NULL OR g.bank_reference IS NOT NULL OR g.bank_payment_id IS NOT NULL
 OR g.original_pdf_key IS NOT NULL OR g.document_snapshot IS NOT NULL OR g.municipal_external_document_id IS NOT NULL
 OR nullif(btrim(g.pix_code),'') IS NOT NULL OR nullif(btrim(g.barcode),'') IS NOT NULL OR nullif(btrim(g.digitable_line),'') IS NOT NULL
 OR g.collection_mode_snapshot='sigapro' OR g.amount<=0
 OR (CASE g.guide_kind WHEN 'initial_protocol' THEN 'protocolo' WHEN 'final_approval' THEN 'aprovacao_final' ELSE g.guide_kind END) IS DISTINCT FROM _guide_kind
 THEN RAISE EXCEPTION 'Guia já vinculada, quitada ou incompatível; consulte a cobrança existente'; END IF;
 SELECT * INTO STRICT c FROM public.municipal_collection_configurations WHERE municipality_id=_municipality_id AND status='active' AND mode='municipal_system' AND integration_type='controlled_import' ORDER BY version DESC LIMIT 1 FOR SHARE;
 IF c.supplier_code IS NULL OR (g.collection_provider_snapshot IS NOT NULL AND g.collection_provider_snapshot<>c.supplier_code) THEN RAISE EXCEPTION 'Fornecedor divergente da guia original'; END IF;
 ref:=upper(btrim(_reference));
 result:=public.append_municipal_collection_guide_document_v1(_municipality_id,_process_id,ref,_guide_kind,_document);
 SELECT id INTO STRICT doc_id FROM public.process_documents WHERE municipality_id=_municipality_id AND process_id=_process_id AND file_path=_document->>'filePath' AND file_hash=_document->>'fileHash';
 UPDATE public.payment_guides SET municipal_external_document_id=doc_id,municipal_external_reference=ref,municipal_external_pdf_sha256=_document->>'fileHash',
 collection_configuration_id=coalesce(collection_configuration_id,c.id),collection_mode_snapshot='municipal_system',
 collection_provider_snapshot=coalesce(collection_provider_snapshot,c.supplier_code),
 collection_configuration_version=coalesce(collection_configuration_version,c.version),
 collection_capabilities_snapshot=coalesce(collection_capabilities_snapshot,c.capabilities),
 collection_public_parameters_snapshot=coalesce(collection_public_parameters_snapshot,c.public_parameters)
 WHERE id=g.id;
 RETURN result||jsonb_build_object('guide_code',g.guide_number,'document_id',doc_id);
END $attach$;
REVOKE ALL ON FUNCTION public.append_municipal_collection_guide_document_v254(uuid,uuid,text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.append_municipal_collection_guide_document_v254(uuid,uuid,text,text,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.append_municipal_collection_guide_document_v1(uuid,uuid,text,text,jsonb) FROM PUBLIC,authenticated;
-- A PDF linked to a municipal charge cannot be replaced by generic document
-- editing. Review metadata may still be recorded without changing the bytes.
CREATE OR REPLACE FUNCTION public.protect_municipal_guide_document_v254()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $document_guard$
BEGIN
 IF EXISTS(SELECT 1 FROM public.payment_guides g WHERE g.municipal_external_document_id=OLD.id) AND
 ROW(NEW.file_path,NEW.file_hash,NEW.file_size_bytes,NEW.mime_type,NEW.source,NEW.process_id,NEW.municipality_id,NEW.tenant_id)
 IS DISTINCT FROM ROW(OLD.file_path,OLD.file_hash,OLD.file_size_bytes,OLD.mime_type,OLD.source,OLD.process_id,OLD.municipality_id,OLD.tenant_id)
 THEN RAISE EXCEPTION 'PDF original de guia municipal não pode ser substituído'; END IF;
 RETURN NEW;
END $document_guard$;
DROP TRIGGER IF EXISTS protect_municipal_guide_document_v254 ON public.process_documents;
CREATE TRIGGER protect_municipal_guide_document_v254 BEFORE UPDATE ON public.process_documents FOR EACH ROW EXECUTE FUNCTION public.protect_municipal_guide_document_v254();

-- The operational mode (not credentials or administrative config) is safe
-- for an authenticated member of the same municipality, including applicants.
CREATE OR REPLACE FUNCTION public.get_active_municipal_collection_configuration_v1(_municipality_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $mode$
DECLARE c public.municipal_collection_configurations;
BEGIN
 IF public.current_profile_id() IS NULL OR NOT (public.is_master() OR public.has_tenant_access(_municipality_id)) THEN
 RAISE EXCEPTION 'Sem acesso à modalidade de arrecadação desta Prefeitura'; END IF;
 SELECT * INTO c FROM public.municipal_collection_configurations WHERE municipality_id=_municipality_id AND status='active' ORDER BY version DESC LIMIT 1;
 IF c.id IS NULL THEN RETURN jsonb_build_object('municipality_id',_municipality_id,'mode','sigapro','status','not_configured','enabled',false); END IF;
 RETURN jsonb_build_object('municipality_id',_municipality_id,'mode',c.mode,'status',c.status,'enabled',true,'supplier_code',c.supplier_code,
 'supplier_name',c.supplier_name,'integration_type',c.integration_type,'version',c.version,'environment',c.environment);
END $mode$;
REVOKE ALL ON FUNCTION public.get_active_municipal_collection_configuration_v1(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_municipal_collection_configuration_v1(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
