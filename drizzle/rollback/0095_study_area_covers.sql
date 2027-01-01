-- Structural reversal is for isolated HML before any personalized cover is saved.
-- In production roll back the client and keep the additive schema/preferences.
BEGIN;
LOCK TABLE public.study_area_covers IN ACCESS EXCLUSIVE MODE;
LOCK TABLE storage.objects IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.study_area_covers)
     OR EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='study-area-covers') THEN
    RAISE EXCEPTION 'Refusing to remove study-area cover preferences or images; revert clients only.';
  END IF;
END;
$$;
DROP FUNCTION public.study_area_cover_save(text,integer,integer,integer,text,text,boolean);
DROP POLICY study_area_cover_upload ON storage.objects;
DROP POLICY study_area_cover_read ON storage.objects;
DROP POLICY study_area_cover_delete ON storage.objects;
DROP TABLE public.study_area_covers;
DELETE FROM storage.buckets WHERE id='study-area-covers';
NOTIFY pgrst, 'reload schema';
COMMIT;
