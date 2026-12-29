// @vitest-environment jsdom
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SavedDuplicateReview } from "../components/SavedDuplicateReview";
import { JsonImporter } from "../components/JsonImporter";
vi.mock("@/lib/native-back", () => ({ registerNativeBack: () => () => {} }));
vi.mock("@/lib/store", () => ({ questionType: () => "fechada" }));
afterEach(cleanup);
const one = { id:"banco", statement:"Pergunta?", options:[{letter:"A",text:"Resposta"},{letter:"B",text:"Outra"}], answer:"A", explanation:"Comentário antigo" };
it("exclui só a versão não escolhida, após confirmação separada", async () => {
  const two = { ...one, id:"outra", explanation:"Comentário novo" };
  const load = async () => [one,two];
  const remove = vi.fn(async () => {});
  render(<SavedDuplicateReview input={[{keep:one.id,others:[two.id]}]} load={load} remove={remove} close={() => {}} />);
  const choice = await screen.findByRole("radio",{name:"Manter versão 2"});
  const confirm = screen.getByRole("button",{name:"Confirmar exclusão da outra versão"});
  expect((confirm as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(choice);
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(remove).toHaveBeenCalledExactlyOnceWith(one,two));
});
it("na importação, seleciona o JSON sem excluir o registro existente", async () => {
  const onImport = vi.fn(async () => {});
  const onReplace = vi.fn(async () => {});
  const {container} = render(<JsonImporter presentation="admin" publicTags existing={[one]} onImport={onImport} onReplace={onReplace} />);
  expect(screen.getByRole("button", { name: "Enviar JSON" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Baixar modelo .json" })).toBeInTheDocument();
  const file = {name:"questoes.json",text:async () => JSON.stringify([{enunciado:"Pergunta?",alternativas:["Resposta","Outra"],resposta:"A",explicacao:"Comentário novo"}])};
  fireEvent.change(container.querySelector('input[type="file"]')!,{target:{files:[file]}});
  fireEvent.click(await screen.findByRole("radio",{name:/manter a versão 1 do arquivo/i}));
  fireEvent.click(screen.getByRole("button",{name:"Confirmar escolha"}));
  expect(onReplace).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button",{name:"Confirmar importação"}));
  await waitFor(() => expect(onReplace).toHaveBeenCalledExactlyOnceWith(one,expect.objectContaining({explanation:"Comentário novo"})));
  expect(onImport).not.toHaveBeenCalled();
});

function uploadBatch(container: HTMLElement) {
  const row = (statement: string, explanation: string) => ({
    enunciado: statement, alternativas: ["Resposta", "Outra"], resposta: "A", explicacao: explanation,
  });
  const file = { name: "lote.json", text: async () => JSON.stringify([
    row("Pergunta?", "Arquivo 1 A"),
    row("Outra pergunta?", "Arquivo 1 B"),
    row("Pergunta?", "Arquivo 2 A"),
    row("Só no arquivo?", "Arquivo 1 C"),
    row("Só no arquivo?", "Arquivo 2 C"),
    row("Questão inédita?", "Inédita"),
  ]) };
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
}

it("seleciona a versão 2 onde ela existe, sem mudar os demais grupos nem salvar antes de confirmar", async () => {
  const second = { ...one, id: "banco2", statement: "Outra pergunta?" };
  const onImport = vi.fn(async () => {});
  const onReplace = vi.fn(async () => {});
  const { container } = render(<JsonImporter existing={[one, second]} onImport={onImport} onReplace={onReplace} />);
  uploadBatch(container);
  const select = await screen.findByRole("combobox", { name: "Versão para as repetidas" });
  fireEvent.change(select, { target: { value: "1" } });
  expect(screen.getByText(/Aplica a 2 de 3 grupos/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Aplicar às repetidas" }));
  expect(onImport).not.toHaveBeenCalled();
  expect(onReplace).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toContain("1 sem essa versão");
  fireEvent.click(screen.getByRole("button", { name: "Confirmar importação" }));
  await waitFor(() => expect(onReplace).toHaveBeenCalledExactlyOnceWith(one, expect.objectContaining({ explanation: "Arquivo 2 A" })));
  await waitFor(() => expect(onImport).toHaveBeenCalledExactlyOnceWith([
    expect.objectContaining({ explanation: "Arquivo 2 C" }),
    expect.objectContaining({ explanation: "Inédita" }),
  ], "lote.json"));
});

it("permite manter todas do banco e depois escolher uma exceção individual", async () => {
  const second = { ...one, id: "banco2", statement: "Outra pergunta?" };
  const onImport = vi.fn(async () => {});
  const onReplace = vi.fn(async () => {});
  const { container } = render(<JsonImporter existing={[one, second]} onImport={onImport} onReplace={onReplace} />);
  uploadBatch(container);
  fireEvent.change(await screen.findByRole("combobox"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Aplicar às repetidas" }));
  expect(screen.getByRole("status").textContent).toContain("aplicada a 3 grupos");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "-1" } });
  fireEvent.click(screen.getByRole("button", { name: "Aplicar às repetidas" }));
  fireEvent.click(screen.getByRole("button", { name: "Comparar repetidas" }));
  fireEvent.click(await screen.findByRole("radio", { name: /manter a versão 1 do arquivo/i }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar escolha" }));
  fireEvent.click(screen.getByRole("button", { name: "Pular comparação" }));
  fireEvent.click(screen.getByRole("button", { name: "Pular comparação" }));
  fireEvent.click(screen.getByRole("button", { name: "Pular comparação" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar importação" }));
  await waitFor(() => expect(onReplace).toHaveBeenCalledExactlyOnceWith(one, expect.objectContaining({ explanation: "Arquivo 1 A" })));
});

it("atualiza uma vez após substituições e inserção e não rebaixa a conferência para um snapshot antigo", async () => {
  const second = { ...one, id: "banco2", statement: "Outra pergunta?" };
  const loadExisting = vi.fn(async () => [one, second]);
  const recheckExisting = vi.fn(async () => [{
    ...one, id: "concorrente", statement: "Questão inédita?",
  }]);
  const onReplace = vi.fn(async () => {});
  const onImport = vi.fn(async () => {});
  const onWritesSettled = vi.fn(async () => {});
  const { container } = render(<JsonImporter loadExisting={loadExisting}
    recheckExisting={recheckExisting} onReplace={onReplace}
    onImport={onImport} onWritesSettled={onWritesSettled} />);
  uploadBatch(container);
  fireEvent.change(await screen.findByRole("combobox"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Aplicar às repetidas" }));
  expect(onWritesSettled).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar importação" }));
  await waitFor(() => expect(onWritesSettled).toHaveBeenCalledTimes(1));
  expect(loadExisting).toHaveBeenCalledTimes(1);
  expect(recheckExisting).toHaveBeenCalledTimes(1);
  expect(onReplace.mock.calls).toHaveLength(2);
  expect(onImport).toHaveBeenCalledExactlyOnceWith(
    [expect.objectContaining({ statement: "Só no arquivo?" })], "lote.json");
});

it("atualiza mesmo se uma gravação do lote falhar depois de outras já terem sido aplicadas", async () => {
  const second = { ...one, id: "banco2", statement: "Outra pergunta?" };
  const onReplace = vi.fn(async () => {})
    .mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("Falha parcial"));
  const onImport = vi.fn(async () => {});
  const onWritesSettled = vi.fn(async () => {});
  const { container } = render(<JsonImporter existing={[one, second]}
    onReplace={onReplace} onImport={onImport} onWritesSettled={onWritesSettled} />);
  uploadBatch(container);
  fireEvent.change(await screen.findByRole("combobox"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Aplicar às repetidas" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirmar importação" }));
  await waitFor(() => expect(onWritesSettled).toHaveBeenCalledTimes(1));
  expect(onImport).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("Atualizações confirmadas nesta tentativa: 1");
  expect(screen.getByRole("button", { name: "Confirmar importação" })).toBeTruthy();
});

it("usa a gravação em lote e mantém a seleção da prévia", async () => {
  const second = { ...one, id: "banco2", statement: "Outra pergunta?" };
  const onImport = vi.fn(async () => {});
  const onReplace = vi.fn(async () => {});
  const onReplaceMany=vi.fn(async (items: {saved: unknown;incoming: unknown}[], progress: (a:number,b:number)=>void)=>{ progress(items.length-1,1); });
  const loadSavedVersions=vi.fn(async (ids: string[]) => [one,second].filter(row=>ids.includes(row.id)));
  const onWritesSettled=vi.fn(async()=>{});
  const {container}=render(<JsonImporter existing={[one,second]} onReplace={onReplace} onReplaceMany={onReplaceMany} loadSavedVersions={loadSavedVersions} onImport={onImport} onWritesSettled={onWritesSettled}/>);
  uploadBatch(container);
  await screen.findByRole("dialog", {name:"Comparar questões repetidas"});
  fireEvent.click(screen.getByText("Opções em lote e histórico"));
  fireEvent.change(await screen.findByRole("combobox",{name:"Versão para as repetidas"}),{target:{value:"0"}});
  await waitFor(()=>expect(screen.getByRole("button",{name:"Aplicar às repetidas"})).toBeEnabled());
  fireEvent.click(screen.getByRole("button",{name:"Aplicar às repetidas"}));
  fireEvent.click(await screen.findByRole("button",{name:"Confirmar importação"}));
  await waitFor(()=>expect(onWritesSettled).toHaveBeenCalledTimes(1));
  expect(onReplace).not.toHaveBeenCalled();
  expect(onReplaceMany).toHaveBeenCalledWith([expect.objectContaining({saved:one}),expect.objectContaining({saved:second})],expect.any(Function));
  expect(loadSavedVersions).toHaveBeenCalledTimes(1);
  expect(onImport).toHaveBeenCalledTimes(1);
});


it("passes discursive images from JSON preview to existing-row replacement and fresh insertion", async () => {
  const saved = { id: "disc-id", statement: "Discursive existing?", options: [], answer: "", explanation: "Old text", images: [] };
  const onReplace = vi.fn(async () => {});
  const onReplaceMany = vi.fn(async (items: { saved: unknown; incoming: unknown }[], progress: (a: number,b: number) => void) => { progress(items.length,0); });
  const onImport = vi.fn(async () => {});
  const { container } = render(<JsonImporter publicTags existing={[saved]} onReplace={onReplace} onReplaceMany={onReplaceMany} onImport={onImport} />);
  const images = ["data:image/png;base64,AA", "https://example.com/figure.jpg"];
  const file = { name: "discursivas.json", text: async () => JSON.stringify([
    { tipo: "discursiva", enunciado: saved.statement, resposta_modelo: "Updated model", imagens: images },
    { tipo: "discursiva", enunciado: "Discursive new?", resposta_modelo: "New model", imagens: images },
  ]) };
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  fireEvent.click(await screen.findByRole("radio", { name: /manter a vers.o 1 do arquivo/i }));
  fireEvent.click(screen.getByRole("button", { name: /confirmar escolha/i }));
  fireEvent.click(await screen.findByRole("button", { name: /confirmar importa..o/i }));
  await waitFor(() => expect(onReplaceMany).toHaveBeenCalledWith([
    { saved, incoming: expect.objectContaining({ options: [], answer: null, explanation: "Updated model", images }) },
  ], expect.any(Function)));
  expect(onImport).toHaveBeenCalledWith([expect.objectContaining({ options: [], answer: null, explanation: "New model", images })], "discursivas.json");
  expect(onReplace).not.toHaveBeenCalled();
});
it("exige decisão explícita para rótulos pendentes sem alterar o registro enviado", async () => {
  const id = (n: number) => "12345678-1234-1234-1234-" + String(n).padStart(12, "0");
  const fixture = {
    version:2, manifestHash:"a".repeat(64), revision:10957,
    areas:[{id:id(1),nome:"Pediatria",slug:"pediatria",grupo_navegacao:"Clínica"}],
    assuntos:[{id:id(2),area_id:id(1),nome:"Asma na infância",slug:"asma-infancia"}],
    aliases:[{area_anterior:"Pediatria",assunto_anterior:"Asma",assunto_id:id(2)}],
    legados:[{id:id(3),area:"Pediatria",assunto:"Asma",slug_area:"pediatria",slug_assunto:"asma"}],
    destinos:[{legado_id:id(3),assunto_id:id(2)}],
    facetas:[{area:"Pediatria",assunto:"Asma na infância",quantidade:1,canonico:true}],
  };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(fixture)));
  try {
    const onImport = vi.fn(async () => {});
    const {container} = render(<JsonImporter publicTags onImport={onImport} />);
    const row = {area:"Pediatria",assunto:"Asma",enunciado:"Qual o tratamento?",alternativas:["A","B"],resposta:"B"};
    const file = {name:"pendente.json",text:async () => JSON.stringify([row])};
    fireEvent.change(container.querySelector('input[type="file"]')!,{target:{files:[file]}});
    expect(await screen.findByText(/1 classificação\(ões\) pendente/)).toBeInTheDocument();
    const confirm = screen.getByRole("button",{name:"Confirmar importação"});
    expect(confirm).toBeDisabled();
    expect(onImport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("checkbox",{name:/Preservar os rótulos originais/}));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() => expect(onImport).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({area:"Pediatria",subject:"Asma",statement:row.enunciado,answer:"B"}),
    ],"pendente.json"));
  } finally { vi.unstubAllGlobals(); }
});
