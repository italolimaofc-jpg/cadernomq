# Design System — Caderno Web Redesign

Referências aprovadas:
- `docs/redesign/references/Caderno-Guia-de-Design-Site-Desktop.pdf`
- `docs/redesign/references/Caderno-Guia-de-Design-Site-Mobile.pdf`

## 1. Paleta de cores (`src/styles.css`)

| Token | Valor | Uso principal |
| --- | --- | --- |
| `--background` | `#121214` | Fundo principal da aplicação e cabeçalho |
| `--card` | `#1E1E24` | Superfícies elevadas, cards de questão, filtros, barra inferior mobile |
| `--popover` | `#24242C` | Dropdowns (ex.: menu Mais), popovers e modais sobrepostos |
| `--brand-wine` | `#45232E` | Pílulas ativas de navegação, subabas ativas, chips de filtro ativos, gradientes hero |
| `--primary` | `#CB2537` | Ação principal (CTAs como "Continuar estudo", "Aplicar filtros", "+ Novo caderno") |
| `--primary-hover` | `#B51D2E` | Hover do CTA principal |
| `--primary-text` | `#FF7180` | Links e destaques textuais em tom coral/carmesim |
| `--foreground` | `#F4F4F6` | Texto principal |
| `--muted-foreground` | `#A0A0AB` | Metadados, placeholders, abas inativas |
| `--border` | `#2E2E38` | Divisórias sutis e contornos de superfícies |
| `--input` | `#484856` | Contornos de campos e alternativas não respondidas |
| `--success` / `--success-soft` | `#10B981` / `#143328` | Resposta correta |
| `--warning` / `--warning-soft` | `#F59E0B` / `#392A17` | Acerto parcial / alerta |
| `--destructive` / `--destructive-soft` | `#FF8991` / `#3D2027` | Resposta incorreta / ação destrutiva |

## 2. Tipografia

- **Display / Títulos**: `"Fraunces", Georgia, serif` (`--font-display`)
  - Títulos de página (`.study-title`), títulos de seção (`.study-section-title`), títulos de hero cards, títulos de capas de caderno e numeração editorial.
- **Interface / Leitura**: `"IBM Plex Sans", system-ui, sans-serif` (`--font-sans`)
  - Navegação, filtros, rótulos, enunciados (`.reading` com `line-height: 1.65`, medida controlada `max-w-prose`), alternativas e contagens (`tabular-nums`).

## 3. Marca e Ilustrações

- **Wordmark**: `/caderno-wordmark-vivo.svg` (livro aberto vermelho `#EF343B`, "Caderno" serifado, ponto final vermelho).
- **Arte 3D / Editorial (`src/components/EditorialIllustrations.tsx` e `src/components/NotebookCover.tsx`)**:
  - Reservada exclusivamente ao hero do `Painel` (livro aberto com fita vermelha), hero da `Área de Estudo` (pilha de cadernos com fita) e capas de `Caderno` (lombada, folhas em camadas e fita marcadora entre páginas perto da lombada).
  - Questões, alternativas, comentários e filtros permanecem livres de decoração.
  - Ilustrações em SVG leve inline/componentizado para abertura instantânea em conexões lentas e compatibilidade offline.

## 4. Componentes e Padrões de Interação

- **Navegação Desktop (`>= 768px`)**:
  - Cabeçalho único fixo (`64px`) com wordmark à esquerda, 5 abas centrais (`Painel`, `Público`, `Meu Banco`, `Caderno`, `Estudo`) com ícone + rótulo e estado ativo em pílula Vinho (`#45232E`), e menu compacto `Mais` à direita.
- **Navegação Mobile (`< 768px`)**:
  - Cabeçalho compacto (`56px`) com wordmark à esquerda e botão `Mais` à direita (abre dropdown ancorado abaixo do botão).
  - Barra inferior fixa (`56px + safe-area-inset-bottom`) com as 5 abas na mesma ordem (`Painel`, `Público`, `Meu Banco`, `Caderno`, `Estudo`) com destaque ativo em pílula Vinho (`#45232E`).
- **Botões e Pílulas**:
  - CTAs primários: `rounded-full`, fundo `#CB2537`, alvo mínimo `44px` em telas táteis.
  - Filtros ativos: chips `rounded-full` em `#45232E` com borda vinho e botão `×` individual.
  - Controles secundários: `outline` em `#1E1E24` com borda `#383844`.
- **Acessibilidade e Isolamento**:
  - Foco visível de `2px solid var(--ring)` com `outline-offset: 2px`.
  - Suporte integral a teclado (`Tab`, `Enter`, `Escape`, retorno de foco no menu `Mais` e modais).
  - Preserva `.native-app` e `public/flashcards-offline/` sem alterações regressivas para o APK Android.
