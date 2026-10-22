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
