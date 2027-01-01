BEGIN;
CREATE TABLE public.study_area_covers (
  user_id uuid NOT NULL,
  area_key text NOT NULL CHECK(length(area_key) BETWEEN 1 AND 512 AND area_key ~ '^[a-z0-9_-]+$'),
  design smallint NOT NULL CHECK (design BETWEEN 1 AND 10),
  tone smallint NOT NULL CHECK (tone BETWEEN 1 AND 10),
  cover_area text,
  cover_original boolean NOT NULL DEFAULT true,
  image_path text UNIQUE,
  revision integer NOT NULL CHECK (revision >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, area_key)
);
ALTER TABLE public.study_area_covers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_area_covers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.study_area_covers TO authenticated;
GRANT ALL ON public.study_area_covers TO service_role;
CREATE POLICY study_area_covers_owner ON public.study_area_covers FOR SELECT TO authenticated
USING (user_id = auth.uid());

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('study-area-covers','study-area-covers',false,307200,ARRAY['image/webp'])
ON CONFLICT(id) DO NOTHING;
CREATE POLICY study_area_cover_upload ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id='study-area-covers' AND length(split_part(name,'/',2)) BETWEEN 1 AND 512 AND name ~ ('^' || auth.uid()::text || '/[a-z0-9_-]+/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$'));
CREATE POLICY study_area_cover_read ON storage.objects FOR SELECT TO authenticated
USING (bucket_id='study-area-covers' AND split_part(name,'/',1)=auth.uid()::text);
CREATE POLICY study_area_cover_delete ON storage.objects FOR DELETE TO authenticated
USING (bucket_id='study-area-covers' AND split_part(name,'/',1)=auth.uid()::text
 AND NOT EXISTS (SELECT 1 FROM public.study_area_covers c WHERE c.image_path=name));

CREATE FUNCTION public.study_area_cover_save(
  p_area_key text,p_expected_revision integer,p_design integer,p_tone integer,
  p_image_path text,p_cover_area text,p_cover_original boolean
) RETURNS public.study_area_covers
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  owner_id uuid := auth.uid();
  result public.study_area_covers;
  gallery text[] := ARRAY['cardiologia','pediatria','neonatologia','acupuntura','anestesiologia','bioquimica','cirurgia_abdominal','cirurgia_bucomaxilofacial','cirurgia_cabeca_e_pescoco','cirurgia_geral','cirurgia_infantil','cirurgia_oncologica','cirurgia_plastica','cirurgia_toracica','cirurgia_vascular','cuidados_paliativos','dermatologia','dor','emergencias_pediatricas','endocrinologia','etica_medica','farmacologia','gastroenterologia','genetica_medica','geriatria','ginecologia','hematologia','hepatologia','homeopatia','imunologia','infectologia','mastologia','medicina_de_emergencia','medicina_de_familia_e_comunidade','medicina_fisica_e_reabilitacao','medicina_intensiva','medicina_legal','medicina_nuclear','medicina_preventiva','nefrologia','neurocirurgia','neurologia','neuropediatria','nutrologia','obstetricia','oftalmologia','oncologia','ortopedia','otorrinolaringologia','patologia','pneumologia','psiquiatria','radiologia_e_diagnostico_por_imagem','reumatologia','traumatologia','urologia'];
BEGIN
  IF owner_id IS NULL THEN RAISE EXCEPTION 'Conta não autenticada' USING ERRCODE='42501'; END IF;
  IF p_area_key IS NULL OR length(p_area_key)>512 OR
      NOT (p_area_key=ANY(gallery) OR p_area_key ~ '^custom-[a-z0-9]+(_[a-z0-9]+)*$') OR
      p_expected_revision IS NULL OR p_expected_revision<0 OR
      p_design IS NULL OR p_design NOT BETWEEN 1 AND 10 OR
      p_tone IS NULL OR p_tone NOT BETWEEN 1 AND 10 OR p_cover_original IS NULL OR
      (p_cover_area IS NOT NULL AND NOT p_cover_area=ANY(gallery))
  THEN RAISE EXCEPTION 'Capa inválida' USING ERRCODE='22023'; END IF;
  IF p_image_path IS NOT NULL THEN
    IF p_image_path !~ ('^' || owner_id::text || '/' || p_area_key || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$')
       OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='study-area-covers' AND o.name=p_image_path
         AND lower(o.metadata->>'mimetype')='image/webp'
         AND CASE WHEN o.metadata->>'size' ~ '^[0-9]{1,6}$' THEN (o.metadata->>'size')::integer BETWEEN 1 AND 307200 ELSE false END FOR SHARE)
    THEN RAISE EXCEPTION 'Imagem de capa inválida' USING ERRCODE='22023'; END IF;
  END IF;
  IF p_expected_revision=0 THEN
    INSERT INTO public.study_area_covers(user_id,area_key,design,tone,image_path,revision,cover_area,cover_original)
    VALUES(owner_id,p_area_key,p_design,p_tone,p_image_path,1,p_cover_area,p_cover_original)
    ON CONFLICT(user_id,area_key) DO NOTHING RETURNING * INTO result;
  ELSE
    UPDATE public.study_area_covers SET design=p_design,tone=p_tone,image_path=p_image_path,revision=revision+1,
       cover_area=p_cover_area,cover_original=p_cover_original,updated_at=now()
    WHERE user_id=owner_id AND area_key=p_area_key AND revision=p_expected_revision RETURNING * INTO result;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Capa alterada em outro dispositivo' USING ERRCODE='PT409'; END IF;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.study_area_cover_save(text,integer,integer,integer,text,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.study_area_cover_save(text,integer,integer,integer,text,text,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
