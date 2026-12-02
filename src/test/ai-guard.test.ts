import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
const { streamResponse } = vi.hoisted(() => ({ streamResponse: vi.fn() }));
vi.mock("@lovable.dev/ai-gateway", () => ({ streamResponse, GatewayError: class extends Error {} }));
import { runLlm } from "@/lib/llm.server";
import { getByok, setByok } from "@/lib/byok";
import { PDF_BATCH_PAGES, splitPdfText } from "@/lib/pdf-batches";

const call = { system: "Explique", messages: [{ role: "user" as const, content: "Questão" }] };
function database(message: string | null) {
  const rpc = vi.fn().mockResolvedValue({ error: message ? { message } : null });
  return { db: { rpc } as unknown as SupabaseClient<Database>, rpc };
}
beforeEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });
describe("Proteção de créditos de IA", () => {
  for (const feature of ["extractQuestions", "deepenChat", "generateFlashcards", "generateFlashcardsFromErrors"] as const) {
    it(`nega usuário comum sem chave em ${feature} antes de consumir créditos`, async () => {
      const { db, rpc } = database("AI_ADMIN_ONLY");
      await expect(runLlm(db, feature, null, call)).rejects.toThrow("AI_ADMIN_ONLY");
      expect(rpc).toHaveBeenCalledWith("reserve_ai_usage", { _fn: feature, _source: "workspace" });
      expect(streamResponse).not.toHaveBeenCalled();
    });
  }
  it("não chama o workspace após o limite diário de 300 chamadas", async () => {
    const { db } = database("AI_DAILY_LIMIT");
    await expect(runLlm(db, "extractQuestions", null, call)).rejects.toThrow("AI_DAILY_LIMIT");
    expect(streamResponse).not.toHaveBeenCalled();
  });
  it("usa chave própria e registra byok sem chamar o workspace", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: "Resposta própria" } }] })));
    vi.stubGlobal("fetch", fetchMock);
    const { db, rpc } = database(null);
    const result = await runLlm(db, "generateFlashcards", { provider: "groq", apiKey: "test-only-provider-key" }, call);
    expect(result).toBe("Resposta própria");
    expect(rpc).toHaveBeenCalledWith("reserve_ai_usage", { _fn: "generateFlashcards", _source: "byok" });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(streamResponse).not.toHaveBeenCalled();
  });
  it("chave inválida nunca causa fallback ou exposição do erro do provedor", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("sensitive-provider-response", { status: 401 })));
    const { db } = database(null);
    await expect(runLlm(db, "deepenChat", { provider: "openai", apiKey: "test-only-provider-key" }, call)).rejects.toThrow("BYOK_INVALID_KEY");
    expect(streamResponse).not.toHaveBeenCalled();
  });
  it("admin autorizado consome o stream uma vez", async () => {
    streamResponse.mockResolvedValue((async function* () { yield { type: "response.output_text.delta", delta: "Resposta" }; yield { type: "response.completed" }; })());
    const { db } = database(null);
    expect(await runLlm(db, "deepenChat", null, call)).toBe("Resposta");
    expect(streamResponse).toHaveBeenCalledTimes(1);
  });
});
it("chaves salvas de uma conta não ficam disponíveis para outra", () => {
  setByok("account-a", { provider: "gemini", apiKey: "test-only-provider-key" });
  expect(getByok("account-a")?.provider).toBe("gemini");
  expect(getByok("account-b")).toBeNull();
});
it("divide PDFs em lotes de 25 páginas sem perder numeração global", () => {
  const pages = Array.from({ length: 51 }, (_, i) => `[[PÁGINA ${i + 1}]]\nConteúdo ${i + 1}\n`).join("");
  const batches = splitPdfText(pages);
  expect(PDF_BATCH_PAGES).toBe(25);
  expect(batches.map((b) => b.pageOffset)).toEqual([0, 25, 50]);
  expect(batches.map((b) => (b.text.match(/\[\[PÁGINA/g) ?? []).length)).toEqual([25, 25, 1]);
  expect(batches.map((b) => b.text).join("")).toBe(pages);
});