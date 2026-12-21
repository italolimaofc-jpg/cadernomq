import { expect, it } from "vitest";
import { destinoInicialWeb } from "../lib/entrada-web";

const kit = "12345678-abcd-4abc-8abc-123456789abc";

it("abre o Painel por padrão ao entrar e não redireciona de novo", () => {
  expect(destinoInicialWeb("/")).toEqual({ to: "/painel", replace: true });
  expect(destinoInicialWeb("/painel")).toBeUndefined();
  expect(destinoInicialWeb("/painel/")).toBeUndefined();
});

it("preserva a volta ao kit que iniciou o login sem visitar a página padrão", () => {
  const esperado = { to: "/comunidade", search: { kit, kitTab: true }, replace: true };
  expect(destinoInicialWeb("/", () => kit)).toEqual(esperado);
  expect(destinoInicialWeb("/painel", () => kit)).toEqual(esperado);
});

it("permanece nas rotas explícitas mesmo havendo um retorno antigo", () => {
  const lerKit = () => { throw new Error("O retorno não pode ser consumido aqui"); };
  for (const rota of ["/meu-banco", "/banco-publico", "/comunidade", "/area-estudo", "/flashcards/abc", "/auth/callback", "/privacidade"])
    expect(destinoInicialWeb(rota, lerKit)).toBeUndefined();
});
