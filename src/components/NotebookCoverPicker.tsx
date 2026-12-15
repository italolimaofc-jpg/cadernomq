import { useId } from "react";
import {
  notebookCoverColors,
  notebookCoverThemes,
  notebookPresetUrl,
  type CoverColor,
  type CoverPreset,
  type CoverTheme,
} from "@/lib/notebook-cover-presets";

export function NotebookCoverPicker({
  color,
  selected,
  onChange,
  onColorChange,
}: {
  color: CoverColor;
  selected: CoverPreset | null;
  onChange: (preset: CoverPreset) => void;
  onColorChange: (color: CoverColor) => void;
}) {
  const radioName = useId();

  return (
    <div className="space-y-3">
      <h3 className="study-section-title">Escolher capa</h3>
      <label className="grid gap-1 text-sm">
        Cor das capas
        <select
          className="field w-full"
          value={color}
          onChange={(event) => onColorChange(event.target.value as CoverColor)}
        >
          {Object.entries(notebookCoverColors).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <fieldset className="grid max-h-72 min-w-0 grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain p-1 sm:max-h-80 sm:grid-cols-4">
        <legend className="sr-only">Tema da capa</legend>
        {(Object.keys(notebookCoverThemes) as CoverTheme[]).map((theme) => (
          <label key={theme} className="min-w-0 cursor-pointer">
            <input
              name={radioName}
              type="radio"
              className="peer sr-only"
              checked={selected?.theme === theme && selected.color === color}
              onChange={() => onChange({ theme, color })}
            />
            <span className="grid h-full content-start gap-1 rounded-lg border border-border p-1.5 text-center text-xs wrap-anywhere peer-checked:border-primary peer-checked:bg-brand-wine peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-ring">
              <img
                src={notebookPresetUrl({ theme, color })}
                alt=""
                loading="lazy"
                width={360}
                height={384}
                className="w-full"
              />
              <span>{notebookCoverThemes[theme]}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}
