import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { androidBrowserDownload } from "../lib/android-browser-download";
import { androidUpdate } from "../lib/android-update";

const readManifest = (name: string) =>
  JSON.parse(readFileSync(`public/downloads/${name}.json`, "utf8"));

describe("Android downloads by distribution channel", () => {
  it("points the browser to the direct APK for the mobile release", () => {
    const release = readManifest("android-mobile");
    expect(androidBrowserDownload(release)).toEqual({
      apk: `https://drive.usercontent.google.com/download?id=${release.driveFileId}&export=download&confirm=t`,
      version: release.version,
    });
  });

  it("rejects an arbitrary URL, invalid version or legacy manifest", () => {
    expect(androidBrowserDownload({ driveFileId: "https://example.com/app.apk", version: "1.0.0" })).toBeNull();
    expect(androidBrowserDownload({ ...readManifest("android-mobile"), version: "<html>" })).toBeNull();
    expect(androidBrowserDownload(readManifest("android"))).toBeNull();
  });

  it("does not offer the separate app as a legacy update", () => {
    const installed = { id: "com.cadernomq.app", build: "3" };
    expect(androidUpdate(readManifest("android-mobile"), installed)).toBeNull();
    expect(androidUpdate(readManifest("android"), installed)).toBeNull();
  });
});
