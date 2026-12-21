# Relatos, permissões e histórico do Aprofundar

## Preparação

1. No Lovable, abra o projeto correto e acesse **Cloud → Secrets → Add secret**. Cadastre `DEEPEN_HISTORY_SECRET` como segredo exclusivo do servidor. Use pelo menos 32 bytes de entropia de um gerenciador de segredos. Mantenha o mesmo valor entre instâncias do mesmo ambiente e valores independentes entre ambientes. Nunca use prefixo `VITE_`, chat, repositório ou logs para guardar o valor.
2. Verifique em homologação se o runtime TanStack Start recebe a variável em `process.env`. Um segredo disponível apenas nas Edge Functions não atende ao servidor do site. Sem a variável ou com valor vazio, o Aprofundar recusa inclusive a primeira pergunta antes de reservar cota. Não há chave alternativa.
3. Confira no banco de destino as políticas de `question_reports` da 0009, os papéis da 0005 e a presença da 0034. Confirme que não há outra política permissiva de INSERT ou UPDATE para usuários comuns. Salve uma exportação de **somente esquema** de public com permissões, incluindo a definição e os privilégios de `public.has_role(uuid, public.app_role)` e a política `"insert own reports"`. Guarde a exportação em local restrito.

## Aplicação

Execute apenas [0035_security_permissions.sql](../drizzle/migrations/0035_security_permissions.sql) inteira no editor SQL de homologação com o proprietário dos objetos. O arquivo inclui BEGIN e COMMIT e segue o fluxo manual da 0034, fora do journal automático. Não reproduza a sequência de migrações antigas sobre o banco atual. Após aprovação, repita no destino autorizado. O SQL não altera registros.

Publique cliente e servidor na mesma versão após autorização. O servidor verifica HMAC-SHA-256 da conta e de todos os turnos anteriores antes da IA. A pergunta nova fica fora da assinatura até a resposta. O cliente guarda a assinatura em memória. Históricos válidos com a mesma chave continuam aceitos. Conversas sem assinatura, adulteradas ou de outra chave exigem **Reiniciar conversa**. Recarregue clientes anteriores à atualização. O mecanismo comprova a integridade dos turnos anteriores, sem filtrar o conteúdo das novas perguntas.

## Conferência

- Teste uma sessão anônima, uma comum e uma administrativa. A consulta de papel anônima deve falhar. A conta comum consulta o próprio papel e recebe falso para terceiros. Confira a entrada, o perfil, os bancos público e privado, a Comunidade e o retorno de login por link de kit.
- No site e no Android, envie um relato. Confira que aparece pendente e sem data de resolução, que só o administrador consegue tratá-lo e que relatos anteriores permanecem intactos.
- Compartilhe um kit com imagem privada, importe por outra conta e confira a imagem e a revogação. Teste dois turnos de conversa e o reinício após assinatura inválida. Não registre credenciais nem conteúdo pessoal.

## Reversão

Se a transação falhar antes do COMMIT, execute `ROLLBACK` na mesma sessão. Após COMMIT, prefira corrigir para frente. Reverter as permissões reabre as falhas anteriores e exige autorização.

1. Em homologação, extraia da exportação prévia somente os comandos referentes aos dois objetos. Em uma transação, substitua a política `"insert own reports"` em `public.question_reports` pela definição salva usando DROP POLICY e CREATE POLICY. Restaure a função com CREATE OR REPLACE FUNCTION, mantendo a assinatura e o proprietário. Restaure os privilégios EXECUTE exatamente como na exportação, inclusive PUBLIC, anon e authenticated. Confira as definições e permissões antes do COMMIT. Não restaure tabelas ou dados nem execute as migrações antigas inteiras.
2. Se o problema estiver no chat, restaure a configuração anterior da chave ou reverta o cliente e servidor juntos à versão aprovada. Uma versão sem verificação de histórico perde essa proteção. Reinicie conversas incompatíveis. A reversão do chat é independente do banco.
