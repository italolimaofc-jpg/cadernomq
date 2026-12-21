-- Questão do dia: seleção comum, resposta privada e uma tentativa no histórico público.
-- Pré-requisito: gravador compartilhado já adotado no site e no app.
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.sync_question_attempt(uuid,uuid,uuid,text,text,timestamptz,integer,bigint)') IS NULL THEN
    RAISE EXCEPTION 'Instale e valide o gravador compartilhado de tentativas antes desta migração.';
  END IF;
END $$;

CREATE TABLE public.daily_questions (
  day date PRIMARY KEY,
  question_id uuid NOT NULL,
  area text NOT NULL,
  subject text NOT NULL,
  statement text NOT NULL,
  source_options jsonb NOT NULL,
  options jsonb NOT NULL,
  correct text NOT NULL,
  explanation text NOT NULL
);
CREATE INDEX daily_questions_question_day_idx ON public.daily_questions(question_id, day DESC);

CREATE TABLE public.daily_question_responses (
  day date NOT NULL REFERENCES public.daily_questions(day),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  selected text NOT NULL,
  event_id uuid NOT NULL,
  answered_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, day)
);
ALTER TABLE public.daily_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_question_responses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_questions, public.daily_question_responses FROM public, anon, authenticated;

-- Apenas as alternativas A..G transcritas na ordem canônica, sem depender de mídia externa.
-- Interna: nenhum cliente pode solicitar respostas ou opções por identificador arbitrário.
CREATE FUNCTION public._daily_question_candidate(p_day date, p_question_id uuid DEFAULT NULL)
RETURNS public.daily_questions
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT p_day, q.id, q.area, q.subject, q.statement, q.options,
         opt.texts, q.answer, q.explanation
  FROM public.public_questions AS q
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(o.value->>'text' ORDER BY o.n) AS texts,
           count(*) AS n_opts,
           bool_and(o.value->>'letter' = chr(64 + o.n::integer)
             AND coalesce(length(btrim(o.value->>'text')) BETWEEN 1 AND 450, false)
             AND coalesce(o.value->>'text', '') !~* '(\[imagem\]|\[ilegível\]|<img|!\[)') AS is_valid,
           bool_or(o.value->>'letter' = q.answer) AS has_answer
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(q.options) = 'array' THEN q.options ELSE '[]'::jsonb END)
      WITH ORDINALITY AS o(value, n)
  ) AS opt
  LEFT JOIN LATERAL (
    SELECT max(d.day) AS last_seen FROM public.daily_questions AS d
    WHERE d.question_id = q.id AND d.day < p_day
  ) AS recent ON true
  WHERE q.tipo = 'fechada' AND (p_question_id IS NULL OR q.id = p_question_id)
    AND length(btrim(q.statement)) BETWEEN 10 AND 1000
    AND q.statement !~* '(\[imagem\]|\[ilegível\]|<img|!\[)'
    AND cardinality(q.images) = 0
    AND length(btrim(q.explanation)) BETWEEN 1 AND 30000
    AND opt.n_opts BETWEEN 2 AND 7 AND opt.is_valid AND opt.has_answer
    AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(q.options) = 'array' THEN q.options ELSE '[]'::jsonb END) AS entry(value)
      WHERE jsonb_typeof(entry.value) <> 'object'
         OR jsonb_typeof(entry.value->'text') IS DISTINCT FROM 'string'
         OR jsonb_typeof(entry.value->'letter') IS DISTINCT FROM 'string'
    )
    AND q.answer ~ '^[A-G]$'
  ORDER BY
    recent.last_seen IS NOT NULL AND recent.last_seen >= p_day - 90,
    -- Evite repetir a área dos últimos três dias quando houver alternativa.
    EXISTS (
      SELECT 1 FROM public.daily_questions AS d
      WHERE d.day BETWEEN p_day - 3 AND p_day - 1 AND d.area = q.area
    ),
    recent.last_seen ASC NULLS FIRST,
    hashtext(p_day::text || ':' || q.id::text), q.id
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public._daily_question_candidate(date, uuid) FROM public, anon, authenticated;

CREATE FUNCTION public.get_daily_question()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_day date := timezone('America/Sao_Paulo', transaction_timestamp())::date;
  v_question public.daily_questions;
  v_selected text;
  v_source_current boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Entre para ver a questão do dia.' USING ERRCODE = '42501'; END IF;

  SELECT * INTO v_question FROM public.daily_questions WHERE day = v_day;
  IF NOT FOUND THEN
    -- Só a primeira visita do dia escolhe. O restante do painel não espera por esta chamada.
    PERFORM pg_advisory_xact_lock(17301984, v_day - DATE '2000-01-01');
    SELECT * INTO v_question FROM public.daily_questions WHERE day = v_day;
    IF NOT FOUND THEN
      SELECT * INTO v_question FROM public._daily_question_candidate(v_day);
      IF v_question.question_id IS NOT NULL THEN
        INSERT INTO public.daily_questions SELECT (v_question).*;
      END IF;
    END IF;
  END IF;

  IF v_question.question_id IS NOT NULL THEN
    SELECT selected INTO v_selected FROM public.daily_question_responses
      WHERE user_id = v_uid AND day = v_day;
    -- Se a fonte foi retirada ou editada, preserve a correção de quem já respondeu.
    -- Não aceite novas tentativas sobre texto, alternativas ou gabarito desatualizados.
    SELECT EXISTS (
      SELECT 1 FROM public.public_questions AS q
      WHERE q.id = v_question.question_id AND q.tipo = 'fechada'
        AND q.statement = v_question.statement AND q.options = v_question.source_options
        AND q.answer = v_question.correct AND cardinality(q.images) = 0
    ) INTO v_source_current;
  END IF;

  RETURN jsonb_build_object(
    'day', to_char(v_day, 'YYYY-MM-DD'),
    'expires_at', timezone('America/Sao_Paulo', (v_day + 1)::timestamp),
    'question', CASE WHEN v_question.question_id IS NOT NULL AND (v_source_current OR v_selected IS NOT NULL)
      THEN jsonb_build_object('id', v_question.question_id, 'area', v_question.area,
        'subject', v_question.subject, 'statement', v_question.statement, 'options', v_question.options)
    END,
    'response', CASE WHEN v_selected IS NOT NULL THEN
      jsonb_build_object('selected', v_selected, 'correct', v_question.correct,
        'is_correct', v_selected = v_question.correct, 'explanation', v_question.explanation)
    END
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_daily_question() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_daily_question() TO authenticated;

CREATE FUNCTION public.submit_daily_question(
  p_day date, p_question_id uuid, p_answer text, p_streak_cutoff bigint DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := transaction_timestamp();
  v_day date := timezone('America/Sao_Paulo', v_now)::date;
  v_ms bigint := floor(extract(epoch FROM v_now) * 1000);
  v_question public.daily_questions;
  v_event uuid := gen_random_uuid();
  v_selected text := upper(btrim(p_answer));
  v_cutoff bigint := greatest(v_ms - 31536000000, least(v_ms, coalesce(p_streak_cutoff, v_ms)));
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Entre para responder.' USING ERRCODE = '42501'; END IF;
  IF p_day IS DISTINCT FROM v_day THEN
    RAISE EXCEPTION 'A questão do dia mudou. Atualize o Painel.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_question FROM public.daily_questions WHERE day = v_day;
  IF v_question.question_id IS NULL OR p_question_id IS DISTINCT FROM v_question.question_id THEN
    RAISE EXCEPTION 'A questão do dia não está mais disponível.' USING ERRCODE = '22023';
  END IF;

  -- O recibo único por conta/dia e a tentativa são confirmados juntos. Se o gravador
  -- falhar, o recibo também é revertido. Em dois clientes, vence a primeira gravação.
  IF EXISTS (SELECT 1 FROM public.daily_question_responses WHERE user_id = v_uid AND day = v_day) THEN
    RETURN public.get_daily_question();
  END IF;
  IF v_selected IS NULL OR v_selected !~ '^[A-G]$'
      OR ascii(v_selected) - 64 > jsonb_array_length(v_question.options) THEN
    RAISE EXCEPTION 'Alternativa inválida.' USING ERRCODE = '22023';
  END IF;

  PERFORM 1 FROM public.public_questions AS q
    WHERE q.id = p_question_id AND q.tipo = 'fechada'
      AND q.statement = v_question.statement AND q.options = v_question.source_options
      AND q.answer = v_question.correct AND cardinality(q.images) = 0
    FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A questão do dia não está mais disponível.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.daily_question_responses(day,user_id,selected,event_id,answered_at)
    VALUES(v_day,v_uid,v_selected,v_event,v_now) ON CONFLICT (user_id,day) DO NOTHING;
  IF FOUND THEN
    IF public.sync_question_attempt(v_uid,v_event,p_question_id,'public',v_selected,v_now,NULL,v_cutoff) IS DISTINCT FROM v_event THEN
      RAISE EXCEPTION 'Não foi possível confirmar a tentativa.';
    END IF;
  END IF;
  RETURN public.get_daily_question();
END;
$$;
REVOKE ALL ON FUNCTION public.submit_daily_question(date, uuid, text, bigint) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.submit_daily_question(date, uuid, text, bigint) TO authenticated;

COMMIT;
