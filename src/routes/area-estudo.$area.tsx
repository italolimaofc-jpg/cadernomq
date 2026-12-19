import { createFileRoute, Outlet } from "@tanstack/react-router";

export const Route = createFileRoute("/area-estudo/$area")({
  component: Outlet,
});
