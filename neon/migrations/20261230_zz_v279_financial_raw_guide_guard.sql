-- Apply only after the frontend reads payment_guides_operational_v279.
-- Restrictive policy composes with all existing permissive RLS policies.
BEGIN;
CREATE POLICY payment_guides_amount_restricted_v279 ON public.payment_guides
 AS RESTRICTIVE FOR SELECT TO authenticated
 USING (public.can_read_payment_guide_amount_v279(coalesce(municipality_id,tenant_id),process_id,guide_kind));
-- Reuse the same decision for the immutable original, so a direct RPC or
-- guessed reference cannot bypass the guide's financial confidentiality.
CREATE OR REPLACE FUNCTION public.get_payment_guide_original_v1(_municipality_id uuid, _guide_code text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public' SET row_security TO 'off' AS $function$
DECLARE g public.payment_guides;
BEGIN
 IF public.current_profile_id() IS NULL OR _municipality_id IS NULL OR coalesce(btrim(_guide_code),'')='' THEN RETURN NULL; END IF;
 SELECT * INTO g FROM public.payment_guides WHERE municipality_id=_municipality_id AND guide_number=_guide_code;
 IF NOT FOUND OR g.process_id IS NULL THEN RETURN NULL; END IF;
 IF NOT public.can_read_payment_guide_amount_v279(g.municipality_id,g.process_id,g.guide_kind) THEN RETURN NULL; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.processes pr WHERE pr.id=g.process_id AND pr.municipality_id=g.municipality_id AND pr.tenant_id=g.municipality_id) THEN RETURN NULL; END IF;
 RETURN to_jsonb(g)||jsonb_build_object('status',CASE WHEN coalesce(g.paid,false) OR lower(coalesce(g.status,'')) IN ('compensada','paid','pago','confirmed','confirmado') THEN 'compensada' ELSE g.status END);
END $function$;
REVOKE ALL ON FUNCTION public.get_payment_guide_original_v1(uuid,text) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.get_payment_guide_original_v1(uuid,text) TO authenticated;
CREATE OR REPLACE FUNCTION public.list_pending_preprotocol_payments_v1()
 RETURNS TABLE(process_id uuid, pre_protocol_number text, title text, process_type text, created_at timestamp with time zone, guide_id uuid, guide_number text, amount numeric, due_date timestamp without time zone, guide_status text, submitter_name text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare
  _profile_id uuid := public.current_profile_id();
  _municipality_id uuid;
  _role_code text := coalesce(public.current_role_code(),'');
  _area text;
begin
  select p.municipality_id
    into _municipality_id
  from public.profiles p
  where p.id=_profile_id
    and p.deleted_at is null
    and p.account_status='active';

  if _profile_id is null or _municipality_id is null then
    raise exception 'Perfil municipal ativo nao encontrado';
  end if;

  _area := public.profile_operational_area(_profile_id);

  if not (
    public.is_master()
    or _role_code in ('prefeitura_admin','admin_municipality','admin_prefeitura','setor_intersetorial','counter_service')
    or _area='protocolos'
  ) then
    raise exception 'Somente o Setor de Protocolo pode consultar pre-protocolos aguardando pagamento';
  end if;

  return query
  select
    p.id,
    p.pre_protocol_number,
    p.title,
    p.process_type,
    p.created_at,
    g.id,
    g.guide_number,
    CASE WHEN public.municipal_financial_dashboard_access_v279(_municipality_id) OR EXISTS (
      SELECT 1 FROM public.profiles viewer JOIN public.departments dept ON dept.id=viewer.department_id AND dept.municipality_id=viewer.municipality_id AND dept.is_active
      WHERE viewer.id=_profile_id AND viewer.municipality_id=_municipality_id AND public.has_tenant_access(_municipality_id)
        AND _role_code IN ('setor_intersetorial','counter_service','prefeitura_supervisor')
        AND (upper(coalesce(dept.code,''))='PROT' OR lower(dept.name) ~ '^protocolo( |$)')
    ) THEN g.amount ELSE NULL::numeric END,
    g.due_date,
    coalesce(g.status,'pendente'),
    coalesce(
      (
        select pp.display_name
        from public.process_parties pp
        where pp.process_id=p.id
          and pp.party_type='profissional_externo'
        order by pp.is_primary desc,pp.id
        limit 1
      ),
      'Profissional externo'
    )
  from public.processes p
  join public.payment_guides g
    on g.process_id=p.id
   and g.guide_kind='protocolo'
  where p.officialized_at is null
    and coalesce(p.municipality_id,p.tenant_id)=_municipality_id
    and not coalesce(g.paid,false)
    and lower(coalesce(g.status,'pendente')) not in ('compensada','confirmed','paid','pago','confirmado')
  order by p.created_at asc,g.created_at asc;
end;
$function$;
COMMIT;
NOTIFY pgrst,'reload schema';
