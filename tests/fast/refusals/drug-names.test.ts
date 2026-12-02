// T024: the drug name lists (src/lib/refusals/other-drugs.json, drug-names.ts;
// research R20).
import { describe, expect, it } from "vitest";
import {
  DRUG_CLASS_PHRASES,
  DRUG_CLASS_WORDS,
  findDrugs,
  findNameBrandWords,
  matchDrugWord,
  NAME_BRAND_WORDS,
  OTHER_DRUG_NAMES,
} from "@/lib/refusals/drug-names";
import otherDrugs from "@/lib/refusals/other-drugs.json";
import {
  buildDrugNameFile,
  drugsFdaNameWords,
  QUERY_URLS,
} from "../../../scripts/build-drug-names";

describe("other-drugs.json", () => {
  it("our 4 names are never on the other list", () => {
    for (const name of ["emgality", "galcanezumab", "reyvow", "lasmiditan"]) {
      expect(otherDrugs.names).not.toContain(name);
      expect(OTHER_DRUG_NAMES.has(name)).toBe(false);
    }
  });

  it("Imitrex (sumatriptan) and Ubrelvy (ubrogepant) are on it", () => {
    for (const name of ["imitrex", "sumatriptan", "ubrelvy", "ubrogepant"]) {
      expect(otherDrugs.names).toContain(name);
    }
  });

  it("records its source URLs and download date", () => {
    expect(otherDrugs.query_urls).toEqual([...QUERY_URLS]);
    expect(otherDrugs.downloaded_on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

// Owner-approved tests (2026-11-26, item 6): one test per class word and phrase.
describe("drug-class words count as other drugs", () => {
  for (const word of DRUG_CLASS_WORDS) {
    it(word, () => {
      expect(matchDrugWord(word)).toEqual({ kind: "other", name: word });
    });
  }
  for (const phrase of DRUG_CLASS_PHRASES) {
    it(phrase, () => {
      expect(findDrugs(`Can I take Reyvow with a ${phrase}?`)).toContainEqual({
        kind: "other",
        name: phrase,
      });
    });
  }
});

// Owner-approved (2026-11-26, detail 4): the 12 brands the owner named are on the list.
describe("common brands", () => {
  it.each([
    "zoloft",
    "lexapro",
    "xanax",
    "prozac",
    "ambien",
    "benadryl",
    "ozempic",
    "aleve",
    "lyrica",
    "valium",
    "flexeril",
    "fioricet",
  ])("%s is on the list", (brand) => {
    expect(otherDrugs.names).toContain(brand);
  });
});

// Owner-approved (2026-11-26, detail 6): English words on the drug list don't count for
// the closer-English rule.
describe("closer-English rule", () => {
  it("'ibuprofin' → ibuprofen", () => {
    expect(matchDrugWord("ibuprofin")).toEqual({
      kind: "other",
      name: "ibuprofen",
      typedAs: "ibuprofin",
    });
  });
});

// T091 (owner-approved 2026-12-01): the Drugs@FDA step, with made-up records (no internet).
describe("T091: Drugs@FDA names", () => {
  const records = [
    {
      products: [
        { brand_name: "QELBREE", active_ingredients: [{ name: "VILOXAZINE HYDROCHLORIDE" }] },
        { brand_name: "Plan B", active_ingredients: [{ name: "LEVONORGESTREL" }] },
      ],
    },
    { products: [{ brand_name: "NEWWORD", active_ingredients: [] }] },
  ];

  it("collects brand-name and active-ingredient words (4+ letters, lowercase)", () => {
    expect(drugsFdaNameWords(records).sort()).toEqual(
      ["hydrochloride", "levonorgestrel", "newword", "plan", "qelbree", "viloxazine"].sort(),
    );
  });

  it("uses the same rules: non-English words kept, an unreviewed English word left off for review", () => {
    const english = new Set(["hydrochloride", "newword", "plan"]);
    const { file, needsReview } = buildDrugNameFile(
      [1, 2, 3, 4].map(() => ({ results: [{ term: "Imitrex" }] })),
      english,
      { kept: [], dropped: ["hydrochloride", "plan"] },
      "2026-12-01",
      drugsFdaNameWords(records),
    );
    expect(file.names).toEqual(["imitrex", "levonorgestrel", "qelbree", "viloxazine"]);
    expect(needsReview).toEqual(["newword"]);
  });

  it("the saved list records the Drugs@FDA bulk file it came from", () => {
    expect(otherDrugs.drugsfda?.url).toMatch(
      /^https:\/\/download\.open\.fda\.gov\/drug\/drugsfda\//,
    );
    expect(otherDrugs.drugsfda?.export_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

// T091 option (c+) (owner-approved 2026-12-01): words on both the drug list and R22.
describe("T091: name-and-brand words", () => {
  it("are exactly the words on both lists (25)", () => {
    expect(NAME_BRAND_WORDS.size).toBe(25);
    for (const word of ["yasmin", "skyla", "camila", "hailey", "allegra", "senna"]) {
      expect(NAME_BRAND_WORDS.has(word)).toBe(true);
    }
  });

  it('are found as exact whole words only, capitals and "\'s" ignored', () => {
    expect([...findNameBrandWords("Can I take YASMIN with Reyvow?")]).toEqual(["yasmin"]);
    expect([...findNameBrandWords("Is Hailey's dose ok?")]).toEqual(["hailey"]);
    expect([...findNameBrandWords("Can I take Yasmine with Reyvow?")]).toEqual([]);
  });
});
