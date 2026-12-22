import { useState } from "react";
import { useReviewConfig } from "@/hooks/use-review-config";
import { GOALS, GAPS, setReviewCfg, type ReviewCfg } from "@/lib/review";
export function ReviewSettings() {
  const { cfg, ready } = useReviewConfig();
  const [message, set] = useState("");
  function save(next: ReviewCfg) {
    try {
      setReviewCfg(next);
      set("Salvo neste dispositivo. Meta de " + next.goal + " e intervalo de " + next.gapH + " h.");
    } catch {
      set("Não foi possível salvar. Verifique o armazenamento do navegador.");
    }
  }
  return (
    <fieldset disabled={!ready} className="grid gap-3 sm:grid-cols-2">
      <label>
        Acertos para sair da revisão
        <select
          className="field"
          value={cfg.goal}
          onChange={(e) => save({ ...cfg, goal: +e.target.value })}
        >
          {GOALS.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Intervalo mínimo
        <select
          className="field"
          value={cfg.gapH}
          onChange={(e) => save({ ...cfg, gapH: +e.target.value })}
        >
          {GAPS.map((v) => (
            <option key={v} value={v}>
              {v ? v + " h" : "Sem intervalo"}
            </option>
          ))}
        </select>
      </label>
      <p className="col-span-full text-sm" role="status">
        {message || "Salvamento automático neste dispositivo."}
      </p>
    </fieldset>
  );
}
