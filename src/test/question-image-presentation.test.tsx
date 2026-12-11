import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ImagePicker } from "@/components/ImagePicker";
import { uploadImage } from "@/lib/images";
import { parseQuestionImagePresentation } from "@/lib/question-image-presentation";

vi.mock("@/lib/images", () => ({ uploadImage: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
afterEach(cleanup);

it("preserva a legenda da imagem certa após remover uma miniatura", () => {
  function Harness() {
    const [images, setImages] = useState(["/a.jpg", "/b.jpg"]);
    const [captions, setCaptions] = useState(["A", "B"]);
    return <ImagePicker images={images} onChange={setImages} captions={captions} onCaptionsChange={setCaptions} />;
  }

  render(<Harness />);
  fireEvent.change(screen.getByRole("textbox", { name: "Legenda da imagem 2" }), { target: { value: "Corte lateral" } });
  fireEvent.click(screen.getByRole("button", { name: "Remover imagem 1" }));
  expect(screen.getByRole("textbox", { name: "Legenda da imagem 1" })).toHaveValue("Corte lateral");
  expect(screen.queryByRole("textbox", { name: "Legenda da imagem 2" })).not.toBeInTheDocument();
});

it("preserva índices vazios, remove NUL e aceita questões antigas", () => {
  expect(parseQuestionImagePresentation(undefined, 2)).toBeUndefined();
  expect(parseQuestionImagePresentation({}, 2)).toBeUndefined();
  expect(parseQuestionImagePresentation({ layout: "side-by-side", captions: ["", " Corte\u0000 lateral ", "Sobra"] }, 2))
    .toEqual({ layout: "side-by-side", captions: ["", "Corte lateral"] });
  expect(parseQuestionImagePresentation({ layout: "side-by-side", captions: ["Legenda"] }, 1))
    .toEqual({ layout: "stacked", captions: ["Legenda"] });
});

it("adiciona link HTTPS por botão ou Enter sem fazer upload", () => {
  const change = vi.fn();
  vi.mocked(uploadImage).mockClear();
  render(<ImagePicker images={["/anterior.jpg"]} onChange={change} />);
  const input = screen.getByRole("textbox", { name: "Link da imagem" });
  const button = screen.getByRole("button", { name: "Adicionar por link" });
  expect(button).toBeDisabled();
  fireEvent.change(input, { target: { value: " https://cdn.example.org/figura?id=2 " } });
  fireEvent.click(button);
  expect(change).toHaveBeenLastCalledWith(["/anterior.jpg", "https://cdn.example.org/figura?id=2"]);
  expect(input).toHaveValue("");
  fireEvent.change(input, { target: { value: "https://cdn.example.org/segunda.jpg" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(change).toHaveBeenLastCalledWith(["/anterior.jpg", "https://cdn.example.org/segunda.jpg"]);
  expect(uploadImage).not.toHaveBeenCalled();
});

it.each([
  "javascript:alert(1)",
  "http://images.example.org/a.png",
  "https://usuario:senha@images.example.org/a.png",
  "https://images.example.org/a.png?token=abc",
  "https://127.0.0.1/a.png",
])("recusa link inválido ou não público: %s", source => {
  const change = vi.fn();
  render(<ImagePicker images={[]} onChange={change} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Link da imagem" }), { target: { value: source } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar por link" }));
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Use um link HTTPS direto e público");
});

it("evita links repetidos e avisa quando a miniatura não carrega", () => {
  const source = "https://images.example.org/a.png";
  const change = vi.fn();
  render(<ImagePicker images={[source]} onChange={change} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Link da imagem" }), { target: { value: source } });
  fireEvent.click(screen.getByRole("button", { name: "Adicionar por link" }));
  expect(change).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Essa imagem já foi adicionada");
  const preview = screen.getByRole("img", { name: "Imagem 1" });
  expect(preview).toHaveAttribute("referrerpolicy", "no-referrer");
  fireEvent.error(preview);
  expect(screen.getByRole("status")).toHaveTextContent("A imagem 1 não carregou");
  expect(screen.getByRole("button", { name: "Remover imagem 1" })).toBeEnabled();
});

it("mantém o anexo de arquivo", async () => {
  vi.mocked(uploadImage).mockResolvedValue("https://images.example.org/anexo.jpg");
  const change = vi.fn();
  const { container } = render(<ImagePicker images={["/anterior.jpg"]} onChange={change} />);
  const file = new File(["fake"], "anexo.jpg", { type: "image/jpeg" });
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  await waitFor(() => expect(change).toHaveBeenCalledWith(["/anterior.jpg", "https://images.example.org/anexo.jpg"]));
  expect(vi.mocked(uploadImage).mock.lastCall?.[0]).toBe(file);
});
