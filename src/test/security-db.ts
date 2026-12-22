import { readFile } from "node:fs/promises";
import type { PGlite } from "@electric-sql/pglite";

// Importador da 0029 e compartilhamento com imagens da 0034, sem a biblioteca descontinuada.
export async function setupSecurityDb(db: PGlite) {
  await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; grant usage on schema auth to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
create schema storage;
create table storage.objects(bucket_id text, name text, primary key(bucket_id,name));
`);
  for (const tag of [
    "0000_profiles_and_questions",
    "0001_add_area",
    "0005_public_bank_roles_answers",
    "0008_create_flashcards_module",
    "0009_question_reports",
    "0010_flashcard_image_side",
    "0011_ai_usage_guard",
    "0015_summaries",
    "0016_community_decks_duplicates",
    "0024_image_flashcard_decks",
    "0025_multiple_flashcard_deck_images",
    "0029_study_kits",
    "0034_study_kit_shared_images",
  ])
    await db.exec(
      await readFile(new URL(`../../drizzle/migrations/${tag}.sql`, import.meta.url), "utf8"),
    );
}

export async function migrateSecurity(db: PGlite) {
  await db.exec(
    await readFile(
      new URL("../../drizzle/migrations/0035_security_permissions.sql", import.meta.url),
      "utf8",
    ),
  );
}
