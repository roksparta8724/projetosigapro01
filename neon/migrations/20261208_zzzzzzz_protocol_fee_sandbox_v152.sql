BEGIN;
-- Separate sandbox ledger for the initial fee, not the later specific tax.
-- Neither this table nor this RPC can clear or change a municipal fee.
CREATE TABLE IF NOT EXISTS public.protocol_fee_bank_sandbox_v152(
 municipality_id uuid NOT NULL REFERENCES public.municipalities(id),
 module text NOT NULL CHECK(module IN ('servicos','licencas')),
 request_id uuid NOT NULL,
 author_id uuid NOT NULL REFERENCES public.profiles(id),
 reference text NOT NULL UNIQUE,
 method text NOT NULL CHECK(method IN ('pix','boleto')),
 amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 10000000000),
 idempotency_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 order_id text UNIQUE,payment_id text UNIQUE,provider_status text,provider_detail text,
 qr_code text,digitable_line text,observed_accredited boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(module,request_id),
 FOREIGN KEY(module,request_id) REFERENCES public.municipal_protocol_fee_v141(module,request_id)
);
ALTER TABLE public.protocol_fee_bank_sandbox_v152 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.protocol_fee_bank_sandbox_v152 FROM PUBLIC,authenticated,anonymous;
CREATE OR REPLACE FUNCTION public.protocol_fee_bank_sandbox_v152(m uuid,a text,payload jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public SET row_security TO off AS $bank$
DECLARE p public.profiles%rowtype; f public.municipal_protocol_fee_v141%rowtype; g public.protocol_fee_bank_sandbox_v152%rowtype; mod text; rid uuid; method_value text; order_value text; payment_value text;
BEGIN
 SELECT * INTO p FROM public.profiles WHERE id=public.current_profile_id() AND account_status='active' AND deleted_at IS NULL AND municipality_id=m;
 IF p.id IS NULL OR public.has_tenant_access(m) IS DISTINCT FROM true OR p.role NOT IN('financeiro','setor_intersetorial','prefeitura_supervisor') OR NOT EXISTS(SELECT 1 FROM public.departments z WHERE z.id=p.department_id AND z.municipality_id=m AND z.is_active AND upper(z.code) IN('FIN','TRIB')) THEN RAISE EXCEPTION 'Acesso financeiro não autorizado.' USING ERRCODE='42501';END IF;
 PERFORM public.assert_municipality_entitlement_v1(m,'module:Financeiro',0);
 mod:=payload->>'module';rid:=nullif(payload->>'id','')::uuid;
 IF mod IS NULL OR mod NOT IN ('servicos','licencas') OR rid IS NULL THEN RAISE EXCEPTION 'Expediente inválido.';END IF;
 -- Lock the request before the fee, matching the V141 lock order.
 IF mod='servicos' THEN
  PERFORM 1 FROM public.municipal_service_requests WHERE id=rid AND municipality_id=m AND kind='numeracao' AND author_id<>p.id FOR UPDATE;
 ELSE
  PERFORM 1 FROM public.municipal_license_requests_v97 WHERE id=rid AND municipality_id=m AND author_id<>p.id FOR UPDATE;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Expediente fora do escopo.' USING ERRCODE='42501';END IF;
 SELECT * INTO f FROM public.municipal_protocol_fee_v141 WHERE municipality_id=m AND module=mod AND request_id=rid AND author_id<>p.id FOR UPDATE;
 IF f.request_id IS NULL THEN RAISE EXCEPTION 'Taxa fora do escopo.' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.municipal_payment_provider_connections c WHERE c.municipality_id=m AND c.provider='mercado_pago' AND c.environment='test' AND c.status='active' AND c.last_test_status='ok') THEN RAISE EXCEPTION 'Provedor de TESTE não homologado.';END IF;
 SELECT * INTO g FROM public.protocol_fee_bank_sandbox_v152 WHERE municipality_id=m AND module=mod AND request_id=rid FOR UPDATE;
 IF a='get' THEN RETURN jsonb_build_object('sandboxOnly',true,'charge',CASE WHEN g.request_id IS NULL THEN NULL ELSE to_jsonb(g) END);END IF;
 IF a IS NULL OR a NOT IN('reserve','record') OR coalesce(length(payload->>'serverSecret'),0)<32 OR encode(sha256(convert_to(coalesce(payload->>'serverSecret',''),'UTF8')),'hex') IS DISTINCT FROM 'b90c8fd07d7b6232b4043961d8b9cb65e289628ce7b6b759fc7997d93c0533cd' THEN RAISE EXCEPTION 'Operação bancária de teste exige serviço autorizado.' USING ERRCODE='42501';END IF;
 IF a='reserve' THEN
  IF f.status<>'awaiting_guide' OR f.guide_reference IS NOT NULL OR f.official_protocol IS NOT NULL OR f.amount_cents<=0 THEN RAISE EXCEPTION 'A taxa já possui guia oficial ou não admite nova reserva.';END IF;
  method_value:=payload->>'method';
  IF method_value IS NULL OR method_value NOT IN ('pix','boleto') THEN RAISE EXCEPTION 'Modalidade inválida.';END IF;
  IF g.request_id IS NOT NULL THEN
   IF g.method<>method_value OR g.amount_cents<>f.amount_cents THEN RAISE EXCEPTION 'Reserva de teste existente. Consulte a mesma cobrança.';END IF;
  ELSE
   INSERT INTO public.protocol_fee_bank_sandbox_v152(municipality_id,module,request_id,author_id,reference,method,amount_cents)
   VALUES(m,mod,rid,p.id,'PROTQA-'||mod||'-'||replace(rid::text,'-',''),method_value,f.amount_cents) RETURNING * INTO g;
  END IF;
 ELSE
  IF g.request_id IS NULL OR payload->>'reference' IS DISTINCT FROM g.reference OR payload->>'method' IS DISTINCT FROM g.method OR (payload->>'amountCents')::bigint IS DISTINCT FROM g.amount_cents THEN RAISE EXCEPTION 'Retorno de teste divergente.';END IF;
  order_value:=payload->>'orderId';payment_value:=nullif(payload->>'paymentId','');
  IF coalesce(order_value,'')!~'^[A-Za-z0-9_-]{6,100}$' OR (g.order_id IS NOT NULL AND g.order_id<>order_value) OR (payment_value IS NOT NULL AND payment_value!~'^[A-Za-z0-9_-]{6,100}$') OR (g.payment_id IS NOT NULL AND g.payment_id IS DISTINCT FROM payment_value) THEN RAISE EXCEPTION 'Identidade da cobrança de teste divergente.';END IF;
  IF length(coalesce(payload->>'qrCode',''))>4096 OR length(coalesce(payload->>'digitableLine',''))>60 OR length(coalesce(payload->>'status',''))>100 OR length(coalesce(payload->>'statusDetail',''))>100 THEN RAISE EXCEPTION 'Dados de teste fora dos limites.';END IF;
  UPDATE public.protocol_fee_bank_sandbox_v152 SET order_id=order_value,payment_id=payment_value,provider_status=payload->>'status',provider_detail=payload->>'statusDetail',qr_code=nullif(payload->>'qrCode',''),digitable_line=nullif(payload->>'digitableLine',''),observed_accredited=coalesce((payload->>'observedAccredited')::boolean,false),updated_at=clock_timestamp() WHERE municipality_id=m AND module=mod AND request_id=rid RETURNING * INTO g;
 END IF;
 RETURN jsonb_build_object('sandboxOnly',true,'charge',to_jsonb(g));
END $bank$;
REVOKE ALL ON FUNCTION public.protocol_fee_bank_sandbox_v152(uuid,text,jsonb) FROM PUBLIC,anonymous;
GRANT EXECUTE ON FUNCTION public.protocol_fee_bank_sandbox_v152(uuid,text,jsonb) TO authenticated;
COMMIT;
