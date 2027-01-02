BEGIN;
-- Eligibility is an offer, not a Municipal feature grant. Keep base prices intact.
UPDATE public.plans SET modules_included=modules_included||'["Complemento Documental (opcional)"]'::jsonb, updated_at=clock_timestamp()
WHERE code='plan-enterprise' AND NOT modules_included @> '["Complemento Documental (opcional)"]'::jsonb;
CREATE TABLE IF NOT EXISTS private.documental_addon_contract_v161 (
 municipality_id uuid PRIMARY KEY REFERENCES public.municipalities(id),
 assignment_id text NOT NULL REFERENCES public.client_plan_assignments(id),
 state text NOT NULL CHECK(state IN ('proposta','contratado','suspenso')),
 price_cents bigint NOT NULL CHECK(price_cents>=0 AND price_cents<=100000000000),
 billing_cycle text NOT NULL CHECK(billing_cycle IN ('mensal','anual','personalizado')),
 updated_by uuid NOT NULL REFERENCES public.profiles(id),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE IF NOT EXISTS private.documental_addon_audit_v161 (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 actor_id uuid NOT NULL REFERENCES public.profiles(id),
 previous jsonb, current jsonb NOT NULL, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE private.documental_addon_contract_v161 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.documental_addon_audit_v161 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.documental_addon_contract_v161,private.documental_addon_audit_v161 FROM PUBLIC;
CREATE OR REPLACE FUNCTION public.master_documental_addon_v161(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO pg_catalog,public,private SET row_security TO off AS $addon$
DECLARE actor uuid:=public.current_profile_id(); prior private.documental_addon_contract_v161%rowtype; saved private.documental_addon_contract_v161%rowtype;
 assignment public.client_plan_assignments%rowtype; eligible boolean:=false; new_state text; cents bigint; cycle text;
BEGIN
 IF actor IS NULL OR NOT public.is_master() THEN RAISE EXCEPTION 'Somente o Master pode administrar o complemento Documental.' USING ERRCODE='42501'; END IF;
 IF m IS NULL OR NOT EXISTS(SELECT 1 FROM public.municipalities WHERE id=m) THEN RAISE EXCEPTION 'Prefeitura inválida.'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('documental-addon:'||m::text,0));
 SELECT * INTO assignment FROM public.client_plan_assignments WHERE municipality_id=m LIMIT 1;
 SELECT EXISTS(SELECT 1 FROM public.plans p WHERE p.id=assignment.plan_id AND p.code='plan-enterprise' AND p.is_active
  AND p.modules_included @> '["Complemento Documental (opcional)"]'::jsonb) AND coalesce(assignment.contract_status IN ('ativo','trial','upgrade','downgrade'),false)
  AND (assignment.starts_at IS NULL OR assignment.starts_at<=current_date) AND (assignment.ends_at IS NULL OR assignment.ends_at>=current_date) INTO eligible;
 SELECT * INTO prior FROM private.documental_addon_contract_v161 WHERE municipality_id=m;
 IF a='get' THEN RETURN jsonb_build_object('eligible',eligible,'workspaceReady',false,'contract',CASE WHEN prior.municipality_id IS NOT NULL THEN to_jsonb(prior) ELSE NULL END); END IF;
 IF a<>'save' THEN RAISE EXCEPTION 'Operação desconhecida.'; END IF;
 new_state:=payload->>'state'; cycle:=payload->>'billingCycle'; cents:=(payload->>'priceCents')::bigint;
 IF new_state IS NULL OR new_state NOT IN ('proposta','contratado','suspenso') OR cycle IS NULL OR cycle NOT IN ('mensal','anual','personalizado') OR cents IS NULL OR cents<0 OR cents>100000000000 THEN RAISE EXCEPTION 'Condições comerciais inválidas.'; END IF;
 IF new_state<>'suspenso' AND NOT eligible THEN RAISE EXCEPTION 'Complemento exclusivo do contrato Enterprise vigente.' USING ERRCODE='42501'; END IF;
 IF new_state='contratado' AND cents<=0 THEN RAISE EXCEPTION 'Informe um valor adicional positivo para a contratação.'; END IF;
 IF new_state='suspenso' AND prior.municipality_id IS NULL THEN RAISE EXCEPTION 'Complemento inexistente.'; END IF;
 INSERT INTO private.documental_addon_contract_v161(municipality_id,assignment_id,state,price_cents,billing_cycle,updated_by)
 VALUES(m,coalesce(assignment.id,prior.assignment_id),new_state,cents,cycle,actor)
 ON CONFLICT(municipality_id) DO UPDATE SET assignment_id=excluded.assignment_id,state=excluded.state,price_cents=excluded.price_cents,billing_cycle=excluded.billing_cycle,updated_by=actor,updated_at=clock_timestamp()
 RETURNING * INTO saved;
 INSERT INTO private.documental_addon_audit_v161(municipality_id,actor_id,previous,current) VALUES(m,actor,CASE WHEN prior.municipality_id IS NOT NULL THEN to_jsonb(prior) ELSE NULL END,to_jsonb(saved));
 RETURN jsonb_build_object('eligible',eligible,'workspaceReady',false,'contract',to_jsonb(saved));
END $addon$;
REVOKE ALL ON FUNCTION public.master_documental_addon_v161(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.master_documental_addon_v161(uuid,text,jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION private.guard_documental_offer_v161()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public,private AS $offer$
BEGIN
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(NEW.modules_included,'[]'::jsonb)) v WHERE public.normalize_plan_module_key_v1(v)=public.normalize_plan_module_key_v1('Gestão documental geral')) THEN
  RAISE EXCEPTION 'A gestão documental não pode ser concedida como módulo da licença Municipal.' USING ERRCODE='42501';
 END IF;
 IF NEW.code IS DISTINCT FROM 'plan-enterprise' AND EXISTS(SELECT 1 FROM jsonb_array_elements_text(coalesce(NEW.modules_included,'[]'::jsonb)) v WHERE public.normalize_plan_module_key_v1(v)=public.normalize_plan_module_key_v1('Complemento Documental (opcional)')) THEN
  RAISE EXCEPTION 'Oferta Documental exclusiva do Enterprise.' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $offer$;
REVOKE ALL ON FUNCTION private.guard_documental_offer_v161() FROM PUBLIC;
CREATE OR REPLACE TRIGGER guard_documental_offer_v161 BEFORE INSERT OR UPDATE OF modules_included,code ON public.plans FOR EACH ROW EXECUTE FUNCTION private.guard_documental_offer_v161();
COMMIT;
