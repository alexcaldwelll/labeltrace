// T036: everyday words → the words the label uses (research R12; FR-043). Owner-reviewed
// word by word on 2026-11-30.
//
// The section search (retrieve.ts) swaps each everyday phrase in a question for its
// label word, and the everyday words themselves then don't count. So "Does Reyvow make
// you throw up?" searches for "vomiting", not "throw" or "up". Longer phrases are
// checked first.
//
// Plurals need no entries: the search drops a plural "s" on both sides ("kids" → "kid").
// Every label word here appears in at least one of the two saved labels.

export type Synonym = { everyday: string; label: string };

export const SYNONYMS: readonly Synonym[] = [
  // Shots
  { everyday: "shot", label: "injection" },
  { everyday: "jab", label: "injection" },
  { everyday: "needle", label: "injection" },
  { everyday: "inject", label: "injection" },
  // Stomach
  { everyday: "throw up", label: "vomiting" },
  { everyday: "throwing up", label: "vomiting" },
  { everyday: "puke", label: "vomiting" },
  { everyday: "sick to my stomach", label: "nausea" },
  { everyday: "queasy", label: "nausea" },
  { everyday: "nauseous", label: "nausea" },
  { everyday: "constipated", label: "constipation" },
  { everyday: "can't poop", label: "constipation" },
  { everyday: "backed up", label: "constipation" },
  // Side effects
  { everyday: "side effect", label: "adverse reaction" },
  // How it feels
  { everyday: "dizzy", label: "dizziness" },
  { everyday: "sleepy", label: "somnolence" },
  { everyday: "drowsy", label: "somnolence" },
  { everyday: "tired", label: "fatigue" },
  // Allergy
  { everyday: "allergic", label: "hypersensitivity" },
  { everyday: "allergy", label: "hypersensitivity" },
  { everyday: "hive", label: "urticaria" },
  { everyday: "itching", label: "pruritus" },
  { everyday: "itchy", label: "pruritus" },
  // Storing ("keep" only in these phrases: "I keep getting headaches" isn't about storage)
  { everyday: "store", label: "storage" },
  { everyday: "where to keep", label: "storage" },
  { everyday: "how to keep", label: "storage" },
  { everyday: "keep it", label: "storage" },
  { everyday: "keep emgality", label: "storage" },
  { everyday: "keep reyvow", label: "storage" },
  { everyday: "fridge", label: "refrigerator" },
  // Pregnancy
  { everyday: "pregnant", label: "pregnancy" },
  { everyday: "breastfeeding", label: "lactation" },
  { everyday: "breast feeding", label: "lactation" },
  { everyday: "nursing", label: "lactation" },
  // Age
  { everyday: "kid", label: "pediatric" },
  { everyday: "child", label: "pediatric" },
  { everyday: "children", label: "pediatric" },
  { everyday: "teen", label: "pediatric" },
  { everyday: "teenager", label: "pediatric" },
  { everyday: "elderly", label: "geriatric" },
  { everyday: "older", label: "geriatric" },
  { everyday: "senior", label: "geriatric" },
  // Driving
  { everyday: "drive", label: "driving impairment" },
  // Habit
  { everyday: "addictive", label: "abuse" },
  { everyday: "addiction", label: "abuse" },
  { everyday: "habit forming", label: "dependence" },
  // What it's for
  { everyday: "used for", label: "indication" },
  { everyday: "treat", label: "indication" },
  // How it's given
  { everyday: "given", label: "administration" },
  { everyday: "give", label: "administration" },
  { everyday: "administered", label: "administration" },
  // Dosing
  { everyday: "how much", label: "dosage" },
  { everyday: "how often", label: "dosage" },
  { everyday: "dose", label: "dosage" },
  { everyday: "missed", label: "missed dose" },
  { everyday: "forgot", label: "missed dose" },
  { everyday: "forget", label: "missed dose" },
  // Body
  { everyday: "pulse", label: "heart rate" },
  { everyday: "high blood pressure", label: "hypertension" },
  { everyday: "liver", label: "hepatic" },
  { everyday: "kidney", label: "renal" },
  { everyday: "cold fingers", label: "raynaud's phenomenon" },
  { everyday: "numb fingers", label: "raynaud's phenomenon" },
  { everyday: "fingers turn white", label: "raynaud's phenomenon" },
  { everyday: "fingers turn blue", label: "raynaud's phenomenon" },
  // Contents
  { everyday: "ingredient", label: "inactive ingredient" },
];
