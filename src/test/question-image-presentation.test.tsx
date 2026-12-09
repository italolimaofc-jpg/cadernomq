import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ImagePicker } from "@/components/ImagePicker";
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
