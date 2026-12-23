const privateKey = /^(?:access_token|token|key|api[_-]?key|auth|signature|sig|x-amz-.*|x-goog-.*|x-ms-.*)$/i;

export function summaryImageSource(value: unknown): string | null {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value.trim())) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || /^\/api\/media\/[0-9a-f-]{36}$/i.test(url.pathname) || /\/storage\/v1\/object\/(?:sign|authenticated)\//i.test(url.pathname)) return null;
    if ([...url.searchParams.keys(), ...new URLSearchParams(url.hash.slice(1)).keys()].some(key => privateKey.test(key))) return null;
    const host = url.hostname.replace(/\.$/, "").toLowerCase();
    if (!host.includes(".") || host.includes(":") || /^\d+(?:\.\d+){3}$/.test(host)
      || /(?:^|\.)(localhost|local|internal)$/.test(host)) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function shortSummaryImageSource(source: string) {
  const characters = Array.from(source);
  return characters.length > 72 ? characters.slice(0, 69).join("") + "..." : source;
}
