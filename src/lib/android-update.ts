const APK_PATH = /^\/downloads\/caderno-android-[a-z0-9][a-z0-9._-]*\.apk$/i;
const VERSION_NAME = /^\d+(\.\d+){0,3}$/;
export const ANDROID_APP_ID = "com.cadernomq.app";
export type AndroidRelease = { apk: string; version: string; versionCode: number };
export function androidUpdate(manifest: unknown, installed: { id: string; build: string }): AndroidRelease | null {
  if (installed.id !== ANDROID_APP_ID || !/^\d+$/.test(installed.build) || !manifest || typeof manifest !== "object") return null;
  const build = Number(installed.build);
  const { apk, version, versionCode } = manifest as Partial<AndroidRelease>;
  if (typeof apk !== "string" || !APK_PATH.test(apk) || typeof version !== "string" || !VERSION_NAME.test(version) ||
      typeof versionCode !== "number" || !Number.isSafeInteger(versionCode) || !Number.isSafeInteger(build) ||
      versionCode > 2_147_483_647 || build <= 0 || versionCode <= build) return null;
  return { apk, version, versionCode };
}
