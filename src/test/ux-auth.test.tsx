import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { AuthForm } from "@/components/AuthForm";
import { RecoveryForm } from "@/components/RecoveryForm";
const auth = vi.hoisted(() => ({ resetPasswordForEmail: vi.fn(), updateUser: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth } }));
vi.mock("@/integrations/lovable/index", () => ({ lovable: {} }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="/privacidade">{children}</a>,
}));
beforeEach(() => {
  vi.stubEnv("VITE_CADERNO_LOCAL", "0");
  auth.resetPasswordForEmail.mockReset();
  auth.updateUser.mockReset();
});
afterEach(() => vi.unstubAllEnvs());
it("mantém cadastro e recuperação desativados no servidor sem serviço de e-mail", () => {
  vi.stubEnv("VITE_CADERNO_LOCAL", "1");
  render(<AuthForm />);
  expect(screen.getByRole("button", { name: "Esqueci minha senha" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Não tem conta? Criar conta" })).toBeDisabled();
  expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
});
it("solicita link para a origem atual sem revelar cadastro e permite reenviar no modo com e-mail", async () => {
  auth.resetPasswordForEmail
    .mockResolvedValueOnce({ error: { status: 400 } })
    .mockResolvedValueOnce({ error: null });
  render(<AuthForm />);
  fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: "aluno@example.invalid" } });
  fireEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
  expect(screen.getByLabelText(/Senha.*mín/)).toHaveAttribute("type", "text");
  fireEvent.click(screen.getByText("Esqueci minha senha"));
  expect(await screen.findByRole("status")).toHaveTextContent(/Se houver/);
  expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("aluno@example.invalid", {
    redirectTo: location.origin + "/",
  });
  fireEvent.click(screen.getByText("Reenviar link"));
  expect(await screen.findByRole("status")).toHaveTextContent(/Se houver/);
  expect(auth.resetPasswordForEmail).toHaveBeenCalledTimes(2);
});
it("só solicita atualização após envio explícito e trata falha", async () => {
  auth.updateUser.mockResolvedValue({ error: { status: 422 } });
  render(<RecoveryForm />);
  expect(auth.updateUser).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Nova senha"), { target: { value: crypto.randomUUID() } });
  fireEvent.click(screen.getByText("Salvar nova senha"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível");
  expect(auth.updateUser).toHaveBeenCalledOnce();
});
