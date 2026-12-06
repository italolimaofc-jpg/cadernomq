# Assuntos e tags do Banco Público

> Nesta branch, somente as tags entram na fila após a 0016. Consulte a [liberação isolada de tags](migrations-adiadas/tags-primeiro/README.md) antes de executar qualquer migração. As instruções de padronização abaixo são referência histórica e só voltam a valer para novas migrações, após aprovação.

## Prévia de impacto

A auditoria fornecida tinha 5.535 questões públicas, 7 áreas, 137 pares de área e assunto e nenhum assunto vazio. O mapa prevê 158 renomeações em 16 pares com base nesse retrato.

| Área | Pares | Questões na origem |
| --- | ---: | ---: |
| Dermatologia | 1 | 7 |
| Ginecologia | 4 | 13 |
| Pediatria | 10 | 42 |
| Obstetrícia | 1 | 96 |
| **Total** | **16** | **158** |

A [prévia SQL](sql/public-subject-preview.sql) retorna as contagens atuais de origem e destino, o total projetado no destino e os totais do acervo. Cada linha do mapa usa igualdade exata de área e assunto. A padronização altera apenas o campo de assunto. A migração de tags inicia o acervo com listas vazias e preserva a grafia e os acentos nas etiquetas exibidas. A comparação usa chaves normalizadas por questão e no catálogo.

## Aplicação em homologação

1. Com a base no estado da migração `0016`, aponte `LOVABLE_DB_MIGRATION_URL` para a base de homologação. Execute as duas consultas somente de leitura e guarde os resultados.

   ```sh
   PGOPTIONS='-c default_transaction_read_only=on' psql "$LOVABLE_DB_MIGRATION_URL" \
     -X -v ON_ERROR_STOP=1 -f docs/sql/public-subject-preview.sql
   PGOPTIONS='-c default_transaction_read_only=on' psql "$LOVABLE_DB_MIGRATION_URL" \
     -X -v ON_ERROR_STOP=1 -f docs/sql/public-institution-preview.sql
   ```

2. Revise a prévia e execute o Drizzle com a conta de migração da mesma base.

   ```sh
   npm exec -- drizzle-kit migrate
   ```

   O Drizzle executa as migrações versionadas `0017_standardize_public_subjects`, `0018_public_question_tags` e `0019_standardize_public_institutions` em transação. A primeira aguarda as escritas concorrentes, compara o total e os contadores da taxonomia antes e depois e registra as contagens de cada par em avisos.
3. Repita as prévias e confira o total de questões, os assuntos de destino e as instituições por ano. Usuários autenticados podem consultar as tags. Valide criação e remoção com uma conta admin antes de servir o frontend novo. Se a API ainda não reconhecer a coluna ou a busca de tags após o commit, recarregue o cache do PostgREST com `NOTIFY pgrst, 'reload schema';`.

## Reversão dos assuntos

A migração guarda o ID, a área e os rótulos de origem e destino em um registro acessível pela conta de migração. A reversão seleciona os IDs desse registro que ainda correspondem à área e ao assunto de destino e que nunca tiveram esses campos editados posteriormente. A origem é restaurada por ID, mantendo alterações posteriores em enunciado, resposta ou tags. Exclusões, mudanças de ID e mudanças de área ou assunto invalidam a reversão automática daquela linha. As questões que já tinham o rótulo de destino ficam fora do registro.

```sh
psql "$LOVABLE_DB_MIGRATION_URL" -X -v ON_ERROR_STOP=1 --single-transaction \
  -f docs/sql/public-subject-rollback.sql
```

O script retorna os IDs revertidos e o trigger da taxonomia atualiza os contadores. Preserve o registro e o trigger de acompanhamento enquanto precisar dessa reversão.

## Revisão humana

- Dermatomicoses × Micoses
- Dermatoses Eritêmato-escamosas × Doenças eritematoescamosas
- Crescimento e desenvolvimento × Desenvolvimento neuropsicomotor
- Endometriose e Infertilidade
- Infecções congênitas e sepse neonatal

## Instituições do Banco Público

Aplique a migração `0019_standardize_public_institutions` pelo mesmo comando do Drizzle. Execute a [prévia de instituições](sql/public-institution-preview.sql) antes e depois. Ela mostra a contagem pelo campo gravado, a contagem do filtro (que também aceita a banca como fallback) e a distribuição de ENARE, UNICAMP e ENARE / ENAMED por ano.

| Instituição gravada | Auditoria antes | Projeção depois |
| --- | ---: | ---: |
| ENARE - Exame Nacional de Residência Médica | 4 | 0 |
| Exame Nacional de Residência Médica - ENARE | 6 | 0 |
| Exame Nacional de Residência Médica EBSERH - ENARE | 1 | 0 |
| Unicamp | 1 | 0 |
| ENARE | Total já existente | Total anterior + 11 |
| UNICAMP | Total já existente | Total anterior + 1 |
| ENARE / ENAMED | 1 em 2025 | 1 em 2025 |

O trigger de taxonomia recalcula os contadores e o PostgreSQL atualiza `institution_filter` a partir de `instituicao` e `banca`. O importador JSON público passa pelo trigger de inserção que usa o mesmo mapa da migração. A prova de origem da questão de 2025 com o rótulo ENARE / ENAMED fica para revisão humana.
