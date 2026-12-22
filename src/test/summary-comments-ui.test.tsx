import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SummaryCommentComposer, SummaryCommentsPanel } from "@/components/SummaryComments";
import type { SummaryComment } from "@/lib/summary-comments";
vi.mock("@/components/QuestionToCard", () => ({ QuestionToCard: () => null }));
const anchor = {
  quote: "compare os lados",
  prefix: "",
  suffix: "",
  start_offset: 0,
};
const note: SummaryComment = {
  ...anchor,
  body: "Revisar",
  id: "id",
  user_id: "owner",
  summary_id: "summary",
  created_at: "2026-12-21T00:00:00Z",
  updated_at: "2026-12-21T00:00:00Z",
};
afterEach(cleanup);
it("retains the text after failed save and reuses the same id on retry", async () => {
  const create = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(note);
  const saved = vi.fn();
  render(
    <SummaryCommentComposer anchor={anchor} create={create} onClose={vi.fn()} onSaved={saved} />,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Sua anotação" }), {
    target: { value: "Revisar" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Salvar comentário" }));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Sua anotação" })).toHaveValue("Revisar");
  fireEvent.click(screen.getByRole("button", { name: "Salvar comentário" }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith("id"));
  expect(create.mock.calls[0]![2]).toBe(create.mock.calls[1]![2]);
});
it("shows lost anchors and confirms deletion without changing original content", async () => {
  const remove = vi.fn().mockResolvedValue(undefined);
  const jump = vi.fn();
  render(
    <SummaryCommentsPanel
      notes={[note]}
      active={null}
      resolved={[]}
      loading={false}
      failed={false}
      retry={vi.fn()}
      close={vi.fn()}
      jump={jump}
      edit={vi.fn()}
      remove={remove}
    />,
  );
  expect(screen.getByText(/Trecho não localizado/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Ir para trecho/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Excluir comentário" }));
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Excluir" }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith("id"));
});

it("creates a comment from the real reader selection and preserves the source HTML", async () => {
  const { SummaryReader } = await import("@/components/SummaryReader");
  const { act } = await import("@testing-library/react");
  const create = vi.fn().mockResolvedValue(note);
  const open = vi.fn();
  const originalGetRects = Object.getOwnPropertyDescriptor(Range.prototype, "getClientRects");
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    value: () => [{ left: 100, top: 100, bottom: 120, width: 120, height: 20 }],
  });
  try {
    const { container } = render(
      <SummaryReader
        content="<p>alfa <strong>compare os lados</strong> beta</p>"
        comments={{
          notes: [],
          create,
          open,
          onResolved: vi.fn(),
          jump: null,
          area: "Semiologia",
          subject: "Respiratório",
        }}
      />,
    );
    const prose = container.querySelector(".summary-prose")!;
    const html = prose.innerHTML;
    const word = prose.querySelector("strong")!.firstChild!;
    const range = document.createRange();
    range.setStart(word, 0);
    range.setEnd(word, 16);
    act(() => {
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    });
    fireEvent.click(screen.getByRole("button", { name: "Comentar" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Sua anotação" }), {
      target: { value: "Revisar" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar comentário" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("id"));
    expect(create.mock.calls[0]![0]).toMatchObject({
      quote: "compare os lados",
      start_offset: 5,
    });
    expect(prose.innerHTML).toBe(html);
  } finally {
    if (originalGetRects)
      Object.defineProperty(Range.prototype, "getClientRects", originalGetRects);
    else Reflect.deleteProperty(Range.prototype, "getClientRects");
    window.getSelection()?.removeAllRanges();
  }
});
