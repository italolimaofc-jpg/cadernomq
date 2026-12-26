import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll,afterAll,expect,it } from "vitest";
const db=new PGlite();
const admin1="00000000-0000-0000-0000-000000000001",admin2="00000000-0000-0000-0000-000000000002",regular="00000000-0000-0000-0000-000000000003";
const baseTime=Date.now(); let sampleNo=0;
async function sample(cpu:number,ram:number,temp:number|null){
 await db.query("INSERT INTO caderno_monitor_internal.samples(captured_at,snapshot) VALUES($1::timestamptz,$2::jsonb)",[new Date(baseTime+1000*(++sampleNo)).toISOString(),JSON.stringify({cpu_percent:cpu,ram_percent:ram,cpu_temp_c:temp})]);
}
async function count(table:string,condition="true"){return (await db.query<{n:number}>(`SELECT count(*)::int n FROM caderno_monitor_internal.${table} WHERE ${condition}`)).rows[0]!.n;}
beforeAll(async()=>{
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
 CREATE TYPE public.app_role AS ENUM('admin','user');
 CREATE TABLE public.user_roles(user_id uuid,role public.app_role);
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
 CREATE FUNCTION public.has_role(uuid,public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$ SELECT auth.uid() IS NOT NULL AND EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=$1 AND role=$2) $$;
 CREATE TABLE auth.users(id uuid PRIMARY KEY,deleted_at timestamptz,is_anonymous boolean DEFAULT false);
 CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
 CREATE SCHEMA caderno_push_internal;
 CREATE TABLE caderno_push_internal.settings(singleton boolean PRIMARY KEY, enabled boolean);
 CREATE TABLE caderno_push_internal.devices(installation uuid PRIMARY KEY,user_id uuid,session_id uuid,token text,last_seen timestamptz);
 INSERT INTO caderno_push_internal.settings VALUES(true,true);
 INSERT INTO auth.users(id) VALUES('${admin1}'),('${admin2}'),('${regular}');
 INSERT INTO public.user_roles VALUES('${admin1}','admin'),('${admin2}','admin'),('${regular}','user');
 INSERT INTO auth.sessions(id,user_id) SELECT gen_random_uuid(),id FROM auth.users;
 INSERT INTO caderno_push_internal.devices SELECT gen_random_uuid(),user_id,id,'fake_token_'||user_id,now() FROM auth.sessions;
 INSERT INTO auth.sessions VALUES(gen_random_uuid(),'${admin1}',now()-interval '1 hour');
 INSERT INTO caderno_push_internal.devices SELECT gen_random_uuid(),user_id,id,'expired_token',now() FROM auth.sessions WHERE not_after<now();
 `);
 await db.exec(readFileSync("drizzle/migrations/0061_admin_server_monitor.sql","utf8"));
 await db.exec(readFileSync("drizzle/migrations/0069_admin_resource_alerts.sql","utf8"));
 await db.exec(readFileSync("drizzle/migrations/0070_admin_resource_alerts_background_role.sql","utf8"));
},30000);
afterAll(()=>db.close());
it("dispara cada limite, deduplica por ocorrência, conserva pico e distingue recuperação",async()=>{
 await sample(89,89,84);expect(await count("alerts")).toBe(0);
 await sample(90,90,85);expect(await count("alerts","resolved_at IS NULL")).toBe(3);expect(await count("alert_deliveries")).toBe(6);
 expect(await count("alert_deliveries",`recipient_id='${regular}'`)).toBe(0);
 await sample(96,92,90);
 await sample(89,86,null);
 expect(await count("alerts")).toBe(3);expect(await count("alert_deliveries")).toBe(6);
 expect((await db.query<{peak_value:string}>("SELECT peak_value FROM caderno_monitor_internal.alerts WHERE metric='cpu'")).rows[0]!.peak_value).toEqual("96");
 expect(await count("alerts","resolved_at IS NULL")).toBe(3);
 await sample(84,84,79);expect(await count("alerts","resolved_at IS NULL")).toBe(0);
 await sample(90,30,77);expect(await count("alerts","resolved_at IS NULL")).toBe(1);expect(await count("alert_deliveries")).toBe(8);
});
it("mantém as notificações no painel mesmo sem push habilitado e impede leitura por não admin",async()=>{
 await db.exec("UPDATE caderno_push_internal.settings SET enabled=false");
 await sample(84,84,79);await sample(50,90,77);
 expect(await count("alerts","resolved_at IS NULL")).toBe(1);expect(await count("alert_deliveries")).toBe(8);
 await db.exec(`SET test.uid='${admin1}'; SET ROLE authenticated`);
 const result=(await db.query<{a:{metric:string;resolved_at:string|null}[]}>("SELECT public.admin_server_alerts() AS a")).rows[0]!.a;
 expect(result).toHaveLength(5);expect(result[0]).toMatchObject({metric:"ram",resolved_at:null});
 await db.exec(`SET test.uid='${regular}'`);await expect(db.query("SELECT public.admin_server_alerts()")).rejects.toMatchObject({code:"42501"});
 await expect(db.query("SELECT * FROM caderno_monitor_internal.alert_deliveries")).rejects.toMatchObject({code:"42501"});
 await db.exec("RESET ROLE; SET ROLE anon");await expect(db.query("SELECT public.admin_server_alerts()")).rejects.toMatchObject({code:"42501"});
 await db.exec("RESET ROLE");
});
