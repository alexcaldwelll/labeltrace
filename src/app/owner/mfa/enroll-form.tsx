"use client";

// T093: the browser part of the owner's MFA setup (src/app/owner/mfa/page.tsx).
//
// It asks Supabase for a new authenticator (enroll), shows its QR code and secret,
// and confirms it with one 6-digit code (challengeAndVerify). The secret is shown here
// once and is never logged or saved by the app. Uses only the public key.
import { useRef, useState } from "react";

import { CODE_FAILED, createLoginClient } from "@/lib/auth/browser";

type LoginClient = ReturnType<typeof createLoginClient>;
type Enrollment = { factorId: string; qrCode: string; secret: string };

export const SETUP_FAILED = "Setup didn't start. Please try again.";
export const SETUP_DONE = "Your authenticator app is set up.";

export default function EnrollForm() {
  const client = useRef<LoginClient | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  function mfa() {
    client.current ??= createLoginClient();
    return client.current.auth.mfa;
  }

  async function start() {
    setBusy(true);
    setMessage(null);
    try {
      const { data, error } = await mfa().enroll({ factorType: "totp" });
      if (error || !data) {
        setMessage(SETUP_FAILED);
        return;
      }
      setEnrollment({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
    } catch {
      setMessage(SETUP_FAILED);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enrollment) return;
    setBusy(true);
    setMessage(null);
    try {
      const { error } = await mfa().challengeAndVerify({ factorId: enrollment.factorId, code });
      if (error) {
        setMessage(CODE_FAILED);
        return;
      }
      setDone(true);
      setMessage(SETUP_DONE);
    } catch {
      setMessage(CODE_FAILED);
    } finally {
      setBusy(false);
    }
  }

  if (done) return <p role="status">{message}</p>;

  return (
    <div>
      {enrollment === null ? (
        <button type="button" onClick={start} disabled={busy}>
          {busy ? "Starting..." : "Start setup"}
        </button>
      ) : (
        <>
          <p>Scan this QR code with your authenticator app, or type in the secret.</p>
          {/* The QR code is an image Supabase makes (an SVG data address). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrollment.qrCode} alt="QR code for your authenticator app" />
          <p>
            Secret: <code>{enrollment.secret}</code>
          </p>
          <form onSubmit={confirm}>
            <label htmlFor="code">6-digit code from your authenticator app</label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              required
            />
            <button type="submit" disabled={busy}>
              {busy ? "Checking..." : "Confirm"}
            </button>
          </form>
        </>
      )}
      {message !== null && <p role="alert">{message}</p>}
    </div>
  );
}
