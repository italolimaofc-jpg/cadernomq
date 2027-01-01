export const notebookCoverThemes = {
  classica: "Clássica",
  minimalista: "Minimalista",
  obstetricia: "Obstetrícia",
  ginecologia: "Ginecologia",
  pediatria: "Pediatria",
  dermatologia: "Dermatologia",
  cardiologia: "Cardiologia",
  neurologia: "Neurologia",
  "clinica-medica": "Clínica Médica",
  cirurgia: "Cirurgia",
  ortopedia: "Ortopedia",
  oftalmologia: "Oftalmologia",
  psiquiatria: "Psiquiatria",
  "saude-coletiva": "Saúde Coletiva",
  infectologia: "Infectologia",
  anatomia: "Anatomia",
  farmacologia: "Farmacologia",
  "pneumologia": "Pneumologia",
  "hematologia": "Hematologia",
  "radiologia": "Radiologia",
  "genetica": "Genética",
  "bioquimica": "Bioquímica",
  "neonatologia": "Neonatologia",
  "nutrologia": "Nutrologia",
  "medicina-intensiva": "Medicina Intensiva",
  "emergencia": "Emergências",
  "otorrinolaringologia": "Otorrinolaringologia",
  "medicina-nuclear": "Medicina Nuclear",
  "patologia": "Patologia",
  "imunologia": "Imunologia",
  "oncologia": "Oncologia",
  "residencia": "Residência Médica",
} as const;

export const notebookCoverColors = {
  vinho: "Vinho",
  vermelho: "Vermelho",
  creme: "Creme",
  preto: "Preto",
  azul: "Azul",
  rosa: "Rosa",
  verde: "Verde",
  amarelo: "Amarelo",
  roxo: "Roxo",
} as const;

export type CoverTheme = keyof typeof notebookCoverThemes;
export type CoverColor = keyof typeof notebookCoverColors;
export type CoverPreset = { theme: CoverTheme; color: CoverColor };

export function notebookPresetUrl({ theme, color }: CoverPreset) {
  return `/notebook-covers/frontal/${theme}-${color}.webp`;
}

/** Recognize the versioned identifier carried in the final WebP metadata chunk. */
export function readNotebookPreset(source: string | null | undefined): CoverPreset | null {
  const prefix = "data:image/webp;base64,";
  if (!source?.startsWith(prefix)) return null;
  try {
    const paddedTail = atob(source.slice(Math.max(prefix.length, source.length - 160)));
    const tail = paddedTail.endsWith("\0") ? paddedTail.slice(0, -1) : paddedTail;
    const match =
      /XMP [\s\S]{4}<caderno-cover version="1" theme="([a-z-]+)" color="([a-z-]+)"\/>$/.exec(tail);
    const theme = match?.[1];
    const color = match?.[2];
    if (
      theme &&
      color &&
      Object.hasOwn(notebookCoverThemes, theme) &&
      Object.hasOwn(notebookCoverColors, color)
    ) {
      return { theme: theme as CoverTheme, color: color as CoverColor };
    }
  } catch {
    // Malformed image data continues through the existing custom-cover fallback.
  }
  return null;
}
