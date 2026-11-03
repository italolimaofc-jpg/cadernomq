ALTER TABLE public.user_answers ADD COLUMN response text, ADD COLUMN result text, ADD COLUMN detail jsonb;
UPDATE public.user_answers SET result = CASE WHEN correct THEN 'acertou' ELSE 'errou' END;
ALTER TABLE public.user_answers ADD CONSTRAINT user_answers_result_check CHECK (result IS NULL OR result IN ('acertou','parcial','errou'));
ALTER TABLE public.public_questions DROP CONSTRAINT public_questions_tipo_check;
ALTER TABLE public.public_questions ADD CONSTRAINT public_questions_tipo_check CHECK (tipo IN ('fechada','certo_errado','verdadeiro_falso','discursiva'));