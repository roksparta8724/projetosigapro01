-- V256: expose only public readiness, and bind a Pix payer's email without
-- requiring or overwriting a boleto correspondence address. No bill is issued.
BEGIN;
CREATE OR REPLACE FUNCTION public.get_active_municipal_collection_configuration_v1(_municipality_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $function$
DECLARE c public.municipal_collection_configurations; bank_ready boolean:=false;
BEGIN
 IF public.current_profile_id() IS NULL OR NOT (public.is_master() OR public.has_tenant_access(_municipality_id)) THEN
 RAISE EXCEPTION 'Sem acesso à modalidade de arrecadação desta Prefeitura'; END IF;
 SELECT * INTO c FROM public.municipal_collection_configurations WHERE municipality_id=_municipality_id AND status='active' ORDER BY version DESC LIMIT 1;
 IF c.id IS NULL THEN RETURN jsonb_build_object('municipality_id',_municipality_id,'mode','sigapro','status','not_configured','enabled',false,'bank_ready',false); END IF;
 IF c.mode='sigapro' AND c.environment='production' THEN
   SELECT EXISTS(SELECT 1 FROM public.municipal_payment_provider_connections p
   WHERE p.municipality_id=_municipality_id AND p.provider='mercado_pago' AND p.environment='production'
     AND p.status='active' AND p.last_test_status='ok' AND p.credentials_ciphertext IS NOT NULL AND p.webhook_secret_ciphertext IS NOT NULL) INTO bank_ready;
 END IF;
 RETURN jsonb_build_object('municipality_id',_municipality_id,'mode',c.mode,'status',c.status,'enabled',true,'supplier_code',c.supplier_code,
 'supplier_name',c.supplier_name,'integration_type',c.integration_type,'version',c.version,'environment',c.environment,'bank_ready',bank_ready);
END $function$;
REVOKE ALL ON FUNCTION public.get_active_municipal_collection_configuration_v1(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_municipal_collection_configuration_v1(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.bind_payment_guide_pix_payer_v256(_municipality_id uuid,_guide_code text,_email text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public' SET row_security TO 'off' AS $pixpayer$
DECLARE g public.payment_guides%rowtype; ctx jsonb; email_value text; target_party_id uuid;
BEGIN
 SELECT * INTO STRICT g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code FOR UPDATE;
 ctx:=public.get_payment_guide_payer_v251(_municipality_id,_guide_code);
 IF ctx->>'bankReady' IS DISTINCT FROM 'true' OR g.provider_environment='test'
   OR (g.provider_issue_method IS NOT NULL AND g.provider_issue_method<>'pix')
 THEN RAISE EXCEPTION 'Pix oficial indisponível para esta guia'; END IF;
 email_value:=lower(btrim(coalesce(_email,'')));
 IF length(email_value)>120 OR email_value !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]{2,}$' OR email_value ~ '[[:cntrl:]]'
 THEN RAISE EXCEPTION 'Informe um e-mail válido do titular para gerar o Pix'; END IF;
 SELECT pp.id INTO STRICT target_party_id FROM public.process_parties pp WHERE pp.process_id=g.process_id AND pp.tenant_id=_municipality_id AND pp.party_type='proprietario';
 UPDATE public.payment_guides SET owner_name_snapshot=coalesce(nullif(btrim(owner_name_snapshot),''),ctx->>'payerName'),
   owner_document_snapshot=coalesce(nullif(btrim(owner_document_snapshot),''),ctx->>'payerDocument')
 WHERE id=g.id RETURNING * INTO g;
 -- Preserve a confirmed address belonging to this same taxpayer and never
 -- substitute a construction address or an address belonging to another CPF.
 UPDATE public.process_party_private_data SET billing_contact=
   (CASE WHEN billing_contact->>'ownerDocument'=ctx->>'payerDocument' THEN billing_contact ELSE '{}'::jsonb END)
   ||jsonb_build_object('ownerDocument',ctx->>'payerDocument','email',email_value),updated_at=now()
 WHERE party_id=target_party_id AND process_id=g.process_id AND tenant_id=_municipality_id;
 RETURN to_jsonb(g);
END $pixpayer$;
REVOKE ALL ON FUNCTION public.bind_payment_guide_pix_payer_v256(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bind_payment_guide_pix_payer_v256(uuid,text,text) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
