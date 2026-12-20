import { describe, expect, it } from "vitest";
import { parseGlossary } from "./glossaryImport";

describe("parseGlossary", () => {
  it("parses comma-separated rows into terms", () => {
    const { terms, skipped } = parseGlossary("Policy,A contract of insurance,Policy,policy doc");
    expect(skipped).toBe(0);
    expect(terms).toEqual([
      { term: "Policy", definition: "A contract of insurance", preferredForm: "Policy", bannedForms: "policy doc" },
    ]);
  });

  it("drops a header row", () => {
    const { terms } = parseGlossary("Term,Definition\nClaim,A request for payment");
    expect(terms).toHaveLength(1);
    expect(terms[0].term).toBe("Claim");
  });

  it("keeps commas inside quoted fields", () => {
    const { terms } = parseGlossary('Claim,"A request, formally made"');
    expect(terms[0].definition).toBe("A request, formally made");
  });

  it("unescapes doubled quotes", () => {
    const { terms } = parseGlossary('Claim,"They said ""no"" twice"');
    expect(terms[0].definition).toBe('They said "no" twice');
  });

  it("accepts tab-separated rows", () => {
    const { terms } = parseGlossary("Claim\tA request for payment");
    expect(terms[0]).toMatchObject({ term: "Claim", definition: "A request for payment" });
  });

  it("treats missing trailing columns as null rather than empty strings", () => {
    const { terms } = parseGlossary("Premium");
    expect(terms[0]).toEqual({ term: "Premium", definition: null, preferredForm: null, bannedForms: null });
  });

  it("skips duplicates case-insensitively, keeping the first", () => {
    const { terms, skipped } = parseGlossary("Claim,first\nCLAIM,second");
    expect(terms).toHaveLength(1);
    expect(terms[0].definition).toBe("first");
    expect(skipped).toBe(1);
  });

  it("skips rows with no term", () => {
    const { terms, skipped } = parseGlossary("Claim,ok\n,orphan definition");
    expect(terms).toHaveLength(1);
    expect(skipped).toBe(1);
  });

  it("ignores blank lines without counting them as skipped", () => {
    const { terms, skipped } = parseGlossary("Claim,ok\n\n\nPremium,also ok");
    expect(terms).toHaveLength(2);
    expect(skipped).toBe(0);
  });

  it("truncates oversized values to their column widths", () => {
    const { terms } = parseGlossary(`${"t".repeat(300)},${"d".repeat(3000)}`);
    expect(terms[0].term).toHaveLength(200);
    expect(terms[0].definition).toHaveLength(2000);
  });

  it("returns nothing for empty input", () => {
    expect(parseGlossary("   \n  ")).toEqual({ terms: [], skipped: 0 });
  });
});
