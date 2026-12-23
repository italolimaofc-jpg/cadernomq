-- Security lot 2A: authoritative study RPCs; backwards-compatible rollout.
-- Run before publishing the new web client. 0047 closes legacy direct writes
-- after every client is ready. No historical answers, reviews or scores rewritten.
BEGIN;

CREATE SCHEMA IF NOT EXISTS caderno_study_internal;
REVOKE ALL ON SCHEMA caderno_study_internal FROM PUBLIC, anon, authenticated;

-- Some production environments received this table via the original mobile
-- synchronization SQL outside the Web migrations. Preserve all receipts.
CREATE TABLE IF NOT EXISTS public.question_attempt_receipts (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 event_id uuid NOT NULL,
 question_id uuid NOT NULL,
 bank text NOT NULL CHECK (bank IN ('private','public')),
 selected text NOT NULL,
 answered_at timestamptz NOT NULL,
 PRIMARY KEY(user_id,event_id)
);
ALTER TABLE public.question_attempt_receipts ADD COLUMN IF NOT EXISTS response text;
ALTER TABLE public.question_attempt_receipts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_receipts ON public.question_attempt_receipts;
CREATE POLICY own_receipts ON public.question_attempt_receipts TO authenticated
 USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
GRANT SELECT ON public.question_attempt_receipts TO authenticated;

-- Both existing mobile RPC signatures go through the same authoritative writer.
-- This internal function is reachable only through the two fixed wrappers.
CREATE OR REPLACE FUNCTION caderno_study_internal.record_attempt(
 p_user_id uuid,p_event_id uuid,p_question_id uuid,p_bank text,p_selected text,
 p_answered_at timestamptz,p_response text,p_ms integer,p_streak_cutoff bigint,p_extended boolean
) RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $attempt$
DECLARE
 uid uuid := auth.uid();
 prev jsonb := '{}'::jsonb;
 private_prev jsonb;
 hist jsonb;
 current_attempt jsonb;
 stamp bigint;
 target_kind text;
 key_text text;
 choices jsonb;
 chosen text;
 response_text text := nullif(btrim(p_response),'');
 verdict text;
 total integer;
 hits integer;
 ok boolean;
 has_vf boolean;
 mirror public.user_answers%ROWTYPE;
 prev_at bigint;
 prev_ms bigint := 0;
 streak integer := 0;
 streak_at bigint;
 cutoff bigint;
BEGIN
 IF uid IS NULL OR p_user_id IS DISTINCT FROM uid THEN
  RAISE EXCEPTION 'Conta inválida' USING ERRCODE='42501';
 END IF;
 IF p_event_id IS NULL OR p_question_id IS NULL OR p_bank IS NULL
  OR p_bank NOT IN ('private','public') OR p_selected IS NULL
  OR length(btrim(p_selected)) NOT BETWEEN 1 AND 32
  OR p_answered_at IS NULL OR NOT isfinite(p_answered_at)
  OR p_answered_at > statement_timestamp()+interval '5 minutes'
  OR (p_ms IS NOT NULL AND p_ms NOT BETWEEN 0 AND 900000)
  OR length(response_text)>12000 THEN
  RAISE EXCEPTION 'Tentativa inválida' USING ERRCODE='22023';
 END IF;
 stamp := floor(extract(epoch FROM least(p_answered_at,statement_timestamp()))*1000);
 cutoff := greatest(stamp-259200000,least(stamp,coalesce(p_streak_cutoff,stamp)));
 -- Serialize a question even before its first mirror exists.
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text||p_question_id::text||p_bank,0));

 INSERT INTO public.question_attempt_receipts(user_id,event_id,question_id,bank,selected,answered_at,response)
 VALUES(uid,p_event_id,p_question_id,p_bank,p_selected,p_answered_at,response_text)
 ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN
  IF NOT EXISTS (SELECT 1 FROM public.question_attempt_receipts r
   WHERE r.user_id=uid AND r.event_id=p_event_id AND r.question_id=p_question_id
    AND r.bank=p_bank AND r.selected=p_selected AND r.answered_at=p_answered_at
    AND r.response IS NOT DISTINCT FROM response_text) THEN
   RAISE EXCEPTION 'Evento incompatível' USING ERRCODE='22023';
  END IF;
  RETURN p_event_id;
 END IF;

 IF p_bank='private' THEN
  SELECT q.attempt,q.answer,q.options INTO private_prev,key_text,choices
   FROM public.questions q WHERE q.id=p_question_id AND q.user_id=uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Questão ou alternativa indisponível'; END IF;
 ELSE
  SELECT q.tipo,q.answer,q.options INTO target_kind,key_text,choices
   FROM public.public_questions q WHERE q.id=p_question_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Questão ou alternativa indisponível'; END IF;
 END IF;

 IF choices IS NULL OR jsonb_typeof(choices)<>'array' THEN
  RAISE EXCEPTION 'Questão ou alternativa indisponível';
 END IF;
 total := jsonb_array_length(choices);
 key_text := upper(btrim(key_text));
 has_vf := total BETWEEN 2 AND 32 AND coalesce(key_text ~ '^[VF]+$',false)
  AND length(key_text)=total AND NOT EXISTS (
   SELECT 1 FROM jsonb_array_elements(choices) o WHERE coalesce(o->>'letter','') !~ '^[0-9]+$'
  );
 IF p_bank='private' THEN
  target_kind := CASE WHEN total<2 THEN 'discursiva' WHEN has_vf THEN 'verdadeiro_falso' ELSE 'fechada' END;
 END IF;

 IF target_kind='discursiva' THEN
  -- Self-assessment is deliberately not automatic grading; retain all three choices.
  IF NOT p_extended OR total>=2 OR p_selected NOT IN ('acertou','parcial','errou')
   OR response_text IS NULL THEN RAISE EXCEPTION 'Tentativa inválida' USING ERRCODE='22023'; END IF;
  chosen := p_selected;
  verdict := chosen;
 ELSIF target_kind='verdadeiro_falso' THEN
  chosen := upper(btrim(p_selected));
  IF NOT p_extended OR NOT has_vf OR chosen !~ '^[VF]+$' OR length(chosen)<>total
   OR response_text IS NOT NULL THEN RAISE EXCEPTION 'Tentativa inválida' USING ERRCODE='22023'; END IF;
  SELECT count(*) INTO hits FROM generate_series(1,total) i WHERE substr(key_text,i,1)=substr(chosen,i,1);
  verdict := CASE WHEN hits=total THEN 'acertou' ELSE 'errou' END;
 ELSIF target_kind IN ('fechada','certo_errado') THEN
  chosen := upper(btrim(p_selected));
  IF p_extended OR response_text IS NOT NULL OR key_text IS NULL OR total<2
   OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(choices) o WHERE upper(btrim(o->>'letter'))=chosen)
   THEN RAISE EXCEPTION 'Questão ou alternativa indisponível'; END IF;
  verdict := CASE WHEN chosen=key_text THEN 'acertou' ELSE 'errou' END;
 ELSE
  RAISE EXCEPTION 'Questão ou alternativa indisponível';
 END IF;
 ok := verdict='acertou';

 SELECT * INTO mirror FROM public.user_answers a
  WHERE a.user_id=uid AND a.question_id=p_question_id AND a.bank=p_bank FOR UPDATE;
 IF FOUND AND (p_bank='public' OR private_prev IS NOT NULL) THEN
  prev := CASE WHEN jsonb_typeof(mirror.detail)='object' THEN mirror.detail ELSE '{}'::jsonb END;
  -- Preserve the legacy private history only when it corresponds to its mirror.
  IF p_bank='private' AND NOT (prev ? 'hist') AND jsonb_typeof(private_prev)='object'
   AND private_prev->>'selected'=mirror.selected AND private_prev->>'correct'=mirror.correct::text
   AND private_prev->>'at'=floor(extract(epoch FROM mirror.answered_at)*1000)::bigint::text THEN
   prev := private_prev || prev;
  END IF;
  prev_at := floor(extract(epoch FROM mirror.answered_at)*1000);
  prev := prev || jsonb_build_object('at',prev_at,'selected',mirror.selected,
   'correct',mirror.correct,'result',coalesce(mirror.result,CASE WHEN mirror.correct THEN 'acertou' ELSE 'errou' END),'response',mirror.response);
 ELSIF p_bank='private' AND jsonb_typeof(private_prev)='object' THEN
  -- Seed existing personal history without treating an unmirrored local value
  -- as proof of a newer accepted study event.
  prev := private_prev;
 END IF;

 hist := CASE WHEN jsonb_typeof(prev->'hist')='array' THEN prev->'hist'
  WHEN prev->>'at' ~ '^[0-9]{1,15}$' AND prev->>'selected' IS NOT NULL AND jsonb_typeof(prev->'correct')='boolean'
   THEN jsonb_build_array(jsonb_build_object('at',prev->'at','c',prev->'correct','s',prev->'selected'))
  ELSE '[]'::jsonb END;
 hist := hist || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('at',stamp,'c',ok,'s',chosen,'ms',p_ms)));
 SELECT coalesce(jsonb_agg(item ORDER BY ms,ord),'[]'::jsonb) INTO hist FROM (
  SELECT item,ord,CASE WHEN item->>'at' ~ '^[0-9]{1,15}$' THEN (item->>'at')::bigint END ms
   FROM jsonb_array_elements(hist) WITH ORDINALITY x(item,ord)
   WHERE jsonb_typeof(item)='object' AND item->>'at' ~ '^[0-9]{1,15}$'
    AND jsonb_typeof(item->'c')='boolean' AND jsonb_typeof(item->'s')='string'
   ORDER BY ms DESC,ord DESC LIMIT 50
 ) recent;

 IF prev_at IS NOT NULL AND prev_at>stamp THEN
  -- Out-of-order offline history must not undo a newer saved answer.
  current_attempt := prev;
 ELSE
  current_attempt := jsonb_strip_nulls(jsonb_build_object(
   'at',stamp,'selected',chosen,'correct',ok,'result',verdict,'response',response_text,
   'hits',hits,'total',CASE WHEN hits IS NOT NULL THEN total END
  ));
  IF target_kind='discursiva' THEN current_attempt := current_attempt || jsonb_build_object('selfAssessment',true); END IF;
  IF p_bank='public' AND p_ms IS NOT NULL THEN current_attempt := current_attempt || jsonb_build_object('ms',p_ms); END IF;
  IF prev->>'correct'='false' OR prev ? 'streak' THEN
   IF prev->>'streak' ~ '^[0-9]{1,7}$' THEN streak := least((prev->>'streak')::integer,1000000); END IF;
   IF prev->>'streakAt' ~ '^[0-9]{1,15}$' THEN streak_at := (prev->>'streakAt')::bigint; END IF;
   IF NOT ok THEN current_attempt := current_attempt || jsonb_build_object('streak',0);
   ELSIF streak>0 AND streak_at>cutoff THEN
    current_attempt := current_attempt || jsonb_build_object('streak',streak,'streakAt',streak_at);
   ELSE
    current_attempt := current_attempt || jsonb_build_object('streak',streak+1,'streakAt',stamp);
   END IF;
  END IF;
 END IF;
 IF p_bank='private' AND (prev ? 'ms' OR p_ms IS NOT NULL) THEN
  IF prev->>'ms' ~ '^[0-9]{1,15}$' THEN prev_ms := (prev->>'ms')::bigint; END IF;
  current_attempt := current_attempt || jsonb_build_object('ms',prev_ms+coalesce(p_ms,0));
 END IF;
 current_attempt := current_attempt || jsonb_build_object('hist',hist);

 IF p_bank='private' THEN
  UPDATE public.questions SET attempt=current_attempt WHERE id=p_question_id AND user_id=uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Questão ou alternativa indisponível'; END IF;
 END IF;
 -- The competition trigger runs only after this committed canonical answer.
 INSERT INTO public.user_answers(user_id,question_id,bank,selected,correct,result,answered_at,detail,response)
 VALUES(uid,p_question_id,p_bank,current_attempt->>'selected',(current_attempt->>'correct')::boolean,
  current_attempt->>'result',to_timestamp((current_attempt->>'at')::bigint/1000.0),
  current_attempt-'at'-'correct'-'selected'-'result'-'response',current_attempt->>'response')
 ON CONFLICT(user_id,question_id,bank) DO UPDATE SET
  selected=excluded.selected,correct=excluded.correct,result=excluded.result,
  answered_at=excluded.answered_at,detail=excluded.detail,response=excluded.response;
 RETURN p_event_id;
END
$attempt$;
REVOKE ALL ON FUNCTION caderno_study_internal.record_attempt(uuid,uuid,uuid,text,text,timestamptz,text,integer,bigint,boolean) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.sync_question_attempt(
 p_user_id uuid,p_event_id uuid,p_question_id uuid,p_bank text,p_selected text,p_answered_at timestamptz,
 p_ms integer DEFAULT NULL,p_streak_cutoff bigint DEFAULT NULL
) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path='' AS $wrapper$
 SELECT caderno_study_internal.record_attempt(p_user_id,p_event_id,p_question_id,p_bank,p_selected,p_answered_at,NULL,p_ms,p_streak_cutoff,false)
$wrapper$;
REVOKE ALL ON FUNCTION public.sync_question_attempt(uuid,uuid,uuid,text,text,timestamptz,integer,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sync_question_attempt(uuid,uuid,uuid,text,text,timestamptz,integer,bigint) TO authenticated;

-- Remove an older experimental 7-argument definition, if present, so that
-- PostgREST never sees ambiguous overloads; existing request fields still work.
DROP FUNCTION IF EXISTS public.sync_extended_question_attempt(uuid,uuid,uuid,text,text,timestamptz,text);
CREATE OR REPLACE FUNCTION public.sync_extended_question_attempt(
 p_user_id uuid,p_event_id uuid,p_question_id uuid,p_bank text,p_selected text,p_answered_at timestamptz,
 p_response text,p_ms integer DEFAULT NULL,p_streak_cutoff bigint DEFAULT NULL
) RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path='' AS $wrapper$
 SELECT caderno_study_internal.record_attempt(p_user_id,p_event_id,p_question_id,p_bank,p_selected,p_answered_at,p_response,p_ms,p_streak_cutoff,true)
$wrapper$;
REVOKE ALL ON FUNCTION public.sync_extended_question_attempt(uuid,uuid,uuid,text,text,timestamptz,text,integer,bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sync_extended_question_attempt(uuid,uuid,uuid,text,text,timestamptz,text,integer,bigint) TO authenticated;

CREATE INDEX IF NOT EXISTS flashcard_reviews_owner_card_time_idx ON public.flashcard_reviews(user_id,card_id,reviewed_at DESC);

-- Apply offline review events exactly once and only to the signed-in owner's card.
CREATE OR REPLACE FUNCTION public.sync_offline_flashcard_review(
  p_event_id uuid, p_card_id uuid, p_rating text, p_reviewed_at timestamptz
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  uid uuid := auth.uid();
  card public.flashcards%ROWTYPE;
  stamp timestamptz;
  last_review timestamptz;
  days_next integer;
  ease_next real;
  reps_next integer;
  mastery_next text;
  due_next timestamptz;
  inserted uuid;
  existing public.flashcard_reviews%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_event_id IS NULL OR p_card_id IS NULL OR p_rating IS NULL
    OR p_rating NOT IN ('nao_sei', 'dificil', 'sei') OR p_reviewed_at IS NULL
    OR NOT pg_catalog.isfinite(p_reviewed_at) THEN
    RAISE EXCEPTION 'Invalid offline review' USING ERRCODE = '22023';
  END IF;

  SELECT c.* INTO card FROM public.flashcards c
    JOIN public.flashcard_decks d ON d.id=c.deck_id AND d.user_id=uid
    WHERE c.id=p_card_id AND c.user_id=uid FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  SELECT * INTO existing FROM public.flashcard_reviews WHERE id=p_event_id;
  IF FOUND THEN
    IF existing.user_id=uid AND existing.card_id=p_card_id AND existing.rating=p_rating THEN
      RETURN 'duplicate';
    END IF;
    RAISE EXCEPTION 'Evento incompatível' USING ERRCODE='22023';
  END IF;

  stamp := LEAST(p_reviewed_at, pg_catalog.statement_timestamp());
  SELECT MAX(reviewed_at) INTO last_review FROM public.flashcard_reviews
    WHERE card_id = p_card_id AND user_id = uid;
  IF last_review IS NOT NULL AND stamp < last_review THEN
    -- Keep the historical answer without undoing a newer review from another device.
    INSERT INTO public.flashcard_reviews (id, card_id, user_id, rating, reviewed_at, interval_days, mastery)
      VALUES (p_event_id, p_card_id, uid, p_rating, stamp, card.interval_days, card.mastery)
      ON CONFLICT (id) DO NOTHING RETURNING id INTO inserted;
    IF inserted IS NULL THEN
      IF EXISTS (SELECT 1 FROM public.flashcard_reviews WHERE id=p_event_id AND user_id=uid AND card_id=p_card_id AND rating=p_rating) THEN RETURN 'duplicate'; END IF;
      RAISE EXCEPTION 'Evento incompatível' USING ERRCODE='22023';
    END IF;
    RETURN 'recorded';
  END IF;

  days_next := CASE WHEN card.mastery = 'novo' THEN 0 ELSE greatest(0,least(36500,card.interval_days))::integer END;
  ease_next := CASE WHEN card.mastery = 'novo' THEN 2.5 ELSE greatest(1.3,least(3,card.ease)) END;
  reps_next := CASE WHEN card.mastery = 'novo' THEN 0 ELSE greatest(0,least(1000000,card.reps)) END;
  IF p_rating = 'nao_sei' THEN
    reps_next := 0; days_next := 0; ease_next := GREATEST(1.3, ease_next - 0.2);
    due_next := stamp + interval '10 minutes';
  ELSIF p_rating = 'dificil' THEN
    reps_next := reps_next + 1;
    days_next := least(36500,GREATEST(1, pg_catalog.round((CASE WHEN days_next = 0 THEN 1 ELSE days_next END) * 1.2)::integer));
    ease_next := GREATEST(1.3, ease_next - 0.15);
    due_next := stamp + pg_catalog.make_interval(secs => days_next::double precision * 86400);
  ELSE
    reps_next := reps_next + 1;
    days_next := CASE WHEN reps_next = 1 THEN 1 WHEN reps_next = 2 THEN 3
                      ELSE least(36500,pg_catalog.round(days_next::numeric * ease_next::numeric)::integer) END;
    ease_next := LEAST(3, ease_next + 0.1);
    due_next := stamp + pg_catalog.make_interval(secs => days_next::double precision * 86400);
  END IF;
  mastery_next := CASE WHEN p_rating = 'nao_sei' THEN 'dificil'
    WHEN p_rating = 'sei' AND reps_next >= 3 AND days_next >= 7 THEN 'dominado' ELSE 'aprendendo' END;

  INSERT INTO public.flashcard_reviews (id, card_id, user_id, rating, reviewed_at, interval_days, mastery)
    VALUES (p_event_id, p_card_id, uid, p_rating, stamp, days_next, mastery_next)
    ON CONFLICT (id) DO NOTHING RETURNING id INTO inserted;
  IF inserted IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.flashcard_reviews WHERE id=p_event_id AND user_id=uid AND card_id=p_card_id AND rating=p_rating) THEN RETURN 'duplicate'; END IF;
    RAISE EXCEPTION 'Evento incompatível' USING ERRCODE='22023';
  END IF;

  UPDATE public.flashcards SET interval_days = days_next, ease = ease_next,
    reps = reps_next, mastery = mastery_next, last_rating = p_rating, next_due = due_next
    WHERE id = p_card_id AND user_id = uid;
  RETURN 'applied';
END;
$$;

REVOKE ALL ON FUNCTION public.sync_offline_flashcard_review(uuid, uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_offline_flashcard_review(uuid, uuid, text, timestamptz) TO authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
