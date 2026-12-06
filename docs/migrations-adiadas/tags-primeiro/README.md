# Liberação isolada das tags oficiais

Esta configuração da fila destina-se apenas a bancos que ainda não executaram nenhuma das antigas 0017, 0018 ou 0019. A última migração na produção deve ser a 0016. Não use em um ambiente que já executou qualquer uma das três sem reconciliar seu histórico antes. Nunca altere manualmente a tabela de histórico.

A 0018 continua byte a byte igual, com o mesmo identificador e timestamp. Seu índice no journal agora é 17 e o arquivo ativo `meta/0017_snapshot.json` usa esse índice para a inspeção do Lovable. É o snapshot das tags, com `prevId` apontando para a 0016, não o snapshot da padronização de assuntos. O SQL continua com o nome `0018_public_question_tags.sql`. A fila desta branch tem somente a migração de tags depois da 0016. Nesta pasta, fora da fila ativa, ficam o SQL original de assuntos (0017) e de instituições (0019), além de suas entradas e snapshots históricos para referência. Esta branch não inclui a aplicação do piloto de Pediatria.

## Pré-checagem somente leitura

Compare o histórico de cada ambiente que receberá a configuração, antes de aprovar merge ou migração:

```sql
SELECT created_at, hash
FROM drizzle.__drizzle_migrations
ORDER BY created_at DESC LIMIT 3;
```

O histórico da produção deve terminar em `1796349431128` e o hash da 0016 deve ser `015f1880d6eec8d0b679136ccb8f45e2886f55e7d56f5e7ee5199abb235028fb`. A coluna pública `tags`, a coluna `tag_keys` e a função `search_public_tags(text,integer)` ainda não devem existir nesse cenário. Se houver alterações parciais, histórico divergente ou ambiente já avançado, pare e planeje a reconciliação para esse ambiente.

Em homologação, execute o fluxo oficial com a conta de migração (`npm exec -- drizzle-kit migrate`, usando `LOVABLE_DB_MIGRATION_URL` da homologação). Confirme uma única entrada posterior à 0016: `1796446046403` com hash `b62963402a8e5d74f694cf26096b53cdd924b6351693d0714fb39e5a6069b828`. Compare contagens, assuntos e instituições antes e depois; teste salvar como admin e filtrar uma tag. Faça a mesma pré-checagem antes de uma eventual aplicação em produção, separada da aprovação desta branch. Não execute o piloto antes de validar a ativação.

## Reintroduzir as duas padronizações após aprovação

Não restaure o timestamp antigo de assuntos: o Drizzle compara o timestamp da migração com o último gravado e ignoraria a 0017 antiga depois da 0018. Para ambas as mudanças, crie migrações novas na fila ativa a partir do snapshot de topo, com nomes novos e timestamps estritamente maiores do que a última entrada do journal. Copie cada SQL preservado para sua nova migração, revise as prévias de assuntos/instituições e teste em homologação. Não copie os snapshots antigos de volta para a fila: eles servem apenas de referência. Se outro ambiente já aplicou uma versão antiga, reconcilie e avalie separadamente os efeitos antes de executar as novas entradas.

O teste `src/test/public-tags-migration-order.test.ts` verifica essa sequência em PostgreSQL local via PGlite, usando o migrador do Drizzle. Não aponta para produção.
