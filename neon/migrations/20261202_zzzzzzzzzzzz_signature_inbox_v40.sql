-- V40: official signature inbox uses existing document and authorization model.
create or replace function public.sigapro_signature_inbox_v40(m uuid, _filter text default 'mine', _offset integer default 0)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public set row_security=off as $$
declare p uuid:=public.current_profile_id(); result jsonb; total bigint; off integer:=greatest(0,least(100000,coalesce(_offset,0)));
begin
 if p is null or _filter not in ('mine','requested','completed') then raise exception 'Consulta inválida ou não autorizada.' using errcode='42501'; end if;
 -- Reuse the canonical communication authorization, including TI delegation.
 perform public.municipal_ti_workspace_v1(m,'doc_list',jsonb_build_object('folder','comunicacoes','box','sign','offset',0));
 with eligible as (
 select d.id,d.number,d.kind,d.subject,d.author_name,d.requested_signer_context,d.signature_requested_at,d.signed_at,d.status
 from public.municipal_ti_documents d
 where d.municipality_id=m and (d.process_id is null or public.has_process_access(d.process_id))
 and (case _filter when 'mine' then d.status='draft' and d.requested_signer_id=p
 when 'requested' then d.status='draft' and d.author_id=p and d.requested_signer_id is not null
 when 'completed' then d.signed_at is not null and (d.author_id=p or d.requested_signer_id=p) else false end)
 ), page as (select * from eligible order by coalesce(signed_at,signature_requested_at) desc nulls last,id limit 25 offset off)
 select (select coalesce(jsonb_agg(to_jsonb(q) order by coalesce(q.signed_at,q.signature_requested_at) desc nulls last,q.id),'[]'::jsonb) from page q),(select count(*) from eligible) into result,total;
 return jsonb_build_object('rows',result,'total',total);
end $$;
revoke all on function public.sigapro_signature_inbox_v40(uuid,text,integer) from public,anonymous;
grant execute on function public.sigapro_signature_inbox_v40(uuid,text,integer) to authenticated;
create or replace function public.sigapro_notify_signature_request_v40() returns trigger
language plpgsql security definer set search_path=pg_catalog,public set row_security=off as $$
begin
 if new.requested_signer_id is not distinct from old.requested_signer_id and new.status is not distinct from old.status then return new; end if;
 if old.requested_signer_id is not null then
 update public.notifications set is_read=true,read_at=coalesce(read_at,now()) where profile_id=old.requested_signer_id and municipality_id=old.municipality_id and metadata->>'signature_document_id'=old.id::text and type='assinatura';
 end if;
 if new.status='draft' and new.requested_signer_id is not null and new.requested_signer_id is distinct from old.requested_signer_id then
 insert into public.notifications(profile_id,municipality_id,source_profile_id,title,message,type,category,priority,action_url,metadata)
 values(new.requested_signer_id,new.municipality_id,new.author_id,'Nova solicitação de assinatura','Existe um expediente aguardando sua conferência e assinatura.','assinatura','assinatura','normal','/prefeitura/comunicacoes?caixa=sign&documento='||new.id::text,jsonb_build_object('signature_document_id',new.id::text));
 end if;
 return new;
end $$;
revoke all on function public.sigapro_notify_signature_request_v40() from public;
do $$ begin if not exists(select 1 from pg_trigger where tgrelid='public.municipal_ti_documents'::regclass and tgname='sigapro_notify_signature_request_v40') then create trigger sigapro_notify_signature_request_v40 after update of requested_signer_id,status on public.municipal_ti_documents for each row execute function public.sigapro_notify_signature_request_v40(); end if; end $$;
