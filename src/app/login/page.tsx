"use client";

// T052: the login page (email and password) for reviewers and the owner (FR-029).
// T093: if the person has a confirmed authenticator app, a second step asks for the
// 6-digit code, which raises the sign-in to the stronger level (aal2) the owner needs.
//
// It stays inside the root layout (src/app/layout.tsx), so the "LabelTrace is an AI,
// not a doctor." banner shows here too (FR-003). There's no sign-up: accounts are
// added by the owner (T079), and public sign-up is off.
//
// Every failed sign-in shows the same message, and nothing typed is logged or saved.
// After signing in, it goes to the `next` page if that's a path on this site, else "/".
import { useRef, useState } from "react";

import {
  CODE_FAILED,
  createLoginClient,
  goTo,
  safeNextPath,
  SIGN_IN_FAILED,
} from "@/lib/auth/browser";

type LoginClient = ReturnType<typeof createLoginClient>;

function nextPath(): string {
  return safeNextPath(new URLSearchParams(window.location.search).get("next"));
}

export default function LoginPage() {
  const client = useRef<LoginClient | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"password" | "code">("password");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function loginClient(): LoginClient {
    client.current ??= createLoginClient();
    return client.current;
  }

  async function handlePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const auth = loginClient().auth;
      const { error: signInError } = await auth.signInWithPassword({ email, password });
      if (signInError) {
        setError(SIGN_IN_FAILED);
        return;
      }
      // T093: a confirmed authenticator means a code is needed for the stronger sign-in.
      const { data } = await auth.mfa.getAuthenticatorAssuranceLevel();
      if (data && data.nextLevel === "aal2" && data.currentLevel !== "aal2") {
        setStep("code");
        return;
      }
      goTo(nextPath());
    } catch {
      setError(SIGN_IN_FAILED);
    } finally {
      setBusy(false);
    }
  }

  async function handleCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const mfa = loginClient().auth.mfa;
      const { data: factors } = await mfa.listFactors();
      const factor = factors?.totp[0];
      if (!factor) {
        setError(CODE_FAILED);
        return;
      }
      const { error: codeError } = await mfa.challengeAndVerify({ factorId: factor.id, code });
      if (codeError) {
        setError(CODE_FAILED);
        return;
      }
      goTo(nextPath());
    } catch {
      setError(CODE_FAILED);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <h1>Reviewer sign-in</h1>
      {step === "password" ? (
        <form onSubmit={handlePassword}>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <button type="submit" disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleCode}>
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
            {busy ? "Checking..." : "Continue"}
          </button>
        </form>
      )}
      {error !== null && <p role="alert">{error}</p>}
    </main>
  );
}
