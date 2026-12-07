-- V113: enforce the existing contracted electronic signature module on write operations.
BEGIN;
CREATE OR REPLACE FUNCTION private.guard_plan_signature_module_v113()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $gate$
BEGIN
 IF TG_TABLE_NAME='signatures' THEN
   PERFORM public.assert_municipality_entitlement_v1(coalesce(new.municipality_id,new.tenant_id),'module:Assinatura',0);
 ELSIF TG_TABLE_NAME='process_signature_requests' THEN
   IF new.status='pending' AND (TG_OP='INSERT' OR old.status IS DISTINCT FROM new.status) THEN
     PERFORM public.assert_municipality_entitlement_v1(coalesce(new.municipality_id,new.tenant_id),'module:Assinatura',0);
   END IF;
 ELSIF TG_TABLE_NAME='municipal_ti_documents' THEN
   IF (new.signed_at IS NOT NULL AND (TG_OP='INSERT' OR old.signed_at IS DISTINCT FROM new.signed_at))
      OR (new.requested_signer_id IS NOT NULL AND (TG_OP='INSERT' OR old.requested_signer_id IS DISTINCT FROM new.requested_signer_id)) THEN
     PERFORM public.assert_municipality_entitlement_v1(new.municipality_id,'module:Assinatura',0);
   END IF;
 ELSIF TG_TABLE_NAME='municipal_license_policy_v97' THEN
   IF new.active THEN
     PERFORM public.assert_municipality_entitlement_v1(new.municipality_id,'module:Protocolo digital',0);
     PERFORM public.assert_municipality_entitlement_v1(new.municipality_id,'module:Analise tecnica',0);
     PERFORM public.assert_municipality_entitlement_v1(new.municipality_id,'module:Assinatura',0);
     IF new.tax_required THEN PERFORM public.assert_municipality_entitlement_v1(new.municipality_id,'module:Financeiro',0); END IF;
   END IF;
 ELSIF TG_TABLE_NAME='municipal_license_requests_v97' THEN
   IF new.status='emitido' AND (TG_OP='INSERT' OR old.status IS DISTINCT FROM new.status) THEN
     PERFORM public.assert_municipality_entitlement_v1(new.municipality_id,'module:Assinatura',0);
     IF new.tax_required THEN PERFORM public.assert_municipality_entitlement_v1(new.municipality_id,'module:Financeiro',0); END IF;
   END IF;
 END IF;
 RETURN NEW;
END $gate$;

REVOKE ALL ON FUNCTION private.guard_plan_signature_module_v113() FROM PUBLIC,authenticated,anonymous;

CREATE TRIGGER aaa_plan_signature_insert_v113 BEFORE INSERT ON public.signatures FOR EACH ROW EXECUTE FUNCTION private.guard_plan_signature_module_v113();

CREATE TRIGGER aaa_plan_signature_request_v113 BEFORE INSERT OR UPDATE OF status ON public.process_signature_requests FOR EACH ROW EXECUTE FUNCTION private.guard_plan_signature_module_v113();

CREATE TRIGGER aaa_plan_communication_signature_v113 BEFORE INSERT OR UPDATE OF signed_at,requested_signer_id ON public.municipal_ti_documents FOR EACH ROW EXECUTE FUNCTION private.guard_plan_signature_module_v113();

CREATE TRIGGER aaa_plan_license_policy_v113 BEFORE INSERT OR UPDATE OF active,tax_required ON public.municipal_license_policy_v97 FOR EACH ROW EXECUTE FUNCTION private.guard_plan_signature_module_v113();

CREATE TRIGGER aaa_plan_license_issue_v113 BEFORE INSERT OR UPDATE OF status ON public.municipal_license_requests_v97 FOR EACH ROW EXECUTE FUNCTION private.guard_plan_signature_module_v113();
COMMIT;
