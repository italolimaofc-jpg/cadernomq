import { LoadingBlock } from "@/components/ui/skeleton";
import { useEffect, useState } from "react";
import { Lock, Menu, Maximize } from "lucide-react";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ProfileAvatar } from "./ProfileIdentity";
import { groupRpc } from "@/lib/study-groups";
import { supabase } from "@/integrations/supabase/client";

type Detail = { name: string; avatar_path: string | null; is_public: boolean; bio?: string; stats?: {questions:number; accuracy:number|null; flashcards:number}; groups?: {id:string; name:string; visibility:string}[] };
export function MemberProfileAvatar({group,member,name,path,className,disabled=false}:{group:string;member:string;name:string;path?:string|null|undefined;className?:string;disabled?:boolean}) {
 const [open,setOpen]=useState(false);
 if (disabled) return <ProfileAvatar name={name} path={path} className={className ?? "size-9"}/>;
 return <Dialog open={open} onOpenChange={setOpen}>
   <DialogTrigger asChild><button type="button" aria-label={"Ver perfil de "+name} className="inline-flex shrink-0 rounded-full focus-visible:ring-2 focus-visible:ring-primary hover:opacity-80"><ProfileAvatar name={name} path={path} className={className ?? "size-9"}/></button></DialogTrigger>
   {open && <MemberDetails group={group} member={member}/>}
 </Dialog>;
}
function MemberDetails({group,member}:{group:string;member:string}) {
 const [detail,setDetail]=useState<Detail|null>(null), [error,setError]=useState(false),[photo,setPhoto]=useState(false);
 useEffect(()=>{const c=new AbortController(); groupRpc<Detail>("caderno_group_member_profile",{p_group:group,p_member:member},c.signal).then(d=>{if(!c.signal.aborted)setDetail(d)},()=>{if(!c.signal.aborted)setError(true)}); return()=>c.abort()},[group,member]);
 const url=detail?.is_public && detail.avatar_path && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/i.test(detail.avatar_path) ? supabase.storage.from("caderno-profile-avatars").getPublicUrl(detail.avatar_path).data.publicUrl : "";
 const publicProfile = detail?.is_public === true;
 const groups = detail?.groups ?? [];
 const number = (v: number) => v.toLocaleString("pt-BR");
 const panelHeight = error ? 300 : publicProfile ? 674 : 534;
 return (
   <DialogContent
     className="flex w-[calc(100%-2rem)] max-w-[446px] flex-col gap-0 overflow-y-auto rounded-[24px] border-[1.5px] border-[color:color-mix(in_srgb,var(--border)_75%,var(--muted-foreground))] bg-card px-5 pb-4 pt-5 [&>button:last-child]:right-3 [&>button:last-child]:top-3 [&>button:last-child]:size-8 [&>button:last-child]:rounded-[10px] [&>button:last-child]:bg-muted [&>button:last-child]:opacity-100 [&>button:last-child]:text-muted-foreground"
     style={{ height: panelHeight, maxHeight: "calc(100dvh - 32px)" }}
   >
     <DialogTitle className="pr-10 text-[16px] font-bold leading-5 text-muted-foreground">Perfil do membro</DialogTitle>
     <DialogDescription className="sr-only">Perfil do membro da comunidade Caderno</DialogDescription>
     {error ? <p role="alert" className="m-auto text-center text-muted-foreground">Perfil indisponível.</p>
       : !detail ? <LoadingBlock kind="profile" label="Carregando perfil…" />
       : <>
         <div className="mt-4 flex flex-col items-center text-center">
           {url
             ? <button type="button" onClick={() => setPhoto(true)} aria-label="Ampliar foto"
                 className="relative rounded-full border-2 border-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                 <ProfileAvatar name={detail.name} path={detail.avatar_path} className="size-[98px] text-3xl"/>
                 <span className="absolute -bottom-2 -right-2 grid size-8 place-items-center rounded-[10px] border border-border bg-muted text-foreground shadow-sm"><Maximize className="size-4"/></span>
               </button>
             : <div className={publicProfile ? "rounded-full border-2 border-primary" : "rounded-full border-2 border-border"}><ProfileAvatar name={detail.name} path={detail.avatar_path} className="size-[98px] text-3xl"/></div>}
           <h3 className="mt-2 max-w-full break-words text-[25px] font-extrabold leading-tight text-foreground">{detail.name}</h3>
           {publicProfile && <>
             <span className="mt-1 text-[13px] font-bold text-primary-text">PERFIL PÚBLICO</span>
             <p className="mt-2 max-w-full whitespace-pre-wrap break-words text-[15px] leading-relaxed text-muted-foreground">{detail.bio || "Sem bio."}</p>
           </>}
         </div>
         {!publicProfile ? <>
           <div className="flex flex-1 flex-col items-center gap-3 px-4 pt-8 text-center">
             <div className="grid h-12 w-12 place-items-center text-primary-text"><Lock className="size-11 fill-brand-wine" strokeWidth={1.3}/></div>
             <strong className="text-[22px] font-bold leading-tight text-foreground">Perfil privado</strong>
             <p className="max-w-[230px] text-[15px] leading-6 text-muted-foreground">Este usuário escolheu não compartilhar seus dados.</p>
           </div>
           <p className="mt-6 border-t border-border pt-5 text-center text-[13px] text-muted-foreground">Apenas nome e foto da conversa</p>
         </> : <>
           <div className="mt-3 grid grid-cols-3 divide-x divide-border border-y border-border py-3 text-center">
             {[[number(detail.stats?.questions ?? 0),"Questões"],[detail.stats?.accuracy == null ? "—" : detail.stats.accuracy+"%","Acertos"],[number(detail.stats?.flashcards ?? 0),"Flashcards"]].map(([value,label]) => (
               <div key={label} className="min-w-0 px-1">
                 <strong className="block text-[24px] font-extrabold leading-7 tabular-nums text-foreground">{value}</strong>
                 <span className="mt-1 block text-[13px] leading-5 text-muted-foreground">{label}</span>
               </div>
             ))}
           </div>
           <div className="mt-3">
             <div className="mb-2 flex items-center justify-between gap-2">
               <h4 className="text-[19px] font-bold leading-tight text-foreground">Grupos de estudo</h4>
               <span className="shrink-0 text-[13px] text-muted-foreground">{groups.length} {groups.length === 1 ? "grupo" : "grupos"}</span>
             </div>
             {groups.length ? <ul className="space-y-1.5">{groups.map(g => (
               <li key={g.id} className="flex min-h-[60px] items-center gap-3 rounded-[12px] border-[1.5px] border-border bg-muted/60 px-3 py-2">
                 <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-wine text-primary-text"><Menu className="size-[18px]" strokeWidth={1.7}/></span>
                 <div className="min-w-0 flex-1">
                   <span className="block break-words text-[17px] font-bold leading-5 text-foreground">{g.name}</span>
                   <span className="text-[13px] text-muted-foreground">{g.visibility === "public" ? "Grupo público" : "Grupo em comum"}</span>
                 </div>
               </li>
             ))}</ul> : <p className="rounded-xl border border-border p-4 text-center text-sm text-muted-foreground">Nenhum grupo visível.</p>}
             <p className="mt-3 text-center text-[13px] text-muted-foreground">Grupos visíveis para você</p>
           </div>
         </>}
         {photo && url && <Dialog open={photo} onOpenChange={setPhoto}>
           <DialogContent className="flex w-[calc(100%-2rem)] max-w-[95vw] flex-col items-center justify-center gap-4 rounded-2xl border-border bg-black p-6 text-white">
             <DialogTitle className="sr-only">Foto de {detail.name}</DialogTitle>
             <DialogDescription className="sr-only">Foto em tela cheia</DialogDescription>
             <img src={url} alt={"Foto de "+detail.name} className="max-h-[70dvh] max-w-[86vw] rounded-full object-contain"/>
             <p className="text-center text-xl font-bold">{detail.name}</p>
             <p className="text-center text-sm text-zinc-400">Toque em × para voltar</p>
           </DialogContent>
         </Dialog>}
       </>}
   </DialogContent>
 );
}
