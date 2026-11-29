// T052: who is signed in, and whether they may use the review or owner pages
// (contracts/api.md "Reviewer endpoints", "Owner endpoints"; FR-029, FR-033).
//
// - requireReviewer(): signed out → 401; signed in but not an active reviewer → 403.
//   The owner counts as a reviewer (FR-033).
// - requireOwner(): signed out → 401; anyone but the active owner → 403; the owner
//   signed in with only a password (sign-in level aal1) → 403 too. The owner needs the
//   stronger sign-in, password plus a 6-digit code (aal2) (T093, owner's decision
//   2026-11-28). The database checks the same level (migration 0010).
// - requireOwnerForMfaSetup(): for the MFA setup page (decision 1A). The active owner
//   may open it with only a password while they have NO confirmed authenticator yet;
//   once they have one, it needs aal2, so a stolen password can't add another.
//   Reviewer pages don't need MFA.
//
// The signed-in user is checked with Supabase's auth server (auth.getUser()), never by
// trusting the cookie alone (getSession()), because a cookie can be faked. The role
// comes from the person's own `reviewers` row, read through the database's access
// rules (migration 0006), with the public key. The admin key is never used here.
//
// The "server-only" line makes the build fail if browser code imports this file.
import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export type Role = "reviewer" | "owner";

export type AccessResult =
  { ok: true; userId: string; role: Role } | { ok: false; status: 401 | 403 };

/** What the checks need. The real one is built from the request's cookies; tests pass a fake. */
export interface SessionClient {
  /** The signed-in user's id, checked with the auth server, or null if signed out. */
  userId(): Promise<string | null>;
  /** The user's own reviewers row, or null if there is none. */
  reviewerRow(userId: string): Promise<{ role: Role; active: boolean } | null>;
  /** This sign-in's level: "aal1" (password only) or "aal2" (password and code). */
  assuranceLevel(): Promise<"aal1" | "aal2" | null>;
  /** True if the user has a confirmed authenticator app. */
  hasVerifiedFactor(): Promise<boolean>;
}

function publicSettings(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set (see .env.example).",
    );
  }
  return { url, anonKey };
}

/**
 * The Supabase connection for the signed-in user of this request (from its cookies),
 * with the public key. Queries through it follow the database's access rules for that
 * user (T060: the owner routes query as the owner, decision 1A).
 */
export async function createSessionSupabase() {
  const { url, anonKey } = publicSettings();
  const store = await cookies();
  return createServerClient(url, anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) store.set(name, value, options);
        } catch {
          // Pages can't set cookies; the proxy (src/proxy.ts) keeps them fresh instead.
        }
      },
    },
  });
}

/** The access checks' view of the signed-in user of this request. */
export async function createSessionClient(): Promise<SessionClient> {
  const supabase = await createSessionSupabase();
  return {
    async userId() {
      const { data, error } = await supabase.auth.getUser();
      return error || !data.user ? null : data.user.id;
    },
    async reviewerRow(userId) {
      const { data, error } = await supabase
        .from("reviewers")
        .select("role, active")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw new Error(`Couldn't read the reviewers row (${error.code}).`);
      return (data as { role: Role; active: boolean } | null) ?? null;
    },
    async assuranceLevel() {
      const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (error) return null;
      return data.currentLevel === "aal2" ? "aal2" : data.currentLevel === "aal1" ? "aal1" : null;
    },
    async hasVerifiedFactor() {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw new Error("Couldn't read the authenticator list.");
      return data.totp.length > 0;
    },
  };
}

async function check(need: Role, client?: SessionClient): Promise<AccessResult> {
  const session = client ?? (await createSessionClient());
  const userId = await session.userId();
  if (userId === null) return { ok: false, status: 401 };
  const row = await session.reviewerRow(userId);
  if (row === null || !row.active) return { ok: false, status: 403 };
  if (need === "owner") {
    if (row.role !== "owner") return { ok: false, status: 403 };
    if ((await session.assuranceLevel()) !== "aal2") return { ok: false, status: 403 };
  }
  return { ok: true, userId, role: row.role };
}

/** Signed in as an active reviewer or the owner (FR-029, FR-033). */
export function requireReviewer(client?: SessionClient): Promise<AccessResult> {
  return check("reviewer", client);
}

/** Signed in as the active owner, with the code-checked sign-in (aal2). */
export function requireOwner(client?: SessionClient): Promise<AccessResult> {
  return check("owner", client);
}

/** For the MFA setup page: the active owner, with aal2 once an authenticator exists. */
export async function requireOwnerForMfaSetup(client?: SessionClient): Promise<AccessResult> {
  const session = client ?? (await createSessionClient());
  const userId = await session.userId();
  if (userId === null) return { ok: false, status: 401 };
  const row = await session.reviewerRow(userId);
  if (row === null || !row.active || row.role !== "owner") return { ok: false, status: 403 };
  if ((await session.hasVerifiedFactor()) && (await session.assuranceLevel()) !== "aal2") {
    return { ok: false, status: 403 };
  }
  return { ok: true, userId, role: row.role };
}
