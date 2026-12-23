import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ProfileEditor, ProfileAvatar } from "@/components/ProfileIdentity";
const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/study-groups", () => ({ groupRpc: rpc }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: {
      from: () => ({
        getPublicUrl: (p: string) => ({ data: { publicUrl: "https://example.test/" + p } }),
      }),
    },
  },
}));
it("displays initials and saves a new name only against the active profile", async () => {
  const c = new QueryClient();
  const owner = "abc00000-0000-4000-8000-000000000001";
  rpc.mockResolvedValue(undefined);
  render(
    <QueryClientProvider client={c}>
      <ProfileEditor owner={owner} identity={{ display_name: "Ana Maria", avatar_path: null }} />
    </QueryClientProvider>,
  );
  expect(screen.getByText("AM")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Editar perfil" }));
  fireEvent.change(screen.getByLabelText("Nome de exibição"), { target: { value: "Ana Silva" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("caderno_profile_save", {
      p_user: owner,
      p_display_name: "Ana Silva",
      p_avatar_path: null,
    }),
  );
});
it("does not render an arbitrary external avatar URL", () => {
  render(<ProfileAvatar name="Ana Silva" path="https://outside.test/avatar.svg" />);
  expect(screen.getByText("AS")).toBeVisible();
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
});
