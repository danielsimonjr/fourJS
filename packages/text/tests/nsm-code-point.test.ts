import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { bidiClassOf } from "../src/bidi-class-lookup.js";
import {
  isNsmCodePoint,
  NSM_CODE_POINT_RANGES,
} from "../src/nsm-code-point.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("generated NSM table", () => {
  it("agrees with bidiClassOf for every committed range and neighbors", () => {
    for (const [start, end] of NSM_CODE_POINT_RANGES) {
      expect(isNsmCodePoint(start)).toBe(true);
      expect(bidiClassOf(start)).toBe("NSM");
      expect(isNsmCodePoint(end)).toBe(true);
      expect(bidiClassOf(end)).toBe("NSM");
      if (start > 0) {
        const before = start - 1;
        expect(isNsmCodePoint(before)).toBe(bidiClassOf(before) === "NSM");
      }
      const after = end + 1;
      expect(isNsmCodePoint(after)).toBe(bidiClassOf(after) === "NSM");
    }
  });

  it("reproduces the committed file from bidi-classes.ts byte-for-byte", () => {
    const generator = join(ROOT, "tools/generate-nsm-code-point.mjs");
    const source = join(ROOT, "packages/text/src/bidi-classes.ts");
    const committed = readFileSync(
      join(ROOT, "packages/text/src/nsm-code-point.ts"),
      "utf8",
    );
    const dir = mkdtempSync(join(tmpdir(), "nsm-gen-"));
    const out = join(dir, "nsm-code-point.ts");
    try {
      execFileSync("node", [generator, source, out], { cwd: ROOT });
      execFileSync("bunx", ["prettier", "--write", out], { cwd: ROOT });
      expect(readFileSync(out, "utf8")).toBe(committed);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
