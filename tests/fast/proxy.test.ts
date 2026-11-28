// The sign-in proxy (src/proxy.ts; T052), owner-requested test (2026-11-28, T093 PR).
//
// 1. Which paths it runs on, checked with Next.js's own matcher test helper: the public
//    question page (/) and /api/ask never match, so the proxy never runs there and never
//    touches their cookies. The sign-in, review, and owner paths do match.
// 2. On a matching path it asks the auth server who is signed in (which refreshes the
//    sign-in when needed) and copies any refreshed cookies onto the reply. The Supabase
//    client is a stand-in, so nothing is sent anywhere.
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const getUser = vi.hoisted(() => vi.fn());
vi.mock("@supabase/ssr", () => ({
  createServerClient: (
    _url: string,
    _key: string,
    options: {
      cookies: {
        setAll: (
          cookies: { name: string; value: string; options: object }[],
          headers: Record<string, string>,
        ) => void;
      };
    },
  ) => ({
    auth: {
      getUser: async () => {
        getUser();
        // Pretend the auth server sent back a refreshed sign-in cookie.
        options.cookies.setAll([{ name: "sb-test-auth-token", value: "refreshed", options: {} }], {
          "Cache-Control": "private, no-store",
        });
        return { data: { user: null }, error: null };
      },
    },
  }),
}));

const { config, proxy } = await import("@/proxy");

afterEach(() => {
  vi.unstubAllEnvs();
  getUser.mockReset();
});

const matches = (path: string) =>
  unstable_doesMiddlewareMatch({ config, url: `http://localhost:3000${path}` });

describe("which paths the proxy runs on", () => {
  it.each(["/", "/api/ask"])("%s passes through: the proxy never runs", (path) => {
    expect(matches(path)).toBe(false);
  });

  it.each(["/login", "/review/x", "/owner/x", "/api/review/x", "/api/owner/x"])(
    "%s goes through the refresh",
    (path) => {
      expect(matches(path)).toBe(true);
    },
  );
});

describe("the refresh on a matching path", () => {
  it("asks the auth server who is signed in, and copies refreshed cookies onto the reply", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "public-test-key");
    const response = await proxy(new NextRequest("http://localhost:3000/login"));
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(response.cookies.get("sb-test-auth-token")?.value).toBe("refreshed");
  });
});
