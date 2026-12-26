import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { MemberProfileAvatar } from "@/components/MemberProfile";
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
    expect(rpc).toHaveBeenCalledWith("caderno_profile_save_details", {
      p_user: owner,
      p_display_name: "Ana Silva",
      p_avatar_path: null,
      p_bio: "",
      p_is_public: false,
    }),
  );
});
it("does not render an arbitrary external avatar URL", () => {
  render(<ProfileAvatar name="Ana Silva" path="https://outside.test/avatar.svg" />);
  expect(screen.getByText("AS")).toBeVisible();
  expect(screen.queryByRole("img")).not.toBeInTheDocument();
});

it("shows the private lock without revealing even unexpectedly returned details", async () => {
 rpc.mockResolvedValueOnce({name:"Ana", avatar_path:null, is_public:false, bio:"Confidencial", stats:{questions:99,accuracy:95,flashcards:88},groups:[{id:"g2",name:"Grupo reservado",visibility:"private"}]});
 render(<MemberProfileAvatar group="g1" member="u1" name="Ana"/>);
 fireEvent.click(screen.getByRole("button",{name:"Ver perfil de Ana"}));
 expect(await screen.findByText("Perfil privado")).toBeVisible();
 expect(screen.queryByText("Confidencial")).not.toBeInTheDocument();
 expect(screen.queryByText("Grupo reservado")).not.toBeInTheDocument();
 expect(screen.queryByText("Questões")).not.toBeInTheDocument();
});
it("shows a public profile and opens its photo", async () => {
 rpc.mockResolvedValueOnce({name:"Bruna", avatar_path:"abc00000-0000-4000-8000-000000000001/abc00000-0000-4000-8000-000000000002.jpg",is_public:true,bio:"Medicina UFPE",stats:{questions:42,accuracy:80,flashcards:23},groups:[{id:"g2",name:"Grupo aberto",visibility:"public"}]});
 render(<MemberProfileAvatar group="g1" member="u2" name="Bruna"/>);
 fireEvent.click(screen.getByRole("button",{name:"Ver perfil de Bruna"}));
 expect(await screen.findByText("Medicina UFPE")).toBeVisible();
 expect(screen.getByText("80%")).toBeVisible();
 expect(screen.getByText("Grupo aberto")).toBeVisible();
 fireEvent.click(screen.getByRole("button",{name:"Ampliar foto"}));
 expect(await screen.findByAltText("Foto de Bruna")).toBeVisible();
});
