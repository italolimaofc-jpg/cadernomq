# Correções e melhorias (marca-texto, filtros, exportação, ordenação)

## 1. Marca-texto
- Destacar só o trecho exato selecionado (não todas as ocorrências da palavra). Cada destaque passa a ser salvo pela posição (início/fim) no enunciado ou na alternativa, em vez do texto.
- Destaques antigos (salvos como texto) continuam aparecendo, marcados na primeira ocorrência.
- Nova cor: amarelo suave translúcido, legível no tema escuro.
- Botão de borracha no cabeçalho de cada questão: "Limpar marcações" remove todos os destaques daquela questão (só aparece quando há destaques).

## 2. Filtro por Tipo (bug)
- Causa confirmada: quando nenhum assunto está escolhido, a lista ignora o filtro de tipo. Corrigir para que Área, Tipo, Assunto e Status se combinem sempre (E).

## 3. Filtro de Status
- Nova linha "Status": Todas / Respondidas / Não respondidas, combinada com os demais filtros.

## 4. Exportar Assuntos/Áreas
- Botão "Exportar assuntos/áreas" baixa um .json com: lista de áreas únicas, lista de assuntos únicos e assuntos agrupados por área.

## 5. Ordenação
- Seletor "Ordenar": Padrão, Dificuldade (Fácil→Difícil), Dificuldade (Difícil→Fácil), Tipo, Status (não respondidas primeiro / respondidas primeiro), Área, Assunto.
- Aplicado sobre a lista já filtrada, dentro de cada grupo.

## Detalhes técnicos
- `highlights` (text[]) passa a guardar strings codificadas `"campo:inicio:fim"` (campo = `s` para enunciado ou letra da alternativa); sem mudança de banco. `Marked` recebe o campo e renderiza intervalos; offsets calculados com Range relativo ao container do texto.
- `index.tsx`: pipeline único `filter → sort → group`; funções puras de filtro/ordenação em `src/lib/filters.ts` com testes vitest (tipo sem assunto, status, ordem de dificuldade).
- `src/lib/export.ts`: `downloadTaxonomy(questions)`.
