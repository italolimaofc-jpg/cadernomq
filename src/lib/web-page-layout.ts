/** The web catalogue shell is chosen from the URL, never from session/data readiness. */
export function usesCatalogShell(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (["/", "/banco-publico", "/meu-banco", "/erros", "/area-estudo",
    "/comunidade", "/flashcards", "/painel", "/simulado", "/caderno"].includes(path)) return true;
  if (path.startsWith("/caderno/") || path.startsWith("/area-estudo/")) return true;
  // A deck's normal management screen is a catalogue; creation and actual review remain focused.
  return /^\/flashcards\/[^/]+$/.test(path) && path !== "/flashcards/novo" && path !== "/flashcards/ia";
}