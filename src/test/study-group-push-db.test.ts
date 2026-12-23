// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { it, expect } from "vitest";

it("push só entrega para membros ativos não silenciados, respeita sessão, recibo e segurança",async()=>{
 const db=new PGlite();
 const id=(n:number)=>"abc00000-0000-4000-8000-"+String(n).padStart(12,"0");
 const A=id(1), B=id(2), C=id(3), D=id(4);
 const installations=[id(21),id(22),id(23),id(24),id(25)];
 const tokens=["ExpoPushToken[aaaaaaaaaaaaaaaaaaaa]","ExpoPushToken[bbbbbbbbbbbbbbbbbbbb]","ExpoPushToken[cccccccccccccccccccc]","ExpoPushToken[dddddddddddddddddddd]","ExpoPushToken[eeeeeeeeeeeeeeeeeeee]"];
 const read=async<T>(sql:string,args:unknown[]=[]):Promise<T>=>Object.values((await db.query(sql,args)).rows[0]??{})[0] as T;
 const as=async(u:string|null,sid:string|null=null)=>{
  await db.exec("reset role");
  await read("select set_config('test.uid',$1,false)",[u??""]);
  await read("select set_config('test.sid',$1,false)",[sid??""]);
  await db.exec("set role "+(u?"authenticated":"anon"));
 };
 try {
    await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create table auth.users(id uuid primary key);grant usage on schema auth to anon,authenticated;
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
 create schema storage;grant usage on schema storage to authenticated;create table storage.objects(bucket_id text,name text);alter table storage.objects enable row level security;grant select,insert,delete on storage.objects to authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table public.profiles(id uuid primary key,display_name text);
 create table public.public_questions(id uuid primary key,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],tipo text);
 create table public.questions(id uuid primary key default gen_random_uuid(),user_id uuid,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],source text);
 create table public.user_answers(id uuid primary key default gen_random_uuid(),user_id uuid not null,question_id uuid not null,bank text not null,selected text not null,correct boolean not null,answered_at timestamptz not null default now(),unique(user_id,question_id,bank));
 alter table public.user_answers enable row level security;grant insert,select,update on public.user_answers to authenticated;
 create policy own on public.user_answers for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
 create table public.notebook_publications(id uuid primary key,owner_id uuid,title text,cover_mime text,published_at timestamptz);
 create table public.notebook_publication_questions(publication_id uuid);
 `);
    for (const tag of [
      "0008_create_flashcards_module",
      "0010_flashcard_image_side",
      "0015_summaries",
      "0016_community_decks_duplicates",
      "0024_image_flashcard_decks",
      "0025_multiple_flashcard_deck_images",
      "0029_study_kits",
      "0034_study_kit_shared_images",
      "0036_private_study_groups",
      "0037_study_group_join_modes",
      "0042_study_group_competitions",
      "0043_study_group_conversations",
    ]) {
      await db.exec(
        await readFile(
          new URL("../../drizzle/migrations/" + tag + ".sql", import.meta.url),
          "utf8",
        ),
      );
    }

 await db.exec(`
  create table auth.sessions(id uuid primary key,user_id uuid references auth.users(id));
  create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('session_id',nullif(current_setting('test.sid',true),'')) $$;
 `);
 await db.exec(await readFile(new URL("../../drizzle/migrations/0059_study_group_push.sql",import.meta.url),"utf8"));
 await db.exec(`
  create schema vault;create table vault.decrypted_secrets(name text,decrypted_secret text);
  create schema net;
  create table net.requests(id bigint generated always as identity primary key,url text,body jsonb,headers jsonb);
  create table net._http_response(id bigint primary key,status_code int,content text,timed_out boolean default false,error_msg text);
  create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds int)
  returns bigint language sql as $$ insert into net.requests(url,body,headers) values(url,body,headers) returning id $$;
 `);
 await db.query("insert into auth.users select unnest($1::uuid[])",[[A,B,C,D]]);
 const sessions=[id(11),id(12),id(13),id(14),id(15)];
 for (const [i,u] of [A,B,C,D,B].entries()) await db.query("insert into auth.sessions values($1,$2)",[sessions[i],u]);
 await db.query("insert into profiles(id,display_name) values($1,'Ana'),($2,'Beto'),($3,'Caio'),($4,'Duda')",[A,B,C,D]);
 const register=async(i:number)=>read("select study_group_push_register($1,$2,'android')",[installations[i],tokens[i]]);
 await as(A,sessions[0]); expect(await register(0)).toBe(false);
 const g=await read<string>("select study_group_create('Privado','')");
 const convite=await read<string>("select study_group_invite($1)",[g]);
 await as(B,sessions[1]);await register(1);await read("select study_group_join($1)",[convite]);
 await as(B,sessions[4]);await register(4);
 await as(C,sessions[2]);await register(2);await read("select study_group_join($1)",[convite]);
 await as(D,sessions[3]);await register(3);
 await expect(read("select study_group_set_mute($1,'forever')",[g])).rejects.toThrow("Grupo indisponível");
 await expect(read("select study_group_push_register($1,$2,'android')",[id(100),tokens[1]])).rejects.toThrow("Dispositivo já registrado");
 await expect(read("select token from caderno_group_push.devices")).rejects.toThrow();
 await as(A,sessions[0]);await read("select study_group_manage($1,'approve',$2)",[g,B]);
 await as(C,sessions[2]);await expect(read("select study_group_set_mute($1,'8h')",[g])).rejects.toThrow("Grupo indisponível");
 await db.exec("reset role;update caderno_group_push.settings set enabled=true");
 await as(A,sessions[0]);
 const seq=await read<number>("select study_group_send($1,$2,'Conteúdo privado',null)",[g,id(50)]);
 await read("select study_group_send($1,$2,'Conteúdo privado',null)",[g,id(50)]); // retry idempotente
 await db.exec("reset role");
 const jobs=()=>db.query("select installation,user_id,state from caderno_group_push.jobs order by installation,seq");
 expect((await jobs()).rows).toEqual([expect.objectContaining({installation:installations[1],user_id:B,state:"queued"}),expect.objectContaining({installation:installations[4],user_id:B,state:"queued"})]);
 await as(B,sessions[1]);
 expect(await read("select study_group_set_mute($1,'forever')",[g])).toBe("infinity");
 expect((await read<Record<string,unknown>[]>("select study_group_list()"))[0]).toMatchObject({muted_until:"infinity",unread:1});
 await as(A,sessions[0]);await read("select study_group_send($1,$2,'silenciada',null)",[g,id(51)]);
 await db.exec("reset role;select caderno_group_push.tick()");
 expect(await read("select count(*)::int from net.requests")).toBe(0);
 await as(B,sessions[1]);expect(await read("select study_group_set_mute($1,'off')",[g])).toBeNull();
 await as(A,sessions[0]);await read("select study_group_send($1,$2,'Nova privada',null)",[g,id(52)]);
 // Revogar uma instalação/sessão, outra continua ativa.
 await db.exec("reset role");await db.query("delete from auth.sessions where id=$1",[sessions[4]]);
 await db.exec("select caderno_group_push.tick()");
 const payload=await read<Record<string,unknown>>("select body->0 from net.requests order by id desc limit 1");
 expect(payload).toMatchObject({to:tokens[1],title:"Caderno",body:"Nova mensagem em um grupo de estudo.",channelId:"mensagens-grupo",data:{kind:"group-message",groupId:g,recipientId:B}});
 expect(JSON.stringify(payload)).not.toContain("Nova privada");
 expect(await read("select count(*)::int from net.requests")).toBe(1);
 const req=await read<number>("select id from net.requests limit 1");
 await db.query("insert into net._http_response(id,status_code,content) values($1,200,$2)",[req,JSON.stringify({data:[{status:"ok",id:"ticket"}]})]);
 await db.exec("update caderno_group_push.jobs set next_at=now() where state='sending';select caderno_group_push.tick()");
 expect(await read("select state from caderno_group_push.jobs where ticket='ticket'")).toBe("receipt");
 await db.exec("update caderno_group_push.jobs set next_at=now() where state='receipt';select caderno_group_push.tick()");
 const req2=await read<number>("select id from net.requests order by id desc limit 1");
 await db.query("insert into net._http_response(id,status_code,content) values($1,200,$2)",[req2,JSON.stringify({data:{ticket:{status:"error",details:{error:"DeviceNotRegistered"}}}})]);
 await db.exec("update caderno_group_push.jobs set next_at=now() where state='checking';select caderno_group_push.tick()");
 expect(await read("select count(*)::int from caderno_group_push.devices where token=$1",[tokens[1]])).toBe(0);
 await as(B,sessions[1]);expect((await read<Record<string,unknown>[]>("select study_group_list()"))[0]?.unread).toBe(3);
 await read("select study_group_mark_read($1,$2)",[g,seq]);
 // Dois dispositivos no mesmo lote: os tickets preservam a ordem de cada token.
 expect(await register(1)).toBe(true);
 const temporario=await read<string>("select study_group_set_mute($1,'8h')",[g]);
 expect(Date.parse(temporario)).toBeGreaterThan(Date.now()+7*60*60*1000);
 await db.exec("reset role");
 await db.query("update public.study_group_members set muted_until=now()-interval '1 second' where group_id=$1 and user_id=$2",[g,B]);
 await db.query("insert into auth.sessions values($1,$2)",[sessions[4],B]);
 await as(B,sessions[4]);await register(4);
 await as(A,sessions[0]);await read("select study_group_send($1,$2,'Lote',null)",[g,id(53)]);
 await db.exec("reset role;select caderno_group_push.tick()");
 const lote=await read<Record<string,unknown>[]>("select body from net.requests order by id desc limit 1");
 expect(lote.map(x=>x.to)).toEqual([tokens[1],tokens[4]]);
 const req3=await read<number>("select id from net.requests order by id desc limit 1");
 await db.query("insert into net._http_response(id,status_code,content) values($1,200,$2)",[req3,JSON.stringify({data:[{status:"ok",id:"primeiro"},{status:"ok",id:"segundo"}]})]);
 await db.exec("update caderno_group_push.jobs set next_at=now() where state='sending';select caderno_group_push.tick()");
 expect((await db.query("select ticket,installation from caderno_group_push.jobs where state='receipt' order by batch_index")).rows)
  .toEqual([{ticket:"primeiro",installation:installations[1]},{ticket:"segundo",installation:installations[4]}]);
 await as(A,sessions[0]);await read("select study_group_send($1,$2,'Removido',null)",[g,id(54)]);
 await read("select study_group_manage($1,'remove',$2)",[g,B]);
 await db.exec("reset role;select caderno_group_push.tick()");
 expect(await read("select count(*)::int from net.requests")).toBe(3);
 await as(null);await expect(read("select study_group_set_mute($1,'off')",[g])).rejects.toThrow();
 } finally {await db.close()}
},30000);
