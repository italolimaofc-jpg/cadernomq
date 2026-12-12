import { useState } from "react";
import { flashcardArrowColor } from "@/lib/flashcard-image";

export function FlashcardArrowColor({ initialColor, name, onChange }: {
  initialColor?: string | undefined;
  name?: string;
  onChange?: (color: string | undefined) => void;
}) {
  const [color, setColor] = useState(initialColor);
  const custom = color && flashcardArrowColor.test(color) ? color : "";

  function change(value: string | undefined) {
    setColor(value);
    onChange?.(value);
  }

  return <div className="flex flex-wrap items-center gap-2">
    <label className="flex min-h-11 items-center gap-2 text-sm">
      Cor da seta
      <input type="color" className="size-9 cursor-pointer rounded border border-border bg-card p-0.5"
        value={custom || "#d4d0d0"} onChange={(event) => change(event.target.value)} />
    </label>
    {custom && <button type="button" className="chip min-h-11" onClick={() => change(undefined)}>Usar cor padrão</button>}
    {name && <input type="hidden" name={name} value={custom} />}
  </div>;
}
