
import { parseLargeAnkiPackage, type LargeImportSource } from "./anki-large";
import { parseLargeFlashcardZip } from "./large-zip";

let source: LargeImportSource | undefined;
let busy=false;
self.addEventListener("message", async (event:MessageEvent<{id:number;type:"open"|"next";file?:File}>) => {
  const {id,type,file}=event.data;
  if(busy){self.postMessage({id,ok:false,message:"Aguarde o lote atual."});return;}
  busy=true;
  try {
    if(type==="open"){
      if(!file)throw Error("Selecione um arquivo.");
      source=/\.apkg$/i.test(file.name)?await parseLargeAnkiPackage(file):await parseLargeFlashcardZip(file);
      self.postMessage({id,ok:true,value:{total:source.total,deck:source.deck,fingerprint:source.fingerprint}});
    }else{
      if(!source)throw Error("Importação não iniciada.");
      const value=await source.batches.next();
      self.postMessage({id,ok:true,value});
    }
  }catch(error){
    self.postMessage({id,ok:false,message:error instanceof Error?error.message:"Erro ao ler o arquivo."});
  }finally{busy=false;}
});
