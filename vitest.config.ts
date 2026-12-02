import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const src = fileURLToPath(new URL("./src", import.meta.url));
const noAiClient = fileURLToPath(new URL("./tests/fast/stubs/no-ai-client.ts", import.meta.url));
const serverOnlyStub = fileURLToPath(new URL("./tests/ai/server-only-stub.ts", import.meta.url));

export default defineConfig({
  resolve: {
    // Same "@/" shortcut as tsconfig.json: "@/lib/x" means "src/lib/x".
    alias: { "@": src },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "fast",
          include: ["tests/fast/**/*.test.{ts,tsx}"],
        },
        resolve: {
          // Fast tests must never load the real AI clients (constitution:
          // fast tests make no AI calls). Any import of them gets a stand-in
          // that throws if a client is created. Tests that set up their own
          // fake with vi.mock() still work.
          alias: {
            "@anthropic-ai/sdk": noAiClient,
            openai: noAiClient,
          },
        },
      },
      {
        extends: true,
        test: {
          name: "ai",
          include: ["tests/ai/**/*.test.{ts,tsx}"],
          // T042 (owner, 2026-12-01): above the app's own 9-second limit, so the test
          // tool never cuts off a reply the app would still deliver (Vitest's default
          // is 5 seconds). Tests that set their own limit, like calibration, keep it.
          testTimeout: 15_000,
        },
        resolve: {
          // T059: the AI-tier runner loads the grader client through Vitest, so the
          // "server-only" guard is swapped for an empty stand-in here (the "ai"
          // project only; fast tests still block the real AI clients).
          alias: { "server-only": serverOnlyStub },
        },
      },
    ],
  },
});
