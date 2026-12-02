CREATE TABLE IF NOT EXISTS public.ai_usage (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL,
 fn text NOT NULL CHECK (fn IN ('extractQuestions','deepenChat','generateFlashcards','generateFlashcardsFromErrors')),
 source text NOT NULL CHECK (source IN ('workspace','byok')),
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.ai_usage TO authenticated;
GRANT ALL ON public.ai_usage TO service_role;
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;
CREATE POLICY ai_usage_select_own ON public.ai_usage FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE INDEX ai_usage_user_source_time ON public.ai_usage(user_id, source, created_at DESC);
CREATE OR REPLACE FUNCTION public.reserve_ai_usage(_fn text, _source text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE caller uuid := auth.uid(); usage_id uuid;
BEGIN
 IF caller IS NULL THEN RAISE EXCEPTION 'AI_AUTH_REQUIRED'; END IF;
 IF _fn NOT IN ('extractQuestions','deepenChat','generateFlashcards','generateFlashcardsFromErrors') OR _source NOT IN ('workspace','byok') THEN RAISE EXCEPTION 'AI_INVALID_REQUEST'; END IF;
 IF _source = 'workspace' THEN
  IF NOT public.has_role(caller, 'admin'::public.app_role) THEN RAISE EXCEPTION 'AI_ADMIN_ONLY'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai-workspace:' || caller::text, 0));
  IF (SELECT count(*) FROM public.ai_usage WHERE user_id = caller AND source = 'workspace' AND created_at > now() - interval '24 hours') >= 300 THEN RAISE EXCEPTION 'AI_DAILY_LIMIT'; END IF;
 END IF;
 INSERT INTO public.ai_usage(user_id, fn, source) VALUES(caller, _fn, _source) RETURNING id INTO usage_id;
 RETURN usage_id;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_ai_usage(text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_ai_usage(text,text) TO authenticated, service_role;