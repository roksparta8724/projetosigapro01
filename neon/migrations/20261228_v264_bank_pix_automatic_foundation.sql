-- V264: dormant API Pix receipt settlement for existing key-based Caixa DAMs.
-- No provider, credentials, runtime role, grants or automatic callbacks are
-- activated by this migration. New banks/issuance contracts require homologation.
BEGIN;
CREATE TABLE IF NOT EXISTS sigapro_private.pix_api_connections_v264(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), municipality_id uuid NOT NULL,
 bank_code text NOT NULL CHECK(bank_code ~ '^[0-9]{3}$'),
 adapter_code text NOT NULL CHECK(adapter_code ~ '^[a-z0-9_-]{1,64}$'),
 environment text NOT NULL CHECK(environment IN ('test','production')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','disabled')),
 beneficiary_document text NOT NULL CHECK(beneficiary_document ~ '^([0-9]{11}|[0-9]{14})$'),
 pix_key text NOT NULL CHECK(length(pix_key) BETWEEN 1 AND 77),
 credential_version text NOT NULL CHECK(length(credential_version) BETWEEN 1 AND 128),
 verified_at timestamptz,
 CHECK(status<>'active' OR verified_at IS NOT NULL),
 UNIQUE(id,municipality_id)
);
CREATE TABLE IF NOT EXISTS sigapro_private.pix_api_guide_bindings_v264(
 guide_id uuid PRIMARY KEY, municipality_id uuid NOT NULL,
 connection_id uuid NOT NULL, txid text NOT NULL CHECK(txid ~ '^[A-Za-z0-9]{1,35}$'),
 bank_code text NOT NULL CHECK(bank_code ~ '^[0-9]{3}$'),
 beneficiary_document text NOT NULL CHECK(beneficiary_document ~ '^([0-9]{11}|[0-9]{14})$'),
 pix_key text NOT NULL CHECK(length(pix_key) BETWEEN 1 AND 77),
 amount numeric(14,2) NOT NULL CHECK(amount>0),
 FOREIGN KEY(connection_id,municipality_id) REFERENCES sigapro_private.pix_api_connections_v264(id,municipality_id)
);
CREATE TABLE IF NOT EXISTS sigapro_private.pix_api_receipts_v264(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 guide_id uuid NOT NULL UNIQUE REFERENCES sigapro_private.pix_api_guide_bindings_v264(guide_id),
 municipality_id uuid NOT NULL, connection_id uuid NOT NULL,
 credential_version text NOT NULL,
 end_to_end_id text NOT NULL UNIQUE CHECK(end_to_end_id ~ '^E[A-Za-z0-9]{31}$'),
 txid text NOT NULL, amount numeric(14,2) NOT NULL CHECK(amount>0),
 received_at timestamptz NOT NULL, observed_at timestamptz NOT NULL,
 evidence_sha256 text NOT NULL CHECK(evidence_sha256 ~ '^[a-f0-9]{64}$'),
 original_pdf_sha256 text NOT NULL CHECK(original_pdf_sha256 ~ '^[a-f0-9]{64}$'),
 FOREIGN KEY(connection_id,municipality_id) REFERENCES sigapro_private.pix_api_connections_v264(id,municipality_id)
);
REVOKE ALL ON sigapro_private.pix_api_connections_v264,sigapro_private.pix_api_guide_bindings_v264,sigapro_private.pix_api_receipts_v264 FROM PUBLIC,anonymous,authenticated;
ALTER TABLE sigapro_private.caixa_pix_v260 ADD COLUMN IF NOT EXISTS api_receipt_id uuid UNIQUE REFERENCES sigapro_private.pix_api_receipts_v264(id);
ALTER TABLE sigapro_private.caixa_pix_v260 DROP CONSTRAINT IF EXISTS caixa_pix_v260_check;
ALTER TABLE sigapro_private.caixa_pix_v260 ADD CONSTRAINT caixa_pix_v260_check CHECK(
 (end_to_end_id IS NULL AND confirmed_by IS NULL AND confirmed_at IS NULL AND received_at IS NULL AND api_receipt_id IS NULL)
 OR (end_to_end_id ~ '^E[A-Za-z0-9]{31}$' AND confirmed_at IS NOT NULL AND received_at IS NOT NULL
 AND ((confirmed_by IS NOT NULL AND api_receipt_id IS NULL) OR (confirmed_by IS NULL AND api_receipt_id IS NOT NULL)))
);
-- Preserve every V260 guard. Extend only the evidence predicate to recognize
-- a private, exact API receipt in addition to the original human confirmation.
DO $guard$
DECLARE def text:=pg_get_functiondef('public.protect_payment_guide_instrument_v254()'::regprocedure);
 old_clause text:='x.end_to_end_id IS NOT NULL AND x.confirmed_by IS NOT NULL';
 new_clause text:='x.end_to_end_id IS NOT NULL AND (x.confirmed_by IS NOT NULL OR EXISTS(SELECT 1 FROM sigapro_private.pix_api_receipts_v264 a WHERE a.id=x.api_receipt_id AND a.guide_id=x.guide_id AND a.municipality_id=x.municipality_id AND a.end_to_end_id=x.end_to_end_id AND a.txid=x.txid AND a.amount=x.amount AND a.received_at=x.received_at))';
BEGIN
 IF position(new_clause IN def)>0 THEN RETURN; END IF;
 IF position(old_clause IN def)=0 THEN RAISE EXCEPTION 'V260 guard changed: review before applying V264'; END IF;
 EXECUTE replace(def,old_clause,new_clause);
END $guard$;
-- This private function is deliberately NOT granted to any app or existing MP
-- worker. Only a future dedicated worker, after bank-specific authentication
-- and least-privilege review, may be granted the single settlement operation.
CREATE OR REPLACE FUNCTION sigapro_private.settle_bank_pix_receipt_v264(
 _municipality_id uuid,_guide_id uuid,_connection_id uuid,_credential_version text,
 _bank_code text,_beneficiary_document text,_pix_key text,_txid text,_end_to_end_id text,
 _amount numeric,_received_at timestamptz,_observed_at timestamptz,_evidence_sha256 text,_original_pdf_sha256 text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,sigapro_private SET row_security=off AS $fn$
DECLARE g public.payment_guides; x sigapro_private.caixa_pix_v260;
 c sigapro_private.pix_api_connections_v264; b sigapro_private.pix_api_guide_bindings_v264;
 a sigapro_private.pix_api_receipts_v264;
BEGIN
 IF _amount IS NULL OR _amount<=0 OR _amount<>round(_amount,2)
 OR coalesce(_end_to_end_id,'') !~ '^E[A-Za-z0-9]{31}$'
 OR coalesce(_evidence_sha256,'') !~ '^[a-f0-9]{64}$'
 OR coalesce(_original_pdf_sha256,'') !~ '^[a-f0-9]{64}$'
 OR _received_at IS NULL OR _observed_at IS NULL OR _observed_at>clock_timestamp()+interval '1 minute'
 OR _observed_at<clock_timestamp()-interval '10 minutes' OR _received_at>_observed_at+interval '5 minutes'
 THEN RETURN jsonb_build_object('status','invalid_evidence','settled',false); END IF;
 SELECT * INTO c FROM sigapro_private.pix_api_connections_v264 WHERE id=_connection_id AND municipality_id=_municipality_id FOR SHARE;
 IF c.id IS NULL OR c.status<>'active' OR c.environment<>'production' OR c.verified_at IS NULL
 OR c.credential_version IS DISTINCT FROM _credential_version OR c.bank_code IS DISTINCT FROM _bank_code
 OR c.beneficiary_document IS DISTINCT FROM _beneficiary_document OR c.pix_key IS DISTINCT FROM _pix_key
 THEN RETURN jsonb_build_object('status','bank_not_active','settled',false); END IF;
 SELECT * INTO g FROM public.payment_guides WHERE id=_guide_id AND municipality_id=_municipality_id AND tenant_id=_municipality_id FOR UPDATE;
 IF g.id IS NULL OR g.guide_kind IS DISTINCT FROM 'protocolo' OR g.payment_provider IS DISTINCT FROM 'caixa_pix_chave'
 OR g.provider_environment IS DISTINCT FROM 'production' OR g.collection_mode_snapshot IS DISTINCT FROM 'sigapro'
 OR _bank_code IS DISTINCT FROM '104' OR g.amount IS DISTINCT FROM _amount
 THEN RETURN jsonb_build_object('status','guide_mismatch','settled',false); END IF;
 SELECT * INTO x FROM sigapro_private.caixa_pix_v260 WHERE guide_id=g.id AND municipality_id=_municipality_id AND process_id=g.process_id FOR UPDATE;
 SELECT * INTO b FROM sigapro_private.pix_api_guide_bindings_v264 WHERE guide_id=g.id AND municipality_id=_municipality_id FOR SHARE;
 IF x.guide_id IS NULL OR b.guide_id IS NULL OR b.connection_id IS DISTINCT FROM c.id
 OR b.txid IS DISTINCT FROM _txid OR x.txid IS DISTINCT FROM _txid
 OR b.bank_code IS DISTINCT FROM _bank_code OR b.beneficiary_document IS DISTINCT FROM _beneficiary_document
 OR b.pix_key IS DISTINCT FROM _pix_key OR b.amount IS DISTINCT FROM _amount OR x.amount IS DISTINCT FROM _amount
 OR x.payload IS DISTINCT FROM g.pix_code OR _received_at<x.issued_at
 OR position(sigapro_private.pix_tlv_v260('26',sigapro_private.pix_tlv_v260('00','BR.GOV.BCB.PIX')||sigapro_private.pix_tlv_v260('01',b.pix_key)) IN x.payload)=0
 THEN RETURN jsonb_build_object('status','binding_mismatch','settled',false); END IF;
 IF g.document_snapshot IS NULL OR g.document_snapshot #>> '{guia,pixPayload}' IS DISTINCT FROM x.payload
 OR coalesce(g.document_snapshot #>> '{guia,nonPayablePreview}','false')='true'
 OR g.original_pdf_sha256 IS DISTINCT FROM _original_pdf_sha256
 OR g.original_pdf_key IS DISTINCT FROM ('municipalities/'||g.municipality_id||'/processes/'||g.process_id||'/dam-originals/'||g.id||'/'||g.original_pdf_sha256||'.pdf')
 THEN RETURN jsonb_build_object('status','awaiting_original_pdf','settled',false); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.processes p WHERE p.id=g.process_id AND p.municipality_id=_municipality_id AND p.tenant_id=_municipality_id)
 THEN RETURN jsonb_build_object('status','process_mismatch','settled',false); END IF;
 IF g.paid IS TRUE THEN
  IF EXISTS(SELECT 1 FROM sigapro_private.pix_api_receipts_v264 r WHERE r.id=x.api_receipt_id AND r.guide_id=g.id AND r.municipality_id=_municipality_id AND r.end_to_end_id=_end_to_end_id AND r.txid=_txid AND r.amount=_amount AND r.received_at=_received_at AND r.original_pdf_sha256=_original_pdf_sha256)
  THEN RETURN jsonb_build_object('status','already_settled','settled',true); END IF;
  RETURN jsonb_build_object('status','already_paid_review','settled',false);
 END IF;
 IF g.paid IS DISTINCT FROM false OR lower(coalesce(g.status,'')) NOT IN ('pendente','pending','aguardando_pagamento') OR x.end_to_end_id IS NOT NULL
 THEN RETURN jsonb_build_object('status','not_payable','settled',false); END IF;
 -- V260 shares the same unique end-to-end identifier with the manual flow.
 -- The subtransaction rolls back both private rows if a concurrent claimant won.
 BEGIN
 INSERT INTO sigapro_private.pix_api_receipts_v264(guide_id,municipality_id,connection_id,credential_version,end_to_end_id,txid,amount,received_at,observed_at,evidence_sha256,original_pdf_sha256)
 VALUES(g.id,_municipality_id,c.id,_credential_version,_end_to_end_id,_txid,_amount,_received_at,_observed_at,_evidence_sha256,_original_pdf_sha256)
 RETURNING * INTO a;
 UPDATE sigapro_private.caixa_pix_v260 SET api_receipt_id=a.id,end_to_end_id=_end_to_end_id,received_at=_received_at,confirmed_at=clock_timestamp()
 WHERE guide_id=g.id;
 EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('status','receipt_conflict','settled',false);
 END;
 -- Existing canonical AFTER trigger officializes and sends to Protocolo in
 -- the same transaction; any error rolls back the paid flag and bank evidence.
 UPDATE public.payment_guides SET paid=true,status='compensada',paid_at=_received_at AT TIME ZONE 'UTC' WHERE id=g.id;
 INSERT INTO public.process_audit_entries(tenant_id,municipality_id,process_id,category,title,detail,visible_to_external,created_at)
 VALUES(_municipality_id,_municipality_id,g.process_id,'financeiro','Pix confirmado pela API bancária',
 'Conciliação automática autenticada; TXID '||_txid||'; EndToEndId '||_end_to_end_id||'; valor R$ '||_amount::text,false,clock_timestamp());
 RETURN jsonb_build_object('status','settled','settled',true);
END $fn$;
REVOKE ALL ON FUNCTION sigapro_private.settle_bank_pix_receipt_v264(uuid,uuid,uuid,text,text,text,text,text,text,numeric,timestamptz,timestamptz,text,text) FROM PUBLIC,anonymous,authenticated,sigapro_prod_webhook_worker;
-- Read-only scoped views for the future dedicated API Pix worker. No secret
-- is returned; credential material is resolved by the bank-specific adapter.
CREATE OR REPLACE FUNCTION sigapro_private.get_bank_pix_guide_v264(_municipality_id uuid,_guide_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,sigapro_private SET row_security=off AS $read$
 SELECT jsonb_build_object('municipalityId',g.municipality_id,'guideId',g.id,'txid',x.txid,
 'amountCents',(g.amount*100)::bigint,'pixKey',b.pix_key,'connectionId',b.connection_id,
 'bankCode',b.bank_code,'beneficiaryDocument',b.beneficiary_document,'environment',g.provider_environment,
 'mode','static','issuedAt',x.issued_at,'originalPdfSha256',g.original_pdf_sha256)
 FROM public.payment_guides g JOIN sigapro_private.caixa_pix_v260 x ON x.guide_id=g.id AND x.municipality_id=g.municipality_id
 JOIN sigapro_private.pix_api_guide_bindings_v264 b ON b.guide_id=g.id AND b.municipality_id=g.municipality_id
 WHERE g.id=_guide_id AND g.tenant_id=_municipality_id AND g.municipality_id=_municipality_id
 AND g.payment_provider='caixa_pix_chave' AND g.guide_kind='protocolo' AND g.provider_environment='production'
 AND b.bank_code='104' AND b.txid=x.txid AND b.amount=g.amount AND x.amount=g.amount AND x.payload=g.pix_code
$read$;
CREATE OR REPLACE FUNCTION sigapro_private.get_bank_pix_connection_v264(_municipality_id uuid,_connection_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,sigapro_private SET row_security=off AS $read$
 SELECT jsonb_build_object('id',id,'municipalityId',municipality_id,'bankCode',bank_code,
 'adapterCode',adapter_code,'environment',environment,'status',status,'beneficiaryDocument',beneficiary_document,
 'pixKey',pix_key,'credentialVersion',credential_version)
 FROM sigapro_private.pix_api_connections_v264 WHERE id=_connection_id AND municipality_id=_municipality_id
$read$;
REVOKE ALL ON FUNCTION sigapro_private.get_bank_pix_guide_v264(uuid,uuid),sigapro_private.get_bank_pix_connection_v264(uuid,uuid) FROM PUBLIC,anonymous,authenticated,sigapro_prod_webhook_worker;
COMMIT;
