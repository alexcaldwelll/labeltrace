// @vitest-environment jsdom
//
// T052: the login page (src/app/login/page.tsx). Owner-approved extra (2026-11-28,
// detail 8). T093: the 6-digit code step (owner-approved extras, detail 4). The Supabase
// sign-in client and the page change are stand-ins, so nothing is sent anywhere.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  mfa: {
    getAuthenticatorAssuranceLevel: vi.fn(),
    listFactors: vi.fn(),
    challengeAndVerify: vi.fn(),
  },
}));
const goTo = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/browser", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/auth/browser")>();
  return { ...real, createLoginClient: () => ({ auth }), goTo };
});

const { default: LoginPage } = await import("@/app/login/page");
const { CODE_FAILED, safeNextPath, SIGN_IN_FAILED } = await import("@/lib/auth/browser");

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function signInWithPassword() {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.com" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pw" } });
  fireEvent.submit(screen.getByRole("button", { name: "Sign in" }));
}

describe("login page", () => {
  it("has email and password fields", () => {
    render(<LoginPage />);
    expect(screen.getByLabelText("Email")).toHaveProperty("type", "email");
    expect(screen.getByLabelText("Password")).toHaveProperty("type", "password");
  });

  it("a failed sign-in shows the one message", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: { message: "Invalid login credentials" } });
    render(<LoginPage />);
    signInWithPassword();
    expect((await screen.findByRole("alert")).textContent).toBe(SIGN_IN_FAILED);
    expect(SIGN_IN_FAILED).toBe("Email or password is wrong.");
  });

  it("an outside next address goes to /", () => {
    expect(safeNextPath("//evil.com")).toBe("/");
  });
});

// Owner-approved extras (2026-11-28, T093 detail 4).
describe("login page: the 6-digit code step (T093)", () => {
  it("the code step appears when an authenticator exists", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal2" },
      error: null,
    });
    render(<LoginPage />);
    signInWithPassword();
    expect(await screen.findByLabelText("6-digit code from your authenticator app")).toBeDefined();
    expect(goTo).not.toHaveBeenCalled();
  });

  it("a wrong code shows the one message", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal2" },
      error: null,
    });
    auth.mfa.listFactors.mockResolvedValue({ data: { totp: [{ id: "f1" }] }, error: null });
    auth.mfa.challengeAndVerify.mockResolvedValue({ error: { message: "Invalid TOTP code" } });
    render(<LoginPage />);
    signInWithPassword();
    const codeBox = await screen.findByLabelText("6-digit code from your authenticator app");
    fireEvent.change(codeBox, { target: { value: "000000" } });
    fireEvent.submit(screen.getByRole("button", { name: "Continue" }));
    expect((await screen.findByRole("alert")).textContent).toBe(CODE_FAILED);
    expect(CODE_FAILED).toBe("That code didn't work. Try again.");
    expect(goTo).not.toHaveBeenCalled();
  });

  it("no code step for a reviewer with no authenticator", async () => {
    auth.signInWithPassword.mockResolvedValue({ error: null });
    auth.mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal1" },
      error: null,
    });
    render(<LoginPage />);
    signInWithPassword();
    await vi.waitFor(() => expect(goTo).toHaveBeenCalledWith("/"));
    expect(screen.queryByLabelText("6-digit code from your authenticator app")).toBeNull();
  });
});
