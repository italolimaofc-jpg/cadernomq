import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { androidBrowserDownload } from "../lib/android-browser-download";
import { androidUpdate } from "../lib/android-update";

const readManifest = (name: string) =>
  JSON.parse(readFileSync(`public/downloads/${name}.json`, "utf8"));

describe("Android downloads by distribution channel", () => {
  beforeEach(() => { vi.stubEnv("VITE_CADERNO_LOCAL", "0"); });
  afterEach(() => { vi.unstubAllEnvs(); });
  it("accepts only the local APK path in the self-hosted distribution", () => {
    vi.stubEnv("VITE_CADERNO_LOCAL", "1");
    expect(androidBrowserDownload({ apk: "/downloads/caderno-local.apk", version: "1.0.13" })).toEqual({ apk: "/downloads/caderno-local.apk", version: "1.0.13" });
    expect(androidBrowserDownload({ apk: "https://example.invalid/downloads/caderno-local.apk", version: "1.0.13" })).toBeNull();
    expect(androidBrowserDownload({ apk: "/downloads/caderno-local.apk", version: "<html>" })).toBeNull();
    expect(androidBrowserDownload(readManifest("android-mobile"))).toBeNull();
  });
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
