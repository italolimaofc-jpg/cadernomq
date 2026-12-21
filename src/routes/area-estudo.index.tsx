import { lazy, Suspense } from "react";
import { isNativeShell } from "@/lib/platform";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { StudyCatalog } from "@/components/StudyCatalog";
import { studySlug } from "@/lib/study-navigation";

export const Route = createFileRoute("/area-estudo/")({
  beforeLoad: ({ search: { area, subject, tab, bank, secao } }) => {
    if (secao === "arquivos" && !isNativeShell) return;
    if (area && subject) {
      throw redirect({
        to: "/area-estudo/$area/$assunto",
        params: { area: studySlug(area), assunto: studySlug(subject) },
        search: { tab, bank },
        replace: true,
      });
    }
    if (area) {
      throw redirect({
        to: "/area-estudo/$area",
        params: { area: studySlug(area) },
        replace: true,
      });
    }
  },
  component: StudyIndex,
});

const StudyPdfLibrary = lazy(() =>
  import("@/components/StudyPdfLibrary").then(({ StudyPdfLibrary }) => ({
    default: StudyPdfLibrary,
  })),
);

function StudyIndex() {
  const search = Route.useSearch();
  if (isNativeShell || search.secao !== "arquivos") return <StudyCatalog />;
  return (
    <>
      <nav aria-label="Localização" className="mx-auto mb-4 w-full max-w-5xl">
        <Link to="/area-estudo" search={{}} className="study-back-link">
          Voltar à Área de Estudo
        </Link>
      </nav>
      <Suspense
        fallback={
          <p role="status" className="mx-auto max-w-5xl text-sm text-muted-foreground">
            Carregando arquivos…
          </p>
        }
      >
        <StudyPdfLibrary />
      </Suspense>
    </>
  );
}
