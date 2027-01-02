-- Durable commercial email outbox: one delivery per request, no public recipient access.
create table if not exists public.sigapro_commercial_outbox (
 request_id uuid primary key references public.demo_contact_requests(id) on delete cascade,
 state text not null default 'pending' check(state in ('pending','sending','sent','failed')),
 attempts integer not null default 0,
 next_attempt_at timestamptz not null default now(),
 lease_until timestamptz,
 lease_id uuid,
 provider_id text,
 updated_at timestamptz not null default now()
);
create table if not exists public.sigapro_commercial_worker_secret (
 singleton boolean primary key default true check(singleton),
 secret_hash text not null
);
alter table public.sigapro_commercial_outbox enable row level security;
alter table public.sigapro_commercial_worker_secret enable row level security;
revoke all on public.sigapro_commercial_outbox,public.sigapro_commercial_worker_secret from public,authenticated;
create or replace function public.sigapro_enqueue_commercial_email() returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin insert into public.sigapro_commercial_outbox(request_id) values(new.id) on conflict do nothing; return new; end; $$;
revoke all on function public.sigapro_enqueue_commercial_email() from public;
do $$ begin if not exists (select 1 from pg_trigger where tgname='sigapro_commercial_enqueue' and tgrelid='public.demo_contact_requests'::regclass) then create trigger sigapro_commercial_enqueue after insert on public.demo_contact_requests for each row execute function public.sigapro_enqueue_commercial_email(); end if; end $$;
create or replace function public.sigapro_commercial_worker_authorized(_secret text) returns boolean language sql security definer set search_path=pg_catalog,public as $$
select length(coalesce(_secret,'')) between 64 and 128 and exists(select 1 from public.sigapro_commercial_worker_secret where singleton and secret_hash=encode(extensions.digest(_secret,'sha256'),'hex'));
$$;
revoke all on function public.sigapro_commercial_worker_authorized(text) from public;
create or replace function public.sigapro_claim_commercial_email(_secret text,_request_id uuid default null) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare candidate uuid; token uuid:=gen_random_uuid(); destination text; category text;
begin
 if not public.sigapro_commercial_worker_authorized(_secret) then raise exception 'Unauthorized' using errcode='42501'; end if;
 select o.request_id, case when r.interest='orcamento_sigapro' then s.quote_email else s.sales_email end,case when r.interest='orcamento_sigapro' then 'quote' else 'sales' end
 into candidate,destination,category from public.sigapro_commercial_outbox o join public.demo_contact_requests r on r.id=o.request_id cross join public.sigapro_commercial_email_settings s
 where s.singleton and (_request_id is null or o.request_id=_request_id) and o.state<>'sent' and o.attempts<8 and o.next_attempt_at<=now()
 and (o.state<>'sending' or o.lease_until<now()) and length(case when r.interest='orcamento_sigapro' then s.quote_email else s.sales_email end)>0
 order by o.next_attempt_at,o.request_id limit 1 for update of o skip locked;
 if candidate is null then return null; end if;
 update public.sigapro_commercial_outbox set state='sending',attempts=attempts+1,lease_id=token,lease_until=now()+interval '2 minutes',updated_at=now() where request_id=candidate;
 return jsonb_build_object('request_id',candidate,'lease_id',token,'recipient',destination,'category',category);
end; $$;
create or replace function public.sigapro_finish_commercial_email(_secret text,_request_id uuid,_lease_id uuid,_provider_id text default null) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if not public.sigapro_commercial_worker_authorized(_secret) then raise exception 'Unauthorized' using errcode='42501'; end if;
 update public.sigapro_commercial_outbox set state=case when length(coalesce(_provider_id,''))>0 then 'sent' else 'failed' end,provider_id=nullif(left(_provider_id,100),''),lease_id=null,lease_until=null,next_attempt_at=now()+make_interval(mins=>least(1440,5*attempts*attempts)),updated_at=now()
 where request_id=_request_id and lease_id=_lease_id and state='sending'; return found;
end; $$;
create or replace function public.sigapro_commercial_delivery_status(_ids uuid[]) returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if not coalesce(public.is_master(),false) then raise exception 'Acesso restrito' using errcode='42501'; end if;
 if cardinality(_ids)>50 then raise exception 'Limite de consulta'; end if;
 select coalesce(jsonb_object_agg(request_id,jsonb_build_object('state',state,'attempts',attempts,'updated_at',updated_at)),'{}'::jsonb) into result from public.sigapro_commercial_outbox where request_id=any(_ids);
 return result;
end; $$;
revoke all on function public.sigapro_claim_commercial_email(text,uuid),public.sigapro_finish_commercial_email(text,uuid,uuid,text),public.sigapro_commercial_delivery_status(uuid[]) from public;
grant execute on function public.sigapro_claim_commercial_email(text,uuid),public.sigapro_finish_commercial_email(text,uuid,uuid,text) to anonymous,authenticated;
grant execute on function public.sigapro_commercial_delivery_status(uuid[]) to authenticated;
