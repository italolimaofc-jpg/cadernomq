// Operator-only migration. No remove/move/delete or overwrite of Storage.
import { createHash, randomUUID } from "node:crypto";
import { readFile, writeFile, rename, stat, open } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";

const PATH = /^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(png|jpg|jpeg|webp|gif)$/;
const TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_BYTES = 10 * 1024 * 1024;
const hex = (bytes) => createHash("sha256").update(bytes).digest("hex");

function validRaster(bytes, mime) {
  if (bytes.length < 12 || bytes.length > MAX_BYTES) return false;
  if (mime === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (mime === "image/jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/webp") return bytes.toString("ascii",0,4) === "RIFF" && bytes.toString("ascii",8,12) === "WEBP";
  if (mime === "image/gif") return ["GIF87a","GIF89a"].includes(bytes.toString("ascii",0,6));
  return false;
}

async function bytesOf(result, stage) {
  if (result.error || !result.data) throw new Error(stage);
  if (result.data.size > MAX_BYTES || result.data.size < 12) throw new Error("tamanho não suportado");
  return Buffer.from(await result.data.arrayBuffer());
}

// Exported for deterministic Storage mock tests. No token or content is logged.
export async function migrateOne({ bucket, reserve, commit, persist }, item) {
  if (!PATH.test(item.path) || !PATH.test(item.destination) || item.path === item.destination ||
      item.path.split("/")[0] !== item.destination.split("/")[0] ||
      item.path.split(".").at(-1) !== item.destination.split(".").at(-1) ||
      !TYPES.has(item.mime) || !Array.isArray(item.refs) || item.refs.length < 1 || item.refs.length > 500) {
    throw new Error("item inválido");
  }
  const source = await bytesOf(await bucket.download(item.path), "leitura original falhou");
  if (!validRaster(source,item.mime)) throw new Error("imagem inválida ou não suportada");
  const digest = hex(source);
  if (item.sha256 && item.sha256 !== digest) throw new Error("original mudou desde última tentativa");
  item.sha256 = digest;
  await persist(); // durable destination and original checksum before network write
  if (!(await reserve(item))) throw new Error("Reserva do destino não confirmada.");
  let dest = await bucket.download(item.destination);
  if (dest.error || !dest.data) {
    // Never overwrite. If the upload outcome was uncertain, the following
    // download/hash is authoritative and allows a safe retry.
    await bucket.upload(item.destination, source, { contentType: item.mime, cacheControl:"0", upsert:false });
    dest = await bucket.download(item.destination);
  }
  const copied = await bytesOf(dest,"cópia indisponível");
  if (hex(copied) !== digest) throw new Error("cópia divergente");
  const again = await bytesOf(await bucket.download(item.path),"releitura original falhou");
  if (hex(again) !== digest) throw new Error("original alterado durante cópia");
  const result = await commit(item);
  if (!result || !["committed","already_committed"].includes(result.status) || result.rows !== item.refs.length)
    throw new Error("confirmação do banco inválida");
  item.state = "committed";
  await persist();
  return result.rows;
}

async function run() {
  const [mode,file,limitArg] = process.argv.slice(2);
  if (!["--plan","--apply"].includes(mode) || !file || (mode==="--plan" && limitArg!==undefined) ||
      (mode==="--apply" && (!/^[0-9]+$/.test(limitArg??"") || Number(limitArg)<1 || Number(limitArg)>25))) {
    throw new Error("Uso: node scripts/migrate-legacy-media.mjs --plan /caminho/manifesto.json OU --apply /caminho/manifesto.json 5 (máximo 25).");
  }
  const backend = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const origin = process.env.LEGACY_MEDIA_ORIGIN;
  if (!backend || !key || !origin || !/^https:\/\/[a-z0-9.-]+$/.test(origin))
    throw new Error("Configure SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e LEGACY_MEDIA_ORIGIN no ambiente seguro.");
  const parsed = new URL(backend);
  if (parsed.protocol!=="https:" || parsed.username || parsed.password || parsed.search || parsed.hash)
    throw new Error("URL do ambiente inválida.");
  const client = createClient(backend,key,{
    auth:{persistSession:false,autoRefreshToken:false},
    global:{fetch:(input,init)=>{
      const headers=new Headers(init?.headers);
      if (key.startsWith("sb_secret_") && headers.get("Authorization")===`Bearer ${key}`) headers.delete("Authorization");
      headers.set("apikey",key);
      return fetch(input,{...init,headers});
    }}
  });
  if (mode==="--plan") {
    const {data,error}=await client.rpc("caderno_media_legacy_plan",{p_origin:origin});
    if (error || !data || !Array.isArray(data.eligible)) throw new Error("Inventário não concluído.");
    const manifest={version:1,backend:parsed.origin,origin,createdAt:new Date().toISOString(),
      counts:data.counts,missingObjects:data.missing_objects,
      retainedWithReferences:data.retained_with_recognised_refs,
      retainedWithoutReferences:data.retained_without_recognised_refs,
      items:data.eligible.map(i=>({...i,destination:i.destination??`${i.path.split("/")[0]}/${randomUUID()}.${i.path.split(".").at(-1)}`,state:"pending"}))};
    await writeFile(file,JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
    console.log(JSON.stringify({counts:manifest.counts,missingObjects:manifest.missingObjects,retainedWithReferences:manifest.retainedWithReferences,retainedWithoutReferences:manifest.retainedWithoutReferences},null,2));
    return;
  }
  // Single process per manifest. A crashed process leaves a lock; remove it only
  // after confirming that no other operator is running this manifest.
  const lock=await open(file+".lock","wx",0o600);
  try {
    const meta=await stat(file);
    if (!meta.isFile() || (meta.mode&0o077)!==0) throw new Error("Manifesto deve ser privado (chmod 600).");
    const manifest=JSON.parse(await readFile(file,"utf8"));
    if (manifest.version!==1 || manifest.backend!==parsed.origin || manifest.origin!==origin || !Array.isArray(manifest.items))
      throw new Error("Manifesto de outro ambiente.");
    async function persist() {
      const temp=file+"."+randomUUID()+".tmp";
      await writeFile(temp,JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
      await rename(temp,file);
    }
    const bucket=client.storage.from("question-images");
    const pending=manifest.items.filter(i=>i.state!=="committed").slice(0,Number(limitArg));
    let completed=0, rows=0;
    for (const item of pending) {
      try {
        rows+=await migrateOne({bucket,persist,reserve:async(x)=>{
          const {data,error}=await client.rpc("caderno_media_legacy_reserve",{p_old:x.path,p_new:x.destination,p_sha256:x.sha256});
          if(error) throw new Error("Reserva recusada; confira o manifesto.");
          return data===true;
        },commit:async(x)=>{
          const {data,error}=await client.rpc("caderno_media_legacy_commit",{p_origin:origin,p_old:x.path,p_new:x.destination,p_sha256:x.sha256,p_refs:x.refs});
          if(error) throw new Error("Banco recusou a migração; investigue sem apagar o original.");
          return data;
        }},item);
        completed++;
      } catch (e) {
        item.state="blocked";await persist();
        console.error(`Interrompido no item ${completed+1}: ${e instanceof Error ? e.message : "falha"}`);
        process.exitCode=1;break;
      }
    }
    console.log(JSON.stringify({completed,rows,remaining:manifest.items.filter(i=>i.state!=="committed").length}));
  } finally {
    await lock.close(); const {unlink}=await import("node:fs/promises"); await unlink(file+".lock");
  }
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  run().catch(e=>{console.error(e instanceof Error ? e.message : "Falha desconhecida.");process.exitCode=1;});
}
