-- Personal read receipts for authorized municipal records; never modifies the record itself.
BEGIN;
CREATE TABLE private.record_activity_reads_v127 (
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
 record_kind text NOT NULL CHECK(record_kind IN ('process','communication','fiscal')),
 record_id uuid NOT NULL,
 revision text NOT NULL CHECK(revision ~ '^[0-9a-f]{8,64}$'),
 viewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(municipality_id,profile_id,record_kind,record_id)
);
ALTER TABLE private.record_activity_reads_v127 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.record_activity_reads_v127 FROM PUBLIC,authenticated,anonymous;
CREATE FUNCTION public.record_activity_reads_v127(m uuid,a text,k text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $rpc$
DECLARE p public.profiles%rowtype; rid uuid; rev text; allowed boolean:=false;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true OR p.role NOT IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') OR k NOT IN ('process','communication','fiscal') OR k IS NULL THEN RAISE EXCEPTION 'Consulta individual não autorizada.' USING ERRCODE='42501'; END IF;
 IF a='list' THEN
  IF jsonb_typeof(payload->'ids') IS DISTINCT FROM 'array' OR jsonb_array_length(payload->'ids')>500 THEN RAISE EXCEPTION 'Lista inválida.'; END IF;
  RETURN jsonb_build_object('reads',(SELECT coalesce(jsonb_object_agg(x.record_id::text,x.revision),'{}'::jsonb) FROM private.record_activity_reads_v127 x WHERE x.municipality_id=m AND x.profile_id=p.id AND x.record_kind=k AND x.record_id IN(SELECT value::uuid FROM jsonb_array_elements_text(payload->'ids'))));
 ELSIF a='mark' THEN
  rid:=(payload->>'id')::uuid; rev:=payload->>'revision';
  IF rid IS NULL OR rev IS NULL OR rev !~ '^[0-9a-f]{8,64}$' THEN RAISE EXCEPTION 'Revisão inválida.'; END IF;
  IF k='process' THEN
   SELECT EXISTS(SELECT 1 FROM public.processes x WHERE x.id=rid AND coalesce(x.municipality_id,x.tenant_id)=m AND public.has_process_access(x.id)) INTO allowed;
  ELSIF k='communication' THEN
   SELECT EXISTS(SELECT 1 FROM public.municipal_ti_documents d WHERE d.id=rid AND d.municipality_id=m AND (d.author_id=p.id OR (d.recipient_id=p.id AND d.status<>'draft') OR d.requested_signer_id=p.id OR (d.status<>'draft' AND private.communication_forwarded_to_v36(m,d.id,p.id))) AND (d.process_id IS NULL OR public.has_process_access(d.process_id))) INTO allowed;
  ELSIF k='fiscal' THEN
   SELECT EXISTS(SELECT 1 FROM private.citizen_fiscal_cases_v46 c JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=m AND d.is_active AND upper(d.code)='FISC' WHERE c.id=rid AND c.municipality_id=m AND c.unit_id=d.id AND p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor')) INTO allowed;
  END IF;
  IF NOT allowed THEN RAISE EXCEPTION 'Registro fora do escopo autorizado.' USING ERRCODE='42501'; END IF;
  INSERT INTO private.record_activity_reads_v127(municipality_id,profile_id,record_kind,record_id,revision) VALUES(m,p.id,k,rid,rev)
  ON CONFLICT(municipality_id,profile_id,record_kind,record_id) DO UPDATE SET revision=excluded.revision,viewed_at=clock_timestamp() WHERE record_activity_reads_v127.revision IS DISTINCT FROM excluded.revision;
  RETURN jsonb_build_object('ok',true);
 END IF;
 RAISE EXCEPTION 'Operação inválida.';
END $rpc$;
REVOKE ALL ON FUNCTION public.record_activity_reads_v127(uuid,text,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.record_activity_reads_v127(uuid,text,text,jsonb) TO authenticated;
-- Only called inside the existing authorized communication list and detail.
CREATE FUNCTION private.communication_activity_revision_v127(m uuid,rid uuid) RETURNS text LANGUAGE sql STABLE SET search_path TO pg_catalog,public,private AS $revision$
 SELECT md5(jsonb_build_array(d.id,d.status,d.signed_at,d.signature_sha256,d.requested_signer_id,d.signature_requested_at,d.delivery_reference,
 (SELECT jsonb_build_array(count(*),max(h.created_at)) FROM public.municipal_ti_history h WHERE h.municipality_id=m AND h.folder='comunicacoes' AND h.record_id=d.id::text AND h.action NOT IN ('doc_mark_viewed','doc_marker_set')),
 (SELECT jsonb_build_array(count(*),max(x.created_at)) FROM public.municipal_communication_replies x WHERE x.municipality_id=m AND x.document_id=d.id),
 (SELECT jsonb_build_array(count(*),max(x.created_at),max(x.removed_at)) FROM public.municipal_communication_attachments x WHERE x.municipality_id=m AND x.document_id=d.id),
 (SELECT jsonb_build_array(count(*),max(x.created_at),max(x.received_at)) FROM private.municipal_communication_forwards_v36 x WHERE x.municipality_id=m AND x.document_id=d.id))::text)
 FROM public.municipal_ti_documents d WHERE d.id=rid AND d.municipality_id=m;
$revision$;
REVOKE ALL ON FUNCTION private.communication_activity_revision_v127(uuid,uuid) FROM PUBLIC,authenticated,anonymous;
DO $patch$
DECLARE def text;
BEGIN
 SELECT pg_get_functiondef('public.municipal_ti_workspace_v1(uuid,text,jsonb)'::regprocedure) INTO def;
 IF position('SELECT to_jsonb(piece_row) FROM filtered piece_row' in def)=0 OR position('jsonb_agg(to_jsonb(s) ORDER BY s.expediente_sequence,s.id)' in def)=0 OR position('IF a=''doc_detail'' THEN RETURN jsonb_build_object(''document'',to_jsonb(d)||jsonb_build_object(' in def)=0 THEN RAISE EXCEPTION 'V127: contrato de comunicação divergente'; END IF;
 def:=replace(def,'SELECT to_jsonb(piece_row) FROM filtered piece_row','SELECT to_jsonb(piece_row)||jsonb_build_object(''activity_revision'',private.communication_activity_revision_v127(m,piece_row.id)) FROM filtered piece_row');
 def:=replace(def,'jsonb_agg(to_jsonb(s) ORDER BY s.expediente_sequence,s.id)','jsonb_agg(to_jsonb(s)||jsonb_build_object(''activity_revision'',private.communication_activity_revision_v127(m,s.id)) ORDER BY s.expediente_sequence,s.id)');
 def:=replace(def,'IF a=''doc_detail'' THEN RETURN jsonb_build_object(''document'',to_jsonb(d)||jsonb_build_object(','IF a=''doc_detail'' THEN RETURN jsonb_build_object(''document'',to_jsonb(d)||jsonb_build_object(''activity_revision'',private.communication_activity_revision_v127(m,d.id),');
 EXECUTE def;
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;
