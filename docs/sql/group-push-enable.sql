-- Execute somente após migração 0059, credenciais e aceite em homologação.
-- pg_net e pg_cron precisam estar disponíveis/permitidos na hospedagem.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_net;
CREATE EXTENSION IF NOT EXISTS pg_cron;
-- Não deixe a fila HTTP expor tokens a papéis de clientes.
REVOKE ALL ON net.http_request_queue,net._http_response FROM PUBLIC,anon,authenticated;
-- Opcional, mas recomendado: habilitar segurança do Expo Push Service e
-- cadastrar o access token no Vault com nome caderno_expo_push_access_token.
-- Nunca inclua o token neste arquivo ou em clientes.
SELECT cron.schedule('caderno-group-push','10 seconds','SELECT caderno_group_push.tick()');
UPDATE caderno_group_push.settings SET enabled=true WHERE singleton;
COMMIT;
