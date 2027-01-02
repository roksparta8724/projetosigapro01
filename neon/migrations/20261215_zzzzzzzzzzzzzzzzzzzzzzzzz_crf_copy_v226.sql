CREATE TABLE IF NOT EXISTS private.reurb_verified_copy_v226 (
 receipt_id uuid NOT NULL REFERENCES private.reurb_crf_signature_v221(id),
 original_hash text NOT NULL CHECK(original_hash ~ '^[a-f0-9]{64}$'),
 record_hash text NOT NULL CHECK(record_hash ~ '^[a-f0-9]{64}$'),
 copy_hash text NOT NULL CHECK(copy_hash ~ '^[a-f0-9]{64}$' AND copy_hash<>original_hash),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(receipt_id,copy_hash)
);

ALTER TABLE private.reurb_verified_copy_v226 ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON private.reurb_verified_copy_v226 FROM PUBLIC,authenticated;

DO $patch$
DECLARE f text:=pg_get_functiondef('public.verify_process_artifact_signature_public_v1(text)'::regprocedure); src text:=$old$'pdf_sha256',pdf_hash,$old$;
BEGIN
 IF position('reurb_verified_copy_v226' in f)>0 THEN RETURN; END IF;
 IF length(f)-length(replace(f,src,''))<>length(src) THEN RAISE EXCEPTION 'V226 anchor verify_process_artifact_signature_public_v1(text)'; END IF;
 EXECUTE replace(f,src,$new$'pdf_sha256',pdf_hash,'copy_hashes',CASE WHEN kind='reurb_crf' THEN
        (SELECT coalesce(jsonb_agg(v.copy_hash ORDER BY v.created_at),'[]'::jsonb) FROM private.reurb_verified_copy_v226 v
          WHERE v.receipt_id=ref AND v.original_hash=pdf_hash AND v.record_hash=h) ELSE '[]'::jsonb END,$new$);
END $patch$;

DO $patch$
DECLARE f text:=pg_get_functiondef('public.municipal_reurb_v157(uuid,text,jsonb)'::regprocedure); src text:=$old$IF a='read' THEN$old$;
BEGIN
 IF position('crf_copy_v226' in f)>0 THEN RETURN; END IF;
 IF length(f)-length(replace(f,src,''))<>length(src) THEN RAISE EXCEPTION 'V226 anchor municipal_reurb_v157(uuid,text,jsonb)'; END IF;
 EXECUTE replace(f,src,$new$IF a='crf_copy_v226' THEN
 DECLARE sig private.reurb_crf_signature_v221%rowtype; evidence jsonb;
 BEGIN
  IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd'
     OR mode='financeiro' OR c.phase NOT IN ('crf','registrado') THEN
    RAISE EXCEPTION 'Via indisponível.' USING ERRCODE='42501'; END IF;
  SELECT * INTO sig FROM private.reurb_crf_signature_v221 s WHERE s.municipality_id=m AND s.case_id=c.id AND s.id=(payload->>'receiptId')::uuid;
  IF sig.id IS NULL OR sig.snapshot->>'method' IS DISTINCT FROM 'password_reauthenticated_sigapro' THEN
    RAISE EXCEPTION 'Assinatura institucional indisponível.' USING ERRCODE='42501'; END IF;
  evidence:=public.verify_process_artifact_signature_public_v1('CR'||replace(sig.id::text,'-',''));
  SELECT * INTO doc FROM public.municipal_reurb_documents_v157 d WHERE d.id=sig.document_id AND d.municipality_id=m AND d.case_id=c.id AND d.document_kind='crf';
  IF doc.id IS NULL OR evidence->>'valid' IS DISTINCT FROM 'true' OR evidence->>'pdf_sha256' IS DISTINCT FROM doc.sha256 OR evidence->>'artifact_hash' IS DISTINCT FROM sig.sha256 THEN
   RAISE EXCEPTION 'Original não confirmado.' USING ERRCODE='42501'; END IF;
  IF payload ? 'copyHash' THEN
   IF payload->>'originalHash' IS DISTINCT FROM doc.sha256 OR payload->>'recordHash' IS DISTINCT FROM sig.sha256 OR coalesce(payload->>'copyHash','') !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Via não confirmada.' USING ERRCODE='42501'; END IF;
   INSERT INTO private.reurb_verified_copy_v226(receipt_id,original_hash,record_hash,copy_hash)
    VALUES(sig.id,doc.sha256,sig.sha256,payload->>'copyHash') ON CONFLICT DO NOTHING;
   RETURN jsonb_build_object('ok',true);
  END IF;
  RETURN jsonb_build_object('evidence',evidence,'objectKey',doc.object_key,'attachmentId',doc.id,'bytes',doc.size_bytes);
 END;
 END IF;
 IF a='read' THEN$new$);
END $patch$;
