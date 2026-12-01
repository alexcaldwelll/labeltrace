// @vitest-environment jsdom
//
// T080: the label page (src/app/label/[drug]/page.tsx; contracts/api.md
// "GET /label/{drug}"). The saved label comes from a fake label store.
// Owner-approved tests, 2026-11-30.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CurrentLabelResult, Drug } from "@/lib/labels/store";

vi.mock("server-only", () => ({}));
const store = vi.hoisted(() => ({
  result: async (drug: Drug): Promise<CurrentLabelResult> => ({ found: false, drug }),
}));
vi.mock("@/lib/labels/store", () => ({
  getCurrentLabel: (drug: Drug) => store.result(drug),
}));

const { default: LabelPage } = await import("@/app/label/[drug]/page");
const { default: RootLayout } = await import("@/app/layout");

const SECTIONS = [
  {
    field_key: "dosage_and_administration",
    display_name: "Dosage and Administration",
    text: "Inject 120 mg once monthly.",
  },
  {
    field_key: "adverse_reactions",
    display_name: "Adverse Reactions",
    text: "Injection site reactions.",
  },
];

function savedLabel() {
  store.result = async (drug) => ({
    found: true,
    label: { drug, labelId: "id", setId: "set", labelDate: "2026-06-05", sections: SECTIONS },
  });
}

async function renderPage(drug: string) {
  const page = await LabelPage({ params: Promise.resolve({ drug }) });
  return render(<RootLayout>{page}</RootLayout>, { container: document });
}

afterEach(() => {
  cleanup();
});

describe("the task's tests", () => {
  it("each section has an anchor equal to its field_key", async () => {
    savedLabel();
    await renderPage("emgality");
    for (const section of SECTIONS) {
      const heading = screen.getByRole("heading", { name: section.display_name });
      expect(heading.closest("section")?.id).toBe(section.field_key);
    }
  });

  it("the label date shows", async () => {
    savedLabel();
    await renderPage("emgality");
    expect(screen.getByText("Label date: June 5, 2026")).toBeDefined();
  });

  it("the banner shows", async () => {
    savedLabel();
    await renderPage("reyvow");
    expect(screen.getByRole("banner").textContent).toBe("LabelTrace is an AI, not a doctor.");
  });

  it("/label/advil → not found", async () => {
    // Next.js's notFound() throws an error whose digest marks it as a 404.
    await expect(LabelPage({ params: Promise.resolve({ drug: "advil" }) })).rejects.toMatchObject({
      digest: expect.stringContaining("404"),
    });
  });
});

describe("owner-approved additions (2026-11-30)", () => {
  it("no saved label → the 'isn't available' message", async () => {
    store.result = async (drug) => ({ found: false, drug });
    await renderPage("emgality");
    expect(
      screen.getByText("This label isn't available right now. Please try again later."),
    ).toBeDefined();
  });

  it("shows the source note under the title", async () => {
    savedLabel();
    await renderPage("emgality");
    const title = screen.getByRole("heading", { level: 1, name: "Emgality: FDA label" });
    expect(title.nextElementSibling?.textContent).toBe(
      "Copied from the FDA label through openFDA. LabelTrace is an independent project and is not affiliated with Eli Lilly or the FDA.",
    );
  });
});
