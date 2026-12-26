export type AndroidDownload = { apk: string; version: string };

export function androidBrowserDownload(manifest: unknown): AndroidDownload | null {
  if (typeof manifest !== "object" || !manifest) return null;
  if (import.meta.env["VITE_CADERNO_LOCAL"] === "1") {
    const { apk, version } = manifest as Record<string, unknown>;
    if (apk !== '/downloads/caderno-local.apk' || typeof version !== 'string' || !/^\d+(\.\d+){0,3}$/.test(version)) return null;
    return { apk, version };
  }
  const { driveFileId, version } = manifest as Record<string, unknown>;
  if (typeof driveFileId !== "string" || !/^[A-Za-z0-9_-]{10,128}$/.test(driveFileId) ||
      typeof version !== "string" || !/^\d+(\.\d+){0,3}$/.test(version)) return null;
  const apk = new URL("https://drive.usercontent.google.com/download");
  apk.search = new URLSearchParams({ id: driveFileId, export: "download", confirm: "t" }).toString();
  return { apk: apk.toString(), version };
}
