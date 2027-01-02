BEGIN;
-- Financial routing is additive: no existing fee, guide or protocol is changed.
CREATE OR REPLACE FUNCTION public.protocol_fee_operational_readiness_v153(m uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $ready$
DECLARE actor public.profiles%rowtype; staff_count int; general_cents bigint; policy_exists boolean; connection_state text;
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND role='prefeitura_admin' AND account_status='active' AND deleted_at IS NULL;
 IF actor.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Configuração financeira restrita.' USING ERRCODE='42501';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,'module:Configurações',0);
 SELECT count(*)::int INTO staff_count FROM public.profiles p JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=m AND d.is_active
 WHERE p.municipality_id=m AND p.account_status='active' AND p.deleted_at IS NULL AND upper(d.code) IN ('FIN','TRIB') AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor');
 SELECT CASE WHEN taxa_protocolo>=0 AND taxa_protocolo<=100000000 AND taxa_protocolo=round(taxa_protocolo,2) THEN (taxa_protocolo*100)::bigint END INTO general_cents FROM public.tenant_settings WHERE tenant_id=m;
 SELECT EXISTS(SELECT 1 FROM public.municipal_protocol_fee_policy_v141 WHERE municipality_id=m) INTO policy_exists;
 SELECT CASE WHEN provider='mercado_pago' AND status='active' AND last_test_status='ok' AND environment='production' THEN 'production_configured'
 WHEN provider='mercado_pago' AND status='active' AND last_test_status='ok' AND environment='test' THEN 'sandbox_configured' ELSE 'not_ready' END INTO connection_state FROM public.municipal_payment_provider_connections WHERE municipality_id=m;
 RETURN jsonb_build_object('municipalityId',m,'financeStaff',staff_count,'amountCents',general_cents,'policyConfigured',policy_exists,'bankState',coalesce(connection_state,'not_ready'));
END $ready$;
REVOKE ALL ON FUNCTION public.protocol_fee_operational_readiness_v153(uuid) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.protocol_fee_operational_readiness_v153(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION private.protocol_fee_route_reservation_v153() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $route$
DECLARE recipient record; actor uuid; notified int:=0; target_url text:='/prefeitura/financeiro/protocolos?secao=taxa-protocolo';
BEGIN
 IF NEW.status<>'awaiting_guide' OR NEW.amount_cents<=0 THEN RETURN NEW;END IF;
 IF NOT ((NEW.module='servicos' AND EXISTS(SELECT 1 FROM public.municipal_service_requests r WHERE r.id=NEW.request_id AND r.municipality_id=NEW.municipality_id AND r.author_id=NEW.author_id AND r.status='rascunho'))
 OR (NEW.module='licencas' AND EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 r WHERE r.id=NEW.request_id AND r.municipality_id=NEW.municipality_id AND r.author_id=NEW.author_id AND r.status='rascunho'))) THEN RETURN NEW;END IF;
 actor:=NEW.author_id;
 IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=actor AND p.municipality_id=NEW.municipality_id AND p.account_status='active' AND p.deleted_at IS NULL) THEN RETURN NEW;END IF;
 FOR recipient IN SELECT p.id FROM public.profiles p JOIN public.departments d ON d.id=p.department_id AND d.municipality_id=NEW.municipality_id AND d.is_active
 WHERE p.municipality_id=NEW.municipality_id AND p.id<>actor AND p.account_status='active' AND p.deleted_at IS NULL AND upper(d.code) IN ('FIN','TRIB') AND p.role IN ('financeiro','setor_intersetorial','prefeitura_supervisor')
 AND EXISTS(SELECT 1 FROM public.tenant_memberships tm WHERE tm.profile_id=p.id AND tm.tenant_id=NEW.municipality_id AND tm.is_active AND tm.deleted_at IS NULL)
 LOOP
  PERFORM public.enqueue_notification_v1(recipient.id,'Nova solicitação de guia','Uma taxa inicial aguarda emissão da guia oficial. Consulte a fila do Financeiro.','info',NULL,target_url,'financeiro','normal',actor,'protocol-fee-v153:'||NEW.municipality_id::text||':'||NEW.module||':'||NEW.request_id::text,jsonb_build_object('module',NEW.module,'request_id',NEW.request_id));
  notified:=notified+1;
 END LOOP;
 IF notified=0 THEN
  FOR recipient IN SELECT p.id FROM public.profiles p WHERE p.municipality_id=NEW.municipality_id AND p.role='prefeitura_admin' AND p.account_status='active' AND p.deleted_at IS NULL
  LOOP
   PERFORM public.enqueue_notification_v1(recipient.id,'Taxa aguardando equipe financeira','Há solicitação de guia sem servidor financeiro habilitado. Confira a lotação em FIN/TRIB no cadastro institucional.','info',NULL,'/prefeitura?secao=usuarios','financeiro','normal',actor,'protocol-fee-v153-unassigned:'||NEW.municipality_id::text||':'||NEW.module||':'||NEW.request_id::text,jsonb_build_object('module',NEW.module,'request_id',NEW.request_id));
  END LOOP;
 END IF;
 RETURN NEW;
END $route$;
REVOKE ALL ON FUNCTION private.protocol_fee_route_reservation_v153() FROM PUBLIC,authenticated,anonymous;
DO $trigger$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.municipal_protocol_fee_v141'::regclass AND tgname='protocol_fee_route_reservation_v153' AND NOT tgisinternal) THEN
 CREATE TRIGGER protocol_fee_route_reservation_v153 AFTER INSERT ON public.municipal_protocol_fee_v141 FOR EACH ROW EXECUTE FUNCTION private.protocol_fee_route_reservation_v153();
 END IF;
END $trigger$;
COMMIT;
