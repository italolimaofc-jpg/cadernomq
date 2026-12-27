import { expect,it,vi } from "vitest";
import { writeAllReservedQuestions,type QuestaoIA } from "@/lib/ai-collaboration";
const question=(index:number,images=0):QuestaoIA=>({
 id:"11111111-1111-4111-8111-"+index.toString().padStart(12,"0"),area:"Pediatria",assunto:"Asma",
 enunciado:"teste",alternativas:[],resposta:null,explicacao:null,attention_required:false,instituicao:null,
 ano:null,tipo:"discursiva",modalidade:null,especialidade_prova:null,imagens_count:images,
});
const store=()=>{
 const parts:string[]=[];
 return {parts,sink:{write:vi.fn(async (part:string)=>{parts.push(part);}),close:vi.fn(async()=>{}),abort:vi.fn(async()=>{parts.length=0;})}};
};
it("percorre mais de cinquenta perguntas, inclui imagens, preserva ordem e só fecha o JSON completo",async()=>{
 const {parts,sink}=store();
 const pageOne=Array.from({length:50},(_,i)=>question(i+1));
 const middle=pageOne[49]!.id;
 const last=question(51,1);
 const page=vi.fn(async(after:string|null)=>after===null?{questions:pageOne,next_cursor:middle}:{questions:[last],next_cursor:null});
 const image=vi.fn(async()=>({imagem:"data:image/png;base64,AAAA",indice:1}));
 const signal=new AbortController().signal;
 const count=await writeAllReservedQuestions({page,image},sink,signal,()=>{});
 expect(count).toBe(51);
 expect(page.mock.calls.map(args=>args[0])).toEqual([null,middle]);
 expect(image).toHaveBeenCalledWith(last.id,1,signal);
 expect(sink.close).toHaveBeenCalledOnce();
 expect(JSON.parse(parts.join(""))).toEqual([...pageOne,{...last,imagens:["data:image/png;base64,AAAA"]}]);
});
it("aborta a saída incompleta se o token deixar de valer no meio",async()=>{
 const {parts,sink}=store();
 const first=question(1);
 const page=async(after:string|null)=>{
   if(after!==null)throw new Error("Acesso expirado");
   return {questions:[first],next_cursor:first.id};
 };
 await expect(writeAllReservedQuestions({page,image:vi.fn()},sink,new AbortController().signal,()=>{})).rejects.toThrow("Acesso expirado");
 expect(sink.close).not.toHaveBeenCalled();
 expect(sink.abort).toHaveBeenCalledOnce();
 expect(parts).toEqual([]);
});
