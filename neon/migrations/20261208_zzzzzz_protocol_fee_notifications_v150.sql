BEGIN;
-- Notify only actual financial transitions in the existing V141 workflow.
-- Never recreate old notifications, change payment state or issue a protocol.
CREATE OR REPLACE FUNCTION private.protocol_fee_notify_v150() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off
AS $notice$
DECLARE target_role text; actor uuid; destination text; title text; message text;
BEGIN
 IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 IF NOT ((OLD.status='awaiting_guide' AND NEW.status IN ('awaiting_payment','exempt'))
      OR (OLD.status='awaiting_payment' AND NEW.status='documented_payment')) THEN RETURN NEW; END IF;
 IF NEW.module='servicos' THEN
  IF NOT EXISTS(SELECT 1 FROM public.municipal_service_requests r WHERE r.id=NEW.request_id AND r.municipality_id=NEW.municipality_id AND r.author_id=NEW.author_id AND r.status='rascunho') THEN RETURN NEW; END IF;
 ELSIF NEW.module='licencas' THEN
  IF NOT EXISTS(SELECT 1 FROM public.municipal_license_requests_v97 r WHERE r.id=NEW.request_id AND r.municipality_id=NEW.municipality_id AND r.author_id=NEW.author_id AND r.status='rascunho') THEN RETURN NEW; END IF;
 ELSE RETURN NEW; END IF;
 SELECT p.role INTO target_role FROM public.profiles p WHERE p.id=NEW.author_id AND p.municipality_id=NEW.municipality_id AND p.account_status='active' AND p.deleted_at IS NULL;
 IF target_role IS NULL THEN RETURN NEW; END IF;
 actor:=public.current_profile_id();
 IF actor IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=actor AND p.municipality_id=NEW.municipality_id) THEN RETURN NEW; END IF;
 destination:=CASE WHEN target_role IN ('profissional_externo','property_owner','proprietario_consulta') THEN '/externo/' ELSE '/prefeitura/' END;
 IF NEW.module='licencas' THEN destination:=destination||'alvaras?secao=detalhe&id='||NEW.request_id::text;
 ELSE destination:=destination||'servicos'; END IF;
 IF NEW.status='awaiting_payment' THEN
  title:='Guia de protocolo disponível'; message:='A guia foi vinculada pelo Financeiro. Consulte o documento original na sua solicitação.';
 ELSIF NEW.status='documented_payment' THEN
  title:='Conferência financeira concluída'; message:='O Financeiro confirmou o pagamento documentalmente. Acesse sua solicitação para protocolar.';
 ELSE
  title:='Dispensa da taxa registrada'; message:='O Financeiro registrou a dispensa fundamentada. Acesse sua solicitação para protocolar.';
 END IF;
 PERFORM public.enqueue_notification_v1(NEW.author_id,title,message,'info',NULL,destination,'financeiro','normal',actor,
  'protocol-fee-v150:'||NEW.municipality_id::text||':'||NEW.module||':'||NEW.request_id::text||':'||NEW.status,
  jsonb_build_object('module',NEW.module,'request_id',NEW.request_id,'fee_status',NEW.status));
 RETURN NEW;
END $notice$;
REVOKE ALL ON FUNCTION private.protocol_fee_notify_v150() FROM PUBLIC,authenticated,anonymous;
DO $trigger$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.municipal_protocol_fee_v141'::regclass AND tgname='protocol_fee_notify_v150' AND NOT tgisinternal) THEN
  CREATE TRIGGER protocol_fee_notify_v150 AFTER UPDATE OF status ON public.municipal_protocol_fee_v141 FOR EACH ROW EXECUTE FUNCTION private.protocol_fee_notify_v150();
 END IF;
END $trigger$;
COMMIT;
