BEGIN;
-- Include fiscal evidence in the same contractual storage accounting as other municipal originals.
DO $patch$
DECLARE src text; anchor text:='    + (select coalesce(sum(size_bytes),0) from public.municipal_service_pdfs where municipality_id=_municipality_id);';
BEGIN
 SELECT pg_get_functiondef('public.municipality_plan_entitlements_v1(uuid)'::regprocedure) INTO src;
 IF position('private.citizen_fiscal_attachments_v53' in src)=0 THEN
  IF position(anchor in src)=0 THEN RAISE EXCEPTION 'Storage accounting contract changed; review before applying.'; END IF;
  EXECUTE replace(src,anchor,replace(anchor,';','')||E'\n    + (select coalesce(sum(size_bytes),0) from private.citizen_fiscal_attachments_v53 where municipality_id=_municipality_id);');
 END IF;
END $patch$;
COMMIT;
