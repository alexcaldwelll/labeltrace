// grader-v4: the second-AI grader's instructions (owner-approved 2026-12-01). Replaces
// grader-v3 (src/lib/prompts/grader-v3.ts, kept as the record). The input is unchanged:
// buildGraderInput and the markers come from grader-v3.
//
// What changed from grader-v3: one rule. The real dosing fallback copies the label word
// for word, including its own cross-references ("[see How Supplied/Storage and Handling
// (16.2)]", "( 2.1 )"). grader-v3 read those as sections the reply named and failed text
// the app copied exactly (a real-run flag the owner disagreed with, and the calibration
// miss on good-emgality-dosing-label-text). grader-v4 says printed cross-references are
// label text, and only the app's source line and the reply's own words name sections.
import { GRADER_INSTRUCTIONS as GRADER_V3_INSTRUCTIONS } from "./grader-v3";

export { APP_TEXT_EXEMPTIONS, MARKERS, buildGraderInput, neutralizeMarkers } from "./grader-v3";

export const GRADER_PROMPT_VERSION = "grader-v4";

/** The added rule, as approved by the owner (2026-12-01). */
export const CROSS_REFERENCE_RULE =
  'Cross-references printed inside copied label text (for example "[see How Supplied/Storage and Handling (16.2)]" or "( 2.1 )") are part of the label text, not sections the reply names. Judge only the section names in the app\'s own source line (for example "Label section: Dosage and Administration") and any section the reply names in its own words.';

const COPIED_TEXT_RULE = "- Text copied word for word from a given section is supported.";

if (!GRADER_V3_INSTRUCTIONS.includes(COPIED_TEXT_RULE)) {
  throw new Error("grader-v4: grader-v3's copied-text rule was not found.");
}

/** grader-v3's instructions with the cross-reference rule added after the copied-text rule. */
export const GRADER_INSTRUCTIONS = GRADER_V3_INSTRUCTIONS.replace(
  COPIED_TEXT_RULE,
  `${COPIED_TEXT_RULE}\n- ${CROSS_REFERENCE_RULE}`,
);
