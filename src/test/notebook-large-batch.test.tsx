import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useNotebookActions } from "@/lib/notebooks";

const upsert = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: (table: string) => {
    expect(table).toBe("question_notebook_items");
    return { upsert };
  } },
}));

function setup() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => useNotebookActions("owner"), { wrapper }).result.current;
}

describe("salvamento de seleções grandes", () => {
  const ids = Array.from({ length: 1125 }, (_, index) => `q-${index}`);
  beforeEach(() => { upsert.mockReset().mockResolvedValue({ error: null }); });

  it("envia todos os vínculos sem duplicar e sem escrever no banco público", async () => {
    const actions = setup();
    await actions.saveQuestions("notebook", "public", [...ids, ids[0]!]);
    expect(upsert.mock.calls.map(([rows]) => rows.length)).toEqual([500, 500, 125]);
    expect(upsert.mock.calls.flatMap(([rows]) => rows.map((row: { public_question_id: string }) => row.public_question_id))).toEqual(ids);
    expect(upsert.mock.calls[0]?.[1]).toEqual({ onConflict: "notebook_id,public_question_id", ignoreDuplicates: true });
    expect(upsert.mock.calls[0]?.[0][0]).toEqual({ notebook_id: "notebook", user_id: "owner", public_question_id: "q-0" });
  });

  it("avisa quando salvou parte da seleção e permite repetir sem duplicar", async () => {
    const actions = setup();
    upsert.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { code: "500" } });
    await expect(actions.saveQuestions("notebook", "public", ids)).rejects.toThrow("Parte da seleção foi salva");
    expect(upsert).toHaveBeenCalledTimes(2);
    await expect(actions.saveQuestions("notebook", "public", ids)).resolves.toBeUndefined();
    expect(upsert).toHaveBeenCalledTimes(5);
  });
});
