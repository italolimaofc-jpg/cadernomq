// @vitest-environment jsdom
import { describe, expect, test, vi } from "vitest";
import initSqlJs from "sql.js";
import JSZip from "jszip";
import { parseAnkiPackage } from "../lib/anki-package";
vi.mock("../lib/flashcard-zip", () => ({ validateDecode: async () => undefined }));

const load = () => initSqlJs();
const enc = new TextEncoder();
const bytes = (text: string) => enc.encode(text);
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));
function v(n: number): Uint8Array {
  const result: number[] = [];
  do {
    const next = n & 127;
    n >>>= 7;
    result.push(next | (n ? 128 : 0));
  } while (n);
  return Uint8Array.from(result);
}
const field = (n: number, data: Uint8Array) => concat(v(n * 8 + 2), v(data.length), data);
// Valid, uncompressed Zstandard frame encoded independently for tests.
function zstd(data: Uint8Array) {
  const len = data.length;
  const header = Uint8Array.from([
    40,
    181,
    47,
    253,
    160,
    len & 255,
    (len >> 8) & 255,
    (len >> 16) & 255,
    (len >> 24) & 255,
  ]);
  const chunks: Uint8Array[] = [header];
  for (let i = 0; i < len || i === 0; i += 65536) {
    const part = data.subarray(i, i + 65536),
      h = (part.length << 3) | (i + 65536 >= len ? 1 : 0);
    chunks.push(Uint8Array.from([h & 255, (h >> 8) & 255, (h >> 16) & 255]), part);
  }
  return concat(...chunks);
}
const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/HMsAAAAASUVORK5CYII=",
    "base64",
  ),
);
async function fixture(modern = false, malicious = false) {
  const SQL = await load(),
    db = new SQL.Database();
  db.run(
    "CREATE TABLE cards(id integer primary key,nid integer,did integer,ord integer,odid integer); CREATE TABLE notes(id integer primary key,mid integer,tags text,flds text);",
  );
  const templates = [{ ord: 0, qfmt: "{{Front}}", afmt: "{{FrontSide}}<hr>{{Back}}" }];
  const models = {
    10: {
      type: 0,
      flds: [
        { ord: 0, name: "Front" },
        { ord: 1, name: "Back" },
      ],
      tmpls: templates,
    },
    20: {
      type: 1,
      flds: [
        { ord: 0, name: "Text" },
        { ord: 1, name: "Extra" },
      ],
      tmpls: [{ ord: 0, qfmt: "{{cloze:Text}}", afmt: "{{cloze:Text}}<br>{{Extra}}" }],
    },
  };
  if (modern) {
    db.run(
      "CREATE TABLE decks(id integer,name text); CREATE TABLE notetypes(id integer,config blob); CREATE TABLE fields(ntid integer NOT NULL,ord integer NOT NULL,name text NOT NULL COLLATE NOCASE, PRIMARY KEY(ntid,ord)) WITHOUT ROWID; CREATE TABLE templates(ntid integer,ord integer,config blob)",
    );
    db.run("INSERT INTO decks VALUES(1,'Med'),(2,'Med'||char(31)||'Sub')");
    for (const [id, m] of Object.entries(models)) {
      db.run("INSERT INTO notetypes VALUES(?,?)", [Number(id), Uint8Array.from([8, m.type])]);
      for (const f of m.flds)
        db.run("INSERT INTO fields VALUES(?,?,?)", [Number(id), f.ord, f.name]);
      for (const t of m.tmpls)
        db.run("INSERT INTO templates VALUES(?,?,?)", [
          Number(id),
          t.ord,
          concat(field(1, bytes(t.qfmt)), field(2, bytes(t.afmt))),
        ]);
    }
  } else {
    db.run("CREATE TABLE col(models text,decks text)");
    db.run("INSERT INTO col VALUES(?,?)", [
      JSON.stringify(models),
      JSON.stringify({ 1: { name: "Med" }, 2: { name: "Med::Sub" } }),
    ]);
  }
  const note = (
    id: number,
    mid: number,
    deck: number,
    ord: number,
    tag: string,
    ...fields: string[]
  ) => {
    db.run("INSERT INTO notes VALUES(?,?,?,?)", [id, mid, tag, fields.join("\x1f")]);
    db.run("INSERT INTO cards VALUES(?,?,?,?,0)", [id, id, deck, ord]);
  };
  note(1, 10, 1, 0, "a b", "What?<img src='x.png'>", "Answer");
  note(2, 10, 1, 0, "a c", "What?<img src='x.png'>", "Answer");
  note(3, 20, 2, 0, "c", "This is {{c1::one::hint}} and {{c2::two}}.", "Extra");
  note(4, 20, 2, 1, "c", "This is {{c1::one::hint}} and {{c2::two}}.", "Extra");
  note(5, 10, 2, 0, "d", "[sound:x.mp3]", "Answer");
  if (malicious) note(6, 10, 2, 0, "e", "<img src='https://example.invalid/a.png'>", "Answer");
  if (modern)
    db.run(
      "PRAGMA writable_schema=ON; UPDATE sqlite_schema SET sql=replace(sql,'COLLATE NOCASE','COLLATE unicase') WHERE name='fields'; PRAGMA writable_schema=RESET;",
    );
  const zip = new JSZip(),
    data = db.export();
  db.close();
  if (modern) {
    zip.file("collection.anki21b", zstd(data));
    zip.file("collection.anki2", "dummy");
    zip.file("meta", Uint8Array.of(8, 3));
    zip.file("media", zstd(field(1, concat(field(1, bytes("x.png")), v(16), v(png.length)))));
    zip.file("0", zstd(png));
  } else {
    zip.file("collection.anki2", data);
    zip.file("media", JSON.stringify({ 0: "x.png" }));
    zip.file("0", png);
  }
  const archive = await zip.generateAsync({ type: "arraybuffer" });
  return { name: "fixture.apkg", size: archive.byteLength, arrayBuffer: async () => archive };
}
describe("Anki package", () => {
  for (const modern of [false, true])
    test(
      "imports images, deduplicates and preserves subdecks and cloze (" +
        (modern ? "modern" : "legacy") +
        ")",
      async () => {
        const preview = await parseAnkiPackage(await fixture(modern, true), load);
        expect(preview.total).toBe(6);
        expect(preview.duplicates).toBe(1);
        expect(preview.skipped).toBe(2);
        expect(preview.decks.map((d) => d.deck)).toEqual(["Med", "Med::Sub"]);
        expect(preview.decks[0]!.cards[0]).toMatchObject({
          front: "What?",
          back: "Answer",
          tags: ["a", "b", "c"],
        });
        expect(preview.decks[0]!.cards[0]!.front_images?.[0]).toMatch(/^data:image\/png;base64,/);
        expect(preview.decks[1]!.cards.map((c) => c.front)).toEqual([
          "This is [hint] and two.",
          "This is one and […].",
        ]);
        expect(preview.decks[1]!.cards.map((c) => c.back)).toEqual([
          "This is one and two.\nExtra",
          "This is one and two.\nExtra",
        ]);
      },
    );
  test("rejects malformed archive and path traversal", async () => {
    await expect(
      parseAnkiPackage(
        { name: "bad.apkg", size: 0, arrayBuffer: async () => new ArrayBuffer(0) },
        load,
      ),
    ).rejects.toThrow();
    const zip = new JSZip();
    zip.file("../collection.anki2", "bad");
    const data = await zip.generateAsync({ type: "arraybuffer" });
    await expect(
      parseAnkiPackage(
        { name: "bad.apkg", size: data.byteLength, arrayBuffer: async () => data },
        load,
      ),
    ).rejects.toThrow();
  });
  test("does not fall back to dummy DB in a malformed modern package", async () => {
    const f = await fixture(true),
      zip = await JSZip.loadAsync(await f.arrayBuffer());
    zip.file("collection.anki21b", Uint8Array.of(40, 181, 47, 253, 160, 255, 255, 255, 255));
    const data = await zip.generateAsync({ type: "arraybuffer" });
    await expect(
      parseAnkiPackage(
        { name: "bad.apkg", size: data.byteLength, arrayBuffer: async () => data },
        load,
      ),
    ).rejects.toThrow();
  });
});
