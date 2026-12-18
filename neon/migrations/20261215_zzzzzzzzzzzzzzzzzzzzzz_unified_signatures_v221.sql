-- Immutable evidence for a CRF. A receipt never changes the uploaded PDF.
CREATE TABLE IF NOT EXISTS private.reurb_crf_signature_v221 (
  municipality_id uuid NOT NULL, case_id uuid NOT NULL, document_id uuid NOT NULL,
  id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), snapshot jsonb NOT NULL,
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (municipality_id,case_id)
);
ALTER TABLE private.reurb_crf_signature_v221 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.reurb_crf_signature_v221 FROM PUBLIC,authenticated;

DO $patch$
DECLARE f text:=pg_get_functiondef('public.municipal_reurb_v157(uuid,text,jsonb)'::regprocedure);
 old_text text; new_text text;
BEGIN
 IF position('private.reurb_crf_signature_v221' in f)>0 THEN RETURN; END IF;
 old_text:=$a$'allowedUploadKinds',upload_kinds$a$;
 new_text:=$b$'crfReceipt',CASE WHEN mode<>'financeiro' THEN
   (SELECT jsonb_build_object('id',s.id,'attachmentId',s.document_id,'hash',s.snapshot->>'pdfHash',
    'name',s.snapshot->>'signerName','signedAt',s.snapshot->>'signedAt','method',s.snapshot->>'method')
    FROM private.reurb_crf_signature_v221 s WHERE s.municipality_id=m AND s.case_id=c.id) END,
   'allowedUploadKinds',upload_kinds$b$;
 IF length(f)-length(replace(f,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'V221 detail anchor'; END IF;
 f:=replace(f,old_text,new_text);
 old_text:=$a$ELSIF a='issue_crf' AND is_authority AND NOT is_author AND c.phase='aprovado' AND length(note)>=5 THEN$a$;
 new_text:=old_text||$b$
 DECLARE evidence jsonb; moment timestamptz:=clock_timestamp(); method text:=payload->>'signatureMode';
 BEGIN
  IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd'
   OR payload->'consent' IS DISTINCT FROM 'true'::jsonb OR public.current_auth_subject() IS NULL
   OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject()
   OR coalesce(payload->>'reauthEpoch','') !~ '^[0-9]{10,11}$'
   OR method IS NULL OR method NOT IN ('institutional','external')
   OR c.protocol_number IS NULL OR c.fee_state IS NULL OR c.fee_state NOT IN ('not_due','documented_payment')
   THEN RAISE EXCEPTION 'Confirme a identidade, a situação financeira e o PDF da CRF.' USING ERRCODE='42501'; END IF;
  IF abs(extract(epoch FROM moment)-(payload->>'reauthEpoch')::bigint)>120 THEN
   RAISE EXCEPTION 'Confirmação expirada.' USING ERRCODE='42501';END IF;
  SELECT * INTO doc FROM public.municipal_reurb_documents_v157 x WHERE x.id=(payload->>'attachmentId')::uuid
    AND x.municipality_id=m AND x.case_id=c.id AND x.document_kind='crf' FOR UPDATE;
  IF doc.id IS NULL OR doc.sha256 IS NULL OR doc.sha256 IS DISTINCT FROM payload->>'documentHash'
    OR doc.sha256 !~ '^[a-f0-9]{64}$'
    THEN RAISE EXCEPTION 'Confira o original da CRF e o anexo selecionado.' USING ERRCODE='42501'; END IF;
  evidence:=jsonb_build_object('caseId',c.id,'municipalityId',m,'protocol',c.protocol_number,'signerId',p.id,
   'signerName',p.full_name,'signerTitle','Autoridade de Habitação','signedAt',moment,
   'method',CASE WHEN method='institutional' THEN 'password_reauthenticated_sigapro' ELSE 'external_pdf_publication' END,
   'note',note,'attachmentId',doc.id,'pdfHash',doc.sha256,'bytes',doc.size_bytes,'decision',c.decision_basis);
  INSERT INTO private.reurb_crf_signature_v221(municipality_id,case_id,document_id,snapshot,sha256)
   VALUES(m,c.id,doc.id,evidence,encode(sha256(convert_to(evidence::text,'UTF8')),'hex'));
  note:=left(CASE WHEN method='institutional' THEN 'CRF assinada eletronicamente no SIGAPRO. ' ELSE 'Publicação de CRF assinada externamente. ' END||note,3000);
 END;
$b$;
 IF length(f)-length(replace(f,old_text,''))<>length(old_text) THEN RAISE EXCEPTION 'V221 issue anchor'; END IF;
 EXECUTE replace(f,old_text,new_text);
END $patch$;

-- Public response is deliberately limited to verification metadata.
DO $patch$
DECLARE f text:=pg_get_functiondef('public.verify_process_artifact_signature_public_v1(text)'::regprocedure);
 anchor text:=$a$if _code ~ '^MC[0-9A-F]{64}$' then$a$;
 extra text:=$b$
  IF _code ~ '^(NP|MF|CR)[0-9A-F]{32}$' THEN
   DECLARE ref uuid:=substr(_code,3)::uuid; s jsonb; h text; pdf_hash text; kind text; _receipt_municipality_id uuid;
   BEGIN
    IF left(_code,2)='NP' THEN
     kind:='predial_certificate';
     SELECT d.snapshot,d.snapshot_sha256,d.pdf_sha256,d.municipality_id INTO s,h,pdf_hash,_receipt_municipality_id
     FROM private.predial_certificate_v184 d
     WHERE d.id=ref AND d.snapshot->>'certificateId'=d.id::text
       AND d.snapshot->>'caseId'=d.request_id::text AND d.snapshot->>'signerId'=d.signer_id::text
       AND d.snapshot->>'method'='password_reauthenticated_sigapro'
       AND d.object_key='municipalities/'||d.municipality_id||'/predial-certificates/'||d.request_id||'/'||d.pdf_sha256||'.pdf';
    ELSIF left(_code,2)='MF' THEN
     kind:='case_manifestation';
     SELECT d.snapshot,d.sha256,d.municipality_id INTO s,h,_receipt_municipality_id
      FROM private.municipal_case_manifestation_v163 d WHERE d.id=ref
       AND d.snapshot->>'caseId'=d.case_id::text AND d.snapshot->>'module'=d.case_module
       AND d.snapshot->>'actorId'=d.actor_id::text AND d.snapshot->>'method'='password_reauthenticated_sigapro';
    ELSE
     kind:='reurb_crf';
     SELECT d.snapshot,d.sha256,x.sha256,d.municipality_id INTO s,h,pdf_hash,_receipt_municipality_id
      FROM private.reurb_crf_signature_v221 d
      JOIN public.municipal_reurb_documents_v157 x ON x.id=d.document_id AND x.municipality_id=d.municipality_id AND x.case_id=d.case_id
      JOIN public.municipal_reurb_cases_v157 c ON c.id=d.case_id AND c.municipality_id=d.municipality_id
      WHERE d.id=ref AND x.document_kind='crf' AND c.phase IN ('crf','registrado')
       AND d.snapshot->>'caseId'=d.case_id::text AND d.snapshot->>'attachmentId'=x.id::text
       AND d.snapshot->>'pdfHash'=x.sha256 AND d.snapshot->>'protocol'=c.protocol_number;
    END IF;
    IF s IS NULL OR h IS NULL OR s->>'municipalityId' IS DISTINCT FROM _receipt_municipality_id::text
       OR h IS DISTINCT FROM encode(sha256(convert_to(s::text,'UTF8')),'hex')
       OR (kind<>'case_manifestation' AND coalesce(pdf_hash,'') !~ '^[0-9a-f]{64}$')
       THEN RETURN jsonb_build_object('valid',false); END IF;
    RETURN jsonb_build_object('valid',true,'artifact_type',kind,'authentication',s->>'method',
      'verification_code',_code,'protocol',s->>'protocol','completed_at',s->>'signedAt','artifact_hash',h,'pdf_sha256',pdf_hash,
      'municipality_name',(SELECT name FROM public.municipalities WHERE id=_receipt_municipality_id),
      'signers',jsonb_build_array(jsonb_build_object('name',coalesce(s->>'signerName',s->>'actorName'),
      'title',coalesce(s->>'signerTitle',s->>'unit','Servidor municipal'),'signed_at',s->>'signedAt')));
   END;
  END IF;
$b$;
BEGIN
 IF position('private.reurb_crf_signature_v221' in f)>0 THEN RETURN; END IF;
 IF length(f)-length(replace(f,anchor,''))<>length(anchor) THEN RAISE EXCEPTION 'V221 public lookup anchor'; END IF;
 EXECUTE replace(f,anchor,extra||anchor);
END $patch$;
NOTIFY pgrst,'reload schema';
