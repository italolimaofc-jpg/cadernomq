import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { MaterialVotes } from "@/components/MaterialVotes";
import { useCommunityVotes } from "@/lib/community-votes";

const { rpc, errorToast } = vi.hoisted(() => ({ rpc: vi.fn(), errorToast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...args: unknown[]) => {
      const result = Promise.resolve(rpc(...args));
      return Object.assign(result, { abortSignal: () => result });
    },
  },
}));
vi.mock("sonner", () => ({ toast: { error: errorToast } }));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("batches counts and selects, switches, and clears a vote without changing other materials", async () => {
  let selected = 0;
  rpc.mockImplementation((name, args) => {
    if (name === "community_material_vote_counts")
      return {
        data: [
          { material_id: "a", likes: 5, dislikes: 2, my_vote: 0 },
          { material_id: "b", likes: 7, dislikes: 0, my_vote: 0 },
        ],
        error: null,
      };
    selected = args.p_vote;
    return {
      data: {
        material_id: "a",
        likes: 5 + (selected === 1 ? 1 : 0),
        dislikes: 2 + (selected === -1 ? 1 : 0),
        my_vote: selected,
      },
      error: null,
    };
  });
  function List() {
    const votes = useCommunityVotes("me", "summary", ["b", "a", "a"]);
    return (
      <>
        <MaterialVotes id="a" title="Asma" votes={votes} />
        <MaterialVotes id="b" title="DPOC" votes={votes} />
      </>
    );
  }
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <List />
    </QueryClientProvider>,
  );
  const like = screen.getByRole("button", { name: "Curtir Asma" });
  const dislike = screen.getByRole("button", { name: "Não curtir Asma" });
  await waitFor(() => expect(like).not.toBeDisabled());
  expect(rpc).toHaveBeenCalledWith("community_material_vote_counts", {
    p_kind: "summary",
    p_ids: ["a", "b"],
  });
  expect(rpc.mock.calls.filter(([name]) => name === "community_material_vote_counts")).toHaveLength(
    1,
  );
  fireEvent.click(like);
  await waitFor(() => expect(like).toHaveAttribute("aria-pressed", "true"));
  expect(like).toHaveTextContent("6");
  fireEvent.click(dislike);
  await waitFor(() => expect(dislike).toHaveAttribute("aria-pressed", "true"));
  expect(like).toHaveAttribute("aria-pressed", "false");
  expect(dislike).toHaveTextContent("3");
  fireEvent.click(dislike);
  await waitFor(() => expect(dislike).toHaveAttribute("aria-pressed", "false"));
  expect(dislike).toHaveTextContent("2");
  expect(screen.getByRole("button", { name: "Curtir DPOC" })).toHaveTextContent("7");
  expect(
    rpc.mock.calls
      .filter(([name]) => name === "community_material_vote_set")
      .map(([, args]) => args.p_vote),
  ).toEqual([1, -1, 0]);
});
