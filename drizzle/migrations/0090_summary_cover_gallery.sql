BEGIN;

-- Independent artwork collection; NULL keeps the summary's own classification.
ALTER TABLE public.summary_covers
  ADD COLUMN cover_area text,
  ADD COLUMN cover_original boolean NOT NULL DEFAULT true,
  ADD CONSTRAINT summary_covers_cover_area_check CHECK (
    cover_area IS NULL OR cover_area IN (
      'cardiologia', 'pediatria', 'neonatologia', 'acupuntura',
      'anestesiologia', 'bioquimica', 'cirurgia_abdominal', 'cirurgia_bucomaxilofacial',
      'cirurgia_cabeca_e_pescoco', 'cirurgia_geral', 'cirurgia_infantil', 'cirurgia_oncologica',
      'cirurgia_plastica', 'cirurgia_toracica', 'cirurgia_vascular', 'cuidados_paliativos',
      'dermatologia', 'dor', 'emergencias_pediatricas', 'endocrinologia',
      'etica_medica', 'farmacologia', 'gastroenterologia', 'genetica_medica',
      'geriatria', 'ginecologia', 'hematologia', 'hepatologia',
      'homeopatia', 'imunologia', 'infectologia', 'mastologia',
      'medicina_de_emergencia', 'medicina_de_familia_e_comunidade', 'medicina_fisica_e_reabilitacao', 'medicina_intensiva',
      'medicina_legal', 'medicina_nuclear', 'medicina_preventiva', 'nefrologia',
      'neurocirurgia', 'neurologia', 'neuropediatria', 'nutrologia',
      'obstetricia', 'oftalmologia', 'oncologia', 'ortopedia',
      'otorrinolaringologia', 'patologia', 'pneumologia', 'psiquiatria',
      'radiologia_e_diagnostico_por_imagem', 'reumatologia', 'traumatologia', 'urologia'
    )
  );

-- Old clients select only in the summary's own collection, and their
-- standard selection always includes a tone. An old client's standard save
-- therefore resets any cross-area override (even when its design number is
-- unchanged). Choosing/uploading a custom image preserves hidden v2 metadata.
-- The RPC signature, locking, validation and permissions remain unchanged.
CREATE OR REPLACE FUNCTION public.summary_cover_save(
  p_summary_id uuid, p_expected_revision integer, p_design integer, p_tone integer,
  p_image_path text DEFAULT NULL
) RETURNS public.summary_covers
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,storage,pg_catalog AS $$
DECLARE
  v_owner uuid := auth.uid();
  v_cover public.summary_covers;
  v_revision integer;
BEGIN
  IF v_owner IS NULL OR NOT EXISTS(
    SELECT 1 FROM public.summaries WHERE id=p_summary_id AND user_id=v_owner FOR UPDATE
  ) THEN RAISE EXCEPTION 'Resumo inexistente ou não autorizado' USING ERRCODE='42501'; END IF;
  IF p_expected_revision IS NULL OR p_expected_revision < 0 OR p_design IS NULL
     OR p_design NOT BETWEEN 1 AND 10 OR p_tone IS NULL OR p_tone NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'Capa inválida' USING ERRCODE='22023';
  END IF;
  SELECT revision INTO v_revision FROM public.summary_covers WHERE summary_id=p_summary_id;
  IF COALESCE(v_revision,0) <> p_expected_revision THEN
    RAISE EXCEPTION 'Capa alterada em outro dispositivo' USING ERRCODE='40001';
  END IF;
  IF p_image_path IS NOT NULL THEN
    IF p_image_path !~ ('^' || v_owner::text || '/' || p_summary_id::text || '/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$')
      OR NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='summary-covers' AND o.name=p_image_path
       AND lower(o.metadata->>'mimetype')='image/webp' AND (o.metadata->>'size')::bigint BETWEEN 1 AND 307200 FOR SHARE) THEN
      RAISE EXCEPTION 'Imagem de capa inválida' USING ERRCODE='22023';
    END IF;
  END IF;
  INSERT INTO public.summary_covers(summary_id,design,tone,image_path,revision,cover_area,cover_original)
  VALUES(p_summary_id,p_design,p_tone,p_image_path,COALESCE(v_revision,0)+1,NULL,p_image_path IS NOT NULL)
  ON CONFLICT(summary_id) DO UPDATE SET design=EXCLUDED.design,tone=EXCLUDED.tone,image_path=EXCLUDED.image_path,
      revision=EXCLUDED.revision,updated_at=now(),
      cover_area=CASE WHEN EXCLUDED.image_path IS NULL THEN NULL ELSE summary_covers.cover_area END,
      cover_original=CASE WHEN EXCLUDED.image_path IS NULL THEN false ELSE summary_covers.cover_original END
  RETURNING * INTO v_cover;
  RETURN v_cover;
END;
$$;
-- Reuse the v1 ownership, revision locking and Storage checks; both writes are
-- part of one transaction. The old RPC remains callable with its original args.
CREATE FUNCTION public.summary_cover_save_v2(
  p_summary_id uuid, p_expected_revision integer, p_design integer, p_tone integer,
  p_image_path text, p_cover_area text, p_cover_original boolean
) RETURNS public.summary_covers
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,storage,pg_catalog AS $$
DECLARE
  v_cover public.summary_covers;
  v_cas_message text;
BEGIN
  IF p_cover_original IS NULL OR (
    p_cover_area IS NOT NULL AND p_cover_area NOT IN (
      'cardiologia', 'pediatria', 'neonatologia', 'acupuntura',
      'anestesiologia', 'bioquimica', 'cirurgia_abdominal', 'cirurgia_bucomaxilofacial',
      'cirurgia_cabeca_e_pescoco', 'cirurgia_geral', 'cirurgia_infantil', 'cirurgia_oncologica',
      'cirurgia_plastica', 'cirurgia_toracica', 'cirurgia_vascular', 'cuidados_paliativos',
      'dermatologia', 'dor', 'emergencias_pediatricas', 'endocrinologia',
      'etica_medica', 'farmacologia', 'gastroenterologia', 'genetica_medica',
      'geriatria', 'ginecologia', 'hematologia', 'hepatologia',
      'homeopatia', 'imunologia', 'infectologia', 'mastologia',
      'medicina_de_emergencia', 'medicina_de_familia_e_comunidade', 'medicina_fisica_e_reabilitacao', 'medicina_intensiva',
      'medicina_legal', 'medicina_nuclear', 'medicina_preventiva', 'nefrologia',
      'neurocirurgia', 'neurologia', 'neuropediatria', 'nutrologia',
      'obstetricia', 'oftalmologia', 'oncologia', 'ortopedia',
      'otorrinolaringologia', 'patologia', 'pneumologia', 'psiquiatria',
      'radiologia_e_diagnostico_por_imagem', 'reumatologia', 'traumatologia', 'urologia'
    )
  ) THEN
    RAISE EXCEPTION 'Capa inválida' USING ERRCODE='22023';
  END IF;
  -- v1 locks the owner's summary row, validates the revision and image metadata
  -- and increments the revision exactly once. If this second statement fails,
  -- PostgreSQL rolls back the entire function, including v1's update.
  BEGIN
    v_cover := public.summary_cover_save(
      p_summary_id,p_expected_revision,p_design,p_tone,p_image_path
    );
  EXCEPTION WHEN SQLSTATE '40001' THEN
    -- Explicit HTTP conflict avoids automatic serialization retries for stale CAS.
    -- A genuine serialization failure from PostgreSQL must still propagate.
    GET STACKED DIAGNOSTICS v_cas_message = MESSAGE_TEXT;
    IF v_cas_message = 'Capa alterada em outro dispositivo' THEN
      RAISE EXCEPTION 'Capa alterada em outro dispositivo' USING ERRCODE='PT409';
    END IF;
    RAISE;
  END;
  UPDATE public.summary_covers SET
    cover_area=p_cover_area, cover_original=p_cover_original
  WHERE summary_id=v_cover.summary_id
  RETURNING * INTO v_cover;
  RETURN v_cover;
END;
$$;
REVOKE ALL ON FUNCTION public.summary_cover_save_v2(uuid,integer,integer,integer,text,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.summary_cover_save_v2(uuid,integer,integer,integer,text,text,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
