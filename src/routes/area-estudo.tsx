import { createFileRoute, Outlet } from "@tanstack/react-router";
import { parseStudySearch } from "@/lib/study-navigation";

export const Route = createFileRoute("/area-estudo")({
  head: () => ({
    meta: [
      { title: "Área de Estudo — Caderno" },
      {
        name: "description",
        content: "Resumo, flashcards e questões de cada assunto em um só lugar.",
      },
      { property: "og:title", content: "Área de Estudo — Caderno" },
      {
        property: "og:description",
        content: "Resumo, flashcards e questões de cada assunto em um só lugar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: parseStudySearch,
  component: Outlet,
});
