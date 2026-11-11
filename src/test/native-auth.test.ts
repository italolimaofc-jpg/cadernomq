import { describe, it, expect, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { parseDeepLink, buildDeepLink } from "@/lib/native-auth";

describe("parseDeepLink", () => {
  it("reads tokens from the hash", () => {
    expect(parseDeepLink(buildDeepLink("a1", "r1"))).toEqual({ access_token: "a1", refresh_token: "r1" });
  });
  it("reads tokens from the query string", () => {
    expect(parseDeepLink("cadernomq://auth-callback?access_token=a2&refresh_token=r2")).toEqual({ access_token: "a2", refresh_token: "r2" });
  });
  it("rejects other schemes and missing tokens", () => {
    expect(parseDeepLink("https://x.com#access_token=a&refresh_token=r")).toBeNull();
    expect(parseDeepLink("cadernomq://auth-callback#access_token=a")).toBeNull();
  });
});
