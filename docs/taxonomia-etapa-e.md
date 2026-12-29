# Taxonomia canônica — Etapa E (web)

## Contrato público e compatibilidade

- GET/HEAD `/api/catalogo/v2`: metadados versionados da RPC `caderno_public_taxonomy_v2()`, com IDs de área/assunto, aliases aprovados, rótulos legados, destinos históricos e facetas agregadas. A projeção rejeita registros inconsistentes e ignora campos fora do contrato. Não retorna enunciados, respostas, dados privados ou chaves.
- `manifestHash`, `revision` e `facetHash` identificam a versão. O cache de 60 s usa ETag e, após expirar, consulta a RPC leve `caderno_public_taxonomy_version_v2()`; não transfere o catálogo inteiro se manifesto e hash das facetas forem iguais. Em falha, último registro válido ou HTTP 503 explícito com indicação de fallback; nova tentativa após 30 s.
- `/api/catalogo` conserva o formato v1, permissões, ETag e fallback preexistentes.
- Os clientes que não receberam v2 mantêm comportamento antigo; nunca inventamos IDs de catálogo a partir do snapshot.

## Navegação, filtros e materiais

- Equivalências aprovadas são exatas e bidirecionais dentro do par de área/assunto. Resultados de um filtro multiárea recebem somente `area_subject_pairs` suplementares, não um produto cartesiano: selector original é preservado, e aliases acrescentam exclusivamente suas áreas. Em PostgREST, o OR de assunto/pares é combinado com o OR de modalidade. Nas RPCs paginadas, o campo é suplementar e compatível com clientes antigos.
- Cadernos recalculam pares na prévia e na aplicação a partir dos filtros visíveis; os pares não podem ficar obsoletos após alterar campos e não são aplicados ao banco pessoal.
- Os links antigos de estudo continuam usando os slugs exatos. IDs e slugs canônicos também são reconhecidos quando há categoria disponível. Destinos históricos múltiplos são opções explícitas, nunca redirecionamentos automáticos, e categorias sem questões não aparecem como destinos públicos de navegação. Resumos, flashcards, kits e links já cadastrados permanecem no rótulo original.
- A união por alias não altera IDs de questões nem relações com tentativas, materiais ou históricos.

## Importação e edição

- O importador aceita o JSON existente (modalidade, especialidade, subtipo, tags, imagens e demais campos continuam com validação independente), com prévia de taxonomia v2. Par canônico não significa classificação clínica certificada. Aliases e destinos históricos/indefinidos são pendências editoriais.
- O relatório de revisão é um JSON local e opcionalmente baixável, separado de enunciados e comentários: revisão, hash do manifesto, motivo, sugestões, entidade do catálogo, fingerprint MD5 local e índice da questão original formam o ID de revisão por registro. O objeto bruto original do arquivo permanece no relatório.
- Nenhuma reclassificação automática. O administrador precisa decidir explicitamente pela preservação dos rótulos pendentes; edição individual ou em lote preserva rótulos informados, e edição sem mudança taxonômica preserva classificação antiga.
- Quando o catálogo v2 está temporariamente indisponível, as funcionalidades antigas permanecem; não há normalização automática nem invenção de identidade.
- A fila não persiste no servidor nesta entrega. Nenhum trigger de prevenção de escrita é habilitado.

## Homologação

O worktree foi criado a partir de `9c5c2486dce09a5bebee4e9c1fc8a4412565ae7f`. A implementação web não modifica o banco, não atualiza questões e não publica o build. As migrações SQL associadas e rollback são homologados separadamente em banco isolado.

A fixture real da RPC no HML foi validada: 56 áreas, 593 assuntos, 22 aliases, 3.568 rótulos históricos, 7.414 destinos, 1.238 facetas, soma 174.765 questões, 2 assuntos canônicos vazios. A fixture não é versionada no Git.
