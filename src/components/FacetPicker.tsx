import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { normKey } from "@/components/QuestionCard";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export function FacetPicker({
  label,
  selected,
  options,
  counts,
  disabled,
  onChange,
  onClear,
}: {
  label: string;
  selected: string[];
  options: readonly string[];
  counts?: Record<string, number>;
  disabled?: boolean;
  onChange: (value: string) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const term = normKey(query);
  const uniqueOptions = new Map<string, string>();
  for (const option of [...selected, ...options]) {
    const key = normKey(option);
    if (!uniqueOptions.has(key)) uniqueOptions.set(key, option);
  }
  const visible = [...uniqueOptions.entries()].filter(([key]) => key.includes(term));
  const title = selected.length ? `${label} (${selected.length})` : label;

  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" disabled={disabled} className="min-h-11 w-full justify-between gap-2">
          <span>{title}</span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label={label}
        className="grid max-h-[var(--radix-popover-content-available-height)] w-72 max-w-[var(--radix-popover-content-available-width)] gap-2 p-3"
      >
        <input
          className="field"
          type="search"
          aria-label={`Buscar em ${label.toLowerCase()}`}
          placeholder={`Buscar em ${label.toLowerCase()}…`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div
          className="max-h-60 min-h-0 overflow-y-auto overscroll-contain"
          role="group"
          aria-label={`Opções de ${label.toLowerCase()}`}
        >
          {visible.map(([, option]) => (
            <label
              key={option}
              className="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent"
            >
              <input
                type="checkbox"
                checked={selected.includes(option)}
                className="size-4 shrink-0 accent-primary"
                onChange={() => onChange(option)}
              />
              <span className="min-w-0 flex-1 break-words">{option}</span>
              {counts?.[option] !== undefined && (
                <span className="shrink-0 text-muted-foreground">
                  {counts[option].toLocaleString("pt-BR")}
                </span>
              )}
            </label>
          ))}
          {visible.length === 0 && (
            <p className="px-2 py-3 text-sm text-muted-foreground" role="status">
              Nenhuma opção encontrada.
            </p>
          )}
        </div>
        {selected.length > 0 && (
          <button type="button" className="quiet-action justify-self-start" onClick={onClear}>
            Limpar seleção
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}
