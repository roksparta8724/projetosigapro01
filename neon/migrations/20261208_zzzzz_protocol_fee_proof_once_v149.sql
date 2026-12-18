BEGIN;
-- One documentary settlement covers one fee in the V141 workflow.
-- Do not rewrite historical settlements or replace their immutable evidence.
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM public.municipal_protocol_fee_v141
  WHERE status='documented_payment' AND (proof_sha256 IS NULL OR proof_sha256 !~ '^[a-f0-9]{64}$'))
 THEN RAISE EXCEPTION 'V149: comprovantes históricos inválidos exigem conferência; nenhum registro alterado.'; END IF;
 IF EXISTS(SELECT 1 FROM public.municipal_protocol_fee_v141
  WHERE status='documented_payment' GROUP BY municipality_id,lower(proof_sha256) HAVING count(*)>1)
 THEN RAISE EXCEPTION 'V149: comprovantes históricos repetidos exigem conferência; nenhum registro alterado.'; END IF;
END $guard$;
CREATE UNIQUE INDEX IF NOT EXISTS municipal_protocol_fee_proof_once_v149
 ON public.municipal_protocol_fee_v141(municipality_id,lower(proof_sha256))
 WHERE status='documented_payment';
DO $constraint$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint
  WHERE conrelid='public.municipal_protocol_fee_v141'::regclass AND conname='municipal_protocol_fee_proof_sha_v149')
 THEN
  ALTER TABLE public.municipal_protocol_fee_v141 ADD CONSTRAINT municipal_protocol_fee_proof_sha_v149
   CHECK(status<>'documented_payment' OR (proof_sha256 IS NOT NULL AND proof_sha256 ~ '^[a-f0-9]{64}$'));
 END IF;
END $constraint$;
COMMIT;
