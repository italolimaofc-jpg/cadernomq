import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SummaryCoverShelf } from "../../src/components/SummaryCoverShelf";
import "../../src/styles.css";
const userId = "10000000-0000-0000-0000-000000000001";
const rows = [
  {
    id: "30000000-0000-0000-0000-000000000003",
    title: "Cardiologia: arritmias",
    area: "Cardiologia",
    subject: "Arritmias",
    user_id: userId,
  },
  {
    id: "40000000-0000-0000-0000-000000000004",
    title: "Arritmia e insuficiência cardíaca",
    area: "Cardiologia",
    subject: "Cardiologia",
    user_id: userId,
  },
  {
    id: "50000000-0000-0000-0000-000000000005",
    title: "Dermatologia e doenças infecciosas",
    area: "Dermatologia",
    subject: "Dermatologia",
    user_id: userId,
  },
];
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <main style={{ padding: 24, maxWidth: 1180, margin: "auto" }}>
      <h1 className="font-display text-3xl">Resumos</h1>
      <p className="text-muted-foreground mt-2 mb-7">Homologação isolada — sem acesso à produção</p>
      <SummaryCoverShelf rows={rows} userId={userId} onOpen={() => {}} />
    </main>
  </QueryClientProvider>,
);
