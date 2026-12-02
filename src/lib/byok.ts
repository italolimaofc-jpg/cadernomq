import { z } from "zod";

export const ProviderSchema = z.enum(["gemini", "groq", "openai", "claude", "openrouter"]);
export type Provider = z.infer<typeof ProviderSchema>;
export const ByokSchema = z.object({
  provider: ProviderSchema,
  apiKey: z.string().trim().min(8).max(500),
  model: z.string().trim().max(100).optional(),
});
export type Byok = z.infer<typeof ByokSchema>;
export const DEFAULT_MODELS: Record<Provider, string> = {
  gemini: "gemini-2.5-flash", groq: "llama-3.3-70b-versatile", openai: "gpt-4o-mini",
  claude: "claude-sonnet-4-5", openrouter: "deepseek/deepseek-chat",
};
export const PROVIDER_LABELS: Record<Provider, string> = {
  gemini: "Google Gemini", groq: "Groq", openai: "ChatGPT (OpenAI)", claude: "Claude (Anthropic)", openrouter: "OpenRouter",
};
const storageKey = (userId: string) => `cmq:byok:v1:${userId}`;
export function getByok(userId: string): Byok | null {
  try {
    const parsed = ByokSchema.safeParse(JSON.parse(localStorage.getItem(storageKey(userId)) ?? "null"));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}
export function setByok(userId: string, value: Byok | null) {
  if (value) localStorage.setItem(storageKey(userId), JSON.stringify(ByokSchema.parse(value)));
  else localStorage.removeItem(storageKey(userId));
  window.dispatchEvent(new Event("cmq:byok-change"));
}
export function aiErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Falha ao consultar a IA.";
  if (message.includes("AI_ADMIN_ONLY")) return "A IA do Caderno é exclusiva de administradores. Configure sua própria chave de IA.";
  if (message.includes("AI_DAILY_LIMIT")) return "Limite de 300 chamadas com créditos da plataforma em 24 horas atingido. Use sua própria chave ou aguarde.";
  if (message.includes("BYOK_INVALID_KEY")) return "Chave recusada pelo provedor. Confira sua chave e o modelo selecionado.";
  return message;
}
