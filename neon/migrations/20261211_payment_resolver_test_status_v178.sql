-- Neon equivalent of the already validated Work V178 Supabase migration.
-- Preserve the existing resolver body, security attributes and grants.
DO $migration$
DECLARE original text; changed text;
BEGIN
 original:=pg_get_functiondef('public.resolve_municipal_payment_secret_v1(uuid)'::regprocedure);
 IF position($field$'last_test_status',_row.last_test_status$field$ IN original)>0 THEN RETURN; END IF;
 IF position($anchor$'credential_fingerprint',coalesce(_row.credential_fingerprint,''),$anchor$ IN original)=0 THEN
  RAISE EXCEPTION 'V178: assinatura esperada do resolvedor não encontrada; revisão necessária.';
 END IF;
 changed:=replace(original,$anchor$'credential_fingerprint',coalesce(_row.credential_fingerprint,''),$anchor$,$new$'credential_fingerprint',coalesce(_row.credential_fingerprint,''),
    'last_test_status',_row.last_test_status,$new$);
 EXECUTE changed;
END $migration$;
