# Plano de Implementação — Redesign Integral do Site Caderno

Branch exclusiva: `redesign-site`

## Inventário de Rotas e Funcionalidades (Fase 1)

| Rota | Arquivo | Funcionalidades críticas a preservar |
| --- | --- | --- |
| Shell global | `src/routes/__root.tsx` | Auth gate (`AuthForm`), `NativeRuntime`, `OfflineFlashcards`, `AndroidUpdateBanner`, `WebUpdateBanner`, `AndroidDownloadBanner`, `TutorialDialog`, `ReturnToApp`, menu de conta (Trocar conta / Sair), links condicionais (`isAdmin` -> `/relatos`, `OWNER_EMAIL` -> `/admins`) |
| `/` | `src/routes/index.tsx` | Meu Banco: extração de PDF em lotes (`extractQuestions`, BYOK), `AiSettings`, filtros (Área, Assunto, Tipo, Situação), busca/ordenação/agrupamento/embaralhamento, janela em lotes de 25 (`visibleQuestionGroups`), seleção em massa (`BulkBar`), `DuplicateCleaner`, exportação JSON/taxonomia, edição (`EditQuestionDialog`), `SaveQuestionToNotebook`, `SwipeList` mobile |
| `/banco-publico` | `src/routes/banco-publico.tsx` | Banco Público: query paginada (`usePublicBank`), `FacetPicker` (Área, Assunto, Tipo, Instituição, Ano), `PublicTagPicker`, `QuestionCard` com `explanationSource` lazy e comentários recolhidos por padrão, `selectAllResults` multi-página, `PublicBulkBar` (cadernos + ações admin), `PublicForm`, `DuplicateChecker`, `JsonImporter`, `SwipeList` |
| `/painel` | `src/routes/painel.tsx` | Painel: alternância `Meu Banco` / `Banco Público`, `DashboardToday` (revisão pronta, último assunto estudado, flashcards vencidos), `DashboardPerformanceView` (períodos 7/30/90/Tudo, gráfico composto volume + acerto, detalhamento por área/assunto/etiqueta), `DashboardPriorities`, `PainelHome` (metas diárias, heatmap, Rumo à prova), `ExamChecklists`, `DashboardErrorCards` |
| `/caderno` | `src/routes/caderno.tsx` | Galeria de cadernos: busca por título (`?busca=`), `Novo caderno`, `Questões salvas` padrão, capas personalizadas (upload/cola/padrão), restauração de scroll |
| `/caderno/$id` | `src/routes/caderno_.$id.tsx` | Detalhe do caderno: listagem paginada (12/página), questões privadas e públicas mistas, remover do caderno, editar/excluir caderno (`NotebookDialog`), `NotebookPublishing` |
| `/area-estudo` | `src/routes/area-estudo.tsx` | Área de Estudo: filtros Área/Assunto sincronizados na URL + `saveLastStudyTopic`, abas `Resumo`, `Flashcards`, `Questões`, busca de resumos, `+ Novo resumo`, rascunho local, importar `.zip`, `SummaryWorkspace`, `SummaryReader`, `SummaryEditor`, `fork_summary` |
| `/flashcards` | `src/routes/flashcards.index.tsx` | Home de Flashcards: resumo diário, 5 KPIs, busca/filtro/ordenação de baralhos, `DeckImporter`, ranking de erros para geração com IA, `FlashcardStats`, `OfflineFlashcards` |
| `/flashcards/$deckId` | `src/routes/flashcards.$deckId.tsx` | Detalhe do baralho: busca, edição, cartões por imagem, download offline, exportação JSON, `DeckActions`, `DeckImporter` |
| `/flashcards/estudar/$deckId` | `src/routes/flashcards.estudar.$deckId.tsx` | Sessão de estudo SRS: 3D flip/tilt, atalhos `1/2/3/Espaço/Setas/P`, `nativeFeedback`, galeria de imagens, `FlashcardComplement` |
| `/flashcards/novo` | `src/routes/flashcards.novo.tsx` | Criação manual de baralho e cartões (texto ou imagem) |
| `/flashcards/ia` | `src/routes/flashcards.ia.tsx` | Geração de flashcards por PDF/DOCX/TXT com `AiSettings` |
| `/simulado` | `src/routes/simulado.tsx` | Gerador de simulado (Meu Banco e Banco Público), rascunhos salvos com expiração, `SimuladoCards`, resolução com `QuestionCard` e `SwipeList` |
| `/erros` | `src/routes/erros.tsx` | Revisão de erros (`Meu Banco` / `Banco Público`), modo `ready`, configuração de meta/intervalo, `ReviewPriority`, `QuestionCard` e `SwipeList` |
| `/comunidade` | `src/routes/comunidade.tsx` | Comunidade: abas `Resumos`, `Baralhos`, `Cadernos` (`CommunityNotebooks`), busca, filtros Área/Assunto, prévia (`SummaryWorkspace`), cópia/download |
| `/adicionar` | `src/routes/adicionar.tsx` | Cadastro manual + Importar JSON (`JsonImporter`) + `AiSettings` |
| `/admins` | `src/routes/admins.tsx` | Gestão de administradores (exclusivo `OWNER_EMAIL`) |
| `/relatos` | `src/routes/relatos.tsx` | Moderação de erros reportados (exclusivo `isAdmin`) |
| `/auth/callback` | `src/routes/auth.callback.tsx` | Callback OAuth (preservar sem alteração) |

## Fases de Execução

1. **Fase 1 — Diagnóstico e Documentação Base** (Concluída)
2. **Fase 2 — Design System e Primitivos Compartilhados**
   - Atualizar tokens em `src/styles.css` (`#121214`, `#1E1E24`, `#45232E`, `#CB2537`, `#F4F4F6`, classes de pílula, filtros, cards e question-study).
   - Refinar `button.tsx`, `dialog.tsx`, `sheet.tsx`, `dropdown-menu.tsx`, `tabs.tsx`, `card.tsx`, `input.tsx`, `badge.tsx`.
   - Criar `src/components/EditorialIllustrations.tsx` (arte 3D leve em SVG para Painel e Área de Estudo) e atualizar `src/components/NotebookCover.tsx` (capas 3D com lombada, folhas e fita vermelha).
3. **Fase 3 — Estrutura Global (`__root.tsx`)**
   - Novo cabeçalho desktop com `Caderno.`, 5 abas com ícones uniformes e pílula `#45232E` ativa, e menu `Mais` compacto à direita.
   - Cabeçalho mobile com `Caderno.` + `Mais` à direita; barra inferior fixa com 5 itens (`Painel`, `Público`, `Meu Banco`, `Caderno`, `Estudo`) e pílula ativa `#45232E`.
   - Modal/popover de `Configurações` e ações da conta integrados ao menu `Mais`, preservando permissões (`isAdmin`, `OWNER_EMAIL`), `TutorialDialog`, `AuthForm`, offline e `.native-app`.
4. **Fase 4 — Redesign das Páginas**
   - Lote A: `Painel` (`painel.tsx`, `DashboardToday.tsx`, `DashboardPerformance.tsx`, `DashboardPerformanceChart.tsx`, `PainelHome.tsx`, `ExamChecklists.tsx`) com subabas `Hoje` / `Desempenho` / `Planejamento`.
   - Lote B: `Banco Público` (`banco-publico.tsx`), `Meu Banco` (`index.tsx`) e `QuestionCard.tsx` com layout 2 colunas desktop (`Filtros` à esquerda, questão à direita), bottom sheet mobile para `Mais filtros`, e chips ativos em Vinho.
   - Lote C: `Caderno` (`caderno.tsx`, `caderno_.$id.tsx`) e `Área de Estudo` (`area-estudo.tsx`) com galeria 3D, banner Comunidade e hero `Retomar assunto`.
   - Lote D: Demais páginas (`flashcards.*`, `simulado.tsx`, `erros.tsx`, `comunidade.tsx`, `adicionar.tsx`, `admins.tsx`, `relatos.tsx`, `AuthForm.tsx`, modais auxiliares).
5. **Fase 5 — Validação**
   - `vitest run`, `tsc`, `eslint` (nos arquivos alterados), `vite build`.
   - Servidor local + navegador headless (Chromium/Playwright) com capturas em `360px`, `390px`, `768px`, `1024px`, `1440px` e `1920px` e comparação com os PDFs.
6. **Fase 6 — Refinamento Final**
   - Ajustes de espaçamento, alinhamento, acessibilidade, foco e remoção de regressões.
