
// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import { afterEach,beforeEach,expect,it,vi } from "vitest";
import {LargeDeckImporter} from "@/components/LargeDeckImporter";
import {DeckImporter} from "@/components/DeckImporter";
import {readImportJob} from "@/lib/large-flashcard-import";
import type {LargeImportBatch} from "@/lib/anki-large";

const M=vi.hoisted(()=>({open:vi.fn(),persist:vi.fn(),refresh:vi.fn()}));
vi.mock("@/lib/store",()=>({useSession:()=>({session:{user:{id:"owner-a"}}})}));
vi.mock("@/lib/flashcards",()=>({refreshFlashcards:M.refresh}));
vi.mock("@/lib/large-import-reader",()=>({openLargeImport:M.open}));
vi.mock("@/lib/large-flashcard-import",async original=>({...await original<object>(),persistLargeDeckBatch:M.persist}));
vi.mock("@/lib/use-study-material-catalog",()=>({useStudyMaterialCatalog:()=>({facets:[],pending:false,partial:false,retry:()=>{},taxonomy:{manifestHash:"test-taxonomy",areas:[],assuntos:[],aliases:[],facetas:[]}})}));

const file=new File(["x"],"large.apkg");
const deck={id:"existing",name:"A",description:null,area:"Geral",subject:"Geral",created_at:"2027-01-01"};
const card={front:"Pergunta",back:"Resposta",area:"Geral",subject:"Geral",tags:[],difficulty:null};
function batch(processed:number):LargeImportBatch{return {processed,skipped:0,reasons:{},deck:{deck:"Med",cards:[{...card,front:"Pergunta "+processed}],images:[],duplicates:0}};}
function reader(){
  let index=0;
  const list=[batch(1),batch(2)];
  return {total:2,deck:"Med",fingerprint:"signature",next:vi.fn(async()=>index<list.length?{done:false,value:list[index++]}:{done:true}),close:vi.fn()};
}
function mount(){
  return render(<QueryClientProvider client={new QueryClient()}>
    <LargeDeckImporter file={file} decks={[deck]} defaultDeckId="existing" onClose={()=>{}}/>
  </QueryClientProvider>);
}
async function accept(){fireEvent.click(await screen.findByRole("checkbox",{name:/Importar os cartões compatíveis/}));}
beforeEach(()=>{localStorage.clear();M.open.mockReset().mockImplementation(async()=>reader());M.persist.mockReset().mockResolvedValue(1);M.refresh.mockReset().mockResolvedValue(undefined);});
afterEach(cleanup);

it("does not write before consent; confirms and checkpoints each batch",async()=>{
  mount();const confirm=await screen.findByRole("button",{name:"Confirmar importação em lotes"});
  expect(confirm).toBeDisabled();expect(M.persist).not.toHaveBeenCalled();
  await accept();fireEvent.click(confirm);
  await screen.findByText(/Importação concluída/);
  expect(M.persist).toHaveBeenCalledTimes(2);
  expect(readImportJob("owner-a","signature")).toMatchObject({processed:2,confirmed:2,finished:true,classification:{mode:"auto"},classificationCounts:{subject:0,area:0,unlinked:2}});
});

it("keeps the pending batch on error, retries without advancing checkpoint",async()=>{
  M.persist.mockRejectedValueOnce(Error("Falha no envio"));
  mount();const confirm=await screen.findByRole("button",{name:"Confirmar importação em lotes"});
  await accept();fireEvent.click(confirm);await screen.findByRole("alert");
  expect(readImportJob("owner-a","signature")?.processed).toBe(0);
  fireEvent.click(screen.getByRole("button",{name:"Retomar importação"}));
  await screen.findByText(/Importação concluída/);
  expect(M.persist).toHaveBeenCalledTimes(3);
  expect(M.persist.mock.calls[0]?.[1]).toEqual(M.persist.mock.calls[1]?.[1]);
  expect(readImportJob("owner-a","signature")).toMatchObject({processed:2,finished:true});
});

it("pauses after confirmed batch, then reopens the same file and skips earlier batch",async()=>{
  let release!: (n:number)=>void;
  M.persist.mockImplementationOnce(()=>new Promise<number>(resolve=>{release=resolve;}));
  const view=mount();await accept();fireEvent.click(screen.getByRole("button",{name:"Confirmar importação em lotes"}));
  await waitFor(()=>expect(M.persist).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole("button",{name:"Pausar"}));release(1);
  await waitFor(()=>expect(screen.getByRole("button",{name:"Retomar importação"})).toBeEnabled());
  expect(readImportJob("owner-a","signature")).toMatchObject({processed:1,confirmed:1,finished:false});
  view.unmount();M.persist.mockClear();
  mount();await accept();fireEvent.click(screen.getByRole("button",{name:"Retomar importação"}));
  await screen.findByText(/Importação concluída/);
  expect(M.persist).toHaveBeenCalledTimes(1);
  expect(M.persist.mock.calls[0]?.[1].cards[0].front).toBe("Pergunta 2");
  expect(readImportJob("owner-a","signature")).toMatchObject({processed:2,confirmed:2,finished:true});
});

it("routes a large selected APKG to the bounded reader without invoking the small importer",async()=>{
  const big=new File(["x"],"Grande.apkg");Object.defineProperty(big,"size",{value:2754633902});
  const {container}=render(<QueryClientProvider client={new QueryClient()}><DeckImporter decks={[]} onCreate={vi.fn()} onImport={vi.fn()}/></QueryClientProvider>);
  fireEvent.change(container.querySelector('input[accept=".apkg"]')!,{target:{files:[big]}});
  await screen.findByRole("region",{name:"Importação de arquivo grande"});
  await waitFor(()=>expect(M.open).toHaveBeenCalledWith(big,expect.any(AbortSignal)));
  expect(M.persist).not.toHaveBeenCalled();
});
it("prefetches only one batch during save and retains it on same-screen pause",async()=>{
  const r=reader();M.open.mockResolvedValue(r);
  let release!: (n:number)=>void;
  M.persist.mockImplementationOnce(()=>new Promise<number>(resolve=>{release=resolve;}));
  mount();await accept();fireEvent.click(screen.getByRole("button",{name:"Confirmar importação em lotes"}));
  await waitFor(()=>expect(M.persist).toHaveBeenCalledTimes(1));
  expect(r.next).toHaveBeenCalledTimes(2);
  expect(readImportJob("owner-a","signature")?.processed).toBe(0);
  fireEvent.click(screen.getByRole("button",{name:"Pausar"}));release(1);
  await waitFor(()=>expect(screen.getByRole("button",{name:"Retomar importação"})).toBeEnabled());
  expect(r.next).toHaveBeenCalledTimes(2);expect(readImportJob("owner-a","signature")?.processed).toBe(1);
  fireEvent.click(screen.getByRole("button",{name:"Retomar importação"}));
  await screen.findByText(/Importação concluída/);
  expect(r.next).toHaveBeenCalledTimes(3);
  expect(M.persist.mock.calls[1]?.[1].cards[0].front).toBe("Pergunta 2");
});
