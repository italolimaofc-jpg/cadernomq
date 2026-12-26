import { GatewayError, streamResponse } from "@lovable.dev/ai-gateway";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { DEFAULT_MODELS, type Byok } from "./byok";

export type LlmCall = {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  jsonSchema?: Record<string, unknown>;
  pdfBase64?: string;
};
export type AiFeature = "extractQuestions" | "deepenChat" | "generateFlashcards" | "generateFlashcardsFromErrors";
export async function runLlm(db: SupabaseClient<Database>, feature: AiFeature, byok: Byok | null | undefined, call: LlmCall): Promise<string> {
  if (process.env["CADERNO_LOCAL"] === "1" && !byok) throw new Error("No Caderno local, configure sua propria chave de IA."); // Reserve before inference; DB role validation and atomic quota prevent forged flags and concurrent overspending.
  const { error } = await db.rpc("reserve_ai_usage", { _fn: feature, _source: byok ? "byok" : "workspace" });
  if (error) {
    if (error.message.includes("AI_ADMIN_ONLY")) throw new Error("AI_ADMIN_ONLY");
    if (error.message.includes("AI_DAILY_LIMIT")) throw new Error("AI_DAILY_LIMIT");
    throw new Error("Não foi possível autorizar a chamada de IA.");
  }
  if (byok) return byokComplete(byok, call);
  try {
    const stream = await streamResponse({
      model: "openai/gpt-6-astra", instructions: call.system,
      input: call.messages.map((m) => ({ role: m.role, content: m.content })),
      reasoning: { effort: "low" }, include: ["reasoning.encrypted_content"],
      ...(call.jsonSchema ? { text: { format: { type: "json_schema" as const, name: "result", strict: true, schema: call.jsonSchema } } } : {}),
    });
    let output = "";
    let completed = false;
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") output += event.delta;
      if (event.type === "response.completed") completed = true;
      if (event.type === "response.incomplete") throw new Error("A IA não concluiu a resposta. Tente um documento menor.");
    }
    if (!completed || !output.trim()) throw new Error("A IA não retornou uma resposta completa.");
    return output;
  } catch (error) {
    if (error instanceof GatewayError) {
      if (error.httpStatus === 402) throw new Error("Créditos de IA esgotados. Use sua chave própria ou adicione créditos.");
      if (error.httpStatus === 403) throw new Error("A IA está bloqueada para este espaço de trabalho.");
      if (error.httpStatus === 429) throw new Error("Limite de uso atingido. Aguarde antes de tentar novamente.");
      throw new Error("A IA do Caderno não concluiu a solicitação. Não houve nova tentativa automática.");
    }
    throw error;
  }
}
async function providerResponse(url: string, headers: Record<string, string>, body: unknown) {
  let response: Response;
  try { response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), redirect: "manual" }); }
  catch { throw new Error("Não foi possível conectar ao provedor de IA."); }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error("BYOK_INVALID_KEY");
    if (response.status === 402) throw new Error("Seu provedor de IA está sem saldo. Confira sua conta no provedor.");
    if (response.status === 429) throw new Error("Seu provedor atingiu o limite de uso. Aguarde antes de tentar novamente.");
    throw new Error(`O provedor recusou a solicitação (${response.status}). Confira o modelo e o tamanho do documento.`);
  }
  return response;
}
async function byokComplete(byok: Byok, call: LlmCall): Promise<string> {
  const model = byok.model || DEFAULT_MODELS[byok.provider];
  const system = call.system + (call.jsonSchema ? `\nRetorne somente JSON válido que obedeça este schema: ${JSON.stringify(call.jsonSchema)}` : "");
  let text = "";
  if (byok.provider === "gemini") {
    const contents = call.messages.map((m, index) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }, ...(call.pdfBase64 && index === call.messages.length - 1 ? [{ inlineData: { mimeType: "application/pdf", data: call.pdfBase64 } }] : [])],
    }));
    const r = await providerResponse(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { "x-goog-api-key": byok.apiKey }, {
      systemInstruction: { parts: [{ text: system }] }, contents,
      ...(call.jsonSchema ? { generationConfig: { responseMimeType: "application/json" } } : {}),
    });
    const j = await r.json() as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[] };
    const candidate = j.candidates?.[0];
    if (candidate?.finishReason && candidate.finishReason !== "STOP") throw new Error("O provedor não concluiu a resposta. Tente um documento menor.");
    text = (candidate?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
  } else if (byok.provider === "claude") {
    const r = await providerResponse("https://api.anthropic.com/v1/messages", { "x-api-key": byok.apiKey, "anthropic-version": "2023-06-01" }, { model, max_tokens: call.jsonSchema ? 16000 : 2000, system, messages: call.messages });
    const j = await r.json() as { content?: { type: string; text?: string }[]; stop_reason?: string };
    if (j.stop_reason === "max_tokens") throw new Error("Resposta incompleta. Tente um documento menor.");
    text = (j.content ?? []).map((c) => c.text ?? "").join("");
  } else {
    const endpoints = { openai: "https://api.openai.com/v1/chat/completions", groq: "https://api.groq.com/openai/v1/chat/completions", openrouter: "https://openrouter.ai/api/v1/chat/completions" };
    const r = await providerResponse(endpoints[byok.provider], { Authorization: `Bearer ${byok.apiKey}` }, { model, messages: [{ role: "system", content: system }, ...call.messages], ...(call.jsonSchema ? { response_format: { type: "json_object" } } : {}) });
    const j = await r.json() as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
    if (j.choices?.[0]?.finish_reason === "length") throw new Error("Resposta incompleta. Tente um documento menor.");
    text = j.choices?.[0]?.message?.content ?? "";
  }
  if (!text.trim()) throw new Error("O provedor não retornou conteúdo.");
  return text;
}
export function parseAiJson(text: string): unknown {
  try { return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")); }
  catch { throw new Error("A IA retornou JSON inválido. Tente um documento menor."); }
}
