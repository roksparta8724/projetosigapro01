BEGIN;
-- Commercial scope is persisted in the existing plans catalog. No price, quota,
-- municipality, department, assignment, historical document or process is overwritten.
WITH levels(code,modules) AS (VALUES
 ('plan-basic','["Alvarás de obras","Comunicação vinculada"]'::jsonb),
 ('plan-pro','["Alvarás de obras","Comunicação vinculada","Numeração predial","Fiscalização","Alvarás diversos"]'::jsonb),
 ('plan-premium','["Alvarás de obras","Comunicação vinculada","Numeração predial","Fiscalização","Alvarás diversos","Vigilância Sanitária","Habitação e REURB","Análise urbanística com IA"]'::jsonb),
 ('plan-enterprise','["Alvarás de obras","Comunicação vinculada","Numeração predial","Fiscalização","Alvarás diversos","Vigilância Sanitária","Habitação e REURB","Análise urbanística com IA","Integrações personalizadas"]'::jsonb)
)
UPDATE public.plans p SET modules_included=(
 SELECT jsonb_agg(value ORDER BY value) FROM (
  SELECT DISTINCT value FROM jsonb_array_elements_text(coalesce(p.modules_included,'[]'::jsonb)||levels.modules||'["Escopo municipal v1"]'::jsonb)
  WHERE public.normalize_plan_module_key_v1(value)<>public.normalize_plan_module_key_v1('Gestão documental geral')
 ) AS unique_modules
),updated_at=clock_timestamp()
FROM levels WHERE p.code=levels.code AND p.is_active
AND NOT coalesce(p.modules_included,'[]'::jsonb) @> '["Escopo municipal v1"]'::jsonb;

-- Contract check uses the authoritative existing function, not the browser.
CREATE OR REPLACE FUNCTION private.guard_municipal_product_scope_v158()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,private SET row_security TO off AS $guard$
DECLARE module_name text; linked_process uuid;
BEGIN
 IF TG_TABLE_NAME='municipal_ti_documents' THEN
  IF TG_OP='UPDATE' THEN
   IF OLD.process_id IS NOT DISTINCT FROM NEW.process_id AND OLD.parent_id IS NOT DISTINCT FROM NEW.parent_id THEN RETURN NEW; END IF;
  END IF;
  -- Historical records remain readable/signable; new documents cannot become
  -- free-standing documentary expedients, including continuations.
  IF NEW.parent_id IS NOT NULL THEN
   SELECT d.process_id INTO linked_process FROM public.municipal_ti_documents d
    WHERE d.id=NEW.parent_id AND d.municipality_id=NEW.municipality_id;
   IF linked_process IS NULL OR (NEW.process_id IS NOT NULL AND NEW.process_id<>linked_process) THEN
    RAISE EXCEPTION 'A manifestação deve manter o processo municipal do expediente original.' USING ERRCODE='42501';
   END IF;
   NEW.process_id:=linked_process;
  END IF;
  IF NEW.process_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.processes p WHERE p.id=NEW.process_id AND coalesce(p.municipality_id,p.tenant_id)=NEW.municipality_id) THEN
   RAISE EXCEPTION 'Comunicação avulsa não integra o SIGAPRO Municipal. Vincule um processo autorizado.' USING ERRCODE='42501';
  END IF;
  module_name:='Comunicação vinculada';
 ELSIF TG_TABLE_NAME='municipal_communication_replies' THEN
  IF NOT EXISTS(SELECT 1 FROM public.municipal_ti_documents d JOIN public.processes p ON p.id=d.process_id
    WHERE d.id=NEW.document_id AND d.municipality_id=NEW.municipality_id
    AND coalesce(p.municipality_id,p.tenant_id)=NEW.municipality_id) THEN
   RAISE EXCEPTION 'Novas manifestações exigem comunicação vinculada a processo municipal.' USING ERRCODE='42501';
  END IF;
  module_name:='Comunicação vinculada';
 ELSIF TG_TABLE_NAME='municipal_service_requests' THEN
  module_name:=CASE NEW.kind WHEN 'numeracao' THEN 'Numeração predial' WHEN 'vistoria' THEN 'Fiscalização' END;
 ELSIF TG_TABLE_NAME='municipal_license_requests_v97' THEN
  module_name:=CASE WHEN NEW.kind='sanitaria' THEN 'Vigilância Sanitária' ELSE 'Alvarás diversos' END;
 ELSIF TG_TABLE_NAME='municipal_reurb_cases_v157' THEN
  module_name:='Habitação e REURB';
 END IF;
 IF module_name IS NULL THEN RAISE EXCEPTION 'Módulo municipal não identificado.' USING ERRCODE='42501'; END IF;
 PERFORM public.assert_municipality_entitlement_v1(NEW.municipality_id,'module:Escopo municipal v1',0);
 PERFORM public.assert_municipality_entitlement_v1(NEW.municipality_id,'module:'||module_name,0);
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION private.guard_municipal_product_scope_v158() FROM PUBLIC;

CREATE OR REPLACE TRIGGER trg_municipal_product_scope_docs_v158
 BEFORE INSERT OR UPDATE OF process_id,parent_id ON public.municipal_ti_documents
 FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_product_scope_v158();
CREATE OR REPLACE TRIGGER trg_municipal_product_scope_replies_v158
 BEFORE INSERT ON public.municipal_communication_replies
 FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_product_scope_v158();
CREATE OR REPLACE TRIGGER trg_municipal_product_scope_services_v158
 BEFORE INSERT ON public.municipal_service_requests
 FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_product_scope_v158();
CREATE OR REPLACE TRIGGER trg_municipal_product_scope_licenses_v158
 BEFORE INSERT ON public.municipal_license_requests_v97
 FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_product_scope_v158();
CREATE OR REPLACE TRIGGER trg_municipal_product_scope_reurb_v158
 BEFORE INSERT ON public.municipal_reurb_cases_v157
 FOR EACH ROW EXECUTE FUNCTION private.guard_municipal_product_scope_v158();
COMMIT;
