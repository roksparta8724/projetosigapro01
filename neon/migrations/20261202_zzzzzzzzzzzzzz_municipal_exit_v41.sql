-- V41: municipal data portability and contract exit control. No automatic purging.
CREATE TABLE IF NOT EXISTS private.municipal_exit_cases_v41 (
 municipality_id uuid PRIMARY KEY REFERENCES public.municipalities(id) ON DELETE RESTRICT,
 state text NOT NULL DEFAULT 'requested' CHECK(state IN ('requested','exported','received','authorized')),
 requested_by uuid NOT NULL, requested_at timestamptz NOT NULL DEFAULT now(),
 export_id uuid, export_sha256 text, exported_at timestamptz,
 received_by uuid, received_at timestamptz,
 authorized_by uuid, authorized_at timestamptz, legal_reference text
);
ALTER TABLE private.municipal_exit_cases_v41 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.municipal_exit_cases_v41 FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE FUNCTION public.municipal_exit_v41(m uuid,a text,p jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=off AS $f$
DECLARE actor uuid:=public.current_profile_id(); role_code text:=public.current_role_code(); master boolean; municipality_admin boolean;
 city public.municipalities%ROWTYPE; c private.municipal_exit_cases_v41%ROWTYPE; closed boolean; tab text; data jsonb; snapshot jsonb:='{}'; ids uuid[]; gids uuid[]; sids uuid[]; pid uuid[]; hash text; eid uuid;
BEGIN
 master:=coalesce(role_code IN ('master_admin','admin_master'),false);
 municipality_admin:=coalesce(role_code='prefeitura_admin',false) AND EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND municipality_id=m AND deleted_at IS NULL AND account_status='active');
 IF actor IS NULL OR NOT (master OR municipality_admin) THEN RAISE EXCEPTION 'Acesso restrito à administração responsável.' USING ERRCODE='42501'; END IF;
 SELECT * INTO city FROM public.municipalities WHERE id=m;
 IF city.id IS NULL OR lower(coalesce(city.subdomain,'')) IN ('','sigapro-plataforma') THEN RAISE EXCEPTION 'Município inválido.'; END IF;
 SELECT EXISTS(SELECT 1 FROM public.client_plan_assignments WHERE municipality_id=m AND contract_status='encerrado') AND NOT EXISTS(SELECT 1 FROM public.client_plan_assignments WHERE municipality_id=m AND contract_status IN ('ativo','trial','upgrade','downgrade')) INTO closed;
 IF a NOT IN ('status','request','export','receipt','authorize') THEN RAISE EXCEPTION 'Ação inválida.'; END IF;
 IF a<>'status' THEN PERFORM pg_advisory_xact_lock(hashtextextended('exit:'||m::text,0)); END IF;
 SELECT * INTO c FROM private.municipal_exit_cases_v41 WHERE municipality_id=m;
 IF a='request' THEN
  IF NOT municipality_admin THEN RAISE EXCEPTION 'Solicitação exclusiva da Prefeitura.' USING ERRCODE='42501'; END IF;
  INSERT INTO private.municipal_exit_cases_v41(municipality_id,requested_by) VALUES(m,actor) ON CONFLICT DO NOTHING;
 ELSIF a='export' THEN
  IF NOT municipality_admin THEN RAISE EXCEPTION 'Exportação exclusiva da Prefeitura.' USING ERRCODE='42501'; END IF;
  IF c.municipality_id IS NULL OR c.state='authorized' THEN RAISE EXCEPTION 'Solicite a portabilidade antes de exportar.'; END IF;
  IF EXISTS(SELECT 1 FROM public.processes WHERE (tenant_id=m OR municipality_id=m) AND (tenant_id IS DISTINCT FROM m OR municipality_id IS DISTINCT FROM m)) THEN RAISE EXCEPTION 'Escopo de processo divergente.'; END IF;
  SELECT coalesce(array_agg(id),ARRAY[]::uuid[]) INTO ids FROM public.processes WHERE tenant_id=m AND municipality_id=m;
  SELECT coalesce(array_agg(id),ARRAY[]::uuid[]) INTO gids FROM public.payment_guides WHERE process_id=ANY(ids) AND municipality_id=m;
  SELECT coalesce(array_agg(id),ARRAY[]::uuid[]) INTO sids FROM public.signature_blocks WHERE process_id=ANY(ids) AND municipality_id=m;
  SELECT coalesce(array_agg(id),ARRAY[]::uuid[]) INTO pid FROM public.profiles WHERE municipality_id=m;
  snapshot:=jsonb_build_object('municipality',to_jsonb(city),'processes',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.processes t WHERE id=ANY(ids)));
  -- Explicit inventory; exclude credentials, authentication, provider secrets and internal platform configuration.
  FOREACH tab IN ARRAY ARRAY['departments','checklist_templates','document_templates','properties','municipal_authority_designations','municipal_staff_assignments','municipal_staff_identity_primary','municipal_predial_document_policy','municipal_predial_policy_history','municipal_service_events','municipal_service_pdfs','municipal_service_requests','municipal_ti_documents','municipal_ti_history','municipal_communication_attachments','municipal_communication_replies','municipal_registry_audit','municipal_permit_signature_policy','urban_legislation_documents_v1','urban_legislation_events_v1','urban_legal_evidence_catalog','urban_legal_evidence_scopes','urban_regulation_versions','urban_quadro_ii_draft_entries_v1','urban_quadro_ii_source_evidence_v1','zoning_rules','urban_zoning_map_versions_v1','urban_zoning_parcel_geometries_v1','urban_zoning_zone_geometries_v1'] LOOP
   EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]'') FROM public.%I t WHERE municipality_id=$1',tab) INTO data USING m;
   snapshot:=snapshot||jsonb_build_object(tab,data);
  END LOOP;
  FOREACH tab IN ARRAY ARRAY['calculation_snapshots','interdepartmental_dispatches','process_analysis_sheets','process_artifact_withdrawal_events','process_artifact_withdrawals','process_audit_entries','process_construction_permits','process_documents','process_habite_se_inspection_photos','process_habite_se_inspections','process_habite_se_permits','process_markers','process_messages','process_movements','process_parties','process_party_private_data','process_reopen_history','process_requirements','process_signature_requests','process_unit_completions','process_urban_precheck_runs','profile_process_archives'] LOOP
   EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) - ''preview_url'' ORDER BY to_jsonb(t)::text),''[]'') FROM public.%I t WHERE process_id=ANY($1)',tab) INTO data USING ids;
   snapshot:=snapshot||jsonb_build_object(tab,data);
  END LOOP;
  snapshot:=snapshot||jsonb_build_object('payment_guides',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.payment_guides t WHERE id=ANY(gids)),'signature_blocks',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.signature_blocks t WHERE id=ANY(sids)),'signatures',(SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]') FROM public.signatures t WHERE signature_block_id=ANY(sids) AND municipality_id=m),'profiles',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'full_name',full_name,'email',email,'role',role,'department_id',department_id) ORDER BY id),'[]') FROM public.profiles WHERE id=ANY(pid)));
  FOREACH tab IN ARRAY ARRAY['owner_professional_messages','project_owner_links','project_owner_requests','imoveis','project_documents','project_payments'] LOOP
   EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) - ''preview_url'' ORDER BY to_jsonb(t)::text),''[]'') FROM public.%I t WHERE project_id=ANY($1)',tab) INTO data USING ids;
   snapshot:=snapshot||jsonb_build_object(tab,data);
  END LOOP;
  FOREACH tab IN ARRAY ARRAY['municipal_communication_forwards_v36','municipal_communication_unit_archive_v39'] LOOP
   EXECUTE format('SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),''[]'') FROM private.%I t WHERE municipality_id=$1',tab) INTO data USING m;
   snapshot:=snapshot||jsonb_build_object(tab,data);
  END LOOP;
  eid:=gen_random_uuid();
  snapshot:=jsonb_build_object('format','SIGAPRO-portability-v41','export_id',eid,'municipality_id',m,'generated_at',clock_timestamp(),'scope','logical_records_only','external_file_bytes_included',false,'records',snapshot);
  IF octet_length(snapshot::text)>5000000 THEN RAISE EXCEPTION 'Exportação excede o limite seguro desta versão. Necessita processamento em lotes.'; END IF;
  hash:=encode(extensions.digest(snapshot::text,'sha256'),'hex');
  UPDATE private.municipal_exit_cases_v41 SET state='exported',export_id=eid,export_sha256=hash,exported_at=now(),received_by=NULL,received_at=NULL,authorized_by=NULL,authorized_at=NULL,legal_reference=NULL WHERE municipality_id=m;
  RETURN jsonb_build_object('municipality_id',m,'export_id',eid,'sha256',hash,'payload',snapshot::text,'external_files_included',false);
 ELSIF a='receipt' THEN
  IF NOT municipality_admin OR c.state<>'exported' OR c.export_id::text IS DISTINCT FROM p->>'export_id' OR c.export_sha256 IS DISTINCT FROM p->>'sha256' THEN RAISE EXCEPTION 'Confirmação de recebimento inválida.'; END IF;
  UPDATE private.municipal_exit_cases_v41 SET state='received',received_by=actor,received_at=now() WHERE municipality_id=m;
 ELSIF a='authorize' THEN
  IF NOT master OR NOT closed OR c.state<>'received' OR length(btrim(coalesce(p->>'legal_reference',''))) NOT BETWEEN 8 AND 500 OR p->>'confirmation' IS DISTINCT FROM 'AUTORIZAR '||city.subdomain THEN RAISE EXCEPTION 'Exige contrato encerrado, recibo municipal e autorização formal do Master.'; END IF;
  UPDATE private.municipal_exit_cases_v41 SET state='authorized',authorized_by=actor,authorized_at=now(),legal_reference=btrim(p->>'legal_reference') WHERE municipality_id=m;
 END IF;
 SELECT * INTO c FROM private.municipal_exit_cases_v41 WHERE municipality_id=m;
 RETURN jsonb_build_object('municipality_id',m,'name',city.name,'subdomain',city.subdomain,'contract_closed',closed,'state',coalesce(c.state,'not_started'),'export_id',c.export_id,'sha256',c.export_sha256,'exported_at',c.exported_at,'received_at',c.received_at,'authorized_at',c.authorized_at,'purge_enabled',false,'external_files_included',false);
END $f$;
REVOKE ALL ON FUNCTION public.municipal_exit_v41(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_exit_v41(uuid,text,jsonb) TO authenticated;
