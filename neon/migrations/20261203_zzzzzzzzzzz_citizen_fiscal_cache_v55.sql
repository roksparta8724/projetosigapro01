BEGIN;
-- Keep the already published channel signature stable across Data API cache refreshes.
-- The attachment function independently enforces the authenticated tenant, owner,
-- fiscal unit, storage proof and all other attachment permissions.
DO $patch$
DECLARE src text; anchor text:='BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id()';
BEGIN
 SELECT pg_get_functiondef('public.citizen_fiscal_channel_v46(uuid,text,jsonb)'::regprocedure) INTO src;
 IF position('attachment_authorize_upload' in src)=0 THEN
  IF position(anchor in src)=0 THEN RAISE EXCEPTION 'Fiscal channel contract changed; review migration.'; END IF;
  EXECUTE replace(src,anchor,'BEGIN
 IF a IN (''attachment_list'',''attachment_read'',''attachment_authorize_upload'',''attachment_register'') THEN
  RETURN public.citizen_fiscal_attachment_v53(m,substring(a from 12),payload);
 END IF;
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id()');
 END IF;
END $patch$;
-- Standard PostgREST cache invalidation; release also refreshes Neon Data API explicitly.
NOTIFY pgrst, 'reload schema';
COMMIT;
