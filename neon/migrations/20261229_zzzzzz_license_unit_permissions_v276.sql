-- V276: opt-in municipal license consultation and signing delegation for eligible units.
-- Existing Urbanism powers, assigned technical work, and historical documents are preserved.
BEGIN;
CREATE TABLE IF NOT EXISTS private.license_unit_permissions_v276 (
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 department_id uuid NOT NULL REFERENCES public.departments(id),
 can_consult boolean NOT NULL DEFAULT false,
 authority_id uuid REFERENCES public.profiles(id),
 legal_basis text NOT NULL CHECK(length(btrim(legal_basis)) BETWEEN 5 AND 2000),
 updated_by uuid NOT NULL REFERENCES public.profiles(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(municipality_id,department_id)
);
CREATE TABLE IF NOT EXISTS private.license_unit_permission_audit_v276 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),municipality_id uuid NOT NULL,
 department_id uuid NOT NULL,actor_id uuid NOT NULL,previous_settings jsonb,new_settings jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE private.license_unit_permissions_v276 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.license_unit_permission_audit_v276 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.license_unit_permissions_v276,private.license_unit_permission_audit_v276 FROM PUBLIC,anonymous,authenticated;

CREATE OR REPLACE FUNCTION private.license_unit_eligible_v276(m uuid,dept uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $f$
 SELECT EXISTS(SELECT 1 FROM public.departments d WHERE d.id=dept AND d.municipality_id=m AND d.is_active
 AND upper(d.code) NOT IN('PROT','FIN','TRIB') AND NOT coalesce(public.is_municipal_ti_department_v1(m,d.id),false))
$f$;
CREATE OR REPLACE FUNCTION private.license_unit_member_v276(m uuid,dept uuid,actor uuid,signing boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $f$
 SELECT private.license_unit_eligible_v276(m,dept) AND EXISTS(
 SELECT 1 FROM public.profiles p JOIN public.tenant_memberships tm ON tm.profile_id=p.id AND tm.tenant_id=m AND tm.is_active AND tm.deleted_at IS NULL
 JOIN public.roles r ON r.id=tm.role_id AND r.code::text=p.role::text
 WHERE p.id=actor AND p.municipality_id=m AND p.department_id=dept AND p.account_status='active' AND p.deleted_at IS NULL
 AND (CASE WHEN signing THEN p.role IN('fiscal','prefeitura_supervisor') ELSE p.role IN('fiscal','prefeitura_supervisor','analista','setor_intersetorial') END)
 AND public.municipal_ti_active_sector_v1(m,p.id) IS NULL)
$f$;
CREATE OR REPLACE FUNCTION private.license_unit_consult_v276(m uuid,actor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $f$
 SELECT EXISTS(SELECT 1 FROM private.license_unit_permissions_v276 g WHERE g.municipality_id=m AND g.can_consult AND private.license_unit_member_v276(m,g.department_id,actor,false))
$f$;
CREATE OR REPLACE FUNCTION private.license_delegated_title_v276(m uuid,actor uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $f$
 SELECT 'Autoridade designada — '||d.name FROM private.license_unit_permissions_v276 g
 JOIN public.departments d ON d.id=g.department_id AND d.municipality_id=m
 WHERE g.municipality_id=m AND g.authority_id=actor AND private.license_unit_member_v276(m,g.department_id,actor,true)
 LIMIT 1
$f$;
CREATE OR REPLACE FUNCTION private.license_authority_v276(m uuid,actor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $f$
 SELECT private.license_urbanism_authority_v182(m,actor) OR private.license_delegated_title_v276(m,actor) IS NOT NULL
$f$;
CREATE OR REPLACE FUNCTION private.license_unit_permissions_json_v276(m uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $f$
 SELECT coalesce(jsonb_agg(jsonb_build_object('departmentId',d.id,'departmentName',d.name,'canConsult',coalesce(g.can_consult,false),
 'authorityId',g.authority_id,'legalBasis',g.legal_basis,'updatedAt',g.updated_at,
 'authorityEligible',g.authority_id IS NOT NULL AND private.license_unit_member_v276(m,d.id,g.authority_id,true),
 'candidates',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name) ORDER BY p.full_name,p.id),'[]'::jsonb) FROM public.profiles p WHERE p.municipality_id=m AND p.department_id=d.id AND private.license_unit_member_v276(m,d.id,p.id,true))) ORDER BY d.name,d.id),'[]'::jsonb)
 FROM public.departments d LEFT JOIN private.license_unit_permissions_v276 g ON g.municipality_id=m AND g.department_id=d.id
 WHERE d.municipality_id=m AND private.license_unit_eligible_v276(m,d.id)
$f$;
CREATE OR REPLACE FUNCTION private.license_unit_permission_save_v276(m uuid,payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private SET row_security TO off AS $f$
DECLARE p public.profiles%rowtype; dept uuid; issuer uuid; consulting boolean; basis text; previous private.license_unit_permissions_v276%rowtype; current_row private.license_unit_permissions_v276%rowtype;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND municipality_id=m AND role='prefeitura_admin' AND account_status='active' AND deleted_at IS NULL;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Configuração restrita ao administrador municipal.' USING ERRCODE='42501';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,'module:Configurações',0);
 dept:=nullif(payload->>'departmentId','')::uuid; issuer:=nullif(payload->>'authorityId','')::uuid; basis:=btrim(coalesce(payload->>'legalBasis',''));
 IF jsonb_typeof(payload->'canConsult') IS DISTINCT FROM 'boolean' OR NOT private.license_unit_eligible_v276(m,dept) OR length(basis) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'Confira a unidade, a permissão e o fundamento da alteração.' USING ERRCODE='22023';END IF;
 consulting:=(payload->>'canConsult')::boolean;
 IF issuer IS NOT NULL AND NOT private.license_unit_member_v276(m,dept,issuer,true) THEN RAISE EXCEPTION 'Escolha um fiscal ou supervisor ativo e lotado na unidade.' USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(m::text||':'||dept::text,276));
 SELECT * INTO previous FROM private.license_unit_permissions_v276 WHERE municipality_id=m AND department_id=dept FOR UPDATE;
 IF nullif(payload->>'expectedUpdatedAt','')::timestamptz IS DISTINCT FROM previous.updated_at THEN RAISE EXCEPTION 'Permissão alterada por outro usuário. Atualize a configuração.' USING ERRCODE='40001';END IF;
 INSERT INTO private.license_unit_permissions_v276(municipality_id,department_id,can_consult,authority_id,legal_basis,updated_by)
 VALUES(m,dept,consulting,issuer,basis,p.id)
 ON CONFLICT(municipality_id,department_id) DO UPDATE SET can_consult=excluded.can_consult,authority_id=excluded.authority_id,legal_basis=excluded.legal_basis,updated_by=excluded.updated_by,updated_at=clock_timestamp()
 RETURNING * INTO current_row;
 INSERT INTO private.license_unit_permission_audit_v276(municipality_id,department_id,actor_id,previous_settings,new_settings)
 VALUES(m,dept,p.id,CASE WHEN previous.department_id IS NOT NULL THEN to_jsonb(previous) END,to_jsonb(current_row));
 RETURN jsonb_build_object('ok',true,'unitPermissions',private.license_unit_permissions_json_v276(m));
END $f$;
REVOKE ALL ON FUNCTION private.license_unit_eligible_v276(uuid,uuid),private.license_unit_member_v276(uuid,uuid,uuid,boolean),private.license_unit_consult_v276(uuid,uuid),private.license_delegated_title_v276(uuid,uuid),private.license_authority_v276(uuid,uuid),private.license_unit_permissions_json_v276(uuid),private.license_unit_permission_save_v276(uuid,jsonb) FROM PUBLIC,anonymous,authenticated;

-- Keep the original Urbanism helper intact: it also protects construction and predial workflows.
-- Patch only licensing-specific functions, failing atomically if the installed definitions diverge.
DO $patch$
DECLARE f text; sig regprocedure; old_part text; new_part text; pair jsonb; pairs jsonb;
BEGIN
 FOREACH sig IN ARRAY ARRAY['private.guard_license_authority_v182()'::regprocedure,'private.license_route_ready_v116(uuid,uuid,uuid)'::regprocedure,'private.license_signature_snapshot_v217(uuid,uuid,uuid,date,text,bigint)'::regprocedure,'public.municipal_license_v97(uuid,text,jsonb)'::regprocedure] LOOP
  f:=pg_get_functiondef(sig);
  IF position('private.license_authority_v276(' IN f)=0 THEN
   IF position('private.license_urbanism_authority_v182(' IN f)=0 THEN RAISE EXCEPTION 'V276: authority anchor missing in %',sig;END IF;
   f:=replace(f,'private.license_urbanism_authority_v182(','private.license_authority_v276(');
   f:=replace(f,'Autoridade de Urbanismo','Autoridade competente');
   f:=replace(f,'autoridade competente de Urbanismo','autoridade competente designada');
   f:=replace(f,'Cargo da autoridade de Urbanismo','Cargo da autoridade designada');
   IF sig='private.license_signature_snapshot_v217(uuid,uuid,uuid,date,text,bigint)'::regprocedure THEN
    old_part:=$old$public._municipal_urbanism_authority_title_v1(signer,m,'secretaria'))$old$;
    new_part:=$new$public._municipal_urbanism_authority_title_v1(signer,m,'secretaria'),private.license_delegated_title_v276(m,signer))$new$;
    IF position(old_part IN f)=0 THEN RAISE EXCEPTION 'V276: signing title anchor missing';END IF;
    f:=replace(f,old_part,new_part);
   END IF;
   EXECUTE f;
  END IF;
 END LOOP;
 f:=pg_get_functiondef('public.municipal_license_v97(uuid,text,jsonb)'::regprocedure);
 pairs:=jsonb_build_array(
 jsonb_build_array($old$ IF mode='none' AND p.role IN('prefeitura_supervisor','setor_intersetorial','fiscal','analista','financeiro') THEN mode:='consulta';END IF;$old$,$new$ IF mode='none' AND (private.license_unit_consult_v276(m,p.id) OR private.license_delegated_title_v276(m,p.id) IS NOT NULL) THEN mode:='fiscal';END IF;
 IF mode='none' AND p.role IN('prefeitura_supervisor','setor_intersetorial','fiscal','analista','financeiro') THEN mode:='consulta';END IF;
 IF a='unit_permission_save' THEN RETURN private.license_unit_permission_save_v276(m,payload);END IF;$new$),
 jsonb_build_array($old$'mode',mode,'workflow',coalesce(wf.workflow,'regulated')$old$,$new$'mode',mode,'unitPermissions',CASE WHEN mode='admin' THEN private.license_unit_permissions_json_v276(m) END,'publishedConsultation',private.license_unit_consult_v276(m,p.id),'workflow',coalesce(wf.workflow,'regulated')$new$),
 jsonb_build_array($old$OR r.reviewer_id=p.id OR (r.authority_id=p.id AND r.status IN('retorno','deferido','emitido','indeferido')))))$old$,$new$OR r.reviewer_id=p.id OR (r.authority_id=p.id AND r.status IN('retorno','deferido','emitido','indeferido')) OR (r.status='emitido' AND private.license_unit_consult_v276(m,p.id)))))$new$),
 jsonb_build_array($old$r.lifecycle_v99,r.tax_required,r.fee_review_v100->>'status' AS fee_review_status,private.case_workspace_meta_v217(m,'license',r.id,p.id,p.department_id,r.status,mode) AS workspace$old$,$new$r.lifecycle_v99,CASE WHEN mode='fiscal' AND r.review_department_id IS DISTINCT FROM p.department_id AND r.reviewer_id IS DISTINCT FROM p.id AND r.authority_id IS DISTINCT FROM p.id THEN false ELSE r.tax_required END AS tax_required,CASE WHEN mode='fiscal' AND r.review_department_id IS DISTINCT FROM p.department_id AND r.reviewer_id IS DISTINCT FROM p.id AND r.authority_id IS DISTINCT FROM p.id THEN NULL ELSE r.fee_review_v100->>'status' END AS fee_review_status,CASE WHEN mode='fiscal' AND r.review_department_id IS DISTINCT FROM p.department_id AND r.reviewer_id IS DISTINCT FROM p.id AND r.authority_id IS DISTINCT FROM p.id THEN NULL ELSE private.case_workspace_meta_v217(m,'license',r.id,p.id,p.department_id,r.status,mode) END AS workspace$new$),
 jsonb_build_array($old$ IF d.id IS NULL THEN RAISE EXCEPTION 'Solicitação fora do escopo.' USING ERRCODE='42501';END IF;$old$,$new$ IF d.id IS NULL THEN RAISE EXCEPTION 'Solicitação fora do escopo.' USING ERRCODE='42501';END IF;
 -- A consultation grant never exposes internal documents, financial data or mutation APIs.
 IF mode='fiscal' AND d.status='emitido' AND d.review_department_id IS DISTINCT FROM p.department_id AND d.reviewer_id IS DISTINCT FROM p.id AND d.authority_id IS DISTINCT FROM p.id THEN
  IF NOT private.license_unit_consult_v276(m,p.id) THEN RAISE EXCEPTION 'Alvará fora do escopo.' USING ERRCODE='42501';END IF;
  IF a='detail' THEN
   RETURN jsonb_build_object('request',jsonb_build_object('id',d.id,'kind',d.kind,'protocol_number',d.protocol_number,'status',d.status,'title',d.title,'applicant',d.applicant,'address',d.address,'activity',d.activity,'updated_at',d.updated_at,'valid_until',d.valid_until,'start_date',d.start_date,'end_date',d.end_date,'lifecycle_v99',d.lifecycle_v99,'verification_v99',d.verification_v99,'publication_v100',d.publication_v100,'required_kinds','[]'::jsonb,'tax_required',false,'policy_source',''),'publishedReadOnly',true,'canEdit',false,'canTriage',false,'canReview',false,'canDecide',false,'canIssue',false,'events','[]'::jsonb,'attachments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'filename',x.filename,'size_bytes',x.size_bytes,'sha256',x.sha256,'document_kind',x.document_kind) ORDER BY x.id),'[]'::jsonb) FROM public.municipal_license_pdfs_v97 x WHERE x.request_id=d.id AND x.municipality_id=m AND x.document_kind='licenca_assinada'));
  ELSIF a='read' THEN
   SELECT * INTO att FROM public.municipal_license_pdfs_v97 x WHERE x.id=(payload->>'attachmentId')::uuid AND x.request_id=d.id AND x.municipality_id=m AND x.document_kind='licenca_assinada';
   IF att.id IS NOT NULL THEN RETURN to_jsonb(att);END IF;
  END IF;
  RAISE EXCEPTION 'Consulta de alvará emitido: somente leitura do documento oficial.' USING ERRCODE='42501';
 END IF;$new$)
 );
 FOR pair IN SELECT value FROM jsonb_array_elements(pairs) LOOP
  old_part:=pair->>0;new_part:=pair->>1;
  IF position(new_part IN f)>0 THEN CONTINUE;END IF;
  IF position(old_part IN f)=0 THEN RAISE EXCEPTION 'V276: license anchor missing: %',left(old_part,100);END IF;
  -- Both list and detail share the identical closing scope expression.
  IF old_part LIKE 'OR r.reviewer_id=p.id%' THEN
   IF (length(f)-length(replace(f,old_part,'')))<>2*length(old_part) THEN RAISE EXCEPTION 'V276: unexpected list/detail scope count';END IF;
  ELSIF (length(f)-length(replace(f,old_part,'')))<>length(old_part) THEN RAISE EXCEPTION 'V276: duplicate anchor: %',left(old_part,100);END IF;
  f:=replace(f,old_part,new_part);
 END LOOP;
 EXECUTE f;
END $patch$;
NOTIFY pgrst,'reload schema';
COMMIT;
