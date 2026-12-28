-- Independent annual DAM sequence. Never rewrite a legacy guide, bank ID or PDF.
BEGIN;
ALTER TABLE public.payment_guides ADD COLUMN IF NOT EXISTS guide_display_number text;
ALTER TABLE public.payment_guides ADD COLUMN IF NOT EXISTS superseded_at timestamptz;
ALTER TABLE public.municipal_protocol_fee_v141 ADD COLUMN IF NOT EXISTS guide_display_number text;
LOCK TABLE public.payment_guides,public.municipal_protocol_fee_v141 IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE IF NOT EXISTS sigapro_private.municipal_dam_counters_v265(
 municipality_id uuid NOT NULL, fiscal_year integer NOT NULL,
 last_number bigint NOT NULL CHECK(last_number>=0),PRIMARY KEY(municipality_id,fiscal_year)
);
REVOKE ALL ON sigapro_private.municipal_dam_counters_v265 FROM PUBLIC,anonymous,authenticated;
-- Reserve all numeric historical references, including the previous PRE-derived DAM.
-- No UPDATE of old financial rows: even archived paid documents stay byte-identical.
WITH refs AS (
 SELECT coalesce(municipality_id,tenant_id) AS municipality_id,
 unnest(ARRAY[guide_number,official_process_reference,document_snapshot#>>'{guia,displayNumber}',guide_display_number]) AS ref
 FROM public.payment_guides
 UNION ALL SELECT municipality_id,unnest(ARRAY[guide_reference,guide_display_number]) FROM public.municipal_protocol_fee_v141
), nums AS (
 SELECT municipality_id,(m)[1]::integer AS yr,(m)[2]::bigint AS seq FROM refs
 CROSS JOIN LATERAL regexp_match(ref,'^DAM(?:-[A-Z]+)*-([0-9]{4})-([0-9]{1,15})(?:-R[0-9]+)?$','i') m
 UNION ALL
 SELECT municipality_id,(m)[2]::integer,(m)[1]::bigint FROM refs
 CROSS JOIN LATERAL regexp_match(ref,'^(?:DAM +)?([0-9]{1,15})/([0-9]{4})$','i') m
 UNION ALL SELECT tenant_id,fiscal_year,last_number FROM sigapro_private.preprotocol_display_counters_v259
)
INSERT INTO sigapro_private.municipal_dam_counters_v265
SELECT municipality_id,yr,max(seq) FROM nums WHERE municipality_id IS NOT NULL AND yr IS NOT NULL AND seq IS NOT NULL GROUP BY 1,2
ON CONFLICT(municipality_id,fiscal_year) DO UPDATE SET last_number=greatest(municipal_dam_counters_v265.last_number,excluded.last_number);
CREATE OR REPLACE FUNCTION sigapro_private.next_dam_display_v265(_municipality uuid,_when timestamptz)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','sigapro_private' AS $$
DECLARE yr integer; seq bigint;
BEGIN
 IF _municipality IS NULL THEN RAISE EXCEPTION 'Município obrigatório para emissão da guia'; END IF;
 yr:=extract(year from _when AT TIME ZONE 'America/Sao_Paulo')::integer;
 INSERT INTO sigapro_private.municipal_dam_counters_v265 VALUES(_municipality,yr,1)
 ON CONFLICT(municipality_id,fiscal_year) DO UPDATE SET last_number=municipal_dam_counters_v265.last_number+1
 RETURNING last_number INTO seq;
 RETURN 'DAM '||lpad(seq::text,greatest(6,length(seq::text)),'0')||'/'||yr;
END $$;
REVOKE ALL ON FUNCTION sigapro_private.next_dam_display_v265(uuid,timestamptz) FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE FUNCTION sigapro_private.assign_dam_display_v265()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','sigapro_private' AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF NEW.guide_display_number IS DISTINCT FROM OLD.guide_display_number THEN
     RAISE EXCEPTION 'Número público da guia é imutável e atribuído pelo sistema';
   END IF;
   IF NEW.municipality_id IS DISTINCT FROM OLD.municipality_id AND OLD.guide_display_number IS NOT NULL THEN
     RAISE EXCEPTION 'Município da guia é imutável';
   END IF;
   IF TG_TABLE_NAME='payment_guides' THEN
     IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id AND OLD.guide_display_number IS NOT NULL THEN
       RAISE EXCEPTION 'Município da guia é imutável';
     END IF;
   END IF;
   -- Standalone fee reservation has no financial instrument yet.
   IF TG_TABLE_NAME='municipal_protocol_fee_v141' THEN
     IF OLD.guide_reference IS NULL AND nullif(btrim(NEW.guide_reference),'') IS NOT NULL AND OLD.guide_display_number IS NULL THEN
       NEW.guide_display_number:=sigapro_private.next_dam_display_v265(NEW.municipality_id,clock_timestamp());
     END IF;
   END IF;
   RETURN NEW;
 END IF;
 IF NEW.guide_display_number IS NOT NULL THEN RAISE EXCEPTION 'Número público da guia é atribuído pelo sistema'; END IF;
 IF TG_TABLE_NAME='payment_guides' THEN
   -- Old unscoped imports are not municipal financial instruments.
   IF coalesce(NEW.municipality_id,NEW.tenant_id) IS NOT NULL THEN
     NEW.guide_display_number:=sigapro_private.next_dam_display_v265(coalesce(NEW.municipality_id,NEW.tenant_id),clock_timestamp());
   END IF;
 ELSIF nullif(btrim(NEW.guide_reference),'') IS NOT NULL THEN
   NEW.guide_display_number:=sigapro_private.next_dam_display_v265(NEW.municipality_id,clock_timestamp());
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION sigapro_private.assign_dam_display_v265() FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE TRIGGER assign_dam_display_v265 BEFORE INSERT OR UPDATE OF guide_display_number,municipality_id,tenant_id
 ON public.payment_guides FOR EACH ROW EXECUTE FUNCTION sigapro_private.assign_dam_display_v265();
CREATE OR REPLACE TRIGGER assign_dam_display_v265 BEFORE INSERT OR UPDATE OF guide_display_number,municipality_id,guide_reference
 ON public.municipal_protocol_fee_v141 FOR EACH ROW EXECUTE FUNCTION sigapro_private.assign_dam_display_v265();
CREATE UNIQUE INDEX IF NOT EXISTS payment_guides_dam_display_v265 ON public.payment_guides(coalesce(municipality_id,tenant_id),guide_display_number) WHERE guide_display_number IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS service_fees_dam_display_v265 ON public.municipal_protocol_fee_v141(municipality_id,guide_display_number) WHERE guide_display_number IS NOT NULL;
-- Keep precisely one current obligation per process/kind. Historical guides
-- are excluded only by the protected supersession marker, never on status alone.
CREATE UNIQUE INDEX IF NOT EXISTS payment_guides_current_process_kind_v265
 ON public.payment_guides(process_id,guide_kind) WHERE process_id IS NOT NULL AND guide_kind IS NOT NULL AND superseded_at IS NULL;
DROP INDEX IF EXISTS public.payment_guides_process_kind_uidx;
CREATE OR REPLACE FUNCTION public.protect_superseded_dam_v265()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog','public' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.superseded_at IS NOT NULL THEN RAISE EXCEPTION 'Nova guia não pode nascer substituída'; END IF;
   RETURN NEW;
 END IF;
 IF OLD.superseded_at IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
   RAISE EXCEPTION 'Guia substituída permanece imutável no histórico';
 END IF;
 IF NEW.superseded_at IS DISTINCT FROM OLD.superseded_at THEN
   IF current_user IS DISTINCT FROM (SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='public.reissue_process_payment_guide(uuid,text,date)'::regprocedure)
     OR NEW.status IS DISTINCT FROM 'vencida' OR coalesce(OLD.paid,false) OR NEW.paid IS DISTINCT FROM OLD.paid
     OR OLD.due_date IS NULL OR OLD.due_date::date >= (clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date
     OR OLD.bank_reference IS NOT NULL OR OLD.bank_payment_id IS NOT NULL OR OLD.provider_issue_method IS NOT NULL
     OR OLD.provider_charge_saved_at IS NOT NULL OR OLD.document_snapshot IS NOT NULL OR OLD.original_pdf_key IS NOT NULL
     OR OLD.municipal_external_document_id IS NOT NULL OR OLD.ticket_url IS NOT NULL
     OR nullif(OLD.pix_code,'') IS NOT NULL OR nullif(OLD.barcode,'') IS NOT NULL OR nullif(OLD.digitable_line,'') IS NOT NULL
   THEN RAISE EXCEPTION 'Substituição requer guia vencida sem cobrança bancária emitida'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.protect_superseded_dam_v265() FROM PUBLIC,anonymous,authenticated;
CREATE OR REPLACE TRIGGER protect_superseded_dam_v265 BEFORE INSERT OR UPDATE ON public.payment_guides
 FOR EACH ROW EXECUTE FUNCTION public.protect_superseded_dam_v265();
-- Only verified internal trigger / settlement functions may officialize a process.
REVOKE EXECUTE ON FUNCTION public.officialize_preprotocol_v1(uuid,uuid) FROM PUBLIC,anonymous,authenticated;
-- All modules use the municipality's civil year, not database UTC midnight.
DO $patch$
DECLARE sig regprocedure; def text; patched text;
BEGIN
 FOREACH sig IN ARRAY ARRAY['public.municipal_license_v97(uuid,text,jsonb)'::regprocedure,
 'public.municipal_reurb_v157(uuid,text,jsonb)'::regprocedure,
 'public.next_tenant_protocol_number(uuid,text,integer)'::regprocedure] LOOP
   def:=pg_get_functiondef(sig);
   patched:=regexp_replace(def,'extract\(year from current_date\)','extract(year from (clock_timestamp() AT TIME ZONE ''America/Sao_Paulo''))','gi');
   IF patched IS DISTINCT FROM def THEN EXECUTE patched;
   ELSIF position('America/Sao_Paulo' in def)=0 THEN RAISE EXCEPTION 'Sequência anual não localizada: %',sig;
   END IF;
 END LOOP;
END $patch$;
-- Reissue only a genuinely expired, unregistered obligation; keep the old
-- record and all bank data. Uncertain bank cancellation requires reconciliation.
DO $patch$
DECLARE def text; patched text;
BEGIN
 def:=pg_get_functiondef('public.reissue_process_payment_guide(uuid,text,date)'::regprocedure);
 IF position('V265: serialização' in def)=0 THEN
   patched:=replace(def,'current_date','(clock_timestamp() AT TIME ZONE ''America/Sao_Paulo'')::date');
   patched:=replace(patched,'  if not (public.is_master() or public.is_internal_municipality_role()) then
    raise exception ''Sem permissao para reemitir guia'';
  end if;','  if not (public.is_master() or public.is_internal_municipality_role()) then
    if _guide_kind<>''protocolo'' or _due_date is not null or not exists (
      select 1 from public.processes p where p.id=_process_id and p.officialized_at is null
      and (p.created_by_profile_id=_profile_id or exists (
        select 1 from public.process_parties pp where pp.process_id=p.id and pp.profile_id=_profile_id
        and pp.party_type in (''profissional_externo'',''responsavel_tecnico'')
      ))
    ) then raise exception ''Sem permissão para reemitir guia''; end if;
  end if;');
   patched:=replace(patched,'  select pg.*','  -- V265: serialização por processo e tipo, sem depender do clique do usuário.
  perform pg_advisory_xact_lock(hashtextextended(_process_id::text||'':''||_guide_kind,265));
  select pg.*');
   patched:=replace(patched,'    and not coalesce(pg.paid,false)','    and lower(coalesce(pg.status,'''')) not in (''cancelada'',''cancelado'',''cancelled'',''canceled'')');
   patched:=replace(patched,'order by pg.created_at desc','order by pg.created_at desc,pg.id desc');
   patched:=replace(patched,'  if _guide_kind=''protocolo'' then','  if _guide.bank_reference is not null or _guide.bank_payment_id is not null
     or _guide.provider_issue_method is not null or _guide.municipal_external_document_id is not null
     or nullif(_guide.pix_code,'''') is not null or nullif(_guide.barcode,'''') is not null
     or nullif(_guide.digitable_line,'''') is not null or _guide.ticket_url is not null then
    raise exception ''A guia possui emissão ou reserva bancária. Confira a situação no banco antes de solicitar nova cobrança.'';
  end if;
  if lower(coalesce(_guide.status,'''')) not in (''pendente'',''pending'',''aguardando_pagamento'',''vencida'') then
    raise exception ''A situação da guia não permite reemissão.'';
  end if;
  if true then');
   patched:=replace(patched,'and g.guide_kind=''protocolo''','and g.guide_kind=_guide_kind');
   patched:=replace(patched,'''pendente'',false,''protocolo'',','''pendente'',false,_guide_kind,');
   -- No oficialized process may return to intake merely because a fee expired.
   patched:=replace(patched,'where id=_process_id;','where id=_process_id and officialized_at is null;');
   -- Remove obsolete in-place reissue branch.
   patched:=split_part(patched,E'  update public.payment_guides\n  set original_due_date=',1)||E'  raise exception ''Reemissão indisponível'';\nend;\n$function$\n';
   IF position('V265: serialização' in patched)=0 OR position('A guia possui emissão' in patched)=0 OR position('false,_guide_kind' in patched)=0 OR position('set original_due_date=' in patched)>0 THEN
     RAISE EXCEPTION 'Reemissão não localizada com segurança';
   END IF;
   EXECUTE patched;
 END IF;
END $patch$;
DO $patch$
DECLARE def text; patched text;
BEGIN
 def:=pg_get_functiondef('public.reissue_process_payment_guide(uuid,text,date)'::regprocedure);
 IF position('superseded_at=clock_timestamp()' in def)=0 THEN
   patched:=replace(def,'set status=''vencida''','set status=''vencida'',superseded_at=clock_timestamp()');
   patched:=replace(patched,'and pg.guide_kind=_guide_kind','and pg.guide_kind=_guide_kind and pg.superseded_at is null');
   patched:=replace(patched,'or _guide.provider_issue_method is not null','or _guide.provider_issue_method is not null or _guide.provider_charge_saved_at is not null or _guide.document_snapshot is not null or _guide.original_pdf_key is not null');
   IF position('superseded_at=clock_timestamp()' in patched)=0 THEN RAISE EXCEPTION 'Reemissão sem marcador de histórico'; END IF;
   EXECUTE patched;
 END IF;
 -- All single-current-guide readers must skip superseded rows, including the
 -- process's financial transition guard (otherwise an old expired fee blocks it).
 def:=pg_get_functiondef('public.guard_process_financial_transition()'::regprocedure);
 IF position('g.superseded_at is null' in def)=0 THEN
   patched:=replace(def,'and coalesce(g.paid,false)=false','and g.superseded_at is null and coalesce(g.paid,false)=false');
   IF patched=def THEN RAISE EXCEPTION 'Proteção financeira não localizada'; END IF;
   EXECUTE patched;
 END IF;
 FOR def IN SELECT pg_get_functiondef(oid) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN
 ('issue_process_payment_guide','share_iss_project_guide_v1','revise_iss_project_guide_v1','create_external_process_v2','get_external_preprotocol_draft_v1')
 LOOP
   IF position('superseded_at is null' in def)>0 THEN CONTINUE; END IF;
   patched:=replace(def,'and pg.guide_kind=_guide_kind','and pg.guide_kind=_guide_kind and pg.superseded_at is null');
   patched:=replace(patched,'and pg.guide_kind=''iss_obra''','and pg.guide_kind=''iss_obra'' and pg.superseded_at is null');
   patched:=replace(patched,'where g.process_id = _process_id','where g.process_id = _process_id and g.superseded_at is null');
   patched:=replace(patched,'and g.guide_kind=''protocolo''','and g.guide_kind=''protocolo'' and g.superseded_at is null');
   IF patched=def THEN RAISE EXCEPTION 'Consulta atual de guia não localizada'; END IF;
   EXECUTE patched;
 END LOOP;
END $patch$;
REVOKE EXECUTE ON FUNCTION public.reissue_process_payment_guide(uuid,text,date) FROM PUBLIC,anonymous;
-- Preserve the provider's existing idempotency checks while refusing a NEW
-- banking charge after the local due date.
DO $patch$
DECLARE def text; patched text;
BEGIN
 def:=pg_get_functiondef('public.authorize_payment_guide_charge_v1(uuid,text)'::regprocedure);
 IF position('g.due_date::date >=' in def)=0 THEN
   patched:=replace(def,'RETURN g.paid IS FALSE AND','RETURN g.paid IS FALSE AND g.due_date::date >= (clock_timestamp() AT TIME ZONE ''America/Sao_Paulo'')::date AND');
   IF patched=def THEN RAISE EXCEPTION 'Autorização de cobrança não localizada'; END IF;
   EXECUTE patched;
 END IF;
END $patch$;
-- Server is authoritative over new PDF display labels; preserve any frozen PDF.
DO $patch$
DECLARE def text; patched text;
BEGIN
 def:=pg_get_functiondef('public.freeze_payment_guide_document_v1(uuid,text,jsonb)'::regprocedure);
 IF position('g.guide_display_number' in def)=0 THEN
   patched:=replace(def,'  update public.payment_guides set document_snapshot = _snapshot,','  if g.guide_display_number is not null then
    _snapshot:=jsonb_set(_snapshot,''{guia,displayNumber}'',to_jsonb(g.guide_display_number),true);
  end if;
  update public.payment_guides set document_snapshot = _snapshot,');
   IF patched=def THEN RAISE EXCEPTION 'Persistência da guia original não localizada'; END IF;
   EXECUTE patched;
 END IF;
 def:=pg_get_functiondef('public.municipal_protocol_fee_v141(uuid,text,jsonb)'::regprocedure);
 IF position('f1.guide_display_number' in def)=0 THEN
   patched:=replace(def,'f1.official_protocol,f1.guide_reference,f1.request_id','f1.official_protocol,f1.guide_reference,f1.guide_display_number,f1.request_id');
   IF patched=def THEN RAISE EXCEPTION 'Busca financeira de avulsos não localizada'; END IF;
   EXECUTE patched;
 END IF;
END $patch$;
COMMIT;
NOTIFY pgrst,'reload schema';
