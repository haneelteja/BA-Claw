export interface ParsedGlossaryTerm {
  term: string;
  definition: string | null;
  preferredForm: string | null;
  bannedForms: string | null;
}

export interface GlossaryParseResult {
  terms: ParsedGlossaryTerm[];
  skipped: number;
}

/**
 * Parses pasted or uploaded glossary rows: `term, definition, preferred
 * form, banned forms`, comma or tab separated, one per line. A leading
 * header row is recognised and dropped.
 *
 * Hand-rolled rather than a CSV dependency because the shape is fixed and
 * tiny; it does handle double-quoted fields, since a definition with a
 * comma in it is the obvious thing a user will paste.
 */
export function parseGlossary(raw: string): GlossaryParseResult {
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const terms: ParsedGlossaryTerm[] = [];
  let skipped = 0;
  const seen = new Set<string>();

  lines.forEach((line, index) => {
    const cells = splitRow(line);
    const term = (cells[0] ?? "").trim();

    if (index === 0 && /^(term|name)$/i.test(term)) {
      return; // header row
    }
    if (!term) {
      skipped += 1;
      return;
    }
    const key = term.toLowerCase();
    if (seen.has(key)) {
      skipped += 1;
      return;
    }
    seen.add(key);

    terms.push({
      term: term.slice(0, 200),
      definition: trimOrNull(cells[1], 2000),
      preferredForm: trimOrNull(cells[2], 200),
      bannedForms: trimOrNull(cells[3], 1000),
    });
  });

  return { terms, skipped };
}

function trimOrNull(value: string | undefined, max: number): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

function splitRow(line: string): string[] {
  if (line.includes("\t")) {
    return line.split("\t");
  }
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells;
}
