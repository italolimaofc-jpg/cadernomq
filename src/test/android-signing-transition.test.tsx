import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AndroidDownloadBanner } from "@/components/AndroidDownloadBanner";
import { androidBrowserDownload } from "@/lib/android-browser-download";

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => false } }));
const release = { apk: "/downloads/caderno-local.apk", version: "1.0.8", requiresReinstall: true };
const base = "caderno:android-download-dismissed";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Android signing transition", () => {
  it("keeps the ordinary download and dismiss action without a reinstall alert", async () => {
    vi.stubEnv("VITE_CADERNO_LOCAL", "1");
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Android");
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width") }));
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      headers: { get: () => "application/json" },
      json: async () => release,
    })));
    const view = render(<AndroidDownloadBanner />);
    expect(await screen.findByRole("link", { name: "Baixar APK" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("link", { name: "Baixar APK" })).toHaveAttribute("href", release.apk);
    fireEvent.click(screen.getByRole("button", { name: "Dispensar aviso do app Android" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(Number(window.localStorage.getItem(base))).toBeGreaterThan(Date.now());
    view.unmount();
  });
  it("ignores reinstall metadata while keeping the validated existing URL", () => {
    vi.stubEnv("VITE_CADERNO_LOCAL", "1");
    expect(androidBrowserDownload(release)).toEqual({ apk: release.apk, version: release.version });
    expect(androidBrowserDownload({ ...release, requiresReinstall: "true" })).toEqual({ apk: release.apk, version: release.version });
    expect(androidBrowserDownload({ ...release, apk: "https://other.invalid/a.apk" })).toBeNull();
  });
});