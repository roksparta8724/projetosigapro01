BEGIN;
-- Dedicated TEST ledger. Never changes a license's financial clearance or engineering DAM.
CREATE TABLE public.municipal_license_bank_sandbox_v103(
 request_id uuid PRIMARY KEY REFERENCES public.municipal_license_requests_v97(id),
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 author_id uuid NOT NULL REFERENCES public.profiles(id),
 reference text NOT NULL UNIQUE,
 method text NOT NULL CHECK(method IN('pix','boleto')),
 amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 10000000000),
 idempotency_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 order_id text UNIQUE, payment_id text UNIQUE, provider_status text,
 provider_detail text, qr_code text, digitable_line text,
 observed_accredited boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.municipal_license_bank_sandbox_v103 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.municipal_license_bank_sandbox_v103 FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION public.municipal_license_bank_sandbox_v103(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $bank$
DECLARE p public.profiles%rowtype; d public.municipal_license_requests_v97%rowtype; g public.municipal_license_bank_sandbox_v103%rowtype; method_value text; cents bigint; order_value text; payment_value text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL AND municipality_id=m;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true OR p.role NOT IN('financeiro','setor_intersetorial','prefeitura_supervisor') OR NOT EXISTS(SELECT 1 FROM public.departments z WHERE z.id=p.department_id AND z.municipality_id=m AND z.is_active AND upper(z.code) IN('FIN','TRIB')) THEN RAISE EXCEPTION 'Acesso financeiro não autorizado.' USING ERRCODE='42501';END IF;
 SELECT * INTO d FROM public.municipal_license_requests_v97 WHERE id=(payload->>'id')::uuid AND municipality_id=m AND status='retorno' AND tax_required AND authority_id IS DISTINCT FROM p.id AND author_id IS DISTINCT FROM p.id AND reviewer_id IS DISTINCT FROM p.id AND review_department_id IS DISTINCT FROM p.department_id FOR UPDATE;
 IF d.id IS NULL THEN RAISE EXCEPTION 'Licença fora do escopo financeiro.' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.municipal_payment_provider_connections c WHERE c.municipality_id=m AND c.provider='mercado_pago' AND c.environment='test' AND c.status='active' AND c.last_test_status='ok') THEN RAISE EXCEPTION 'Provedor de TESTE não homologado.';END IF;
 SELECT * INTO g FROM public.municipal_license_bank_sandbox_v103 WHERE request_id=d.id AND municipality_id=m FOR UPDATE;
 IF a='get' THEN RETURN jsonb_build_object('sandboxOnly',true,'charge',CASE WHEN g.request_id IS NULL THEN NULL ELSE to_jsonb(g) END);END IF;
 IF a NOT IN('reserve','record') OR coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Operação bancária de teste exige serviço autorizado.' USING ERRCODE='42501';END IF;
 IF a='reserve' THEN
  IF d.fee_guide_v102 IS NOT NULL OR coalesce(d.fee_review_v100->>'status','') IN('documented_payment','exempt') THEN RAISE EXCEPTION 'Não crie teste para uma taxa já vinculada ou encerrada.';END IF;
  method_value:=payload->>'method';cents:=nullif(d.options_v99->>'feeCents','')::bigint;
  IF method_value IS NULL OR method_value NOT IN('pix','boleto') OR cents IS NULL OR cents NOT BETWEEN 1 AND 10000000000 THEN RAISE EXCEPTION 'Defina valor positivo e modalidade de teste.';END IF;
  IF g.request_id IS NOT NULL THEN IF g.method<>method_value OR g.amount_cents<>cents THEN RAISE EXCEPTION 'Já existe reserva de teste. Consulte a cobrança existente.';END IF;
  ELSE INSERT INTO public.municipal_license_bank_sandbox_v103(request_id,municipality_id,author_id,reference,method,amount_cents) VALUES(d.id,m,p.id,'LICQA-'||replace(d.id::text,'-',''),method_value,cents) RETURNING * INTO g;END IF;
 ELSE
  IF g.request_id IS NULL OR payload->>'reference' IS DISTINCT FROM g.reference OR payload->>'method' IS DISTINCT FROM g.method OR (payload->>'amountCents')::bigint IS DISTINCT FROM g.amount_cents THEN RAISE EXCEPTION 'Retorno bancário de teste divergente.';END IF;
  order_value:=payload->>'orderId';payment_value:=nullif(payload->>'paymentId','');
  IF coalesce(order_value,'')!~'^[A-Za-z0-9_-]{6,100}$' OR (g.order_id IS NOT NULL AND g.order_id<>order_value) OR (payment_value IS NOT NULL AND payment_value!~'^[A-Za-z0-9_-]{6,100}$') OR (g.payment_id IS NOT NULL AND g.payment_id IS DISTINCT FROM payment_value) THEN RAISE EXCEPTION 'Identidade da cobrança de teste divergente.';END IF;
  IF length(coalesce(payload->>'qrCode',''))>4096 OR length(coalesce(payload->>'digitableLine',''))>60 OR length(coalesce(payload->>'status',''))>100 OR length(coalesce(payload->>'statusDetail',''))>100 THEN RAISE EXCEPTION 'Dados bancários de teste fora dos limites.';END IF;
  UPDATE public.municipal_license_bank_sandbox_v103 SET order_id=order_value,payment_id=payment_value,provider_status=payload->>'status',provider_detail=payload->>'statusDetail',qr_code=nullif(payload->>'qrCode',''),digitable_line=nullif(payload->>'digitableLine',''),observed_accredited=coalesce((payload->>'observedAccredited')::boolean,false),updated_at=clock_timestamp() WHERE request_id=d.id RETURNING * INTO g;
 END IF;
 RETURN jsonb_build_object('sandboxOnly',true,'charge',to_jsonb(g));
END $bank$;
REVOKE ALL ON FUNCTION public.municipal_license_bank_sandbox_v103(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.municipal_license_bank_sandbox_v103(uuid,text,jsonb) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
