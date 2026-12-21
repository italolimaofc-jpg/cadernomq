# Questão do dia

O **Painel → Hoje** mostra a mesma questão objetiva do Banco Público no site e no app, sem sair da página.
O enunciado abre imediatamente no card quando disponível. O gabarito e o comentário são exibidos somente
depois que o servidor confirma a resposta daquele usuário. A tentativa vai para o histórico normal
do Banco Público; duas confirmações da mesma conta no mesmo dia preservam a primeira.

## Implantação

1. No ambiente de homologação, confirme a RPC compartilhada `sync_question_attempt(uuid, uuid, uuid, text, text, timestamptz, integer, bigint)`. A migração não recria nem altera essa RPC.
2. Aplique `drizzle/migrations/0030_daily_question.sql` no **mesmo backend** usado pelo site e pelo Android. É uma transação. Sem ela, o Painel continua funcionando e o card não é exibido.
3. Em duas contas distintas, compare o identificador da questão. Responda no site e confirme a mesma correção no Android com a mesma conta; a outra conta continua sem resposta. Confirme um único novo registro em `detail.hist` mesmo com toque duplo, reenvio ou uso simultâneo dos clientes.
4. Valide uma virada após 23:59 e 00:00 no horário de Brasília e uma tentativa com data antiga. Nenhuma solicitação usa a data local como autoridade de gravação.

## Operação

A primeira visita autenticada do dia fixa a questão escolhida em uma transação, sem agendamento externo.
Selecionam-se questões objetivas de texto, curtas, com gabarito compatível, alternativas canônicas e comentário.
A seleção dá preferência a questões não usadas em 90 dias e a áreas que não apareceram nos três dias anteriores.
Se todas forem recentes, repete a mais antiga disponível; o resultado não depende da conta.
Se a questão pública for editada no enunciado, nas alternativas ou no gabarito, ou for excluída, as correções já salvas são preservadas e novas tentativas naquela questão ficam indisponíveis no dia. Não há troca silenciosa.

O recurso é online; sem conexão, não cria uma segunda fila de respostas. Um reenvio consulta o mesmo recibo.
O gabarito e o comentário não são enviados na leitura diária sem resposta, mas isso não altera a leitura normal do Banco Público.
O identificador e a resposta diária só são atribuídos pelo servidor ao JWT da sessão corrente.

## Reversão

Retire ou desabilite o card nos clientes antes de executar `docs/sql/daily-question-rollback.sql`.
A reversão remove a programação e os recibos diários, **não** apaga tentativas ordinárias nem modifica a RPC compartilhada.
Após reversão, planeje reativar em outro dia para não apagar a trava de idempotência do mesmo dia.
