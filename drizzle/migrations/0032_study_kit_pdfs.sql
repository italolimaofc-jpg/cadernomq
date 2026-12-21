-- Vínculos privados: anexar um PDF não altera as permissões do arquivo.
BEGIN;

CREATE TABLE public.study_kit_pdfs (
  kit_id uuid NOT NULL REFERENCES public.study_kits(id) ON DELETE CASCADE,
  pdf_id uuid NOT NULL REFERENCES public.study_pdfs(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kit_id, pdf_id)
);
CREATE INDEX study_kit_pdfs_owner_kit_created_idx
  ON public.study_kit_pdfs(owner_id, kit_id, created_at DESC, pdf_id DESC);
CREATE INDEX study_kit_pdfs_pdf_idx ON public.study_kit_pdfs(pdf_id);
ALTER TABLE public.study_kit_pdfs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.study_kit_pdfs FROM public, anon, authenticated;
GRANT SELECT, DELETE ON public.study_kit_pdfs TO authenticated;

CREATE POLICY study_kit_pdfs_owner_read ON public.study_kit_pdfs
  FOR SELECT TO authenticated USING (owner_id = (SELECT auth.uid()));
CREATE POLICY study_kit_pdfs_owner_unlink ON public.study_kit_pdfs
  FOR DELETE TO authenticated USING (owner_id = (SELECT auth.uid()));

CREATE FUNCTION public.link_study_kit_pdf(p_kit_id uuid, p_pdf_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_owner uuid := auth.uid();
BEGIN
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'Entre para vincular arquivos.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.study_kits
    WHERE id = p_kit_id AND owner_id = v_owner FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kit ou PDF indisponível.' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.study_pdfs
    WHERE id = p_pdf_id AND user_id = v_owner AND ready FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kit ou PDF indisponível.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.study_kit_pdfs(kit_id, pdf_id, owner_id)
    VALUES (p_kit_id, p_pdf_id, v_owner)
    ON CONFLICT (kit_id, pdf_id) DO NOTHING;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.link_study_kit_pdf(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.link_study_kit_pdf(uuid, uuid) TO authenticated;

-- Ponto de integração para as tabelas/RPCs de compartilhamento explícito.
COMMIT;
