BEGIN;
-- Read the actual issuing institution only after the existing case/tenant authorization.
DO $patch$
DECLARE src text; anchor text:=' IF a=''detail'' THEN';
BEGIN
 SELECT pg_get_functiondef('public.citizen_fiscal_channel_v46(uuid,text,jsonb)'::regprocedure) INTO src;
 IF position('IF a=''receipt'' THEN' in src)=0 THEN
  IF position(anchor in src)=0 THEN RAISE EXCEPTION 'Fiscal detail contract changed'; END IF;
  EXECUTE replace(src,anchor,$receipt$
 IF a='receipt' THEN
 RETURN (
  SELECT jsonb_build_object(
   'case',jsonb_build_object('id',d.id,'number',d.number,'created_at',d.created_at,'subject',d.subject,'address',d.address,'body',d.body,'unit',u.name,'author_name',(SELECT full_name FROM public.profiles WHERE id=d.author_id AND municipality_id=m)),
   'institution',jsonb_build_object('municipalityId',mu.id,'name',mu.name,'city',mu.city,'state',mu.state,'address',mu.address,'phone',coalesce(nullif(mu.contact_phone,''),mu.phone),'email',coalesce(nullif(mu.contact_email,''),mu.email),'cnpj',ms.general_settings->>'cnpj','parentUnit',parent.name,'logoConfigured',coalesce(nullif(b.header_logo_object_key,''),nullif(b.logo_object_key,'')) IS NOT NULL)
  )
  FROM public.municipalities mu
  JOIN public.departments u ON u.id=d.unit_id AND u.municipality_id=mu.id
  LEFT JOIN public.departments parent ON parent.id=u.parent_department_id AND parent.municipality_id=mu.id
  LEFT JOIN public.municipality_settings ms ON ms.municipality_id=mu.id
  LEFT JOIN public.municipality_branding b ON b.municipality_id=mu.id
  WHERE mu.id=m
 );
 END IF;
 IF a='detail' THEN$receipt$);
 END IF;
END $patch$;
NOTIFY pgrst, 'reload schema';
COMMIT;
