-- Validate new external registrations, including numeric and alphanumeric CNPJ.
BEGIN;
CREATE OR REPLACE FUNCTION private.normalize_municipal_document_v46(v text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$ SELECT upper(regexp_replace(coalesce(v,''),'[^0-9A-Za-z]','','g')) $$;
CREATE OR REPLACE FUNCTION private.valid_municipal_document_v46(v text) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,private AS $fn$
DECLARE d text:=private.normalize_municipal_document_v46(v); n int; j int; i int; total int; check_digit int; w int[];
BEGIN
 n:=length(d);
 IF n=11 AND d~'^[0-9]{11}$' THEN
 IF d=repeat(left(d,1),11) THEN RETURN false; END IF;
 FOR j IN 9..10 LOOP total:=0; FOR i IN 1..j LOOP total:=total+substring(d,i,1)::int*(j+2-i);END LOOP; check_digit:=(total*10)%11;IF check_digit=10 THEN check_digit:=0;END IF;IF check_digit<>substring(d,j+1,1)::int THEN RETURN false;END IF;END LOOP;
 RETURN true;
 ELSIF n=14 AND d~'^[0-9A-Z]{12}[0-9]{2}$' THEN
 IF d=repeat(left(d,1),14) THEN RETURN false;END IF;
 FOR j IN 12..13 LOOP total:=0;w:=CASE WHEN j=12 THEN ARRAY[5,4,3,2,9,8,7,6,5,4,3,2] ELSE ARRAY[6,5,4,3,2,9,8,7,6,5,4,3,2] END; FOR i IN 1..j LOOP total:=total+(ascii(substring(d,i,1))-48)*w[i];END LOOP;check_digit:=CASE WHEN total%11<2 THEN 0 ELSE 11-total%11 END;IF check_digit<>substring(d,j+1,1)::int THEN RETURN false;END IF;END LOOP;
 RETURN true;END IF;RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION private.normalize_municipal_document_v46(text),private.valid_municipal_document_v46(text) FROM PUBLIC,authenticated;
CREATE OR REPLACE FUNCTION private.guard_municipal_document_v46() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,private SET row_security=off AS $fn$
DECLARE doc text; olddoc text; ext boolean;
BEGIN
 doc:=private.normalize_municipal_document_v46(coalesce(nullif(NEW.cpf_cnpj,''),NEW.cpf));
 ext:=NEW.role IN ('profissional_externo','property_owner','proprietario_consulta');
 IF NEW.municipality_id IS NULL OR NEW.deleted_at IS NOT NULL THEN RETURN NEW;END IF;
 IF TG_OP='UPDATE' THEN
 olddoc:=private.normalize_municipal_document_v46(coalesce(nullif(OLD.cpf_cnpj,''),OLD.cpf));
 IF NEW.municipality_id IS NOT DISTINCT FROM OLD.municipality_id AND doc=olddoc AND OLD.deleted_at IS NULL THEN RETURN NEW;END IF;
 END IF;
 IF ext AND NOT private.valid_municipal_document_v46(doc) THEN RAISE EXCEPTION 'Informe CPF ou CNPJ válido.' USING ERRCODE='23514';END IF;
 IF length(doc) NOT IN (11,14) THEN RETURN NEW;END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('municipal-document:'||NEW.municipality_id::text||':'||doc,0));
 IF EXISTS(SELECT 1 FROM public.profiles p WHERE p.municipality_id=NEW.municipality_id AND p.id IS DISTINCT FROM NEW.id AND p.deleted_at IS NULL AND private.normalize_municipal_document_v46(coalesce(nullif(p.cpf_cnpj,''),p.cpf))=doc) THEN RAISE EXCEPTION 'CPF ou CNPJ já cadastrado nesta Prefeitura. Utilize a conta existente.' USING ERRCODE='23505';END IF;
 RETURN NEW;
END $fn$;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_external_document_municipality_alpha_v46 ON public.profiles(municipality_id,private.normalize_municipal_document_v46(coalesce(nullif(cpf_cnpj,''),cpf))) WHERE municipality_id IS NOT NULL AND deleted_at IS NULL AND role IN ('profissional_externo','property_owner','proprietario_consulta') AND length(private.normalize_municipal_document_v46(coalesce(nullif(cpf_cnpj,''),cpf))) IN (11,14);
COMMIT;