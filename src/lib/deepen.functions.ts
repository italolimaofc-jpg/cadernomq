import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const Msg = z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(60_000) });

const SYSTEM =
  "Você é um professor especialista que explica questões de prova em português (pt-BR), de forma clara e objetiva. " +
  "Na primeira resposta, organize em: 1) Conceito central; 2) Por que a alternativa correta está certa; 3) Por que cada distrator está errado; 4) Armadilha de prova e dica de memorização. Formate em markdown rico: use tabelas para comparações, **negrito**, *itálico*, <u>sublinhado</u> e cores com <span class='c-ok'>verde (correto/conduta)</span>, <span class='c-bad'>vermelho (errado/contraindicação)</span>, <span class='c-warn'>âmbar (armadilha)</span> e <span class='c-info'>azul (conceito)</span>. Inclua 1 a 2 imagens ilustrativas usando a sintaxe ![legenda](wiki:termo-em-ingles) com o termo em inglês separado por hífens, por exemplo ![Útero normal](wiki:uterus-anatomy-diagram). Fluxogramas devem ser escritos como listas com setas (→). Nas perguntas seguintes, responda de forma direta.";

const ENDPOINTS: Record<string, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
};

export const deepenChat = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({
      provider: z.enum(["caderno", "openai", "gemini", "claude", "groq", "openrouter"]),
      model: z.string().max(100).optional(),
      key: z.string().max(500).optional(),
      messages: z.array(Msg).min(1).max(40),
    }).parse(d),
  )
  .handler(async ({ data }) => {
    const msgs = [{ role: "system", content: SYSTEM }, ...data.messages];
    const fail = async (r: Response) => {
      const t = await r.text().catch(() => "");
      if (r.status === 401 || r.status === 403) throw new Error("Chave de API inválida ou sem permissão.");
      if (r.status === 402) throw new Error("Créditos de IA esgotados.");
      if (r.status === 429) throw new Error("Limite de uso atingido. Tente novamente em instantes.");
      throw new Error(`Erro da IA (${r.status}): ${t.slice(0, 200)}`);
    };

    if (data.provider === "claude") {
      if (!data.key) throw new Error("Informe sua chave da Anthropic.");
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": data.key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: data.model || "claude-sonnet-4-5", max_tokens: 2000, system: SYSTEM, messages: data.messages }),
      });
      if (!r.ok) await fail(r);
      const j = (await r.json()) as { content?: { type: string; text?: string }[] };
      return { text: (j.content ?? []).map((c) => c.text ?? "").join("") };
    }

    let url: string, key: string, model: string;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (data.provider === "caderno") {
      const k = process.env["LOVABLE_API_KEY"];
      if (!k) throw new Error("IA do Caderno indisponível.");
      url = "https://ai.gateway.lovable.dev/v1/chat/completions";
      key = k;
      headers["Lovable-API-Key"] = k;
      model = "openai/gpt-6-astra";
    } else {
      if (!data.key) throw new Error("Informe sua chave de API.");
      url = ENDPOINTS[data.provider]!;
      key = data.key;
      model = data.model || { openai: "gpt-4o-mini", gemini: "gemini-2.5-flash", groq: "llama-3.3-70b-versatile", openrouter: "deepseek/deepseek-chat" }[data.provider]!;
    }
    headers["Authorization"] = `Bearer ${key}`;
    const r = await fetch(url, { method: "POST", headers, body: JSON.stringify({ model, messages: msgs }) });
    if (!r.ok) await fail(r);
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    return { text: j.choices?.[0]?.message?.content ?? "" };
  });
