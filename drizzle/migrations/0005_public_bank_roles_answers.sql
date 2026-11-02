CREATE TYPE public.app_role AS ENUM ('admin', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own roles select" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

INSERT INTO public.user_roles (user_id, role)
SELECT id, 'admin'::public.app_role FROM auth.users WHERE email = 'italo.lsales@ufpe.br'
ON CONFLICT DO NOTHING;

ALTER TABLE public.questions ADD COLUMN banca text, ADD COLUMN ano integer;

CREATE TABLE public.public_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL DEFAULT auth.uid(),
  area text NOT NULL DEFAULT 'Geral',
  subject text NOT NULL,
  statement text NOT NULL,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  answer text NOT NULL,
  explanation text,
  banca text,
  ano integer,
  images text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.public_questions TO authenticated;
GRANT ALL ON public.public_questions TO service_role;
ALTER TABLE public.public_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "auth read public questions" ON public.public_questions FOR SELECT TO authenticated USING (true);
CREATE POLICY "admin insert public questions" ON public.public_questions FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "admin update public questions" ON public.public_questions FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "admin delete public questions" ON public.public_questions FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.user_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  question_id uuid NOT NULL,
  bank text NOT NULL CHECK (bank IN ('public', 'private')),
  selected text NOT NULL,
  correct boolean NOT NULL,
  answered_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, question_id, bank)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_answers TO authenticated;
GRANT ALL ON public.user_answers TO service_role;
ALTER TABLE public.user_answers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own answers select" ON public.user_answers FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "own answers insert" ON public.user_answers FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own answers update" ON public.user_answers FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own answers delete" ON public.user_answers FOR DELETE TO authenticated USING (auth.uid() = user_id);

INSERT INTO public.user_answers (user_id, question_id, bank, selected, correct, answered_at)
SELECT user_id, id, 'private', attempt->>'selected', COALESCE((attempt->>'correct')::boolean, false),
  COALESCE(to_timestamp((attempt->>'at')::bigint / 1000.0), now())
FROM public.questions WHERE attempt IS NOT NULL AND attempt->>'selected' IS NOT NULL
ON CONFLICT DO NOTHING;