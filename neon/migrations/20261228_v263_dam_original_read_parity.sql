-- V263: use the canonical DAM read policy on both production and isolated QA.
-- The November signer referenced a QA-only helper which does not exist in
-- production. PostgreSQL resolves that missing function even when another OR
-- branch would authorize the actual owner. No payment or PDF is rewritten.
BEGIN;
CREATE OR REPLACE FUNCTION public.authorize_payment_guide_original_read_v1(_guide_id uuid, _municipality_id uuid, _process_id uuid, _object_key text)
 RETURNS boolean
 LANGUAGE plpgsql STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET row_security TO 'off'
AS $function$
DECLARE g public.payment_guides; authorized jsonb;
BEGIN
 IF public.current_profile_id() IS NULL THEN RETURN false; END IF;
 SELECT * INTO g FROM public.payment_guides
 WHERE id=_guide_id AND municipality_id=_municipality_id AND process_id=_process_id;
 IF NOT FOUND THEN RETURN false; END IF;
 IF NOT EXISTS (
   SELECT 1 FROM public.processes p
   WHERE p.id=g.process_id AND p.municipality_id=g.municipality_id
     AND p.tenant_id=g.municipality_id
 ) THEN RETURN false; END IF;
 IF g.original_pdf_sha256 IS NULL
   OR g.original_pdf_sha256 !~ '^[a-f0-9]{64}$'
   OR g.original_pdf_key IS NULL
   OR g.original_pdf_key IS DISTINCT FROM
      ('municipalities/'||g.municipality_id||'/processes/'||
       g.process_id||'/dam-originals/'||g.id||'/'||g.original_pdf_sha256||'.pdf')
   OR g.original_pdf_key IS DISTINCT FROM _object_key
 THEN RETURN false; END IF;
 -- The canonical read RPC already selects the correct authorization policy
 -- for the database environment. Reuse that policy instead of reimplementing
 -- it here or referencing an isolated-fixture dependency in production.
 authorized:=public.get_payment_guide_original_v1(g.municipality_id,g.guide_number);
 RETURN authorized IS NOT NULL
   AND authorized->>'id' IS NOT DISTINCT FROM g.id::text
   AND authorized->>'municipality_id' IS NOT DISTINCT FROM g.municipality_id::text
   AND authorized->>'process_id' IS NOT DISTINCT FROM g.process_id::text
   AND authorized->>'original_pdf_key' IS NOT DISTINCT FROM g.original_pdf_key
   AND authorized->>'original_pdf_sha256' IS NOT DISTINCT FROM g.original_pdf_sha256;
END $function$;
REVOKE ALL ON FUNCTION public.authorize_payment_guide_original_read_v1(uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.authorize_payment_guide_original_read_v1(uuid,uuid,uuid,text) TO authenticated;
COMMIT;
NOTIFY pgrst,'reload schema';
