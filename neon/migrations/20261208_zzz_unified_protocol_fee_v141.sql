BEGIN;
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('public.municipal_service_v1(uuid,text,jsonb)'::regprocedure))<>'0e6b488cc49cf220679d6add23d408b2' AND position('protocol_fee_access_v141' in pg_get_functiondef('public.municipal_service_v1(uuid,text,jsonb)'::regprocedure))=0 THEN RAISE EXCEPTION 'Versão de serviços divergente.';END IF;
 IF md5(pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure))<>'dddab811e315f4bd1e96eeba8f08031f' AND position('protocol_fee_access_v141' in pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure))=0 THEN RAISE EXCEPTION 'Versão de alvarás divergente.';END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.municipal_protocol_fee_policy_v141(
 municipality_id uuid PRIMARY KEY REFERENCES public.municipalities(id), charged_kinds text[] NOT NULL, source text NOT NULL, updated_by uuid NOT NULL REFERENCES public.profiles(id), updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS public.municipal_protocol_fee_v141(
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id), module text NOT NULL CHECK(module IN ('servicos','licencas')), request_id uuid NOT NULL, author_id uuid NOT NULL REFERENCES public.profiles(id), kind text NOT NULL, applicant text NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 0 AND 10000000000), source text NOT NULL,
 status text NOT NULL CHECK(status IN ('awaiting_guide','awaiting_payment','documented_payment','exempt','not_due')),
 guide_reference text, guide_attachment_id uuid, guide_sha256 text, due_date date, payment_method text, proof_attachment_id uuid, proof_sha256 text, paid_cents bigint, settlement_reference text, reviewer_id uuid REFERENCES public.profiles(id), review_note text, official_protocol text, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(module,request_id),CHECK(status<>'documented_payment' OR (paid_cents IS NOT NULL AND paid_cents=amount_cents AND proof_attachment_id IS NOT NULL AND proof_sha256 IS NOT NULL AND reviewer_id IS NOT NULL AND guide_reference IS NOT NULL AND settlement_reference IS NOT NULL)),CHECK(status<>'exempt' OR (reviewer_id IS NOT NULL AND review_note IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS municipal_protocol_fee_guide_ref_v141 ON public.municipal_protocol_fee_v141(municipality_id,lower(guide_reference)) WHERE guide_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS municipal_protocol_fee_settlement_ref_v141 ON public.municipal_protocol_fee_v141(municipality_id,lower(settlement_reference)) WHERE settlement_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS municipal_protocol_fee_queue_v141 ON public.municipal_protocol_fee_v141(municipality_id,status,updated_at DESC);
CREATE TABLE IF NOT EXISTS public.municipal_protocol_fee_events_v141(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, municipality_id uuid NOT NULL REFERENCES public.municipalities(id), module text NOT NULL, request_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES public.profiles(id), action text NOT NULL, snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.municipal_protocol_fee_policy_v141 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_protocol_fee_v141 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_protocol_fee_events_v141 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.municipal_protocol_fee_policy_v141,public.municipal_protocol_fee_v141,public.municipal_protocol_fee_events_v141 FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION private.protocol_fee_access_v141(m uuid, mod text, rid uuid, actor uuid, a text, category text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $access$
 SELECT EXISTS(SELECT 1 FROM public.municipal_protocol_fee_v141 f JOIN public.profiles p ON p.id=actor AND p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL LEFT JOIN public.departments z ON z.id=p.department_id AND z.municipality_id=m AND z.is_active
 WHERE f.municipality_id=m AND f.module=mod AND f.request_id=rid AND (
 (a='finance_read' AND upper(z.code) IN ('FIN','TRIB') AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor'))
 OR (a='upload' AND f.status IN ('awaiting_guide','awaiting_payment') AND ((upper(z.code) IN ('FIN','TRIB') AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor') AND f.author_id<>actor AND ((category='guia_protocolo' AND f.status='awaiting_guide') OR category='comprovante_protocolo' AND f.status='awaiting_payment')) OR (f.author_id=actor AND category='comprovante_protocolo' AND f.status='awaiting_payment')))
 OR (a='published_guide' AND f.guide_attachment_id::text=category)
 ));
$access$;
REVOKE ALL ON FUNCTION private.protocol_fee_access_v141(uuid,text,uuid,uuid,text,text) FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION private.protocol_fee_officialize_v141() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $official$
DECLARE mod text; k text; policy public.municipal_protocol_fee_policy_v141%rowtype; fee public.municipal_protocol_fee_v141%rowtype; actor uuid;
BEGIN
 IF NEW.protocol_number IS NULL OR OLD.protocol_number IS NOT NULL THEN RETURN NEW; END IF;
 mod:=CASE WHEN TG_TABLE_NAME='municipal_service_requests' THEN 'servicos' ELSE 'licencas' END;
 k:=CASE WHEN mod='servicos' THEN NEW.kind ELSE 'licenca:'||NEW.kind END;
 IF mod='servicos' AND k<>'numeracao' THEN RETURN NEW;END IF;
 SELECT * INTO fee FROM public.municipal_protocol_fee_v141 WHERE municipality_id=NEW.municipality_id AND module=mod AND request_id=NEW.id FOR UPDATE;
 SELECT * INTO policy FROM public.municipal_protocol_fee_policy_v141 WHERE municipality_id=NEW.municipality_id;
 IF fee.request_id IS NULL AND policy.municipality_id IS NULL THEN RETURN NEW;END IF;
 actor:=public.current_profile_id();
 IF fee.request_id IS NULL THEN
  IF k=ANY(policy.charged_kinds) THEN RAISE EXCEPTION 'Solicite e quite a taxa inicial de protocolo antes da oficialização.';END IF;
  INSERT INTO public.municipal_protocol_fee_v141(municipality_id,module,request_id,author_id,kind,applicant,amount_cents,source,status,official_protocol) VALUES(NEW.municipality_id,mod,NEW.id,NEW.author_id,k,NEW.applicant,0,policy.source,'not_due',NEW.protocol_number) RETURNING * INTO fee;
 ELSE
  IF fee.status NOT IN ('documented_payment','exempt','not_due') THEN RAISE EXCEPTION 'Aguarde a conferência financeira da taxa inicial de protocolo.';END IF;
  UPDATE public.municipal_protocol_fee_v141 SET official_protocol=NEW.protocol_number,updated_at=clock_timestamp() WHERE module=mod AND request_id=NEW.id RETURNING * INTO fee;
 END IF;
 INSERT INTO public.municipal_protocol_fee_events_v141(municipality_id,module,request_id,actor_id,action,snapshot) VALUES(NEW.municipality_id,mod,NEW.id,actor,'officialize',to_jsonb(fee));
 RETURN NEW;
END;
$official$;
REVOKE ALL ON FUNCTION private.protocol_fee_officialize_v141() FROM PUBLIC,authenticated,anonymous;
DROP TRIGGER IF EXISTS protocol_fee_officialize_v141 ON public.municipal_service_requests;
CREATE TRIGGER protocol_fee_officialize_v141 BEFORE UPDATE OF protocol_number ON public.municipal_service_requests FOR EACH ROW EXECUTE FUNCTION private.protocol_fee_officialize_v141();
DROP TRIGGER IF EXISTS protocol_fee_officialize_v141 ON public.municipal_license_requests_v97;
CREATE TRIGGER protocol_fee_officialize_v141 BEFORE UPDATE OF protocol_number ON public.municipal_license_requests_v97 FOR EACH ROW EXECUTE FUNCTION private.protocol_fee_officialize_v141();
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
 SELECT * INTO d FROM public.municipal_service_requests r WHERE r.id=rid AND r.municipality_id=m AND (mode='admin' OR (mode='finance' AND (r.kind='numeracao' AND r.status NOT IN ('rascunho','pendencia') AND r.fee_snapshot_v140->>'required'='true' OR private.protocol_fee_access_v141(m,'servicos',r.id,p.id,'finance_read'))) OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode='fiscal' AND (r.status='fiscalizacao' OR (r.status<>'rascunho' AND r.fiscal_report IS NOT NULL))) OR (mode='cadastro' AND (r.status='cadastro' OR (r.status<>'rascunho' AND r.registry_report IS NOT NULL)))) FOR UPDATE;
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
 IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d)||jsonb_build_object('fiscal_markers',CASE WHEN mode='fiscal' THEN private.fiscal_markers_read_v70(m,'service',d.id,p.id) ELSE NULL END),'canEdit',can_edit,'requiredKinds',CASE WHEN d.kind='numeracao' THEN to_jsonb(required_docs) ELSE '[]'::jsonb END,'policySource',policy_source,'events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id),'[]') FROM public.municipal_service_events e WHERE request_id=d.id),'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',att.id,'filename',att.filename,'size_bytes',att.size_bytes,'sha256',att.sha256,'document_kind',att.document_kind) ORDER BY att.created_at,att.id),'[]') FROM public.municipal_service_pdfs att WHERE att.request_id=d.id AND (att.document_kind<>'guia_taxa' OR mode IN ('admin','finance') OR att.id::text=d.fee_guide_v140->>'attachmentId') AND (att.document_kind<>'guia_protocolo' OR mode IN ('admin','finance') OR private.protocol_fee_access_v141(m,'servicos',d.id,p.id,'published_guide',att.id::text))));END IF;
 IF a='update_draft' THEN
 IF NOT can_edit THEN RAISE EXCEPTION 'Alteração não autorizada nesta etapa.' USING ERRCODE='42501';END IF;
 IF length(btrim(coalesce(payload->>'applicant',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 OR length(coalesce(payload->>'inscription',''))>100 OR length(coalesce(payload->>'notes',''))>5000 THEN RAISE EXCEPTION 'Confira os dados do requerimento.';END IF;
 UPDATE public.municipal_service_requests SET applicant=btrim(payload->>'applicant'),address=btrim(payload->>'address'),inscription=btrim(coalesce(payload->>'inscription','')),notes=btrim(coalesce(payload->>'notes','')),updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'retificacao','Dados do requerimento atualizados antes do protocolo ou da reapresentação.');
 RETURN jsonb_build_object('request',to_jsonb(d));END IF;
 IF a='read' THEN SELECT * INTO f FROM public.municipal_service_pdfs WHERE id=(payload->>'attachmentId')::uuid AND request_id=d.id AND municipality_id=m AND (document_kind<>'guia_taxa' OR mode IN ('admin','finance') OR id::text=d.fee_guide_v140->>'attachmentId') AND (document_kind<>'guia_protocolo' OR mode IN ('admin','finance') OR private.protocol_fee_access_v141(m,'servicos',d.id,p.id,'published_guide',id::text));IF f.id IS NULL THEN RAISE EXCEPTION 'PDF fora do escopo.' USING ERRCODE='42501';END IF;RETURN to_jsonb(f);END IF;
 IF a IN ('authorize_upload','register') THEN
 doc_kind:=coalesce(nullif(payload->>'documentKind',''),'complementar');
 IF doc_kind IN ('guia_protocolo','comprovante_protocolo') THEN
  IF NOT private.protocol_fee_access_v141(m,'servicos',d.id,p.id,'upload',doc_kind) THEN RAISE EXCEPTION 'Documento de protocolo não autorizado.' USING ERRCODE='42501';END IF;
 ELSIF doc_kind IN ('guia_taxa','comprovante_taxa') THEN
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
CREATE OR REPLACE FUNCTION public.municipal_license_v97(m uuid, a text, payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private'
 SET row_security TO 'off'
AS $function$
DECLARE p public.profiles%rowtype; d public.municipal_license_requests_v97%rowtype; c public.municipal_license_catalog_v97%rowtype; pol public.municipal_license_policy_v97%rowtype; att public.municipal_license_pdfs_v97%rowtype;
 dep text; mode text; target_dept uuid; target_authority uuid; q text; off int; lim int; rows jsonb; req text[]; k text; note text; nm text; sz int; aid uuid; h text; obj text; key_id uuid; st text; prefix text; official text; expires date; start_on date; end_on date; audience int; can_edit boolean; can_triage boolean; can_review boolean; can_decide boolean; can_issue boolean; rules jsonb; config jsonb; cond record; fee_cents bigint; checklist jsonb; prior uuid; lifecycle text; can_finance boolean; finance_status text; paid_cents bigint; ref text; signed_hash text; signed_snapshot jsonb; can_proof boolean; guide_method text; guide_due date; wf private.license_workflow_settings_v116%rowtype; simple boolean; can_message boolean; allowed_docs text[]; requested_docs text[]; legal_basis text; fee_choice text; readiness_v118 boolean; plan_v118 jsonb;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 SELECT upper(code) INTO dep FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 mode:=CASE WHEN p.role='prefeitura_admin' THEN 'admin' WHEN p.role IN('profissional_externo','property_owner','proprietario_consulta') THEN 'externo' WHEN dep='PROT' AND p.role IN('setor_intersetorial','prefeitura_supervisor') THEN 'protocolo' WHEN dep IN('FIN','TRIB') AND p.role IN('financeiro','setor_intersetorial','prefeitura_supervisor') THEN 'finance' WHEN p.role IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 q WHERE q.municipality_id=m AND q.active AND(q.review_department_id=p.department_id OR q.authority_id=p.id)) OR EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 q WHERE q.municipality_id=m AND(q.review_department_id=p.department_id OR q.authority_id=p.id OR q.reviewer_id=p.id))) THEN 'fiscal' ELSE 'none' END;
 IF mode='none' AND p.role IN('prefeitura_supervisor','setor_intersetorial','fiscal','analista','financeiro') THEN mode:='consulta';END IF;
 IF mode='none' OR (mode='consulta' AND a<>'context') THEN RAISE EXCEPTION 'Sua unidade ainda não possui atribuição operacional de licenciamento.' USING ERRCODE='42501'; END IF;
 SELECT * INTO wf FROM private.license_workflow_settings_v116 WHERE municipality_id=m;
 IF wf.workflow='simplified' THEN
  plan_v118:=private.plan_entitlements_snapshot_v111(m);
  readiness_v118:=coalesce((plan_v118->>'contractActive')::boolean,false)
   AND NOT EXISTS(SELECT 1 FROM unnest(ARRAY['Protocolo digital','Analise tecnica','Assinatura','Financeiro']) AS required_module(name)
    WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(plan_v118->'modules','[]'::jsonb)) AS contracted(name)
      WHERE public.normalize_plan_module_key_v1(contracted.name)=public.normalize_plan_module_key_v1(required_module.name)))
   AND private.license_route_ready_v116(m,wf.review_department_id,wf.authority_id)
   AND EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor'));
 END IF;
 IF a='workflow_save' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Somente a administração municipal pode escolher o modelo.' USING ERRCODE='42501'; END IF;
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Configurações',0);
  IF coalesce(payload->>'workflow','') NOT IN('regulated','simplified') THEN RAISE EXCEPTION 'Modelo inválido.';END IF;
  target_dept:=nullif(payload->>'reviewDepartmentId','')::uuid;target_authority:=nullif(payload->>'authorityId','')::uuid;
  IF payload->>'workflow'='simplified' THEN
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Analise tecnica',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);
   IF NOT private.license_route_ready_v116(m,target_dept,target_authority) OR NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'Defina unidade de análise, autoridade distinta do analista e Protocolo com lotação ativa.';END IF;
  ELSE target_dept:=wf.review_department_id;target_authority:=wf.authority_id;END IF;
  INSERT INTO private.license_workflow_settings_v116(municipality_id,workflow,review_department_id,authority_id,updated_by) VALUES(m,payload->>'workflow',target_dept,target_authority,p.id)
  ON CONFLICT(municipality_id) DO UPDATE SET workflow=excluded.workflow,review_department_id=excluded.review_department_id,authority_id=excluded.authority_id,updated_by=excluded.updated_by,updated_at=clock_timestamp() RETURNING * INTO wf;
  INSERT INTO private.license_workflow_history_v116(municipality_id,actor_id,settings) VALUES(m,p.id,to_jsonb(wf));
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='initialize_culture_health' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Somente o administrador municipal pode criar unidades.' USING ERRCODE='42501';END IF;
  RETURN private.ensure_culture_health_units_v104(m);
 END IF;
 IF mode='externo' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Acesso externo',0); END IF;
 IF mode='protocolo' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0); END IF;
 IF mode='fiscal' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Analise tecnica',0); END IF;
 IF mode='finance' THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0); END IF;
 IF a='context' THEN RETURN jsonb_build_object('mode',mode,'workflow',coalesce(wf.workflow,'regulated'),'workflowReady',CASE WHEN wf.workflow='simplified' THEN coalesce(readiness_v118,false) ELSE true END,'defaultDepartmentId',CASE WHEN mode IN('admin','protocolo') THEN wf.review_department_id END,'defaultAuthorityId',CASE WHEN mode IN('admin','protocolo') THEN wf.authority_id END,'catalog',(SELECT jsonb_agg(to_jsonb(ca)||jsonb_build_object('active',CASE WHEN wf.workflow='simplified' THEN coalesce(readiness_v118,false) ELSE coalesce(po.active,false) END,'requiredKinds',CASE WHEN wf.workflow='simplified' THEN ARRAY['identificacao']::text[] ELSE coalesce(po.required_kinds,ca.suggested) END,'source',CASE WHEN wf.workflow='simplified' THEN NULL ELSE po.source END,'taxRequired',CASE WHEN wf.workflow='simplified' THEN false ELSE coalesce(po.tax_required,false) END,'options',CASE WHEN wf.workflow='simplified' THEN jsonb_build_object('workflow','simplified') ELSE coalesce(po.options_v99,'{}'::jsonb) END,'reviewDepartmentId',CASE WHEN mode='admin' THEN po.review_department_id END,'authorityId',CASE WHEN mode='admin' THEN po.authority_id END) ORDER BY ca.category,ca.title) FROM public.municipal_license_catalog_v97 ca LEFT JOIN public.municipal_license_policy_v97 po ON po.municipality_id=m AND po.kind=ca.id),'departments',CASE WHEN mode IN('admin','protocolo') THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',z.id,'name',z.name) ORDER BY z.name),'[]') FROM public.departments z WHERE z.municipality_id=m AND z.is_active AND upper(z.code)<>'PROT') ELSE '[]'::jsonb END,'authorities',CASE WHEN mode IN('admin','protocolo') THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',z.id,'name',z.full_name) ORDER BY z.full_name),'[]') FROM public.profiles z WHERE z.municipality_id=m AND z.deleted_at IS NULL AND z.account_status='active' AND z.role IN('prefeitura_admin','prefeitura_supervisor')) ELSE '[]'::jsonb END); END IF;
 IF a='policy_save' THEN
  IF mode<>'admin' THEN RAISE EXCEPTION 'Configuração restrita ao administrador municipal.' USING ERRCODE='42501'; END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=payload->>'kind';
  IF c.id IS NULL OR jsonb_typeof(payload->'requiredKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Tipo ou checklist inválido.';END IF;
  SELECT array_agg(DISTINCT value ORDER BY value) INTO req FROM jsonb_array_elements_text(payload->'requiredKinds');
  note:=btrim(coalesce(payload->>'source',''));
  IF req IS NULL OR NOT(req<@c.documents) OR NOT('identificacao'=ANY(req)) OR length(note) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe a norma local e selecione os documentos, incluindo identificação.'; END IF;
  target_dept:=nullif(payload->>'reviewDepartmentId','')::uuid;target_authority:=nullif(payload->>'authorityId','')::uuid;
  IF (target_dept IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.departments z WHERE z.id=target_dept AND z.municipality_id=m)) OR (target_authority IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=target_authority AND z.municipality_id=m)) THEN RAISE EXCEPTION 'Unidade ou autoridade fora do município.' USING ERRCODE='42501';END IF;
  IF coalesce((payload->>'active')::boolean,false) AND (target_dept IS NULL OR target_authority IS NULL OR NOT EXISTS(SELECT 1 FROM public.departments z WHERE z.id=target_dept AND z.municipality_id=m AND z.is_active AND upper(z.code)<>'PROT') OR NOT EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=target_authority AND z.municipality_id=m AND z.deleted_at IS NULL AND z.account_status='active' AND z.role IN('prefeitura_admin','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Selecione a unidade técnica e a autoridade legalmente designada.';END IF;
  IF coalesce((payload->>'active')::boolean,false) AND NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'Cadastre um servidor autorizado no Protocolo antes de habilitar a modalidade.';END IF;
  IF coalesce((payload->>'active')::boolean,false) AND NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_id=target_dept AND u.profile_id IS DISTINCT FROM target_authority AND u.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (u.department_code NOT IN('FIN','TRIB') OR u.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Cadastre um servidor habilitado na unidade técnica, distinto da autoridade, antes de habilitar a modalidade.';END IF;
  config:=coalesce(payload->'options','{}'::jsonb);
  IF config ? 'workflow' THEN RAISE EXCEPTION 'Modelo definido pela configuração municipal, não pela modalidade.';END IF;
  IF jsonb_typeof(config)<>'object' OR octet_length(config::text)>20000 THEN RAISE EXCEPTION 'Configuração complementar inválida.';END IF;
  rules:=coalesce(config->'conditional','{}'::jsonb);
  IF jsonb_typeof(rules)<>'object' THEN RAISE EXCEPTION 'Regras condicionais inválidas.';END IF;
  FOR cond IN SELECT * FROM jsonb_each(rules) LOOP
   IF cond.key NOT IN('publicArea','food','structures','sound') OR jsonb_typeof(cond.value)<>'array' THEN RAISE EXCEPTION 'Condição inválida.';END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(cond.value) v WHERE NOT(v=ANY(c.documents))) THEN RAISE EXCEPTION 'Documento condicional fora da modalidade.';END IF;
  END LOOP;
  fee_cents:=nullif(config->>'feeCents','')::bigint;
  IF coalesce((payload->>'active')::boolean,false) AND coalesce((payload->>'taxRequired')::boolean,false) AND NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) f JOIN private.license_staff_readiness_v110(m) v ON v.department_id=target_dept AND v.profile_id IS DISTINCT FROM f.profile_id AND v.profile_id IS DISTINCT FROM target_authority AND v.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (v.department_code NOT IN('FIN','TRIB') OR v.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor')) WHERE f.department_code IN('FIN','TRIB') AND f.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor') AND f.profile_id IS DISTINCT FROM target_authority AND f.department_id IS DISTINCT FROM target_dept) THEN RAISE EXCEPTION 'Cadastre um responsável financeiro ativo e distinto da autoridade para habilitar esta modalidade com taxa.';END IF;
  IF fee_cents IS NOT NULL AND fee_cents NOT BETWEEN 0 AND 10000000000 THEN RAISE EXCEPTION 'Valor de referência inválido.';END IF;
  IF length(coalesce(config->>'exemptions',''))>2000 OR length(coalesce(config->>'templateTitle',''))>150 OR length(coalesce(config->>'templateText',''))>4000 THEN RAISE EXCEPTION 'Texto de configuração muito longo.';END IF;
  checklist:=coalesce(config->'inspection','[]'::jsonb);
  IF jsonb_typeof(checklist)<>'array' THEN RAISE EXCEPTION 'Checklist de vistoria inválido.';END IF;
  IF jsonb_array_length(checklist)>30 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(checklist) v WHERE length(btrim(v)) NOT BETWEEN 3 AND 200) OR (SELECT count(DISTINCT v) FROM jsonb_array_elements_text(checklist) v)<>jsonb_array_length(checklist) THEN RAISE EXCEPTION 'Revise os itens de vistoria.';END IF;
  INSERT INTO public.municipal_license_policy_v97(municipality_id,kind,active,required_kinds,source,tax_required,updated_by,review_department_id,authority_id,options_v99) VALUES(m,c.id,coalesce((payload->>'active')::boolean,false),req,note,coalesce((payload->>'taxRequired')::boolean,false),p.id,target_dept,target_authority,config)
  ON CONFLICT(municipality_id,kind) DO UPDATE SET active=excluded.active,required_kinds=excluded.required_kinds,source=excluded.source,tax_required=excluded.tax_required,review_department_id=excluded.review_department_id,authority_id=excluded.authority_id,options_v99=excluded.options_v99,updated_by=excluded.updated_by,updated_at=clock_timestamp();
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='list' THEN
  q:=left(btrim(coalesce(payload->>'search','')),120);off:=greatest(0,least(1000000,coalesce((payload->>'offset')::int,0)));lim:=greatest(1,least(50,coalesce((payload->>'limit')::int,25)));
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.updated_at DESC,x.id),'[]') INTO rows FROM (
   SELECT r.id,r.kind,r.protocol_number,r.status,r.title,r.applicant,r.address,r.updated_at,r.valid_until,r.lifecycle_v99,r.fee_review_v100->>'status' AS fee_review_status FROM public.municipal_license_requests_v97 r
   WHERE r.municipality_id=m AND (mode='admin' OR (mode='finance' AND r.tax_required AND r.status IN('retorno','deferido','emitido','indeferido')) OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode IN('fiscal','finance') AND ((r.review_department_id=p.department_id AND r.status IN('fiscalizacao','retorno','deferido','emitido','indeferido')) OR r.reviewer_id=p.id OR (r.authority_id=p.id AND r.status IN('retorno','deferido','emitido','indeferido')))))
   AND (coalesce(payload->>'kind','')='' OR r.kind=payload->>'kind') AND (coalesce(payload->>'status','')='' OR (CASE WHEN r.status='emitido' AND r.lifecycle_v99='revoked' THEN 'cassado' WHEN r.status='emitido' AND r.lifecycle_v99='suspended' THEN 'suspenso' WHEN r.status='emitido' AND r.valid_until<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN 'vencido' ELSE r.status END)=payload->>'status')
   AND (q='' OR position(lower(q) IN lower(concat_ws(' ',r.protocol_number,r.title,r.applicant,r.address)))>0)
   ORDER BY r.updated_at DESC,r.id LIMIT lim+1 OFFSET off
  ) x;
  RETURN jsonb_build_object('rows',CASE WHEN jsonb_array_length(rows)>lim THEN rows-lim ELSE rows END,'hasMore',jsonb_array_length(rows)>lim);
 END IF;
 IF a='create' THEN
  IF mode NOT IN('externo','protocolo') THEN RAISE EXCEPTION 'Abertura restrita ao requerente ou Protocolo.' USING ERRCODE='42501';END IF;
  key_id:=(payload->>'clientKey')::uuid;
  IF key_id IS NULL THEN RAISE EXCEPTION 'Identificador de criação necessário.';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(m::text||':'||p.id::text||':'||key_id::text,97));
  SELECT * INTO d FROM public.municipal_license_requests_v97 WHERE municipality_id=m AND author_id=p.id AND client_key=key_id;
  IF d.id IS NOT NULL THEN RETURN jsonb_build_object('request',to_jsonb(d));END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=payload->>'kind';
  IF c.id IS NULL THEN RAISE EXCEPTION 'Modalidade inválida.';END IF;
  IF wf.workflow='simplified' THEN
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
   PERFORM public.assert_municipality_entitlement_v1(m,'module:Assinatura',0);
   IF NOT coalesce(readiness_v118,false) THEN RAISE EXCEPTION 'Configuração do modelo simplificado precisa de revisão pela Prefeitura: confira contrato, Protocolo, unidade e autoridade.';END IF;
   pol.kind:=c.id;pol.required_kinds:=ARRAY['identificacao'];pol.source:='Base legal a registrar no parecer do caso concreto.';pol.tax_required:=false;pol.review_department_id:=wf.review_department_id;pol.authority_id:=wf.authority_id;pol.options_v99:=jsonb_build_object('workflow','simplified');
  ELSE
   SELECT * INTO pol FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=c.id AND active;
   IF pol.kind IS NULL OR pol.review_department_id IS NULL OR pol.authority_id IS NULL THEN RAISE EXCEPTION 'Tipo ainda não habilitado pela Prefeitura.';END IF;
  END IF;
 ELSIF a='update_draft' THEN
  SELECT * INTO d FROM public.municipal_license_requests_v97 WHERE id=(payload->>'id')::uuid AND municipality_id=m AND author_id=p.id AND status IN('rascunho','pendencia') FOR UPDATE;
  IF d.id IS NULL OR mode NOT IN('externo','protocolo') THEN RAISE EXCEPTION 'Rascunho não autorizado.' USING ERRCODE='42501';END IF;
  SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=d.kind;
 END IF;
 IF a IN('create','update_draft') THEN
  IF length(btrim(coalesce(payload->>'applicant',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'title',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 OR length(btrim(coalesce(payload->>'activity',''))) NOT BETWEEN 5 AND 4000 THEN RAISE EXCEPTION 'Confira requerente, atividade, local e descrição.';END IF;
  start_on:=nullif(payload->>'startDate','')::date;end_on:=nullif(payload->>'endDate','')::date;audience:=nullif(payload->>'publicEstimate','')::int;
  IF (c.period AND (start_on IS NULL OR end_on IS NULL)) OR (end_on IS NOT NULL AND (start_on IS NULL OR end_on<start_on)) OR (audience IS NOT NULL AND audience NOT BETWEEN 0 AND 10000000) THEN RAISE EXCEPTION 'Confira as datas e o público estimado.';END IF;
  IF a='create' THEN
   prior:=nullif(payload->>'renewalOf','')::uuid;
   IF prior IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 z WHERE z.id=prior AND z.municipality_id=m AND z.author_id=p.id AND z.kind=c.id AND z.status='emitido' AND z.lifecycle_v99='active') THEN RAISE EXCEPTION 'Licença anterior não autorizada para renovação.' USING ERRCODE='42501';END IF;
   INSERT INTO public.municipal_license_requests_v97(municipality_id,author_id,kind,client_key,applicant,title,address,activity,start_date,end_date,public_estimate,public_area,food,structures,sound,required_kinds,policy_source,tax_required,review_department_id,authority_id,options_v99,base_required_v99,renewal_of_v99)
   VALUES(m,p.id,c.id,key_id,btrim(payload->>'applicant'),btrim(payload->>'title'),btrim(payload->>'address'),btrim(payload->>'activity'),start_on,end_on,audience,coalesce((payload->>'publicArea')::boolean,false),coalesce((payload->>'food')::boolean,false),coalesce((payload->>'structures')::boolean,false),coalesce((payload->>'sound')::boolean,false),pol.required_kinds,pol.source,pol.tax_required,pol.review_department_id,pol.authority_id,pol.options_v99,pol.required_kinds,prior) RETURNING * INTO d;
  ELSE
   UPDATE public.municipal_license_requests_v97 SET applicant=btrim(payload->>'applicant'),title=btrim(payload->>'title'),address=btrim(payload->>'address'),activity=btrim(payload->>'activity'),start_date=start_on,end_date=end_on,public_estimate=audience,public_area=coalesce((payload->>'publicArea')::boolean,false),food=coalesce((payload->>'food')::boolean,false),structures=coalesce((payload->>'structures')::boolean,false),sound=coalesce((payload->>'sound')::boolean,false),updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
  END IF;
  req:=coalesce(d.base_required_v99,d.required_kinds);
  IF d.options_v99->>'workflow'='simplified' THEN req:=req||d.required_kinds;END IF;
  FOR cond IN SELECT * FROM jsonb_each(coalesce(d.options_v99->'conditional','{}'::jsonb)) LOOP
   IF (CASE cond.key WHEN 'publicArea' THEN d.public_area WHEN 'food' THEN d.food WHEN 'structures' THEN d.structures WHEN 'sound' THEN d.sound ELSE false END) THEN req:=req||ARRAY(SELECT jsonb_array_elements_text(cond.value));END IF;
  END LOOP;
  UPDATE public.municipal_license_requests_v97 SET required_kinds=ARRAY(SELECT DISTINCT unnest(req) ORDER BY 1) WHERE id=d.id RETURNING * INTO d;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,CASE WHEN a='create' THEN 'Solicitação criada.' ELSE 'Dados retificados.' END);
  RETURN jsonb_build_object('request',to_jsonb(d));
 END IF;
 SELECT * INTO d FROM public.municipal_license_requests_v97 r WHERE r.id=(payload->>'id')::uuid AND r.municipality_id=m AND (mode='admin' OR (mode='finance' AND (r.tax_required AND r.status IN('retorno','deferido','emitido','indeferido') OR private.protocol_fee_access_v141(m,'licencas',r.id,p.id,'finance_read'))) OR(mode='externo' AND r.author_id=p.id) OR(mode='protocolo' AND(r.status<>'rascunho' OR r.author_id=p.id)) OR(mode IN('fiscal','finance') AND ((r.review_department_id=p.department_id AND r.status IN('fiscalizacao','retorno','deferido','emitido','indeferido')) OR r.reviewer_id=p.id OR (r.authority_id=p.id AND r.status IN('retorno','deferido','emitido','indeferido'))))) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Solicitação fora do escopo.' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM public.municipal_license_catalog_v97 WHERE id=d.kind;
 simple:=coalesce(d.options_v99->>'workflow','regulated')='simplified';
 allowed_docs:=c.documents||CASE WHEN simple THEN ARRAY['identificacao','art_rrt','complementar'] ELSE ARRAY[]::text[] END;
 can_edit:=d.author_id=p.id AND mode IN('externo','protocolo') AND d.status IN('rascunho','pendencia');
 can_triage:=mode='protocolo' AND d.status='triagem';
 can_review:=mode IN('fiscal','finance') AND dep IS NOT NULL AND d.review_department_id=p.department_id AND d.authority_id IS DISTINCT FROM p.id AND d.status='fiscalizacao';
 can_decide:=d.authority_id=p.id AND p.role IN('prefeitura_admin','prefeitura_supervisor') AND d.status='retorno' AND d.reviewer_id IS DISTINCT FROM p.id;
 can_finance:=mode='finance' AND d.tax_required AND d.status='retorno' AND d.authority_id IS DISTINCT FROM p.id AND d.author_id IS DISTINCT FROM p.id AND d.reviewer_id IS DISTINCT FROM p.id AND d.review_department_id IS DISTINCT FROM p.department_id;
 can_proof:=d.author_id=p.id AND mode IN('externo','protocolo') AND d.tax_required AND d.status='retorno' AND d.fee_guide_v102 IS NOT NULL AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt');
 can_issue:=d.authority_id=p.id AND p.role IN('prefeitura_admin','prefeitura_supervisor') AND d.status='deferido' AND d.approved_by=p.id;
 can_message:=simple AND d.status IN('triagem','pendencia','fiscalizacao','retorno','deferido') AND (d.author_id=p.id OR can_triage OR can_review OR can_decide OR can_finance OR can_issue);
 IF a='message' AND can_message THEN
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
  note:=btrim(coalesce(payload->>'note',''));key_id:=nullif(payload->>'messageKey','')::uuid;
  IF length(note) NOT BETWEEN 2 AND 5000 OR key_id IS NULL THEN RAISE EXCEPTION 'Informe a manifestação.';END IF;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail,message_key_v116) VALUES(d.id,m,p.id,p.full_name,'message',note,key_id)
  ON CONFLICT(request_id,actor_id,message_key_v116) WHERE message_key_v116 IS NOT NULL DO NOTHING;
  UPDATE public.municipal_license_requests_v97 SET updated_at=clock_timestamp() WHERE id=d.id;
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='fee_guide_register' AND can_finance THEN
  IF d.fee_guide_v102 IS NOT NULL OR coalesce(d.fee_review_v100->>'status','') IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Guia já registrada ou taxa encerrada. Não emita outra cobrança.';END IF;
  ref:=btrim(coalesce(payload->>'feeReference',''));guide_method:=payload->>'guideMethod';paid_cents:=nullif(payload->>'paidCents','')::bigint;guide_due:=nullif(payload->>'guideDue','')::date;
  IF length(ref) NOT BETWEEN 5 AND 120 OR guide_method IS NULL OR guide_method NOT IN('pix','boleto','both') OR paid_cents IS NULL OR paid_cents NOT BETWEEN 1 AND 10000000000 OR guide_due IS NULL OR guide_due<(now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Confira referência, modalidade, valor e vencimento da guia oficial.';END IF;
  IF nullif(d.options_v99->>'feeCents','') IS NOT NULL AND paid_cents IS DISTINCT FROM (d.options_v99->>'feeCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da taxa configurada.';END IF;
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=(payload->>'attachmentId')::uuid AND x.request_id=d.id AND x.municipality_id=m AND x.document_kind='guia_taxa' AND x.author_id=p.id;
  IF att.id IS NULL THEN RAISE EXCEPTION 'Anexe a guia original emitida no sistema de arrecadação da Prefeitura.';END IF;
  UPDATE public.municipal_license_requests_v97 SET fee_guide_v102=jsonb_build_object('reference',ref,'method',guide_method,'amountCents',paid_cents,'dueDate',guide_due,'attachmentId',att.id,'documentHash',att.sha256,'registeredBy',p.id,'registeredAt',clock_timestamp(),'source','municipal_original'),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Guia original de arrecadação vinculada. Não representa pagamento.');
  PERFORM public.enqueue_notification_v1(d.author_id,'Guia de licença disponível','Consulte a guia original e seu vencimento no SIGAPRO.','info',NULL,CASE WHEN EXISTS(SELECT 1 FROM public.profiles z WHERE z.id=d.author_id AND z.role IN('profissional_externo','property_owner','proprietario_consulta')) THEN '/externo/alvaras' ELSE '/prefeitura/alvaras' END||'?secao=detalhe&id='||d.id::text,'licenciamento','normal',p.id,'license-guide:'||d.id::text,jsonb_build_object('license_id',d.id));
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='finance_review' AND can_finance THEN
  finance_status:=payload->>'feeStatus';note:=btrim(coalesce(payload->>'note',''));ref:=btrim(coalesce(payload->>'feeReference',''));paid_cents:=nullif(payload->>'paidCents','')::bigint;
  IF finance_status IS NULL OR finance_status NOT IN('documented_payment','exempt','rejected') OR length(note) NOT BETWEEN 5 AND 5000 OR length(ref) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe situação, referência documental e fundamento da conferência.';END IF;
  IF finance_status='documented_payment' AND (paid_cents IS NULL OR paid_cents NOT BETWEEN 1 AND 10000000000) THEN RAISE EXCEPTION 'Informe o valor documentalmente conferido.';END IF;
  IF finance_status='documented_payment' AND nullif(d.options_v99->>'feeCents','') IS NOT NULL AND paid_cents IS DISTINCT FROM (d.options_v99->>'feeCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da taxa configurada. Revise a cobrança conforme a legislação.';END IF;
  IF finance_status='documented_payment' AND d.fee_guide_v102 IS NOT NULL AND paid_cents IS DISTINCT FROM (d.fee_guide_v102->>'amountCents')::bigint THEN RAISE EXCEPTION 'Valor divergente da guia registrada.';END IF;
  IF finance_status='documented_payment' AND NOT EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 x WHERE x.request_id=d.id AND x.municipality_id=m AND x.document_kind='comprovante_taxa') THEN RAISE EXCEPTION 'Anexe o comprovante da taxa antes de concluir a conferência.';END IF;
  UPDATE public.municipal_license_requests_v97 SET fee_review_v100=jsonb_build_object('status',finance_status,'reference',ref,'note',note,'paidCents',CASE WHEN finance_status='documented_payment' THEN paid_cents END,'reviewerId',p.id,'reviewerName',p.full_name,'at',clock_timestamp(),'method','documentary'),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Conferência financeira documental: '||finance_status);
  RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='inspection_save' AND can_review THEN
  checklist:=coalesce(d.options_v99->'inspection','[]'::jsonb);config:=payload->'inspectionResults';note:=btrim(coalesce(payload->>'note',''));
  IF jsonb_typeof(config) IS DISTINCT FROM 'object' OR length(note) NOT BETWEEN 5 AND 5000 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(checklist) v WHERE coalesce(config->>v,'') NOT IN('conforme','nao_conforme','nao_aplicavel')) OR EXISTS(SELECT 1 FROM jsonb_object_keys(config) v WHERE NOT(checklist ? v)) THEN RAISE EXCEPTION 'Preencha todos os itens da vistoria e o parecer.';END IF;
  UPDATE public.municipal_license_requests_v97 SET inspection_v99=jsonb_build_object('results',config,'note',note,'at',clock_timestamp(),'by',p.full_name),updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,'Vistoria registrada.');RETURN jsonb_build_object('ok',true);
 END IF;
 IF a IN('suspend','restore','revoke') THEN
  IF d.authority_id IS DISTINCT FROM p.id OR p.role NOT IN('prefeitura_admin','prefeitura_supervisor') OR d.status<>'emitido' THEN RAISE EXCEPTION 'Alteração de vigência não autorizada.' USING ERRCODE='42501';END IF;
  note:=btrim(coalesce(payload->>'note',''));IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Fundamente a decisão.';END IF;
  lifecycle:=CASE WHEN a='suspend' AND d.lifecycle_v99='active' THEN 'suspended' WHEN a='restore' AND d.lifecycle_v99='suspended' AND d.valid_until>=current_date THEN 'active' WHEN a='revoke' AND d.lifecycle_v99 IN('active','suspended') THEN 'revoked' ELSE NULL END;
  IF lifecycle IS NULL THEN RAISE EXCEPTION 'Transição de vigência inválida.';END IF;
  UPDATE public.municipal_license_requests_v97 SET lifecycle_v99=lifecycle,updated_at=clock_timestamp() WHERE id=d.id;
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);RETURN jsonb_build_object('ok',true);
 END IF;
 IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d),'canEdit',can_edit,'canMessage',can_message,'canAddDocuments',can_edit OR (simple AND can_message),'canTriage',can_triage,'canReview',can_review,'canDecide',can_decide,'canIssue',can_issue,'canFinance',can_finance,'canSubmitPaymentProof',can_proof,'canManageValidity',d.authority_id=p.id AND p.role IN('prefeitura_admin','prefeitura_supervisor') AND d.status='emitido','canRenew',d.author_id=p.id AND mode IN('externo','protocolo') AND d.status='emitido' AND d.lifecycle_v99='active','events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id),'[]') FROM public.municipal_license_events_v97 e WHERE e.request_id=d.id AND e.municipality_id=m),'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'filename',x.filename,'size_bytes',x.size_bytes,'sha256',x.sha256,'document_kind',x.document_kind) ORDER BY x.created_at,x.id),'[]') FROM public.municipal_license_pdfs_v97 x WHERE x.request_id=d.id AND x.municipality_id=m AND(x.document_kind<>'licenca_assinada' OR mode<>'externo' OR d.status='emitido') AND (x.document_kind<>'guia_taxa' OR mode<>'externo' OR (d.fee_guide_v102->>'attachmentId')=x.id::text) AND (x.document_kind<>'guia_protocolo' OR mode IN ('admin','finance') OR private.protocol_fee_access_v141(m,'licencas',d.id,p.id,'published_guide',x.id::text))));END IF;
 IF a='read' THEN
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=(payload->>'attachmentId')::uuid AND x.request_id=d.id AND x.municipality_id=m AND(x.document_kind<>'licenca_assinada' OR mode<>'externo' OR d.status='emitido') AND (x.document_kind<>'guia_taxa' OR mode<>'externo' OR (d.fee_guide_v102->>'attachmentId')=x.id::text) AND (x.document_kind<>'guia_protocolo' OR mode IN ('admin','finance') OR private.protocol_fee_access_v141(m,'licencas',d.id,p.id,'published_guide',x.id::text));
  IF att.id IS NULL THEN RAISE EXCEPTION 'Anexo fora do escopo.' USING ERRCODE='42501';END IF;
  RETURN to_jsonb(att);
 END IF;
 IF a IN('authorize_upload','register') THEN
  k:=coalesce(payload->>'documentKind','');nm:=btrim(coalesce(payload->>'filename',''));sz:=(payload->>'sizeBytes')::int;
  IF NOT(((can_edit OR (simple AND can_message)) AND k=ANY(allowed_docs)) OR(can_review AND k='complementar') OR(can_finance AND k='comprovante_taxa' AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt')) OR(can_finance AND k='guia_taxa' AND d.fee_guide_v102 IS NULL AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt')) OR(can_proof AND k='comprovante_taxa') OR(can_issue AND k='licenca_assinada') OR(k IN ('guia_protocolo','comprovante_protocolo') AND private.protocol_fee_access_v141(m,'licencas',d.id,p.id,'upload',k))) THEN RAISE EXCEPTION 'Anexo não autorizado nesta etapa.' USING ERRCODE='42501';END IF;
  IF sz IS NULL OR sz NOT BETWEEN 6 AND 3000000 OR length(nm) NOT BETWEEN 1 AND 180 OR nm !~* '[.]pdf$' OR nm~'[[:cntrl:]/]' OR position(chr(92) in nm)>0 THEN RAISE EXCEPTION 'PDF inválido.';END IF;
  IF (SELECT count(*) FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND document_kind<>'licenca_assinada')>=20 AND k<>'licenca_assinada' THEN RAISE EXCEPTION 'Limite de 20 PDFs.';END IF;
  IF k='licenca_assinada' AND EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND document_kind=k) THEN RAISE EXCEPTION 'Já existe um documento final vinculado.';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(m::text,7132026));
  PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',sz);
  IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true);END IF;
  IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado.' USING ERRCODE='42501';END IF;
  aid:=(payload->>'attachmentId')::uuid;h:=payload->>'sha256';obj:=payload->>'objectKey';
  IF aid IS NULL OR coalesce(h,'')!~'^[a-f0-9]{64}$' OR obj IS DISTINCT FROM 'municipalities/'||m::text||'/service-pdfs/'||d.id::text||'/'||aid::text||'.pdf' THEN RAISE EXCEPTION 'Referência inválida.';END IF;
  INSERT INTO public.municipal_license_pdfs_v97(id,request_id,municipality_id,author_id,document_kind,filename,object_key,sha256,size_bytes) VALUES(aid,d.id,m,p.id,k,nm,obj,h,sz);
  INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'anexo',k||': '||nm);
  RETURN jsonb_build_object('ok',true,'id',aid);
 END IF;
 note:=btrim(coalesce(payload->>'note',''));
 IF a='submit' AND can_edit THEN
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Protocolo digital',0);
  IF NOT private.license_route_ready_v116(m,d.review_department_id,d.authority_id) OR NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_code='PROT' AND u.role_code IN('setor_intersetorial','prefeitura_supervisor')) THEN RAISE EXCEPTION 'A Prefeitura precisa regularizar as lotações responsáveis pelo expediente antes do protocolo.';END IF;
  IF NOT simple AND NOT EXISTS(SELECT 1 FROM public.municipal_license_policy_v97 WHERE municipality_id=m AND kind=d.kind AND active) THEN RAISE EXCEPTION 'Tipo desabilitado; procure o Protocolo.';END IF;
  IF EXISTS(SELECT 1 FROM unnest(d.required_kinds) x WHERE NOT EXISTS(SELECT 1 FROM public.municipal_license_pdfs_v97 f WHERE f.request_id=d.id AND f.municipality_id=m AND f.document_kind=x)) THEN RAISE EXCEPTION 'Checklist documental incompleto.';END IF;
  IF d.protocol_number IS NULL THEN
   SELECT nullif(btrim(ms.protocol_prefix),'') INTO prefix FROM public.municipality_settings ms WHERE ms.municipality_id=m LIMIT 1;
   d.year:=extract(year from current_date)::int;official:=public.next_tenant_protocol_number(m,coalesce(prefix,'PM'),d.year);
   IF EXISTS(SELECT 1 FROM public.processes x WHERE x.tenant_id=m AND x.protocol_number=official) OR EXISTS(SELECT 1 FROM public.municipal_service_requests x WHERE x.municipality_id=m AND x.protocol_number=official) OR EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 x WHERE x.municipality_id=m AND x.protocol_number=official) THEN RAISE EXCEPTION 'Sequência oficial já utilizada.';END IF;
   d.protocol_number:=official;
  END IF;
  st:='triagem';note:='Solicitação protocolada.';
 ELSIF a='forward' AND can_triage THEN
  IF simple THEN
   target_dept:=coalesce(nullif(payload->>'reviewDepartmentId','')::uuid,d.review_department_id);
   target_authority:=coalesce(nullif(payload->>'authorityId','')::uuid,d.authority_id);
   IF NOT private.license_route_ready_v116(m,target_dept,target_authority) THEN RAISE EXCEPTION 'Unidade ou autoridade sem habilitação para este expediente.';END IF;
   d.review_department_id:=target_dept;d.authority_id:=target_authority;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) u WHERE u.department_id=d.review_department_id AND u.profile_id IS DISTINCT FROM d.authority_id AND u.role_code IN('fiscal','setor_intersetorial','prefeitura_supervisor','analista','financeiro') AND (u.department_code NOT IN('FIN','TRIB') OR u.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Unidade técnica sem servidor habilitado e distinto da autoridade.';END IF;
  st:='fiscalizacao';
 ELSIF a='pending' AND (can_triage OR can_review) THEN
  IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa da exigência documental.';END IF;
  IF simple AND payload ? 'requestedKinds' THEN
   IF jsonb_typeof(payload->'requestedKinds') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Lista de documentos inválida.';END IF;
   requested_docs:=ARRAY(SELECT DISTINCT value FROM jsonb_array_elements_text(payload->'requestedKinds'));
   IF NOT(requested_docs<@allowed_docs) THEN RAISE EXCEPTION 'Documento fora do catálogo.';END IF;
   d.required_kinds:=ARRAY(SELECT DISTINCT unnest(d.required_kinds||requested_docs) ORDER BY 1);
   d.base_required_v99:=d.required_kinds;
   IF cardinality(requested_docs)>0 THEN note:=note||' · Documentos adicionais solicitados: '||array_to_string(requested_docs,', ');END IF;
  END IF;
  st:='pendencia';d.inspection_v99:=NULL;d.fee_review_v100:=NULL;
 ELSIF a='report' AND can_review THEN
  IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre o parecer técnico.';END IF;
  IF simple THEN
   legal_basis:=btrim(coalesce(payload->>'legalBasis',''));fee_choice:=coalesce(payload->>'feeChoice','');
   IF length(legal_basis) NOT BETWEEN 5 AND 2000 OR fee_choice NOT IN('required','not_applicable') THEN RAISE EXCEPTION 'Registre a base legal do caso e a incidência da taxa.';END IF;
   IF fee_choice='required' THEN
    PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);
    IF NOT EXISTS(SELECT 1 FROM private.license_staff_readiness_v110(m) f WHERE f.department_code IN('FIN','TRIB') AND f.role_code IN('financeiro','setor_intersetorial','prefeitura_supervisor') AND f.profile_id NOT IN(p.id,d.authority_id,d.author_id) AND f.department_id IS DISTINCT FROM d.review_department_id) THEN RAISE EXCEPTION 'Vincule servidor financeiro habilitado e distinto dos participantes.';END IF;
   END IF;
   d.policy_source:=legal_basis;d.tax_required:=fee_choice='required';d.options_v99:=d.options_v99||jsonb_build_object('feeChoice',fee_choice);
   note:=note||' · Base legal: '||legal_basis||' · Taxa: '||CASE WHEN d.tax_required THEN 'exigida' ELSE 'não incidente conforme parecer' END;
  END IF;
  IF jsonb_array_length(coalesce(d.options_v99->'inspection','[]'::jsonb))>0 AND d.inspection_v99 IS NULL THEN RAISE EXCEPTION 'Registre a vistoria antes do parecer.';END IF;st:='retorno';d.fiscal_report:=note;d.reviewer_id:=p.id;
 ELSIF a IN('approve','reject') AND can_decide THEN
  IF simple AND (coalesce(d.options_v99->>'feeChoice','') NOT IN('required','not_applicable') OR d.policy_source='Base legal a registrar no parecer do caso concreto.') THEN RAISE EXCEPTION 'Parecer precisa definir base legal e incidência da taxa.';END IF;
  IF d.fiscal_report IS NULL THEN RAISE EXCEPTION 'Parecer obrigatório ausente.';END IF;
  IF a='approve' AND d.tax_required AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Aguarde a conferência documental do Financeiro ou da dispensa legal.';END IF;
  d.fee_evidence:=CASE WHEN a='approve' AND d.tax_required THEN d.fee_review_v100->>'reference' ELSE NULL END;
  d.decision:=note;d.approved_by:=p.id;IF a='approve' THEN d.verification_v99:=coalesce(d.verification_v99,gen_random_uuid());END IF;st:=CASE WHEN a='approve' THEN 'deferido' ELSE 'indeferido' END;
 ELSIF a='issue' AND can_issue THEN
  IF payload->>'consent' IS DISTINCT FROM 'true' OR public.current_auth_subject() IS NULL OR payload->>'authSubject' IS DISTINCT FROM public.current_auth_subject() OR coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' OR coalesce(payload->>'reauthEpoch','')!~'^[0-9]{10,11}$' THEN RAISE EXCEPTION 'Confirmação institucional de identidade obrigatória.' USING ERRCODE='42501';END IF;
  IF abs(extract(epoch from clock_timestamp())-(payload->>'reauthEpoch')::bigint)>120 THEN RAISE EXCEPTION 'Confirmação de identidade expirada.' USING ERRCODE='42501';END IF;
  SELECT * INTO att FROM public.municipal_license_pdfs_v97 WHERE request_id=d.id AND municipality_id=m AND document_kind='licenca_assinada' AND author_id=p.id;
  IF att.id IS NULL OR att.sha256 IS DISTINCT FROM payload->>'documentHash' THEN RAISE EXCEPTION 'Confira o PDF final antes de confirmar a emissão.';END IF;
  IF d.tax_required AND coalesce(d.fee_review_v100->>'status','') NOT IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Conferência financeira pendente.';END IF;
  expires:=nullif(payload->>'validUntil','')::date;
  IF expires IS NULL OR expires<current_date OR(d.end_date IS NOT NULL AND expires>d.end_date) THEN RAISE EXCEPTION 'Informe a validade autorizada, respeitando o período da solicitação.';END IF;
  d.verification_v99:=coalesce(d.verification_v99,gen_random_uuid());d.valid_until:=expires;d.issued_at:=clock_timestamp();d.issued_by:=p.id;st:='emitido';
  signed_snapshot:=jsonb_build_object('requestId',d.id,'municipalityId',m,'protocol',d.protocol_number,'verification',d.verification_v99,'documentHash',att.sha256,'attachmentId',att.id,'validUntil',expires,'issuedAt',d.issued_at,'authorityId',p.id,'authorityName',p.full_name,'decision',d.decision,'note',note,'method','password_reauthenticated_publication');
  signed_hash:=encode(sha256(convert_to(signed_snapshot::text,'UTF8')),'hex');d.publication_v100:=jsonb_build_object('snapshot',signed_snapshot,'sha256',signed_hash);
 ELSE RAISE EXCEPTION 'Movimentação não autorizada para esta etapa.' USING ERRCODE='42501';END IF;
 IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa ou parecer.';END IF;
 UPDATE public.municipal_license_requests_v97 SET status=st,review_department_id=d.review_department_id,authority_id=d.authority_id,required_kinds=d.required_kinds,base_required_v99=d.base_required_v99,policy_source=d.policy_source,tax_required=d.tax_required,options_v99=d.options_v99,publication_v100=d.publication_v100,fee_review_v100=d.fee_review_v100,verification_v99=d.verification_v99,inspection_v99=d.inspection_v99,protocol_number=d.protocol_number,year=d.year,fiscal_report=d.fiscal_report,reviewer_id=d.reviewer_id,decision=d.decision,approved_by=d.approved_by,fee_evidence=d.fee_evidence,valid_until=d.valid_until,issued_at=d.issued_at,issued_by=d.issued_by,updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 INSERT INTO public.municipal_license_events_v97(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);
 RETURN jsonb_build_object('request',to_jsonb(d));
END $function$;
CREATE OR REPLACE FUNCTION public.municipal_protocol_fee_v141(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $protocol$
DECLARE p public.profiles%rowtype; dep text; finance boolean; admin boolean; policy public.municipal_protocol_fee_policy_v141%rowtype; f public.municipal_protocol_fee_v141%rowtype; mod text; rid uuid; k text; author uuid; applicant_name text; req_status text; official text; cents bigint; source_text text; kinds text[]; detail jsonb; attachment uuid; hash text; reference text; due date; method text; proof uuid; received bigint; review_action text; justification text; settle_ref text; data jsonb; offset_value int; q text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND account_status='active' AND deleted_at IS NULL;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501';END IF;
 SELECT upper(code) INTO dep FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 finance:=coalesce(dep IN ('FIN','TRIB') AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor'),false);admin:=p.role='prefeitura_admin';
 SELECT * INTO policy FROM public.municipal_protocol_fee_policy_v141 WHERE municipality_id=m;
 SELECT CASE WHEN taxa_protocolo>=0 AND taxa_protocolo<=100000000 AND taxa_protocolo=round(taxa_protocolo,2) THEN (taxa_protocolo*100)::bigint END INTO cents FROM public.tenant_settings WHERE tenant_id=m;
 IF a IN ('policy','save_policy','list') THEN
  IF NOT (finance OR admin) THEN RAISE EXCEPTION 'Acesso financeiro restrito.' USING ERRCODE='42501';END IF;
  PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN admin THEN 'module:Configurações' ELSE 'module:Financeiro' END,0);
  IF a='save_policy' THEN
   IF NOT admin THEN RAISE EXCEPTION 'Configuração restrita ao administrador.' USING ERRCODE='42501';END IF;
   source_text:=btrim(coalesce(payload->>'source',''));
   IF jsonb_typeof(payload->'kinds') IS DISTINCT FROM 'array' OR length(source_text) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Informe a base legal e as modalidades sujeitas à taxa.';END IF;
   SELECT coalesce(array_agg(DISTINCT x ORDER BY x),ARRAY[]::text[]) INTO kinds FROM jsonb_array_elements_text(payload->'kinds') x;
   IF EXISTS(SELECT 1 FROM unnest(kinds) x WHERE x<>'numeracao' AND NOT EXISTS(SELECT 1 FROM public.municipal_license_catalog_v97 c WHERE 'licenca:'||c.id=x)) THEN RAISE EXCEPTION 'Modalidade inválida.';END IF;
   IF cardinality(kinds)>0 AND (cents IS NULL OR cents<=0 OR NOT EXISTS(SELECT 1 FROM public.profiles u JOIN public.departments z ON z.id=u.department_id AND z.municipality_id=m AND z.is_active WHERE u.municipality_id=m AND u.deleted_at IS NULL AND u.account_status='active' AND upper(z.code) IN ('FIN','TRIB') AND u.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor'))) THEN RAISE EXCEPTION 'Configure taxa geral positiva e unidade financeira autorizada.';END IF;
   IF cardinality(kinds)>0 THEN PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);END IF;
   INSERT INTO public.municipal_protocol_fee_policy_v141(municipality_id,charged_kinds,source,updated_by) VALUES(m,kinds,source_text,p.id) ON CONFLICT(municipality_id) DO UPDATE SET charged_kinds=excluded.charged_kinds,source=excluded.source,updated_by=p.id,updated_at=clock_timestamp();
   INSERT INTO public.municipal_protocol_fee_events_v141(municipality_id,module,request_id,actor_id,action,snapshot) VALUES(m,'policy',m,p.id,'save_policy',jsonb_build_object('kinds',kinds,'source',source_text,'amountCents',cents));
   RETURN jsonb_build_object('ok',true);
  ELSIF a='policy' THEN RETURN jsonb_build_object('mode',CASE WHEN admin THEN 'admin' ELSE 'finance' END,'configured',policy.municipality_id IS NOT NULL,'kinds',coalesce(to_jsonb(policy.charged_kinds),'[]'::jsonb),'source',policy.source,'amountCents',cents,'catalog',(SELECT jsonb_agg(jsonb_build_object('id','licenca:'||id,'title',title) ORDER BY title) FROM public.municipal_license_catalog_v97));
  ELSE
   offset_value:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));q:=left(btrim(coalesce(payload->>'search','')),100);
   SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO data FROM (SELECT * FROM public.municipal_protocol_fee_v141 f1 WHERE f1.municipality_id=m AND (q='' OR position(lower(q) IN lower(concat_ws(' ',f1.applicant,f1.official_protocol,f1.guide_reference,f1.request_id)))>0) ORDER BY f1.updated_at DESC,f1.request_id LIMIT 30 OFFSET offset_value) x;
   RETURN jsonb_build_object('rows',data,'mode',CASE WHEN admin THEN 'admin' ELSE 'finance' END);
  END IF;
 END IF;
 mod:=payload->>'module';rid:=nullif(payload->>'id','')::uuid;
 IF mod IS NULL OR mod NOT IN ('servicos','licencas') OR rid IS NULL THEN RAISE EXCEPTION 'Expediente inválido.';END IF;
 IF mod='servicos' THEN SELECT kind,author_id,applicant,status,protocol_number INTO k,author,applicant_name,req_status,official FROM public.municipal_service_requests WHERE municipality_id=m AND id=rid AND kind='numeracao' FOR UPDATE;
 ELSE SELECT 'licenca:'||kind,author_id,applicant,status,protocol_number INTO k,author,applicant_name,req_status,official FROM public.municipal_license_requests_v97 WHERE municipality_id=m AND id=rid FOR UPDATE;END IF;
 IF author IS NULL THEN RAISE EXCEPTION 'Expediente fora do escopo.' USING ERRCODE='42501';END IF;
 SELECT * INTO f FROM public.municipal_protocol_fee_v141 WHERE municipality_id=m AND module=mod AND request_id=rid FOR UPDATE;
 IF a IN ('quote','reserve') THEN
  IF NOT (finance AND f.request_id IS NOT NULL OR admin) THEN
   IF mod='servicos' THEN detail:=public.municipal_service_v1(m,'detail',jsonb_build_object('id',rid));ELSE detail:=public.municipal_license_v97(m,'detail',jsonb_build_object('id',rid));END IF;
  END IF;
  IF a='quote' THEN RETURN jsonb_build_object('configured',policy.municipality_id IS NOT NULL OR f.request_id IS NOT NULL,'required',CASE WHEN f.request_id IS NOT NULL THEN f.amount_cents>0 ELSE coalesce(k=ANY(policy.charged_kinds),false) AND official IS NULL END,'amountCents',coalesce(f.amount_cents,cents),'source',coalesce(f.source,policy.source),'record',CASE WHEN f.request_id IS NULL THEN NULL ELSE to_jsonb(f) END,'ready',CASE WHEN official IS NOT NULL THEN true WHEN f.request_id IS NOT NULL THEN f.status IN ('documented_payment','exempt','not_due') ELSE NOT coalesce(k=ANY(policy.charged_kinds),false) END);END IF;
  IF author<>p.id OR official IS NOT NULL OR req_status<>'rascunho' OR coalesce((detail->>'canEdit')::boolean,false) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Solicitação de taxa não autorizada.' USING ERRCODE='42501';END IF;
  IF f.request_id IS NOT NULL THEN RETURN jsonb_build_object('ok',true,'record',to_jsonb(f));END IF;
  IF NOT coalesce(k=ANY(policy.charged_kinds),false) OR cents IS NULL OR cents<=0 THEN RAISE EXCEPTION 'Taxa não configurada para este requerimento.';END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(CASE WHEN mod='servicos' THEN coalesce(detail->'requiredKinds','[]'::jsonb) ELSE coalesce(detail->'request'->'required_kinds','[]'::jsonb) END) required WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(detail->'attachments','[]'::jsonb)) doc WHERE doc->>'document_kind'=required)) THEN RAISE EXCEPTION 'Complete a documentação obrigatória antes de solicitar a guia.';END IF;
  INSERT INTO public.municipal_protocol_fee_v141(municipality_id,module,request_id,author_id,kind,applicant,amount_cents,source,status) VALUES(m,mod,rid,author,k,applicant_name,cents,policy.source,'awaiting_guide') RETURNING * INTO f;
 ELSIF a IN ('register_guide','review') THEN
  IF NOT finance OR f.request_id IS NULL OR author=p.id OR official IS NOT NULL OR req_status<>'rascunho' OR f.status NOT IN ('awaiting_guide','awaiting_payment') THEN RAISE EXCEPTION 'Operação financeira não autorizada.' USING ERRCODE='42501';END IF;
  PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);
  IF a='register_guide' THEN
   reference:=btrim(coalesce(payload->>'reference',''));due:=nullif(payload->>'dueDate','')::date;method:=payload->>'method';attachment:=nullif(payload->>'attachmentId','')::uuid;
   IF f.status<>'awaiting_guide' OR length(reference) NOT BETWEEN 5 AND 120 OR due IS NULL OR due<(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date OR method IS NULL OR method NOT IN ('pix','boleto','both') OR nullif(payload->>'amountCents','')::bigint IS DISTINCT FROM f.amount_cents THEN RAISE EXCEPTION 'Confira a guia original e o valor reservado.';END IF;
   IF mod='servicos' THEN SELECT sha256 INTO hash FROM public.municipal_service_pdfs WHERE municipality_id=m AND request_id=rid AND id=attachment AND document_kind='guia_protocolo' AND author_id=p.id;
   ELSE SELECT sha256 INTO hash FROM public.municipal_license_pdfs_v97 WHERE municipality_id=m AND request_id=rid AND id=attachment AND document_kind='guia_protocolo' AND author_id=p.id;END IF;
   IF hash IS NULL THEN RAISE EXCEPTION 'Anexe a guia original.';END IF;
   UPDATE public.municipal_protocol_fee_v141 SET status='awaiting_payment',guide_reference=reference,guide_attachment_id=attachment,guide_sha256=hash,due_date=due,payment_method=method,updated_at=clock_timestamp() WHERE module=mod AND request_id=rid RETURNING * INTO f;
  ELSE
   review_action:=payload->>'status';justification:=btrim(coalesce(payload->>'note',''));settle_ref:=btrim(coalesce(payload->>'reference',''));
   IF review_action IS NULL OR review_action NOT IN ('documented_payment','exempt') OR length(justification) NOT BETWEEN 10 AND 5000 OR length(settle_ref) NOT BETWEEN 5 AND 120 THEN RAISE EXCEPTION 'Informe a referência oficial e o fundamento da conferência.';END IF;
   IF review_action='documented_payment' THEN
    received:=nullif(payload->>'paidCents','')::bigint;proof:=nullif(payload->>'proofId','')::uuid;
    IF f.status<>'awaiting_payment' OR received IS DISTINCT FROM f.amount_cents OR payload->>'guideReference' IS DISTINCT FROM f.guide_reference THEN RAISE EXCEPTION 'Pagamento divergente da guia reservada.';END IF;
    IF mod='servicos' THEN SELECT sha256 INTO hash FROM public.municipal_service_pdfs WHERE municipality_id=m AND request_id=rid AND id=proof AND document_kind='comprovante_protocolo';
    ELSE SELECT sha256 INTO hash FROM public.municipal_license_pdfs_v97 WHERE municipality_id=m AND request_id=rid AND id=proof AND document_kind='comprovante_protocolo';END IF;
    IF hash IS NULL THEN RAISE EXCEPTION 'Comprovante original não localizado.';END IF;
   ELSE IF f.guide_reference IS NOT NULL THEN RAISE EXCEPTION 'A dispensa após emissão requer cancelamento da cobrança no arrecadador; não registre dispensa nesta etapa.';END IF;received:=NULL;proof:=NULL;hash:=NULL;END IF;
   UPDATE public.municipal_protocol_fee_v141 SET status=review_action,proof_attachment_id=proof,proof_sha256=hash,paid_cents=received,settlement_reference=settle_ref,reviewer_id=p.id,review_note=justification,updated_at=clock_timestamp() WHERE module=mod AND request_id=rid RETURNING * INTO f;
  END IF;
 ELSE RAISE EXCEPTION 'Operação inválida.';END IF;
 INSERT INTO public.municipal_protocol_fee_events_v141(municipality_id,module,request_id,actor_id,action,snapshot) VALUES(m,mod,rid,p.id,a,to_jsonb(f));
 RETURN jsonb_build_object('ok',true,'record',to_jsonb(f));
END;
$protocol$;
REVOKE ALL ON FUNCTION public.municipal_protocol_fee_v141(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_protocol_fee_v141(uuid,text,jsonb) TO authenticated;
COMMIT;
