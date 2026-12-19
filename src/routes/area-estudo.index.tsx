import { createFileRoute, redirect } from "@tanstack/react-router";
import { StudyCatalog } from "@/components/StudyCatalog";
import { studySlug } from "@/lib/study-navigation";

export const Route = createFileRoute("/area-estudo/")({
  beforeLoad: ({ search: { area, subject, tab, bank } }) => {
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
  component: StudyCatalog,
});
