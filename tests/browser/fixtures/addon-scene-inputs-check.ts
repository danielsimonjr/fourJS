import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  BOX_COLOR,
  CLEAR,
  COLOR_UNIT,
  GATES,
  MIN_GATE_DEPTH_GAP,
  OCCLUSION_GATES,
  SAMPLED_TEXELS,
  SILHOUETTES,
  SPHERE_COLOR,
  SPHERE_NORMAL_DEVIATION,
  floatTolerance,
  halfFloatUnit,
  sceneTexel,
  unpackRGBToNormal,
} from "./addon-scene-inputs-expected.mjs";

interface TexelRow {
  readonly name: string;
  readonly bx: number;
  readonly by: number;
  readonly actual: number[];
  readonly reference: number[];
}

interface TextureRow {
  readonly texture: string;
  readonly texels: TexelRow[];
}

interface ProbeResult {
  readonly gpu: boolean;
  readonly rows: TextureRow[];
}

/** The texture kinds the harness builds, in page order. */
const TEXTURES = ["color", "depth", "normal"] as const;

/** Gate texels that must match the oracle, including occlusion rows. */
const MATCHED_GATES = [...GATES, ...OCCLUSION_GATES];

/** The two engines' readbacks a texel row carries. */
type Side = "actual" | "reference";
const SIDES: readonly Side[] = ["actual", "reference"];

const label = (texture: string, texel: TexelRow) =>
  `${texture} texel ${texel.name} ${String(texel.bx)},${String(texel.by)}`;

const texelRgb = (row: TexelRow, side: Side): [number, number, number] => [
  row[side][0],
  row[side][1],
  row[side][2],
];

/**
 * The r187 scene-input harness self-check (#1409e-0): the shared 32×32 scene
 * rendered by fourJS and by r187 on whichever Playwright project loads the
 * page, its colour, window depth and packed view-space normals held to the
 * renderer-free CPU oracle at the gate texels.
 *
 * Four things are asserted:
 *
 * 1. every gate texel of every texture (the four interior gates plus the
 *    box-occludes-sphere occlusion row) matches the oracle per channel, on
 *    fourJS and on r187;
 * 2. fourJS and r187 agree on every gate channel, with a cross-engine bound
 *    far below the oracle tolerance (the engines' depth sources differ only
 *    in 24-bit depth-buffer quantization and float32 noise);
 * 3. the inputs are **not constants**: the object gates' depths are pairwise
 *    apart by more than the tolerance on both engines and in the oracle, the
 *    packed normals unpack to distinct directions plus the background zero,
 *    and the colours are the two object colours plus the clear — no gate row
 *    equals the clear colour or another gate;
 * 4. the silhouette texels are printed and gated for nothing.
 */
export function registerAddonSceneInputsTest(): void {
  test("harness colour, window depth and packed normals match r187 and the CPU oracle", async ({
    page,
  }, info) => {
    await loadProbe(
      page,
      "addon-scene-inputs-page.mjs",
      "[data-addon-scene-inputs='ready']",
    );
    const result = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            addonSceneInputsProbe(gpu: boolean): Promise<ProbeResult>;
          }
        ).addonSceneInputsProbe(gpu),
      info.project.name === "webgpu",
    );
    const byTexture = new Map(result.rows.map((row) => [row.texture, row]));
    const texture = (name: string): TextureRow => {
      const row = byTexture.get(name);
      if (row === undefined) throw new Error(`Missing texture ${name}`);
      return row;
    };
    const texel = (row: TextureRow, name: string): TexelRow => {
      const found = row.texels.find((entry) => entry.name === name);
      if (found === undefined) throw new Error(`Missing texel ${name}`);
      return found;
    };

    // The page samples exactly the oracle's texel set, in order, on both
    // engines — a texel cannot be dropped or invented on one side.
    expect(result.rows.map((row) => row.texture)).toEqual([...TEXTURES]);
    for (const name of TEXTURES)
      expect(
        texture(name).texels.map((entry) => [entry.name, entry.bx, entry.by]),
      ).toEqual(SAMPLED_TEXELS.map(({ name, bx, by }) => [name, bx, by]));

    for (const gate of OCCLUSION_GATES) {
      const oracle = sceneTexel(gate.bx, gate.by);
      expect(
        oracle.kind,
        `occlusion gate ${gate.name} shows the nearer box surface`,
      ).toBe("box");
    }

    // --- 1. every gate texel against the renderer-free oracle ------------
    for (const gate of MATCHED_GATES) {
      const oracle = sceneTexel(gate.bx, gate.by);
      const color = texel(texture("color"), gate.name);
      const depth = texel(texture("depth"), gate.name);
      const normal = texel(texture("normal"), gate.name);
      for (const side of SIDES) {
        // Colour: the RGBA8 quantization of the oracle's value, one LSB of
        // slack for the engines' rounding.
        for (let c = 0; c < 4; c++) {
          const quantized = Math.round(oracle.color[c] * 255) / 255;
          expect(
            Math.abs(color[side][c] - quantized),
            `${label("color", color)} channel ${String(c)} (${side}) vs CPU`,
          ).toBeLessThanOrEqual(COLOR_UNIT);
        }
        // Depth: window depth in red, the other channels the pass's constants.
        expect(
          Math.abs(depth[side][0] - oracle.depth),
          `${label("depth", depth)} red (${side}) vs CPU window depth`,
        ).toBeLessThanOrEqual(floatTolerance(oracle.depth));
        expect(depth[side][1], `${label("depth", depth)} green (${side})`).toBe(
          0,
        );
        expect(depth[side][2], `${label("depth", depth)} blue (${side})`).toBe(
          0,
        );
        expect(depth[side][3], `${label("depth", depth)} alpha (${side})`).toBe(
          1,
        );
        // Normals: packed view-space normals. The box faces are exact; the
        // sphere's tessellated shading carries the measured
        // SPHERE_NORMAL_DEVIATION term on top of the write units.
        const sphereTerm = gate.name === "sphere" ? SPHERE_NORMAL_DEVIATION : 0;
        for (let c = 0; c < 3; c++)
          expect(
            Math.abs(normal[side][c] - oracle.normal[c]),
            `${label("normal", normal)} channel ${String(c)} (${side}) vs CPU`,
          ).toBeLessThanOrEqual(floatTolerance(oracle.normal[c]) + sphereTerm);
        expect(
          normal[side][3],
          `${label("normal", normal)} alpha (${side})`,
        ).toBe(1);
      }
    }

    // The background gate is the exact clear: colour, depth 1, packed zero.
    const background = GATES[0];
    if (
      background.name !== "background" ||
      background.bx !== 0 ||
      background.by !== 0
    )
      throw new Error("The background gate must be texel (0, 0)");
    for (const side of SIDES) {
      for (let c = 0; c < 3; c++) {
        expect(
          Math.abs(
            texel(texture("color"), "background")[side][c] -
              Math.round(CLEAR[c] * 255) / 255,
          ),
          `background colour channel ${String(c)} (${side})`,
        ).toBeLessThanOrEqual(COLOR_UNIT);
        expect(
          texel(texture("depth"), "background")[side][0],
          `background depth is the clear depth 1 (${side})`,
        ).toBe(1);
        expect(
          texel(texture("normal"), "background")[side][c],
          `background normal channel ${String(c)} (${side})`,
        ).toBe(0.5);
      }
    }

    // --- 2. fourJS equals r187 on every gate channel ----------------------
    // The bound is one half-float write unit: the engines compute the same
    // analytic value to a few 1e-6, so they land on the same half-float or —
    // only if a value sat within ~1e-5 of a rounding midpoint, which no gate
    // value here does — one step apart at most. The colour bound is one RGBA8
    // LSB for the same reason.
    for (const gate of MATCHED_GATES)
      for (const name of TEXTURES) {
        const row = texel(texture(name), gate.name);
        for (let c = 0; c < 4; c++)
          expect(
            Math.abs(row.actual[c] - row.reference[c]),
            `${label(name, row)} channel ${String(c)} fourJS vs r187`,
          ).toBeLessThanOrEqual(
            name === "color" ? COLOR_UNIT : halfFloatUnit(row.reference[c]),
          );
      }

    // --- 3. the inputs are not constants ----------------------------------
    // The oracle's own gate values are pairwise apart — the scene the page
    // draws has the variation the later packets need. Asserted first so a
    // degenerate scene fails here, before the engines can be blamed.
    const gateOracles = GATES.map((gate) => ({
      name: gate.name,
      ...sceneTexel(gate.bx, gate.by),
    }));
    const objectGates = gateOracles.filter(
      (gate) => gate.kind !== "background",
    );
    for (let a = 0; a < objectGates.length; a++)
      for (let b = a + 1; b < objectGates.length; b++) {
        const first = objectGates[a];
        const second = objectGates[b];
        expect(
          Math.abs(first.depth - second.depth),
          `oracle depths of ${first.name} and ${second.name} differ`,
        ).toBeGreaterThan(MIN_GATE_DEPTH_GAP / 2);
        const unpackedFirst = unpackRGBToNormal(first.normal);
        const unpackedSecond = unpackRGBToNormal(second.normal);
        expect(
          Math.hypot(
            unpackedFirst[0] - unpackedSecond[0],
            unpackedFirst[1] - unpackedSecond[1],
            unpackedFirst[2] - unpackedSecond[2],
          ),
          `oracle normals of ${first.name} and ${second.name} differ`,
        ).toBeGreaterThan(4 * floatTolerance(0.5));
        expect(
          first.color[0] !== second.color[0] ||
            first.color[1] !== second.color[1],
          `oracle colours of ${first.name} and ${second.name} differ`,
        ).toBe(first.kind !== second.kind);
      }
    for (const gate of objectGates) {
      expect(
        gate.color[0] !== CLEAR[0] ||
          gate.color[1] !== CLEAR[1] ||
          gate.color[2] !== CLEAR[2],
        `oracle colour of ${gate.name} is off the clear colour`,
      ).toBe(true);
      expect(
        Math.abs(gate.depth - 1),
        `oracle depth of ${gate.name} is off the background depth`,
      ).toBeGreaterThan(4 * floatTolerance(gate.depth));
    }

    // The same pairwise variation, on each engine's own pixels: a harness that
    // returned one constant depth, one normal direction or one colour fails
    // here even if the oracle above were wrong in the same way.
    for (const side of SIDES) {
      for (let a = 0; a < objectGates.length; a++)
        for (let b = a + 1; b < objectGates.length; b++) {
          const first = objectGates[a];
          const second = objectGates[b];
          const firstDepth = texel(texture("depth"), first.name)[side][0];
          const secondDepth = texel(texture("depth"), second.name)[side][0];
          expect(
            Math.abs(firstDepth - secondDepth),
            `${first.name} and ${second.name} depths differ (${side})`,
          ).toBeGreaterThan(MIN_GATE_DEPTH_GAP / 2);
          const firstNormal = unpackRGBToNormal(
            texelRgb(texel(texture("normal"), first.name), side),
          );
          const secondNormal = unpackRGBToNormal(
            texelRgb(texel(texture("normal"), second.name), side),
          );
          expect(
            Math.hypot(
              firstNormal[0] - secondNormal[0],
              firstNormal[1] - secondNormal[1],
              firstNormal[2] - secondNormal[2],
            ),
            `${first.name} and ${second.name} normals differ (${side})`,
          ).toBeGreaterThan(4 * floatTolerance(0.5));
          const firstColor = texelRgb(
            texel(texture("color"), first.name),
            side,
          );
          const secondColor = texelRgb(
            texel(texture("color"), second.name),
            side,
          );
          expect(
            firstColor[0] !== secondColor[0] ||
              firstColor[1] !== secondColor[1],
            `${first.name} and ${second.name} colours differ (${side})`,
          ).toBe(first.kind !== second.kind);
          expect(
            firstColor[0] !== CLEAR[0] ||
              firstColor[1] !== CLEAR[1] ||
              firstColor[2] !== CLEAR[2],
            `${first.name} colour is off the clear colour (${side})`,
          ).toBe(true);
        }
      // Packed normals decode to unit vectors at the object gates, so the
      // unpackRGBToNormal round trip is the one the later packets read.
      for (const gate of objectGates) {
        const unpacked = unpackRGBToNormal(
          texelRgb(texel(texture("normal"), gate.name), side),
        );
        expect(
          Math.hypot(unpacked[0], unpacked[1], unpacked[2]),
          `${gate.name} unpacked normal is unit length (${side})`,
        ).toBeGreaterThan(0.99);
      }
      // Every object gate's colour is its surface's own colour, not a blend:
      // the box gate is pure red and the sphere gate pure green, so a material
      // wired to the wrong mesh fails.
      const frontColor = texelRgb(texel(texture("color"), "box-front"), side);
      const sphereGateColor = texelRgb(texel(texture("color"), "sphere"), side);
      expect(
        Math.abs(frontColor[0] - BOX_COLOR[0]) <= COLOR_UNIT &&
          Math.abs(frontColor[1] - BOX_COLOR[1]) <= COLOR_UNIT,
        "the box gate draws the box colour",
      ).toBe(true);
      expect(
        Math.abs(sphereGateColor[0] - SPHERE_COLOR[0]) <= COLOR_UNIT &&
          Math.abs(sphereGateColor[1] - SPHERE_COLOR[1]) <= COLOR_UNIT,
        "the sphere gate draws the sphere colour",
      ).toBe(true);
    }

    // --- 4. silhouette texels are printed and not gated -------------------
    for (const silhouette of SILHOUETTES) {
      const oracle = sceneTexel(silhouette.bx, silhouette.by);
      const lines = TEXTURES.map((name) => {
        const row = texel(texture(name), silhouette.name);
        return `${name}: fourJS [${row.actual.map((value) => value.toFixed(4)).join(", ")}] r187 [${row.reference.map((value) => value.toFixed(4)).join(", ")}] oracle ${oracle.kind}`;
      });
      console.log(
        `silhouette ${silhouette.name} ${String(silhouette.bx)},${String(silhouette.by)}\n  ${lines.join("\n  ")}`,
      );
    }
  });
}
