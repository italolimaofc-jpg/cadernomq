// @vitest-environment node
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { openLargeZip, parseLargeFlashcardZip, LARGE_ZIP_LIMIT_BYTES } from "../lib/large-zip";
import { pictures } from "../lib/card-media";

const enc = new TextEncoder();
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jhXcAAAAASUVORK5CYII=";
const MiB = 1024 * 1024;
const data = "data:image/png;base64," + png;
function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function file(bytes: Uint8Array<ArrayBuffer>) {
  const blob = new Blob([bytes]);
  const requests: number[] = [];
  return {
    name: "deck.zip",
    size: blob.size,
    requests,
    slice(start = 0, end = blob.size) {
      requests.push(end - start);
      return blob.slice(start, end);
    },
  };
}
async function zipFile(manifest: unknown, descriptor = false) {
  const zip = new JSZip();
  zip.file("pasta/flashcards.json", JSON.stringify(manifest));
  zip.file("pasta/imagens/card.png", png, { base64: true });
  const bytes = new Uint8Array(
    await zip.generateAsync({
      type: "arraybuffer",
      compression: "DEFLATE",
      streamFiles: descriptor,
    }),
  );
  return file(bytes);
}

/** Synthetic sparse ZIP; local records and directory are real bytes at large offsets,
 * while unwritten prefix ranges are virtual. This tests 32-bit/ZIP64 offsets without
 * allocating a multi-gigabyte ArrayBuffer, which the reader must never request. */
function sparseZip(files: { name: string; body: string }[], offset = 0, zip64 = false) {
  type Part = { begin: number; bytes: Uint8Array<ArrayBuffer> };
  const parts: Part[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  const add = (bytes: Uint8Array<ArrayBuffer>) => {
    parts.push({ begin: offset, bytes });
    offset += bytes.length;
  };
  const block = (size: number) => {
    const b = new Uint8Array(size);
    return { b, v: new DataView(b.buffer) };
  };
  for (const item of files) {
    const name = enc.encode(item.name),
      body = enc.encode(item.body),
      crc = crc32(body);
    const localOffset = offset;
    const x = block(30 + name.length + (zip64 ? 20 : 0) + body.length);
    x.v.setUint32(0, 0x04034b50, true);
    x.v.setUint16(4, zip64 ? 45 : 20, true);
    x.v.setUint32(14, crc, true);
    x.v.setUint32(18, zip64 ? 0xffffffff : body.length, true);
    x.v.setUint32(22, zip64 ? 0xffffffff : body.length, true);
    x.v.setUint16(26, name.length, true);
    x.v.setUint16(28, zip64 ? 20 : 0, true);
    x.b.set(name, 30);
    let at = 30 + name.length;
    if (zip64) {
      x.v.setUint16(at, 1, true);
      x.v.setUint16(at + 2, 16, true);
      x.v.setBigUint64(at + 4, BigInt(body.length), true);
      x.v.setBigUint64(at + 12, BigInt(body.length), true);
      at += 20;
    }
    x.b.set(body, at);
    add(x.b);
    const c = block(46 + name.length + (zip64 ? 28 : 0));
    c.v.setUint32(0, 0x02014b50, true);
    c.v.setUint16(4, 20, true);
    c.v.setUint16(6, zip64 ? 45 : 20, true);
    c.v.setUint32(16, crc, true);
    c.v.setUint32(20, zip64 ? 0xffffffff : body.length, true);
    c.v.setUint32(24, zip64 ? 0xffffffff : body.length, true);
    c.v.setUint16(28, name.length, true);
    c.v.setUint16(30, zip64 ? 28 : 0, true);
    c.v.setUint32(42, zip64 ? 0xffffffff : localOffset, true);
    c.b.set(name, 46);
    if (zip64) {
      const extra = 46 + name.length;
      c.v.setUint16(extra, 1, true);
      c.v.setUint16(extra + 2, 24, true);
      c.v.setBigUint64(extra + 4, BigInt(body.length), true);
      c.v.setBigUint64(extra + 12, BigInt(body.length), true);
      c.v.setBigUint64(extra + 20, BigInt(localOffset), true);
    }
    central.push(c.b);
  }
  const directory = offset;
  for (const bytes of central) add(bytes);
  const directorySize = offset - directory;
  if (zip64) {
    const zip64Offset = offset;
    const z = block(56);
    z.v.setUint32(0, 0x06064b50, true);
    z.v.setBigUint64(4, 44n, true);
    z.v.setUint16(12, 45, true);
    z.v.setUint16(14, 45, true);
    z.v.setBigUint64(24, BigInt(files.length), true);
    z.v.setBigUint64(32, BigInt(files.length), true);
    z.v.setBigUint64(40, BigInt(directorySize), true);
    z.v.setBigUint64(48, BigInt(directory), true);
    add(z.b);
    const loc = block(20);
    loc.v.setUint32(0, 0x07064b50, true);
    loc.v.setBigUint64(8, BigInt(zip64Offset), true);
    loc.v.setUint32(16, 1, true);
    add(loc.b);
  }
  const e = block(22);
  e.v.setUint32(0, 0x06054b50, true);
  e.v.setUint16(8, zip64 ? 0xffff : files.length, true);
  e.v.setUint16(10, zip64 ? 0xffff : files.length, true);
  e.v.setUint32(12, zip64 ? 0xffffffff : directorySize, true);
  e.v.setUint32(16, zip64 ? 0xffffffff : directory, true);
  add(e.b);
  const requests: number[] = [];
  return {
    name: "sparse.zip",
    size: offset,
    parts,
    requests,
    slice(begin = 0, end = offset) {
      const size = end - begin;
      requests.push(size);
      if (size > 64 * MiB) throw Error("unexpected oversized slice");
      const buf = new Uint8Array(size);
      for (const part of parts) {
        const left = Math.max(begin, part.begin),
          right = Math.min(end, part.begin + part.bytes.length);
        if (right > left)
          buf.set(part.bytes.subarray(left - part.begin, right - part.begin), left - begin);
      }
      return new Blob([buf]);
    },
  };
}
describe("ZIP por acesso aleatório", () => {
  it("lê STORE em ZIP esparso de 120 MiB sem leitura integral", async () => {
    const archive = sparseZip([{ name: "flashcards.json", body: "hello" }], 120 * MiB);
    expect(archive.size).toBeGreaterThan(100 * MiB);
    const zip = await openLargeZip(archive);
    expect(zip.entries.get("flashcards.json")).toMatchObject({ size: 5, dir: false });
    expect(new TextDecoder().decode(await zip.read("flashcards.json", 5))).toBe("hello");
    expect(Math.max(...archive.requests)).toBeLessThan(67 * 1024);
    expect(zip.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect((await openLargeZip(archive)).fingerprint).toBe(zip.fingerprint);
    await expect(zip.read("flashcards.json", 4)).rejects.toThrow(/limite/);
  });
  it("lê ZIP64 com offsets próximos de 4 GiB e rejeita volume maior", async () => {
    const archive = sparseZip(
      [{ name: "media", body: "bytes" }],
      LARGE_ZIP_LIMIT_BYTES - 4096,
      true,
    );
    const zip = await openLargeZip(archive);
    expect(archive.size).toBeLessThan(LARGE_ZIP_LIMIT_BYTES);
    expect(new TextDecoder().decode(await zip.read("media", 5))).toBe("bytes");
    expect(Math.max(...archive.requests)).toBeLessThan(67 * 1024);
    await expect(openLargeZip({ ...archive, size: LARGE_ZIP_LIMIT_BYTES + 1 })).rejects.toThrow(
      /4 GiB/,
    );
  });
  it("lê ZIP real DEFLATE com e sem descritor de dados", async () => {
    for (const descriptor of [false, true]) {
      const archive = await zipFile({ cards: [{ front: "a", back: "b" }] }, descriptor);
      const zip = await openLargeZip(archive);
      const result = JSON.parse(
        new TextDecoder().decode(await zip.read("pasta/flashcards.json", MiB)),
      );
      expect(result.cards[0]).toEqual({ front: "a", back: "b" });
    }
  });
  it("rejeita CRC incorreto, cabeçalho divergente, duplicados e travessia", async () => {
    const badCrc = sparseZip([{ name: "abc", body: "abcd" }]);
    badCrc.parts[0]!.bytes[33] = badCrc.parts[0]!.bytes[33]! ^ 1;
    const zip = await openLargeZip(badCrc);
    await expect(zip.read("abc", 20)).rejects.toThrow(/CRC32/);
    const badHeader = sparseZip([{ name: "abc", body: "abcd" }]);
    badHeader.parts[0]!.bytes[30] = badHeader.parts[0]!.bytes[30]! ^ 1;
    await expect((await openLargeZip(badHeader)).read("abc", 20)).rejects.toThrow(/nome local/);
    for (const names of [["../a"], ["a\\b"], ["/a"], ["a", "a"], ["a", "a/b"], ["é", "e\u0301"]]) {
      const z = sparseZip(names.map((name) => ({ name, body: "x" })));
      await expect(openLargeZip(z)).rejects.toThrow(/ZIP inválido/);
    }
  });

  it("recusa criptografia, diretório forjado e descompressão além do tamanho declarado", async () => {
    const encrypted = sparseZip([{ name: "arquivo", body: "abc" }]);
    new DataView(encrypted.parts[1]!.bytes.buffer).setUint16(8, 1, true);
    await expect(openLargeZip(encrypted)).rejects.toThrow(/proteção/);
    const directory = sparseZip([{ name: "arquivo", body: "abc" }]);
    new DataView(directory.parts.at(-1)!.bytes.buffer).setUint32(12, 65 * MiB, true);
    await expect(openLargeZip(directory)).rejects.toThrow(/diretório central/);
    const bomb = new JSZip();
    bomb.file("arquivo", "A".repeat(MiB));
    const raw = new Uint8Array(
      await bomb.generateAsync({ type: "arraybuffer", compression: "DEFLATE" }),
    );
    const v = new DataView(raw.buffer);
    const start = v.getUint32(raw.length - 22 + 16, true);
    v.setUint32(start + 24, 1, true);
    v.setUint32(22, 1, true);
    const zip = await openLargeZip(file(raw));
    await expect(zip.read("arquivo", 10)).rejects.toThrow(/expandiu/);
  });
});
describe("Importação de ZIP grande em lotes", () => {
  it("limita referências, mantém imagens e conta duplicados e ignorados cumulativamente", async () => {
    const cards = Array.from({ length: 150 }, (_, i) => ({
      front: "Pergunta " + i,
      back: "Resposta",
      front_images: ["imagens/card.png"],
      back_images: ["imagens/card.png"],
    }));
    const archive = await zipFile({
      deck: "Prova",
      cards: [
        ...cards,
        cards[0],
        { front: "Inválido", back: "R", image: "../x.png", image_side: "back" },
        { front: "Ausente", back: "R", image: "imagens/missing.png", image_side: "front" },
      ],
    });
    const parsed = await parseLargeFlashcardZip(archive);
    expect(parsed.total).toBe(153);
    expect(parsed.deck).toBe("Prova");
    expect(parsed.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    const first = await parsed.batches.next();
    expect(first.done).toBe(false);
    if (first.done) throw Error("missing batch");
    expect(first.value.deck.cards).toHaveLength(150);
    expect(first.value.processed).toBe(150);
    expect(first.value.skipped).toBe(0);
    expect(pictures(first.value.deck.cards[0]!, "front")).toEqual([data]);
    const final = await parsed.batches.next();
    expect(final.done).toBe(false);
    if (final.done) throw Error("missing final batch");
    expect(final.value.deck.cards).toEqual([]);
    expect(final.value.processed).toBe(153);
    expect(final.value.skipped).toBe(3);
    expect(final.value.reasons).toEqual({
      duplicado: 1,
      "cartão inválido": 1,
      "imagem ausente": 1,
    });
    expect((await parsed.batches.next()).done).toBe(true);
  });
  it("divide texto grande por cota de bytes e cancela sem ler próximos lotes", async () => {
    const cards = Array.from({ length: 15 }, (_, i) => ({
      front: "P" + i,
      back: "x".repeat(900_000),
    }));
    const archive = await zipFile({ cards });
    const parsed = await parseLargeFlashcardZip(archive);
    const first = await parsed.batches.next();
    if (first.done) throw Error("missing batch");
    expect(first.value.processed).toBeGreaterThan(0);
    expect(first.value.processed).toBeLessThan(cards.length);
    expect(first.value.deck.cards.reduce((sum, c) => sum + c.back.length, 0)).toBeLessThanOrEqual(
      12 * MiB,
    );
    const reads = archive.requests.length;
    await parsed.batches.return(undefined);
    expect(archive.requests).toHaveLength(reads);
  });
});
