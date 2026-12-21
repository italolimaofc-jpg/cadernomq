import { createFileRoute } from "@tanstack/react-router";
import { MeuBanco } from "./index";

export const Route = createFileRoute("/meu-banco")({
  head: () => ({ meta: [{ title: "Meu Banco — Caderno" }] }),
  component: MeuBanco,
});
