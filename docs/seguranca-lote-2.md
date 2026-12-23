# Segurança do Caderno — lote 2: eventos de estudo

## O que muda

- Respostas objetivas e certo/errado: o servidor valida conta, questão, alternativa e gabarito, registra o recibo e calcula resultado/histórico. V/F: valida sequência e calcula acertos e total. Discursivas continuam com a autoavaliação explicitamente escolhida pelo estudante (não há correção automática de texto livre).
- O gravador compartilhado serializa respostas da mesma questão, preserva o evento idempotente, a resposta mais recente em concorrência/offline, revisão de erros e histórico de até 50 tentativas. A questão do dia continua delegando a este gravador.
- O site passa a utilizar o mesmo RPC SM-2 que o app e a fila offline já utilizam. O evento tem UUID estável; o servidor valida propriedade, bloqueia a linha, calcula o próximo estado e grava a revisão atomicamente. Um evento antigo não desfaz uma revisão posterior. A UI continua otimista; só os campos de SRS do último cartão são revalidados, sem sincronização geral.
- O backend de produção já oferecia `sync_question_attempt` e `sync_offline_flashcard_review`, mas não a função `sync_extended_question_attempt` chamada pelo app atual para V/F e discursivas. A 0046 disponibiliza a assinatura esperada pelo app, preservando as demais assinaturas. Não é necessária alteração no código nativo atual nem uma nova sincronização completa.
- A 0047 remove as permissões de gravação direta de resultados, recibos, logs de revisão e campos de progresso de flashcards. Conteúdo, importação, edição, exclusão e leitura seguem com as permissões e RLS já existentes. Reset de respostas continua autorizado. Histórico e pontuação previamente gravados não são recalculados nem apagados.
- A competição continua contando 2 pontos por questão distinta e 1 por flashcard distinto, mais metas automáticas. Pontos não dependem de acertos. Os gatilhos, tetos diários, janela offline e deduplicação existentes permanecem; agora o cliente não pode fabricar diretamente os registros que alimentam o ranking após a 0047. Isso não prova que uma pessoa realmente estudou, nem impede toda automação de chamadas válidas. Material privado e autoavaliações continuam sendo parte do produto; não são certificados de competência.

## Ordem obrigatória da implantação (sem parar o estudo)

1. Integrar este PR. Aplicar **apenas `0046_authoritative_study_events.sql`** no banco compartilhado. Verificar que os três RPCs existem e exigem autenticação, testar resposta objetiva/V-F/discursiva e revisão; os clientes antigos continuam funcionais durante a transição. O site antigo ainda possui o caminho legado, por isso a proteção de escrita não está fechada nesta fase.
2. Publicar o site com o novo cliente, atualizar abas antigas e validar fluxos com uma conta de teste. O app já chama as assinaturas compatíveis; verificar também a fila de um APK atual (incluindo modo avião). Ambientes e versões muito antigos que usam gravação direta devem ser atualizados antes da etapa 3. Não é necessário limpar cache/filas do usuário.
3. Só então aplicar **`0047_enforce_authoritative_study_events.sql`**. Ela fecha a gravação direta no banco sem reescrever dados. Verificar permissões de colunas, resposta por RPC, revisão por RPC, reset do Banco Público e importação de cartões. A proteção completa começa aqui.
4. Reexecutar o scan. Nenhuma alteração em imagens/Storage de questões (lote 3).

Em caso de falha antes da etapa 3, a 0046 mantém a compatibilidade com o cliente antigo. Não executar a 0047 enquanto a publicação/validação estiver pendente. Se houver necessidade de rollback após 0047, suspender o rollout e preparar migração reversível específica; não restaurar acesso amplo sem decisão do responsável, pois reabriria as falhas.

## Validações locais

- 30 testes aprovados (novos, SRS, correção, competição e sincronização offline), incluindo PostgreSQL PGlite com políticas, migrações reaplicáveis, tentativa de outra conta, valores inválidos, replay, histórico fora de ordem, Questão do Dia, pontos únicos e contas isoladas.
- TypeScript com as opções estritas do projeto, nos arquivos alterados/dependências relevantes.
- Nenhum build completo, APK/dispositivo, provedor real ou aplicação em produção foi realizado.
