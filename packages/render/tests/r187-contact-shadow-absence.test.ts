import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";

/**
 * Documented absence of contact shadows in the pinned `three@0.187.0` (#1388).
 *
 * [R187-POSTPROCESSING.md](../../../docs/R187-POSTPROCESSING.md) records
 * contact shadows as an Absence row: r187 ships no contact-shadow module and
 * no contact-shadow export, so there is no r187 name to map, no native pass
 * to add next to SSAO/GTAO, and no pixel comparison to run. The three.js
 * contact-shadow *example* composes the effect from existing pieces — an
 * orthographic depth render plus the HorizontalBlurShader /
 * VerticalBlurShader ground blur — rather than shipping a module.
 *
 * These checks keep that row honest against the installed package itself:
 *
 * 1. the pinned package really is 0.187.0, and the 30 module rows the ledger
 *    tabulates are read back out of the `examples/jsm/postprocessing`
 *    directory itself through a checker whose negative self-test feeds it a
 *    synthetic contact-named module — so deleting the directory check, or
 *    weakening its /contact/i filter, fails here and not only in review;
 * 2. no filename anywhere in the installed package matches /contact/i, and
 *    no export statement in any module does either;
 * 3. the word contact appears only inside comment lines, in exactly the three
 *    files the ledger row names;
 * 4. the ledger row exists, contains `0.187.0` and `not in r187`, and does
 *    not borrow another pass's comparison page;
 * 5. the composition pieces the row cites (HorizontalBlurShader and
 *    VerticalBlurShader) really exist in the installed package.
 */

const here = dirname(fileURLToPath(import.meta.url));
let repoRoot = here;
while (!(
  existsSync(join(repoRoot, "docs/R187-POSTPROCESSING.md")) &&
  existsSync(join(repoRoot, "package.json"))
)) {
  const parent = dirname(repoRoot);
  if (parent === repoRoot) throw new Error("repository root not found");
  repoRoot = parent;
}

const require = createRequire(import.meta.url);
/** `three/addons` resolves into `examples/jsm/` inside the pinned package. */
const jsmRoot = dirname(require.resolve("three/addons"));
const packageRoot = dirname(dirname(jsmRoot));

const packageJson = JSON.parse(
  readFileSync(join(packageRoot, "package.json"), "utf8"),
) as { version: string };

/** The only files in the installed package whose *content* mentions contact. */
const CONTACT_COMMENT_FILES = [
  "examples/jsm/lighting/vxgi/VXGINode.js",
  "examples/jsm/lighting/vxgi/VXGIVolume.js",
  "examples/jsm/tsl/display/SSSNode.js",
];

/**
 * The directory check itself: reads a directory and throws when any filename
 * matches /contact/i, returning the sorted listing otherwise. The negative
 * self-test below exercises both outcomes, so a review that deletes or
 * weakens the check fails this file.
 */
function requireNoContactModule(dir: string): string[] {
  const listing = readdirSync(dir).sort();
  const offenders = listing.filter((name) => /contact/i.test(name));
  if (offenders.length > 0) {
    throw new Error(
      `contact shadows are not in r187; found ${offenders.join(", ")} in ${dir}`,
    );
  }
  return listing;
}

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

/** Relative POSIX paths of every file in the installed three package. */
const packageFiles = walk(packageRoot).map((path) =>
  relative(packageRoot, path).split(sep).join("/"),
);

/** Module names in the ledger's first column, excluding the Absence row. */
const ledgerModules = readFileSync(
  join(repoRoot, "docs/R187-POSTPROCESSING.md"),
  "utf8",
)
  .split("\n")
  .map((line) => /^\| ([A-Za-z][A-Za-z0-9]*)\s+\|/.exec(line)?.[1])
  .filter((name): name is string => name !== undefined);

it("pins the installed three package at 0.187.0", () => {
  expect(packageJson.version).toBe("0.187.0");
});

it("reads examples/jsm/postprocessing: the ledger's 30 modules, none matching /contact/i", () => {
  const listing = requireNoContactModule(join(jsmRoot, "postprocessing"));
  expect(ledgerModules, "the ledger tabulates the 30 modules").toHaveLength(30);
  expect(
    listing,
    "the directory holds exactly the modules the ledger names",
  ).toEqual(ledgerModules.map((name) => `${name}.js`).sort());
});

it("the directory check catches a synthetic contact module and passes a clean one", () => {
  const offender = mkdtempSync(join(tmpdir(), "contact-absence-offender-"));
  const clean = mkdtempSync(join(tmpdir(), "contact-absence-clean-"));
  try {
    writeFileSync(join(offender, "EffectComposer.js"), "");
    writeFileSync(join(offender, "ContactShadowsPass.js"), "");
    expect(() => requireNoContactModule(offender)).toThrow(
      /ContactShadowsPass\.js/,
    );
    writeFileSync(join(clean, "RenderPass.js"), "");
    expect(requireNoContactModule(clean)).toEqual(["RenderPass.js"]);
  } finally {
    rmSync(offender, { recursive: true, force: true });
    rmSync(clean, { recursive: true, force: true });
  }
});

it("finds no filename in the whole installed package matching /contact/i", () => {
  expect(
    packageFiles.filter((path) => /contact/i.test(path)),
    "no file under the package root is named after contact shadows",
  ).toEqual([]);
});

it("finds no export name matching /contact/i in any module", () => {
  const offenders: string[] = [];
  for (const path of packageFiles.filter((path) => path.endsWith(".js"))) {
    for (const line of readFileSync(join(packageRoot, path), "utf8").split(
      "\n",
    )) {
      if (/^export\b/.test(line) && /contact/i.test(line)) {
        offenders.push(`${path}: ${line.trim()}`);
      }
    }
  }
  expect(offenders, "no module exports a contact-shadow name").toEqual([]);
});

it("confines the word contact to comment lines in the three files the row names", () => {
  const commenting = new Set<string>();
  for (const path of packageFiles.filter((path) => path.endsWith(".js"))) {
    for (const line of readFileSync(join(packageRoot, path), "utf8").split(
      "\n",
    )) {
      if (!/contact/i.test(line)) continue;
      const trimmed = line.trim();
      expect(
        trimmed.startsWith("*") ||
          trimmed.startsWith("//") ||
          trimmed.startsWith("/*"),
        `${path} mentions contact outside a comment: ${trimmed}`,
      ).toBe(true);
      commenting.add(path);
    }
  }
  expect([...commenting].sort()).toEqual(CONTACT_COMMENT_FILES);
});

it("keeps the HorizontalBlurShader and VerticalBlurShader composition pieces installed", () => {
  for (const shader of ["HorizontalBlurShader.js", "VerticalBlurShader.js"]) {
    expect(packageFiles, `${shader} is installed`).toContain(
      `examples/jsm/shaders/${shader}`,
    );
  }
});

it("records the absence in exactly one ledger row with the verified facts", () => {
  const doc = readFileSync(
    join(repoRoot, "docs/R187-POSTPROCESSING.md"),
    "utf8",
  );
  const rows = doc
    .split("\n")
    .filter((line) => line.startsWith("|") && /contact/i.test(line));
  expect(rows, "exactly one contact-shadow ledger row").toHaveLength(1);
  const row = rows[0];
  expect(row).toContain("Absence");
  expect(row).toContain("0.187.0");
  expect(row).toContain("not in r187");
  expect(row, "no contact-shadow module or export is claimed").toContain(
    "no contact-shadow module",
  );
  expect(
    row,
    "the composition, not a module, is what r187's example uses",
  ).toContain("orthographic depth render");
  expect(row, "the blur pieces are named").toContain("HorizontalBlurShader");
  expect(
    row,
    "no other pass's comparison page stands in for contact shadows",
  ).not.toMatch(/tests\/browser/);
  expect(row, "SSAO is not renamed or linked as the comparison").not.toMatch(
    /ssao/i,
  );
});
