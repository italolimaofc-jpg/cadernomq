import { describe, expect, it } from "vitest";
import { fingerprint } from "../lib/duplicates";
import { reviewGroups, replacementFields } from "../lib/duplicate-review";

const statement = "Qual alternativa está correta?";
const prior = {id: "id", statement, options: [{text:"Opção",letter:"A"}], answer:"A", explanation:"Comentário", images:["https://example.com/1"], tags:["Assunto"]};
const imported = {statement: "Qual   alternativa está correta?", options: [{letter:"A",text:"Opção"}], answer:"A"};
describe("comparação segura de repetidas", () => {
  it("agrupa apesar da ordem das chaves JSON ou espaços, sem agrupar gabaritos diferentes", () => {
    expect(fingerprint(prior)).toEqual(fingerprint(imported));
    expect(fingerprint(prior)).not.toEqual(fingerprint({...imported, answer:"B"}));
  });
  it("preserva todas as versões recebidas e relaciona com a cópia salva", () => {
    const groups = reviewGroups([imported, {...imported, explanation:"Nova versão"}, {...imported, answer:"B"}],[prior]);
    expect(groups[0]?.saved?.id).toBe("id");
    expect(groups[0]?.incoming).toHaveLength(2);
    expect(groups[1]?.saved).toBeUndefined();
  });
  it("não apaga imagens, tags ou comentário ausentes na versão importada", () => {
    expect(replacementFields(prior, imported)).toMatchObject({ explanation:"Comentário", images:prior.images, tags:prior.tags });
    expect(replacementFields(prior, {...imported, explanation:"Nova versão"}).explanation).toBe("Nova versão");
  });
});
