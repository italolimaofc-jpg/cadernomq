BEGIN;

DROP POLICY IF EXISTS "insert own reports" ON public.question_reports;
CREATE POLICY "insert own reports" ON public.question_reports FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND status = 'pendente'
  AND resolved_at IS NULL
);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  caller uuid := auth.uid();
BEGIN
  IF caller IS NULL THEN RETURN false; END IF;
  IF caller = _user_id OR EXISTS (
    SELECT FROM public.user_roles WHERE user_id = caller AND role = 'admin'
  ) THEN
    RETURN EXISTS (
      SELECT FROM public.user_roles WHERE user_id = _user_id AND role = _role
    );
  END IF;
  RETURN false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated;

COMMIT;
