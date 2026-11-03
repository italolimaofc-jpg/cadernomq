ALTER TABLE public.public_questions ADD COLUMN instituicao text, ADD COLUMN tipo text NOT NULL DEFAULT 'fechada';
UPDATE public.public_questions SET instituicao = banca;
UPDATE public.public_questions SET tipo = CASE
  WHEN jsonb_array_length(options) < 2 THEN 'discursiva'
  WHEN (SELECT string_agg(o->>'letter', '' ORDER BY o->>'letter') FROM jsonb_array_elements(options) o) IN ('FV','CE') THEN 'certo_errado'
  ELSE 'fechada' END;
ALTER TABLE public.public_questions ADD CONSTRAINT public_questions_tipo_check CHECK (tipo IN ('fechada','certo_errado','discursiva'));
COMMENT ON COLUMN public.public_questions.banca IS 'DEPRECATED: replaced by instituicao';