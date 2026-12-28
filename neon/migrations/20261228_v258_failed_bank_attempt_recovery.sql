-- V258: only authoritative terminal bank evidence can release an unused reservation.
BEGIN;
ALTER TABLE public.payment_guides ADD COLUMN IF NOT EXISTS provider_attempt_generation integer NOT NULL DEFAULT 0 CHECK(provider_attempt_generation>=0);
CREATE TABLE IF NOT EXISTS sigapro_private.bank_attempt_recovery_v258 (
 guide_id uuid NOT NULL, generation integer NOT NULL, reserved_at timestamptz NOT NULL,
 municipality_id uuid NOT NULL, order_id text NOT NULL, bank_status text NOT NULL, bank_detail text NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(), reviewed_by uuid,
 PRIMARY KEY(guide_id,generation), UNIQUE(municipality_id,order_id)
);
REVOKE ALL ON sigapro_private.bank_attempt_recovery_v258 FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION public.protect_payment_guide_instrument_v254()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','sigapro_private' AS $guard$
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
 RETURN NEW;
END $guard$;

CREATE OR REPLACE FUNCTION public.release_failed_payment_attempt_v258(_municipality_id uuid,_guide_code text,_proof jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','sigapro_private','extensions' SET row_security TO 'off'
AS $review$
DECLARE g public.payment_guides; key_hex_value text; epoch_value bigint; fields text[]; expected text;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code FOR UPDATE;
 PERFORM public.assert_dam_writer_v1(g);
 IF NOT public.authorize_payment_guide_charge_v1(_municipality_id,_guide_code) OR g.paid IS DISTINCT FROM false
 OR lower(coalesce(g.status,'')) NOT IN ('pendente','pending','aguardando_pagamento')
 OR g.provider_issue_method IS NULL OR g.provider_issue_reserved_at IS NULL
 OR g.provider_issue_reserved_at>clock_timestamp()-interval '60 seconds'
 OR g.bank_reference IS NOT NULL OR g.bank_payment_id IS NOT NULL
 OR nullif(btrim(g.pix_code),'') IS NOT NULL OR nullif(btrim(g.barcode),'') IS NOT NULL OR nullif(btrim(g.digitable_line),'') IS NOT NULL
 OR g.original_pdf_key IS NOT NULL OR g.document_snapshot IS NOT NULL OR g.municipal_external_document_id IS NOT NULL
 OR g.collection_mode_snapshot IS DISTINCT FROM 'sigapro' OR g.provider_environment='test'
 THEN RAISE EXCEPTION 'Guia possui emissão ativa ou ainda está em conferência'; END IF;
 IF coalesce(_proof->>'orderId','') !~ '^[A-Za-z0-9_-]{6,100}$'
 OR coalesce(_proof->>'status','') NOT IN ('failed','canceled','rejected')
 OR coalesce(_proof->>'detail','') !~ '^[A-Za-z0-9_-]{1,100}$'
 OR _proof->>'generation' IS DISTINCT FROM g.provider_attempt_generation::text
 OR _proof->>'method' IS DISTINCT FROM g.provider_issue_method
 OR coalesce(_proof->>'reservedAt','')='' OR (_proof->>'reservedAt')::timestamptz IS DISTINCT FROM g.provider_issue_reserved_at
 OR coalesce(_proof->>'epoch','') !~ '^[0-9]{10,11}$'
 OR coalesce(_proof->>'mac','') !~ '^[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'Comprovação de recusa bancária inválida'; END IF;
 epoch_value:=(_proof->>'epoch')::bigint;
 IF abs(extract(epoch from clock_timestamp())::bigint-epoch_value)>300 THEN RAISE EXCEPTION 'Comprovação bancária expirada'; END IF;
 SELECT key_hex INTO key_hex_value FROM sigapro_private.bank_charge_receipt_key WHERE singleton IS TRUE;
 fields:=ARRAY['sigapro-failed-attempt-v258',g.municipality_id::text,g.id::text,g.guide_number,_proof->>'generation',_proof->>'reservedAt',_proof->>'method',_proof->>'orderId',_proof->>'status',_proof->>'detail',_proof->>'epoch'];
 IF key_hex_value IS NULL OR EXISTS(SELECT 1 FROM unnest(fields) f WHERE f IS NULL OR position(chr(10) in f)>0 OR position(chr(13) in f)>0) THEN RAISE EXCEPTION 'Comprovação inválida'; END IF;
 expected:=encode(extensions.hmac(convert_to(array_to_string(fields,chr(10)),'UTF8'),decode(key_hex_value,'hex'),'sha256'),'hex');
 IF expected IS DISTINCT FROM _proof->>'mac' THEN RAISE EXCEPTION 'Comprovação bancária não autenticada'; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_guides other WHERE other.municipality_id=_municipality_id AND other.bank_reference=_proof->>'orderId') THEN RAISE EXCEPTION 'Ordem já vinculada a guia'; END IF;
 INSERT INTO sigapro_private.bank_attempt_recovery_v258(guide_id,generation,reserved_at,municipality_id,order_id,bank_status,bank_detail,reviewed_by)
 VALUES(g.id,g.provider_attempt_generation,g.provider_issue_reserved_at,_municipality_id,_proof->>'orderId',_proof->>'status',_proof->>'detail',public.current_profile_id());
 UPDATE public.payment_guides SET provider_issue_method=NULL,provider_issue_reserved_at=NULL,provider_attempt_generation=g.provider_attempt_generation+1
 WHERE id=g.id RETURNING * INTO g;
 RETURN jsonb_build_object('released',true,'generation',g.provider_attempt_generation,'guideId',g.id);
END $review$;
REVOKE ALL ON FUNCTION public.release_failed_payment_attempt_v258(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.release_failed_payment_attempt_v258(uuid,text,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.get_reviewed_bank_attempts_v258(_municipality_id uuid,_guide_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public','sigapro_private' SET row_security TO 'off'
AS $history$
DECLARE g public.payment_guides;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code;
 PERFORM public.assert_dam_writer_v1(g);
 RETURN coalesce((SELECT jsonb_agg(order_id ORDER BY generation) FROM sigapro_private.bank_attempt_recovery_v258 WHERE guide_id=g.id AND municipality_id=_municipality_id),'[]'::jsonb);
END $history$;
REVOKE ALL ON FUNCTION public.get_reviewed_bank_attempts_v258(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_reviewed_bank_attempts_v258(uuid,text) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
