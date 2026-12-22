import { useState } from "react";
const choices = {
  theme: ["Sistema", "Claro", "Escuro"],
  reading: ["Normal", "Grande", "Maior"],
  density: ["Confortável", "Compacta"],
  motion: ["Sistema", "Reduzido"],
};
const labels = {
  theme: "Tema",
  reading: "Texto das questões",
  density: "Densidade",
  motion: "Movimento",
};
type Setting = keyof typeof choices;
export const bootReading =
  'try{for(const key of ["theme","reading","density","motion"]){const v=localStorage.getItem("caderno."+key);if(v)document.documentElement.dataset[key]=v}}catch{}';
export function ReadingSettings() {
  const [message, setMessage] = useState("");
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="mb-2 font-semibold">Leitura neste dispositivo</legend>
      {(Object.keys(choices) as Setting[]).map((key) => (
        <label key={key} className="min-w-0 text-sm">
          {labels[key]}
          <select
            className="field"
            defaultValue={
              typeof document === "undefined"
                ? choices[key][0]
                : (document.documentElement.dataset[key] ?? choices[key][0])
            }
            onChange={(event) => {
              const v = event.target.value;
              document.documentElement.dataset[key] = v;
              try {
                localStorage.setItem("caderno." + key, v);
                setMessage(labels[key] + " salvo neste dispositivo.");
              } catch {
                setMessage("Preferência aplicada somente nesta página.");
              }
            }}
          >
            {choices[key].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      ))}
      <p role="status" className="text-sm sm:col-span-2">
        {message}
      </p>
    </fieldset>
  );
}
