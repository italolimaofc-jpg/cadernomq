/** Consome o retorno validado do OAuth só em uma página de entrada. */
export function destinoInicialWeb(
  pathname: string,
  lerKit?: () => string | undefined,
  lerGrupo?: () => string | undefined,
) {
  if (pathname !== "/" && pathname !== "/painel" && pathname !== "/painel/") return undefined;
  const grupo = lerGrupo?.();
  const kit = lerKit?.();
  if (grupo)
    return {
      to: "/comunidade",
      search: { groupInvite: grupo, groupTab: true },
      replace: true,
    } as const;
  if (kit) return { to: "/comunidade", search: { kit, kitTab: true }, replace: true } as const;
  if (pathname === "/") return { to: "/painel", replace: true } as const;
  return undefined;
}
