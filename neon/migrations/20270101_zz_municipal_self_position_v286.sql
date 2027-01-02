-- V286: cargo informado pelo próprio servidor, com conferência administrativa.
-- Não altera papéis, lotações, designações, documentos ou assinaturas históricas.
BEGIN;
CREATE TABLE IF NOT EXISTS private.municipal_position_requests_v286 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 profile_id uuid NOT NULL REFERENCES public.profiles(id),
 previous_title text,
 requested_title text NOT NULL CHECK (char_length(requested_title) BETWEEN 2 AND 120),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','returned','superseded')),
 requested_at timestamptz NOT NULL DEFAULT now(),
 reviewed_at timestamptz,
 reviewed_by uuid REFERENCES public.profiles(id),
 review_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS municipal_position_pending_v286 ON private.municipal_position_requests_v286(municipality_id,profile_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS municipal_position_queue_v286 ON private.municipal_position_requests_v286(municipality_id,status,requested_at,id);
CREATE INDEX IF NOT EXISTS municipal_position_self_v286 ON private.municipal_position_requests_v286(municipality_id,profile_id,requested_at DESC,id);
ALTER TABLE private.municipal_position_requests_v286 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.municipal_position_requests_v286 FROM PUBLIC,authenticated,anonymous;

CREATE OR REPLACE FUNCTION public.municipal_self_position_v286(action text, municipality uuid DEFAULT NULL, requested text DEFAULT NULL, request_id uuid DEFAULT NULL, note text DEFAULT NULL, page_number integer DEFAULT 1)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,private SET row_security TO off AS $function$
DECLARE
 actor public.profiles%ROWTYPE;
 target_user public.profiles%ROWTYPE;
 item private.municipal_position_requests_v286%ROWTYPE;
 m uuid;
 v_current text;
 v_requested text;
 v_note text;
 v_membership uuid;
 v_count bigint;
 v_rows jsonb;
 v_page integer:=greatest(1,least(coalesce(page_number,1),10000));
BEGIN
 SELECT * INTO actor FROM public.profiles WHERE id=public.current_profile_id() AND deleted_at IS NULL AND account_status='active';
 IF actor.id IS NULL THEN RAISE EXCEPTION 'Sessão não autenticada.' USING ERRCODE='42501'; END IF;
 IF action IN ('get','submit') THEN
   IF actor.role NOT IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') OR actor.municipality_id IS NULL OR (municipality IS NOT NULL AND municipality<>actor.municipality_id) THEN
     RAISE EXCEPTION 'Operação exclusiva do próprio servidor municipal.' USING ERRCODE='42501';
   END IF;
   m:=actor.municipality_id;
   -- O identificador do servidor vem da identidade autenticada, nunca do cliente.
   IF action='submit' THEN
     PERFORM 1 FROM public.profiles WHERE id=actor.id AND municipality_id=m AND deleted_at IS NULL AND account_status='active' FOR UPDATE;
     v_requested:=private.confirmed_municipal_position_v285(requested);
     IF v_requested IS NULL OR char_length(v_requested) NOT BETWEEN 2 AND 120 OR v_requested~'[[:cntrl:]]' THEN
       RAISE EXCEPTION 'Informe a nomenclatura oficial do cargo ou função (2 a 120 caracteres).' USING ERRCODE='22023';
     END IF;
     v_current:=private.municipal_staff_position_v285(m,actor.id);
     SELECT * INTO item FROM private.municipal_position_requests_v286 WHERE municipality_id=m AND profile_id=actor.id AND status='pending' FOR UPDATE;
     IF item.id IS NULL OR item.requested_title IS DISTINCT FROM v_requested THEN
       IF item.id IS NOT NULL THEN
         UPDATE private.municipal_position_requests_v286 SET status='superseded',reviewed_at=now(),reviewed_by=actor.id,review_note='Substituída pelo próprio servidor.' WHERE id=item.id;
       END IF;
       IF v_requested IS DISTINCT FROM v_current THEN
         INSERT INTO private.municipal_position_requests_v286(municipality_id,profile_id,previous_title,requested_title) VALUES(m,actor.id,v_current,v_requested);
       END IF;
     END IF;
   END IF;
   SELECT * INTO item FROM private.municipal_position_requests_v286 WHERE municipality_id=m AND profile_id=actor.id AND status<>'superseded' ORDER BY requested_at DESC,id DESC LIMIT 1;
   RETURN jsonb_build_object('municipalityId',m,'profileId',actor.id,
     'officialTitle',private.municipal_staff_position_v285(m,actor.id),
     'request',CASE WHEN item.id IS NULL THEN NULL ELSE jsonb_build_object('id',item.id,'requestedTitle',item.requested_title,'status',item.status,'requestedAt',item.requested_at,'reviewNote',item.review_note) END);
 END IF;
 IF action NOT IN ('list','approve','return') THEN RAISE EXCEPTION 'Operação inválida.' USING ERRCODE='22023'; END IF;
 m:=municipality;
 IF m IS NULL OR NOT (
   (actor.role='prefeitura_admin' AND public.current_role_code()='prefeitura_admin' AND actor.municipality_id=m)
   OR (actor.role IN ('master_admin','admin_master') AND public.current_role_code() IN ('master_admin','admin_master'))
 ) THEN RAISE EXCEPTION 'Somente a administração autorizada pode conferir cargos desta Prefeitura.' USING ERRCODE='42501'; END IF;
 IF action='list' THEN
   SELECT count(*) INTO v_count FROM private.municipal_position_requests_v286 r JOIN public.profiles p ON p.id=r.profile_id AND p.municipality_id=m AND p.deleted_at IS NULL AND p.account_status='active'
     WHERE r.municipality_id=m AND r.status='pending' AND r.profile_id<>actor.id;
   SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."requestedAt",q.id),'[]'::jsonb) INTO v_rows FROM (
     SELECT r.id,r.profile_id AS "profileId",p.full_name AS name,r.previous_title AS "previousTitle",
       private.municipal_staff_position_v285(m,p.id) AS "officialTitle",r.requested_title AS "requestedTitle",r.requested_at AS "requestedAt"
     FROM private.municipal_position_requests_v286 r JOIN public.profiles p ON p.id=r.profile_id AND p.municipality_id=m AND p.deleted_at IS NULL AND p.account_status='active'
     WHERE r.municipality_id=m AND r.status='pending' AND r.profile_id<>actor.id
     ORDER BY r.requested_at,r.id LIMIT 20 OFFSET (v_page-1)*20
   ) q;
   RETURN jsonb_build_object('municipalityId',m,'total',v_count,'rows',v_rows);
 END IF;
 SELECT * INTO item FROM private.municipal_position_requests_v286 WHERE id=request_id AND municipality_id=m AND status='pending';
 IF item.id IS NULL OR item.profile_id=actor.id THEN RAISE EXCEPTION 'Solicitação inexistente, já conferida ou da própria conta.' USING ERRCODE='42501'; END IF;
 SELECT * INTO target_user FROM public.profiles WHERE id=item.profile_id AND municipality_id=m AND deleted_at IS NULL AND account_status='active' FOR UPDATE;
 IF target_user.id IS NULL OR target_user.role NOT IN ('prefeitura_admin','prefeitura_supervisor','analista','financeiro','fiscal','setor_intersetorial') THEN RAISE EXCEPTION 'Vínculo municipal indisponível.' USING ERRCODE='42501'; END IF;
 SELECT * INTO item FROM private.municipal_position_requests_v286 WHERE id=request_id AND municipality_id=m AND status='pending' FOR UPDATE;
 IF item.id IS NULL THEN RAISE EXCEPTION 'Solicitação já conferida ou substituída.' USING ERRCODE='40001'; END IF;
 IF action='return' THEN
   v_note:=nullif(btrim(note),'');
   IF v_note IS NULL OR char_length(v_note)>500 THEN RAISE EXCEPTION 'Informe o motivo da devolução (até 500 caracteres).' USING ERRCODE='22023'; END IF;
   UPDATE private.municipal_position_requests_v286 SET status='returned',reviewed_at=now(),reviewed_by=actor.id,review_note=v_note WHERE id=item.id;
   RETURN jsonb_build_object('id',item.id,'status','returned');
 END IF;
 v_current:=private.municipal_staff_position_v285(m,item.profile_id);
 IF v_current IS DISTINCT FROM item.previous_title AND v_current IS DISTINCT FROM item.requested_title THEN
   RAISE EXCEPTION 'O cargo oficial mudou após a solicitação. Devolva para nova conferência.' USING ERRCODE='40001';
 END IF;
 -- A função não pode alterar o cargo de um vínculo ambíguo nem reutilizar título histórico.
 SELECT count(*) INTO v_count FROM public.tenant_memberships t WHERE t.tenant_id=m AND t.is_active AND t.deleted_at IS NULL AND (t.profile_id=target_user.id OR (t.profile_id IS NULL AND t.user_id=target_user.user_id));
 IF v_count<>1 THEN RAISE EXCEPTION 'Vínculo institucional ambíguo ou ausente; regularize o cadastro antes de confirmar.' USING ERRCODE='22023'; END IF;
 SELECT t.id INTO v_membership FROM public.tenant_memberships t WHERE t.tenant_id=m AND t.is_active AND t.deleted_at IS NULL AND (t.profile_id=target_user.id OR (t.profile_id IS NULL AND t.user_id=target_user.user_id)) FOR UPDATE;
 UPDATE public.tenant_memberships SET position_title=item.requested_title,updated_at=now() WHERE id=v_membership;
 UPDATE private.municipal_position_requests_v286 SET status='approved',reviewed_at=now(),reviewed_by=actor.id,review_note=NULL WHERE id=item.id;
 RETURN jsonb_build_object('id',item.id,'status','approved','officialTitle',item.requested_title);
END;
$function$;
REVOKE ALL ON FUNCTION public.municipal_self_position_v286(text,uuid,text,uuid,text,integer) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_self_position_v286(text,uuid,text,uuid,text,integer) TO authenticated;
COMMIT;
