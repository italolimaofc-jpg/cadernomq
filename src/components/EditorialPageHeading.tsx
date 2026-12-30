import type { ReactNode } from "react";

type Art = "espiral" | "questoes" | "calendario" | "resumo" | "baralho" | "comunidade" | "busca";

export function EditorialPageHeading({ kicker, title, description, art, children }: {
  kicker: string;
  title: string;
  description: string;
  art: Art;
  children?: ReactNode;
}) {
  return (
    <div className="editorial-page-heading">
      <div className="editorial-page-copy">
        <p className="editorial-kicker">{kicker}</p>
        <h1 className="study-title">{title}</h1>
        <p className="editorial-page-description">{description}</p>
        {children && <div className="editorial-heading-actions">{children}</div>}
      </div>
      <img src={`/editorial/a2/${art}.svg`} className="editorial-page-art" width={160} height={160} alt="" />
    </div>
  );
}
