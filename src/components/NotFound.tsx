import { Link, useRouter } from "@tanstack/react-router";
import { ArrowLeft, LayoutDashboard } from "lucide-react";
import { WebBrandWordmark } from "./WebStudyNavigation";

function MissingPage() {
  return (
    <svg
      viewBox="0 0 360 230"
      className="missing-page-art"
      aria-hidden="true"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <ellipse cx="176" cy="202" rx="135" ry="8" fill="currentColor" opacity=".055" />
      <g stroke="currentColor" strokeWidth="2.5">
        <path
          fill="var(--action)"
          d="M35 78Q32 68 44 67L155 60L178 81L291 56Q304 52 305 64L320 170Q321 179 311 180L196 197Q183 206 170 197L54 190Q46 190 45 182Z"
        />
        <path
          fill="var(--card)"
          d="M42 67Q137 47 173 83Q211 56 298 57L311 171Q232 168 183 192Q143 171 52 181Z"
        />
        <path
          fill="var(--background)"
          d="M40 56Q127 37 172 73Q212 45 290 46L305 159Q232 154 182 185Q133 158 51 171Z"
        />
        <path
          d="M172 73L182 185M58 176Q131 164 176 188M189 186Q241 160 304 165"
          strokeWidth="1.6"
        />
        <g opacity=".55" strokeWidth="2">
          <path d="M67 84Q110 76 147 91M69 103Q110 95 149 110M71 122Q114 115 151 129M73 141Q98 137 117 140" />
          <path d="M204 103Q223 91 246 90M206 121Q236 106 273 107M208 139Q228 128 256 126" />
        </g>
      </g>
      <path
        d="M105 163Q119 162 130 165L133 211L120 201L109 212Z"
        fill="var(--action)"
        stroke="var(--action-pressed)"
        strokeWidth="2"
      />
      <path
        d="M244 142Q345 119 321 70"
        stroke="var(--primary-text)"
        strokeWidth="2"
        strokeDasharray="3 7"
      />
      <g className="loose-sheet">
        <path
          d="M211 19L273 30L293 57L281 113L199 97Z"
          fill="var(--card)"
          stroke="currentColor"
          strokeWidth="2.5"
        />
        <path
          d="M273 30L269 52L293 57"
          fill="var(--brand-wine)"
          stroke="currentColor"
          strokeWidth="2.5"
        />
        <text
          x="243"
          y="81"
          transform="rotate(11 243 81)"
          fill="var(--primary-text)"
          fontFamily="var(--font-display)"
          fontWeight="600"
          fontSize="31"
          textAnchor="middle"
        >
          404
        </text>
      </g>
      <path
        d="M180 27V39M174 33H186M44 30L50 37M27 49L36 51M312 30L320 22"
        stroke="var(--primary-text)"
        strokeWidth="3"
      />
    </svg>
  );
}

export function NotFoundComponent() {
  const router = useRouter();
  function goBack() {
    if (router.history.canGoBack() || window.history.length > 1) router.history.back();
    else void router.navigate({ to: "/painel", replace: true });
  }
  return (
    <main className="missing-page" aria-labelledby="missing-title">
      <div className="mx-auto flex max-w-xl flex-col items-center">
        <Link to="/painel" aria-label="Caderno">
          <WebBrandWordmark />
        </Link>
        <MissingPage />
        <h1 id="missing-title" className="font-display font-semibold">
          Página não encontrada
        </h1>
        <p className="mt-3 max-w-sm text-pretty leading-relaxed text-muted-foreground">
          Essa página saiu do lugar. Você pode retomar seus estudos pelo painel.
        </p>
        <div className="mt-7 flex w-full flex-col items-stretch justify-center gap-3 sm:w-auto sm:flex-row">
          <Link className="missing-primary" to="/painel">
            <LayoutDashboard aria-hidden="true" size={18} />
            Voltar ao painel
          </Link>
          <button type="button" onClick={goBack}>
            <ArrowLeft aria-hidden="true" size={18} />
            Voltar
          </button>
        </div>
      </div>
    </main>
  );
}
