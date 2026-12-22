# Registro inicial em 2f7762a

| ID e módulo | Diagnóstico inicial | Verificação prevista |
|---|---|---|
| UX-01 — Área de Estudo representa todo o acervo (alta) | Reproduzido no código | Pneumologia sem resumo |
| UX-02 — Reorganização global de navegação (alta) | Melhoria de produto | dois toques |
| UX-03 — Corrigir links e destinos privados (alta) | Reproduzido no código | destino privado |
| UX-04 — Configurações de revisão únicas e reativas (alta) | Reproduzido no código | 5 acertos e 72h |
| UX-05 — Modo prova sem pistas involuntárias (alta) | Reproduzido no código | tag antes de responder |
| UX-06 — Localização e consistência de estado ativo (alta) | Risco por código | URL direta |
| UX-07 — Imagens clínicas acessíveis (alta) | Risco por código | legenda e Escape |
| UX-08 — Contraste funcional e estados (alta) | Risco por código | razão de contraste |
| UX-09 — Flashcards visuais: frente e verso inequívocos (alta) | Risco por código | foto só no verso |
| UX-10 — Separar estudo de gerenciamento (média) | Melhoria de produto | página posterior |
| UX-11 — Filtros compartilhados, estado e progresso (média) | Risco por código | salto numérico |
| UX-12 — Descoberta e retomada no catálogo (média) | Melhoria de produto | busca por assunto |
| UX-13 — Seleção inteligente da aba de assunto (média) | Reproduzido no código | aba explícita |
| UX-14 — Foco, scroll e orientação após transições (média) | Risco por código | foco de rota |
| UX-15 — Revisão de erros não começa em estado sem saída (média) | Risco por código | fila vazia |
| UX-16 — Criação e retomada de simulados (média) | Melhoria de produto | quantidade inválida |
| UX-17 — Identificação de flashcards repetidos (média) | Melhoria de produto | título repetido |
| UX-18 — Modo foco de flashcards e rolagem (média) | Risco por código | atalhos e giro |
| UX-19 — Criação/importação centralizada e destino claro (média) | Risco por código | confirmação de importação |
| UX-20 — Login e recuperação de acesso (média) | Reproduzido no código | recuperação simulada |
| UX-21 — Rótulos e controles compreensíveis (média) | Risco por código | nomes acessíveis |
| UX-22 — Responsividade e navegação móvel (média) | Risco por código | 320 a 1440 |
| UX-23 — Consistência web, PWA e aplicativo (média) | Risco por código | voltar nativo |
| UX-24 — Onboarding e ajuda sem competir com estudo (baixa) | Risco por código | guia em sessão |
| UX-25 — Comunidade e grupos (média) | Risco por código | privacidade de grupos |
| UX-26 — Estados e feedback (média) | Risco por código | erro parcial |
| UX-27 — Ações administrativas e destrutivas (média) | Risco por código | perfis |
| UX-28 — Tema, tipografia e previsibilidade visual (baixa) | Melhoria de produto | tema e leitura |

## Retomada e entrega — 22/12/2026

Base exata: `2f7762ad0bbf3eb1ca26eb12b78965e37fa87cea` (main). O código local do Codex foi recuperado do ZIP enviado pelo proprietário, comparado com essa base e complementado sem alterar Supabase, esquema, dados, APK ou produção. A identidade visual do Caderno foi preservada. O vermelho de marca continua sendo o do produto; o tema claro usa variantes mais escuras para legibilidade de elementos funcionais.

### Matriz final de implementação e evidência

“Implementado” indica alteração presente e build/testes locais aprovados; não equivale a homologação de todas as jornadas em uma conta real. “Parcial” indica que não foi possível assegurar toda a abrangência do requisito.

| ID | Situação | Trabalho e evidência |
|---|---|---|
| UX-01 | Implementado | Catálogo combina os assuntos de questões públicas/privadas e materiais de estudo; teste garante união das fontes sem misturar áreas. |
| UX-02 | Implementado | Navegação agrupada em Início, Questões, Revisar, Estudar e Biblioteca; atalhos de criação separados. |
| UX-03 | Implementado | Meu Banco, Meus kits, Comunidade e Meus grupos têm destinos distintos; navegação direta aos kits pessoais. |
| UX-04 | Implementado | Configurações de revisão centralizadas e reativas; teste altera 5 acertos e 72 horas em controles simultâneos. |
| UX-05 | Implementado | Modo prova elimina pistas e exige confirmação; simulados discursivos retêm a resposta e só exibem o modelo após a última questão, sem gravar tentativa antecipadamente. Testes de cartão e rascunho. |
| UX-06 | Parcial | Estado ativo, títulos e caminhos principais organizados; validar breadcrumbs de todas as rotas administrativas e links profundos em sessão real. |
| UX-07 | Parcial | Imagens e visor com identificação, rótulos e controles acessíveis; descrições clínicas de cada imagem exigem revisão editorial. |
| UX-08 | Implementado | Estados semânticos, foco visível e contraste de campos em claro/escuro; teste numérico dos campos. Não é certificação WCAG. |
| UX-09 | Implementado | Frente e verso de flashcards visuais diferenciados, preservação de imagens e revelação; testes de fluxos visuais. |
| UX-10 | Implementado | Modo de resolver uma por vez separado da seleção/gerenciamento, com retorno à lista e avanço numerado sem gravação. |
| UX-11 | Parcial | Painel de filtros, chips e avanço numérico; validar persistência de todos os filtros privados e equivalência entre bancos e simulados. |
| UX-12 | Implementado | Busca, contadores e retomada no catálogo, incluindo áreas sem materiais privados. Falhas parciais não simulam contagem zero. |
| UX-13 | Implementado | Seleção de aba pela disponibilidade de conteúdo, respeitando escolha explícita e carregamento assíncrono. |
| UX-14 | Implementado | Foco de rota/transição, salto para número de questão e retorno à lista, com margens de rolagem. |
| UX-15 | Implementado | Estado de revisão vazio com alternativas de navegação; configurações compartilhadas. |
| UX-16 | Implementado | Preparação e retomada do simulado, confirmação e rascunho por conta; respostas abertas pendentes incluídas no progresso e corrigidas no fim. TTL existente preservado. |
| UX-17 | Implementado | Identificação de baralhos por contexto e controles de pesquisa/ordenação; validar com centenas de baralhos reais. |
| UX-18 | Implementado | Modo foco, giro, rolagem de cartão, controles e preferência de movimento reduzido. |
| UX-19 | Implementado | Atalhos de criação/importação, destino explícito e formulário sem gabarito preenchido automaticamente; importar PDF aqui se refere a questões, não à funcionalidade descontinuada de biblioteca de PDFs. |
| UX-20 | Parcial | Recuperação de acesso implementada e testada com autenticação simulada; entrega de email e redirecionamento real precisam de homologação. |
| UX-21 | Implementado | Rótulos de botões, formulários, menus e controle de foco melhorados. Validação com leitor de tela real continua recomendada. |
| UX-22 | Parcial | Estilos responsivos e alvos de toque revisados; catálogo e assunto verificados em oito larguras com dados sintéticos, sem overflow horizontal. Teclados móveis e demais jornadas ainda requerem homologação. |
| UX-23 | Parcial | Caminhos web e shell nativo preservados; PWA, offline e botão voltar em dispositivo real não homologados. O repositório Expo não foi modificado. |
| UX-24 | Implementado | Ajuda sob demanda sem competir com estudo; diálogo/tutorial ajustado. |
| UX-25 | Parcial | Comunidade e grupos com rótulos e navegação contextual. Nenhuma permissão alterada; testar convites/comunidade com duas contas em HML. |
| UX-26 | Implementado | Estados de carregamento, parcial, erro e retry mais claros; contadores ausentes não são tratados como zero. |
| UX-27 | Parcial | Confirmação acessível reutilizável, escopo e cancelamento seguro; revisão de todas as ações administrativas ainda necessária. |
| UX-28 | Implementado | Preferências de leitura, tema claro/escuro, densidade, foco e redução de movimento. |

### Validação reproduzida nesta retomada

- Testes Vitest: **624/624** aprovados, **117 arquivos**, duração 77,72 s, incluindo duas regressões adicionadas ao modo prova/rascunho discursivo.
- TypeScript (`tsc --noEmit`): aprovado.
- Build de produção Vite/Nitro: aprovado com variáveis de homologação fictícias, sem acessar o banco real.
- ESLint global: não passou devido a dívida anterior. Base: 8.264 erros e 27 avisos; versão retomada: 5.606 erros e 27 avisos. Os nove erros não relacionados a Prettier permanecem nos mesmos grupos (6 no-explicit-any, 2 no-control-regex e 1 no-unused-expressions). Não se afirma lint global limpo.
- Não houve migração SQL nova; nenhuma alteração no esquema do banco, dados reais, política de acesso ou projeto mobile.
- Validação em Chromium com Vite dev, conta e API sintéticas (3.000 questões públicas): 18 verificações válidas. Catálogo e assunto testados em 320, 360, 390, 430, 768, 1024, 1280 e 1440 px; Banco Público em 360 e 1440 px. Zero overflow horizontal e zero violações automatizadas axe WCAG A/AA detectadas nesses estados, no tema escuro. A primeira carga em 320 px excedeu o timeout durante aquecimento do servidor; repetição independente passou. O preview de produção não iniciou pelo comando Vite (saída Nitro distinta), mas o build passou. Esses resultados não substituem a homologação em todos os estados, temas e dispositivos. Capturas e JSON de evidência incluídos.

### Critérios de homologação após integração autorizada

Executar as 15 jornadas do pedido original em conta HML, em claro/escuro e 320, 360, 390, 430, 768, 1024, 1280 e 1440 px. Conferir especificamente: Pneumologia sem resumos, navegação pelos dois bancos e kits privados, modo prova sem pistas até a confirmação, simulado discursivo sem modelo antecipado, voltar/avançar no navegador, retorno offline, recuperação de senha real, leitor de tela e grupos com duas contas. Comparar métricas e estados com a base. Confirmar que não existe rolagem horizontal. Se houver regressão, interromper publicação e ajustar antes do aceite.

O patch é aplicável à base exata. A entrega não inclui credenciais, dependências, dados privados nem binários. O código permanece apenas local: nenhum push, merge ou publicação foi executado nesta retomada.
