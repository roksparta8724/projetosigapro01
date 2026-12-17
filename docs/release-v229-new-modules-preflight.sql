-- SIGAPRO V229: read-only production release gate for modules absent from V133.
-- Run against the exact SIGAPRO database on both isolated QA and production branches.
-- A single passed=false blocks rollout of the new application version.
-- This tests schema existence only. It does NOT authorize migrations, guarantee
-- runtime permissions, certify authenticated journeys, or replace the 16-item
-- commercial acceptance. Never copy QA rows, payments, PDFs, or credentials.
--
-- QA reference: 14/14 present on 2026-12-16.
-- Production pre-migration reference: 0/14 present on 2026-12-16.
-- Production database: sigapro_migration_stage_20260923.
-- Production branch and QA branch must remain separate.
--
WITH required(check_id, object_name, object_kind) AS (
  VALUES
    ('reurb:cases', 'public.municipal_reurb_cases_v157', 'table'),
    ('reurb:documents', 'public.municipal_reurb_documents_v157', 'table'),
    ('reurb:events', 'public.municipal_reurb_events_v157', 'table'),
    ('reurb:rpc', 'public.municipal_reurb_v157(uuid,text,jsonb)', 'routine'),
    ('predial:certificate', 'private.predial_certificate_v184', 'table'),
    ('predial:rpc', 'public.municipal_predial_certificate_v184(uuid,text,jsonb)', 'routine'),
    ('license:authority_audit', 'private.license_authority_audit_v182', 'table'),
    ('license:succession_queue', 'private.license_succession_queue_v210', 'table'),
    ('license:succession_rpc', 'public.list_license_succession_queue_v210(uuid,integer)', 'routine'),
    ('license:signature_rpc', 'public.municipal_license_signature_v217(uuid,text,jsonb)', 'routine'),
    ('unit:follow', 'private.case_unit_follow_v217', 'table'),
    ('reurb:crf_signature', 'private.reurb_crf_signature_v221', 'table'),
    ('reurb:verified_copy', 'private.reurb_verified_copy_v226', 'table'),
    ('fees:institutional', 'private.municipal_fee_treatment_v216', 'table')
),
checks AS (
  SELECT check_id,
         CASE WHEN object_kind = 'table' THEN to_regclass(object_name) IS NOT NULL
              WHEN object_kind = 'routine' THEN to_regprocedure(object_name) IS NOT NULL
              ELSE false END AS passed
  FROM required
)
SELECT check_id, passed FROM checks ORDER BY check_id;
