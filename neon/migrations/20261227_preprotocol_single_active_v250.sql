-- V250: one active application for the same project, with a stable browser identity.
-- Property and applicant identifiers distinguish different projects of the same professional.
CREATE OR REPLACE FUNCTION public.external_preprotocol_project_identity_v1(p jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $identity$
 SELECT CASE WHEN
    nullif(btrim(p->>'title'),'') IS NOT NULL AND nullif(btrim(p->>'type'),'') IS NOT NULL
    AND nullif(btrim(p->>'address'),'') IS NOT NULL
    AND length(regexp_replace(coalesce(p->>'ownerDocument',''),'[^0-9]','','g')) IN (11,14)
 THEN (
    SELECT jsonb_object_agg(k, CASE WHEN k='ownerDocument' THEN regexp_replace(v,'[^0-9]','','g')
      ELSE lower(regexp_replace(btrim(v),'[[:space:]]+',' ','g')) END)
    FROM (VALUES
        ('title',coalesce(p->>'title','')), ('type',coalesce(p->>'type','')),
        ('address',coalesce(p->>'address','')), ('ownerDocument',coalesce(p->>'ownerDocument','')),
        ('iptu',coalesce(p->>'iptu','')), ('registration',coalesce(p->>'registration','')),
        ('lot',coalesce(p->>'lot','')), ('block',coalesce(p->>'block','')),
        ('sourceApproval',coalesce(p#>>'{draftForm,processoAprovacao}','')),
        ('sourcePermit',coalesce(p#>>'{draftForm,numeroAlvara}','')),
        ('occupancyMode',CASE WHEN lower(coalesce(p->>'type','')) LIKE '%habite%' THEN coalesce(p#>>'{draftForm,modalidadeHabiteSe}','integral') ELSE '' END)
    ) AS fields(k,v)
 ) ELSE NULL END
$identity$;
REVOKE ALL ON FUNCTION public.external_preprotocol_project_identity_v1(jsonb) FROM PUBLIC;

-- V249: a protocol, its initial guide and verified attachments are one transaction.
-- Keep the general append_process_documents financial/stage guard unchanged.
CREATE OR REPLACE FUNCTION public.create_external_process_v4(
 _tenant_id uuid,_payload jsonb,_protocol_prefix text DEFAULT 'PM',_requested_protocol_number text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off'
AS $function$
DECLARE
 _profile uuid:=public.current_profile_id();
 _role text:=coalesce(public.current_role_code(),'');
 _legacy uuid:=public.current_legacy_user_id();
 _draft text:=nullif(btrim(_payload->>'clientDraftNumber'),'');
 _request text:=nullif(btrim(_requested_protocol_number),'');
 _process public.processes%rowtype;
 _guide public.payment_guides%rowtype;
 _old public.process_documents%rowtype;
 _doc jsonb;
 _paths text[];
 _path text;
 _hash text;
 _size bigint;
 _label text;
 _name text;
 _result jsonb:='{}'::jsonb;
 _existing boolean:=false;
 _dupe record;
 _confirmed integer:=0;
 _retired integer:=0;
BEGIN
 IF _profile IS NULL OR NOT public.has_tenant_access(_tenant_id) OR
    NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=_profile AND p.municipality_id=_tenant_id AND p.account_status='active' AND p.deleted_at IS NULL) OR
    _role IN ('prefeitura_admin','admin_prefeitura','admin_municipality','master_admin','master_ops','admin_master')
 THEN RAISE EXCEPTION 'Perfil sem autorização para abrir protocolo neste município'; END IF;
 IF _draft IS NOT NULL AND (length(_draft)>100 OR _draft !~ '^[A-Za-z0-9_-]+$')
 THEN RAISE EXCEPTION 'Identificador do rascunho inválido'; END IF;
 IF jsonb_typeof(_payload->'documents') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Lista de documentos inválida'; END IF;
 -- Validate all incoming attachment metadata before creating anything.
 FOR _doc IN SELECT value FROM jsonb_array_elements(_payload->'documents') LOOP
   _path:=nullif(btrim(_doc->>'filePath'),''); _hash:=lower(nullif(btrim(_doc->>'fileHash'),''));
   _size:=coalesce(nullif(_doc->>'fileSizeBytes','')::bigint,0);
   _label:=coalesce(nullif(btrim(_doc->>'label'),''),nullif(btrim(_doc->>'fileName'),''));
   _name:=nullif(btrim(_doc->>'fileName'),'');
   IF _path IS NULL OR _path !~ ('^municipalities/'||_tenant_id::text||'/(protocols|habite-se)/'||_profile::text||'/[0-9a-f-]{36}-[A-Za-z0-9._-]{1,180}$') OR
      _path LIKE '%..%' OR _name IS NULL OR length(_name)>180 OR _label IS NULL OR length(_label)>160 OR
      _hash IS NULL OR _hash !~ '^[a-f0-9]{64}$' OR _size<=0 OR _size>2147483648 OR
      coalesce(_doc->>'source','profissional')<>'profissional' OR coalesce(_doc->>'reviewStatus','pendente')<>'pendente' OR
      coalesce(_doc->'annotations','[]'::jsonb)<>'[]'::jsonb
   THEN RAISE EXCEPTION 'Documento "%" não teve a integridade confirmada no armazenamento. Abra novamente o rascunho para conferir o arquivo preservado.',coalesce(_label,'Anexo'); END IF;
 END LOOP;
 SELECT coalesce(array_agg(DISTINCT value->>'filePath' ORDER BY value->>'filePath'),'{}'::text[]) INTO _paths FROM jsonb_array_elements(_payload->'documents');
 IF cardinality(_paths)<>jsonb_array_length(_payload->'documents') THEN RAISE EXCEPTION 'Existe um arquivo repetido na lista de anexos'; END IF;
 -- Serialize attempts from the same authenticated municipal profile, including parallel tabs.
 PERFORM pg_advisory_xact_lock(hashtextextended('sigapro:preprotocol:'||_tenant_id::text||':'||_profile::text,0));
 IF _request IS NOT NULL THEN
   SELECT * INTO _process FROM public.processes p WHERE p.tenant_id=_tenant_id AND
    (p.pre_protocol_number=_request OR p.protocol_number=_request) LIMIT 1 FOR UPDATE;
   IF _process.id IS NULL THEN RAISE EXCEPTION 'Pré-protocolo informado não encontrado; reabra o rascunho correto'; END IF;
 ELSIF _draft IS NOT NULL THEN
   SELECT * INTO _process FROM public.processes p WHERE p.tenant_id=_tenant_id AND p.created_by_profile_id=_profile
     AND p.archived_at IS NULL AND p.status<>'arquivado' AND p.preprotocol_payload->>'clientDraftNumber'=_draft
     ORDER BY p.created_at,p.id LIMIT 1 FOR UPDATE;
 END IF;
 -- Recover V248 retries created before browser draft identity was stored: only
 -- the same exact set of immutable R2 keys, same creator/municipality and service.
 IF _process.id IS NULL AND _request IS NULL AND cardinality(_paths)>0 THEN
   SELECT * INTO _process FROM public.processes p WHERE p.tenant_id=_tenant_id AND p.created_by_profile_id=_profile
    AND p.process_type=coalesce(nullif(_payload->>'type',''),'licenciamento')
    AND nullif(p.preprotocol_payload->>'clientDraftNumber','') IS NULL
    AND p.pre_protocol_number IS NOT NULL AND p.archived_at IS NULL AND p.status<>'arquivado'
    AND (SELECT coalesce(array_agg(DISTINCT d.file_path ORDER BY d.file_path),'{}'::text[]) FROM public.process_documents d WHERE d.process_id=p.id AND d.is_valid AND d.source='profissional')=_paths
    ORDER BY (p.officialized_at IS NOT NULL) DESC,
       (EXISTS(SELECT 1 FROM public.payment_guides g WHERE g.process_id=p.id AND g.guide_kind='protocolo' AND (g.paid OR g.bank_payment_id IS NOT NULL OR g.provider_charge_saved_at IS NOT NULL OR g.original_pdf_key IS NOT NULL OR g.bank_reference IS NOT NULL OR g.pix_code IS NOT NULL OR g.barcode IS NOT NULL OR g.digitable_line IS NOT NULL OR g.document_snapshot IS NOT NULL))) DESC,
       p.created_at,p.id LIMIT 1 FOR UPDATE;
 END IF;
 -- A different browser draft (or upload set) must not silently create or
 -- overwrite the same active application. Return the existing reference as a
 -- structured result so the client can offer the correct resume/payment action.
 IF _process.id IS NULL AND _request IS NULL THEN
   SELECT * INTO _process FROM public.processes p
   WHERE p.tenant_id=_tenant_id AND p.created_by_profile_id=_profile
     AND p.archived_at IS NULL AND p.status NOT IN ('arquivado','deferido','indeferido')
     AND p.process_type=coalesce(nullif(_payload->>'type',''),'licenciamento')
     AND (
       public.external_preprotocol_project_identity_v1(p.preprotocol_payload)=public.external_preprotocol_project_identity_v1(_payload)
       OR (cardinality(_paths)>0 AND
          (SELECT coalesce(array_agg(DISTINCT d.file_path ORDER BY d.file_path),'{}'::text[])
           FROM public.process_documents d WHERE d.process_id=p.id AND d.is_valid AND d.source='profissional')=_paths)
     )
   ORDER BY (p.officialized_at IS NOT NULL) DESC,p.created_at,p.id LIMIT 1 FOR UPDATE;
   IF _process.id IS NOT NULL THEN
     RETURN jsonb_build_object('duplicate_in_progress',true,'existing',true,
       'process_id',_process.id,'protocol_number',_process.protocol_number,
       'pre_protocol_number',_process.pre_protocol_number,'is_official',_process.officialized_at IS NOT NULL,
       'draft_updated',false,'documents_confirmed',0);
   END IF;
 END IF;
 IF _process.id IS NOT NULL THEN
   _existing:=true;
   IF _process.created_by_profile_id IS DISTINCT FROM _profile OR NOT public.has_process_access(_process.id)
      OR _process.officialized_at IS NOT NULL OR _process.status NOT IN ('pagamento_pendente','rascunho')
   THEN RAISE EXCEPTION 'Pré-protocolo não está editável por este profissional; consulte Meus Processos'; END IF;
   SELECT * INTO _guide FROM public.payment_guides g WHERE g.process_id=_process.id AND g.guide_kind='protocolo' ORDER BY g.created_at LIMIT 1 FOR UPDATE;
   IF _guide.id IS NULL OR _guide.paid IS DISTINCT FROM false OR lower(coalesce(_guide.status,'')) NOT IN ('pendente','pending','aguardando_pagamento')
   THEN RAISE EXCEPTION 'Guia inicial não está pendente; consulte os pagamentos antes de continuar'; END IF;
   IF _process.process_type IS DISTINCT FROM coalesce(nullif(_payload->>'type',''),'licenciamento')
   THEN RAISE EXCEPTION 'A guia original está vinculada a outro serviço; consulte o pré-protocolo existente'; END IF;
   -- Do not let the historical draft updater delete or re-create document rows.
   PERFORM public.update_external_preprotocol_draft_v1(_process.id,_payload-'documents');
 ELSE
   _result:=public.create_external_process_v3(_tenant_id,jsonb_set(_payload,'{documents}','[]'::jsonb,true),_protocol_prefix,NULL);
   SELECT * INTO _process FROM public.processes WHERE id=(_result->>'process_id')::uuid FOR UPDATE;
   SELECT * INTO _guide FROM public.payment_guides g WHERE g.process_id=_process.id AND g.guide_kind='protocolo' ORDER BY g.created_at LIMIT 1 FOR UPDATE;
   IF _process.id IS NULL OR _guide.id IS NULL OR _process.officialized_at IS NOT NULL OR _process.status<>'pagamento_pendente'
   THEN RAISE EXCEPTION 'Criação do pré-protocolo não confirmada; nenhuma guia adicional foi emitida'; END IF;
 END IF;
 -- Existing true hashes are immutable. Only the historical filename-digest
 -- placeholder in an unreviewed draft can be repaired with the actual R2 hash.
 FOR _doc IN SELECT value FROM jsonb_array_elements(_payload->'documents') LOOP
   _path:=_doc->>'filePath'; _hash:=lower(_doc->>'fileHash'); _size:=(_doc->>'fileSizeBytes')::bigint;
   _name:=btrim(_doc->>'fileName'); _label:=coalesce(nullif(btrim(_doc->>'label'),''),_name);
   SELECT * INTO _old FROM public.process_documents d WHERE d.process_id=_process.id AND d.file_path=_path ORDER BY d.created_at LIMIT 1 FOR UPDATE;
   IF _old.id IS NULL THEN
     INSERT INTO public.process_documents(tenant_id,municipality_id,process_id,uploaded_by,uploaded_by_profile_id,
       title,file_path,file_hash,version,source,is_required,is_valid,file_name,mime_type,size_label,file_size_bytes,review_status,annotations)
     VALUES(_tenant_id,_tenant_id,_process.id,_legacy,_profile,_label,_path,_hash,1,'profissional',
       coalesce((_doc->>'required')::boolean,true),true,_name,_doc->>'mimeType',_doc->>'sizeLabel',_size,'pendente','[]'::jsonb);
   ELSE
     IF _old.uploaded_by_profile_id IS DISTINCT FROM _profile OR _old.source<>'profissional' OR
        coalesce(_old.review_status,'pendente')<>'pendente' OR
        ((_old.file_hash IS DISTINCT FROM _hash OR _old.file_size_bytes IS DISTINCT FROM _size) AND
          NOT (_old.file_hash=encode(extensions.digest(coalesce(_old.file_name,''),'sha256'),'hex') AND
                (_old.file_size_bytes IS NULL OR _old.file_size_bytes=_size)))
     THEN RAISE EXCEPTION 'Identidade do documento "%" diverge do arquivo preservado',_label; END IF;
     UPDATE public.process_documents SET title=_label,file_name=_name,file_hash=_hash,file_size_bytes=_size,
        mime_type=_doc->>'mimeType',size_label=_doc->>'sizeLabel',is_required=coalesce((_doc->>'required')::boolean,true),
        is_valid=true,invalidated_at=NULL WHERE id=_old.id;
   END IF;
   _confirmed:=_confirmed+1;
 END LOOP;
 -- Replacement invalidates only the superseded pending records; files and audit
 -- history remain untouched, and other sources/reviewed records stay immutable.
 UPDATE public.process_documents d SET is_valid=false,invalidated_at=now()
 WHERE d.process_id=_process.id AND d.uploaded_by_profile_id=_profile AND d.source='profissional' AND d.is_valid
  AND coalesce(d.review_status,'pendente')='pendente' AND NOT(d.file_path=ANY(_paths));
 UPDATE public.processes SET preprotocol_payload=coalesce(preprotocol_payload,'{}'::jsonb)||CASE WHEN _draft IS NULL THEN _payload-'clientDraftNumber' ELSE _payload END
 WHERE id=_process.id;
 -- Retire only provably duplicated legacy attempts, with the identical full
 -- set of R2 keys, no settled/provider/printed guide and no reviewed document.
 -- No row or object is deleted. The oldest/canonical payable guide is retained.
 IF _existing AND cardinality(_paths)>0 THEN
   FOR _dupe IN
     SELECT p.id,p.pre_protocol_number,g.id AS guide_id FROM public.processes p JOIN public.payment_guides g ON g.process_id=p.id
      WHERE p.id<>_process.id AND p.tenant_id=_tenant_id AND p.created_by_profile_id=_profile
       AND p.process_type=_process.process_type AND p.officialized_at IS NULL AND p.status='pagamento_pendente' AND p.archived_at IS NULL
       AND nullif(p.preprotocol_payload->>'clientDraftNumber','') IS NULL
       AND p.created_at BETWEEN _process.created_at-interval '1 hour' AND _process.created_at+interval '1 hour'
       AND g.guide_kind='protocolo' AND g.paid=false AND g.status='pendente'
       AND g.bank_payment_id IS NULL AND g.bank_reference IS NULL AND g.provider_charge_saved_at IS NULL
       AND g.pix_code IS NULL AND g.barcode IS NULL AND g.digitable_line IS NULL AND g.ticket_url IS NULL
       AND g.original_pdf_key IS NULL AND g.document_snapshot IS NULL AND g.bank_authenticated_at IS NULL
       AND g.bank_status IS NULL AND g.payment_provider IS NULL
       AND NOT EXISTS(SELECT 1 FROM public.municipal_collection_operations o WHERE o.guide_id=g.id)
       AND NOT EXISTS(SELECT 1 FROM public.protocol_fee_bank_receipts_v154 r WHERE r.municipality_id=_tenant_id AND r.guide_reference=g.guide_number)
       AND NOT EXISTS(SELECT 1 FROM public.payment_guides other WHERE other.process_id=p.id AND other.id<>g.id)
       AND NOT EXISTS(SELECT 1 FROM public.process_documents d WHERE d.process_id=p.id AND (d.source<>'profissional' OR coalesce(d.review_status,'pendente')<>'pendente'))
       AND (SELECT coalesce(array_agg(DISTINCT d.file_path ORDER BY d.file_path),'{}'::text[]) FROM public.process_documents d WHERE d.process_id=p.id AND d.is_valid)=_paths
      FOR UPDATE OF p,g
   LOOP
     UPDATE public.payment_guides SET status='cancelada' WHERE id=_dupe.guide_id;
     UPDATE public.processes SET status='arquivado',archived_at=now(),current_queue='Pré-protocolo duplicado',triage_notes='Tentativa duplicada sem cobrança externa; preservada para auditoria. Consulte '||_process.pre_protocol_number,preprotocol_payload=coalesce(preprotocol_payload,'{}'::jsonb)||jsonb_build_object('duplicateOfPreProtocol',_process.pre_protocol_number) WHERE id=_dupe.id;
     INSERT INTO public.process_audit_entries(tenant_id,municipality_id,process_id,actor_user_id,actor_profile_id,category,title,detail,visible_to_external)
       VALUES(_tenant_id,_tenant_id,_dupe.id,_legacy,_profile,'protocolo','Tentativa duplicada preservada','Guia pendente sem cobrança externa cancelada. Referência válida: '||_process.pre_protocol_number,true);
     _retired:=_retired+1;
   END LOOP;
 END IF;
 INSERT INTO public.process_audit_entries(tenant_id,municipality_id,process_id,actor_user_id,actor_profile_id,category,title,detail,visible_to_external)
 VALUES(_tenant_id,_tenant_id,_process.id,_legacy,_profile,'documento','Pré-protocolo e anexos confirmados',_confirmed||' documento(s) confirmados na mesma transação. Guia original preservada.',true);
 RETURN jsonb_build_object('process_id',_process.id,'protocol_number',_process.protocol_number,
   'pre_protocol_number',_process.pre_protocol_number,'guide_id',_guide.id,'guide_number',_guide.guide_number,
   'guide_created_at',_guide.created_at,'due_date',_guide.due_date,'amount',_guide.amount,'existing',_existing,
   'reconciled',_existing,'draft_updated',true,'documents_confirmed',_confirmed,'duplicates_retired',_retired,'is_official',false);
END;
$function$;

-- Old implementation functions are internal only; direct RPC calls would bypass the active-project guard.
REVOKE EXECUTE ON FUNCTION public.create_external_process_v2(uuid,jsonb,text,text) FROM PUBLIC, authenticated;
REVOKE EXECUTE ON FUNCTION public.create_external_process_v3(uuid,jsonb,text,text) FROM PUBLIC, authenticated;
NOTIFY pgrst,'reload schema';
