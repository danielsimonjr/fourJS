import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as THREE_CONSTANTS from "three/src/constants.js";

type ConstantValue = string | number | Record<string, string | number>;

/**
 * Constant-by-constant audit of the pinned `three@0.187.0` `src/constants.js`
 * against [R187-CONSTANTS.md](../../../docs/R187-CONSTANTS.md).
 *
 * The r187 side is read from the installed package at test time — the export
 * list comes from the module source text and the values from the imported
 * module itself — so no number is hand-copied into this file. The fourJS side
 * of a mapped row cites `packages/<pkg>/src/<file>.ts#<Identifier>`; the test
 * reads that file and requires the identifier and every quoted value to occur
 * in it. Cross-package runtime imports are deliberately avoided (math sits at
 * the bottom of the dependency graph), so mapped union members are verified
 * against the declaring source, which is what the doc cell records.
 */

const here = dirname(fileURLToPath(import.meta.url));
let repoRoot = here;
while (!(
  exists(join(repoRoot, "docs/R187-CONSTANTS.md")) &&
  exists(join(repoRoot, "node_modules/three/src/constants.js"))
)) {
  const parent = dirname(repoRoot);
  expect(
    parent,
    "repository root with docs and an installed three package",
  ).not.toBe(repoRoot);
  repoRoot = parent;
}

const constantsSource = readFileSync(
  join(repoRoot, "node_modules/three/src/constants.js"),
  "utf8",
);

const EXPORT_PATTERN = /export const ([A-Za-z_$][\w$]*) = ([^;]+);/g;
const sourceExports: ReadonlyArray<{ name: string; literal: string }> = [
  ...constantsSource.matchAll(EXPORT_PATTERN),
].map(([, name, literal]) => ({ name, literal }));

const values = THREE_CONSTANTS as unknown as Record<string, ConstantValue>;

function canonical(value: ConstantValue): string {
  return JSON.stringify(value);
}

interface DocRow {
  r187Value: string;
  fourJSName: string;
  fourJSValue: string;
}

const ROW_PATTERN =
  /^\|[ \t]*`([A-Za-z_$][\w$]*)`[ \t]*\|[ \t]*`([^`]*)`[ \t]*\|[ \t]*(.+?)[ \t]*\|[ \t]*(.+)[ \t]*\|$/gm;

function docRows(): Map<string, DocRow> {
  const text = readFileSync(join(repoRoot, "docs/R187-CONSTANTS.md"), "utf8");
  const rows = new Map<string, DocRow>();
  for (const [, name, r187Value, fourJSName, fourJSValue] of text.matchAll(
    ROW_PATTERN,
  )) {
    expect(rows.has(name), `duplicate row for ${name}`).toBe(false);
    rows.set(name, {
      r187Value,
      fourJSName: fourJSName.trim(),
      fourJSValue: fourJSValue.trim(),
    });
  }
  return rows;
}

function exists(path: string): boolean {
  try {
    readFileSync(path);
    return true;
  } catch {
    return false;
  }
}

describe("r187 constants.js audit", () => {
  it("parses one export const per installed module export", () => {
    const runtimeNames = Object.keys(values);
    expect(sourceExports.length).toBe(runtimeNames.length);
    expect(sourceExports.map((entry) => entry.name).sort()).toEqual(
      [...runtimeNames].sort(),
    );
    expect(sourceExports[0]?.name).toBe("REVISION");
  });

  it('records REVISION as the string "187"', () => {
    expect(typeof values.REVISION).toBe("string");
    expect(values.REVISION).toBe("187");
  });

  it("has a doc row for every r187 constant and no stale row", () => {
    const rows = docRows();
    const missing = sourceExports
      .map((entry) => entry.name)
      .filter((name) => !rows.has(name));
    expect(
      missing,
      "r187 exports that docs/R187-CONSTANTS.md lacks a row for",
    ).toEqual([]);
    const stale = [...rows.keys()].filter(
      (name) => !sourceExports.some((entry) => entry.name === name),
    );
    expect(stale, "doc rows without an r187 export").toEqual([]);
    expect(rows.size).toBe(sourceExports.length);
  });

  it("records every r187 value exactly as the pinned module exports it", () => {
    const rows = docRows();
    for (const { name } of sourceExports) {
      const row = rows.get(name);
      expect(row, `row for ${name}`).toBeDefined();
      expect(row!.r187Value, `r187 value of ${name}`).toBe(
        canonical(values[name]),
      );
    }
  });

  it("resolves every mapped fourJS cell in the cited fourJS source", () => {
    const rows = docRows();
    let mappedRows = 0;
    for (const { name } of sourceExports) {
      const row = rows.get(name)!;
      if (row.fourJSName === "no equivalent") {
        expect(row.fourJSValue.length, `reason for ${name}`).toBeGreaterThan(0);
        continue;
      }
      mappedRows++;
      const match = /^`([^`]+)`$/.exec(row.fourJSName);
      if (match === null)
        expect.unreachable(`fourJS reference format for ${name}`);
      const reference = match[1];
      const at = reference.indexOf("#");
      expect(at, `identifier separator for ${name}`).toBeGreaterThan(0);
      const path = join(repoRoot, reference.slice(0, at));
      const identifier = reference.slice(at + 1);
      const source = readFileSync(path, "utf8");
      expect(
        new RegExp(`\\b${identifier}\\b`).test(source),
        `${identifier} in ${reference} (row ${name})`,
      ).toBe(true);
      for (const member of row.fourJSValue.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
        const spelling = member[1];
        const asLiteral = source.includes(`"${spelling}"`);
        const asKey = new RegExp(`(?:^|[\\s{])${spelling}\\s*:`, "m").test(
          source,
        );
        expect(
          asLiteral || asKey,
          `member ${member[0]} of ${reference} (row ${name})`,
        ).toBe(true);
      }
    }
    expect(mappedRows).toBeGreaterThan(0);
  });
});
