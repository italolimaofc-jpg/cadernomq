import { createFileRoute } from "@tanstack/react-router";
import { StudyCatalog } from "@/components/StudyCatalog";

export const Route = createFileRoute("/area-estudo/$area/")({
  component: Area,
});

function Area() {
  const { area } = Route.useParams();
  return <StudyCatalog areaSlug={area} />;
}
