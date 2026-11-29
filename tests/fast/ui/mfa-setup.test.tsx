// @vitest-environment jsdom
//
// T093: the owner's MFA setup form (src/app/owner/mfa/enroll-form.tsx). Owner-approved
// extra (2026-11-28, detail 5). The enrollment reply is a stand-in; Supabase isn't called.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const enroll = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/browser", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/auth/browser")>();
  return {
    ...real,
    createLoginClient: () => ({ auth: { mfa: { enroll, challengeAndVerify: vi.fn() } } }),
  };
});

const { default: EnrollForm } = await import("@/app/owner/mfa/enroll-form");

afterEach(() => {
  cleanup();
  enroll.mockReset();
});

describe("MFA setup form", () => {
  it("shows the QR code and the secret from the enrollment reply", async () => {
    enroll.mockResolvedValue({
      data: {
        id: "factor-1",
        totp: {
          qr_code: "data:image/svg+xml;utf-8,<svg></svg>",
          secret: "MADEUPSECRET123",
          uri: "",
        },
      },
      error: null,
    });
    render(<EnrollForm />);
    fireEvent.click(screen.getByRole("button", { name: "Start setup" }));
    const qr = await screen.findByAltText("QR code for your authenticator app");
    expect(qr.getAttribute("src")).toBe("data:image/svg+xml;utf-8,<svg></svg>");
    expect(screen.getByText("MADEUPSECRET123")).toBeDefined();
    // Owner-approved (2026-11-28): it asks Supabase for an authenticator-app factor.
    expect(enroll).toHaveBeenCalledWith({ factorType: "totp" });
  });
});
