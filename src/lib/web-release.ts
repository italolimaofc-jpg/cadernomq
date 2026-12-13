declare const __CADERNO_WEB_BUILD__: string;

export const WEB_BUILD = typeof __CADERNO_WEB_BUILD__ === "string" ? __CADERNO_WEB_BUILD__ : null;
export const WEB_RELEASE_PATH = "/caderno-web-release.json";

let pendingWrites = 0;
export function trackWebWrite(write: Promise<unknown>) {
  pendingWrites++;
  const settled = () => { pendingWrites--; };
  void write.then(settled, settled);
}

export function hasPendingWebWrite() {
  return pendingWrites > 0;
}
