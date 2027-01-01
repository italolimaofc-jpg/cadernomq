
// @vitest-environment node
import { expect, it } from "vitest";
import initSqlJs from "sql.js";
import JSZip from "jszip";
import { parseLargeAnkiPackage } from "../lib/anki-large";
import { openSync, readSync, closeSync, statSync, writeFileSync, readFileSync } from "node:fs";
import {makeAnkiTaxonomyClassifier} from "../lib/anki-taxonomy";
import {parseTaxonomyV2} from "../lib/canonical-taxonomy";
import { Blob as NodeBlob } from "node:buffer";

const png=Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/HMsAAAAASUVORK5CYII=","base64"));
async function fixture(count:number) {
  const SQL=await initSqlJs(),db=new SQL.Database();
  db.run("CREATE TABLE cards(id integer primary key,nid integer,did integer,ord integer,odid integer); CREATE TABLE notes(id integer primary key,mid integer,tags text,flds text); CREATE TABLE col(models text,decks text);");
  db.run("INSERT INTO col VALUES(?,?)",[
    JSON.stringify({10:{type:0,flds:[{ord:0,name:"Front"},{ord:1,name:"Back"}],tmpls:[{ord:0,qfmt:"{{Front}}",afmt:"{{FrontSide}}<hr>{{Back}}"}]}}),
    JSON.stringify({1:{name:"Med"},2:{name:"Med::Sub"}})
  ]);
  db.run("BEGIN");
  const note=db.prepare("INSERT INTO notes VALUES(?,?,?,?)"),card=db.prepare("INSERT INTO cards VALUES(?,?,?,?,0)");
  for(let i=1;i<=count;i++){
    const front=i===count?"[sound:unsupported.mp3]":i===1?"Primeiro<img src='x.png'>":"Pergunta "+i;
    note.run([i,10,"tag",front+"\x1fResposta "+i]);card.run([i,i,i<=count/2?1:2,0]);
  }
  note.free();card.free();db.run("COMMIT");
  const zip=new JSZip();zip.file("collection.anki21",db.export());db.close();
  zip.file("meta",Uint8Array.of(8,2));zip.file("media",JSON.stringify({0:"x.png"}));zip.file("0",png);
  const contents=await zip.generateAsync({type:"arraybuffer",compression:"DEFLATE"});
  const blob=new Blob([contents]);
  return {name:"large.apkg",size:blob.size,slice:(s?:number,e?:number)=>blob.slice(s,e)};
}

it("reads >10,000 cards in bounded consecutive batches; preserves subdecks and reports skipped",async()=>{
  const file=await fixture(10_051);
  const source=await parseLargeAnkiPackage(file,()=>initSqlJs(),async()=>{});
  expect(source.total).toBe(10_051);expect(source.fingerprint).toHaveLength(64);
  let total=0,last=0,skips=0,first=true;
  const decks=new Set<string>();
  for await(const batch of source.batches){
    expect(batch.processed).toBeGreaterThan(last);
    expect(batch.deck.cards.length).toBeLessThanOrEqual(100);
    if(first){expect(batch.deck.cards[0]?.front_images?.[0]).toMatch(/^data:image\/png;base64,/);first=false;}
    total+=batch.deck.cards.length;last=batch.processed;skips=batch.skipped;decks.add(batch.deck.deck);
  }
  expect(last).toBe(10_051);expect(total).toBe(10_050);expect(skips).toBe(1);
  expect([...decks]).toEqual(["Med","Med::Sub"]);
},120_000);

it("closes a partly consumed generator",async()=>{
  const source=await parseLargeAnkiPackage(await fixture(200),()=>initSqlJs(),async()=>{});
  expect((await source.batches.next()).done).toBe(false);
  await source.batches.return(undefined);
  expect((await source.batches.next()).done).toBe(true);
});

const realFile=process.env["CADERNO_LARGE_ANKI_TEST_FILE"];
it.skipIf(!realFile)("real archive: process locally with bounded slices and no writes",async()=>{
  const path=realFile!,before=statSync(path),fd=openSync(path,"r");
  let maxRead=0,bytesRead=0,calls=0;
  try{
    const file={name:"Medicina.apkg",size:before.size,slice:(start=0,end=before.size)=>{
      const length=end-start;maxRead=Math.max(maxRead,length);bytesRead+=length;calls++;
      const bytes=Buffer.allocUnsafe(length);let n=0;
      while(n<length){const got=readSync(fd,bytes,n,length-n,start+n);if(!got)throw Error("Arquivo truncado");n+=got;}
      return new NodeBlob([bytes]) as unknown as Blob;
    }};
    // Image MIME/signature and CRC are verified by the actual parser; native browser pixel decoding
    // is exercised separately. This headless test intentionally does not emulate browser decode.
    const source=await parseLargeAnkiPackage(file,()=>initSqlJs(),async()=>{});
    expect(source.total).toBe(60674);
    let processed=0,compatible=0,skipped=0,duplicates=0,peak=process.memoryUsage().rss,batches=0;
    let reasons:Record<string,number>={};
    const taxonomyFile=process.env["CADERNO_LARGE_ANKI_TAXONOMY_FILE"];
    const classifier=taxonomyFile?makeAnkiTaxonomyClassifier(parseTaxonomyV2(JSON.parse(readFileSync(taxonomyFile,"utf8")))):null;
    const classifications={subject:0,area:0,unlinked:0};
    for await(const result of source.batches){
      expect(result.deck.cards.length).toBeLessThanOrEqual(100);
      expect(result.processed).toBeGreaterThan(processed);
      processed=result.processed;compatible+=result.deck.cards.length;skipped=result.skipped;duplicates+=result.deck.duplicates;reasons=result.reasons;
      peak=Math.max(peak,process.memoryUsage().rss);batches++;
      if(classifier)for(const card of result.deck.cards)classifications[classifier.card(result.deck.deck,card.tags).kind]++;
      if(batches%100===0)console.log(JSON.stringify({processed,compatible,skipped,batches,peakMiB:Math.round(peak/1048576)}));
    }
    expect(processed).toBe(source.total);expect(compatible+skipped+duplicates).toBe(source.total);
    expect(maxRead).toBeLessThan(64*1024*1024);
    expect(statSync(path).mtimeMs).toBe(before.mtimeMs);
    if(classifier)expect(Object.values(classifications).reduce((a,b)=>a+b,0)).toBe(compatible);
    const report={processed,compatible,skipped,duplicates,reasons,batches,maxRead,bytesRead,calls,peakMiB:Math.round(peak/1048576),...(classifier?{classifications}:{})};
    const destination=process.env["CADERNO_LARGE_ANKI_TEST_REPORT"];
    if(destination)writeFileSync(destination,JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
  }finally{closeSync(fd);}
},900_000);
