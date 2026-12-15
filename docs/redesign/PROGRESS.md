# Redesign do Caderno na web

Checkpoint técnico `9d8cd84` na branch `redesign-site`. Estimativa de 35% na entrada e 85% após implementação. A estimativa pondera os blocos de trabalho e inclui validação. Não mede fidelidade em pixels.

| Bloco | Antes | Agora | Máximo | Evidência e limites |
| --- | ---: | ---: | ---: | --- |
| Fundação, navegação e separação nativa | 18 | 23 | 25 | Tokens, fontes, SVGs e menu de 0020b3e. A interface era compartilhada. Agora o Capacitor seleciona as vistas originais e o CSS distingue .native-app. Falta dispositivo. |
| Painel | 13 | 14 | 15 | Hoje, Desempenho e Planejamento de 394e272, gráfico e atalhos. Ajustados controles, tipagem e hero. Falta comparar dados reais. |
| Bancos e resolução | 2 | 18 | 20 | Havia regras de alternativas e chips, sem mudança de rota. Agora há duas colunas a partir de 768 px, filtros avançados em folha no celular, chips removíveis e atalho de PDF. A resposta imediata e o paginador existentes foram preservados. |
| Cadernos e Área de Estudo | 2 | 13 | 15 | Capas existentes agora recebem o título. Galeria, busca, comunidade, detalhe responsivo e retomada pelo assunto da conta. Falta conferir capas enviadas pelo usuário e edição. |
| Demais telas | 0 | 10 | 15 | Formulários de criação e IA, métricas de flashcards, autenticação, adicionar e administração. Detalhe e revisão de flashcards, simulado, erros e comunidade usam controles e superfícies compartilhados. Falta inspeção por rota e perfil. |
| Validação | 0 | 7 | 10 | Build, tipos, suíte sem banco e verificações parciais no Chromium. Lint global reprovado. |

## Diagnóstico inicial

A main era da6fce0. Os dois commits do Antigravity mudaram 21 arquivos. Apenas o Painel tinha uma implementação própria avançada. Nenhuma tela tinha evidência de aceite visual integral. As demais rotas do inventário ainda estavam sem edição específica. O primeiro build passou e o TypeScript registrou 51 erros, incluindo propriedades opcionais de NotebookCover e PainelHome. O cabeçalho precisava de mais espaço em tablets. O layout do Painel, a navegação, os controles e os tokens afetavam também a interface carregada pelo APK.

## Validação do checkpoint

- Build Vite aprovado com avisos de inputValidator, ::highlight e empacotamento. TypeScript sem erros. git diff --check desde 394e272 passou.
- Vitest com exclusões **/*-db.test.* e **/*migration* passou em 69 arquivos com 280 testes. A primeira seleção por assunto incluiu question-notebooks-db.test.ts e executou migrações em PGlite temporário em memória. Isso contrariou a instrução de não executar migrações. Nenhum banco da aplicação foi usado por esse teste. As rodadas seguintes excluíram os testes de banco.
- Cinco falhas de ZIP no jsdom, que não implementa Image.decode, foram tratadas executando o teste de parsing em Node. Esse teste não cobre decodificação. Em separado, o Chromium abriu o modelo ZIP com PNG gerado localmente e retornou dois cartões.
- npm run lint reprovou com 7.770 erros, 7.760 do Prettier, e 30 avisos. A checagem dos TS/TSX alterados contra main sem a regra do Prettier registrou zero erros e 11 avisos. A formatação também afeta o código novo.
- Chromium em 360, 390, 768, 1024, 1440 e 1920 px sem transbordamento horizontal na entrada e na montagem isolada de navegação e filtros. Checados cinco destinos visíveis, abertura e Escape do Mais, alternância de cadastro sem envio, filtros em uma ou duas colunas e fechamento da folha. Vitest verificou retorno de foco. Fontes externas bloqueadas nos testes locais.
- Não verificados de ponta a ponta os fluxos autenticados, permissões administrativas, operações persistentes, OAuth, integrações externas, leitor de tela e Android offline. O callback OAuth e os arquivos de Android, runtime nativo e pacote offline não foram editados.

## Comparação com os guias

A entrada é a tela local real. As demais capturas mostram componentes isolados, com links de teste e opções reduzidas, sem sessão, registros ou questões. As páginas 4 e 8 do guia desktop e 3 e 4 do mobile orientaram coluna lateral, cabeçalho, barra fixa, pílula ativa e menu ancorado. Os filtros aplicam imediatamente e o botão Ver questões fecha a folha. Conteúdo autenticado e fidelidade completa ainda não foram comparados.

[Entrada 390](capturas/auth390.png) · [Entrada 1440](capturas/auth1440.png) · [Mais 360](capturas/menu360.png) · [Filtros 390](capturas/sheet390.png) · [Mais 768](capturas/menu768.png) · [Mais 1024](capturas/menu1024.png) · [Colunas 1920](capturas/bank1920.png)

## Refinamento do PR #60

A auditoria usou os guias desktop (9 páginas) e mobile (5 páginas) e as capturas do Lovable. A tabela distingue comparação com prancha, inspeção de código e o que ainda depende de homologação autenticada. Os guias não têm pranchas de login, tema claro ou rotas secundárias. Nessas telas, usamos os padrões de tipografia, superfície, controles e navegação descritos nos guias.

| Tela | Referência e ajuste |
| --- | --- |
| Entrada e cadastro | Aplicação do sistema visual ao formulário, com rótulos persistentes, separador, ação principal e erro inline no site. Validação local em ambos os temas. Falta um mockup específico para aceite de fidelidade. |
| Painel | Desktop p. 3 e mobile p. 3. Reduzidos os espaços acima das subabas, altura do hero e do gráfico. Indicadores agrupados e três colunas no celular. Gradiente do gráfico isolado por instância, com escala ajustada para pouco volume. |
| Banco Público | Desktop p. 4 e mobile p. 3. Filtros mais estreitos e leitura mais compacta. Criação, duplicatas, importação JSON e reset ficam em seção expansível sob as mesmas condições de antes. |
| Meu Banco | Desktop p. 5 e mobile p. 3. Mesmos ajustes de proporção nos filtros e na leitura. Atalho de PDF, ordenação, seleção e importação já estavam disponíveis. |
| Caderno | Desktop p. 6 e mobile p. 4. Capas reaproveitadas, grade que acomoda múltiplos títulos e largura limitada para uma única capa. Busca sem resultado oferece limpar o termo. Coleção vazia oferece criar caderno. |
| Detalhe de caderno | Padrões da p. 6 desktop. Cabeçalho do detalhe e paginação com área de leitura protegida. |
| Área de Estudo | Desktop p. 7 e mobile p. 4. Hero menos alto, arte proporcional, listas de resumos mais compactas e títulos de abas legíveis no celular. Seleção, importação e editor permanecem disponíveis. |
| Flashcards | Inspeção de métricas, busca e lista. Superfície e espaçamento alinhados às telas de estudo. |
| Detalhe do baralho | Inspeção de cabeçalho e ações. Cabeçalho e botão de estudo mais contidos. |
| Estudo de flashcards | Barra de avaliação alinhada ao espaço reservado pela navegação. Revisão de imagens, atalhos e estados por inspeção. |
| Criação de flashcards | Inspeção de formulário e prévia. Espaçamento e largura dos campos adaptados. |
| Flashcards com IA | Inspeção de formulário e estados de processamento. Mesma superfície da criação manual. |
| Simulado | Inspeção do gerador e da resolução. Cabeçalho mais compacto no gerador. Resolução usa a correção do paginador compartilhado. |
| Revisão de erros | Inspeção da alternância dos bancos, filtros e resolução. Cabeçalho mais compacto e paginação compartilhada. |
| Comunidade | Inspeção das três abas, listas e prévias. Cabeçalho mais compacto, títulos longos quebram linha, e as abas podem quebrar em duas linhas no celular. |
| Adicionar questão | Inspeção de cadastro manual e JSON. Espaçamento do formulário alinhado ao restante do site. |
| Administradores | E-mails longos quebram linha e o campo de e-mail tem rótulo acessível. Condição de proprietário preservada. |
| Relatos | Filtros se distribuem na largura disponível e a superfície tem espaçamento menor em celular. Condição de administrador preservada. |
| Callback OAuth | Revisado por inspeção. Usa os tokens compartilhados e preserva o fluxo existente. |
| Mais, modais, estados | Desktop p. 8 e mobile p. 4. Menu com distância do acionador, altura limitada pelo Radix e alvos de 44 px no celular. Estados de erro e superfícies usam tokens nos dois temas. |

No site, o tema segue a preferência do sistema operacional. A paleta clara adapta os papéis dos tokens e usa uma variante da marca com texto escuro. Nenhum arquivo do APK, runtime nativo, cache offline, esquema ou migração foi editado.

[Entrada escura](capturas/refinamento/login-dark-390.png) · [Entrada clara](capturas/refinamento/login-light-390.png) · [Entrada desktop](capturas/refinamento/login-dark-1440.png) · [Paginação isolada](capturas/refinamento/paginacao-dark-430.png)

A entrada é a aplicação local. A captura de paginação é uma montagem em navegador dos componentes reais com conteúdo mínimo de teste isolado, sem sessão. O gráfico foi renderizado na mesma montagem. Quaisquer dados de teste ficaram fora da aplicação.

### Resultados do refinamento

- Build e TypeScript passaram. A suíte sem banco passou com 280 testes em 69 arquivos.
- Chromium em tema claro e escuro nas larguras 360, 390, 430, 768, 1024, 1440 e 1920. Entrada e componentes isolados sem rolagem horizontal. Troca entre login e cadastro sem enviar formulário. Na montagem isolada, a próxima questão alterou o contador, o paginador encostou na barra inferior sem sobreposição e o controle focado permaneceu acima das duas barras.
- As 17 rotas protegidas verificadas no site local exibiram a tela de entrada sem sessão. Não há validação visual autenticada nova. As capturas fornecidas pelo usuário permitiram comparação das telas principais antes do refinamento.
- ESLint comparado na main da6fce0 e no redesign com configuração e dependências iguais. A main tem 6.545 erros, dos quais 6.533 são do Prettier. O redesign tem 7.746, dos quais 7.736 são do Prettier. A diferença líquida de formatação é de 1.203, concentrada em __root, banco-publico, index, painel e DashboardToday. Os dez erros fora do Prettier já existem na main. São seis ocorrências de no-explicit-any, duas de no-control-regex, uma de no-unused-expressions e uma de rules-of-hooks. O lint global continua reprovado.
- Pendente em ambiente autenticado autorizado: capturas finais por rota e perfil, validação visual de coleção com vários cadernos e capas próprias, verificação dos fluxos que persistem registros, OAuth e leitor de tela. Sem teste do APK ou de offline em dispositivo.

## Biblioteca de capas

O diálogo web de criação e edição oferece 17 temas em quatro cores. As 68 imagens WebP de 320 × 406 px têm fundo transparente e têm menos de 48 KB por variação. A arte usa a mesma perspectiva, textura, iluminação, páginas creme e marcador vermelho. O roteiro de geração fica em `scripts/render-notebook-covers.py`.

A escolha salva a imagem pelo mesmo fluxo de upload. O identificador de tema e cor segue nos metadados do WebP, o que permite restaurar a seleção durante a edição e exibir a capa inteira na galeria. Capas personalizadas, cadernos anteriores e a capa de Questões salvas conservam seus fluxos. A biblioteca é exclusiva do site. O Android continua usando seu renderizador de imagens existente. Nenhuma alteração de esquema ou migração foi necessária.

Build e TypeScript passaram. A suíte sem banco passou com 351 testes. A rodada final direcionada passou com 80. O Chromium decodificou os 68 WebP e verificou a seleção, a prévia e o acesso ao botão de criar em 360, 390, 430, 768, 1024, 1440 e 1920 px, nos dois temas. O diálogo foi montado isoladamente e o salvamento foi verificado com armazenamento simulado.

### Posição frontal das capas

As variações da biblioteca agora usam a posição vertical e frontal de Questões salvas, com o mesmo enquadramento na galeria web. Capas de biblioteca já armazenadas são reconhecidas pelos metadados e usam a nova arte ao abrir a galeria ou a prévia. As imagens personalizadas seguem o tratamento original.

### Acabamento igual ao de Questões salvas

Todas as capas da biblioteca renderizam o mesmo livro de Questões salvas na galeria, na seleção e na prévia web. O símbolo é aplicado separado. O vinho é o padrão, e cores diferentes são aplicadas quando escolhidas. A galeria continua reconhecendo tema e cor das capas já gravadas. Os WebP continuam disponíveis para o fluxo de armazenamento existente. Verificado no Chromium em sete larguras e com 81 testes direcionados.
