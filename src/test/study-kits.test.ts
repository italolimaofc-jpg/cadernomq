import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import {
  kitCounts,
  kitItemKey,
  kitTopicKey,
  kitTopics,
  parseKitSearch,
  rememberKitAfterLogin,
  takeKitAfterLogin,
  type KitItem,
} from "@/lib/study-kits";

describe("Kits de estudo", () => {
  it("aceita links de edição, mas não interpreta conteúdo arbitrário como rota de kit", () => {
    const id = "10000000-0000-4000-8000-000000000001";
    expect(parseKitSearch({ kit: id })).toEqual({ kit: id, kitTab: true });
    expect(parseKitSearch({ kit: "javascript:alert(1)", kitTab: "true" })).toEqual({});
    expect(parseKitSearch({ kitTab: true })).toEqual({ kitTab: true });
  });
  it("separa o identificador por tipo e mantém as três contagens", () => {
    const resumo: KitItem = {
      id: "a",
      kind: "summary",
      title: "Asma",
      area: "Pediatria",
      subject: "Asma",
      available: true,
    };
    const baralho: KitItem = { ...resumo, kind: "deck" };
    expect(kitItemKey(resumo)).not.toBe(kitItemKey(baralho));
    expect(kitCounts([resumo, baralho])).toBe("1 resumo · 1 baralho · 0 questões");
  });
});

it("retoma somente um link validado do próprio site após OAuth, uma vez", () => {
  const edition = "10000000-0000-4000-8000-000000000001";
  rememberKitAfterLogin(`${window.location.origin}/comunidade?kit=${edition}`);
  expect(takeKitAfterLogin()).toBe(edition);
  expect(takeKitAfterLogin()).toBeUndefined();
  rememberKitAfterLogin(`https://externo.example/comunidade?kit=${edition}`);
  expect(takeKitAfterLogin()).toBeUndefined();
});

it("separa assuntos de mesmo nome em áreas diferentes e inclui material sem vínculo", () => {
  const item: KitItem = {
    id: "s",
    kind: "summary",
    title: "Vacinas",
    area: "Pediatria",
    subject: "Vacinas",
    available: true,
  };
  const neo = { ...item, area: "Neonatologia" };
  const unlinked = { ...item, subject: "", area: "" };
  expect(kitTopicKey(item)).not.toBe(kitTopicKey(neo));
  expect(kitTopics([item, neo, unlinked, item]).map(({ label }) => label)).toEqual([
    "Vacinas · Neonatologia",
    "Vacinas · Pediatria",
    "Sem vínculo",
  ]);
});
