-- V261: release a stranded reservation ONLY after two authenticated, complete
-- provider searches confirm no new order and all known orders remain terminal.
BEGIN;
CREATE TABLE IF NOT EXISTS sigapro_private.bank_absent_attempt_v261 (
 guide_id uuid NOT NULL, generation integer NOT NULL, reserved_at timestamptz NOT NULL,
 municipality_id uuid NOT NULL, method text NOT NULL CHECK(method IN ('boleto','pix')),
 known_order_ids jsonb NOT NULL CHECK(jsonb_typeof(known_order_ids)='array'),
 checked_at timestamptz NOT NULL DEFAULT clock_timestamp(), reviewed_by uuid NOT NULL,
 PRIMARY KEY(guide_id,generation)
);
REVOKE ALL ON sigapro_private.bank_absent_attempt_v261 FROM PUBLIC,authenticated;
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
   AND (EXISTS(SELECT 1 FROM sigapro_private.bank_attempt_recovery_v258 a WHERE a.guide_id=OLD.id
       AND a.generation=OLD.provider_attempt_generation AND a.reserved_at=OLD.provider_issue_reserved_at)
     OR EXISTS(SELECT 1 FROM sigapro_private.bank_absent_attempt_v261 a WHERE a.guide_id=OLD.id
       AND a.generation=OLD.provider_attempt_generation AND a.reserved_at=OLD.provider_issue_reserved_at)))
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

CREATE OR REPLACE FUNCTION public.get_bank_attempt_history_v261(_municipality_id uuid,_guide_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public','sigapro_private' SET row_security TO 'off' AS $history$
DECLARE g public.payment_guides;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code;
 PERFORM public.assert_dam_writer_v1(g);
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('generation',h.generation,'orderId',h.order_id) ORDER BY h.generation)
 FROM (SELECT generation,order_id FROM sigapro_private.bank_attempt_recovery_v258 WHERE guide_id=g.id AND municipality_id=_municipality_id
 UNION ALL SELECT generation,NULL::text FROM sigapro_private.bank_absent_attempt_v261 WHERE guide_id=g.id AND municipality_id=_municipality_id) h),'[]'::jsonb);
END $history$;
REVOKE ALL ON FUNCTION public.get_bank_attempt_history_v261(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_bank_attempt_history_v261(uuid,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.release_absent_payment_attempt_v261(_municipality_id uuid,_guide_code text,_proof jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','sigapro_private','extensions' SET row_security TO 'off' AS $release$
DECLARE g public.payment_guides; key_hex_value text; fields text[]; expected text; history jsonb; known jsonb; epoch_value bigint;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code FOR UPDATE;
 PERFORM public.assert_dam_writer_v1(g);
 IF public.authorize_payment_guide_charge_v1(_municipality_id,_guide_code) IS DISTINCT FROM true OR g.paid IS DISTINCT FROM false
 OR lower(coalesce(g.status,'')) NOT IN ('pendente','pending','aguardando_pagamento')
 OR g.provider_issue_method IS NULL OR g.provider_issue_reserved_at IS NULL
 OR g.provider_issue_reserved_at>clock_timestamp()-interval '30 minutes'
 OR g.bank_reference IS NOT NULL OR g.bank_payment_id IS NOT NULL
 OR g.bank_status IS NOT NULL OR g.bank_status_detail IS NOT NULL OR g.bank_authenticated_at IS NOT NULL OR g.provider_charge_saved_at IS NOT NULL OR g.ticket_url IS NOT NULL
 OR nullif(btrim(g.pix_code),'') IS NOT NULL OR nullif(btrim(g.barcode),'') IS NOT NULL OR nullif(btrim(g.digitable_line),'') IS NOT NULL
 OR g.original_pdf_key IS NOT NULL OR g.document_snapshot IS NOT NULL OR g.municipal_external_document_id IS NOT NULL
 OR g.collection_mode_snapshot IS DISTINCT FROM 'sigapro' OR g.provider_environment='test'
 OR (g.payment_provider IS NOT NULL AND g.payment_provider<>'mercado_pago')
 THEN RAISE EXCEPTION 'Guia possui emissão ativa ou ainda está em conferência'; END IF;
 history:=public.get_bank_attempt_history_v261(_municipality_id,_guide_code);
 IF jsonb_array_length(history)<>g.provider_attempt_generation OR EXISTS(SELECT 1 FROM jsonb_array_elements(history) WITH ORDINALITY AS x(v,n) WHERE (v->>'generation')::bigint<>n-1) THEN RAISE EXCEPTION 'Histórico de tentativas incompleto'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(v->>'orderId') ORDER BY n),'[]'::jsonb) INTO known FROM jsonb_array_elements(history) WITH ORDINALITY x(v,n) WHERE v->>'orderId' IS NOT NULL;
 IF _proof->>'generation' IS DISTINCT FROM g.provider_attempt_generation::text OR _proof->>'method' IS DISTINCT FROM g.provider_issue_method
 OR coalesce(_proof->>'reservedAt','')='' OR (_proof->>'reservedAt')::timestamptz IS DISTINCT FROM g.provider_issue_reserved_at
 OR _proof->'knownOrderIds' IS DISTINCT FROM known OR _proof->>'searchCount' IS DISTINCT FROM '2'
 OR coalesce(_proof->>'epoch','') !~ '^[0-9]{10,11}$' OR coalesce(_proof->>'mac','') !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'Comprovação de ausência bancária inválida'; END IF;
 epoch_value:=(_proof->>'epoch')::bigint;
 IF abs(extract(epoch from clock_timestamp())::bigint-epoch_value)>120 THEN RAISE EXCEPTION 'Comprovação bancária expirada'; END IF;
 SELECT key_hex INTO key_hex_value FROM sigapro_private.bank_charge_receipt_key WHERE singleton IS TRUE;
 fields:=ARRAY['sigapro-absent-attempt-v261',g.municipality_id::text,g.id::text,g.guide_number,_proof->>'generation',_proof->>'reservedAt',_proof->>'method',array_to_string(ARRAY(SELECT jsonb_array_elements_text(known)),','),'2',_proof->>'epoch'];
 IF key_hex_value IS NULL OR EXISTS(SELECT 1 FROM unnest(fields) f WHERE f IS NULL OR position(chr(10) in f)>0 OR position(chr(13) in f)>0) THEN RAISE EXCEPTION 'Comprovação inválida'; END IF;
 expected:=encode(extensions.hmac(convert_to(array_to_string(fields,chr(10)),'UTF8'),decode(key_hex_value,'hex'),'sha256'),'hex');
 IF expected IS DISTINCT FROM _proof->>'mac' THEN RAISE EXCEPTION 'Comprovação bancária não autenticada'; END IF;
 INSERT INTO sigapro_private.bank_absent_attempt_v261(guide_id,generation,reserved_at,municipality_id,method,known_order_ids,reviewed_by)
 VALUES(g.id,g.provider_attempt_generation,g.provider_issue_reserved_at,_municipality_id,g.provider_issue_method,known,public.current_profile_id());
 UPDATE public.payment_guides SET provider_issue_method=NULL,provider_issue_reserved_at=NULL,provider_attempt_generation=g.provider_attempt_generation+1 WHERE id=g.id RETURNING * INTO g;
 RETURN jsonb_build_object('released',true,'generation',g.provider_attempt_generation,'guideId',g.id);
END $release$;
REVOKE ALL ON FUNCTION public.release_absent_payment_attempt_v261(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_absent_payment_attempt_v261(uuid,text,jsonb) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
