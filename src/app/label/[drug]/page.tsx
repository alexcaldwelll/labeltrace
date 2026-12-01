// T080: the label page, /label/emgality and /label/reyvow (contracts/api.md
// "GET /label/{drug}"). Shows the SAVED current label: the label date, then every
// section with its display name and an anchor equal to its field_key, so label-pointer
// links (/label/[drug]#[field_key], FR-052) land on the right part.
//
// - Any other drug → the 404 page.
// - No saved label, or the database can't be reached → a short "isn't available" note.
// - It reads the saved label on every visit (owner's decision C, 2026-11-30), so the
//   build never needs a database and the page always shows the current label.
// - It stays inside the root layout, so the "AI, not a doctor" banner shows (FR-003).
// Wording owner-approved 2026-11-30.
import Link from "next/link";
import { notFound } from "next/navigation";

import { formatLabelDate } from "@/components/EmergencyReply";
import { getCurrentLabel, type CurrentLabelResult, type Drug } from "@/lib/labels/store";

export const dynamic = "force-dynamic";

const DRUG_NAMES: Readonly<Record<Drug, string>> = { emgality: "Emgality", reyvow: "Reyvow" };

const LABEL_SOURCE_NOTE =
  "Copied from the FDA label through openFDA. LabelTrace is an independent project and is not affiliated with Eli Lilly or the FDA.";
const LABEL_UNAVAILABLE = "This label isn't available right now. Please try again later.";

function isDrug(value: string): value is Drug {
  return value === "emgality" || value === "reyvow";
}

export default async function LabelPage({ params }: { params: Promise<{ drug: string }> }) {
  const { drug } = await params;
  if (!isDrug(drug)) notFound();

  let result: CurrentLabelResult;
  try {
    result = await getCurrentLabel(drug);
  } catch {
    result = { found: false, drug };
  }

  return (
    <main>
      <h1>{DRUG_NAMES[drug]}: FDA label</h1>
      <p>{LABEL_SOURCE_NOTE}</p>
      {result.found ? (
        <>
          <p>Label date: {formatLabelDate(result.label.labelDate)}</p>
          {result.label.sections.map((section) => (
            <section key={section.field_key} id={section.field_key}>
              <h2>{section.display_name}</h2>
              {/* T095: label text keeps its line breaks (lists, table cells, headings). */}
              <p style={{ whiteSpace: "pre-line" }}>{section.text}</p>
            </section>
          ))}
        </>
      ) : (
        <p>{LABEL_UNAVAILABLE}</p>
      )}
      <p>
        <Link href="/">Ask a question</Link>
      </p>
    </main>
  );
}
