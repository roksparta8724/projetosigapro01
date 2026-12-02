-- Central comercial global: leitura e gravação restritas ao master.
create table if not exists public.sigapro_commercial_email_settings (
  singleton boolean primary key default true check (singleton),
  sales_email text not null default '',
  quote_email text not null default '',
  updated_at timestamptz not null default now(),
  check (length(sales_email)<=254 and length(quote_email)<=254)
);
alter table public.sigapro_commercial_email_settings enable row level security;
revoke all on public.sigapro_commercial_email_settings from public, anon, authenticated;
create or replace function public.get_sigapro_commercial_email_settings()
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare result jsonb;
begin
 if not coalesce(public.is_master(),false) then raise exception 'Acesso restrito ao master' using errcode='42501'; end if;
 select jsonb_build_object('sales_email',sales_email,'quote_email',quote_email,'updated_at',updated_at) into result from public.sigapro_commercial_email_settings where singleton;
 return coalesce(result,jsonb_build_object('sales_email','','quote_email','','updated_at',null));
end; $$;
create or replace function public.save_sigapro_commercial_email_settings(_sales_email text,_quote_email text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare s text:=lower(btrim(coalesce(_sales_email,''))); q text:=lower(btrim(coalesce(_quote_email,'')));
begin
 if not coalesce(public.is_master(),false) then raise exception 'Acesso restrito ao master' using errcode='42501'; end if;
 if length(s)>254 or length(q)>254 or s !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or q !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'Informe dois e-mails válidos' using errcode='22023'; end if;
 insert into public.sigapro_commercial_email_settings(singleton,sales_email,quote_email,updated_at) values(true,s,q,now())
 on conflict(singleton) do update set sales_email=excluded.sales_email,quote_email=excluded.quote_email,updated_at=excluded.updated_at;
 return public.get_sigapro_commercial_email_settings();
end; $$;
revoke all on function public.get_sigapro_commercial_email_settings() from public,anon;
revoke all on function public.save_sigapro_commercial_email_settings(text,text) from public,anon;
grant execute on function public.get_sigapro_commercial_email_settings() to authenticated;
grant execute on function public.save_sigapro_commercial_email_settings(text,text) to authenticated;
