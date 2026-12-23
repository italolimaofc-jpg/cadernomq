# Segurança do Caderno — lote 1

## Escopo
- Relatos: a migração 0035 já corrigia a inserção; 0045 reafirma a regra (somente proprietário, pendente e sem resolução), mantendo a edição/resolução administrativa.
- Avatares: a verificação explícita da pasta autenticada complementa a expressão regular do caminho já existente. Não altera o bucket, a visibilidade pública intencional do avatar ou arquivos já enviados.
- Catálogo: a taxonomia de estudo continua pública e acessível sem sessão. A rota usa a chave publicável e a RPC fixa, sem service role. A RPC não recebe parâmetros nem concede leitura direta da tabela, e expõe somente pares de áreas/assuntos ativos do Banco Público. Instituições/aliases mantêm o mesmo snapshot e normalização; cache, ETag, métodos GET/HEAD e fallback continuam funcionando.
- IA: os dois geradores de flashcards têm instruções de sistema fixas. Parâmetros e materiais ficam em uma mensagem JSON de usuário; as validações de entrada/saída e quotas existentes são mantidas. A separação reduz o risco de prompt injection, mas não garante eliminação de toda influência adversarial no conteúdo gerado.
- Nenhuma mudança nos eventos de competição, progresso, sincronização offline ou imagens dos kits. Estes são lotes separados.

## Implantação
1. Executar `drizzle/migrations/0045_security_lot1.sql` no SQL Editor do mesmo banco, após 0044. A migração é transacional e pode ser reaplicada. Não limpa nem altera dados existentes.
2. Publicar o site após o merge. Antes da migração, a rota do novo código usa o snapshot de segurança em caso de RPC ausente; não depende de chave administrativa.
3. Verificar de sessão anônima que GET e HEAD em /api/catalogo retornam 200 com X-Catalogo-Fonte: banco, e If-None-Match retorna 304. Conferir que a RPC retorna somente parent/value; a tabela continua inacessível ao anon.
4. Validar criação e resolução de relatos, upload de avatar próprio, geração de flashcards com documento e a partir dos erros. Não remover arquivos antigos.

## Validação automatizada
`src/lib/security-lot1.test.ts`, `src/lib/security-lot1.sql.test.ts` (PostgreSQL PGlite, contas sintéticas) e `src/test/catalogo-oficial.test.ts`.
Não foi executada migração ou inferência de IA em produção durante o desenvolvimento.
