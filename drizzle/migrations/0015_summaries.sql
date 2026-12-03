CREATE TABLE IF NOT EXISTS public.summaries (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL,
  area text NOT NULL,
  subject text NOT NULL,
  content text NOT NULL DEFAULT '',
  is_public boolean NOT NULL DEFAULT false,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.summaries TO authenticated;
GRANT ALL ON public.summaries TO service_role;

ALTER TABLE public.summaries ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS summaries_area_subject_idx ON public.summaries (area, subject);
CREATE INDEX IF NOT EXISTS summaries_user_id_idx ON public.summaries (user_id);

DROP POLICY IF EXISTS "summaries select own or public" ON public.summaries;
CREATE POLICY "summaries select own or public" ON public.summaries
  FOR SELECT TO authenticated USING (user_id = auth.uid() OR is_public = true);

DROP POLICY IF EXISTS "summaries insert own" ON public.summaries;
CREATE POLICY "summaries insert own" ON public.summaries
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "summaries update own" ON public.summaries;
CREATE POLICY "summaries update own" ON public.summaries
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "summaries delete own" ON public.summaries;
CREATE POLICY "summaries delete own" ON public.summaries
  FOR DELETE TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.summaries_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS summaries_touch_updated_at ON public.summaries;
CREATE TRIGGER summaries_touch_updated_at
  BEFORE UPDATE ON public.summaries
  FOR EACH ROW EXECUTE FUNCTION public.summaries_touch_updated_at();

CREATE OR REPLACE FUNCTION public.fork_summary(p_summary_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Não autenticado';
  END IF;

  INSERT INTO public.summaries (user_id, title, area, subject, content, is_public)
  SELECT auth.uid(), s.title || ' (cópia)', s.area, s.subject, s.content, false
  FROM public.summaries s
  WHERE s.id = p_summary_id AND (s.is_public = true OR s.user_id = auth.uid())
  RETURNING id INTO v_new_id;

  IF v_new_id IS NULL THEN
    RAISE EXCEPTION 'Resumo não encontrado ou não é público';
  END IF;

  RETURN v_new_id;
END;
$$;

REVOKE ALL ON FUNCTION public.fork_summary(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fork_summary(uuid) TO authenticated;