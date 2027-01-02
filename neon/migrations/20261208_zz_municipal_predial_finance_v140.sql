BEGIN;
CREATE TABLE IF NOT EXISTS public.municipal_predial_fee_policy_v140(
 municipality_id uuid PRIMARY KEY REFERENCES public.municipalities(id),tax_required boolean NOT NULL,amount_cents bigint,source text NOT NULL,updated_by uuid NOT NULL REFERENCES public.profiles(id),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK ((tax_required AND amount_cents BETWEEN 1 AND 10000000000 AND amount_cents IS NOT NULL) OR (NOT tax_required AND amount_cents IS NULL))
);
CREATE TABLE IF NOT EXISTS public.municipal_predial_fee_policy_history_v140(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,municipality_id uuid NOT NULL REFERENCES public.municipalities(id),actor_id uuid NOT NULL REFERENCES public.profiles(id),policy jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.municipal_predial_fee_policy_v140 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_predial_fee_policy_history_v140 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.municipal_predial_fee_policy_v140,public.municipal_predial_fee_policy_history_v140 FROM PUBLIC,authenticated,anonymous;
ALTER TABLE public.municipal_service_requests ADD COLUMN IF NOT EXISTS fee_snapshot_v140 jsonb,ADD COLUMN IF NOT EXISTS fee_guide_v140 jsonb,ADD COLUMN IF NOT EXISTS fee_review_v140 jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS predial_original_guide_reference_v140 ON public.municipal_service_requests(municipality_id,lower(fee_guide_v140->>'reference')) WHERE fee_guide_v140 IS NOT NULL;
DO $guard$
BEGIN
 IF md5(pg_get_functiondef('public.municipal_service_v1(uuid,text,jsonb)'::regprocedure)) <> '0c6c6e3abe7004f07cbdf2812e268a79' AND position('fee_snapshot_v140' in pg_get_functiondef('public.municipal_service_v1(uuid,text,jsonb)'::regprocedure))=0 THEN RAISE EXCEPTION 'Versão anterior divergente. Revisão manual necessária.';END IF;
END;
$guard$;
CREATE OR REPLACE FUNCTION public.municipal_service_v1(m uuid, a text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
DECLARE p public.profiles%rowtype; d public.municipal_service_requests%rowtype; prop public.properties%rowtype; dep text; dep_name text; mode text; rows jsonb; note text; next_status text; kind_value text; pid uuid; rid uuid; f public.municipal_service_pdfs%rowtype; sz int; nm text; search text; off int; can_edit boolean; external boolean; pr uuid; doc_kind text; required_docs text[]; missing_docs text[]; prefix text; official text; client_key uuid; policy_source text; item jsonb; inserted_count int:=0; existing_count int:=0; total_count bigint; wanted_kind text; fee_policy jsonb; fee_guide jsonb; fee_review jsonb; fee_cents bigint; fee_ref text; fee_due date; fee_method text; fee_att uuid; fee_proof uuid; fee_action text; 
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 SELECT upper(code),name INTO dep,dep_name FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 external:=p.role IN ('profissional_externo','property_owner','proprietario_consulta');
 mode:=CASE WHEN p.role='prefeitura_admin' THEN 'admin' WHEN external THEN 'externo' WHEN dep IN ('FIN','TRIB') AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor') THEN 'finance' WHEN dep='FISC' AND p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor') THEN 'fiscal' WHEN dep='IPTU' AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor','fiscal') THEN 'cadastro' WHEN dep IS NOT NULL AND dep NOT IN ('FISC','IPTU') AND p.role IN ('setor_intersetorial','prefeitura_supervisor') AND NOT coalesce(public.is_municipal_ti_department_v1(m,p.department_id),false) AND (dep='PROT' OR public.operational_area_from_label(dep_name)='protocolos') THEN 'protocolo' ELSE 'none' END;
 IF mode='none' THEN RAISE EXCEPTION 'Unidade não habilitada para este serviço.' USING ERRCODE='42501';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,CASE mode WHEN 'admin' THEN 'module:Configurações' WHEN 'fiscal' THEN 'module:Analise tecnica' WHEN 'finance' THEN 'module:Financeiro' WHEN 'cadastro' THEN 'module:Financeiro' WHEN 'externo' THEN 'module:Acesso externo' ELSE 'module:Protocolo digital' END,0);
 search:=left(btrim(coalesce(payload->>'search','')),100);off:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));
 SELECT coalesce(pol.required_kinds,ARRAY['identificacao','iptu','matricula','propriedade','cnd','projeto_habite']::text[]),coalesce(pol.source,'Modelo inicial: Manual de Campo Limpo Paulista, item 11, p. 19. Revisar conforme legislação local.') INTO required_docs,policy_source FROM (SELECT 1) seed LEFT JOIN public.municipal_predial_document_policy pol ON pol.municipality_id=m;
 SELECT jsonb_build_object('required',tax_required,'amountCents',amount_cents,'source',source) INTO fee_policy FROM public.municipal_predial_fee_policy_v140 WHERE municipality_id=m;
 IF a='set_predial_fee_policy' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Configuração restrita ao administrador municipal.' USING ERRCODE='42501';END IF;
  IF jsonb_typeof(payload->'required') IS DISTINCT FROM 'boolean' OR length(btrim(coalesce(payload->>'source',''))) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe a incidência e a base legal municipal.';END IF;
  fee_cents:=nullif(payload->>'amountCents','')::bigint;
  IF (payload->>'required')::boolean THEN
   IF fee_cents IS NULL OR fee_cents NOT BETWEEN 1 AND 10000000000 THEN RAISE EXCEPTION 'Informe um valor positivo em centavos.';END IF;
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);
   IF NOT EXISTS(SELECT 1 FROM public.profiles u JOIN public.departments z ON z.id=u.department_id AND z.municipality_id=m AND z.is_active WHERE u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND upper(z.code) IN ('FIN','TRIB') AND u.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'A cobrança requer unidade financeira autorizada.';END IF;
  ELSE fee_cents:=NULL;END IF;
  INSERT INTO public.municipal_predial_fee_policy_v140(municipality_id,tax_required,amount_cents,source,updated_by) VALUES(m,(payload->>'required')::boolean,fee_cents,btrim(payload->>'source'),p.id) ON CONFLICT(municipality_id) DO UPDATE SET tax_required=excluded.tax_required,amount_cents=excluded.amount_cents,source=excluded.source,updated_by=p.id,updated_at=clock_timestamp();
  INSERT INTO public.municipal_predial_fee_policy_history_v140(municipality_id,actor_id,policy) VALUES(m,p.id,jsonb_build_object('required',(payload->>'required')::boolean,'amountCents',fee_cents,'source',btrim(payload->>'source')));
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='set_predial_policy' THEN
 IF mode<>'admin' THEN RAISE EXCEPTION 'Configuração restrita ao administrador municipal.' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(payload->'requiredKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Selecione documentos exigidos.';END IF;
 SELECT array_agg(DISTINCT value ORDER BY value) INTO required_docs FROM jsonb_array_elements_text(payload->'requiredKinds');
 IF required_docs IS NULL OR NOT ('iptu'=ANY(required_docs)) OR NOT (required_docs <@ ARRAY['identificacao','iptu','matricula','propriedade','cnd','projeto_habite','procuracao','complementar']::text[]) OR length(btrim(coalesce(payload->>'source',''))) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe a fonte municipal e mantenha IPTU obrigatório.';END IF;
 INSERT INTO public.municipal_predial_document_policy(municipality_id,required_kinds,source,updated_by) VALUES(m,required_docs,btrim(payload->>'source'),p.id) ON CONFLICT(municipality_id) DO UPDATE SET required_kinds=excluded.required_kinds,source=excluded.source,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 INSERT INTO public.municipal_predial_policy_history(municipality_id,actor_id,required_kinds,source) VALUES(m,p.id,required_docs,btrim(payload->>'source'));
 RETURN jsonb_build_object('ok',true);END IF;
 IF a='context' THEN RETURN jsonb_build_object('mode',mode,'requiredKinds',required_docs,'policySource',policy_source,'predialFeePolicy',fee_policy,'fiscal',EXISTS(SELECT 1 FROM public.departments WHERE municipality_id=m AND upper(code)='FISC' AND is_active),'cadastro',EXISTS(SELECT 1 FROM public.departments WHERE municipality_id=m AND upper(code)='IPTU' AND is_active),'fiscalReady',private.municipal_service_unit_ready_v2(m,'FISC'),'cadastroReady',private.municipal_service_unit_ready_v2(m,'IPTU'),'protocoloReady',private.municipal_service_unit_ready_v2(m,'PROT'));END IF;
 IF a='list' THEN
 wanted_kind:=coalesce(payload->>'kind','');IF wanted_kind NOT IN ('','numeracao','vistoria') THEN RAISE EXCEPTION 'Tipo de serviço inválido.';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO rows FROM (SELECT r.id,r.kind,r.number,r.protocol_number,r.year,r.status,r.applicant,r.address,r.inscription,r.updated_at,r.intake_channel,r.fee_snapshot_v140,r.fee_guide_v140,r.fee_review_v140,CASE WHEN mode='fiscal' THEN private.fiscal_markers_read_v70(m,'service',r.id,p.id) ELSE NULL END AS fiscal_markers FROM public.municipal_service_requests r WHERE r.municipality_id=m AND (mode<>'fiscal' OR private.fiscal_archived_v74(m,'service',r.id,p.id)=coalesce((payload->>'archived')::boolean,false)) AND (wanted_kind='' OR r.kind=wanted_kind) AND (mode='admin' OR (mode='finance' AND r.kind='numeracao' AND r.status NOT IN ('rascunho','pendencia') AND r.fee_snapshot_v140->>'required'='true') OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode='fiscal' AND (r.status='fiscalizacao' OR (r.status<>'rascunho' AND r.fiscal_report IS NOT NULL))) OR (mode='cadastro' AND (r.status='cadastro' OR (r.status<>'rascunho' AND r.registry_report IS NOT NULL)))) AND (search='' OR position(lower(search) IN lower(concat_ws(' ',CASE WHEN r.number IS NOT NULL THEN 'SA-'||r.year::text||'/'||lpad(r.number::text,greatest(6,length(r.number::text)),'0') END,r.protocol_number,r.number,r.year,r.applicant,r.address,r.inscription)))>0) ORDER BY r.updated_at DESC,r.id LIMIT 30 OFFSET off) x;
 RETURN jsonb_build_object('rows',rows);END IF;
 IF a IN ('registry','registry_browse','registry_import','register_property') THEN
 IF mode NOT IN ('cadastro','admin') OR (a IN ('register_property','registry_import') AND mode<>'cadastro') THEN RAISE EXCEPTION 'Cadastro imobiliário restrito.' USING ERRCODE='42501';END IF;
 IF a='registry_browse' THEN
 SELECT count(*) INTO total_count FROM public.properties t WHERE t.municipality_id=m AND t.tenant_id=m AND (search='' OR position(lower(search) IN lower(concat_ws(' ',t.iptu_code,t.address,t.registry_code)))>0);
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO rows FROM (SELECT id,iptu_code,address,registry_code,lot,block FROM public.properties t WHERE t.municipality_id=m AND t.tenant_id=m AND (search='' OR position(lower(search) IN lower(concat_ws(' ',t.iptu_code,t.address,t.registry_code)))>0) ORDER BY iptu_code,id LIMIT 30 OFFSET off) x;
 RETURN jsonb_build_object('rows',rows,'total',total_count);END IF;
 IF a='registry_import' THEN
 note:=btrim(coalesce(payload->>'source',''));
 IF length(note) NOT BETWEEN 5 AND 500 OR jsonb_typeof(payload->'rows') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Informe a fonte oficial e o lote de inscrições.';END IF;
 IF jsonb_array_length(payload->'rows') NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Lote permitido: de 1 a 250 inscrições.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('property-registry:'||m::text,0));
 FOR item IN SELECT value FROM jsonb_array_elements(payload->'rows') LOOP
 nm:=btrim(coalesce(item->>'inscription',''));
 IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR length(nm) NOT BETWEEN 2 AND 100 OR length(btrim(coalesce(item->>'address',''))) NOT BETWEEN 5 AND 500 OR length(coalesce(item->>'registryCode',''))>100 OR length(coalesce(item->>'lot',''))>100 OR length(coalesce(item->>'block',''))>100 THEN RAISE EXCEPTION 'Lote contém inscrição ou endereço inválido.';END IF;
 IF EXISTS(SELECT 1 FROM public.properties t WHERE t.municipality_id=m AND lower(btrim(t.iptu_code))=lower(nm)) THEN existing_count:=existing_count+1;CONTINUE;END IF;
 INSERT INTO public.properties(tenant_id,municipality_id,iptu_code,address,registry_code,lot,block) VALUES(m,m,nm,btrim(item->>'address'),nullif(btrim(item->>'registryCode'),''),nullif(btrim(item->>'lot'),''),nullif(btrim(item->>'block'),'')) RETURNING * INTO prop;
 INSERT INTO public.municipal_registry_audit(municipality_id,property_id,actor_id,source) VALUES(m,prop.id,p.id,note);
 inserted_count:=inserted_count+1;
 END LOOP;
 RETURN jsonb_build_object('inserted',inserted_count,'existing',existing_count);END IF;
 IF a='registry' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO rows FROM (SELECT id,iptu_code,address,registry_code,lot,block FROM public.properties WHERE municipality_id=m AND tenant_id=m AND length(search)>=2 AND position(lower(search) IN lower(concat_ws(' ',iptu_code,address,registry_code)))>0 ORDER BY iptu_code,id LIMIT 30 OFFSET off) x;RETURN jsonb_build_object('rows',rows);END IF;
 note:=btrim(coalesce(payload->>'source',''));nm:=btrim(coalesce(payload->>'inscription',''));
 IF length(note)<5 OR length(nm) NOT BETWEEN 2 AND 100 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Informe inscrição, endereço e fonte cadastral conferida.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('property-registry:'||m::text,0));
 IF EXISTS(SELECT 1 FROM public.properties WHERE municipality_id=m AND lower(btrim(iptu_code))=lower(nm)) THEN RAISE EXCEPTION 'Inscrição já cadastrada. Consulte o registro existente.';END IF;
 INSERT INTO public.properties(tenant_id,municipality_id,iptu_code,address,registry_code,lot,block) VALUES(m,m,nm,btrim(payload->>'address'),nullif(btrim(payload->>'registryCode'),''),nullif(btrim(payload->>'lot'),''),nullif(btrim(payload->>'block'),'')) RETURNING * INTO prop;
 INSERT INTO public.municipal_registry_audit(municipality_id,property_id,actor_id,source) VALUES(m,prop.id,p.id,note);
 RETURN jsonb_build_object('property',to_jsonb(prop));END IF;
 IF a='create' THEN
 kind_value:=coalesce(payload->>'kind','');
 IF mode NOT IN ('protocolo','externo') OR kind_value NOT IN ('numeracao','vistoria') OR (kind_value='vistoria' AND mode<>'protocolo') THEN RAISE EXCEPTION 'Abertura não autorizada.' USING ERRCODE='42501';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN external THEN 'module:Acesso externo' ELSE 'module:Protocolo digital' END,0);
 IF length(btrim(coalesce(payload->>'applicant',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 OR length(coalesce(payload->>'inscription',''))>100 OR length(coalesce(payload->>'notes',''))>5000 THEN RAISE EXCEPTION 'Confira os dados do requerimento.';END IF;
 pr:=nullif(payload->>'processId','')::uuid;
 IF pr IS NOT NULL AND (mode<>'protocolo' OR kind_value<>'vistoria' OR NOT EXISTS(SELECT 1 FROM public.processes x WHERE x.id=pr AND x.municipality_id=m AND public.has_process_access(x.id))) THEN RAISE EXCEPTION 'Projeto fora do escopo.' USING ERRCODE='42501';END IF;
 client_key:=nullif(payload->>'clientRequestKey','')::uuid;
 IF client_key IS NOT NULL THEN
 PERFORM pg_advisory_xact_lock(hashtextextended('service-create:'||m::text||':'||p.id::text||':'||client_key::text,0));
 SELECT * INTO d FROM public.municipal_service_requests r WHERE r.municipality_id=m AND r.author_id=p.id AND r.client_request_key=client_key;
 IF d.id IS NOT NULL THEN
 IF d.kind IS DISTINCT FROM kind_value OR d.applicant IS DISTINCT FROM btrim(payload->>'applicant') OR d.address IS DISTINCT FROM btrim(payload->>'address') OR d.inscription IS DISTINCT FROM btrim(coalesce(payload->>'inscription','')) OR d.notes IS DISTINCT FROM btrim(coalesce(payload->>'notes','')) OR d.process_id IS DISTINCT FROM pr THEN RAISE EXCEPTION 'Requerimento já salvo com outros dados. Consulte a fila antes de criar outro pedido.';END IF;
 RETURN jsonb_build_object('request',to_jsonb(d),'replayed',true);END IF;
 END IF;
 INSERT INTO public.municipal_service_requests(municipality_id,author_id,kind,applicant,address,inscription,notes,process_id,client_request_key,intake_channel) VALUES(m,p.id,kind_value,btrim(payload->>'applicant'),btrim(payload->>'address'),btrim(coalesce(payload->>'inscription','')),btrim(coalesce(payload->>'notes','')),pr,client_key,CASE mode WHEN 'protocolo' THEN 'balcao' ELSE 'digital' END) RETURNING * INTO d;
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'rascunho',CASE mode WHEN 'protocolo' THEN 'Requerimento registrado em atendimento presencial pelo servidor da unidade.' ELSE 'Requerimento criado pelo acesso externo.' END);
 RETURN jsonb_build_object('request',to_jsonb(d));END IF;
 rid:=(payload->>'id')::uuid;
 SELECT * INTO d FROM public.municipal_service_requests r WHERE r.id=rid AND r.municipality_id=m AND (mode='admin' OR (mode='finance' AND r.kind='numeracao' AND r.status NOT IN ('rascunho','pendencia') AND r.fee_snapshot_v140->>'required'='true') OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode='fiscal' AND (r.status='fiscalizacao' OR (r.status<>'rascunho' AND r.fiscal_report IS NOT NULL))) OR (mode='cadastro' AND (r.status='cadastro' OR (r.status<>'rascunho' AND r.registry_report IS NOT NULL)))) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Requerimento fora do escopo.' USING ERRCODE='42501';END IF;
 IF d.required_documents_snapshot IS NOT NULL THEN required_docs:=d.required_documents_snapshot;policy_source:=d.document_policy_source_snapshot;END IF;
 can_edit:=d.status IN ('rascunho','pendencia') AND (d.author_id=p.id OR (mode='protocolo' AND d.status='pendencia')) AND mode IN ('protocolo','externo');
 IF a='archive_set' THEN IF mode<>'fiscal' THEN RAISE EXCEPTION 'Arquivo restrito à Fiscalização.' USING ERRCODE='42501';END IF; RETURN private.fiscal_archive_set_v74(m,'service',d.id,p.id,payload);END IF;
 IF a='marker_set' THEN IF mode<>'fiscal' THEN RAISE EXCEPTION 'Marcadores restritos à Fiscalização.' USING ERRCODE='42501';END IF; RETURN private.fiscal_markers_write_v70(m,'service',d.id,p.id,payload);END IF;
 fee_guide:=d.fee_guide_v140;fee_review:=d.fee_review_v140;
 IF a IN ('fee_guide_register','fee_review') THEN
  IF mode<>'finance' OR d.kind<>'numeracao' OR d.status<>'retorno' OR d.fee_snapshot_v140->>'required' IS DISTINCT FROM 'true' OR d.author_id=p.id THEN RAISE EXCEPTION 'Conferência financeira não autorizada.' USING ERRCODE='42501';END IF;
  IF coalesce(fee_review->>'status','') IN ('documented_payment','exempt') THEN RAISE EXCEPTION 'Taxa já encerrada. Não repita a operação.';END IF;
  fee_ref:=btrim(coalesce(payload->>'reference',''));
  IF a='fee_guide_register' THEN
   IF fee_guide IS NOT NULL THEN RAISE EXCEPTION 'Guia já vinculada. Consulte o documento original.';END IF;
   fee_cents:=nullif(payload->>'amountCents','')::bigint;fee_due:=nullif(payload->>'dueDate','')::date;fee_method:=payload->>'method';fee_att:=nullif(payload->>'attachmentId','')::uuid;
   IF length(fee_ref) NOT BETWEEN 5 AND 120 OR fee_cents IS DISTINCT FROM (d.fee_snapshot_v140->>'amountCents')::bigint OR fee_due IS NULL OR fee_due<(now() AT TIME ZONE 'America/Sao_Paulo')::date OR fee_method IS NULL OR fee_method NOT IN ('pix','boleto','both') THEN RAISE EXCEPTION 'Confira referência, valor, vencimento e modalidade da guia oficial.';END IF;
   SELECT * INTO f FROM public.municipal_service_pdfs WHERE id=fee_att AND request_id=d.id AND municipality_id=m AND document_kind='guia_taxa' AND author_id=p.id;
   IF f.id IS NULL THEN RAISE EXCEPTION 'Anexe a guia original de arrecadação.';END IF;
   UPDATE public.municipal_service_requests SET fee_guide_v140=jsonb_build_object('reference',fee_ref,'amountCents',fee_cents,'dueDate',fee_due,'method',fee_method,'attachmentId',f.id,'documentHash',f.sha256,'registeredBy',p.id,'registeredAt',clock_timestamp()),updated_at=clock_timestamp() WHERE id=d.id;
   note:='Guia original vinculada. Não representa quitação.';
  ELSE
   fee_action:=payload->>'status';note:=btrim(coalesce(payload->>'note',''));fee_proof:=nullif(payload->>'proofId','')::uuid;
   IF fee_action IS NULL OR fee_action NOT IN ('documented_payment','exempt','rejected') OR length(note) NOT BETWEEN 5 AND 5000 OR length(fee_ref) NOT BETWEEN 5 AND 120 THEN RAISE EXCEPTION 'Informe referência e fundamento da conferência.';END IF;
   IF fee_action='documented_payment' THEN
    IF fee_guide IS NULL OR fee_ref IS DISTINCT FROM fee_guide->>'reference' OR nullif(payload->>'amountCents','')::bigint IS DISTINCT FROM (fee_guide->>'amountCents')::bigint THEN RAISE EXCEPTION 'Pagamento divergente da guia original.';END IF;
    IF NOT EXISTS(SELECT 1 FROM public.municipal_service_pdfs WHERE id=fee_proof AND request_id=d.id AND municipality_id=m AND document_kind='comprovante_taxa') THEN RAISE EXCEPTION 'Anexe e confira o comprovante de pagamento.';END IF;
   END IF;
   UPDATE public.municipal_service_requests SET fee_review_v140=jsonb_build_object('status',fee_action,'reference',fee_ref,'note',note,'proofId',fee_proof,'reviewerId',p.id,'reviewerName',p.full_name,'at',clock_timestamp(),'method','documentary'),updated_at=clock_timestamp() WHERE id=d.id;
   note:='Conferência documental: '||fee_action||' — '||note;
  END IF;
  INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d)||jsonb_build_object('fiscal_markers',CASE WHEN mode='fiscal' THEN private.fiscal_markers_read_v70(m,'service',d.id,p.id) ELSE NULL END),'canEdit',can_edit,'requiredKinds',CASE WHEN d.kind='numeracao' THEN to_jsonb(required_docs) ELSE '[]'::jsonb END,'policySource',policy_source,'events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id),'[]') FROM public.municipal_service_events e WHERE request_id=d.id),'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',att.id,'filename',att.filename,'size_bytes',att.size_bytes,'sha256',att.sha256,'document_kind',att.document_kind) ORDER BY att.created_at,att.id),'[]') FROM public.municipal_service_pdfs att WHERE att.request_id=d.id AND (att.document_kind<>'guia_taxa' OR mode IN ('admin','finance') OR att.id::text=d.fee_guide_v140->>'attachmentId')));END IF;
 IF a='update_draft' THEN
 IF NOT can_edit THEN RAISE EXCEPTION 'Alteração não autorizada nesta etapa.' USING ERRCODE='42501';END IF;
 IF length(btrim(coalesce(payload->>'applicant',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 OR length(coalesce(payload->>'inscription',''))>100 OR length(coalesce(payload->>'notes',''))>5000 THEN RAISE EXCEPTION 'Confira os dados do requerimento.';END IF;
 UPDATE public.municipal_service_requests SET applicant=btrim(payload->>'applicant'),address=btrim(payload->>'address'),inscription=btrim(coalesce(payload->>'inscription','')),notes=btrim(coalesce(payload->>'notes','')),updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'retificacao','Dados do requerimento atualizados antes do protocolo ou da reapresentação.');
 RETURN jsonb_build_object('request',to_jsonb(d));END IF;
 IF a='read' THEN SELECT * INTO f FROM public.municipal_service_pdfs WHERE id=(payload->>'attachmentId')::uuid AND request_id=d.id AND municipality_id=m AND (document_kind<>'guia_taxa' OR mode IN ('admin','finance') OR id::text=d.fee_guide_v140->>'attachmentId');IF f.id IS NULL THEN RAISE EXCEPTION 'PDF fora do escopo.' USING ERRCODE='42501';END IF;RETURN to_jsonb(f);END IF;
 IF a IN ('authorize_upload','register') THEN
 doc_kind:=coalesce(nullif(payload->>'documentKind',''),'complementar');
 IF doc_kind IN ('guia_taxa','comprovante_taxa') THEN
  IF d.kind<>'numeracao' OR d.status<>'retorno' OR d.fee_snapshot_v140->>'required' IS DISTINCT FROM 'true' OR coalesce(fee_review->>'status','') IN ('documented_payment','exempt') OR NOT ((mode='finance' AND d.author_id<>p.id AND (doc_kind='comprovante_taxa' OR fee_guide IS NULL)) OR (mode IN ('externo','protocolo') AND doc_kind='comprovante_taxa' AND fee_guide IS NOT NULL AND (d.author_id=p.id OR mode='protocolo'))) THEN RAISE EXCEPTION 'Documento financeiro não autorizado.' USING ERRCODE='42501';END IF;
 ELSE
  IF NOT can_edit AND NOT (mode='fiscal' AND d.status='fiscalizacao') AND NOT (mode='cadastro' AND d.status='cadastro') THEN RAISE EXCEPTION 'Anexo não autorizado nesta etapa.' USING ERRCODE='42501';END IF;
  IF NOT (doc_kind=ANY(ARRAY['identificacao','iptu','matricula','propriedade','cnd','projeto_habite','procuracao','complementar']::text[])) THEN RAISE EXCEPTION 'Categoria documental inválida.';END IF;
 END IF;
 sz:=(payload->>'sizeBytes')::int;nm:=btrim(coalesce(payload->>'filename',''));IF sz IS NULL OR sz NOT BETWEEN 6 AND 3000000 OR length(nm) NOT BETWEEN 1 AND 180 OR nm !~* '[.]pdf$' OR nm ~ '[[:cntrl:]/]' OR position(chr(92) in nm)>0 THEN RAISE EXCEPTION 'PDF inválido.';END IF;
 IF (SELECT count(*) FROM public.municipal_service_pdfs WHERE request_id=d.id)>=20 THEN RAISE EXCEPTION 'Limite de 20 PDFs.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(m::text,7132026));
 PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',sz);
 IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true);END IF;
 IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado.' USING ERRCODE='42501';END IF;
 pid:=(payload->>'attachmentId')::uuid;
 IF pid IS NULL OR payload->>'objectKey' IS DISTINCT FROM 'municipalities/'||m::text||'/service-pdfs/'||d.id::text||'/'||pid::text||'.pdf' OR coalesce(payload->>'sha256','') !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Referência inválida.';END IF;
 INSERT INTO public.municipal_service_pdfs(id,request_id,municipality_id,author_id,filename,object_key,sha256,size_bytes,document_kind) VALUES(pid,d.id,m,p.id,nm,payload->>'objectKey',payload->>'sha256',sz,doc_kind);
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'anexo',doc_kind||': '||nm);
 RETURN jsonb_build_object('ok',true,'id',pid);END IF;
 note:=btrim(coalesce(payload->>'note',''));
 IF a='submit' AND can_edit THEN
 IF NOT EXISTS(SELECT 1 FROM public.municipal_service_pdfs WHERE request_id=d.id) THEN RAISE EXCEPTION 'Anexe a documentação do requerimento antes de protocolar.';END IF;
 IF d.kind='numeracao' THEN
 SELECT array_agg(k ORDER BY k) INTO missing_docs FROM unnest(required_docs) k WHERE NOT EXISTS(SELECT 1 FROM public.municipal_service_pdfs pdf WHERE pdf.request_id=d.id AND pdf.municipality_id=m AND pdf.document_kind=k);
 IF cardinality(coalesce(missing_docs,ARRAY[]::text[]))>0 THEN RAISE EXCEPTION 'Checklist documental incompleto: %',array_to_string(missing_docs,', ');END IF;END IF;
 IF d.kind='numeracao' AND d.required_documents_snapshot IS NULL THEN d.required_documents_snapshot:=required_docs;d.document_policy_source_snapshot:=policy_source;END IF;
 IF d.number IS NULL AND d.protocol_number IS NULL THEN
 IF d.kind='numeracao' THEN d.fee_snapshot_v140:=coalesce(fee_policy,jsonb_build_object('required',false,'source','Sem política de cobrança cadastrada na data do protocolo.'));END IF;
 SELECT nullif(btrim(ms.protocol_prefix),'') INTO prefix FROM public.municipality_settings ms WHERE ms.municipality_id=m LIMIT 1;
 d.year:=extract(year from clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::integer;
 official:=public.next_tenant_protocol_number(m,coalesce(prefix,'PM'),d.year);
 IF EXISTS(SELECT 1 FROM public.processes x WHERE x.tenant_id=m AND x.protocol_number=official) OR EXISTS(SELECT 1 FROM public.municipal_service_requests x WHERE x.municipality_id=m AND x.protocol_number=official) THEN RAISE EXCEPTION 'Sequência oficial já utilizada. Solicite revisão administrativa.';END IF;
 d.protocol_number:=official;END IF;
 next_status:='triagem';note:='Requerimento protocolado para triagem.';
 ELSIF mode='protocolo' AND d.status='triagem' AND a IN ('fiscal','cadastro','pendencia') THEN
 IF a='cadastro' AND d.kind<>'numeracao' THEN RAISE EXCEPTION 'Vistoria deve seguir à Fiscalização.';END IF;
 IF a='fiscal' THEN IF NOT private.municipal_service_unit_ready_v2(m,'FISC') THEN RAISE EXCEPTION 'Fiscalização sem servidor habilitado. Solicite a lotação ao administrador.';END IF; PERFORM public.assert_municipality_entitlement_v1(m,'module:Analise tecnica',0);END IF;
 IF a='cadastro' THEN IF NOT private.municipal_service_unit_ready_v2(m,'IPTU') THEN RAISE EXCEPTION 'Cadastro/IPTU sem servidor habilitado. Solicite a lotação ao administrador.';END IF; PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);END IF;
 next_status:=CASE a WHEN 'fiscal' THEN 'fiscalizacao' ELSE a END;
 ELSIF mode='fiscal' AND d.status='fiscalizacao' AND a='report' THEN
 IF d.kind='numeracao' THEN IF NOT private.municipal_service_unit_ready_v2(m,'IPTU') THEN RAISE EXCEPTION 'Cadastro/IPTU sem servidor habilitado. Devolva ao Protocolo para providências.';END IF; PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0); ELSE IF NOT private.municipal_service_unit_ready_v2(m,'PROT') THEN RAISE EXCEPTION 'Protocolo sem servidor habilitado.';END IF; PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);END IF;
 d.fiscal_report:=note;next_status:=CASE d.kind WHEN 'numeracao' THEN 'cadastro' ELSE 'retorno' END;
 ELSIF ((mode='fiscal' AND d.status='fiscalizacao') OR (mode='cadastro' AND d.status='cadastro')) AND a='return_triage' THEN
 IF NOT private.municipal_service_unit_ready_v2(m,'PROT') THEN RAISE EXCEPTION 'Protocolo sem servidor habilitado.';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
 next_status:='triagem';
 ELSIF mode='cadastro' AND d.status='cadastro' AND a='verify' THEN
 IF NOT private.municipal_service_unit_ready_v2(m,'PROT') THEN RAISE EXCEPTION 'Protocolo sem servidor habilitado.';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
 SELECT * INTO prop FROM public.properties WHERE id=(payload->>'propertyId')::uuid AND municipality_id=m AND tenant_id=m AND length(btrim(iptu_code))>0;
 IF prop.id IS NULL OR length(btrim(coalesce(payload->>'number',''))) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Selecione inscrição conferida e informe a numeração validada.';END IF;
 d.property_id:=prop.id;d.inscription:=prop.iptu_code;d.proposed_number:=btrim(payload->>'number');d.registry_report:=note;next_status:='retorno';
 ELSIF mode='protocolo' AND d.status='retorno' AND a IN ('complete','reject') THEN
 IF a='complete' AND d.kind='numeracao' AND d.fee_snapshot_v140->>'required'='true' AND coalesce(d.fee_review_v140->>'status','') NOT IN ('documented_payment','exempt') THEN RAISE EXCEPTION 'Aguarde a conferência financeira da taxa municipal.';END IF;
 IF a='complete' AND ((d.kind='numeracao' AND (d.property_id IS NULL OR d.proposed_number IS NULL OR d.registry_report IS NULL)) OR (d.kind='vistoria' AND d.fiscal_report IS NULL)) THEN RAISE EXCEPTION 'Parecer obrigatório ausente.';END IF;
 d.decision:=note;next_status:=CASE a WHEN 'complete' THEN 'concluido' ELSE 'indeferido' END;
 ELSE RAISE EXCEPTION 'Movimentação não autorizada para esta unidade e etapa.' USING ERRCODE='42501';END IF;
 IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa ou parecer.';END IF;
 UPDATE public.municipal_service_requests SET number=d.number,protocol_number=d.protocol_number,year=d.year,required_documents_snapshot=d.required_documents_snapshot,document_policy_source_snapshot=d.document_policy_source_snapshot,fee_snapshot_v140=d.fee_snapshot_v140,status=next_status,property_id=d.property_id,inscription=d.inscription,proposed_number=d.proposed_number,fiscal_report=d.fiscal_report,registry_report=d.registry_report,decision=d.decision,updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);
 RETURN jsonb_build_object('request',to_jsonb(d));
END $function$;
REVOKE ALL ON FUNCTION public.municipal_service_v1(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_service_v1(uuid,text,jsonb) TO authenticated;
COMMIT;
