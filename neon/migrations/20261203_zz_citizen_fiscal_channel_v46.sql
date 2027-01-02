-- Separate citizen correspondence from signed official documents and technical projects.
BEGIN;
CREATE TABLE IF NOT EXISTS private.citizen_fiscal_cases_v46(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 author_id uuid NOT NULL REFERENCES public.profiles(id),
 unit_id uuid NOT NULL REFERENCES public.departments(id),
 request_key uuid NOT NULL,
 number bigint GENERATED ALWAYS AS IDENTITY,
 subject text NOT NULL CHECK(length(subject) BETWEEN 3 AND 160),
 address text NOT NULL CHECK(length(address) BETWEEN 5 AND 500),
 body text NOT NULL CHECK(length(body) BETWEEN 10 AND 10000),
 status text NOT NULL DEFAULT 'recebida' CHECK(status IN ('recebida','em_analise','respondida','concluida')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(municipality_id,author_id,request_key)
);
CREATE INDEX IF NOT EXISTS citizen_fiscal_queue_v46 ON private.citizen_fiscal_cases_v46(municipality_id,unit_id,updated_at DESC,id);
CREATE INDEX IF NOT EXISTS citizen_fiscal_author_v46 ON private.citizen_fiscal_cases_v46(municipality_id,author_id,updated_at DESC,id);
CREATE TABLE IF NOT EXISTS private.citizen_fiscal_events_v46(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL REFERENCES private.citizen_fiscal_cases_v46(id),
 actor_id uuid NOT NULL REFERENCES public.profiles(id),
 action text NOT NULL CHECK(action IN ('recebida','em_analise','respondida','concluida','complemento')),
 body text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS citizen_fiscal_events_case_v46 ON private.citizen_fiscal_events_v46(case_id,created_at,id);
ALTER TABLE private.citizen_fiscal_cases_v46 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.citizen_fiscal_events_v46 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.citizen_fiscal_cases_v46,private.citizen_fiscal_events_v46 FROM PUBLIC,authenticated;

CREATE OR REPLACE FUNCTION public.citizen_fiscal_channel_v46(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $fn$
DECLARE p public.profiles%rowtype; d private.citizen_fiscal_cases_v46%rowtype; external boolean; fiscal boolean; unit uuid; units int; subj text; addr text; msg text; v_request_key uuid; off int; rid uuid; rows jsonb; next_status text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF p.id IS NULL OR p.municipality_id IS DISTINCT FROM m OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Acesso municipal não autorizado.' USING ERRCODE='42501'; END IF;
 external:=p.role IN ('profissional_externo','property_owner','proprietario_consulta');
 fiscal:=p.role IN ('fiscal','setor_intersetorial','prefeitura_supervisor') AND EXISTS(SELECT 1 FROM public.departments t WHERE t.id=p.department_id AND t.municipality_id=m AND t.is_active AND upper(t.code)='FISC');
 IF NOT(external OR fiscal) THEN RAISE EXCEPTION 'Canal exclusivo da Fiscalização e do público externo.' USING ERRCODE='42501'; END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,CASE WHEN external THEN 'module:Acesso externo' ELSE 'module:Analise tecnica' END,0);
 SELECT count(*),(array_agg(id ORDER BY id))[1] INTO units,unit FROM public.departments WHERE municipality_id=m AND is_active AND upper(code)='FISC';
 IF a='context' THEN RETURN jsonb_build_object('mode',CASE WHEN external THEN 'external' ELSE 'fiscal' END,'ready',units=1,'unit','Fiscalização'); END IF;
 IF a='list' THEN
 off:=greatest(0,least(100000,coalesce((payload->>'offset')::int,0)));
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO rows FROM (SELECT c.id,c.number,c.subject,c.address,c.status,c.created_at,c.updated_at FROM private.citizen_fiscal_cases_v46 c WHERE c.municipality_id=m AND ((external AND c.author_id=p.id) OR (fiscal AND c.unit_id=p.department_id)) ORDER BY c.updated_at DESC,c.id LIMIT 31 OFFSET off) x;
 RETURN jsonb_build_object('rows',rows); END IF;
 IF a='create' THEN
 IF NOT external OR units<>1 THEN RAISE EXCEPTION 'Fiscalização indisponível para novo atendimento.' USING ERRCODE='42501';END IF;
 subj:=btrim(coalesce(payload->>'subject',''));addr:=btrim(coalesce(payload->>'address',''));msg:=btrim(coalesce(payload->>'body',''));v_request_key:=(payload->>'requestKey')::uuid;
 IF v_request_key IS NULL OR length(subj) NOT BETWEEN 3 AND 160 OR length(addr) NOT BETWEEN 5 AND 500 OR length(msg) NOT BETWEEN 10 AND 10000 THEN RAISE EXCEPTION 'Confira assunto, local e descrição.';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('citizen-fiscal:'||m::text||':'||p.id::text||':'||v_request_key::text,0));
 SELECT * INTO d FROM private.citizen_fiscal_cases_v46 c WHERE c.municipality_id=m AND c.author_id=p.id AND c.request_key=v_request_key;
 IF d.id IS NOT NULL THEN
 IF d.subject<>subj OR d.address<>addr OR d.body<>msg THEN RAISE EXCEPTION 'A solicitação já foi registrada com outros dados.';END IF;
 RETURN jsonb_build_object('id',d.id,'number',d.number,'status',d.status);END IF;
 INSERT INTO private.citizen_fiscal_cases_v46(municipality_id,author_id,unit_id,request_key,subject,address,body) VALUES(m,p.id,unit,v_request_key,subj,addr,msg) RETURNING * INTO d;
 INSERT INTO private.citizen_fiscal_events_v46(case_id,actor_id,action) VALUES(d.id,p.id,'recebida');
 RETURN jsonb_build_object('id',d.id,'number',d.number,'status',d.status);END IF;
 rid:=(payload->>'id')::uuid;
 SELECT * INTO d FROM private.citizen_fiscal_cases_v46 c WHERE c.id=rid AND c.municipality_id=m AND ((external AND c.author_id=p.id) OR (fiscal AND c.unit_id=p.department_id)) FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Atendimento fora do escopo.' USING ERRCODE='42501';END IF;
 IF a='detail' THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',e.id,'action',e.action,'body',e.body,'created_at',e.created_at,'actor',CASE WHEN e.actor_id=d.author_id THEN 'Solicitante' ELSE 'Fiscalização' END) ORDER BY e.created_at,e.id),'[]'::jsonb) INTO rows FROM private.citizen_fiscal_events_v46 e WHERE e.case_id=d.id;
 RETURN jsonb_build_object('case',jsonb_build_object('id',d.id,'number',d.number,'subject',d.subject,'address',d.address,'body',d.body,'status',d.status,'created_at',d.created_at,'unit','Fiscalização','author_name',(SELECT full_name FROM public.profiles WHERE id=d.author_id AND municipality_id=m)),'events',rows);END IF;
 IF d.status='concluida' THEN RAISE EXCEPTION 'Atendimento concluído.';END IF;
 msg:=btrim(coalesce(payload->>'body',''));
 IF a='complement' AND external AND length(msg) BETWEEN 3 AND 10000 THEN next_status:='complemento';
 ELSIF a='start' AND fiscal AND d.status='recebida' THEN next_status:='em_analise';
 ELSIF a='respond' AND fiscal AND length(msg) BETWEEN 3 AND 10000 THEN next_status:='respondida';
 ELSIF a='close' AND fiscal AND d.status='respondida' THEN next_status:='concluida';
 ELSE RAISE EXCEPTION 'Movimentação não autorizada ou inválida.' USING ERRCODE='42501';END IF;
 INSERT INTO private.citizen_fiscal_events_v46(case_id,actor_id,action,body) VALUES(d.id,p.id,next_status,msg);
 UPDATE private.citizen_fiscal_cases_v46 SET status=CASE WHEN next_status='complemento' THEN status ELSE next_status END,updated_at=clock_timestamp() WHERE id=d.id;
 RETURN jsonb_build_object('ok',true);
END $fn$;
REVOKE ALL ON FUNCTION public.citizen_fiscal_channel_v46(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.citizen_fiscal_channel_v46(uuid,text,jsonb) TO authenticated;

-- Per-municipality document guard. Existing historical duplicates are not rewritten.
CREATE OR REPLACE FUNCTION private.guard_municipal_document_v46() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public SET row_security=off AS $fn$
DECLARE doc text; olddoc text; 
BEGIN
 doc:=regexp_replace(coalesce(nullif(NEW.cpf_cnpj,''),NEW.cpf,''),'[^0-9]','','g');
 IF NEW.municipality_id IS NULL OR NEW.deleted_at IS NOT NULL OR length(doc) NOT IN (11,14) THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
 olddoc:=regexp_replace(coalesce(nullif(OLD.cpf_cnpj,''),OLD.cpf,''),'[^0-9]','','g');
 IF NEW.municipality_id IS NOT DISTINCT FROM OLD.municipality_id AND doc=olddoc AND OLD.deleted_at IS NULL THEN RETURN NEW;END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('municipal-document:'||NEW.municipality_id::text||':'||doc,0));
 IF EXISTS(SELECT 1 FROM public.profiles p WHERE p.municipality_id=NEW.municipality_id AND p.id IS DISTINCT FROM NEW.id AND p.deleted_at IS NULL AND regexp_replace(coalesce(nullif(p.cpf_cnpj,''),p.cpf,''),'[^0-9]','','g')=doc) THEN RAISE EXCEPTION 'CPF ou CNPJ já cadastrado nesta Prefeitura. Utilize a conta existente.' USING ERRCODE='23505';END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.guard_municipal_document_v46() FROM PUBLIC,authenticated;
DO $trigger$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.profiles'::regclass AND tgname='guard_municipal_document_v46') THEN CREATE TRIGGER guard_municipal_document_v46 BEFORE INSERT OR UPDATE OF municipality_id,cpf_cnpj,cpf,deleted_at ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_document_v46(); END IF; END $trigger$;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_external_document_municipality_v46 ON public.profiles(municipality_id,(regexp_replace(coalesce(nullif(cpf_cnpj,''),cpf,''),'[^0-9]','','g'))) WHERE municipality_id IS NOT NULL AND deleted_at IS NULL AND role IN ('profissional_externo','property_owner','proprietario_consulta') AND length(regexp_replace(coalesce(nullif(cpf_cnpj,''),cpf,''),'[^0-9]','','g')) IN (11,14);
COMMIT;