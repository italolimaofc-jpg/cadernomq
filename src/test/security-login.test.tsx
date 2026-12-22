import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AuthForm } from "@/components/AuthForm";

const signInWithPassword = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithPassword } } }));
vi.mock("@tanstack/react-router", () => ({ Link: () => null }));
vi.mock("@/integrations/lovable/index", () => ({ lovable: {} }));
vi.mock("@/lib/study-kits", () => ({ rememberKitAfterLogin: vi.fn() }));
vi.mock("@/lib/native-auth", () => ({ startNativeGoogle: vi.fn() }));

it("permite corrigir credenciais e entrar sem consultar papéis antes da sessão", async () => {
  signInWithPassword.mockResolvedValueOnce({ error: {} }).mockResolvedValueOnce({ error: null });
  render(<AuthForm />);
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "aluno@example.invalid" } });
  const password = screen.getByLabelText(/Senha/);
  fireEvent.change(password, { target: { value: "incorreta" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("E-mail ou senha incorretos");
  fireEvent.change(password, { target: { value: "corrigida" } });
  fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled());
  expect(signInWithPassword).toHaveBeenLastCalledWith({
    email: "aluno@example.invalid",
    password: "corrigida",
  });
  expect(screen.queryByRole("alert")).toBeNull();
});
