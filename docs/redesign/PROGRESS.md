# Progresso do Redesign — Caderno

- **Branch atual**: `redesign-site`
- **Progresso geral estimado**: 50% (Fases 1–3 e Lote A `Painel` concluídos; iniciando Lote B `Banco Público` & `Meu Banco`)

## Progresso por Área

| Área / Página | Status | Observações |
| --- | --- | --- |
| Diagnóstico e inventário | Concluído | Rotas, testes baseline, build e PDFs de referência analisados |
| Design system (`styles.css`, `ui/*`, ilustrações) | Concluído | Paleta `#121214`/`#1E1E24`/`#45232E`/`#CB2537`/`#F4F4F6`, pílulas, `EditorialIllustrations.tsx`, `NotebookCover.tsx` 3D |
| Estrutura global (`__root.tsx`) | Concluído | Cabeçalho desktop/mobile, 5 abas em pílula vinho, menu `Mais` compacto, bottom nav 5 abas |
| Painel (`/painel`) | Concluído | Subabas `Hoje` / `Desempenho` / `Planejamento`, hero 3D `Retome seu estudo`, `Para revisar`, gráfico composto vinho/carmesim |
| Banco Público (`/banco-publico`) | Em andamento | 2 colunas desktop, bottom sheet mobile, chips vinho, `QuestionCard` limpo |
| Meu Banco (`/`) | Pendente | 2 colunas desktop, botão Importar PDF no cabeçalho, chips vinho |
| Caderno (`/caderno`, `/caderno/$id`) | Pendente | Capas 3D aplicadas na galeria, busca/Novo caderno no cabeçalho, faixa Comunidade |
| Área de Estudo (`/area-estudo`) | Pendente | Seletores Área/Assunto no topo, hero Retomar assunto, 3 subabas em pílula |
| Flashcards (`/flashcards*`) | Pendente | Alinhamento ao design system e superfícies |
| Simulado (`/simulado`) e Erros (`/erros`) | Pendente | Alinhamento ao design system e layout responsivo |
| Comunidade (`/comunidade`) e Adicionar (`/adicionar`) | Pendente | Alinhamento ao design system e capas 3D |
| Admin (`/admins`, `/relatos`) e Auth (`AuthForm`) | Pendente | Alinhamento ao design system preservando restrições de acesso |
| Validação e capturas multi-viewport | Pendente | 360, 390, 768, 1024, 1440, 1920 px |
