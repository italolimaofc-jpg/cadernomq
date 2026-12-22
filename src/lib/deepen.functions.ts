import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { ByokSchema, ProviderSchema } from "./byok";
import { historySchema, authorizeHistory } from "./deepen-history.server";
const SYSTEM =
  "Você é um professor especialista que explica questões de prova em português (pt-BR), de forma clara e objetiva. " +
  "Na primeira resposta, organize em: 1) Conceito central; 2) Por que a alternativa correta está certa; 3) Por que cada distrator está errado; 4) Armadilha de prova e dica de memorização. Formate em markdown rico: use tabelas para comparações, **negrito**, *itálico*, <u>sublinhado</u> e cores com <span class='c-ok'>verde (correto/conduta)</span>, <span class='c-bad'>vermelho (errado/contraindicação)</span>, <span class='c-warn'>âmbar (armadilha)</span> e <span class='c-info'>azul (conceito)</span>. Inclua 1 a 2 imagens ilustrativas usando a sintaxe ![legenda](wiki:termo-em-ingles) com o termo em inglês separado por hífens, por exemplo ![Útero normal](wiki:uterus-anatomy-diagram). Fluxogramas devem ser escritos como listas com setas (→). Nas perguntas seguintes, responda de forma direta.";

export const deepenChat = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        provider: z.union([z.literal("caderno"), ProviderSchema]).default("caderno"),
        model: z.string().max(100).optional(),
        key: z.string().max(500).optional(),
        byok: ByokSchema.nullish(),
        messages: historySchema,
        signature: z.string().max(128).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const signReply = authorizeHistory(context.userId, data.messages, data.signature);
    const { runLlm } = await import("./llm.server");
    // Keep compatibility with existing provider selection; never fall back to workspace on an invalid own key.
    const byok =
      data.byok ??
      (data.provider !== "caderno"
        ? ByokSchema.parse({
            provider: data.provider,
            apiKey: data.key ?? "",
            ...(data.model ? { model: data.model } : {}),
          })
        : null);
    const text = await runLlm(context.supabase, "deepenChat", byok, {
      system: SYSTEM,
      messages: data.messages,
    });
    return { text, signature: signReply(text) };
  });
