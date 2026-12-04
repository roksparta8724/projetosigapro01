BEGIN;
CREATE TABLE public.municipal_service_requests (
id uuid PRIMARY KEY DEFAULT gen_random_uuid(), municipality_id uuid NOT NULL REFERENCES public.municipalities(id), author_id uuid NOT NULL REFERENCES public.profiles(id), kind text NOT NULL CHECK(kind IN ('numeracao','vistoria')), number bigint, year int NOT NULL DEFAULT extract(year from current_date)::int, status text NOT NULL DEFAULT 'rascunho' CHECK(status IN ('rascunho','triagem','pendencia','fiscalizacao','cadastro','retorno','concluido','indeferido')), applicant text NOT NULL, address text NOT NULL, inscription text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '', process_id uuid REFERENCES public.processes(id), property_id uuid REFERENCES public.properties(id), proposed_number text, fiscal_report text, registry_report text, decision text, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(municipality_id,year,number));
CREATE INDEX municipal_service_queue_idx ON public.municipal_service_requests(municipality_id,status,updated_at DESC);
CREATE TABLE public.municipal_service_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES public.municipal_service_requests(id), municipality_id uuid NOT NULL REFERENCES public.municipalities(id), actor_id uuid NOT NULL REFERENCES public.profiles(id), actor_name text NOT NULL, action text NOT NULL, detail text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE INDEX municipal_service_history_idx ON public.municipal_service_events(request_id,created_at,id);
CREATE TABLE public.municipal_service_pdfs (id uuid PRIMARY KEY, request_id uuid NOT NULL REFERENCES public.municipal_service_requests(id), municipality_id uuid NOT NULL REFERENCES public.municipalities(id), author_id uuid NOT NULL REFERENCES public.profiles(id), filename text NOT NULL, object_key text NOT NULL UNIQUE, sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'), size_bytes int NOT NULL CHECK(size_bytes BETWEEN 6 AND 3000000), created_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE public.municipal_registry_audit (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), municipality_id uuid NOT NULL REFERENCES public.municipalities(id), property_id uuid NOT NULL REFERENCES public.properties(id), actor_id uuid NOT NULL REFERENCES public.profiles(id), source text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE public.municipal_service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_service_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_service_pdfs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.municipal_registry_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.municipal_service_requests,public.municipal_service_events,public.municipal_service_pdfs,public.municipal_registry_audit FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION public.municipal_service_v1(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public','private' SET row_security TO 'off' AS $f$
DECLARE p public.profiles%rowtype; d public.municipal_service_requests%rowtype; prop public.properties%rowtype; dep text; mode text; rows jsonb; note text; next_status text; kind_value text; pid uuid; rid uuid; f public.municipal_service_pdfs%rowtype; sz int; nm text; search text; off int; can_edit boolean; external boolean; pr uuid; 
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 SELECT upper(code) INTO dep FROM public.departments WHERE id=p.department_id AND municipality_id=m AND is_active;
 external:=p.role IN ('profissional_externo','property_owner','proprietario_consulta');
 mode:=CASE WHEN p.role='prefeitura_admin' THEN 'admin' WHEN external THEN 'externo' WHEN dep='FISC' AND p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor') THEN 'fiscal' WHEN dep='IPTU' AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor','fiscal') THEN 'cadastro' WHEN dep='PROT' AND p.role IN ('setor_intersetorial','prefeitura_supervisor') THEN 'protocolo' ELSE 'none' END;
 IF mode='none' THEN RAISE EXCEPTION 'Unidade não habilitada para este serviço.' USING ERRCODE='42501';END IF;
 search:=left(btrim(coalesce(payload->>'search','')),100);off:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));
 IF a='context' THEN RETURN jsonb_build_object('mode',mode,'fiscal',EXISTS(SELECT 1 FROM public.departments WHERE municipality_id=m AND code='FISC' AND is_active),'cadastro',EXISTS(SELECT 1 FROM public.departments WHERE municipality_id=m AND code='IPTU' AND is_active));END IF;
 IF a='list' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO rows FROM (SELECT r.id,r.kind,r.number,r.year,r.status,r.applicant,r.address,r.inscription,r.updated_at FROM public.municipal_service_requests r WHERE r.municipality_id=m AND (mode='admin' OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode='fiscal' AND (r.status='fiscalizacao' OR (r.status<>'rascunho' AND r.fiscal_report IS NOT NULL))) OR (mode='cadastro' AND (r.status='cadastro' OR (r.status<>'rascunho' AND r.registry_report IS NOT NULL)))) AND (search='' OR position(lower(search) IN lower(concat_ws(' ',r.number,r.year,r.applicant,r.address,r.inscription)))>0) ORDER BY r.updated_at DESC,r.id LIMIT 30 OFFSET off) x;
 RETURN jsonb_build_object('rows',rows);END IF;
 IF a='registry' OR a='register_property' THEN
 IF mode NOT IN ('cadastro','admin') OR (a='register_property' AND mode<>'cadastro') THEN RAISE EXCEPTION 'Cadastro imobiliário restrito.' USING ERRCODE='42501';END IF;
 IF a='registry' THEN
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO rows FROM (SELECT id,iptu_code,address,registry_code,lot,block FROM public.properties WHERE municipality_id=m AND length(search)>=2 AND position(lower(search) IN lower(concat_ws(' ',iptu_code,address,registry_code)))>0 ORDER BY iptu_code,id LIMIT 30 OFFSET off) x;RETURN jsonb_build_object('rows',rows);END IF;
 note:=btrim(coalesce(payload->>'source',''));nm:=btrim(coalesce(payload->>'inscription',''));
 IF length(note)<5 OR length(nm) NOT BETWEEN 2 AND 100 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 THEN RAISE EXCEPTION 'Informe inscrição, endereço e fonte cadastral conferida.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('property-registry:'||m::text,0));
 IF EXISTS(SELECT 1 FROM public.properties WHERE municipality_id=m AND lower(btrim(iptu_code))=lower(nm)) THEN RAISE EXCEPTION 'Inscrição já cadastrada. Consulte o registro existente.';END IF;
 INSERT INTO public.properties(tenant_id,municipality_id,iptu_code,address,registry_code,lot,block) VALUES(m,m,nm,btrim(payload->>'address'),nullif(btrim(payload->>'registryCode'),''),nullif(btrim(payload->>'lot'),''),nullif(btrim(payload->>'block'),'')) RETURNING * INTO prop;
 INSERT INTO public.municipal_registry_audit(municipality_id,property_id,actor_id,source) VALUES(m,prop.id,p.id,note);
 RETURN jsonb_build_object('property',to_jsonb(prop));END IF;
 IF a='create' THEN
 kind_value:=payload->>'kind';
 IF mode NOT IN ('protocolo','externo') OR kind_value NOT IN ('numeracao','vistoria') OR (kind_value='vistoria' AND mode<>'protocolo') THEN RAISE EXCEPTION 'Abertura não autorizada.' USING ERRCODE='42501';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN external THEN 'module:Acesso externo' ELSE 'module:Protocolo digital' END,0);
 IF length(btrim(coalesce(payload->>'applicant',''))) NOT BETWEEN 3 AND 200 OR length(btrim(coalesce(payload->>'address',''))) NOT BETWEEN 5 AND 500 OR length(coalesce(payload->>'inscription',''))>100 OR length(coalesce(payload->>'notes',''))>5000 THEN RAISE EXCEPTION 'Confira os dados do requerimento.';END IF;
 pr:=nullif(payload->>'processId','')::uuid;
 IF pr IS NOT NULL AND (mode<>'protocolo' OR kind_value<>'vistoria' OR NOT EXISTS(SELECT 1 FROM public.processes x WHERE x.id=pr AND x.municipality_id=m AND public.has_process_access(x.id))) THEN RAISE EXCEPTION 'Projeto fora do escopo.' USING ERRCODE='42501';END IF;
 INSERT INTO public.municipal_service_requests(municipality_id,author_id,kind,applicant,address,inscription,notes,process_id) VALUES(m,p.id,kind_value,btrim(payload->>'applicant'),btrim(payload->>'address'),btrim(coalesce(payload->>'inscription','')),btrim(coalesce(payload->>'notes','')),pr) RETURNING * INTO d;
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'rascunho','Requerimento criado.');
 RETURN jsonb_build_object('request',to_jsonb(d));END IF;
 rid:=(payload->>'id')::uuid;
 SELECT * INTO d FROM public.municipal_service_requests r WHERE r.id=rid AND r.municipality_id=m AND (mode='admin' OR (mode='externo' AND r.author_id=p.id) OR (mode='protocolo' AND (r.status<>'rascunho' OR r.author_id=p.id)) OR (mode='fiscal' AND (r.status='fiscalizacao' OR (r.status<>'rascunho' AND r.fiscal_report IS NOT NULL))) OR (mode='cadastro' AND (r.status='cadastro' OR (r.status<>'rascunho' AND r.registry_report IS NOT NULL)))) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Requerimento fora do escopo.' USING ERRCODE='42501';END IF;
 can_edit:=d.status IN ('rascunho','pendencia') AND (d.author_id=p.id OR (mode='protocolo' AND d.status='pendencia')) AND mode IN ('protocolo','externo');
 IF a='detail' THEN RETURN jsonb_build_object('request',to_jsonb(d),'canEdit',can_edit,'events',(SELECT coalesce(jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id),'[]') FROM public.municipal_service_events e WHERE request_id=d.id),'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',att.id,'filename',att.filename,'size_bytes',att.size_bytes,'sha256',att.sha256) ORDER BY att.created_at,att.id),'[]') FROM public.municipal_service_pdfs att WHERE att.request_id=d.id));END IF;
 IF a='read' THEN SELECT * INTO f FROM public.municipal_service_pdfs WHERE id=(payload->>'attachmentId')::uuid AND request_id=d.id AND municipality_id=m;IF f.id IS NULL THEN RAISE EXCEPTION 'PDF fora do escopo.' USING ERRCODE='42501';END IF;RETURN to_jsonb(f);END IF;
 IF a IN ('authorize_upload','register') THEN
 IF NOT can_edit AND NOT (mode='fiscal' AND d.status='fiscalizacao') AND NOT (mode='cadastro' AND d.status='cadastro') THEN RAISE EXCEPTION 'Anexo não autorizado nesta etapa.' USING ERRCODE='42501';END IF;
 sz:=(payload->>'sizeBytes')::int;nm:=btrim(coalesce(payload->>'filename',''));IF sz IS NULL OR sz NOT BETWEEN 6 AND 3000000 OR length(nm) NOT BETWEEN 1 AND 180 OR nm !~* '[.]pdf$' OR nm ~ '[[:cntrl:]/]' OR position(chr(92) in nm)>0 THEN RAISE EXCEPTION 'PDF inválido.';END IF;
 IF (SELECT count(*) FROM public.municipal_service_pdfs WHERE request_id=d.id)>=20 THEN RAISE EXCEPTION 'Limite de 20 PDFs.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(m::text,7132026));
 PERFORM public.assert_municipality_entitlement_v1(m,'storage_bytes',(SELECT coalesce(sum(size_bytes),0) FROM public.municipal_service_pdfs WHERE municipality_id=m)+sz);
 IF a='authorize_upload' THEN RETURN jsonb_build_object('ok',true);END IF;
 IF coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Armazenamento não confirmado.' USING ERRCODE='42501';END IF;
 pid:=(payload->>'attachmentId')::uuid;
 IF pid IS NULL OR payload->>'objectKey' IS DISTINCT FROM 'municipalities/'||m::text||'/service-pdfs/'||d.id::text||'/'||pid::text||'.pdf' OR coalesce(payload->>'sha256','') !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Referência inválida.';END IF;
 INSERT INTO public.municipal_service_pdfs(id,request_id,municipality_id,author_id,filename,object_key,sha256,size_bytes) VALUES(pid,d.id,m,p.id,nm,payload->>'objectKey',payload->>'sha256',sz);
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,'anexo',nm);
 RETURN jsonb_build_object('ok',true,'id',pid);END IF;
 note:=btrim(coalesce(payload->>'note',''));
 IF a='submit' AND can_edit THEN
 IF NOT EXISTS(SELECT 1 FROM public.municipal_service_pdfs WHERE request_id=d.id) THEN RAISE EXCEPTION 'Anexe a documentação do requerimento antes de protocolar.';END IF;
 IF d.number IS NULL THEN
 PERFORM pg_advisory_xact_lock(hashtextextended('municipal-service:'||m::text||':'||d.year::text,0));
 SELECT coalesce(max(number),0)+1 INTO d.number FROM public.municipal_service_requests WHERE municipality_id=m AND year=d.year;
 END IF;
 next_status:='triagem';note:='Requerimento protocolado para triagem.';
 ELSIF mode='protocolo' AND d.status='triagem' AND a IN ('fiscal','cadastro','pendencia') THEN
 IF a='cadastro' AND d.kind<>'numeracao' THEN RAISE EXCEPTION 'Vistoria deve seguir à Fiscalização.';END IF;
 IF a='fiscal' AND NOT EXISTS(SELECT 1 FROM public.departments WHERE municipality_id=m AND code='FISC' AND is_active) THEN RAISE EXCEPTION 'Ative a Fiscalização no organograma.';END IF;
 IF a='cadastro' AND NOT EXISTS(SELECT 1 FROM public.departments WHERE municipality_id=m AND code='IPTU' AND is_active) THEN RAISE EXCEPTION 'Ative Cadastro Imobiliário/IPTU.';END IF;
 next_status:=CASE a WHEN 'fiscal' THEN 'fiscalizacao' ELSE a END;
 ELSIF mode='fiscal' AND d.status='fiscalizacao' AND a='report' THEN
 IF d.kind='numeracao' AND NOT EXISTS(SELECT 1 FROM public.departments WHERE municipality_id=m AND code='IPTU' AND is_active) THEN RAISE EXCEPTION 'Ative Cadastro Imobiliário/IPTU.';END IF;
 d.fiscal_report:=note;next_status:=CASE d.kind WHEN 'numeracao' THEN 'cadastro' ELSE 'retorno' END;
 ELSIF mode='cadastro' AND d.status='cadastro' AND a='verify' THEN
 SELECT * INTO prop FROM public.properties WHERE id=(payload->>'propertyId')::uuid AND municipality_id=m AND length(btrim(iptu_code))>0;
 IF prop.id IS NULL OR length(btrim(coalesce(payload->>'number',''))) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Selecione inscrição conferida e informe a numeração validada.';END IF;
 d.property_id:=prop.id;d.inscription:=prop.iptu_code;d.proposed_number:=btrim(payload->>'number');d.registry_report:=note;next_status:='retorno';
 ELSIF mode='protocolo' AND d.status='retorno' AND a IN ('complete','reject') THEN
 IF a='complete' AND ((d.kind='numeracao' AND (d.property_id IS NULL OR d.proposed_number IS NULL OR d.registry_report IS NULL)) OR (d.kind='vistoria' AND d.fiscal_report IS NULL)) THEN RAISE EXCEPTION 'Parecer obrigatório ausente.';END IF;
 d.decision:=note;next_status:=CASE a WHEN 'complete' THEN 'concluido' ELSE 'indeferido' END;
 ELSE RAISE EXCEPTION 'Movimentação não autorizada para esta unidade e etapa.' USING ERRCODE='42501';END IF;
 IF length(note) NOT BETWEEN 5 AND 5000 THEN RAISE EXCEPTION 'Registre a justificativa ou parecer.';END IF;
 UPDATE public.municipal_service_requests SET number=d.number,status=next_status,property_id=d.property_id,inscription=d.inscription,proposed_number=d.proposed_number,fiscal_report=d.fiscal_report,registry_report=d.registry_report,decision=d.decision,updated_at=clock_timestamp() WHERE id=d.id RETURNING * INTO d;
 INSERT INTO public.municipal_service_events(request_id,municipality_id,actor_id,actor_name,action,detail) VALUES(d.id,m,p.id,p.full_name,a,note);
 RETURN jsonb_build_object('request',to_jsonb(d));
END $f$;
REVOKE ALL ON FUNCTION public.municipal_service_v1(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_service_v1(uuid,text,jsonb) TO authenticated;
COMMIT;
