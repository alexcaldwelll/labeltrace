// T093: the owner's MFA setup page (owner's decision 1A, 2026-11-28).
//
// The server checks access first (requireOwnerForMfaSetup): the active owner may open
// it with only a password while they have no confirmed authenticator yet; once they
// have one, it needs the code-checked sign-in (aal2). It uses only the public key,
// never the admin key. The setup itself happens in the browser (enroll-form.tsx).
//
// It stays inside the root layout, so the "AI, not a doctor" banner shows (FR-003).
import { requireOwnerForMfaSetup } from "@/lib/auth/session";

import EnrollForm from "./enroll-form";

// It depends on who is signed in, so it's made fresh for every request.
export const dynamic = "force-dynamic";

export default async function OwnerMfaPage() {
  const access = await requireOwnerForMfaSetup();
  return (
    <main>
      <h1>Set up your authenticator app</h1>
      {access.ok ? (
        <EnrollForm />
      ) : access.status === 401 ? (
        <p>
          Please <a href="/login?next=/owner/mfa">sign in</a> first.
        </p>
      ) : (
        <p>Only the owner can set this up here.</p>
      )}
    </main>
  );
}
