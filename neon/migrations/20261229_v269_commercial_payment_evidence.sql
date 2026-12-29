-- V269: indicadores de prontidão não confundem configuração, emissão e liquidação.
CREATE OR REPLACE FUNCTION public.get_municipal_commercial_readiness_v1(_municipality_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE
  _provider record;
  _collection record;
  _mp_paid integer := 0;
  _pix_api_paid integer := 0;
  _pix_manual_paid integer := 0;
  _pix_issued integer := 0;
  _law_evidence integer := 0;
  _active_rules integer := 0;
  _analyst_signatures integer := 0;
  _director_signatures integer := 0;
  _bank_active boolean := false;
  _bank_test_current boolean := false;
BEGIN
  IF _municipality_id IS NULL OR public.can_read_municipal_collection_v1(_municipality_id) IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Sem acesso as evidencias de liberacao da Prefeitura';
  END IF;
  SELECT p.provider,p.environment,p.status,p.last_test_status,
      (p.credentials_ciphertext IS NOT NULL) AS has_credentials,
      (p.webhook_secret_ciphertext IS NOT NULL) AS has_webhook,
      (p.last_tested_at BETWEEN now()-interval '24 hours' AND now()+interval '5 minutes'
       AND p.verified_test_digest IS NOT NULL
       AND p.verified_test_digest = encode(extensions.digest(p.credentials_ciphertext,'sha256'),'hex')||':'||encode(extensions.digest(coalesce(p.webhook_secret_ciphertext,''),'sha256'),'hex')) AS current_verified_test
    INTO _provider
  FROM public.municipal_payment_provider_connections p
  WHERE p.municipality_id=_municipality_id;
  _bank_test_current := coalesce(_provider.current_verified_test,false);
  _bank_active := coalesce(
    _provider.provider='mercado_pago' AND
    _provider.environment='production' AND
    _provider.status='active' AND
    _provider.last_test_status='ok' AND
    _provider.has_credentials AND
    _provider.has_webhook AND _bank_test_current,
    false
  );
  SELECT c.mode,c.environment,c.status,c.version,c.integration_type
    INTO _collection
  FROM public.municipal_collection_configurations c
  WHERE c.municipality_id=_municipality_id
    AND c.status='active'
  ORDER BY c.version DESC LIMIT 1;

  -- Historical proof only: original metadata must match the exact signed,
  -- re-queried, credited receipt. Never count a charge or manual status alone.
  SELECT count(*) INTO _mp_paid
  FROM public.payment_guides g
  WHERE g.municipality_id=_municipality_id AND g.tenant_id=_municipality_id
    AND g.paid IS TRUE AND g.bank_authenticated_at IS NOT NULL
    AND g.provider_environment='production' AND g.payment_provider='mercado_pago'
    AND g.original_pdf_sha256 ~ '^[a-f0-9]{64}$'
    AND g.original_pdf_key = 'municipalities/'||g.municipality_id||'/processes/'||g.process_id||'/dam-originals/'||g.id||'/'||g.original_pdf_sha256||'.pdf'
    AND EXISTS (
      SELECT 1 FROM public.mp_prod_settlement_evidence_v1 e
      JOIN public.mp_prod_signed_order_receipts_v1 r ON r.id=e.receipt_id
      WHERE e.guide_id=g.id AND e.municipality_id=g.municipality_id
        AND e.provider_order_id=g.bank_reference AND e.provider_payment_id=g.bank_payment_id
        AND e.credited_amount=g.amount AND e.currency='BRL'
        AND e.original_pdf_key=g.original_pdf_key AND e.original_pdf_sha256=g.original_pdf_sha256
        AND r.guide_id=g.id AND r.municipality_id=g.municipality_id
        AND r.order_id=e.provider_order_id AND r.payment_id=e.provider_payment_id
        AND r.signature_verified IS TRUE AND r.provider_fetch_succeeded IS TRUE
        AND r.verified_paid_amount=g.amount AND r.currency='BRL'
        AND r.provider_status='processed' AND r.provider_status_detail='accredited'
        AND r.transaction_status='processed' AND r.transaction_status_detail='accredited'
    );

  -- Pix by key issues an actual payable instrument, but only an authenticated
  -- API receipt may count as automatic bank evidence. Manual reconciliation
  -- is displayed separately and is not automatic settlement.
  WITH pix AS (
    SELECT g.id,g.paid,g.amount,g.original_pdf_sha256,x.end_to_end_id,x.confirmed_by,
      x.confirmed_at,x.received_at,x.api_receipt_id,x.txid
    FROM public.payment_guides g
    JOIN sigapro_private.caixa_pix_v260 x ON x.guide_id=g.id
      AND x.municipality_id=g.municipality_id AND x.process_id=g.process_id
      AND x.amount=g.amount AND x.payload=g.pix_code
    WHERE g.municipality_id=_municipality_id AND g.tenant_id=_municipality_id
      AND g.provider_environment='production' AND g.payment_provider='caixa_pix_chave'
      AND g.original_pdf_sha256 ~ '^[a-f0-9]{64}$'
      AND g.original_pdf_key = 'municipalities/'||g.municipality_id||'/processes/'||g.process_id||'/dam-originals/'||g.id||'/'||g.original_pdf_sha256||'.pdf'
  )
  SELECT count(*),
    count(*) FILTER (WHERE p.paid IS TRUE AND p.confirmed_by IS NOT NULL
      AND p.confirmed_at IS NOT NULL AND p.received_at IS NOT NULL AND p.end_to_end_id IS NOT NULL
      AND p.api_receipt_id IS NULL),
    count(*) FILTER (WHERE p.paid IS TRUE AND p.confirmed_by IS NULL AND p.confirmed_at IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM sigapro_private.pix_api_receipts_v264 r
        JOIN sigapro_private.pix_api_connections_v264 c ON c.id=r.connection_id
          AND c.municipality_id=r.municipality_id
        WHERE r.id=p.api_receipt_id AND r.guide_id=p.id AND r.municipality_id=_municipality_id
          AND r.end_to_end_id=p.end_to_end_id AND r.txid=p.txid
          AND r.amount=p.amount AND r.received_at=p.received_at
          AND r.original_pdf_sha256=p.original_pdf_sha256
          AND c.environment='production'
      ))
    INTO _pix_issued,_pix_manual_paid,_pix_api_paid
  FROM pix p;

  SELECT count(*) INTO _law_evidence
  FROM public.urban_legal_evidence_catalog e
  WHERE e.municipality_id=_municipality_id
    AND e.confirmed_by_profile_id IS NOT NULL
    AND e.document_sha256 ~ '^[a-f0-9]{64}$'
    AND e.page_number>0
    AND length(btrim(coalesce(e.excerpt,'')))>=12
    AND e.document_title !~* '(^|[ _-])(qa|fictici[ao]|teste)([ _-]|$)';

  -- Do not treat any synthetic QA zone or fake legal reference as official.
  SELECT count(*) INTO _active_rules
  FROM public.urban_regulation_versions v
  WHERE v.municipality_id=_municipality_id
    AND v.status='active'
    AND v.activated_by_profile_id IS NOT NULL
    AND v.effective_from<=current_date
    AND v.zone_code !~* '^QA([_-]|$)'
    AND (CASE WHEN jsonb_typeof(v.rules)='array' THEN jsonb_array_length(v.rules)>0 ELSE false END)
    AND v.rules::text !~* '(lei ficticia|qa sem validade legal|synthetic fixture)';

  -- Historical signed evidence is NOT a new end-to-end municipal acceptance.
  SELECT count(*) FILTER(WHERE s.signer_slot='analise_tecnica'),
         count(*) FILTER(WHERE s.signer_slot='diretoria')
    INTO _analyst_signatures,_director_signatures
  FROM public.signatures s
  WHERE s.municipality_id=_municipality_id
    AND s.status::text='concluido'
    AND s.signed_at IS NOT NULL
    AND s.auth_method='password_reauth'
    AND s.reauthenticated_at IS NOT NULL
    AND s.evidence_version>=4
    AND s.document_hash ~ '^[a-f0-9]{64}$';

  RETURN jsonb_build_object(
    'kind','sigapro.municipal.commercial-readiness.v1',
    'municipalityId',_municipality_id,
    'checkedAt',now(),
    'financialProvider',jsonb_build_object(
      'provider',coalesce(_provider.provider,'not_configured'),
      'environment',coalesce(_provider.environment,'not_configured'),
      'activeAndTestedForProduction',_bank_active,
      'currentCredentialTestVerified',_bank_test_current
    ),
    'municipalCollection',jsonb_build_object(
      'mode',coalesce(_collection.mode,'not_configured'),
      'environment',coalesce(_collection.environment,'not_configured'),
      'active',coalesce(_collection.status='active',false),
      'integrationType',coalesce(_collection.integration_type,'not_configured'),
      'controlledImportActive',coalesce(
        _collection.mode='municipal_system' AND
        _collection.environment='production' AND
        _collection.status='active' AND
        _collection.integration_type='controlled_import',false)
    ),
    'bankAuthenticatedOriginalsProduction',_mp_paid+_pix_api_paid,
    'paymentEvidence',jsonb_build_object(
      'mercadoPagoSettled',_mp_paid,
      'caixaPixIssued',_pix_issued,
      'caixaPixManualSettled',_pix_manual_paid,
      'caixaPixApiSettled',_pix_api_paid
    ),
    'officialLegalEvidenceCount',_law_evidence,
    'activatedNonFixtureUrbanRules',_active_rules,
    'historicalAnalystSignatures',_analyst_signatures,
    'historicalDirectorSignatures',_director_signatures,
    'independentR2ByteAuditVerified',false,
    'newAuthenticatedEndToEndVerified',false,
    'officialMunicipalAcceptanceVerified',false,
    'commercialReleaseCertified',false,
    'note','Indicadores documentais restritos a esta Prefeitura; nao substituem comprovante do banco, recuperacao real do arquivo R2, assinatura municipal vigente ou aceite juridico.'
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.get_municipal_commercial_readiness_v1(uuid) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.get_municipal_commercial_readiness_v1(uuid) TO authenticated;
