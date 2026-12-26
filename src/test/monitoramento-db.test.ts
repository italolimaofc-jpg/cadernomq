import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll,afterAll,expect,it } from "vitest";
const db=new PGlite();
beforeAll(async()=>{
 await db.exec(`
 CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
 CREATE TYPE public.app_role AS ENUM('admin','user');
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT '00000000-0000-0000-0000-000000000001'::uuid $$;
 CREATE FUNCTION public.has_role(uuid,public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT current_setting('test.admin',true)='yes' $$;
 SET test.admin='yes';
 `);
 await db.exec(readFileSync("drizzle/migrations/0061_admin_server_monitor.sql","utf8"));
 await db.exec(`INSERT INTO caderno_monitor_internal.samples(captured_at,snapshot) VALUES
 (now()-interval '2 minutes','{"cpu_percent":24,"ram_percent":33}'),
 (now()-interval '1 minute','{"cpu_percent":30,"ram_percent":40,"cpu_temp_c":57.5,"cpu_temp_critical_c":105}')`);
 await db.exec(readFileSync("drizzle/migrations/0068_admin_server_temperature.sql","utf8"));
},30000);
afterAll(()=>db.close());
it("retorna temperatura e limite na última amostra e null em histórico anterior, apenas para admins",async()=>{
 await db.exec("SET ROLE authenticated; SET test.admin='yes'");
 const result=(await db.query<{r:{latest:{metrics:{cpu_temp_c:number;cpu_temp_critical_c:number}};history:{cpu_temp_c:number|null}[]}}>("SELECT public.admin_server_metrics() AS r")).rows[0]!.r;
 expect(result.latest.metrics.cpu_temp_c).toBe(57.5);expect(result.latest.metrics.cpu_temp_critical_c).toBe(105);
 expect(result.history.map(p=>p.cpu_temp_c)).toEqual([null,57.5]);
 await db.exec("SET test.admin='no'");
 await expect(db.query("SELECT public.admin_server_metrics()")).rejects.toMatchObject({code:"42501"});
 await db.exec("RESET ROLE; SET ROLE anon");
 await expect(db.query("SELECT public.admin_server_metrics()")).rejects.toMatchObject({code:"42501"});
 await expect(db.query("SELECT * FROM caderno_monitor_internal.samples")).rejects.toMatchObject({code:"42501"});
 await db.exec("RESET ROLE");
});
