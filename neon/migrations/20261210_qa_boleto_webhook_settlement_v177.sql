-- V177: preserve the Work's QA-only boleto settlement implementation.
-- A production database has no QA receipt infrastructure. Skip there; fail on partial QA setup.
DO $qa_scope$
DECLARE
 has_worker boolean := EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sigapro_qa_webhook_worker');
 has_receipts boolean := to_regclass('public.mp_webhook_order_events_v1') IS NOT NULL;
 has_evidence boolean := to_regclass('public.mp_qa_settlement_evidence_v1') IS NOT NULL;
 has_pix boolean := to_regclass('public.mp_qa_pix_orders_v1') IS NOT NULL;
BEGIN
 IF NOT has_worker AND NOT has_receipts AND NOT has_evidence AND NOT has_pix THEN
  RAISE NOTICE 'V177: infraestrutura exclusiva de homologação ausente; nenhuma função de teste instalada.';
  RETURN;
 END IF;
 IF NOT (has_worker AND has_receipts AND has_evidence AND has_pix) THEN
  RAISE EXCEPTION 'V177: infraestrutura de homologação incompleta; instalação recusada.';
 END IF;
 EXECUTE $qa_ddl$
CREATE OR REPLACE FUNCTION public.mp_qa_boleto_webhook_settle_v177(_receipt_id uuid, _municipality_id uuid, _order_id text, _payment_id text, _paid_amount numeric, _status_detail text, _transaction_status text, _transaction_detail text, _transaction_amount numeric, _transaction_paid_amount numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE e public.mp_webhook_order_events_v1;
        g public.payment_guides;
        audit public.mp_qa_settlement_evidence_v1;
BEGIN
  -- Never permit direct browser calls: EXECUTE granted only to a dedicated
  -- QA worker, which verifies signed notification and tenant-specific token.
  IF _receipt_id IS NULL OR _municipality_id IS NULL OR
     coalesce(_order_id,'') !~ '^ORDTST[A-Za-z0-9_-]{26}$' OR
     _order_id !~ '^[A-Za-z0-9_-]{6,100}$' OR
     _payment_id !~ '^[A-Za-z0-9_-]{6,100}$' THEN
    RETURN jsonb_build_object('status','manual_review','matched',false);
  END IF;

  SELECT * INTO e FROM public.mp_webhook_order_events_v1
    WHERE id=_receipt_id AND municipality_id=_municipality_id
      AND order_id=_order_id AND signature_verified=true
      AND provider_fetch_succeeded=true
      AND provider_status='processed'
      AND currency='BRL'
      AND reconciliation_status='verified_manual_review'
      AND guide_id IS NOT NULL
    FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','manual_review','matched',false); END IF;

  IF _status_detail IS DISTINCT FROM 'accredited'
    OR _transaction_status IS DISTINCT FROM 'processed'
    OR _transaction_detail IS DISTINCT FROM 'accredited'
    OR _paid_amount IS NULL OR _transaction_amount IS NULL
    OR _transaction_paid_amount IS NULL OR _paid_amount<=0
    OR _paid_amount IS DISTINCT FROM _transaction_amount
    OR _paid_amount IS DISTINCT FROM _transaction_paid_amount
    OR _paid_amount IS DISTINCT FROM e.provider_amount
  THEN RETURN jsonb_build_object('status','manual_review','matched',true); END IF;

  SELECT * INTO g FROM public.payment_guides
    WHERE id=e.guide_id AND municipality_id=_municipality_id
      AND bank_reference=_order_id AND bank_payment_id=_payment_id
      AND payment_provider='mercado_pago' AND provider_environment='test'
      AND collection_mode_snapshot='sigapro'
      AND guide_number=e.external_reference AND amount=_paid_amount
      AND process_id IS NOT NULL
    FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','manual_review','matched',false); END IF;

  -- A provider order can never settle a different municipality's process.
  IF NOT EXISTS (SELECT 1 FROM public.processes p
    WHERE p.id=g.process_id AND p.municipality_id=g.municipality_id
      AND p.tenant_id=g.municipality_id)
  THEN RETURN jsonb_build_object('status','manual_review','matched',false); END IF;

  -- Boleto must have its own bank-issued identifiers, not a PIX ledger.
  IF coalesce(g.barcode,'') !~ '^[0-9]{44}$'
     OR coalesce(g.digitable_line,'') !~ '^[0-9]{47,48}$'
     OR nullif(btrim(g.pix_code),'') IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.mp_qa_pix_orders_v1 x
       WHERE x.guide_id=g.id OR x.order_id=_order_id OR x.payment_id=_payment_id)
     OR EXISTS (SELECT 1 FROM public.payment_guides x WHERE x.id<>g.id
       AND (x.bank_reference=_order_id OR x.bank_payment_id=_payment_id))
     OR EXISTS (SELECT 1 FROM public.mp_qa_settlement_evidence_v1 x WHERE x.guide_id<>g.id
       AND (x.provider_order_id=_order_id OR x.provider_payment_id=_payment_id))
  THEN RETURN jsonb_build_object('status','manual_review','matched',false); END IF;

  -- Never reconstruct or officialize a paid document without its immutable
  -- original. The user must have uploaded the PDF and attached its SHA.
  IF g.original_pdf_key IS NULL OR g.original_pdf_sha256 IS NULL
    OR g.document_snapshot IS NULL OR
    coalesce(g.document_snapshot #>> '{guia,nonPayablePreview}','false')='true'
    OR g.document_snapshot #>> '{guia,bankEnvironment}' IS DISTINCT FROM 'test'
    OR g.document_snapshot #>> '{guia,bankReference}' IS DISTINCT FROM _order_id
    OR g.document_snapshot #>> '{guia,bankPaymentId}' IS DISTINCT FROM _payment_id
    OR regexp_replace(coalesce(g.document_snapshot #>> '{guia,codigoBarras}',''),'[^0-9]','','g') IS DISTINCT FROM g.barcode
    OR regexp_replace(coalesce(g.document_snapshot #>> '{guia,linhaDigitavel}',''),'[^0-9]','','g') IS DISTINCT FROM g.digitable_line
    OR g.original_pdf_sha256 !~ '^[a-f0-9]{64}$'
    OR g.original_pdf_key IS DISTINCT FROM
      ('municipalities/'||g.municipality_id||'/processes/'||
       g.process_id||'/dam-originals/'||g.id||'/'||g.original_pdf_sha256||'.pdf')
  THEN RETURN jsonb_build_object('status','awaiting_original_pdf','matched',true); END IF;

  -- Repeated and concurrent signed webhooks must be idempotent.
  IF coalesce(g.paid,false) OR lower(coalesce(g.status,'')) IN
      ('compensada','paid','pago','confirmed','confirmado') THEN
    IF EXISTS (SELECT 1 FROM public.mp_qa_settlement_evidence_v1 x
      WHERE x.guide_id=g.id AND x.municipality_id=_municipality_id
        AND x.provider_order_id=_order_id AND x.provider_payment_id=_payment_id)
    THEN RETURN jsonb_build_object('status','already_settled_qa','matched',true); END IF;
    RETURN jsonb_build_object('status','manual_review','matched',true);
  END IF;

  INSERT INTO public.mp_qa_settlement_evidence_v1
    (municipality_id,guide_id,provider_order_id,provider_payment_id,amount,
     signed_receipt_id,original_pdf_key,original_pdf_sha256,
     status_detail,transaction_status_detail)
  VALUES (_municipality_id,g.id,_order_id,_payment_id,_paid_amount,
    e.id,g.original_pdf_key,g.original_pdf_sha256,_status_detail,_transaction_detail)
  ON CONFLICT(guide_id) DO NOTHING RETURNING * INTO audit;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','manual_review','matched',true);
  END IF;

  -- The existing pre-protocol officialization trigger runs atomically here.
  -- Any trigger error rolls back the evidence insert and the payment change.
  UPDATE public.payment_guides SET
    paid=true,status='compensada',paid_at=now(),payment_method='boleto',
    bank_status='processed',bank_status_detail='accredited',
    bank_authenticated_at=now()
  WHERE id=g.id AND paid=false AND status NOT IN
    ('compensada','paid','pago','confirmed','confirmado');
  IF NOT FOUND THEN
    RAISE EXCEPTION 'QA settlement race: payment guide changed';
  END IF;

  RETURN jsonb_build_object('status','settled_qa','matched',true);
END
$function$;
$qa_ddl$;
 REVOKE ALL ON FUNCTION public.mp_qa_boleto_webhook_settle_v177(uuid,uuid,text,text,numeric,text,text,text,numeric,numeric) FROM PUBLIC;
 GRANT EXECUTE ON FUNCTION public.mp_qa_boleto_webhook_settle_v177(uuid,uuid,text,text,numeric,text,text,text,numeric,numeric) TO sigapro_qa_webhook_worker;
END $qa_scope$;
