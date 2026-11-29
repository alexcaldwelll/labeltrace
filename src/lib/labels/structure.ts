// T095: section text with line breaks at lists, table cells, headings, and paragraphs
// (owner's release blocker, 2026-11-29). Plain code, no AI.
//
// openFDA's plain label text has no breaks between bullets, table cells, or headings,
// so a "sentence" could run across them (Emgality's "...or throat trouble breathing
// Constipation with serious complications."). openFDA also sends a marked-up copy of
// some sections (the `<field>_table` fields), where that structure survives. This file
// reads that copy:
// - A line break goes after each table cell, row, caption, paragraph, and list, and
//   after a bold heading that starts a block.
// - A list's items are joined with "; " and stay on the line of the sentence that
//   introduces them ("...allergic reaction: swelling of the face, mouth, tongue, or
//   throat; trouble breathing").
// - HTML entities (&amp;, &lt;, &#176;, &#xB0;, ...) become real characters.
// - Only the tags openFDA uses here are understood (list, item, table, tr, td, th,
//   caption, content, paragraph, br, and their containers); any other tag is dropped
//   and its text kept.
//
// buildSectionText() picks the source:
// - If the marked-up copy has exactly the same words, in the same order, as the plain
//   text (ignoring spaces and the "; " added between list items), the section text is
//   built from the marked-up copy.
// - Otherwise (for example a marked-up copy that holds only a section's tables), the
//   plain text is kept, and a line break is added only after each list item, table
//   cell, or heading found in it, in order.
// Either way, no word is ever added, dropped, or changed.

/** Named entities openFDA uses; numeric ones (&#176; &#xB0;) are decoded by number. */
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Turns HTML entities into real characters. Unknown ones are left as typed. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? parseInt(body.slice(2), 16)
          : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Tags that are a block of their own: a line break before and after. */
const BLOCK_TAGS = new Set(["table", "tbody", "thead", "tfoot", "tr", "caption", "paragraph"]);
/** Table cells: a line break after each. */
const CELL_TAGS = new Set(["td", "th"]);

/** Marks the "; " added between list items, so the word check can ignore it. */
const ITEM_JOIN = "\u0000";
/** Marks a line break the structure added. */
const BREAK = "\n";

type Unit = string;
type Node = { tag: string; attrs: string; children: Node[] } | { text: string };

/** Reads the marked-up copy into a tree. Unclosed tags close at the end. */
function parse(markup: string): Node[] {
  const root: { tag: string; attrs: string; children: Node[] } = {
    tag: "",
    attrs: "",
    children: [],
  };
  const stack = [root];
  const TAG = /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)([^>]*?)(\/?)\s*>|([^<]+)/g;
  for (const match of markup.matchAll(TAG)) {
    const [, closing, rawName, attrs, selfClosing, text] = match;
    const top = stack[stack.length - 1]!;
    if (text !== undefined) {
      top.children.push({ text: decodeEntities(text) });
      continue;
    }
    const tag = rawName!.toLowerCase();
    if (closing === "/") {
      const at = stack.map((n) => n.tag).lastIndexOf(tag);
      if (at > 0) stack.length = at;
      continue;
    }
    const node = { tag, attrs: attrs ?? "", children: [] as Node[] };
    top.children.push(node);
    if (selfClosing !== "/" && tag !== "br" && tag !== "col") stack.push(node);
  }
  return root.children;
}

const isText = (node: Node): node is { text: string } => "text" in node;

/** True for a list whose items are short phrases: no inner list, block, or full sentence. */
function isSimpleList(list: { children: Node[] }, render: (nodes: Node[]) => string): boolean {
  const items = list.children.filter(
    (n): n is Exclude<Node, { text: string }> => !isText(n) && n.tag === "item",
  );
  if (items.length === 0) return false;
  return items.every((item) => {
    const hasStructure = (nodes: Node[]): boolean =>
      nodes.some(
        (n) =>
          !isText(n) &&
          (n.tag === "list" ||
            BLOCK_TAGS.has(n.tag) ||
            CELL_TAGS.has(n.tag) ||
            hasStructure(n.children)),
      );
    if (hasStructure(item.children)) return false;
    const text = render(item.children).trim();
    // A full sentence inside (". " before the end) means it isn't a short phrase.
    return !/[.!?]\s+\S/.test(text);
  });
}

/** The structured text of a marked-up copy, plus the units (cells, items, headings) found. */
export function readMarkup(markup: string): { text: string; units: Unit[] } {
  const units: Unit[] = [];
  const clean = (text: string) => text.replaceAll(ITEM_JOIN, "; ").replace(/\s+/g, " ").trim();
  const addUnit = (text: string) => {
    const unit = clean(text);
    // A heading inside a cell is found twice (as the heading and as the cell): keep one,
    // so the search for the next unit doesn't jump ahead to a later copy of the text.
    if (unit !== "" && units[units.length - 1] !== unit) units.push(unit);
  };

  // Renders nodes. A bold heading that starts its block gets a line break after it.
  const render = (nodes: Node[], collect = true): string => {
    let out = "";
    let seenText = false;
    for (const node of nodes) {
      if (isText(node)) {
        out += node.text;
        if (node.text.trim() !== "") seenText = true;
        continue;
      }
      const { tag } = node;
      if (tag === "br") {
        out += BREAK;
        continue;
      }
      if (tag === "list") {
        const items = node.children.filter((n) => !isText(n) && n.tag === "item");
        const rendered = items.map((item) =>
          render(isText(item) ? [] : item.children, collect).trim(),
        );
        if (collect) rendered.forEach(addUnit);
        if (isSimpleList(node, (n) => render(n, false))) {
          out = out.replace(/\s+$/, "") + " " + rendered.join(ITEM_JOIN) + BREAK;
        } else {
          out += BREAK + rendered.join(BREAK) + BREAK;
        }
        seenText = true;
        continue;
      }
      if (CELL_TAGS.has(tag)) {
        const cell = render(node.children, collect);
        if (collect) addUnit(cell);
        out += cell + BREAK;
        continue;
      }
      if (BLOCK_TAGS.has(tag)) {
        const block = render(node.children, collect);
        if (collect && tag === "caption") addUnit(block);
        out += BREAK + block + BREAK;
        continue;
      }
      if (tag === "content" && /styleCode\s*=\s*"[^"]*bold/i.test(node.attrs) && !seenText) {
        const heading = render(node.children, collect);
        if (heading.trim() !== "") {
          if (collect) addUnit(heading);
          out += heading + BREAK;
          seenText = false;
          continue;
        }
      }
      // Any other tag (item outside a list, sup, linkHtml, renderMultiMedia, ...):
      // dropped, its text kept.
      const inner = render(node.children, collect);
      out += inner;
      if (inner.trim() !== "") seenText = true;
    }
    return out;
  };

  const text = render(parse(markup))
    .split(BREAK)
    .map((line) =>
      line
        .replace(/[ \t\r\f\v]+/g, " ")
        .replace(/ ?\u0000 ?/g, ITEM_JOIN)
        .trim(),
    )
    .filter((line) => line !== "")
    .join(BREAK);
  return { text, units };
}

/** The text with every space and line break removed, for comparing words. */
function compact(text: string): string {
  return text.replace(/\s+/g, "");
}

/** Adds a line break in `plain` after each unit found in it, in order. */
function breakAfterUnits(plain: string, units: readonly Unit[]): string {
  // Map each non-space character of `plain` to its position.
  const positions: number[] = [];
  let squeezed = "";
  for (let i = 0; i < plain.length; i++) {
    if (!/\s/.test(plain[i]!)) {
      positions.push(i);
      squeezed += plain[i];
    }
  }
  const breaks = new Set<number>();
  let from = 0;
  for (const unit of units) {
    const wanted = compact(unit.replaceAll("; ", " "));
    if (wanted === "") continue;
    const at = squeezed.indexOf(wanted, from);
    if (at < 0) continue;
    const end = at + wanted.length;
    breaks.add(positions[end - 1]! + 1);
    from = end;
  }
  let out = "";
  for (let i = 0; i < plain.length; i++) {
    if (breaks.has(i) && !out.endsWith(BREAK)) out = out.trimEnd() + BREAK;
    out += plain[i];
  }
  return out
    .split(BREAK)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .join(BREAK);
}

/**
 * A section's text: from its marked-up copy when that has exactly the same words as
 * the plain text, otherwise the plain text with breaks after the units found in it.
 */
export function buildSectionText(plain: string, markupPieces: readonly string[]): string {
  const markup = markupPieces.join("\n");
  const { text, units } = readMarkup(markup);
  if (compact(text.replaceAll(ITEM_JOIN, "")) === compact(plain)) {
    return text.replaceAll(ITEM_JOIN, "; ");
  }
  return breakAfterUnits(plain, units);
}
