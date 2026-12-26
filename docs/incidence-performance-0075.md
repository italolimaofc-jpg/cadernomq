# Incidência de provas: otimização e layout de planejamento

Proposta visual aprovada em 26/12/2026: calendário e checklist lado a lado no desktop, empilhados em tela móvel; cartões equivalentes, estados vazio/preenchido claros, progressos, edição de metas e calendário preservados. O modal de checklist segue funcional.

## Causa e correção
Em produção foram observados 10 timeouts (8 s) e quatro conflitos de cálculo em 20 minutos. A consulta antiga passava registros completos para funções de comparação e invalidava o cache em qualquer alteração do catálogo, inclusive comentários. Uma consulta direta de metadados, em leitura, retornou o ranking de ENARE/acesso direto (758 questões) em 26 ms e o banco integral (72.915 questões) em 700 ms.

A migração 0075:
- utiliza somente metadados de questões, predicados fixos/replanejados e valores vinculados; reaproveita índices de área, assunto, instituição e modalidade. Não modifica IDs, tags, conteúdo, respostas ou RLS;
- separa a revisão de incidência da revisão do catálogo. Gatilhos de instrução verificam somente inserção/exclusão e mudanças relevantes das dimensões; comentários, gabaritos, enunciados e mídias não invalidam a incidência;
- mantém no máximo 64 resultados derivados por revisão; bloqueio por chave agrega requisições idênticas; duas vagas para cálculos distintos e trava curta de gravação. Cache e revisão são privados, autenticação obrigatória. Não aumenta o timeout global;
- preserva o protocolo antigo de versão do catálogo na resposta dos RPCs; o novo cliente compara incidenceGeneration/incidenceRevision via public_incidence_version. Atualiza apenas ao mudar a revisão de incidência; mostra o último resultado do MESMO recorte durante atualização/falha, com estado explícito. Nenhum dado de outro recorte é mostrado como atual.

## Homologação
PostgreSQL local isolado, 200.005 registros sintéticos, 600 mil tags adicionadas. Timeout 8 s: total frio 4.805→3.533 ms, recorte ano/modalidade 2.634→533 ms, recorte menor 1.579→6 ms; cache 2–3 ms. Conteúdo JSON das primeiras 50 linhas e totais idênticos. Doze chamadas ao mesmo tempo, cinco para o mesmo banco completo e sete recortes distintos, zero erros; máximo 4.473 ms. Rollback e reaplicação preservaram o total. Não equivale a uma medição de capacidade no servidor de produção.

31 testes direcionados passaram, incluindo filtros exatos, cache e autoria, alteração de comentário sem invalidar, mudança de tags/modalidade invalidando e retorno de dados anteriores durante recarga com erro. Build e TypeScript concluídos.

## Publicação
Confirmar autorização, backup e revisão atual do servidor. Compilar a imagem candidata. Aplicar 0075 com ON_ERROR_STOP, verificar as RPCs com papel autenticado e anônimo, comparar totais e ranking real (incluindo ENARE/acesso direto), testar resposta rápida em cache e rotas entre site e produção. Nenhuma mudança no APK. Atualizar main e registrar a imagem exata. Em falha, restaurar a imagem anterior e executar rollback/0075; apenas o cache derivado será limpo. A imagem anterior continua compatível com 0075 porque os campos generation/revision antigos permanecem.
