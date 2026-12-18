-- Sandbox only. Exercise the installed settlement logic against empty temporary tables.
BEGIN;
create temp table mp_webhook_order_events_v1 as select * from public.mp_webhook_order_events_v1 with no data;

create temp table payment_guides as select * from public.payment_guides with no data;

create temp table mp_qa_settlement_evidence_v1 as select * from public.mp_qa_settlement_evidence_v1 with no data;

create temp table processes as select * from public.processes with no data;

create temp table mp_qa_pix_orders_v1 as select * from public.mp_qa_pix_orders_v1 with no data;

create unique index qa_idx on pg_temp.mp_qa_settlement_evidence_v1(guide_id);

DO $copy$
DECLARE body text := pg_get_functiondef('public.mp_qa_boleto_webhook_settle_v177(uuid,uuid,text,text,numeric,text,text,text,numeric,numeric)'::regprocedure);
BEGIN
  EXECUTE replace(replace(replace(body,'public.','pg_temp.'),'SECURITY DEFINER','SECURITY INVOKER'),'SET row_security TO ''off''','');
END $copy$;

DO $copy$
DECLARE body text := pg_get_functiondef('public.mp_qa_webhook_settle_v1(uuid,uuid,text,text,numeric,text,text,text,numeric,numeric)'::regprocedure);
BEGIN
  EXECUTE replace(replace(replace(body,'public.','pg_temp.'),'SECURITY DEFINER','SECURITY INVOKER'),'SET row_security TO ''off''','');
END $copy$;

do $test$
declare s text; r uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); o text:='ORDTST'||left(replace(g::text,'-',''),26); outcome text;
begin
foreach s in array array['vencida','cancelada','substituida','pendente'] loop
insert into pg_temp.processes(id,municipality_id,tenant_id) values(p,u,u);
insert into pg_temp.mp_webhook_order_events_v1(id,municipality_id,order_id,signature_verified,provider_fetch_succeeded,provider_status,currency,reconciliation_status,guide_id,provider_amount,external_reference) values(r,u,o,true,true,'processed','BRL','verified_manual_review',g,35.24,'TEST');
insert into pg_temp.payment_guides(id,municipality_id,process_id,bank_reference,bank_payment_id,payment_provider,provider_environment,collection_mode_snapshot,guide_number,amount,barcode,digitable_line,pix_code,original_pdf_key,original_pdf_sha256,document_snapshot,paid,status,payment_method) values(g,u,p,o,'PAYTEST','mercado_pago','test','sigapro','TEST',35.24,repeat('1',44),repeat('2',47),null,'municipalities/'||u||'/processes/'||p||'/dam-originals/'||g||'/'||repeat('a',64)||'.pdf',repeat('a',64),jsonb_build_object('guia',jsonb_build_object('bankEnvironment','test','bankReference',o,'bankPaymentId','PAYTEST','codigoBarras',repeat('1',44),'linhaDigitavel',repeat('2',47))),false,s,'boleto');


outcome:=pg_temp.mp_qa_boleto_webhook_settle_v177(r,u,o,'PAYTEST',35.24,'accredited','processed','accredited',35.24,35.24)->>'status';
if s='pendente' then
  if outcome is distinct from 'settled_qa' or (pg_temp.mp_qa_boleto_webhook_settle_v177(r,u,o,'PAYTEST',35.24,'accredited','processed','accredited',35.24,35.24)->>'status') is distinct from 'already_settled_qa' then raise exception 'settlement or replay failed'; end if;
elsif outcome is distinct from 'manual_review' then raise exception 'boleto % got % expected manual_review',s,outcome; end if;

if (select count(*) from pg_temp.mp_qa_settlement_evidence_v1 where guide_id=g)<>(s='pendente')::int or (select paid from pg_temp.payment_guides where id=g) is distinct from (s='pendente') then raise exception 'invalid ledger'; end if;
truncate pg_temp.mp_qa_settlement_evidence_v1,pg_temp.mp_qa_pix_orders_v1,pg_temp.payment_guides,pg_temp.processes,pg_temp.mp_webhook_order_events_v1;
end loop;
end $test$;

do $test$
declare s text; r uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); o text:='ORDTST'||left(replace(g::text,'-',''),26); outcome text;
begin
foreach s in array array['vencida','cancelada','substituida','pendente'] loop
insert into pg_temp.processes(id,municipality_id,tenant_id) values(p,u,u);
insert into pg_temp.mp_webhook_order_events_v1(id,municipality_id,order_id,signature_verified,provider_fetch_succeeded,provider_status,currency,reconciliation_status,guide_id,provider_amount,external_reference) values(r,u,o,true,true,'processed','BRL','verified_manual_review',g,35.24,'TEST');
insert into pg_temp.payment_guides(id,municipality_id,process_id,bank_reference,bank_payment_id,payment_provider,provider_environment,collection_mode_snapshot,guide_number,amount,barcode,digitable_line,pix_code,original_pdf_key,original_pdf_sha256,document_snapshot,paid,status,payment_method) values(g,u,p,o,'PAYTEST','mercado_pago','test','sigapro','TEST',35.24,repeat('1',44),repeat('2',47),repeat('x',40),'municipalities/'||u||'/processes/'||p||'/dam-originals/'||g||'/'||repeat('a',64)||'.pdf',repeat('a',64),jsonb_build_object('guia',jsonb_build_object('bankEnvironment','test','bankReference',o,'bankPaymentId','PAYTEST','codigoBarras',repeat('1',44),'linhaDigitavel',repeat('2',47))),false,s,'pix');
insert into pg_temp.mp_qa_pix_orders_v1(municipality_id,guide_id,order_id,payment_id,amount,state,qr_code) values(u,g,o,'PAYTEST',35.24,'issued',repeat('x',40));

outcome:=pg_temp.mp_qa_webhook_settle_v1(r,u,o,'PAYTEST',35.24,'accredited','processed','accredited',35.24,35.24)->>'status';
if s='pendente' then
  if outcome is distinct from 'settled_qa' or (pg_temp.mp_qa_webhook_settle_v1(r,u,o,'PAYTEST',35.24,'accredited','processed','accredited',35.24,35.24)->>'status') is distinct from 'already_settled_qa' then raise exception 'settlement or replay failed'; end if;
elsif outcome is distinct from 'manual_review' then raise exception 'pix % got % expected manual_review',s,outcome; end if;

if (select count(*) from pg_temp.mp_qa_settlement_evidence_v1 where guide_id=g)<>(s='pendente')::int or (select paid from pg_temp.payment_guides where id=g) is distinct from (s='pendente') then raise exception 'invalid ledger'; end if;
truncate pg_temp.mp_qa_settlement_evidence_v1,pg_temp.mp_qa_pix_orders_v1,pg_temp.payment_guides,pg_temp.processes,pg_temp.mp_webhook_order_events_v1;
end loop;
end $test$;
ROLLBACK;
