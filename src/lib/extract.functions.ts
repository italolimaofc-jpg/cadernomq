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
    }),
  ),
});

export type ExtractedQuestion = z.infer<typeof QuestionSchema>["questions"][number];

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
    const result = streamText({
      model: provider.responses("openai/gpt-6-astra"),
      instructions:
        "Você extrai questões de provas a partir de texto de PDF. Para cada questão: identifique separadamente a ÁREA (grande área/disciplina, ex.: 'Matemática', 'Direito Constitucional'; em medicina a especialidade, ex.: 'Cardiologia', 'Pediatria', 'Ginecologia e Obstetrícia', 'Cirurgia', 'Medicina Preventiva') e o ASSUNTO (tema específico dentro da área, ex.: área 'Cardiologia' e assunto 'Hipertensão arterial'; área 'Matemática' e assunto 'Geometria plana'); use nomes curtos e consistentes entre questões, o enunciado completo, as alternativas (letra e texto; para Certo/Errado use letras 'C' e 'E'), a resposta correta (letra) se houver gabarito no texto, senão resolva você mesmo e informe a letra, e uma explicação breve. Não invente questões.",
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
      if (NoObjectGeneratedError.isInstance(e)) throw new Error("Não foi possível ler as questões do PDF.");
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("402")) throw new Error("Créditos de IA esgotados.");
      if (msg.includes("429")) throw new Error("Muitas requisições, tente novamente em instantes.");
      throw new Error("Falha ao processar o PDF: " + msg.slice(0, 200));
    }
  });
