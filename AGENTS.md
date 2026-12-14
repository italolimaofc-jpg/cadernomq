<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Questions persist per account in Lovable Cloud; PDF text is extracted client-side with pdfjs and parsed into questions by an AI server function.
- User data (questions, attempts, notes, tags) lives in the Lovable Cloud `questions` table scoped by RLS to the owner; src/lib/store.ts keeps an in-memory cache synced to it — why: data must follow the user's account.
- Signed-out visitors see the inline AuthForm rendered by __root instead of pages — why: every page needs an account.
- Capacitor Android/iOS shells load the published HTTPS app with a local connection-error page; do not package TanStack server output as static mobile assets, because server functions must remain hosted.
- Native plugins load only after hydration or user events, with a no-op web fallback, because SSR and the website must work without a native bridge.
- Android Back uses a mounting-order overlay registry before router navigation, because closing an editor must not unexpectedly leave the page.
- The Android debug APK is built by GitHub Actions (.github/workflows/build-apk.yml), because the Lovable sandbox has no Android SDK.
- Question shuffling stores an ID order separately from answers and resets navigation; this keeps progress intact and the order stable during grading.
- Mobile question pagers render in a body portal with a single visible-list owner; this avoids transformed ancestors and overlapping grouped-list controls.
- Flashcard reviews update local state first and persist in the background with retries, because study must never wait for the network.

- All AI entrypoints use authenticated server functions and a shared server-only runner with an atomic database usage reservation before inference; role checks and quotas must never depend on client flags.
- BYOK settings are account-scoped browser storage, sent only per invocation to fixed provider endpoints and never persisted or logged server-side; provider errors must be sanitized to avoid leaking credentials.
- PDF question extraction runs sequential batches of at most 25 pages; Gemini receives PDF bytes for scanned pages while other providers receive client-extracted text, preserving global page numbers.
- Summary content uses a shared sanitized HTML/legacy-Markdown pipeline, with Tiptap loaded lazily after hydration; this preserves older content and keeps shared summaries safe during SSR.
- Summary autosave serializes writes and acknowledges only the saved payload; this prevents slower requests from overwriting or marking newer edits as persisted.

## Redesign do Site (`redesign-site`)

- Work exclusively on branch `redesign-site`; never merge into `main`, push to GitHub, publish to production, or run DB migrations.
- Official visual references live in `docs/redesign/references/Caderno-Guia-de-Design-Site-Desktop.pdf` and `Caderno-Guia-de-Design-Site-Mobile.pdf`.
- Approved palette: background `#121214`, surface `#1E1E24`, wine accent `#45232E`, primary action `#CB2537`, text `#F4F4F6`; Fraunces serif for headings and IBM Plex Sans for UI/reading.
- Keep Android (`android/`, `native-shell/`, `NativeRuntime.tsx`, `.native-app`, `public/flashcards-offline/`) isolated and untouched; reserve 3D illustrations for the Painel hero, Área de Estudo hero, and Caderno covers while keeping questions and filters clean.
- Continuity docs for Codex/Antigravity handoff: `docs/redesign/DESIGN_SYSTEM.md`, `docs/redesign/IMPLEMENTATION_PLAN.md`, `docs/redesign/PROGRESS.md`, and `docs/redesign/HANDOFF.md`.
