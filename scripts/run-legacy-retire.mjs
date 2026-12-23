// Private, bounded client: one pre-approved job only, max three simultaneous claims.
const token=process.env.CADERNO_RETIRE_TOKEN, origin=process.env.CADERNO_SITE_ORIGIN;
const limit=Number(process.argv[2]??25);
if(!token||!/^[a-f0-9]{64}$/.test(token)||!origin||!/^https:\/\/[a-z0-9.-]+$/.test(origin)||!Number.isInteger(limit)||limit<1||limit>25){console.error("Configure o token e a origem em ambiente privado; limite 1–25.");process.exit(1);}
let next=0,stopped=false,done=false, failed=false;
await Promise.all(Array.from({length:3},async()=>{
 while(!stopped&&next<limit){
  next++;
  try{
   const r=await fetch(origin+"/api/maintenance/legacy-retire",{method:"POST",headers:{"X-Caderno-Retire-Token":token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(45000)});
   if(!r.ok)throw Error("HTTP "+r.status);
   const body=await r.json();
   if(!["progress","done","paused","busy","waiting","pilot_done","review"].includes(body.status))throw Error("invalid_response");
   console.log(JSON.stringify({status:body.status,completed:body.completed,remaining:body.remaining}));
   if((body.status==="done"||body.status==="pilot_done")){done=true;stopped=true;}
   else if(body.status==="busy"||body.status==="waiting"){stopped=true;}
   else if(body.status!=="progress"){stopped=true;failed=true;}
  }catch{console.error(JSON.stringify({status:"transport_failure"}));stopped=true;failed=true;}
 }
}));
if(failed&&!done)process.exitCode=1;
