// Client for a single expiring maintenance job; no Supabase key required.
const token=process.env.CADERNO_MIGRATION_TOKEN;
const origin=process.env.CADERNO_SITE_ORIGIN;
const limit=Number(process.argv[2]??"25");
if(!token||!/^[a-f0-9]{64}$/.test(token)||!origin||!/^https:\/\/[a-z0-9.-]+$/.test(origin)||!Number.isInteger(limit)||limit<1||limit>25){
 console.error("Configure CADERNO_MIGRATION_TOKEN e CADERNO_SITE_ORIGIN em ambiente privado. Limite 1–25.");process.exit(1);
}
let processed=0;
for(let i=0;i<limit;i++){
 try{
  const r=await fetch(origin+"/api/maintenance/legacy-images",{method:"POST",headers:{"X-Caderno-Migration-Token":token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(45000)});
  if(!r.ok){console.error(JSON.stringify({status:"unavailable",processed,http:r.status}));process.exitCode=1;break;}
  const body=await r.json();
  if(!["progress","done","paused","busy"].includes(body.status)){console.error(JSON.stringify({status:"invalid_response",processed}));process.exitCode=1;break;}
  if(body.status==="progress"||body.status==="done"&&typeof body.completed==="number")processed++;
  console.log(JSON.stringify({status:body.status,completed:body.completed,remaining:body.remaining,processed}));
  if(body.status!=="progress"){if(body.status!=="done")process.exitCode=1;break;}
 }catch{console.error(JSON.stringify({status:"transport_failure",processed}));process.exitCode=1;break;}
}
