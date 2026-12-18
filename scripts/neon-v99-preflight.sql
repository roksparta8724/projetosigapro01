-- SIGAPRO V99: read-only release evidence. Run on the rehearsal branch before
-- the authorized migration, and again afterward. This is NOT the migration.
-- Does not read personal records, change ACLs, or execute SECURITY DEFINER RPCs.
WITH prerequisites(name,ok) AS (
 SELECT 'table:'||name,to_regclass(name) IS NOT NULL
 FROM unnest(ARRAY['public.municipal_license_catalog_v97','public.municipal_license_policy_v97','public.municipal_license_requests_v97','public.municipal_license_events_v97','public.municipal_license_pdfs_v97','public.departments','public.profiles','public.municipalities','public.municipality_settings','public.processes','public.municipal_service_requests']) AS t(name)
 UNION ALL
 SELECT 'function:'||name,to_regprocedure(name) IS NOT NULL
 FROM unnest(ARRAY['public.current_profile_id()','public.has_tenant_access(uuid)','public.assert_municipality_entitlement_v1(uuid,text,bigint)','public.next_tenant_protocol_number(uuid,text,integer)','public.enqueue_notification_v1(uuid,text,text,text,uuid,text,text,text,uuid,text,jsonb)','public.municipal_license_v97(uuid,text,jsonb)']) AS f(name)
 UNION ALL
 SELECT 'role:'||name,EXISTS(SELECT 1 FROM pg_roles WHERE rolname=name)
 FROM unnest(ARRAY['authenticated','anonymous']) AS r(name)
), features(name,ok) AS (
 SELECT 'policy.options_v99',EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='municipal_license_policy_v97' AND column_name='options_v99')
 UNION ALL
 SELECT 'requests.'||name,EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='municipal_license_requests_v97' AND column_name=name)
 FROM unnest(ARRAY['options_v99','base_required_v99','renewal_of_v99','inspection_v99','lifecycle_v99','verification_v99']) AS f(name)
 UNION ALL
 SELECT 'public verifier',to_regprocedure('public.verify_municipal_license_v99(uuid)') IS NOT NULL
 UNION ALL
 SELECT 'private notifier',to_regprocedure('private.municipal_license_notify_v99()') IS NOT NULL
 UNION ALL
 SELECT 'notification trigger',EXISTS(SELECT 1 FROM pg_trigger WHERE NOT tgisinternal AND tgrelid=to_regclass('public.municipal_license_requests_v97') AND tgname='municipal_license_notify_v99' AND tgenabled='O')
), protection(name,ok) AS (
 SELECT 'RLS:'||name,EXISTS(SELECT 1 FROM pg_class WHERE oid=to_regclass(name) AND relrowsecurity)
 FROM unnest(ARRAY['public.municipal_license_catalog_v97','public.municipal_license_policy_v97','public.municipal_license_requests_v97','public.municipal_license_events_v97','public.municipal_license_pdfs_v97']) AS t(name)
 UNION ALL
 SELECT 'RPC not executable by anonymous',COALESCE(NOT has_function_privilege('anonymous',to_regprocedure('public.municipal_license_v97(uuid,text,jsonb)'),'EXECUTE'),false)
)
SELECT jsonb_build_object(
 'stage',CASE WHEN NOT (SELECT bool_and(ok) FROM prerequisites) THEN 'missing_prerequisites'
 WHEN NOT (SELECT bool_and(ok) FROM protection) THEN 'security_review_required'
 WHEN (SELECT bool_and(ok) FROM features) THEN 'v99_objects_present_do_not_reapply'
 WHEN (SELECT bool_or(ok) FROM features) THEN 'partial_schema_manual_review'
 ELSE 'v99_not_applied' END,
 'prerequisites',(SELECT jsonb_object_agg(name,ok) FROM prerequisites),
 'features',(SELECT jsonb_object_agg(name,ok) FROM features),
 'protection',(SELECT jsonb_object_agg(name,ok) FROM protection)
) AS v99_preflight;
