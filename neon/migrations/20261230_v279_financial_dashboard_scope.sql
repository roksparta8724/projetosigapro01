-- V279 — institutional financial reporting is not an operational permission.
-- Read-only access decision, checked against the authenticated, active unit.
BEGIN;
CREATE OR REPLACE FUNCTION public.municipal_financial_dashboard_access_v279(_municipality_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public SET row_security TO off AS $fn$
 SELECT EXISTS (
  SELECT 1 FROM public.profiles p
  JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=p.municipality_id AND d.is_active
  WHERE p.id=public.current_profile_id() AND p.account_status='active' AND p.deleted_at IS NULL
   AND p.municipality_id=_municipality_id AND public.has_tenant_access(_municipality_id)
   AND public.current_role_code()=p.role
   AND (
    (p.role='prefeitura_supervisor' AND EXISTS (
      SELECT 1 FROM public.municipal_department_leadership_v191 a
      WHERE a.profile_id=p.id AND a.municipality_id=p.municipality_id AND a.department_id=d.id
        AND a.is_active AND a.kind IN ('diretoria','secretaria')
        AND (d.unit_type NOT IN ('diretoria','secretaria') OR d.unit_type=a.kind)
    ))
    OR (p.role IN ('financeiro','analista','setor_intersetorial','prefeitura_supervisor') AND (
      upper(coalesce(d.code,'')) IN ('FIN','DIR-FIN','SEC-FIN','TES','TESOURARIA','CONTAB')
      OR lower(translate(coalesce(d.name,''),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc'))
        ~ '(^| )(financeir[oa]|financas|contabilidade|tesouraria)( |$)'
    ))
   )
 )
$fn$;
REVOKE ALL ON FUNCTION public.municipal_financial_dashboard_access_v279(uuid) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_financial_dashboard_access_v279(uuid) TO authenticated;

-- Individual instruments are needed by the payer and by staff actively
-- working on issuance, assessment or the financial queue. That is NOT a
-- grant to see the municipal consolidated dashboard.
CREATE OR REPLACE FUNCTION public.can_read_payment_guide_amount_v279(_municipality_id uuid,_process_id uuid,_kind text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO pg_catalog,public SET row_security TO off AS $fn$
 SELECT EXISTS (
  SELECT 1 FROM public.profiles actor
  JOIN public.processes pr ON pr.id=_process_id AND coalesce(pr.municipality_id,pr.tenant_id)=_municipality_id
  LEFT JOIN public.departments d ON d.id=actor.department_id AND d.municipality_id=actor.municipality_id AND d.is_active
  WHERE actor.id=public.current_profile_id() AND actor.account_status='active' AND actor.deleted_at IS NULL
   AND public.has_process_access(pr.id)
   AND (
    public.municipal_financial_dashboard_access_v279(_municipality_id)
    OR (public.current_role_code() IN ('profissional_externo','professional_external','professional','profissional','property_owner','proprietario_consulta','proprietario')
        AND NOT public.is_internal_municipality_role())
    OR (actor.municipality_id=_municipality_id AND public.has_tenant_access(_municipality_id)
      AND d.id IS NOT NULL AND public.current_role_code()=actor.role
      AND (
        (public._staff_role_for_department_v1(d.name)='financeiro' AND actor.role='financeiro'
          AND pr.status::text IN ('guia_emitida','pagamento_pendente','pagamento_confirmado','analise_tecnica','distribuicao'))
        OR (actor.role IN ('setor_intersetorial','prefeitura_supervisor') AND
          (upper(coalesce(d.code,''))='PROT' OR lower(d.name) ~ '^protocolo( |$)')
          AND coalesce(_kind,'protocolo') IN ('protocolo','initial_protocol')
          AND (pr.created_by_profile_id=actor.id
            OR pr.status::text IN ('rascunho','triagem','pendencia_documental','guia_emitida','pagamento_pendente','pagamento_confirmado')))
        OR (actor.role IN ('analista','prefeitura_supervisor') AND
          (upper(coalesce(d.code,'')) IN ('ANU','URB') OR lower(translate(d.name,'áéíóúãç','aeiouac')) ~ '(analise urbanistica|urbanismo)')
          AND (pr.analysis_assigned_to_profile_id=actor.id OR pr.status::text='analise_tecnica')
          AND _kind IN ('iss_obra','aprovacao_final','final_approval','habite_se'))
      )
    )
   )
 )
$fn$;
REVOKE ALL ON FUNCTION public.can_read_payment_guide_amount_v279(uuid,uuid,text) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.can_read_payment_guide_amount_v279(uuid,uuid,text) TO authenticated;

-- Security-barrier read surface: allowlist operational metadata when the
-- viewer cannot see the amount. Never return PIX, barcode, snapshots, URLs,
-- original PDFs or banking references with an operational status-only read.
-- jsonb_populate_record keeps legacy schema compatibility and prevents new
-- sensitive columns from accidentally being exposed by the redacted branch.
CREATE OR REPLACE VIEW public.payment_guides_operational_v279
WITH (security_barrier=true) AS
 SELECT (jsonb_populate_record(NULL::public.payment_guides,
  CASE WHEN a.allowed THEN to_jsonb(g) ELSE jsonb_build_object(
   'id',g.id,'process_id',g.process_id,'municipality_id',g.municipality_id,'tenant_id',g.tenant_id,
   'guide_number',g.guide_number,'guide_kind',g.guide_kind,'status',g.status,'paid',g.paid,
   'paid_at',g.paid_at,'due_date',g.due_date,'created_at',g.created_at,
   'official_process_reference',g.official_process_reference,
   'guide_display_number',to_jsonb(g)->'guide_display_number',
   'superseded_at',to_jsonb(g)->'superseded_at',
   'bank_status',g.bank_status,'provider_environment',g.provider_environment
  ) END)).*, NOT a.allowed AS amount_restricted
 FROM public.payment_guides g
 CROSS JOIN LATERAL (SELECT public.can_read_payment_guide_amount_v279(coalesce(g.municipality_id,g.tenant_id),g.process_id,g.guide_kind) AS allowed) a
 WHERE public.current_profile_id() IS NOT NULL AND g.process_id IS NOT NULL
   AND (public.is_master() OR public.has_process_access(g.process_id));
REVOKE ALL ON public.payment_guides_operational_v279 FROM PUBLIC,anonymous;
GRANT SELECT ON public.payment_guides_operational_v279 TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
