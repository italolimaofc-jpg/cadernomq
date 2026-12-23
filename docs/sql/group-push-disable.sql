-- Desativação reversível. Mantém grupos, mensagens e preferências.
BEGIN;
UPDATE caderno_group_push.settings SET enabled=false WHERE singleton;
UPDATE caderno_group_push.jobs SET state='cancelled',sent_token=NULL WHERE state='queued';
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname='caderno-group-push';
COMMIT;
