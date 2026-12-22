import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

// Executado em PostgreSQL efêmero pelo testar-delta-publico.mjs.
export async function testarPrivado(db, leitor, sql) {
  const rollback = n => readFile(new URL("../docs/hml/" + n + "-rollback.sql", import.meta.url), "utf8");
  const comandos = async texto => {
    for (const linha of texto.split(";")) if (linha.trim()) await db.query(linha);
  };
  const a = randomUUID(), b = randomUUID();
  const definir = id => leitor.query("SELECT set_config('test.uid',$1,false)", [id]);
  const consulta = async (conta, recurso, base) => (await leitor.query(
    "SELECT public.study_sync_changes($1,$2,$3,$4) d", [conta,recurso,base?.geracao,base?.revisao])).rows[0].d;
  await db.query(await sql("0008_create_flashcards_module"));
  await db.query(await sql("0015_summaries"));
  await db.query(await sql("0038_summary_comments"));
  await db.query(await sql("0021_question_notebooks"));
  await db.query("INSERT INTO auth.users(id,email) VALUES($1,'a@example.invalid'),($2,'b@example.invalid')",[a,b]);
  const planos = async (comIndices = false) => {
    for (const [tab, ordem] of [["summaries","updated_at DESC,id"],["flashcards","created_at,id"]]) {
      const { rows } = await leitor.query("EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) SELECT id FROM public." +
        tab + " WHERE user_id=$1 ORDER BY " + ordem + " LIMIT 100", [a]);
      const plan = rows[0]["QUERY PLAN"][0].Plan;
      const passos = p => [p["Index Name"] ?? p["Node Type"], ...(p.Plans ?? []).flatMap(passos)];
      const caminho = passos(plan);
      if (comIndices) assert.ok(caminho.includes(tab === "summaries" ? "summaries_owner_updated_id_idx" : "flashcards_owner_created_id_idx"));
      console.log(JSON.stringify({ tab, caminho, blocos: plan["Shared Hit Blocks"],
        tempo: plan["Actual Total Time"] }));
    }
  };
  await definir(a);
  const decks = (await db.query("INSERT INTO public.flashcard_decks(user_id,name) VALUES ($1,'A'),($1,'B') RETURNING id",[a])).rows;
  await db.query("INSERT INTO public.summaries(user_id,title,area,subject) SELECT CASE WHEN n<=500 THEN $1::uuid ELSE $2::uuid END,'Título','Área','Tema' FROM generate_series(1,1000) n",[a,b]);
  await db.query("INSERT INTO public.flashcards(user_id,deck_id,front,back) SELECT $1,$2,'A','B' FROM generate_series(1,50000)",[a,decks[0].id]);
  await db.query("ANALYZE public.flashcards; ANALYZE public.summaries");
  await planos();
  await comandos(await sql("0041_study_sync_indexes"));
  await planos(true);
  await db.query(await sql("0040_private_study_delta"));
  const listar = async (conta, ids = null) => (await leitor.query(
    "SELECT public.study_notebooks($1,$2) AS lista",[conta,ids])).rows[0].lista;
  await assert.rejects(listar(b),{code:"42501"});
  const [padrao] = await listar(a);
  assert.equal(padrao.isDefault,true);
  const original = await consulta(a,"cadernos");
  const questao = (await db.query("SELECT id FROM public.public_questions LIMIT 1")).rows[0].id;
  await leitor.query("INSERT INTO public.question_notebook_items(notebook_id,public_question_id) VALUES($1,$2)",[padrao.id,questao]);
  const vinculo = await consulta(a,"cadernos",original);
  assert.deepEqual(vinculo.itens,[{id:padrao.id,excluir:false}]);
  assert.deepEqual((await listar(a,[padrao.id]))[0].questions,[{questionId:questao}]);
  await leitor.query("DELETE FROM public.question_notebook_items WHERE notebook_id=$1",[padrao.id]);
  assert.equal((await consulta(a,"cadernos",vinculo)).quantidade,1);
  assert.deepEqual((await listar(a,[padrao.id]))[0].questions,[]);
  const respostas = await consulta(a,"respostas");
  await leitor.query("INSERT INTO public.user_answers(question_id,bank,selected,correct) VALUES ($1,'private','A',true)",[questao]);
  assert.deepEqual((await consulta(a,"respostas",respostas)).itens,[]);
  await leitor.query("INSERT INTO public.user_answers(question_id,bank,selected,correct) VALUES ($1,'public','B',false)",[questao]);
  const nova = await consulta(a,"respostas",respostas);
  assert.deepEqual(nova.itens,[{id:questao,excluir:false}]);
  await leitor.query("DELETE FROM public.user_answers WHERE bank='public'");
  assert.deepEqual((await consulta(a,"respostas",nova)).itens,[{id:questao,excluir:true}]);
  const meu = await consulta(a,"meu");
  const privada = (await leitor.query("INSERT INTO public.questions(source,subject,statement) VALUES ('teste','Tema','Texto') RETURNING id")).rows[0].id;
  const criada = await consulta(a,"meu",meu);
  assert.deepEqual(criada.itens,[{id:privada,excluir:false}]);
  await leitor.query("UPDATE public.questions SET note='Nota',highlights=ARRAY['trecho'],attempt='{}' WHERE id=$1",[privada]);
  const editada = await consulta(a,"meu",criada);
  assert.deepEqual(editada.itens,[{id:privada,excluir:false}]);
  await leitor.query("DELETE FROM public.questions WHERE id=$1",[privada]);
  assert.deepEqual((await consulta(a,"meu",editada)).itens,[{id:privada,excluir:true}]);
  const inicial = await consulta(a,"resumos");
  assert.equal(inicial.itens,null);
  const resumo = (await leitor.query("INSERT INTO public.summaries(title,area,subject) VALUES ('T','A','B') RETURNING id")).rows[0].id;
  const gravado = await consulta(a,"resumos",inicial);
  assert.equal(gravado.quantidade,1);
  assert.deepEqual(gravado.itens,[{id:resumo,excluir:false}]);
  const recurso = "comentarios:" + resumo;
  const antes = await consulta(a,recurso);
  const nota = (await leitor.query("INSERT INTO public.summary_comments(summary_id,quote,start_offset,body) VALUES($1,'trecho',0,'teste') RETURNING id",[resumo])).rows[0].id;
  const anotado = await consulta(a,recurso,antes);
  assert.deepEqual(anotado.itens,[{id:nota,excluir:false}]);
  assert.deepEqual((await consulta(a,"comentarios:"+randomUUID(),antes)).itens,[]);
  await leitor.query("UPDATE public.summary_comments SET body='edição' WHERE id=$1",[nota]);
  assert.deepEqual((await consulta(a,recurso,anotado)).itens,[{id:nota,excluir:false}]);
  await definir(b);
  await assert.rejects(consulta(a,recurso,antes),{code:"42501"});
  assert.deepEqual((await consulta(b,recurso,antes)).itens,[]);
  await assert.rejects(consulta(a,"resumos",inicial), {code:"42501"});
  assert.deepEqual((await consulta(b,"resumos",inicial)).itens,[]);
  assert.equal((await leitor.query("SELECT * FROM catalog_sync.owner_changes")).rowCount,0);
  await definir(a);
  await leitor.query("DELETE FROM public.summaries WHERE id=$1",[resumo]);
  assert.deepEqual((await consulta(a,recurso,anotado)).itens,[{id:nota,excluir:true}]);
  assert.deepEqual((await consulta(a,"resumos",gravado)).itens,[{id:resumo,excluir:true}]);
  const baralhos = await consulta(a,"baralhos");
  await leitor.query("UPDATE public.flashcards SET deck_id=$1 WHERE id=(SELECT id FROM public.flashcards LIMIT 1)",[decks[1].id]);
  const alterados = await consulta(a,"baralhos",baralhos);
  assert.deepEqual(alterados.itens.map(i=>i.id).sort(),decks.map(i=>i.id).sort());
  await leitor.query("DELETE FROM public.flashcard_decks WHERE id=$1",[decks[1].id]);
  assert.deepEqual((await consulta(a,"baralhos",alterados)).itens,[{id:decks[1].id,excluir:true}]);
  const base = await consulta(a,"resumos");
  await leitor.query("UPDATE public.summaries SET title='Atualizado' WHERE user_id=auth.uid()");
  assert.equal((await consulta(a,"resumos",base)).quantidade,500);
  await leitor.query("INSERT INTO public.summaries(title,area,subject) VALUES ('T','A','B')");
  assert.equal((await consulta(a,"resumos",base)).itens,null);
  await db.query("TRUNCATE public.summaries, public.summary_comments");
  assert.equal((await consulta(a,"resumos",gravado)).itens,null);
  await comandos(await rollback("0041"));
  await db.query(await rollback("0040"));
  console.log("OK · isolamento entre contas, exclusão, troca de baralho e reversão");
}
