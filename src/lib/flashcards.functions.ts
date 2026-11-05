import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const CardsSchema = z.object({
  cards: z.array(
    z.object({
      front: z.string(),
      back: z.string(),
      tags: z.array(z.string()).default([]),
      difficulty: z.enum(["Fácil", "Média", "Difícil"]).nullable(),
      page: z.number().nullable(),
    }),
  ),
});

export type GeneratedCard = z.infer<typeof CardsSchema>["cards"][number];

const LEVELS = {
  basico: "BÁSICO: definições, conceitos, classificações e características.",
  intermediario: "INTERMEDIÁRIO: mecanismos fisiológicos, relações entre estruturas, processos fisiopatológicos e relações de causa e consequência.",
  avancado: "AVANÇADO: raciocínio clínico, correlações anatomoclínicas, interpretação de mecanismos e integração de diferentes disciplinas.",
} as const;

const RULES =
  "Regras: priorize o conteúdo do texto enviado; não invente informações; evite perguntas genéricas; crie cartões objetivos e didáticos; evite redundâncias; divida assuntos complexos em cartões menores; priorize conceitos relevantes para avaliações acadêmicas; produza respostas completas o suficiente para permitir compreensão; informe em 'page' a página de origem quando houver marcadores [[PÁGINA n]].";

async function runGateway(instructions: string, prompt: string): Promise<GeneratedCard[]> {
  const apiKey = process.env["LOVABLE_API_KEY"];
  if (!apiKey) throw new Error("Chave de IA não configurada.");
  const { createOpenAI } = await import("@ai-sdk/openai");
  const { streamText, Output, NoObjectGeneratedError } = await import("ai");
  const provider = createOpenAI({
    baseURL: "https://ai.gateway.lovable.dev/v1",
    apiKey,
    headers: { "Lovable-API-Key": apiKey, "X-Lovable-AIG-SDK": "vercel-ai-sdk" },
  });
  let streamErr: unknown;
  const result = streamText({
    model: provider.responses("openai/gpt-6-astra"),
    maxRetries: 0,
    onError: ({ error }) => { streamErr = error; },
    instructions,
    prompt,
    output: Output.object({ schema: CardsSchema }),
    providerOptions: {
      openai: { store: false, forceReasoning: true, reasoningEffort: "low", include: ["reasoning.encrypted_content"] },
    },
  });
  try {
    const out = await result.output;
    return out.cards.filter((c) => c.front.trim() && c.back.trim());
  } catch (e) {
    const err = (streamErr ?? e) as { statusCode?: number; message?: string };
    const status = err?.statusCode;
    if (status === 402) throw new Error("Créditos de IA esgotados. Adicione créditos ao seu espaço de trabalho para gerar flashcards.");
    if (status === 403) throw new Error("A IA está bloqueada para este espaço de trabalho (limite ou permissão).");
    if (status === 429) throw new Error("Muitas requisições, tente novamente em instantes.");
    if (!streamErr && NoObjectGeneratedError.isInstance(e)) throw new Error("Não foi possível gerar os flashcards.");
    throw new Error("Falha ao gerar flashcards: " + String(err?.message ?? e).slice(0, 200));
  }
}

/** Generates flashcards from a document's text (PDF/DOCX/TXT, extracted client-side). */
export const generateFlashcards = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        text: z.string().min(50).max(200_000),
        count: z.number().int().min(3).max(50),
        level: z.enum(["basico", "intermediario", "avancado"]),
        area: z.string().max(120),
        subject: z.string().max(120),
      })
      .parse(d),
  )
  .handler(({ data }) =>
    runGateway(
      `Você cria flashcards de estudo a partir de um documento. Gere exatamente ${data.count} cartões (frente = pergunta/termo/conceito, verso = resposta/explicação) sobre a disciplina "${data.area}" e o assunto "${data.subject}". Nível de profundidade: ${LEVELS[data.level]}. ${RULES}`,
      data.text,
    ),
  );

/** Generates flashcards targeted at the student's weak subject, from their wrong questions. */
export const generateFlashcardsFromErrors = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        area: z.string().max(120),
        subject: z.string().max(160),
        count: z.number().int().min(3).max(30),
        questions: z.array(z.object({ statement: z.string().max(4000), explanation: z.string().max(4000).nullable() })).min(1).max(40),
      })
      .parse(d),
  )
  .handler(({ data }) => {
    const material = data.questions
      .map((q, i) => `Questão ${i + 1} (errada pelo estudante): ${q.statement}${q.explanation ? `\nComentário: ${q.explanation}` : ""}`)
      .join("\n\n");
    return runGateway(
      `Você cria flashcards de estudo direcionados às dificuldades de um estudante de "${data.area}", assunto "${data.subject}". Analise as questões que ele errou e os comentários disponíveis, identifique os conceitos necessários para compreender os erros e gere exatamente ${data.count} cartões (frente = pergunta/conceito, verso = explicação) que corrijam essas lacunas de conhecimento. Não crie cartões que apenas repitam as alternativas das questões. ${RULES}`,
      material,
    );
  });
