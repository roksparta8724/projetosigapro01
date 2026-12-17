BEGIN;
-- Preserve previous review semantics and audit, but make approval require a fresh server attestation.
DO $migration$ BEGIN
 IF to_regprocedure('private.review_process_document_legacy_v170(uuid,text)') IS NULL THEN
  ALTER FUNCTION public.review_process_document(uuid,text) RENAME TO review_process_document_legacy_v170;
  ALTER FUNCTION public.review_process_document_legacy_v170(uuid,text) SET SCHEMA private;
 END IF;
END $migration$;
REVOKE ALL ON FUNCTION private.review_process_document_legacy_v170(uuid,text) FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION public.review_process_document(_document_id uuid,_status text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $body$
BEGIN
 IF _status IS DISTINCT FROM 'rejeitado' THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Aprovação exige verificação de integridade no servidor.';
 END IF;
 RETURN private.review_process_document_legacy_v170(_document_id,_status);
END $body$;
REVOKE ALL ON FUNCTION public.review_process_document(uuid,text) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.review_process_document(uuid,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.review_process_document_verified_v170(_document_id uuid,_epoch text,_mac text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $body$
DECLARE d public.process_documents%rowtype; actor uuid:=public.current_profile_id(); secret text; expected text; stamp bigint;
BEGIN
 IF actor IS NULL OR _document_id IS NULL OR _epoch IS NULL OR _epoch !~ '^[0-9]{10,11}$' OR _mac IS NULL OR _mac !~ '^[a-f0-9]{64}$' THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Comprovação de integridade obrigatória.';
 END IF;
 stamp:=_epoch::bigint;
 IF abs(extract(epoch FROM clock_timestamp())::bigint-stamp)>120 THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Comprovação de integridade expirada.';
 END IF;
 SELECT * INTO d FROM public.process_documents WHERE id=_document_id AND is_valid IS TRUE AND invalidated_at IS NULL FOR UPDATE;
 IF NOT FOUND OR NOT public.can_write_process_analysis(d.process_id) OR NOT public.has_process_access(d.process_id) OR
  coalesce(d.file_hash,'') !~ '^[a-fA-F0-9]{64}$' OR coalesce(d.file_size_bytes,0)<=0 OR nullif(d.file_path,'') IS NULL OR coalesce(d.version,0)<1 THEN
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Documento vigente não autorizado ou sem integridade comprovável.';
 END IF;
 SELECT key_hex INTO secret FROM sigapro_private.bank_charge_receipt_key WHERE singleton IS TRUE;
 IF secret IS NULL THEN RAISE EXCEPTION 'Comprovação de servidor indisponível.'; END IF;
 expected:=encode(extensions.hmac(convert_to(concat_ws(chr(10),'sigapro-document-review-v170',actor::text,d.id::text,d.version::text,d.file_path,lower(d.file_hash),d.file_size_bytes::text,_epoch),'UTF8'),
  extensions.hmac(convert_to('sigapro-document-review-domain-v170','UTF8'),decode(secret,'hex'),'sha256'),'sha256'),'hex');
 IF expected IS DISTINCT FROM _mac THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Comprovação de integridade inválida.'; END IF;
 RETURN private.review_process_document_legacy_v170(_document_id,'aprovado');
END $body$;
REVOKE ALL ON FUNCTION public.review_process_document_verified_v170(uuid,text,text) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.review_process_document_verified_v170(uuid,text,text) TO authenticated;
COMMIT;
