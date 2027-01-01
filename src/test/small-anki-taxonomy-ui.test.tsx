
// @vitest-environment jsdom
import { render,screen,fireEvent,waitFor } from "@testing-library/react";
import { expect,it,vi } from "vitest";
import { DeckImporter } from "@/components/DeckImporter";
const card={front:"Pergunta",back:"Resposta",area:"Geral",subject:"Geral",tags:["tag-original"],difficulty:null};
const source={deck:"Medicina::Pediatria::Asma",cards:[card],images:[],duplicates:0};
vi.mock("@/lib/anki-reader",()=>({readAnkiPackage:async()=>({decks:[source],skipped:0,reasons:{},total:1,duplicates:0})}));
vi.mock("@/lib/use-study-material-catalog",()=>({useStudyMaterialCatalog:()=>({facets:[{kind:"subject",parent:"Pediatria",value:"Asma na infância e adolescência"}],pending:false,partial:false,retry:()=>{},taxonomy:{manifestHash:"test",areas:[{id:"p",nome:"Pediatria"}],assuntos:[{id:"a",area_id:"p",nome:"Asma na infância e adolescência"}],aliases:[],facetas:[{area:"Pediatria",assunto:"Asma na infância e adolescência",canonico:true,quantidade:1}]}})}));
it("shows and imports a small Anki deck and its cards with the existing canonical topic",async()=>{
 const onCreate=vi.fn().mockResolvedValue("deck"),onImport=vi.fn().mockResolvedValue(undefined);
 const {container}=render(<DeckImporter decks={[]} onCreate={onCreate} onImport={onImport}/>);
 fireEvent.change(container.querySelector('input[accept=".apkg"]')!,{target:{files:[new File(["x"],"small.apkg")]}});
 await screen.findByText("Asma",{selector:"em"});
 expect(screen.getByRole("checkbox",{name:/Identificar áreas e assuntos/})).toBeChecked();
 expect(onCreate).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Confirmar importação"}));
 await waitFor(()=>expect(onImport).toHaveBeenCalledWith("deck",expect.objectContaining({cards:[{...card,area:"Pediatria",subject:"Asma na infância e adolescência"}]})));
 expect(onCreate).toHaveBeenCalledWith("Asma",{area:"Pediatria",subject:"Asma na infância e adolescência"},["Medicina","Pediatria","Asma"]);
 expect(source.cards[0]?.area).toBe("Geral");
});
