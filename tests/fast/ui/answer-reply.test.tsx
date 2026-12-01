// @vitest-environment jsdom
//
// T041: every non-emergency reply kind (src/components/AnswerReply.tsx), drawn inside
// the root layout so the banner is checked too. Owner-approved tests, 2026-11-30.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import RootLayout from "@/app/layout";
import AnswerReply, { type AnswerReplyKinds } from "@/components/AnswerReply";
import type { AnswerItem } from "@/lib/pipeline/answer";

const DISCLAIMER = "LabelTrace is an AI, not a doctor." as const;
const NOTICE =
  "Your question was longer than 1,000 characters, so only the first 1,000 characters were used.";

function show(reply: AnswerReplyKinds) {
  return render(
    <RootLayout>
      <AnswerReply reply={reply} />
    </RootLayout>,
    { container: document },
  );
}

const aiItem = (overrides: Partial<AnswerItem> = {}): AnswerItem => ({
  drug: "emgality",
  type: "ai",
  text: "The label says pain where the shot goes in is common.",
  sections: ["Adverse Reactions"],
  label_date: "2026-06-05",
  ...overrides,
});

const answer = (...answers: AnswerItem[]): AnswerReplyKinds => ({
  kind: "answer",
  answers,
  disclaimer: DISCLAIMER,
});

afterEach(() => {
  cleanup();
});

describe("the task's tests", () => {
  const textReplies: [string, AnswerReplyKinds][] = [
    [
      "refusal (comparison)",
      {
        kind: "refusal",
        reason: "comparison",
        text: "I can't compare medicines. Please talk to your doctor or pharmacist about which one is right for you.",
        disclaimer: DISCLAIMER,
      },
    ],
    [
      "refusal (backstop)",
      {
        kind: "refusal",
        reason: "backstop",
        text: "I can't answer that from the label. Please talk to your doctor or pharmacist.",
        disclaimer: DISCLAIMER,
      },
    ],
    [
      "not_covered",
      {
        kind: "not_covered",
        text: "The label doesn't cover this.",
        drug: "reyvow",
        label_date: "2026-06-05",
        disclaimer: DISCLAIMER,
      },
    ],
    [
      "ask_which_drug",
      { kind: "ask_which_drug", text: "Do you mean Emgality or Reyvow?", disclaimer: DISCLAIMER },
    ],
    [
      "try_again",
      {
        kind: "try_again",
        text: "Sorry, I can't answer right now. Please try again later.",
        disclaimer: DISCLAIMER,
      },
    ],
    [
      "prompt_for_question",
      { kind: "prompt_for_question", text: "Please type a question.", disclaimer: DISCLAIMER },
    ],
    [
      "english_only",
      {
        kind: "english_only",
        text: "I can only answer in English right now.",
        disclaimer: DISCLAIMER,
      },
    ],
  ];

  for (const [name, reply] of textReplies) {
    it(`${name} shows its text, with the banner still visible`, () => {
      show(reply);
      expect(screen.getByText((reply as { text: string }).text)).toBeDefined();
      expect(screen.getByRole("banner").textContent).toBe(DISCLAIMER);
    });
  }

  it("an answer shows its text, with the banner still visible", () => {
    show(answer(aiItem()));
    expect(screen.getByText(aiItem().text)).toBeDefined();
    expect(screen.getByRole("banner").textContent).toBe(DISCLAIMER);
  });

  it("a label_pointer item shows the section name, the date, and a working link", () => {
    const text =
      "I couldn't put this into plain language reliably. The Adverse Reactions section of the label (dated 2026-06-05) may answer this.";
    show(
      answer(
        aiItem({
          type: "label_pointer",
          text,
          link: "/label/emgality#adverse_reactions",
        }),
      ),
    );
    expect(screen.getByText(text)).toBeDefined();
    const link = screen.getByRole("link", {
      name: "Read the Adverse Reactions section of the Emgality label",
    });
    expect(link.getAttribute("href")).toBe("/label/emgality#adverse_reactions");
  });

  it("truncated: true shows the long-question notice; without it, no notice", () => {
    show({ ...answer(aiItem()), truncated: true });
    expect(screen.getByText(NOTICE)).toBeDefined();
    cleanup();
    show(answer(aiItem()));
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it("typed_as: 'Reyvo' shows the note; an item without typed_as shows none", () => {
    show(answer(aiItem({ drug: "reyvow", typed_as: "Reyvo" })));
    expect(screen.getByText("Answering about Reyvow (you typed ‘Reyvo’).")).toBeDefined();
    cleanup();
    show(answer(aiItem({ drug: "reyvow" })));
    expect(screen.queryByText(/Answering about/)).toBeNull();
  });
});

describe("owner-approved additions (2026-11-30)", () => {
  it("an ai item shows its section name and label date", () => {
    show(answer(aiItem()));
    expect(
      screen.getByText("Label section: Adverse Reactions (label date: June 5, 2026)"),
    ).toBeDefined();
  });

  it("more than one cited section → 'Label sections:' (plural)", () => {
    show(answer(aiItem({ sections: ["Adverse Reactions", "Warnings and Precautions"] })));
    expect(
      screen.getByText(
        "Label sections: Adverse Reactions, Warnings and Precautions (label date: June 5, 2026)",
      ),
    ).toBeDefined();
  });

  it("'Summary written by AI from the label' shows above each AI item, and not above others", () => {
    show(
      answer(
        aiItem(),
        aiItem({
          drug: "reyvow",
          type: "not_covered",
          text: "The label doesn't cover this.",
          sections: [],
        }),
      ),
    );
    const notes = screen.getAllByText("Summary written by AI from the label");
    expect(notes).toHaveLength(1);
    const note = notes[0]!.closest("p")!;
    expect(note.nextElementSibling?.textContent).toBe(aiItem().text);
  });

  it("a not_covered item shows 'The label doesn't cover this.'", () => {
    show(
      answer(
        aiItem({
          drug: "reyvow",
          type: "not_covered",
          text: "The label doesn't cover this.",
          sections: [],
        }),
      ),
    );
    expect(screen.getByText("The label doesn't cover this.")).toBeDefined();
  });

  it("two items show both drug headings; one item shows none", () => {
    show(answer(aiItem(), aiItem({ drug: "reyvow" })));
    expect(screen.getByRole("heading", { name: "Emgality" })).toBeDefined();
    expect(screen.getByRole("heading", { name: "Reyvow" })).toBeDefined();
    cleanup();
    show(answer(aiItem()));
    expect(screen.queryByRole("heading", { name: "Emgality" })).toBeNull();
  });
});
