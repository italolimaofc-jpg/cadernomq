// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { describe, it, expect, beforeAll, afterAll } from "vitest";

const id = (n: number) => "def00000-0000-4000-8000-" + String(n).padStart(12, "0");
const A = id(1), B = id(2), Q = id(3), VF = id(4), DISC = id(5), PRIVATE = id(6), D = id(7), F = id(8), F2 = id(9);
const baseTime = Date.now() - 60000;
const stamp = (n: number) => new Date(baseTime + n * 1000).toISOString();
const opts = JSON.stringify([{letter:"A",text:"Correta"},{letter:"B",text:"Errada"}]);
const vfopts = JSON.stringify([{letter:"1",text:"Afirmação"},{letter:"2",text:"Outra"}]);
let db: PGlite;
let group: string;
const migrate = async (tag: string) => db.exec(await readFile(new URL(`../../drizzle/migrations/${tag}.sql`, import.meta.url),"utf8"));
const read = async <T>(query: string, args: unknown[] = []): Promise<T> =>
  Object.values((await db.query(query,args)).rows[0] ?? {})[0] as T;
const login = async (owner: string | null) => {
  await db.exec("RESET ROLE");
  await read("SELECT set_config('test.uid',$1,false)",[owner ?? ""]);
  await db.exec("SET ROLE " + (owner ? "authenticated" : "anon"));
};
const answer = (event: number,q: string,selected: string,when: number,bank="public",owner=A) =>
  read("SELECT public.sync_question_attempt($1,$2,$3,$4,$5,$6::timestamptz)",[owner,id(event),q,bank,selected,stamp(when)]);
const extended = (event: number,q: string,selected: string,when: number,response: string|null) =>
  read("SELECT public.sync_extended_question_attempt($1,$2,$3,'public',$4,$5::timestamptz,$6)",[A,id(event),q,selected,stamp(when),response]);
const review = (event: number, card: string, rating: string, when: number) =>
  read("SELECT public.sync_offline_flashcard_review($1,$2,$3,$4::timestamptz)",[id(event),card,rating,stamp(when)]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY); GRANT USAGE ON SCHEMA auth TO anon,authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid',true),'')::uuid $$;
    CREATE SCHEMA storage; GRANT USAGE ON SCHEMA storage TO authenticated;
    CREATE TABLE storage.objects(bucket_id text,name text); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT SELECT,INSERT,DELETE ON storage.objects TO authenticated;
    CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,display_name text);
    CREATE TABLE public.public_questions(id uuid PRIMARY KEY,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],tipo text);
    CREATE TABLE public.questions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,area text,subject text,statement text,options jsonb,answer text,explanation text,images text[],source text,attempt jsonb);
    ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
    GRANT SELECT,UPDATE,INSERT,DELETE ON public.questions TO authenticated;
    CREATE POLICY own_private ON public.questions TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    CREATE TABLE public.user_answers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL DEFAULT auth.uid(),question_id uuid NOT NULL,bank text NOT NULL,selected text NOT NULL,correct boolean NOT NULL,answered_at timestamptz NOT NULL DEFAULT now(),response text,result text,detail jsonb,UNIQUE(user_id,question_id,bank));
    ALTER TABLE public.user_answers ENABLE ROW LEVEL SECURITY; GRANT ALL ON public.user_answers TO authenticated;
    CREATE POLICY "own answers select" ON public.user_answers FOR SELECT TO authenticated USING(user_id=auth.uid());
    CREATE POLICY "own answers insert" ON public.user_answers FOR INSERT TO authenticated WITH CHECK(user_id=auth.uid());
    CREATE POLICY "own answers update" ON public.user_answers FOR UPDATE TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    CREATE POLICY "own answers delete" ON public.user_answers FOR DELETE TO authenticated USING(user_id=auth.uid());
    CREATE TABLE public.notebook_publications(id uuid PRIMARY KEY,owner_id uuid,title text,cover_mime text,published_at timestamptz);
    CREATE TABLE public.notebook_publication_questions(publication_id uuid);
  `);
  for (const tag of ["0008_create_flashcards_module","0010_flashcard_image_side","0015_summaries","0016_community_decks_duplicates","0024_image_flashcard_decks","0025_multiple_flashcard_deck_images","0026_offline_flashcard_reviews","0029_study_kits","0034_study_kit_shared_images","0036_private_study_groups","0037_study_group_join_modes","0042_study_group_competitions","0044_automatic_group_goals"]) await migrate(tag);
  await db.query("INSERT INTO auth.users VALUES ($1),($2)",[A,B]);
  await db.query("INSERT INTO profiles VALUES ($1,'Ana',null),($2,'Beto',null)",[A,B]);
  await db.query("INSERT INTO public_questions VALUES ($1,'Cardio','ECG','Qual é a alternativa correta?',$4,'A','Exp','{}','fechada'),($2,'Cardio','ECG','VF',$5,'VF','Exp','{}','verdadeiro_falso'),($3,'Cardio','ECG','D','[]','','Modelo','{}','discursiva')",[Q,VF,DISC,opts,vfopts]);
  await db.query("INSERT INTO questions(id,user_id,area,subject,statement,options,answer) VALUES($1,$2,'Cardio','ECG','Privada',$3,'A')",[PRIVATE,B,opts]);
  await db.query("INSERT INTO flashcard_decks(id,user_id,name,area,subject) VALUES($1,$2,'Deck','Cardio','ECG')",[D,A]);
  await db.query("INSERT INTO flashcards(id,user_id,deck_id,front,back) VALUES($1,$2,$3,'F','B')",[F,A,D]);
  await migrate("0046_authoritative_study_events");
  await migrate("0046_authoritative_study_events"); // replay is safe
  await migrate("0030_daily_question");
  await migrate("0047_enforce_authoritative_study_events");
  await migrate("0047_enforce_authoritative_study_events");
  await login(A);
  group = await read("SELECT study_group_create_v2('Competição','','direct','public',true)");
},30000);
afterAll(async ()=>{await db?.close();});

describe("estudo autoritativo e competição após 0046/0047",()=>{
  it("bloqueia gravações diretas, recibos falsos e manipulação de SRS, mantendo edição/criação",async()=>{
    await login(A);
    await expect(db.query("INSERT INTO user_answers(question_id,bank,selected,correct) VALUES($1,'public','B',true)",[Q])).rejects.toThrow();
    await expect(db.query("INSERT INTO question_attempt_receipts(user_id,event_id,question_id,bank,selected,answered_at) VALUES($1,$2,$3,'public','A',now())",[A,id(40),Q])).rejects.toThrow();
    await expect(db.query("UPDATE flashcards SET mastery='dominado',reps=100 WHERE id=$1",[F])).rejects.toThrow();
    await expect(db.query("INSERT INTO flashcards(deck_id,front,back,mastery) VALUES($1,'x','y','dominado')",[D])).rejects.toThrow();
    await expect(db.query("INSERT INTO flashcard_reviews(card_id,rating,mastery) VALUES($1,'sei','dominado')",[F])).rejects.toThrow();
    await db.query("INSERT INTO flashcards(id,deck_id,front,back) VALUES($1,$2,'Novo','Verso')",[F2,D]);
    await db.query("UPDATE flashcards SET front='Editado' WHERE id=$1",[F2]);
    expect(await read("SELECT mastery FROM flashcards WHERE id=$1",[F2])).toBe("novo");
  });
  it("calcula resposta objetiva, idempotência e histórico fora de ordem no servidor",async()=>{
    await login(A);
    expect(await answer(10,Q,"B",10)).toBe(id(10));
    expect(await answer(10,Q,"B",10)).toBe(id(10));
    expect(await read("SELECT correct FROM user_answers WHERE question_id=$1",[Q])).toBe(false);
    await expect(db.query("UPDATE user_answers SET correct=true WHERE question_id=$1",[Q])).rejects.toThrow();
    await expect(answer(10,Q,"A",10)).rejects.toThrow("Evento incompatível");
    await expect(answer(11,Q,"X",12)).rejects.toThrow("Questão ou alternativa indisponível");
    expect(await read("SELECT count(*)::int FROM question_attempt_receipts WHERE event_id=$1",[id(11)])).toBe(0);
    expect(await answer(12,Q,"A",20)).toBe(id(12));
    expect(await answer(13,Q,"B",15)).toBe(id(13));
    const r=await db.query<{selected:string;correct:boolean;detail:{hist:unknown[]}}>("SELECT selected,correct,detail FROM user_answers WHERE question_id=$1",[Q]);
    expect(r.rows[0]).toMatchObject({selected:"A",correct:true});
    expect(r.rows[0]!.detail.hist).toHaveLength(3);
    await expect(answer(14,PRIVATE,"A",10,"private")).rejects.toThrow("Questão ou alternativa indisponível");
    await expect(answer(15,Q,"A",10,"public",B)).rejects.toThrow("Conta inválida");
  });
  it("confere V/F por assertiva e conserva a autoavaliação discursiva sem fingir correção automática",async()=>{
    await login(A);
    expect(await extended(20,VF,"VV",20,null)).toBe(id(20));
    const vf=await read<{hits:number;total:number}>("SELECT detail FROM user_answers WHERE question_id=$1",[VF]);
    expect(vf).toMatchObject({hits:1,total:2});
    expect(await read("SELECT correct FROM user_answers WHERE question_id=$1",[VF])).toBe(false);
    await expect(extended(21,VF,"V",21,null)).rejects.toThrow("Tentativa inválida");
    await expect(extended(22,DISC,"acertou",22,null)).rejects.toThrow("Tentativa inválida");
    expect(await extended(23,DISC,"parcial",23,"Minha resposta")).toBe(id(23));
    const disc=(await db.query("SELECT correct,result,response,detail FROM user_answers WHERE question_id=$1",[DISC])).rows[0];
    expect(disc).toMatchObject({correct:false,result:"parcial",response:"Minha resposta",detail:{selfAssessment:true}});
  });
  it("calcula SRS, não reaplica evento repetido e não desfaz revisão mais recente",async()=>{
    await login(A);
    expect(await review(30,F,"sei",25)).toBe("applied");
    expect(await review(30,F,"sei",25)).toBe("duplicate");
    expect(await review(31,F,"sei",26)).toBe("applied");
    expect(await review(32,F,"sei",27)).toBe("applied");
    expect(await review(33,F,"nao_sei",24)).toBe("recorded");
    expect((await db.query("SELECT reps,mastery,interval_days FROM flashcards WHERE id=$1",[F])).rows[0]).toMatchObject({reps:3,mastery:"dominado",interval_days:8});
    await expect(review(30,F,"dificil",25)).rejects.toThrow("Evento incompatível");
    await expect(db.query("DELETE FROM flashcard_reviews WHERE id=$1",[id(30)])).rejects.toThrow();
    await login(B);
    expect(await review(34,F,"sei",28)).toBe("missing");
    expect(await read("SELECT count(*)::int FROM flashcard_reviews")).toBe(0);
    await login(A);
    expect(await read("SELECT count(*)::int FROM flashcard_reviews WHERE card_id=$1",[F])).toBe(4);
  });
  it("ranking registra somente itens válidos e distintos, metas seguem automáticas",async()=>{
    await login(A);
    const rank=await read<{me:{points:number}}>("SELECT study_competition_ranking($1,'week',0)",[group]);
    expect(rank.me.points).toBeGreaterThanOrEqual(7);
    const goals=await read<{goals:{kind:string;progress:number}[]}>("SELECT study_competition_goals_today($1)",[group]);
    expect(goals.goals.map(x=>x.kind)).toEqual(["question","deck"]);
    await db.exec("RESET ROLE");
    expect(await read("SELECT count(*)::int FROM study_competition_events WHERE group_id=$1 AND user_id=$2",[group,A])).toBe(4);
    expect((await db.query("SELECT questions,cards FROM study_competition_daily WHERE group_id=$1 AND user_id=$2",[group,A])).rows[0]).toEqual({questions:3,cards:1});
    await login(B);
    expect(await answer(50,PRIVATE,"B",29,"private",B)).toBe(id(50));
    expect(await read("SELECT attempt->>'correct' FROM questions WHERE id=$1",[PRIVATE])).toBe("false");
    expect(await read("SELECT correct FROM user_answers WHERE question_id=$1",[PRIVATE])).toBe(false);
    await login(null);
    await expect(read("SELECT public.sync_question_attempt($1,$2,$3,'public','A',now())",[A,id(60),Q])).rejects.toThrow();
    await expect(review(61,F,"sei",30)).rejects.toThrow();
  });
  it("preserva Questão do Dia, que chama a mesma RPC sob sua função de servidor",async()=>{
    await login(B);
    const daily=await read<{day:string;question:{id:string}}>("SELECT public.get_daily_question()");
    expect(daily.question.id).toBe(Q);
    const submit=(selected:string)=>read<{response:{selected:string;is_correct:boolean}}>("SELECT public.submit_daily_question($1::date,$2,$3)",[daily.day,Q,selected]);
    expect((await submit("B")).response).toMatchObject({selected:"B",is_correct:false});
    expect((await submit("A")).response).toMatchObject({selected:"B",is_correct:false});
    expect(await read("SELECT jsonb_array_length(detail->'hist') FROM user_answers WHERE question_id=$1",[Q])).toBe(1);
  });
});
