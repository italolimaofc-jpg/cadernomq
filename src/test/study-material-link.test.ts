import { describe, expect, it } from "vitest";
import {
  AREA_ONLY_SUBJECT,
  resolveMaterialLink,
  suggestMaterialLink,
  UNDECIDED,
  UNLINKED,
} from "@/lib/study-material-link";

const options = [
  { kind: "subject", value: "Febre reumática", parent: "Pediatria" },
  { kind: "subject", value: "Asma", parent: "Pediatria" },
  { kind: "subject", value: "Asma", parent: "Pneumologia" },
];

describe("vinculação de resumos e baralhos", () => {
  it("valida apenas áreas/assuntos existentes; aceita sem vínculo quando é explícito", () => {
    expect(resolveMaterialLink(UNDECIDED, options)).toBeNull();
    expect(resolveMaterialLink(UNLINKED, [])).toEqual(UNLINKED);
    expect(
      resolveMaterialLink({ area: "Pneumologia", subject: "Febre reumática" }, options),
    ).toBeNull();
    expect(resolveMaterialLink({ area: "Pediatria", subject: "Asmma" }, options)).toBeNull();
  });

  it("aceita área sem assunto, respeita associação por área e seleciona equivalente confirmado", () => {
    expect(resolveMaterialLink({ area: "Pediatria", subject: AREA_ONLY_SUBJECT }, options)).toEqual(
      { area: "Pediatria", subject: AREA_ONLY_SUBJECT },
    );
    expect(
      resolveMaterialLink({ area: "Pediatria", subject: "Doença Reumática" }, options),
    ).toEqual({ area: "Pediatria", subject: "Febre reumática" });
  });

  it("não presume vínculo para materiais de áreas diferentes nem herda a opção sem vínculo", () => {
    expect(
      suggestMaterialLink([
        { area: "Pediatria", subject: "Asma" },
        { area: "Pneumologia", subject: "Asma" },
      ]),
    ).toEqual(UNDECIDED);
    expect(suggestMaterialLink([UNLINKED])).toEqual(UNDECIDED);
    expect(
      suggestMaterialLink([
        { area: "Pediatria", subject: "Asma" },
        { area: "Pediatria", subject: "Vacinas" },
      ]),
    ).toEqual({ area: "Pediatria", subject: AREA_ONLY_SUBJECT });
  });
});
