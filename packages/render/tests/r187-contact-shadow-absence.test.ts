import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

/**
 * Documented absence of contact shadows in `three@0.187.0` (#1388).
 *
 * [R187-POSTPROCESSING.md](../../../docs/R187-POSTPROCESSING.md) records
 * contact shadows as an Absence row: r187 ships no contact-shadow module and
 * no contact-shadow export, so there is no r187 name to map, no native pass
 * to add next to SSAO/GTAO, and no pixel comparison to run. The three.js
 * contact-shadow *example* composes the effect from existing pieces — an
 * orthographic depth render plus the HorizontalBlurShader /
 * VerticalBlurShader ground blur — rather than shipping a module.
 *
 * A search of the whole published package found no filename and no export
 * matching /contact/i. The word appears only in comments, in three files:
 * `lighting/vxgi/VXGINode.js`, `lighting/vxgi/VXGIVolume.js` and
 * `tsl/display/SSSNode.js` under `examples/jsm`.
 *
 * These checks keep the ledger honest:
 *
 * 1. its module rows are exactly the files of `examples/jsm/postprocessing`
 *    in that package, and none is named after contact shadows;
 * 2. the absence row exists, contains `0.187.0` and `not in r187`, and does
 *    not borrow another pass's comparison page.
 */

/** The files of `examples/jsm/postprocessing` in three@0.187.0. */
const R187_POSTPROCESSING_FILES = [
  "AfterimagePass.js",
  "BloomPass.js",
  "BokehPass.js",
  "ClearPass.js",
  "CubeTexturePass.js",
  "DotScreenPass.js",
  "EffectComposer.js",
  "FXAAPass.js",
  "FilmPass.js",
  "GTAOPass.js",
  "GlitchPass.js",
  "HalftonePass.js",
  "LUTPass.js",
  "MaskPass.js",
  "OutlinePass.js",
  "OutputPass.js",
  "Pass.js",
  "RenderPass.js",
  "RenderPixelatedPass.js",
  "RenderTransitionPass.js",
  "SAOPass.js",
  "SMAAPass.js",
  "SSAARenderPass.js",
  "SSAOPass.js",
  "SSRPass.js",
  "SavePass.js",
  "ShaderPass.js",
  "TAARenderPass.js",
  "TexturePass.js",
  "UnrealBloomPass.js",
];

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

/** Module names in the ledger's first column, excluding the Absence row. */
const ledgerModules = readFileSync(
  join(repoRoot, "docs/R187-POSTPROCESSING.md"),
  "utf8",
)
  .split("\n")
  .map((line) => /^\| ([A-Za-z][A-Za-z0-9]*)\s+\|/.exec(line)?.[1])
  .filter((name): name is string => name !== undefined);

it("names the ledger's 30 modules after the recorded r187 files, none matching /contact/i", () => {
  expect(ledgerModules, "the ledger tabulates the 30 modules").toHaveLength(30);
  expect(ledgerModules.map((name) => `${name}.js`).sort()).toEqual(
    R187_POSTPROCESSING_FILES,
  );
  expect(ledgerModules.filter((name) => /contact/i.test(name))).toEqual([]);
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
