-- Automatically draw two fixed goals per enabled group and Brasilia day.
-- Preserve historical goals and do not allow old scheduled manual goals to compete.
BEGIN;
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.study_competition_goals WHERE day>=caderno_groups_internal.competition_day()) THEN
  RAISE EXCEPTION 'Existem metas manuais atuais ou futuras. Resolva-as antes de ativar o sorteio.';
 END IF;
END $$;
ALTER TABLE public.study_competition_goals
 ADD COLUMN automatic boolean NOT NULL DEFAULT false,
 ADD COLUMN source text CHECK(source IN ('public','group','catalog','any'));
CREATE UNIQUE INDEX study_competition_automatic_goal_kind
 ON public.study_competition_goals(group_id,day,kind) WHERE automatic;
CREATE TABLE caderno_groups_internal.goal_catalog_day (
 day date PRIMARY KEY, questions jsonb NOT NULL DEFAULT '[]', decks jsonb NOT NULL DEFAULT '[]'
);
ALTER TABLE caderno_groups_internal.goal_catalog_day ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_groups_internal.goal_catalog_day FROM PUBLIC,anon,authenticated;
CREATE TABLE caderno_groups_internal.goal_draw_day (
 group_id uuid NOT NULL REFERENCES public.study_groups(id) ON DELETE CASCADE,
 day date NOT NULL, PRIMARY KEY(group_id,day)
);
ALTER TABLE caderno_groups_internal.goal_draw_day ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON caderno_groups_internal.goal_draw_day FROM PUBLIC,anon,authenticated;

-- Once per day on demand, sample metadata only, never download content.
-- Concurrent requests reuse the same snapshot, not one scan for every user/group.
CREATE FUNCTION caderno_groups_internal.ensure_goal_catalog(d date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_questions jsonb; v_decks jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM caderno_groups_internal.goal_catalog_day WHERE day=d) THEN RETURN; END IF;
 INSERT INTO caderno_groups_internal.goal_catalog_day(day) VALUES(d) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO v_questions FROM (
  SELECT area,coalesce(subject,'') subject,least(count(*),300)::int available
  FROM public.public_questions
  WHERE length(btrim(area)) BETWEEN 1 AND 160 AND area<>'*' AND length(coalesce(subject,''))<=200
  GROUP BY GROUPING SETS ((area,subject),(area))
  HAVING (grouping(subject)=1 OR coalesce(subject,'')<>'') AND count(*)>0
 ) q;
 -- The public deck catalog exposes the 300 most recent decks; use the same
 -- population so a participant can find and import a suitable deck.
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') INTO v_decks FROM (
  SELECT d.area,coalesce(d.subject,'') subject,least(count(c.id),300)::int available
  FROM (SELECT id,area,subject FROM public.flashcard_decks WHERE is_public ORDER BY created_at DESC,id LIMIT 300) d
  JOIN public.flashcards c ON c.deck_id=d.id
  WHERE length(btrim(d.area)) BETWEEN 1 AND 160 AND d.area<>'*' AND length(coalesce(d.subject,''))<=200
  GROUP BY GROUPING SETS ((d.area,d.subject),(d.area))
  HAVING (grouping(d.subject)=1 OR coalesce(d.subject,'')<>'') AND count(c.id)>0
 ) q;
 UPDATE caderno_groups_internal.goal_catalog_day SET questions=v_questions,decks=v_decks WHERE day=d;
 -- Keep a short catalog cache; the goals themselves remain for rankings/history.
 DELETE FROM caderno_groups_internal.goal_catalog_day WHERE day<d-7;
END $$;

CREATE FUNCTION caderno_groups_internal.ensure_daily_goals(p_group uuid,d date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE q record; f record; target_q int; target_f int; catalog caderno_groups_internal.goal_catalog_day;
BEGIN
 IF d IS DISTINCT FROM caderno_groups_internal.competition_day() OR
    NOT EXISTS(SELECT 1 FROM public.study_groups WHERE id=p_group AND competition_enabled) THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM caderno_groups_internal.goal_draw_day WHERE group_id=p_group AND day=d) THEN RETURN; END IF;
 PERFORM caderno_groups_internal.ensure_goal_catalog(d);
 INSERT INTO caderno_groups_internal.goal_draw_day(group_id,day) VALUES(p_group,d) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN; END IF;
 SELECT * INTO catalog FROM caderno_groups_internal.goal_catalog_day WHERE day=d;
 SELECT topic.* INTO q FROM jsonb_to_recordset(catalog.questions) AS topic(area text,subject text,available int)
 ORDER BY (available>=10) DESC,random() LIMIT 1;
 IF NOT FOUND THEN
  SELECT '*'::text area,''::text subject,20 available INTO q;
 END IF;
 -- Shared importable decks are eligible in their own group only. No private
 -- member deck metadata or personal study activity influences a common goal.
 SELECT topic.* INTO f FROM (
  SELECT area,subject,available,'public'::text source FROM jsonb_to_recordset(catalog.decks) AS p(area text,subject text,available int)
  UNION ALL
  SELECT area,coalesce(subject,''),least(sum(available),300)::int,'group'::text FROM (
   SELECT m.area,m.subject,CASE WHEN jsonb_typeof(m.payload->'items'->0->'cards')='array'
    THEN jsonb_array_length(m.payload->'items'->0->'cards') ELSE 0 END available
   FROM public.study_group_materials m WHERE m.group_id=p_group AND m.kind='deck' AND m.allow_import
    AND length(btrim(m.area)) BETWEEN 1 AND 160 AND m.area<>'*' AND length(m.subject)<=200
  ) x GROUP BY GROUPING SETS ((area,subject),(area))
  HAVING sum(available)>0 AND (grouping(subject)=1 OR coalesce(subject,'')<>'')
 ) topic ORDER BY (available>=10) DESC,random() LIMIT 1;
 IF NOT FOUND THEN
  -- If no deck is shared yet, draw a topic from the official question catalog.
  -- Everyone receives the same topic and can study/create a matching deck.
  SELECT p.area,p.subject,20 available,'catalog'::text source INTO f
  FROM jsonb_to_recordset(catalog.questions) AS p(area text,subject text,available int)
  ORDER BY (coalesce(p.subject,'')<>'') DESC, (p.available>=10) DESC,random() LIMIT 1;
  IF NOT FOUND THEN
   SELECT '*'::text area,''::text subject,20 available,'any'::text source INTO f;
  END IF;
 END IF;
 target_q:=least(q.available,10+floor(random()*11)::int);
 target_f:=least(f.available,10+floor(random()*11)::int);
 INSERT INTO public.study_competition_goals(group_id,day,kind,area,subject,target,bonus,automatic,source)
 VALUES(p_group,d,'question',q.area,coalesce(q.subject,''),target_q,target_q*2,true,CASE WHEN q.area='*' THEN 'any' ELSE 'public' END),
       (p_group,d,'deck',f.area,coalesce(f.subject,''),target_f,target_f,true,f.source);
END $$;
REVOKE ALL ON FUNCTION caderno_groups_internal.ensure_goal_catalog(date),caderno_groups_internal.ensure_daily_goals(uuid,date)
 FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION caderno_groups_internal.record_competition(p_user uuid,p_kind text,p_id uuid,p_key text,p_area text,p_subject text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g record; d date:=caderno_groups_internal.competition_day(); stamped uuid; q int; f int;
BEGIN
 IF auth.uid() IS DISTINCT FROM p_user OR p_area IS NULL OR p_subject IS NULL THEN RETURN; END IF;
 p_area:=left(p_area,160); p_subject:=left(p_subject,200);
 -- No full-catalog scan; one user's eligible memberships and point totals.
 FOR g IN SELECT m.group_id FROM public.study_group_members m JOIN public.study_groups s ON s.id=m.group_id
   WHERE m.user_id=p_user AND m.active AND s.competition_enabled ORDER BY m.group_id
 LOOP
  -- Failure to draw must never block saving a question or flashcard review.
  BEGIN
   PERFORM caderno_groups_internal.ensure_daily_goals(g.group_id,d);
  EXCEPTION WHEN OTHERS THEN
   RAISE WARNING 'Não foi possível gerar metas diárias: %', SQLSTATE;
  END;
  INSERT INTO public.study_competition_daily(group_id,user_id,day) VALUES(g.group_id,p_user,d) ON CONFLICT DO NOTHING;
  SELECT questions,cards INTO q,f FROM public.study_competition_daily
   WHERE group_id=g.group_id AND user_id=p_user AND day=d FOR UPDATE;
  IF (p_kind='question' AND q>=300) OR (p_kind='deck' AND f>=500) THEN CONTINUE; END IF;
  INSERT INTO public.study_competition_events(group_id,user_id,day,kind,item_id,event_key,area,subject)
   VALUES(g.group_id,p_user,d,p_kind,p_id,p_key,p_area,p_subject)
   ON CONFLICT DO NOTHING RETURNING item_id INTO stamped;
  IF NOT FOUND THEN CONTINUE; END IF;
  UPDATE public.study_competition_daily SET questions=questions+(p_kind='question')::int,cards=cards+(p_kind='deck')::int
   WHERE group_id=g.group_id AND user_id=p_user AND day=d;
  INSERT INTO public.study_competition_topics(group_id,user_id,day,kind,area,subject,total)
   VALUES(g.group_id,p_user,d,p_kind,p_area,p_subject,1)
   ON CONFLICT(group_id,day,user_id,kind,area,subject) DO UPDATE SET total=public.study_competition_topics.total+1;
 END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.study_competition_create_goal(p_group uuid,p_day date,p_kind text,p_area text,p_subject text,p_target int,p_bonus int)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 RAISE EXCEPTION 'As duas metas diárias são sorteadas automaticamente pelo Caderno.';
END $$;

CREATE OR REPLACE FUNCTION public.study_competition_goals_today(p_group uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE d date:=caderno_groups_internal.competition_day(); u uuid:=auth.uid();
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL OR NOT EXISTS(SELECT 1 FROM public.study_groups WHERE id=p_group AND competition_enabled) THEN RAISE EXCEPTION 'Competição indisponível.'; END IF;
 PERFORM caderno_groups_internal.ensure_daily_goals(p_group,d);
 RETURN jsonb_build_object('day',d,'goals',coalesce((
  SELECT jsonb_agg(to_jsonb(g)||jsonb_build_object('progress',least(g.target,coalesce((SELECT sum(t.total) FROM public.study_competition_topics t
    WHERE t.group_id=g.group_id AND t.day=g.day AND t.user_id=u AND t.kind=g.kind AND (g.area='*' OR t.area=g.area) AND (g.subject='' OR t.subject=g.subject)),0))) ORDER BY CASE WHEN g.kind='question' THEN 0 ELSE 1 END,g.id)
  FROM public.study_competition_goals g WHERE g.group_id=p_group AND g.day=d AND g.automatic
 ),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.study_competition_ranking(p_group uuid,p_period text DEFAULT 'week',p_offset integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' AS $$
DECLARE d date:=caderno_groups_internal.competition_day(); start_day date;
BEGIN
 IF caderno_groups_internal.role_of(p_group) IS NULL OR NOT EXISTS(SELECT 1 FROM public.study_groups WHERE id=p_group AND competition_enabled) THEN RAISE EXCEPTION 'Competição indisponível.'; END IF;
 IF p_period NOT IN ('week','month','all') OR p_period IS NULL THEN RAISE EXCEPTION 'Período inválido.'; END IF;
 PERFORM caderno_groups_internal.ensure_daily_goals(p_group,d);
 start_day:=CASE p_period WHEN 'week' THEN date_trunc('week',d::timestamp)::date WHEN 'month' THEN date_trunc('month',d::timestamp)::date ELSE '-infinity'::date END;
 RETURN (
  WITH base AS (
    SELECT user_id,sum(questions::bigint*2+cards) points FROM public.study_competition_daily
    WHERE group_id=p_group AND day>=start_day AND day<=d GROUP BY user_id
  ), completed AS (
    SELECT t.user_id,g.id,g.bonus FROM public.study_competition_goals g
    JOIN public.study_competition_topics t ON t.group_id=g.group_id AND t.day=g.day AND t.kind=g.kind AND (g.area='*' OR t.area=g.area) AND (g.subject='' OR t.subject=g.subject)
    WHERE g.group_id=p_group AND g.day>=start_day AND g.day<=d
    GROUP BY t.user_id,g.id,g.bonus,g.target HAVING sum(t.total)>=g.target
  ), bonuses AS (SELECT user_id,sum(bonus) points FROM completed GROUP BY user_id),
  scored AS (
   SELECT m.user_id,coalesce(nullif(btrim(p.display_name),''),'Estudante') name,p.avatar_path,
    coalesce(b.points,0)+coalesce(x.points,0) points
   FROM public.study_group_members m LEFT JOIN public.profiles p ON p.id=m.user_id LEFT JOIN base b ON b.user_id=m.user_id LEFT JOIN bonuses x ON x.user_id=m.user_id
   WHERE m.group_id=p_group AND m.active
  ), ranked AS (
   SELECT user_id,name,avatar_path,points,dense_rank() over(ORDER BY points DESC) rank FROM scored
  ), top3 AS (SELECT * FROM ranked WHERE points>0 ORDER BY rank,user_id LIMIT 3),
  page AS (SELECT * FROM ranked ORDER BY rank,user_id LIMIT 24 OFFSET greatest(0,least(coalesce(p_offset,0),10000)))
  SELECT jsonb_build_object('day',d,'start',CASE WHEN p_period='all' THEN NULL ELSE start_day END,
   'total',(SELECT count(*) FROM ranked),'me',(SELECT to_jsonb(r) FROM ranked r WHERE user_id=auth.uid()),
   'podium',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.rank,t.user_id) FROM top3 t),'[]'::jsonb),
   'items',coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.rank,t.user_id) FROM page t),'[]'::jsonb))
 );
END $$;
NOTIFY pgrst,'reload schema';
COMMIT;
