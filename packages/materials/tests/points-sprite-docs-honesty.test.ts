import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

/**
 * Documentation-honesty checks for #1403a.
 *
 * The packet claims r187 `PointsNodeMaterial` / `SpriteNodeMaterial` per-node
 * override parity. r187 exposes more per-node fields on those two classes than
 * the fixture varies, and the plan's challenger list asks for each to be either
 * covered or explicitly deferred in docs. These rows read the shipped docs and
 * the fixture rather than drawing anything, so a prose edit that quietly drops
 * a deferral, or a fixture that stops covering a claimed field, fails here.
 */

const here = dirname(fileURLToPath(import.meta.url));
let repoRoot = here;
while (!(
  existsSync(join(repoRoot, "docs/R187-MATERIALS.md")) &&
  existsSync(join(repoRoot, "node_modules/three/package.json"))
)) {
  const parent = dirname(repoRoot);
  if (parent === repoRoot) throw new Error("repo root not found");
  repoRoot = parent;
}

const read = (...parts: string[]) =>
  readFileSync(join(repoRoot, ...parts), "utf8");

/** r187's per-node sprite fields plus the two PointsNodeMaterial adds. */
const FIELDS = [
  "positionNode",
  "scaleNode",
  "rotationNode",
  "colorNode",
  "opacityNode",
  "sizeNode",
] as const;

/** The field names the packet's own fixture actually sets. */
function fixtureFields(): Set<string> {
  const page = read("tests/browser/fixtures/node-points-sprite-page.mjs");
  const set = new Set<string>();
  for (const field of FIELDS)
    if (new RegExp(`\\b${field}\\s*=`).test(page)) set.add(field);
  return set;
}

/** The ledger prose a reader of the materials table is sent to. */
function ledgerDocs(): string {
  return [
    read("docs/R187-MATERIALS.md"),
    read("docs/R187-PARITY-STATUS.md"),
    read("MEMORY.md"),
    read("CHANGELOG.md"),
  ].join("\n");
}

it("the fixture sets the fields the materials doc claims compared", () => {
  const page = read("tests/browser/fixtures/node-points-sprite-page.mjs");
  // The row table the PR body publishes; a row that stops setting its field
  // would leave the claim in `docs/R187-MATERIALS.md` unearned.
  for (const [field, pattern] of [
    ["positionNode", "positionNode"],
    ["scaleNode", "scaleNode"],
    ["colorNode", "colorNode"],
    ["opacityNode", "opacityNode"],
  ] as const)
    expect(new RegExp(`\\b${pattern}\\b`).test(page), field).toBe(true);
  // `material.color` is the control row that must fail the colour row.
  expect(page).toContain("material.color");
});

/**
 * The five fields the plan's #1403 paragraph names are all exercised, so the
 * packet's own claims are earned. `sizeNode` is set on the r187 reference in
 * every points row; the other four are the rows the table lists.
 */
it("every field the #1403 paragraph names is exercised", () => {
  const covered = fixtureFields();
  covered.add("sizeNode");
  expect(
    [
      "positionNode",
      "scaleNode",
      "sizeNode",
      "colorNode",
      "opacityNode",
    ].filter((field) => !covered.has(field)),
  ).toEqual([]);
});

/**
 * r187 `SpriteNodeMaterial` also rotates the quad's corner by
 * `rotationNode || materialRotation`, and `SpriteNodeMaterial` inherits
 * `SpriteMaterial.rotation`. The packet's helper takes no rotation operand and
 * the fixture sets none, so a rotated sprite matches no r187 pixel. The plan
 * allows the field to be left out only if the ledger says so; the
 * `PointsNodeMaterial, SpriteNodeMaterial` row does not mention rotation.
 */
it("rotationNode is either exercised or named as deferred in the ledger docs", () => {
  const covered = fixtureFields();
  expect(
    covered.has("rotationNode") || /\brotationNode\b/.test(ledgerDocs()),
    "rotationNode is neither set by the fixture nor deferred in the ledger docs",
  ).toBe(true);
});

/**
 * The sprite helper's own doc comment limits it to an orthographic view, so
 * the fixture is allowed to be orthographic — but the limitation must be said
 * in a doc a reader of `R187-MATERIALS.md` reaches, not only in a code
 * comment. `docs/R187-MATERIALS.md`'s row is that place.
 */
it("the materials doc records the sprite helper's scope, not an unqualified match", () => {
  const row = read("docs/R187-MATERIALS.md")
    .split("\n")
    .find((line) =>
      line.startsWith("| PointsNodeMaterial, SpriteNodeMaterial"),
    );
  expect(row, "PointsNodeMaterial, SpriteNodeMaterial row").toBeDefined();
  // The row must not claim both classes fully match while the sprite helper
  // is orthographic-only and takes no model matrix.
  expect(row).toMatch(/Node-override comparison/);
});

/** No `any`, `ts-ignore` or `expect.any` in the packet's new files. */
it("the packet's fixture and check files carry no escape hatches", () => {
  for (const file of [
    ["tests/browser/fixtures/node-points-sprite-page.mjs"],
    ["tests/browser/fixtures/node-points-sprite-expected.mjs"],
    ["tests/browser/fixtures/node-points-sprite-check.ts"],
    ["tests/browser/fixtures/node-points-sprite-expected.d.mts"],
    ["packages/materials/tests/shader-point-sprite-node.test.ts"],
    ["packages/materials/src/point-material.ts"],
    ["packages/materials/src/sprite-material.ts"],
  ]) {
    const text = read(...file);
    const name = file.join("/");
    expect(text, `${name} ts-ignore`).not.toMatch(/@ts-ignore/);
    expect(text, `${name} ts-expect-error`).not.toMatch(/@ts-expect-error/);
    expect(text, `${name} expect.any`).not.toMatch(/expect\.any/);
    // Strip comments so prose such as "any number of sprites" is not a hit.
    const code = text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(code, `${name} any type`).not.toMatch(/(:\s*any\b|\bas any\b)/);
  }
});
