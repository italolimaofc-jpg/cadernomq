-- Desative o recurso nos clientes antes. Preserva o histórico de todas as tentativas públicas.
-- Remove apenas o agendamento e recibos da Questão do dia; não reaplique no mesmo dia após rollback.
BEGIN;
DROP FUNCTION IF EXISTS public.submit_daily_question(date,uuid,text,bigint);
DROP FUNCTION IF EXISTS public.get_daily_question();
DROP FUNCTION IF EXISTS public._daily_question_candidate(date,uuid);
DROP TABLE IF EXISTS public.daily_question_responses;
DROP TABLE IF EXISTS public.daily_questions;
COMMIT;
