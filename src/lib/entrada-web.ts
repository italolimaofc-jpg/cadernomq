/** Consome o retorno validado do OAuth só em uma página de entrada. */
export function destinoInicialWeb(pathname: string, lerKit?: () => string | undefined) {
  if (pathname !== "/" && pathname !== "/painel" && pathname !== "/painel/") return undefined;
  const kit = lerKit?.();
  if (kit) return { to: "/comunidade", search: { kit, kitTab: true }, replace: true } as const;
  if (pathname === "/") return { to: "/painel", replace: true } as const;
  return undefined;
}
