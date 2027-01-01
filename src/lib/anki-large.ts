
import initSqlJs, { type Database } from "sql.js";
import wasm from "sql.js/dist/sql-wasm.wasm?url";
import {
  inflateZstd, protobuf, protoString, rows, str, num, blob, modelsFromDb,
  render, splitHtml, dataUrl, Skip, type Model,
} from "./anki-package";
import { openLargeZip } from "./large-zip";
import { parseDeckData, type CardDraft, type ParsedDeck } from "./flashcard-json";
import { validateDecode } from "./flashcard-zip";

const MiB = 1024 * 1024;
export const LARGE_ANKI_DB_LIMIT = 256 * MiB;
const MAX_CARDS = 250_000;
const MAX_MAP = 16 * MiB;
const RAW_BATCH = 12 * MiB;
const CARD_RAW = 20 * MiB;
const IMAGE_MAX = 10 * MiB;
const MAX_BATCH = 100;
const MEDIA_REUSE_BYTES = 8 * MiB; // conservative two bytes per base64 code unit
const MEDIA_REUSE_ITEMS = 256;
const utf8 = new TextDecoder("utf-8", { fatal: true });

export type LargeImportBatch = {
  deck: ParsedDeck;
  processed: number;
  skipped: number;
  reasons: Record<string, number>;
};
export type LargeImportSource = {
  total: number;
  deck: string;
  fingerprint: string;
  batches: AsyncGenerator<LargeImportBatch>;
};

function prepareDb(db: Database) {
  db.run("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;");
  const schema = rows(db, "SELECT name,type,sql FROM sqlite_schema WHERE name IN ('cards','notes','col','decks','fields','notetypes','templates')");
  for (const [name, type, sql] of schema) {
    if (type !== "table" || !/^CREATE\s+TABLE\b/i.test(str(sql)))
      throw Error("Tabela Anki não suportada: " + name);
  }
  const changes = schema.flatMap(([name, type, sql]) => {
    if (type !== "table" || typeof name !== "string" || typeof sql !== "string" ||
        !["fields", "templates", "decks", "notetypes"].includes(name)) return [];
    const adapted = sql.replace(/(\bname\s+text\s+NOT\s+NULL\s+COLLATE\s+)unicase\b/i, "$1BINARY");
    return adapted === sql ? [] : [{name, sql, adapted}];
  });
  if (changes.length) {
    db.run("PRAGMA query_only=OFF; PRAGMA writable_schema=ON;");
    try {
      for (const {name,sql,adapted} of changes)
        db.run("UPDATE sqlite_schema SET sql=? WHERE type='table' AND name=? AND sql=?", [adapted,name,sql]);
    } finally {
      db.run("PRAGMA writable_schema=RESET; PRAGMA query_only=ON;");
    }
  }
}

async function checkImage(bytes: Uint8Array, url: string, name: string) {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    try {
      if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 25_000_000)
        throw Error("Dimensões inválidas");
    } finally { bitmap.close(); }
  } else if (typeof Image !== "undefined") await validateDecode(url, name);
  else throw Error("O navegador não permite validar imagens.");
}

/** Read archive entries individually and keep at most one bounded batch of rendered cards. */
export async function parseLargeAnkiPackage(
  file: Pick<File, "name" | "size" | "slice">,
  loadSql = () => initSqlJs({ locateFile: () => wasm }),
  decode = checkImage,
): Promise<LargeImportSource> {
  if (!/\.apkg$/i.test(file.name)) throw Error("Escolha um APKG.");
  const zip = await openLargeZip(file);
  for (const entry of zip.entries.values()) {
    if (entry.dir || !/^(?:collection\.anki2|collection\.anki21|collection\.anki21b|meta|media|\d+)$/.test(entry.name))
      throw Error("O pacote contém caminhos ou arquivos inesperados.");
  }
  const latest = zip.entries.has("collection.anki21b");
  const dbName = latest ? "collection.anki21b" : zip.entries.has("collection.anki21") ? "collection.anki21" : "collection.anki2";
  if (!zip.entries.has(dbName)) throw Error("Coleção Anki ausente.");
  if (zip.entries.has("meta")) {
    const version = protobuf(await zip.read("meta",1024)).get(1)?.[0];
    if (version !== (latest ? 3 : dbName === "collection.anki21" ? 2 : 1)) throw Error("Versão Anki não suportada.");
  } else if (latest) throw Error("Metadados da coleção moderna ausentes.");

  let dbBytes = await zip.read(dbName,LARGE_ANKI_DB_LIMIT);
  if (latest) dbBytes = inflateZstd(dbBytes,LARGE_ANKI_DB_LIMIT) as Uint8Array<ArrayBuffer>;
  if (new TextDecoder().decode(dbBytes.subarray(0,16)) !== "SQLite format 3\0") throw Error("Banco Anki inválido.");
  const SQL = await loadSql();
  const db = new SQL.Database(dbBytes);
  dbBytes = new Uint8Array(0);
  try {
    prepareDb(db);
    const models = new Map<number,Model>(), names = new Map<number,string>();
    modelsFromDb(db,models,names);
    const total = num(rows(db,"SELECT count(*) FROM cards")[0]?.[0]);
    if (total < 1 || total > MAX_CARDS) throw Error("O APKG precisa conter entre 1 e 250.000 cartões.");
    const media = new Map<string,{key:string;size:number}>();
    if (zip.entries.has("media")) {
      const raw = await zip.read("media",MAX_MAP);
      const add = (name:string,key:string,size?:number) => {
        const n = name.normalize("NFC"), e = zip.entries.get(key);
        if (!name || /[/\\:\x00-\x1f]/.test(name) || media.has(n) || !/^\d+$/.test(key))
          throw Error("Mapa de mídia Anki inválido.");
        media.set(n,{key,size:size ?? e?.size ?? 0});
      };
      if (latest) {
        const p = protobuf(inflateZstd(raw,MAX_MAP));
        for (const [i,v] of (p.get(1) ?? []).entries()) {
          const item=protobuf(blob(v));
          add(protoString(item,1),String(i),num(item.get(2)?.[0] ?? 0));
        }
      } else for (const [key,value] of Object.entries(JSON.parse(utf8.decode(raw)))) add(str(value),key);
    }

    async function* batches(): AsyncGenerator<LargeImportBatch> {
      // Order just the compact card metadata, then retrieve one note by its primary key.
      // This avoids copying all 100+ MB of note fields into a JS array/sort.
      const cards = db.prepare("SELECT id,nid,CASE WHEN odid>0 THEN odid ELSE did END,ord FROM cards ORDER BY CASE WHEN odid>0 THEN odid ELSE did END,id");
      const note = db.prepare("SELECT mid,tags,flds FROM notes WHERE id=?");
      let processed=0, skipped=0, lastEmitted=0, deckName="", bytes=0, refs=0, textBytes=0;
      const reasons: Record<string,number> = Object.create(null);
      let drafts:CardDraft[]=[];
      let cache=new Map<string,string>();
      // Scope to this archive only. Keep a small LRU beyond flush(), without changing
      // batch costs, ordering, checkpoint boundaries, or CRC/decoder validation.
      const reuse=new Map<string,string>();
      let reuseBytes=0;
      function remember(name:string,url:string){
        const cost=url.length*2;
        if(cost>MEDIA_REUSE_BYTES)return;
        while(reuse.size && (reuseBytes+cost>MEDIA_REUSE_BYTES || reuse.size>=MEDIA_REUSE_ITEMS)){
          const oldest=reuse.keys().next().value!;
          reuseBytes-=reuse.get(oldest)!.length*2;reuse.delete(oldest);
        }
        reuse.set(name,url);reuseBytes+=cost;
      }
      const flush=():LargeImportBatch => {
        const unique = new Map<string,CardDraft>();
        const norm=(t:string)=>t.toLowerCase().replace(/\s+/g," ").trim();
        for(const d of drafts){
          const key=JSON.stringify([norm(d.front),norm(d.back),d.front_images??[],d.back_images??[]]);
          const prior=unique.get(key);
          if(prior)prior.tags=[...new Set([...prior.tags,...d.tags])];else unique.set(key,d);
        }
        const deck:ParsedDeck = drafts.length
          ? parseDeckData({deck:deckName,cards:[...unique.values()]})
          : {deck:deckName||file.name,cards:[],images:[],duplicates:0};
        deck.duplicates += drafts.length-unique.size;
        const result={deck,processed,skipped,reasons:{...reasons}};
        drafts=[];cache=new Map();bytes=refs=textBytes=0;lastEmitted=processed;
        return result;
      };
      async function image(name:string) {
        const cached=cache.get(name);if(cached)return cached;
        const recent=reuse.get(name);
        if(recent){reuse.delete(name);reuse.set(name,recent);cache.set(name,recent);return recent;}
        const m=media.get(name);
        if(!m||!zip.entries.has(m.key))throw new Skip("Imagem ausente");
        if(m.size>IMAGE_MAX)throw new Skip("Imagem acima de 10 MB");
        let data=await zip.read(m.key,IMAGE_MAX);
        if(latest)data=inflateZstd(data,IMAGE_MAX) as Uint8Array<ArrayBuffer>;
        if(data.length!==m.size)throw new Skip("Imagem corrompida");
        const url=dataUrl(data,name);
        try { await decode(data,url,name); } catch { throw new Skip("Imagem inválida"); }
        cache.set(name,url);remember(name,url);
        return url;
      }

      try {
        while(cards.step()) {
          const [,nid,did,ord] = cards.get();
          const currentName=names.get(num(did)) ?? "";
          if(currentName!==deckName && processed>lastEmitted)yield flush();
          deckName=currentName;
          let draft:CardDraft | undefined;
          let cost=0, count=0, text=0;
          try {
            note.bind([num(nid)]);
            if(!note.step())throw new Skip("Nota ausente");
            const [mid,tags,flds]=note.get();
            note.reset();
            const model=models.get(num(mid));
            if(!model)throw new Skip("Tipo de nota não suportado");
            const tmpl=model.templates.get(model.cloze?0:num(ord));
            if(!tmpl)throw new Skip("Modelo de cartão ausente");
            if(!currentName)throw new Skip("Baralho ausente");
            const fields=str(flds).split("\x1f");
            const values=new Map(model.fields.map((name,i)=>[name,fields[i]??""]));
            values.set("Tags",str(tags).trim());
            values.set("Deck",currentName);
            values.set("Subdeck",currentName.split("::").at(-1)!);
            const front=splitHtml(render(tmpl.q,values,num(ord),false));
            const back=splitHtml(render(tmpl.a,values,num(ord),true));
            const imgs=[...front.imgs,...back.imgs];
            if((!front.text&&!front.imgs.length)||(!back.text&&!back.imgs.length))throw new Skip("Frente ou verso vazio");
            count=imgs.length;
            for(const name of imgs){
              const m=media.get(name);
              if(!m||!zip.entries.has(m.key))throw new Skip("Imagem ausente");
              if(m.size>IMAGE_MAX)throw new Skip("Imagem acima de 10 MB");
              if(!/\.(?:png|jpe?g|webp)$/i.test(name))throw new Skip("Formato de imagem não suportado");
              cost+=m.size;
            }
            if(cost>CARD_RAW)throw new Skip("Imagens de um cartão acima de 20 MB");
            text=front.text.length+back.text.length;
            if(drafts.length && (drafts.length>=MAX_BATCH || bytes+cost>RAW_BATCH || refs+count>280 || textBytes+text>MiB))yield flush();
            const a:string[]=[], b:string[]=[];
            for(const name of front.imgs)a.push(await image(name));
            for(const name of back.imgs)b.push(await image(name));
            draft={front:front.text,back:back.text,front_images:a,back_images:b,area:"Geral",subject:"Geral",tags:str(tags).trim().split(/\s+/).filter(Boolean),difficulty:null};
          } catch(error) {
            note.reset();
            if(!(error instanceof Skip))throw error;
            skipped++;reasons[error.message]=(reasons[error.message]??0)+1;
            // Unreferenced (partially decoded) data from invalid cards must not grow the batch cache.
            cache.clear();
          }
          if(draft){drafts.push(draft);bytes+=cost;refs+=count;textBytes+=text;}
          processed++;
          if(drafts.length>=MAX_BATCH || bytes>=RAW_BATCH || refs>=280 || processed-lastEmitted>=500)yield flush();
        }
        if(processed!==total)throw Error("Quantidade de cartões inconsistente.");
        if(processed>lastEmitted)yield flush();
      } finally {
        note.free();cards.free();db.close();
      }
    }
    return {total,deck:file.name.replace(/\.apkg$/i,""),fingerprint:zip.fingerprint,batches:batches()};
  } catch(error) {
    db.close();throw error;
  }
}
