# Handoff / Continuidade — Redesign Caderno

## Estado Atual
- **Branch**: `redesign-site` (sem merge na `main` e sem `git push`).
- **Fase atual**: Fase 4 — Lote B (`Banco Público`, `Meu Banco` e `QuestionCard`).
- **Último checkpoint verificado**: Todos os 6 arquivos de teste do Painel (12/12 testes) e `vite build` passaram após redesign do Painel.
- **Próxima tarefa**:
  1. Redesenhar `QuestionCard.tsx`, `banco-publico.tsx` e `index.tsx` com coluna esquerda fixa de `Filtros` no desktop, `Sheet` inferior para `Mais filtros` no mobile, etiquetas removíveis em Vinho (`#45232E`), e área de leitura limpa à direita.
  2. Rodar testes dos bancos e commitar localmente.

## Arquivos Modificados até o momento
- Commit `0020b3e`: docs base, `AGENTS.md`, `styles.css`, `EditorialIllustrations.tsx`, `NotebookCover.tsx`, `ui/*`, `__root.tsx`
- Lote A (`Painel`): `src/routes/painel.tsx`, `src/components/DashboardToday.tsx`, `src/components/DashboardPerformance.tsx`, `src/components/DashboardPerformanceChart.tsx`, `src/components/PainelHome.tsx`
