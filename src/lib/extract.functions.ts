import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const QuestionSchema = z.object({
  questions: z.array(
    z.object({
      area: z.string(),
      subject: z.string(),
      statement: z.string(),
      options: z.array(z.object({ letter: z.string(), text: z.string() })),
      answer: z.string().nullable(),
      explanation: z.string().nullable(),
      page: z.number().nullable(),
      hasImage: z.boolean(),
    }),
  ),
});

export type ExtractedQuestion = z.infer<typeof QuestionSchema>["questions"][number];
/** A question ready to be saved (from PDF, JSON or the form). */
export type NewQuestion = Omit<ExtractedQuestion, "page" | "hasImage"> & { images?: string[]; tags?: string[] };

export const extractQuestions = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ text: z.string().min(20).max(200_000) }).parse(d))
  .handler(async ({ data }) => {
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
      instructions:
        "Você extrai questões de provas a partir de texto de PDF. Para cada questão: identifique separadamente a ÁREA (grande área/disciplina, ex.: 'Matemática', 'Direito Constitucional'; em medicina a especialidade, ex.: 'Cardiologia', 'Pediatria', 'Ginecologia e Obstetrícia', 'Cirurgia', 'Medicina Preventiva') e o ASSUNTO (tema específico dentro da área, ex.: área 'Cardiologia' e assunto 'Hipertensão arterial'; área 'Matemática' e assunto 'Geometria plana'); use nomes curtos e consistentes entre questões, o enunciado completo, as alternativas (letra e texto; para Certo/Errado use letras 'C' e 'E'; questões Verdadeiro ou Falso também devem ser tratadas como Certo ou Errado com C='Certo' e E='Errado'), a resposta correta (letra) se houver gabarito no texto, senão resolva você mesmo e informe a letra, e uma explicação breve. O texto tem marcadores [[PÁGINA n]]: informe em 'page' a página onde a questão começa, e em 'hasImage' true se o enunciado se referir a figura, imagem, gráfico, tabela, ECG, radiografia ou esquema. Se houver tabela no enunciado (exames, quadros), reproduza-a como tabela Markdown (| col | col |, linha | --- |) em linhas próprias. Não invente questões.",
      prompt: data.text,
      output: Output.object({ schema: QuestionSchema }),
      providerOptions: {
        openai: {
          store: false,
          forceReasoning: true,
          reasoningEffort: "low",
          include: ["reasoning.encrypted_content"],
        },
      },
    });
    try {
      const out = await result.output;
      return out.questions.filter((q) => q.statement.trim() && q.options.length >= 2);
    } catch (e) {
      const err = (streamErr ?? e) as { statusCode?: number; message?: string };
      const status = err?.statusCode;
      if (status === 402) throw new Error("Créditos de IA esgotados. Adicione créditos ao seu espaço de trabalho para ler PDFs.");
      if (status === 403) throw new Error("A IA está bloqueada para este espaço de trabalho (limite ou permissão).");
      if (status === 429) throw new Error("Muitas requisições, tente novamente em instantes.");
      if (!streamErr && NoObjectGeneratedError.isInstance(e)) throw new Error("Não foi possível ler as questões do PDF.");
      throw new Error("Falha ao processar o PDF: " + String(err?.message ?? e).slice(0, 200));
    }
  });
