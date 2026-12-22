# Lote 4 · Homologação da sincronização incremental

Proposta para o backend compartilhado a partir de `55b66bc`. O teste usou PostgreSQL descartável. Nenhuma migração foi executada em um serviço remoto. A aplicação em produção exige aprovação separada.

## Implantação

1. Em homologação isolada, conferir a sequência do projeto até 0038, as políticas e as assinaturas abaixo. Verificar se há índices equivalentes ou inválidos e se o schema `catalog_sync` está livre e fora da lista de schemas expostos pelo PostgREST. Confirmar que todos os autenticados leem as mesmas questões públicas. Se a visibilidade passar a depender da conta, suspender o delta público e rever a política e a geração.
2. Aplicar uma vez [0039](../../drizzle/migrations/0039_public_catalog_delta.sql). A migração cria a RPC de versão quando ausente ou atualiza a existente. Não aplicar em conjunto a referência antiga do mobile. O piso inicial é a revisão atual. Mudanças anteriores exigem snapshot. A migração aguarda até 5 segundos para adquirir cada bloqueio. Depois de adquirido, o bloqueio dura até o fim da transação.
3. Aplicar [0040](../../drizzle/migrations/0040_private_study_delta.sql) em janela de baixa atividade. A migração também adquire bloqueios com limite de espera de 5 segundos. Conferir se o PostgREST reconhece as novas funções. Rodar [0041](../../drizzle/migrations/0041_study_sync_indexes.sql) com autocommit, por exemplo via `psql -X -v ON_ERROR_STOP=1 -f drizzle/migrations/0041_study_sync_indexes.sql` na conexão de homologação já selecionada. São dois índices concorrentes, cada comando fora de transação explícita. Acompanhar cada um em separado. Em caso de interrupção, verificar `indisvalid` antes de retomar. Os arquivos seguem a sequência SQL manual posterior ao diário Drizzle 0029.
4. Validar clientes antigos, site e Android de teste. Criar duas contas sintéticas, editar conteúdo, mídia e resposta no site, mover cartão entre baralhos, retirar vínculo e excluir resumo. Em Meu Banco, mudar uma nota, redefinir uma tentativa e conferir o destaque. Editar comentários em dois resumos distintos e conferir que o cursor de um permanece válido ao alterar o outro. Conferir a segunda conta, a fila offline, interrupção e retomada. Confirmar que uma questão alterada não causa a leitura completa do índice. Observar latência de gravação e esperas por locks nas importações. Não há alteração de interface ou necessidade de publicar o site.
5. Somente após homologação e autorização, seguir a mesma ordem no ambiente principal e liberar o binário em etapas. Uma versão sem a nova capacidade usa o leitor anterior.

## Consistência e retenção

A primeira escrita de cada instrução bloqueia a linha de revisão até o commit. Quem altera o mesmo recurso espera pela transação anterior. Um rollback desfaz tanto a revisão quanto o registro de alterações. As tabelas de transição cobrem identidades antigas e novas. Cada UUID guarda a última alteração, inclusive remoções. Uma página só vale para a geração e o alvo solicitados. Uma alteração concorrente exige reiniciar do cursor confirmado. O cliente confere a versão ao terminar de buscar os corpos sob RLS. O servidor não mantém uma transação aberta entre pedidos.

- O catálogo usa páginas de 80 IDs em ordem de revisão e UUID. A RPC devolve metadados. O texto, o gabarito e a mídia continuam na consulta autorizada às questões. A troca de geração invalida o cursor.
- Para manutenção futura, programar com o proprietário do banco a chamada diária de `SELECT catalog_sync.prune();` depois de aprovada. Ela avança o piso e remove registros cobertos pelo piso na mesma transação. Preserva 10 mil revisões. Não há agendamento nesta entrega. Monitorar duração e volume de tombstones.
- Nos recursos privados a revisão é por usuário e recurso. A RPC exige que a conta recebida coincida com `auth.uid()`. A RLS filtra as tabelas de histórico. O gatilho guarda IDs, sem texto ou conteúdo da resposta. Um cartão invalida o baralho, um vínculo invalida o caderno e uma resposta pública invalida a questão para o respectivo dono. A remoção é determinada na mesma visão transacional da leitura. A RPC de cadernos conserva a criação inicial de Questões salvas.
- O recurso `meu` acompanha a tabela `questions`, inclusive `attempt`, `note` e `highlights`. O leitor busca só as questões alteradas do usuário. A API separa esse progresso das respostas públicas em `user_answers`.
- Os comentários usam uma revisão por dono e resumo, com a chave `comentarios:<UUID do resumo>`. A exclusão do resumo gera os marcadores de remoção das anotações pela chave estrangeira da 0038. A leitura dos corpos exige tanto o usuário quanto o resumo. Não registrar o identificador do resumo em métricas.
- O lote privado admite até 500 identidades distintas. Uma lista vazia significa que o cursor continua válido. Um valor nulo pede uma cópia inicial do recurso. A limpeza ocorre a cada mil revisões por dono e recurso. O cursor expira após 10 mil revisões. TRUNCATE altera a geração privada global.

## Verificação somente de leitura

Antes da implantação, verificar a existência das tabelas e os índices. Depois, conferir RLS ativa, três RPCs sem acesso anônimo, os dois índices válidos e quatro gatilhos de sincronização por tabela. As consultas administrativas não retornam identificadores dos usuários.

```sql
SELECT relname, relrowsecurity
FROM pg_class WHERE relnamespace IN (to_regnamespace('public'),to_regnamespace('catalog_sync'))
AND relname IN ('public_questions','questions','summary_comments','summaries','flashcards','flashcard_decks','user_answers',
  'question_notebooks','question_notebook_items','owner_revision','owner_changes','epoch','changes');
SELECT indexrelid::regclass, indisvalid, pg_get_indexdef(indexrelid)
FROM pg_index WHERE indrelid IN (to_regclass('public.summaries'), to_regclass('public.flashcards'));
SELECT proname, prosecdef, has_function_privilege('anon',oid,'execute') AS anonimo,
  has_function_privilege('authenticated',oid,'execute') AS autenticado
FROM pg_proc WHERE pronamespace='public'::regnamespace
AND proname IN ('public_catalog_delta','study_sync_changes','study_notebooks');
SELECT tgrelid::regclass, count(*) FROM pg_trigger
WHERE tgfoid IN (to_regprocedure('catalog_sync.capture()'),to_regprocedure('catalog_sync.capture_study()'))
GROUP BY tgrelid;
SELECT history_floor <= revision AS piso_valido, count(*) OVER () AS controles
FROM public.public_catalog_revision;
```

## Teste reproduzível

Usar Node 24 em Linux com usuário comum. Não há dependência de URL do Supabase. O [executor público](../../scripts/testar-delta-publico.mjs) inicia um PostgreSQL 17 local e chama a [suíte privada](../../scripts/testar-delta-privado.mjs). As tabelas vêm de um subconjunto das migrações. Os papéis e a função de sessão são simulados. Executar da raiz do Web.

```sh
prefixo=$(mktemp -d)
npm install --prefix "$prefixo" embedded-postgres@17.12.0-beta.19
node scripts/testar-delta-publico.mjs "$prefixo"
```

Resultados de uma execução de EXPLAIN (ANALYZE, BUFFERS) em cache local. Os scripts verificam o nome dos índices no plano. As consultas privadas selecionam ID, filtram por dono, ordenam e limitam a 100. Foram criados 1.000 resumos, 500 por conta, 50 mil cartões e 18.835 questões públicas.

| Consulta | Antes, ms e blocos em cache | Depois, ms e blocos em cache | Plano observado depois |
|---|---:|---:|---|
| Resumos por updated_at DESC, id | 0,347 / 11 | 0,087 / 84 | summaries_owner_updated_id_idx |
| Cartões por created_at, id | 12,423 / 910 | 0,170 / 103 | flashcards_owner_created_id_idx |
| Delta público, 3 linhas | sem consulta anterior | 1,520 / 372 | Index Only Scan em changes_cursor |

Em resumos, o plano evitou ordenar, mas leu mais blocos em cache. Reavaliar os índices com distribuição representativa em homologação. Estes números dependem do cache, da ordem dos UUIDs e da máquina. As asserções cobrem concorrência, rollback, exclusões, isolamento, limite de 500 e 501, troca de baralho, vínculos, separação entre respostas públicas e privadas, alterações no Meu Banco, isolamento por resumo, exclusão em cascata, expiração, reversão e atualização do protocolo anterior.

## Reversão

Suspender a distribuição nova e a manutenção de retenção. Se o problema for só o cliente, restaurar o APK anterior e manter as RPCs compatíveis. Para remover o protocolo, reverter apenas etapas aplicadas, na ordem [0041](0041-rollback.sql) fora de transação, [0040](0040-rollback.sql) e [0039](0039-rollback.sql). Se 0041 ficou parcial, remover somente o índice criado por essa migração. Os scripts descartam o histórico de sincronização e preservam os dados de estudo. A reversão de 0039 mantém a versão simples mesmo em uma instalação inicialmente sem RPC. Verificar que a versão já não anuncia delta, que a leitura dos clientes antigos continua funcionando e que as políticas das tabelas originais estão ativas.
