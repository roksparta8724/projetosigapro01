-- V217: password-reauthenticated electronic signature, with immutable server-rendered PDF.
-- Preserve the external PDF publication path and all existing authority/financial gates.
CREATE OR REPLACE FUNCTION private.license_signature_snapshot_v217(m uuid,rid uuid,signer uuid,expiry date,note text,epoch bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE r public.municipal_license_requests_v97%rowtype; p public.profiles%rowtype; title_value text; kind_title text;
BEGIN
 SELECT * INTO r FROM public.municipal_license_requests_v97 WHERE id=rid AND municipality_id=m;
 SELECT * INTO p FROM public.profiles WHERE id=signer AND municipality_id=m AND deleted_at IS NULL AND account_status='active';
 IF r.id IS NULL OR p.id IS NULL OR signer IS DISTINCT FROM public.current_profile_id() OR r.status<>'deferido' OR r.approved_by IS DISTINCT FROM signer OR r.authority_id IS DISTINCT FROM signer
 OR NOT private.license_urbanism_authority_v182(m,signer) OR private.license_actor_conflict_v212(m,r.id,r.author_id,r.reviewer_id,signer,r.applicant) OR r.protocol_number IS NULL OR r.verification_v99 IS NULL OR r.decision IS NULL OR r.fiscal_report IS NULL
 OR (r.tax_required AND coalesce(r.fee_review_v100->>'status','') NOT IN('documented_payment','exempt'))
 OR expiry IS NULL OR expiry<(now() AT TIME ZONE 'America/Sao_Paulo')::date OR (r.end_date IS NOT NULL AND expiry>r.end_date)
 OR length(btrim(coalesce(note,''))) NOT BETWEEN 5 AND 5000 OR epoch IS NULL OR abs(extract(epoch FROM clock_timestamp())-epoch)>120
 OR EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 x WHERE x.municipality_id=m AND x.request_id=rid AND x.document_kind='licenca_assinada')
 THEN RAISE EXCEPTION 'Emissão direta indisponível: confira autoridade, decisão, incidência, vigência e PDF já vinculado.' USING ERRCODE='42501';END IF;
 title_value:=coalesce(public._municipal_urbanism_authority_title_v1(signer,m,'diretoria'),public._municipal_urbanism_authority_title_v1(signer,m,'secretaria'));
 IF nullif(btrim(title_value),'') IS NULL THEN RAISE EXCEPTION 'Cargo da autoridade de Urbanismo não confirmado.' USING ERRCODE='42501';END IF;
 SELECT title INTO kind_title FROM public.municipal_license_catalog_v97 WHERE id=r.kind;
 RETURN jsonb_build_object('version',1,'method','password_reauthenticated_sigapro','documentType','alvara_licenca','municipalityId',m,'municipalityName',(SELECT name FROM public.municipalities WHERE id=m),
 'caseId',r.id,'protocol',r.protocol_number,'verification',r.verification_v99,'kind',r.kind,'title',coalesce(nullif(r.options_v99->>'templateTitle',''),kind_title),
 'applicant',r.applicant,'activityTitle',r.title,'address',r.address,'activity',r.activity,'startDate',r.start_date,'endDate',r.end_date,'publicEstimate',r.public_estimate,
 'conditions',coalesce(nullif(r.options_v99->>'templateText',''),'Condições conforme decisão administrativa.'),'legalBasis',r.policy_source,'decision',r.decision,'validUntil',expiry,
 'feeBasis',CASE WHEN NOT r.tax_required THEN coalesce(private.fee_scope_basis_v216(m,'licencas',r.id,'licencas:taxa'),'Sem incidência conforme decisão registrada.') ELSE coalesce(r.fee_review_v100->>'note','Conferência financeira registrada.') END,
 'signerId',p.id,'signerName',p.full_name,'signerTitle',title_value,'signedAt',to_timestamp(epoch),'note',btrim(note));
END $f$;
REVOKE ALL ON FUNCTION private.license_signature_snapshot_v217(uuid,uuid,uuid,date,text,bigint) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION public.municipal_license_signature_v217(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE rid uuid:=(payload->>'id')::uuid; actor uuid:=public.current_profile_id(); epoch bigint; expiry date; note text; s jsonb; hash text; att uuid; pdfhash text; sz int; obj text; r public.municipal_license_requests_v97%rowtype; result jsonb; publication jsonb;
BEGIN
 IF actor IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true OR a IS NULL OR a NOT IN('prepare','publish') THEN RAISE EXCEPTION 'Acesso à assinatura não autorizado.' USING ERRCODE='42501';END IF;
 SELECT * INTO r FROM public.municipal_license_requests_v97 WHERE id=rid AND municipality_id=m FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'Expediente fora do escopo.' USING ERRCODE='42501';END IF;
 IF a='publish' AND (payload->'consent' IS DISTINCT FROM 'true'::jsonb OR public.current_auth_subject() IS NULL OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject() OR coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd') THEN RAISE EXCEPTION 'Reautenticação pessoal no servidor obrigatória.' USING ERRCODE='42501';END IF;
 IF r.status='emitido' AND r.issued_by=actor AND r.publication_v100#>>'{snapshot,method}'='password_reauthenticated_sigapro' THEN RETURN jsonb_build_object('request',to_jsonb(r),'existing',true);END IF;
 IF coalesce(payload->>'reauthEpoch','')!~'^[0-9]{10,11}$' THEN RAISE EXCEPTION 'Confirmação temporal inválida.' USING ERRCODE='42501';END IF;
 epoch:=(payload->>'reauthEpoch')::bigint;expiry:=(payload->>'validUntil')::date;note:=btrim(coalesce(payload->>'note',''));
 PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
 s:=private.license_signature_snapshot_v217(m,rid,actor,expiry,note,epoch);hash:=encode(sha256(convert_to(s::text,'UTF8')),'hex');
 IF a='prepare' THEN RETURN jsonb_build_object('snapshot',s,'snapshotHash',hash);END IF;
 IF payload->'snapshot' IS DISTINCT FROM s OR payload->>'snapshotHash' IS DISTINCT FROM hash THEN RAISE EXCEPTION 'Dados oficiais foram alterados. Confira a minuta novamente.' USING ERRCODE='42501';END IF;
 att:=(payload->>'attachmentId')::uuid;pdfhash:=payload->>'pdfHash';sz:=(payload->>'pdfBytes')::int;obj:=payload->>'objectKey';
 IF att IS NULL OR coalesce(pdfhash,'')!~'^[a-f0-9]{64}$' OR sz IS NULL OR sz NOT BETWEEN 6 AND 3000000 OR obj IS DISTINCT FROM 'municipalities/'||m::text||'/service-pdfs/'||rid::text||'/'||att::text||'.pdf' THEN RAISE EXCEPTION 'PDF institucional não confirmado.' USING ERRCODE='42501';END IF;
 -- Registration and official issuance are one database transaction. Any failure rolls back both.
 result:=public.municipal_license_v97(m,'register',jsonb_build_object('id',rid,'documentKind','licenca_assinada','filename','alvara-assinado-sigapro.pdf','sizeBytes',sz,'attachmentId',att,'objectKey',obj,'sha256',pdfhash,'serverSecret',payload->>'serverSecret'));
 IF result->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Registro do PDF não confirmado.';END IF;
 result:=public.municipal_license_v97(m,'issue',jsonb_build_object('id',rid,'documentHash',pdfhash,'note',note,'validUntil',expiry,'consent',true,'serverSecret',payload->>'serverSecret','reauthEpoch',epoch::text,'authSubject',payload->>'authSubject'));
 SELECT * INTO r FROM public.municipal_license_requests_v97 WHERE id=rid AND municipality_id=m FOR UPDATE;
 IF r.status<>'emitido' OR r.issued_by IS DISTINCT FROM actor OR r.publication_v100#>>'{snapshot,documentHash}' IS DISTINCT FROM pdfhash THEN RAISE EXCEPTION 'Emissão institucional não confirmada.';END IF;
 publication:=(r.publication_v100->'snapshot')||jsonb_build_object('method','password_reauthenticated_sigapro','electronicSignature',s,'signatureSnapshotHash',hash);
 UPDATE public.municipal_license_requests_v97 SET publication_v100=jsonb_build_object('snapshot',publication,'sha256',encode(sha256(convert_to(publication::text,'UTF8')),'hex')) WHERE id=rid AND municipality_id=m RETURNING * INTO r;
 INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(rid,m,actor,s->>'signerName','electronic_signature_v217','Assinatura eletrônica institucional por senha; PDF original arquivado e conferido. SHA-256 do registro: '||hash);
 RETURN jsonb_build_object('request',to_jsonb(r),'existing',false);
END $f$;
REVOKE ALL ON FUNCTION public.municipal_license_signature_v217(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.municipal_license_signature_v217(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
