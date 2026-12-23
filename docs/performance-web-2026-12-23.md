# Otimização do site sem redesign

Base: main 2f84fc420765044db71981b51f845905d6c70898.

## Gargalos e correções

- A navegação do Banco Público montava todos os 26.560 botões numerados de uma vez. A grade do site passa a manter somente as linhas visíveis e quatro linhas de margem, com as mesmas classes CSS, cores, controles, contagem e números globais. Os resultados pequenos e o shell nativo mantêm o comportamento anterior.
- A leitura da navegação baixava IDs de 500 em 500 com contagem exata e uma consulta de respostas separada. A migração 0058 acrescenta um índice de navegação compacto, somente leitura, até 10.000 pares ID/status por resposta; a conta autenticada é conferida e as políticas RLS permanecem ativas. Não são lidos enunciados, imagens ou comentários. O cliente usa o caminho anterior exclusivamente quando a função ainda não existe; não aceita resposta parcial ou duplicada.
- Depois de uma resposta confirmada, o indicador da questão é atualizado no índice já carregado quando a ordem/membership do resultado não depende de respostas; a revalidação integral continua nos filtros e ordenações que dependem delas e na reentrada da tela.
- A ordenação padrão agora aproveita o índice existente de criação/ID (created_at é NOT NULL). Em leituras EXPLAIN ANALYZE no banco atual, a mediana observada para 500 IDs com offset 20.000 foi 23,04 ms no plano antigo e 9,18 ms no novo.
- O painel faz os cálculos por etiqueta e as consultas de revisão detalhadas somente quando o usuário abre Desempenho, não no primeiro acesso a Hoje.
- A Comunidade consulta somente metadados públicos de resumos e apenas na aba Resumos; acesso direto a baralhos/grupos/kits não inicia essa consulta.

## Validação local

Cenário sintético com 26.560 números na grade, Chromium headless, mesma regra de CSS do site. Não são tempos de rede ou medições de produção:

| Viewport | Antes | Depois | Botões iniciais antes/depois |
|---|---:|---:|---:|
| 1280 × 800 | 2690 ms | 170 ms | 26560 / 63 |
| 390 × 800 | 4113 ms | 153 ms | 26560 / 48 |
| 360 × 800 | 2493 ms | 125 ms | 26560 / 48 |

A altura dos cartões ficou idêntica (36/44 px); a quantidade de colunas foi preservada. Home/End alcançam a primeira/última questão, e os testes de grade simulam 200.000 questões. O índice compacto estima 3 chamadas para 26.560 questões, em vez de 54 somente para IDs (sem incluir as requisições adicionais de respostas da versão anterior). Os testes de banco verificam filtros, ordenação, revisão, paginação, RLS e isolamento por conta.

A versão inicial da suíte reproduziu uma falha anterior da main, decorrente de um mock de community_authors desatualizado; corrigido o teste para a RPC community_authors_v2 já utilizada pelo site. O typecheck global inicialmente reproduziu cinco erros preexistentes na cópia intacta da main. As assinaturas das duas RPCs de tentativas já implantadas foram conferidas no banco e incluídas nos tipos; três acessos de teste foram corrigidos sem enfraquecer as asserções. Typecheck final aprovado. A suíte integral passou com 718 testes em 140 arquivos. Build de produção local aprovado com configuração fictícia de Supabase.

## Implantação

1. Aplicar a migração 0058 uma única vez no banco correto. Não modifica os registros existentes.
2. Integrar e publicar após validação e autorização de produção.
3. Confirmar em conta real: Banco Público (ordens, filtros, paginação, atalhos, revisão), Meu Banco, Painel e Comunidade; medir tempo de interação na rede real.
4. Se for preciso voltar à leitura antiga, reverter o frontend. Depois de reverter, a função SQL pode ser removida com `DROP FUNCTION public.public_question_navigation_index(uuid,jsonb,integer,integer);`. Não apagar dados.

Nenhuma mudança de design, paleta, texto ou conteúdo do usuário foi intencionalmente introduzida.
