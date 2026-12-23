import {test} from "node:test";
import assert from "node:assert/strict";
import {migrateOne} from "./migrate-legacy-media.mjs";
const owner="10000000-0000-4000-8000-000000000001";
const source=owner+"/10000000-0000-4000-8000-000000000002.png";
const dest=owner+"/10000000-0000-4000-8000-000000000003.png";
const raster=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,12]);
const corrupt=Buffer.from([...raster.slice(0,11),13]);
const fixture=()=>{
 const map=new Map([[source,raster]]), events=[];
 const item={path:source,destination:dest,mime:"image/png",refs:[{table:"summaries",id:"1",count:1}],state:"pending"};
 const io={bucket:{
   download:async p=>map.has(p)?{data:new Blob([map.get(p)])}:{error:new Error("not found")},
   upload:async(p,b,opt)=>{events.push("upload");assert.equal(opt.upsert,false);if(map.has(p))return{error:new Error("exists")};map.set(p,Buffer.from(b));return {data:{}}}
 },persist:async()=>events.push("persist"),reserve:async()=>{events.push("reserve");return true},commit:async()=>{events.push("commit");return{status:"committed",rows:1}}};
 return {map,events,item,io};
};
test("checks bytes and persists checksum before upload; retains original",async()=>{
 const {map,events,item,io}=fixture();
 assert.equal(await migrateOne(io,item),1);
 assert.deepEqual(events,["persist","reserve","upload","commit","persist"]);
 assert.deepEqual(map.get(source),map.get(dest));
 assert.equal(item.state,"committed");
});
test("retry after interrupted commit reuses exact copy without overwriting",async()=>{
 const {map,events,item,io}=fixture();io.commit=async()=>{throw new Error("timeout")};
 await assert.rejects(migrateOne(io,item),/timeout/);assert.deepEqual(map.get(source),map.get(dest));
 io.commit=async()=>({status:"already_committed",rows:1});await migrateOne(io,item);
 assert.equal(events.filter(x=>x==="upload").length,1);
});
test("refuses corrupt destination, invalid input, altered source, no commit",async()=>{
 const a=fixture();a.map.set(dest,corrupt);await assert.rejects(migrateOne(a.io,a.item),/divergente/);assert.equal(a.events.includes("commit"),false);
 const b=fixture();b.map.set(source,Buffer.from("not a raster photo"));await assert.rejects(migrateOne(b.io,b.item),/inválida/);
 const c=fixture();c.item.sha256="a".repeat(64);await assert.rejects(migrateOne(c.io,c.item),/mudou/);
});
