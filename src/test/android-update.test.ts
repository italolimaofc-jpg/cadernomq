import { describe, expect, it } from "vitest";
import { androidUpdate } from "../lib/android-update";

const installed = { id: "com.cadernomq.app", build: "1" };
const manifest = { apk: "/downloads/caderno-android-1.1.apk", version: "1.1", versionCode: 2 };
describe("avisos do APK Android", () => {
  it("avisa para uma versão mais recente", () => expect(androidUpdate(manifest, installed)).toEqual(manifest));
  it("não avisa na mesma versão ou no downgrade", () => {
    expect(androidUpdate(manifest, { ...installed, build: "2" })).toBeNull();
    expect(androidUpdate(manifest, { ...installed, build: "3" })).toBeNull();
  });
  it("compara o código numérico e não a versão exibida", () => {
    expect(androidUpdate({ ...manifest, versionCode: 10 }, { ...installed, build: "9" })).not.toBeNull();
  });
  it("não aceita outra origem, pacote, versão inválida ou metadados ausentes", () => {
    for (const apk of ["https://example.com/downloads/caderno-android-1.1.apk", "//example.com/a.apk", "/downloads/caderno-android-a.apk?other=1", "/downloads/../abc.apk"]) {
      expect(androidUpdate({ ...manifest, apk }, installed)).toBeNull();
    }
    for (const versionCode of [undefined, "2", 1, NaN, 2.5, 2_147_483_648]) {
      expect(androidUpdate({ ...manifest, versionCode }, installed)).toBeNull();
    }
    expect(androidUpdate(manifest, { ...installed, id: "other.app" })).toBeNull();
    expect(androidUpdate(manifest, { ...installed, build: "" })).toBeNull();
  });
});
