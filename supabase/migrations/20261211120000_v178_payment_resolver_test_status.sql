-- V178: return the status of the exact credential row already authorized by the resolver.
-- No new secret, permission, credential or financial record is created.
CREATE OR REPLACE FUNCTION public.resolve_municipal_payment_secret_v1(_municipality_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
declare
  _row public.municipal_payment_provider_connections%rowtype;
begin
  if not public.has_tenant_access(_municipality_id) and not public.is_master() then
    raise exception 'Sem acesso ao provedor de pagamento desta Prefeitura';
  end if;

  select * into _row
  from public.municipal_payment_provider_connections
  where municipality_id=_municipality_id;

  if _row.municipality_id is null then
    return jsonb_build_object(
      'municipality_id',_municipality_id,
      'provider','manual',
      'environment','test',
      'status','inactive'
    );
  end if;

  return jsonb_build_object(
    'municipality_id',_row.municipality_id,
    'provider',_row.provider,
    'environment',_row.environment,
    'status',_row.status,
    'credentials_ciphertext',_row.credentials_ciphertext,
    'credential_fingerprint',coalesce(_row.credential_fingerprint,''),
    'last_test_status',_row.last_test_status,
    'webhook_secret_ciphertext',_row.webhook_secret_ciphertext,
    'webhook_fingerprint',coalesce(_row.webhook_fingerprint,'')
  );
end;
$function$;
