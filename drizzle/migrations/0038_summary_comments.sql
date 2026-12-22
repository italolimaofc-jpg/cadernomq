-- Personal annotations are independent of the summary content and all publishing snapshots.
BEGIN;
CREATE TABLE IF NOT EXISTS public.summary_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  summary_id uuid NOT NULL REFERENCES public.summaries(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  quote text NOT NULL CHECK (char_length(quote) BETWEEN 1 AND 2000 AND btrim(quote) <> ''),
  prefix text NOT NULL DEFAULT '' CHECK (char_length(prefix) <= 64),
  suffix text NOT NULL DEFAULT '' CHECK (char_length(suffix) <= 64),
  start_offset integer NOT NULL CHECK (start_offset >= 0),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000 AND btrim(body) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS summary_comments_owner_summary_idx
  ON public.summary_comments(user_id, summary_id, created_at, id);
ALTER TABLE public.summary_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.summary_comments FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.summary_comments TO authenticated;
GRANT INSERT (id, summary_id, user_id, quote, prefix, suffix, start_offset, body) ON public.summary_comments TO authenticated;
GRANT UPDATE (body) ON public.summary_comments TO authenticated;
GRANT ALL ON public.summary_comments TO service_role;

DROP POLICY IF EXISTS summary_comments_select ON public.summary_comments;
CREATE POLICY summary_comments_select ON public.summary_comments FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS summary_comments_insert ON public.summary_comments;
CREATE POLICY summary_comments_insert ON public.summary_comments FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid()) AND EXISTS (
      SELECT 1 FROM public.summaries s WHERE s.id = summary_id AND s.user_id = (SELECT auth.uid())
    )
  );
DROP POLICY IF EXISTS summary_comments_update ON public.summary_comments;
CREATE POLICY summary_comments_update ON public.summary_comments FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS summary_comments_delete ON public.summary_comments;
CREATE POLICY summary_comments_delete ON public.summary_comments FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE OR REPLACE FUNCTION public.summary_comments_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.summary_comments_touch_updated_at() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS summary_comments_touch ON public.summary_comments;
CREATE TRIGGER summary_comments_touch BEFORE UPDATE ON public.summary_comments
  FOR EACH ROW EXECUTE FUNCTION public.summary_comments_touch_updated_at();
COMMIT;
