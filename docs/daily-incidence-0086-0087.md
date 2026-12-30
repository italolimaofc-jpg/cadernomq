# Correções da questão diária e incidência geral — homologação local

## Diagnóstico
Produção PostgreSQL 17.6, configuração work_mem 4 MB; estimativa de 223.079 questões, heap 417 MB. Logs fornecidos pelo operador: ambas as RPCs retornaram 57014 (cancelamento por statement timeout); a última questão diária disponível era de 26/12. Consultas de diagnóstico foram somente leitura (metadados, índices, funções, contagem da pequena tabela diária).
- Seleção diária verificava JSON/alternativas, histórico e hash para a totalidade do banco.
- Rank geral expandia todas as tags e ordenava COUNT DISTINCT de questões para cada recorte, inclusive sem filtros.

## Migrações
1. 0086_daily_question_fast_seek.sql: busca determinística com seeks no índice PK UUID e amostras de 128/1024/8192 por lado; mantém validação original, prioridade para não vistas e áreas diferentes dentro da amostra, busca legada como último recurso quando nenhuma questão elegível é encontrada. ID explícito usa a mesma validação e busca exata. RPCs públicas e lógica de resposta/snapshot inalteradas. A mudança não reescreve a questão já fixada para uma data.
2. 0087_incidence_general_summary.sql: duas tabelas internas com contagens exatas e contagens de tags por pares originais, modalidade e especialidade. Alias canônico aplicado na leitura; preserva desempates e os recortes por instituição/ano/caderno (chamam implementação anterior). A inicialização usa projeção temporária estreita; trigger por instrução usa delta de linhas e roda após o trigger existente de revisão, que serializa alterações. Alteração de comentário/texto sem mudança nas dimensões não recalcula contagens. A revisão e as chaves de cache atuais permanecem. As tabelas derivadas têm RLS e nenhum acesso direto do cliente. As duas funções internas originais mantêm seus OIDs com CREATE OR REPLACE; cópias privadas suportam fallback/rollback, sem planos antigos apontando para um OID legado.

## Evidência isolada (PGlite; dados sintéticos)
223.079 questões; 623 assuntos; 605.556 combinações de tags dispersas. Não é medição no hardware do servidor real.
- seleção diária antiga 5.783 ms; nova 28 ms;
- ranking frio sem cache 2.565 ms -> 1.245 ms; nova repetição 1.178 ms;
- backfill inicial 8.756 ms;
- 800 alterações de classificação no modelo isolado 102 ms; rank subsequente 1.194 ms;
- JSON integral do rank antes/depois idêntico, inclusive após alteração em massa.
Comando reproduzível: `node scripts/benchmark-daily-incidence.mjs 223079` (usa banco temporário em memória).

Testes de integração: o fixture aplica a semântica de 0084 (suprimindo apenas o hash de ambiente no teste); compara novo/legado, alias, empate, tags duplicadas, recorte por área, modalidade e exame, inserção/alteração/exclusão/TRUNCATE, segurança e rollback/reaplicação. Teste diário inclui data por São Paulo, duas contas privadas, primeira resposta idempotente, alteração da fonte, ausência de elegível por ID, e proteção de acesso.

## Implantação autorizada e verificação
- Pausar importações/migrações concorrentes; manter backup consistente atualizado. Verificar branch e migrações esperadas, catálogo estável. Não aplicar com a produção sob sobrecarga.
- Os SQLs são transacionais com lock_timeout de 5s. A 0087 precisa de lock SHARE ROW EXCLUSIVE no banco público durante um backfill único; limite de 120s apenas na migração, não nas RPCs. Em caso de timeout/erro, o PostgreSQL reverte a transação: não remover lock_timeout nem reexecutar indiscriminadamente.
- Aplicar 0086 e depois 0087 com psql -X -v ON_ERROR_STOP=1 -f. A revisão de incidência/cache segue atualizada pelas alterações futuras; só caches derivados antigos são apagados.
- Validar em sessão autenticada real: carregar Painel, questão diária e incidência Banco completo, selecionar área/modalidade e Prova específica; validar resposta e detalhe de tags. Conferir logs sem 57014. Não enviar resposta clínica de um usuário real para testar; usar conta de homologação. Se for preciso diagnosticar no SQL, GET diário e rank podem escrever snapshot/cache: executar em transação com rollback quando não for ação de produção.
- Verificar metadados derivadas: soma de n em incidence_internal.general_subject_counts corresponde à contagem do banco (com statement timeout controlado e fora de pico); as tabelas internas não são legíveis por authenticated/anon; os quatro triggers estão habilitados. Não expor conteúdo de questões/respostas nem chaves.

## Rollback
Em caso de falha, pausar importações e aplicar em ordem inversa com psql -X -v ON_ERROR_STOP=1 -f:
`drizzle/rollback/0087_incidence_general_summary.sql`
`drizzle/rollback/0086_daily_question_fast_seek.sql`
Removem apenas projeções/triggers/helpers novos, restauram as funções antigas a partir da cópia privada, preservando o OID original e limpam cache derivado. Não excluem questões, snapshots já criados, respostas nem histórico. Revalidar RPCs e logs. O comportamento lento anterior pode reaparecer, mas não haverá mudança de esquema pública incompatível.

Nenhuma migração executada em produção nesta homologação.
