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
