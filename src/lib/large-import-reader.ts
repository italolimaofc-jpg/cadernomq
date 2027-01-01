
import type { LargeImportBatch } from "./anki-large";
export type LargeImportReader = {
  total: number;
  deck: string;
  fingerprint: string;
  next: () => Promise<IteratorResult<LargeImportBatch>>;
  close: () => void;
};

export async function openLargeImport(file:File,signal?:AbortSignal):Promise<LargeImportReader>{
  signal?.throwIfAborted();
  const worker=new Worker(new URL("./large-import-worker.ts",import.meta.url),{type:"module"});
  let pending:{id:number;resolve:(value:any)=>void;reject:(e:Error)=>void;timer:ReturnType<typeof setTimeout>}|undefined;
  let counter=0,closed=false;
  function close(error=new Error("Leitura interrompida.")){
    if(closed)return;
    closed=true;signal?.removeEventListener("abort",cancel);worker.terminate();
    if(pending){clearTimeout(pending.timer);pending.reject(error);pending=undefined;}
  }
  const cancel=()=>close(new Error("Leitura interrompida."));
  signal?.addEventListener("abort",cancel,{once:true});
  worker.onmessage=e=>{
    if(!pending||e.data?.id!==pending.id)return;
    const p=pending;pending=undefined;clearTimeout(p.timer);
    if(e.data.ok)p.resolve(e.data.value);
    else p.reject(new Error(e.data.message??"Falha na leitura."));
  };
  worker.onerror=()=>close(new Error("Falha na leitura em segundo plano."));
  worker.onmessageerror=()=>close(new Error("O navegador não recebeu o lote."));
  function request<T>(type:"open"|"next",file?:File):Promise<T>{
    if(closed||pending)return Promise.reject(new Error("Leitor indisponível."));
    return new Promise<T>((resolve,reject)=>{
      const id=++counter,timer=setTimeout(()=>close(new Error("A leitura deste lote demorou demais. Selecione o mesmo arquivo para retomar.")),180_000);
      pending={id,resolve,reject,timer};
      try{worker.postMessage({id,type,file});}catch(e){close(e instanceof Error?e:new Error("Falha ao iniciar a leitura."));}
    });
  }
  try{
    const info=await request<Pick<LargeImportReader,"total"|"deck"|"fingerprint">>("open",file);
    if(!Number.isSafeInteger(info.total)||info.total<1||!info.fingerprint)throw Error("Metadados inválidos.");
    return {...info,next:()=>request<IteratorResult<LargeImportBatch>>("next"),close:()=>close()};
  }catch(e){close();throw e;}
}
