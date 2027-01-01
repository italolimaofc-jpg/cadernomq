// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const sql = (name: string) =>
  readFileSync(new URL("../../drizzle/migrations/" + name, import.meta.url), "utf8");
const owner = "10000000-0000-4000-8000-000000000001",
  other = "20000000-0000-4000-8000-000000000002";
const id = "30000000-0000-4000-8000-000000000003",
  card = "40000000-0000-4000-8000-000000000004";
it("persiste caminho sob RLS owner-only, inclusive baralho publicado; retomada conserva cartões, revisões e vínculos", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT current_setting('request.uid',true)::uuid$$; GRANT USAGE ON SCHEMA auth TO authenticated;",
    );
    await db.exec(sql("0008_create_flashcards_module.sql"));
    await db.exec(
      "ALTER TABLE flashcard_decks ADD COLUMN is_public boolean NOT NULL DEFAULT false; CREATE POLICY public_visible ON flashcard_decks FOR SELECT TO authenticated USING(is_public);",
    );
    await db.exec(sql("0092_flashcard_deck_hierarchy.sql"));
    await db.exec("SET ROLE authenticated; SET request.uid='" + owner + "';");
    const prepare = (deckId: string, path: string[], name = "Asma", area = "Pediatria") =>
      db.query("SELECT public.prepare_flashcard_deck_path($1::uuid,$2,$3,'Asma',$4::text[])", [
        deckId,
        name,
        area,
        path,
      ]);
    expect((await prepare(id, ["Coleção", "Asma"])).rows).toHaveLength(1);
    await db.query(
      "INSERT INTO flashcards(id,deck_id,front,back,area,subject,reps) VALUES($1,$2,'Pergunta','Resposta','Pediatria','Asma',4)",
      [card, id],
    );
    await db.query("INSERT INTO flashcard_reviews(card_id,rating) VALUES($1,'sei')", [card]);
    await prepare(id, ["Outro caminho"], "Outro nome", "Cardiologia");
    expect(
      (await db.query("SELECT name,area,subject FROM flashcard_decks WHERE id=$1", [id])).rows,
    ).toEqual([{ name: "Asma", area: "Pediatria", subject: "Asma" }]);
    expect(
      (await db.query("SELECT path FROM flashcard_deck_paths WHERE deck_id=$1", [id])).rows,
    ).toEqual([{ path: ["Coleção", "Asma"] }]);
    expect(
      (await db.query("SELECT id,reps,area,subject FROM flashcards WHERE id=$1", [card])).rows,
    ).toEqual([{ id: card, reps: 4, area: "Pediatria", subject: "Asma" }]);
    expect(
      (await db.query("SELECT card_id FROM flashcard_reviews WHERE card_id=$1", [card])).rows,
    ).toHaveLength(1);
    await db.query("UPDATE flashcard_decks SET is_public=true WHERE id=$1", [id]);
    await db.exec("SET request.uid='" + other + "';");
    expect((await db.query("SELECT id FROM flashcard_decks WHERE id=$1", [id])).rows).toHaveLength(
      1,
    );
    expect(
      (await db.query("SELECT path FROM flashcard_deck_paths WHERE deck_id=$1", [id])).rows,
    ).toEqual([]);
    await expect(prepare(id, ["Roubo"])).rejects.toThrow();
    await expect(
      db.query("INSERT INTO flashcard_deck_paths(deck_id,path) VALUES($1,ARRAY['invasão'])", [id]),
    ).rejects.toThrow();
    await db.exec("SET request.uid='" + owner + "';");
    const invalid = "50000000-0000-4000-8000-000000000005";
    await expect(prepare(invalid, [])).rejects.toThrow();
    expect((await db.query("SELECT id FROM flashcard_decks WHERE id=$1", [invalid])).rows).toEqual(
      [],
    );
    expect(
      (await db.query("SELECT path FROM flashcard_deck_paths WHERE deck_id=$1", [id])).rows,
    ).toEqual([{ path: ["Coleção", "Asma"] }]);
  } finally {
    await db.close();
  }
}, 30000);
