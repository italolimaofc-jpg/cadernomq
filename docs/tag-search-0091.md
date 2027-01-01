# Busca de tags do Banco Público (0091)

Problema: o RPC anterior expandia as tags de todas as questões a cada busca. A pesquisa medida com `hipertensao` atingiu o timeout de 12 s; a consulta equivalente à projeção incremental `incidence_internal.general_tag_counts` respondeu em ~240 ms (escopo Cardiologia ~92 ms), sem varrer os enunciados. O seletor por área/assunto também fazia múltiplas requisições paginadas, mesmo sem alteração do termo.

A migração cria um índice parcial da projeção existente e um RPC com termo, área, assunto e chaves selecionadas. A função antiga mantém assinatura, limite e permissão. O RPC novo é SECURITY DEFINER estritamente para ler a projeção de metadados do banco público (o SELECT de questões públicas é permitido a todo usuário autenticado), exige auth.uid(), não concede acesso à tabela interna e não lê dados individuais. A projeção 0087 já é mantida por triggers de escrita; a busca não altera questões, revisões ou histórico. Cliente limita a 12, debounceia 250 ms, cancela requisições obsoletas, mantém a lógica de prefixo e substring e evita retornar tags selecionadas.

## Publicação/rollback
- Aplicar 0091 em transação antes do site, conferir índice e RPC com papel authenticated e identidade de teste, sem gravar questões; verificar que anon não tem EXECUTE.
- Validar consulta global (incluindo vazia, acentuada e inexistente), escopo e seleção múltipla. Conferir contagem de questões e manifesto de APK invariantes.
- Se o site novo falhar, reverter a imagem web anterior; a migração é compatível com o cliente antigo. Para rollback completo em caso de problema com o banco, após restaurar o site anterior, executar `docs/0091-rollback.sql` sob lock de publicação e verificar o hash da definição anterior. Não apagar projeções nem dados.
