import { beforeEach, expect, it, vi } from "vitest";
import { findPublicImportIdentities, findPublicImportMatches } from "../lib/public-duplicate-review";
import { publicImportStatementKey } from "../lib/duplicates";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from } }));

const options = [{ letter: "A", text: "Sim" }, { letter: "B", text: "Não" }];
const version = (statement: string, answer = "A") => ({ statement, options, answer });
const newOne = version("Questão AÇÚCAR?");
beforeEach(() => { rpc.mockReset(); from.mockReset(); });

it("carrega só candidatos e busca detalhes apenas na prévia", async () => {
  const exact = { ...version(" questão açúcar? "), id: "01" };
  rpc.mockResolvedValue({ data: [exact, { ...exact, id: "02" }, { ...exact, id: "03", answer: "B" }], error: null });
  expect(await findPublicImportIdentities([newOne, newOne])).toEqual([exact]);
  expect(rpc).toHaveBeenCalledExactlyOnceWith("public_json_import_candidates_v1", {
    p_keys: [publicImportStatementKey(newOne.statement)],
  });
  expect(from).not.toHaveBeenCalled();
  const images = ["imagem.jpg"];
  const inQuery = vi.fn().mockResolvedValue({ data: [{ ...exact, explanation: "Completa", images }], error: null });
  from.mockReturnValue({ select: () => ({ in: inQuery }) });
  expect(await findPublicImportMatches([newOne])).toEqual([{ ...exact, explanation: "Completa", images }]);
  expect(inQuery).toHaveBeenCalledExactlyOnceWith("id", ["01"]);
});

it("busca além da primeira página de um prefixo e não omite prefixo vazio", async () => {
  const incoming = version("東京");
  const noise = Array.from({ length: 400 }, (_, i) => ({ ...version("大阪"), id: String(i).padStart(3, "0") }));
  const winningRow = { ...incoming, id: "400" };
  rpc.mockResolvedValueOnce({ data: noise, error: null }).mockResolvedValueOnce({ data: [winningRow], error: null });
  expect(await findPublicImportIdentities([incoming])).toEqual([winningRow]);
  expect(rpc).toHaveBeenNthCalledWith(1, "public_json_import_candidates_v1", { p_keys: [""] });
  expect(rpc).toHaveBeenNthCalledWith(2, "public_json_import_candidates_v1", { p_keys: [""], p_after: "399" });
});

it("preserva a varredura anterior antes da migração, sem mascarar outros erros", async () => {
  const saved = { ...newOne, id: "x" };
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  from.mockReturnValue({ select: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [saved], error: null }) }) }) });
  expect(await findPublicImportIdentities([newOne])).toEqual([saved]);
  rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
  await expect(findPublicImportIdentities([newOne])).rejects.toMatchObject({ code: "42501" });
  expect(from).toHaveBeenCalledTimes(1);
});

it("divide chaves de lote grande em chamadas limitadas", async () => {
  const incoming = Array.from({ length: 401 }, (_, i) => version("Questão " + i));
  rpc.mockResolvedValue({ data: [], error: null });
  expect(await findPublicImportIdentities(incoming)).toEqual([]);
  expect(rpc.mock.calls.map((call) => call[1].p_keys.length)).toEqual([400, 1]);
});

it("substitui 1.000 duplicadas em 10 chamadas e informa as confirmadas", async () => {
  const { replacePublicImportedMany } = await import("../lib/public-duplicate-review");
  const items = Array.from({length:1000}, (_,i) => ({saved:{...version("Questão "+i),id:String(i)},incoming:{...version("Questão "+i),subject:"Novo"}}));
  rpc.mockResolvedValue({data:[{updated:70,unchanged:30}],error:null});
  const progress=vi.fn();
  await replacePublicImportedMany(items,progress);
  expect(rpc).toHaveBeenCalledTimes(10);
  expect(rpc.mock.calls.every(call=>call[0]==="public_json_import_replace_batch_v1" && call[1].p_items.length===100)).toBe(true);
  expect(progress).toHaveBeenCalledTimes(10);
  expect(from).not.toHaveBeenCalled();
});
it("não repete um lote que falhou nem oculta a confirmação parcial",async()=>{
  const { replacePublicImportedMany } = await import("../lib/public-duplicate-review");
  const items=Array.from({length:101},(_,i)=>({saved:{...version("Questão "+i),id:String(i)},incoming:version("Questão "+i)}));
  rpc.mockResolvedValueOnce({data:[{updated:100,unchanged:0}],error:null}).mockResolvedValueOnce({data:null,error:{code:"40001",message:"Conflito"}});
  const progress=vi.fn();
  await expect(replacePublicImportedMany(items,progress)).rejects.toThrow("Conflito");
  expect(progress).toHaveBeenCalledExactlyOnceWith(100,0);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(from).not.toHaveBeenCalled();
});

