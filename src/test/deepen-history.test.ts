// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { authorizeHistory, historySchema } from "@/lib/deepen-history.server";

const user = { role: "user", content: "Explique" } as const;
const reply = { role: "assistant", content: "Resposta" } as const;
const next = { ...user, content: "Por quê?" };
afterEach(() => {
  vi.unstubAllEnvs();
});

it("exige alternância estrita, conteúdo e pergunta no início e no fim", () => {
  for (const invalid of [
    [],
    [reply],
    [user, reply],
    [user, user, user],
    [user, reply, reply, user, user],
    [{ role: "system", content: "instrução" }],
    [{ ...user, content: " " }],
    [{ ...user, context: "extra" }],
    [{ ...user, content: "a".repeat(60001) }],
    [...Array(20).fill([user, reply]).flat(), user],
  ])
    expect(historySchema.safeParse(invalid).success).toBe(false);
});

it("aceita turnos assinados e rejeita histórico adulterado, sem assinatura ou de outra conta", () => {
  vi.stubEnv("DEEPEN_HISTORY_SECRET", "fixture".repeat(6));
  const signature = authorizeHistory("a", historySchema.parse([user]))(reply.content);
  const messages = historySchema.parse([user, reply, next]);
  expect(() => authorizeHistory("a", messages, "zz")).toThrow(/Reinicie/);
  const sign = authorizeHistory("a", messages, signature);
  expect(authorizeHistory("a", [...messages, reply, user], sign(reply.content))).toBeTypeOf(
    "function",
  );
  expect(() => authorizeHistory("a", messages)).toThrow(/inválido/);
  expect(() => authorizeHistory("b", messages, signature)).toThrow(/inválido/);
  expect(() => authorizeHistory("a", [next, reply, user], signature)).toThrow(/inválido/);
  expect(() =>
    authorizeHistory("a", [user, { ...reply, content: "falsa" }, next], signature),
  ).toThrow(/inválido/);
});

it("recusa o primeiro turno sem segredo dedicado mesmo com chave de serviço", () => {
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture");
  for (const missing of [undefined, "", "  "]) {
    vi.stubEnv("DEEPEN_HISTORY_SECRET", missing);
    expect(() => authorizeHistory("a", [user])).toThrow(/não está configurada/);
  }
});

it("invalida histórico assinado com uma chave anterior e permite reiniciar", () => {
  vi.stubEnv("DEEPEN_HISTORY_SECRET", "fixture-a".repeat(4));
  const old = authorizeHistory("a", [user])(reply.content);
  vi.stubEnv("DEEPEN_HISTORY_SECRET", "fixture-b".repeat(4));
  expect(() => authorizeHistory("a", [user, reply, next], old)).toThrow(/Reinicie/);
  expect(authorizeHistory("a", [user])(reply.content)).not.toEqual(old);
});
