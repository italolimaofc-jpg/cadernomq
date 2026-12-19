import { createFileRoute } from "@tanstack/react-router";
import { StudyCatalog } from "@/components/StudyCatalog";

export const Route = createFileRoute("/area-estudo/$area/$assunto")({
  component: Subject,
});

function Subject() {
  const { area, assunto } = Route.useParams();
  return <StudyCatalog areaSlug={area} subjectSlug={assunto} />;
}
