# Etapa E — backend e catálogo canônico

## Pré-requisitos e compatibilidade

As migrações 0081–0084 pressupõem a Etapa D homologada e instalada:
schema privado caderno_taxonomia, manifesto aprovado e 22 equivalências
explícitas. O registro D é uma implantação específica do banco, com backup e
manifesto de revisão próprios; não se deve copiar dados de produção para
repositórios públicos. Em ambientes sem D, a API v1 e os clientes antigos
continuam funcionais; os novos clientes têm fallback.

0081 expõe apenas os metadados do banco público por RPC sem parâmetros,
SECURITY DEFINER com search_path vazio e permissões mínimas. O RPC completo
retorna IDs canônicos e legados, aliases e sugestões, revisão e facetas
positivas. A versão leve retorna manifesto, revisão e hash determinístico
dos pares/contagens; alterações somente de conteúdo não invalidam o hash.

0082 adiciona pares suplementares exatos à consulta pública, navegação e
simulado; não expande qualquer produto cartesiano de rótulos. 0083 usa o mesmo
mecanismo exclusivamente para a seleção pública nos cadernos, preservando o
ramo privado. 0084 agrupa no ranking de incidência apenas equivalências
exatas e inequívocas de uma mesma área, com união de tags por ID de questão.
O cache de incidência usa namespace versão E e geração derivada, sem editar
seus dados durante a migração.

Nenhuma destas migrações altera questões, histórico, IDs, tags ou
permissões das funções preexistentes. Destinos históricos 1:N não são
normalização de escrita. As pendências editoriais são preservadas no
relatório de importação e exigem decisão explícita. Não há novo gatilho de
normalização nem persistência automática de uma fila de revisão.

## Implantação e reversão

Aplicar os quatro scripts em ordem 0081, 0082, 0083, 0084 após backup validado,
verificação de revisão e aprovação expressa. A candidata foi ensaiada em uma
única transação composta de seus comandos (sem BEGIN/COMMIT individuais).
Reverter em ordem inversa, também em uma só transação. As precondições
verificam os corpos homologados das funções para não sobrescrever alterações
concorrentes. O rollback remove somente os RPCs novos e restaura exatamente
as funções anteriores (desconsiderando a quebra de linha CRLF); preserva D.

## Evidências de homologação

- 174.765 IDs e 34 assinaturas de integridade iguais antes/depois/reversão.
- 56 áreas, 593 assuntos, 22 aliases, 3.568 legados, 7.414 destinos,
  1.238 facetas com contagem positiva; 2 definições canônicas vazias.
- RPC completo: aproximadamente 1,67 MB. Versão leve: 198 bytes e 22 ms
  na execução SQL isolada. API v1: 1.238 pares, nenhum divergente.
- Multifiltro real: 89 + 1 = 90 IDs sem duplicação, incluindo navegação,
  paginação e simulado. A seleção pública em cadernos confirmou os mesmos 90.
- Incidência em área real: 2.858 questões preservadas, 45 rótulos brutos
  passaram a 41 agrupamentos; canonical/alias retornaram 93 questões e as
  mesmas tags. Mudança de versão do cache e rollback comprovados.
- Todas as migrações e seus rollbacks foram testados em ambiente isolado
  com uma restauração integral do banco, deixando o banco real intacto.
