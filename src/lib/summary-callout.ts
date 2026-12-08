export const DEFAULT_CALLOUT_TITLE = "Destaque";

export const SUMMARY_CALLOUT_COLORS = [
  { value: "padrao", label: "Padrão" },
  { value: "vermelho", label: "Vermelho" },
  { value: "laranja", label: "Laranja" },
  { value: "amarelo", label: "Amarelo" },
  { value: "verde", label: "Verde" },
  { value: "azul", label: "Azul" },
  { value: "roxo", label: "Roxo" },
] as const;

export function summaryCalloutTitle(value: unknown) {
  return typeof value === "string"
    ? Array.from(value.replace(/[\r\n\t]+/g, " ").trim()).slice(0, 120).join("")
    : "";
}

export function summaryCalloutColor(value: unknown) {
  return SUMMARY_CALLOUT_COLORS.find(color => color.value === value)?.value ?? "padrao";
}
