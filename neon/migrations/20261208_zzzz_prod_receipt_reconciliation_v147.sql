BEGIN;
-- V147: allow the restricted production bank worker to resume reconciliation
-- after original PDF archiving without granting access to the receipt ledger.
CREATE OR REPLACE FUNCTION public.mp_prod_signed_receipt_for_guide_v147(
 _municipality_id uuid,_guide_id uuid,_order_id text,_payment_id text)
RETURNS TABLE(request_id text,notification_id text,payload_sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public
SET row_security TO off
AS $receipt$
 SELECT r.request_id,r.notification_id,r.payload_sha256
 FROM public.mp_prod_signed_order_receipts_v1 r
 JOIN public.payment_guides g ON g.id=r.guide_id AND g.municipality_id=r.municipality_id
 WHERE r.municipality_id=_municipality_id AND r.guide_id=_guide_id
   AND r.order_id=_order_id AND r.payment_id=_payment_id
   AND r.signature_verified IS TRUE AND r.provider_fetch_succeeded IS TRUE
   AND g.municipality_id=_municipality_id AND g.tenant_id=_municipality_id
   AND g.bank_reference=_order_id AND g.bank_payment_id=_payment_id
   AND g.payment_provider='mercado_pago' AND g.provider_environment='production'
   AND g.collection_mode_snapshot='sigapro' AND g.process_id IS NOT NULL
   AND g.document_snapshot IS NOT NULL
   AND length(g.original_pdf_key)>0 AND g.original_pdf_sha256 ~ '^[a-f0-9]{64}$'
   AND length(r.request_id)>0 AND length(r.notification_id)>0
   AND r.payload_sha256 ~ '^[a-f0-9]{64}$'
 ORDER BY r.received_at DESC,r.id DESC LIMIT 1
$receipt$;
REVOKE ALL ON FUNCTION public.mp_prod_signed_receipt_for_guide_v147(uuid,uuid,text,text) FROM PUBLIC,anonymous,authenticated;
GRANT EXECUTE ON FUNCTION public.mp_prod_signed_receipt_for_guide_v147(uuid,uuid,text,text) TO sigapro_prod_webhook_worker;
COMMIT;
