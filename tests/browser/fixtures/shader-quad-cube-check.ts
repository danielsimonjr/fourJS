import { expect, test, type Page } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  CLEAR,
  cubePatternPoint,
  expectedCubeFaceColor,
  expectedCubePatternColor,
  expectedQuadColor,
  expectedQuadColorAt,
} from "./shader-quad-cube-expected.mjs";

/** Quad target edge in texels — small enough that every texel is inspectable. */
const QUAD_SIZE = 4;

/**
 * The quad readback texels this spec compares, `[column, row from the bottom]`
 * (fourJS `readPixels` order). Both are off-center, so a vertically mirrored
 * fullscreen triangle — r187's `flipY` quad geometry — fails the green channel
 * while a center texel would still match.
 */
const QUAD_TEXELS: readonly (readonly [number, number])[] = [
  [1, 1],
  [1, 2],
];

/** Cube face edge in texels. */
const CUBE_SIZE = 4;

/** The cube-face readback texel, off-center on the face. */
const CUBE_TEXEL: readonly [number, number] = [1, 2];

/** One half-float ulp of `value`'s magnitude — the comparison unit. */
function halfFloatUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

/** The RGBA texel at `(px, py from the bottom)` of a flat row-major dump. */
function flatTexel(
  dump: readonly number[],
  px: number,
  py: number,
  size: number,
): readonly number[] {
  const start = (py * size + px) * 4;
  return dump.slice(start, start + 4);
}

/** The RGBA texel at `(px, py from the bottom)` of a per-texel dump. */
function texel(
  dump: readonly (readonly number[])[],
  px: number,
  py: number,
  size: number,
): readonly number[] {
  return dump[py * size + px];
}

interface QuadResult {
  readonly gpu: boolean;
  /** fourJS `readPixels`, 16 RGBA texels, rows bottom-to-top. */
  readonly nativeTexels: number[];
  /** r187 texels as `readRenderTargetPixelsAsync` returned them. */
  readonly refTexels: readonly (readonly number[])[];
}

interface CubeResult {
  readonly gpu: boolean;
  /** six faces × 16 texels, fourJS GL face order, rows bottom-to-top. */
  readonly nativeFaces: readonly (readonly (readonly number[])[])[];
  /** six faces as r187 returned them, in r187's face indices. */
  readonly refFaces: readonly (readonly (readonly number[])[])[];
}

interface ProbeResult {
  readonly quad: QuadResult;
  readonly cube: CubeResult;
  /** One quad comparison per target size, in image-space texel order. */
  readonly shapes: Readonly<
    Record<
      string,
      {
        readonly width: number;
        readonly height: number;
        readonly nativeTexels: readonly number[];
        readonly refTexels: readonly number[];
      }
    >
  >;
  /** Patterned cube captures: the within-face orientation probe. */
  readonly patterns: Readonly<
    Record<
      string,
      {
        readonly size: number;
        readonly nativeFaces: readonly (readonly (readonly number[])[])[];
        readonly refFaces: readonly (readonly (readonly number[])[])[];
      }
    >
  >;
  /** An authored cube re-captured through both fourJS cube classes. */
  readonly roundTrip: {
    readonly size: number;
    readonly authored: readonly number[];
    readonly rig: readonly number[];
    readonly target: readonly number[];
  };
  /** r187 `QuadMesh` through r187's classic `WebGLRenderer`. */
  readonly classic: {
    readonly isWebGLRenderer: boolean;
    readonly threw: boolean;
    readonly message: string;
    readonly texels: readonly (readonly number[])[];
  };
}

declare global {
  interface Window {
    quadCubeProbe?: (gpu: boolean) => Promise<ProbeResult>;
  }
}

async function runProbe(page: Page, gpu: boolean): Promise<ProbeResult> {
  await loadProbe(page, "shader-quad-cube-page.mjs", "[data-quad-cube=ready]");
  const probe = await page.evaluate((g) => window.quadCubeProbe!(g), gpu);
  expect(probe, "the page must return both dumps").toBeTruthy();
  return probe;
}

/**
 * The r187 `three/tsl` `QuadMesh` and `CubeRenderTarget` comparisons (#1398a).
 * The `webgpu` project drives the page's WebGPU path; the `chromium` project
 * drives WebGL2. Readback row order differs by engine and backend — fourJS is
 * bottom-up everywhere, r187 is bottom-up on WebGL and top-down on WebGPU — so
 * each side of a row is indexed with its own order and both are the same image
 * texel.
 */
export function registerShaderQuadCubeTest(): void {
  test("QuadMesh fullscreen triangle matches r187", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const { quad } = await runProbe(page, gpu);
    for (const [px, py] of QUAD_TEXELS) {
      const native = flatTexel(quad.nativeTexels, px, py, QUAD_SIZE);
      expect(native, "fourJS quad texel").toHaveLength(4);
      const refRow = gpu ? QUAD_SIZE - 1 - py : py;
      const reference = quad.refTexels[refRow * QUAD_SIZE + px];
      expect(reference, "r187 quad texel").toBeTruthy();
      const expected = expectedQuadColor(px, py, QUAD_SIZE);
      for (const [channel, value] of expected.entries()) {
        const bound = halfFloatUnit(value) * 3;
        expect(
          Math.abs(native[channel] - value),
          `fourJS texel (${px},${py}) channel ${channel}: ${JSON.stringify(native)}`,
        ).toBeLessThanOrEqual(bound);
        expect(
          Math.abs(reference[channel] - value),
          `r187 texel (${px},${refRow}) channel ${channel}: ${JSON.stringify(reference)}`,
        ).toBeLessThanOrEqual(bound);
        expect(
          native[channel],
          `fourJS === r187 at (${px},${py}): ${JSON.stringify({ native, reference })}`,
        ).toBe(reference[channel]);
        if (channel < 3)
          expect(
            Math.abs(native[channel] - CLEAR[channel]),
            `texel (${px},${py}) must differ from the clear colour`,
          ).toBeGreaterThan(halfFloatUnit(value) * 3);
      }
      expect(
        Math.max(
          ...[0, 1, 2].map((channel) =>
            Math.abs(native[channel] - CLEAR[channel]),
          ),
        ),
        `texel (${px},${py}) must differ from the clear colour as a colour`,
      ).toBeGreaterThan(0.01);
    }
  });

  test("CubeRenderTarget faces match r187", async ({ page }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const { cube } = await runProbe(page, gpu);
    const [plusX, minusX] = [0, 1].map((face) =>
      texel(cube.nativeFaces[face], CUBE_TEXEL[0], CUBE_TEXEL[1], CUBE_SIZE),
    );
    for (let face = 0; face < 6; face++) {
      const native = texel(
        cube.nativeFaces[face],
        CUBE_TEXEL[0],
        CUBE_TEXEL[1],
        CUBE_SIZE,
      );
      expect(native, `fourJS face ${face} texel`).toHaveLength(4);
      const expected = expectedCubeFaceColor(face);
      // After Y-normalization of r187's dump, WebGL matches fourJS face `f`
      // at the same texel (`same`). WebGPU stores the two X hemispheres under
      // swapped face indices and needs rot180 on the mapped face.
      const refFace = gpu && face < 2 ? 1 - face : face;
      const refPx = gpu ? CUBE_SIZE - 1 - CUBE_TEXEL[0] : CUBE_TEXEL[0];
      const refPy = gpu ? CUBE_SIZE - 1 - CUBE_TEXEL[1] : CUBE_TEXEL[1];
      const reference = cube.refFaces[refFace][refPy * CUBE_SIZE + refPx];
      expect(reference, `r187 face ${refFace} texel`).toBeTruthy();
      for (const [channel, value] of expected.entries()) {
        const bound = halfFloatUnit(value) * 3;
        expect(
          Math.abs(native[channel] - value),
          `fourJS face ${face} channel ${channel}: ${JSON.stringify(native)}`,
        ).toBeLessThanOrEqual(bound);
        expect(
          Math.abs(reference[channel] - value),
          `r187 face ${refFace} channel ${channel}: ${JSON.stringify(reference)}`,
        ).toBeLessThanOrEqual(bound);
        expect(
          native[channel],
          `fourJS === r187 on face ${face}: ${JSON.stringify({ native, reference })}`,
        ).toBe(reference[channel]);
        if (channel < 3)
          expect(
            Math.abs(native[channel] - CLEAR[channel]),
            `face ${face} texel must differ from the clear colour`,
          ).toBeGreaterThan(halfFloatUnit(value) * 3);
      }
      expect(
        Math.max(
          ...[0, 1, 2].map((channel) =>
            Math.abs(native[channel] - CLEAR[channel]),
          ),
        ),
        `face ${face} texel must differ from the clear colour as a colour`,
      ).toBeGreaterThan(0.01);
    }
    expect(
      Math.max(
        ...[0, 1, 2].map((channel) =>
          Math.abs(plusX[channel] - minusX[channel]),
        ),
      ),
      `the +X and −X texels must differ as colours: ${JSON.stringify({ plusX, minusX })}`,
    ).toBeGreaterThan(0.01);
  });

  /**
   * The fullscreen triangle is not square, so a `u`/`v` swap or a substitution
   * of the target's edge for its width passes a `4 × 4` target and fails a
   * non-square one. This runs the same three-way comparison across the sizes a
   * pass actually gets: `1 × 1`, a prime edge, a wide and a tall target, and an
   * odd non-square one. Every texel is checked, corners and edges included —
   * the PR's own row samples two interior texels of one square target.
   */
  test("QuadMesh matches r187 at non-square and odd target sizes", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const { shapes } = await runProbe(page, gpu);
    const expectedSizes: Readonly<Record<string, readonly [number, number]>> = {
      square4: [4, 4],
      unit1: [1, 1],
      square2: [2, 2],
      square3: [3, 3],
      square6: [6, 6],
      wide: [8, 3],
      tall: [3, 8],
      odd: [5, 2],
    };
    for (const [name, [width, height]] of Object.entries(expectedSizes)) {
      const shape = shapes[name];
      expect(shape, `the page must return the ${name} target`).toBeTruthy();
      expect([shape.width, shape.height], `${name} target size`).toEqual([
        width,
        height,
      ]);
      expect(shape.nativeTexels, `${name} fourJS texel count`).toHaveLength(
        width * height * 4,
      );
      expect(shape.refTexels, `${name} r187 texel count`).toHaveLength(
        width * height * 4,
      );
      for (let py = 0; py < height; py++)
        for (let px = 0; px < width; px++) {
          const native = flatTexel(shape.nativeTexels, px, py, width);
          const reference = flatTexel(shape.refTexels, px, py, width);
          const expected = expectedQuadColorAt(px, py, width, height);
          for (const [channel, value] of expected.entries()) {
            const bound = halfFloatUnit(value) * 3;
            expect(
              Math.abs(native[channel] - value),
              `${name} (${px},${py}) fourJS channel ${channel}: ${JSON.stringify(native)} vs CPU ${JSON.stringify(expected)}`,
            ).toBeLessThanOrEqual(bound);
            expect(
              Math.abs(reference[channel] - value),
              `${name} (${px},${py}) r187 channel ${channel}: ${JSON.stringify(reference)} vs CPU ${JSON.stringify(expected)}`,
            ).toBeLessThanOrEqual(bound);
            expect(
              native[channel],
              `${name} (${px},${py}) fourJS === r187 channel ${channel}`,
            ).toBe(reference[channel]);
          }
        }
    }
  });

  /**
   * The orientation probe the PR's own ledger says it does not exercise:
   * its faces are solid colours, so a face rolled, mirrored or transposed
   * within itself produces the same texel. Here every face carries the same
   * world-space ramp, and each of the six faces is checked at every texel —
   * corners and edges as well as the interior — against a CPU oracle that
   * evaluates GL's cube lookup for that face. A solid face cannot fail this;
   * a face whose `up` vector is wrong rotates the ramp and does.
   */
  test("CubeRenderTarget face orientation matches the CPU cube oracle", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const { patterns } = await runProbe(page, gpu);
    for (const [name, size] of [
      ["cube", CUBE_SIZE],
      ["cube3", 3],
    ] as const) {
      const pattern = patterns[name];
      expect(pattern, `the page must return the ${name} capture`).toBeTruthy();
      expect(pattern.size, `${name} face edge`).toBe(size);
      expect(pattern.nativeFaces, `${name} face count`).toHaveLength(6);
      for (let face = 0; face < 6; face++) {
        const native = pattern.nativeFaces[face];
        const reference = pattern.refFaces[face];
        expect(native, `${name} fourJS face ${face}`).toHaveLength(size * size);
        expect(reference, `${name} r187 face ${face}`).toHaveLength(
          size * size,
        );
        // The ramp must actually vary across the face, or the row is vacuous.
        const first = native[0];
        const last = native[size * size - 1];
        expect(
          Math.max(
            ...[0, 1, 2].map((channel) =>
              Math.abs(first[channel] - last[channel]),
            ),
          ),
          `${name} face ${face} must carry a gradient, not a solid colour`,
        ).toBeGreaterThan(0.2);
        for (let py = 0; py < size; py++)
          for (let px = 0; px < size; px++) {
            const expected = expectedCubePatternColor(face, px, py, size);
            const texelValue = native[py * size + px];
            for (const [channel, value] of expected.entries()) {
              const bound = halfFloatUnit(value) * 3;
              expect(
                Math.abs(texelValue[channel] - value),
                `${name} fourJS face ${face} (${px},${py}) channel ${channel}: ` +
                  `${JSON.stringify(texelValue)} vs CPU ${JSON.stringify(expected)} ` +
                  `at ${JSON.stringify(cubePatternPoint(face, px, py, size))}`,
              ).toBeLessThanOrEqual(bound);
            }
          }
      }
    }
  });

  /**
   * r187's own cube layout, asserted rather than assumed. Its WebGL branch
   * stores GL order and its WebGPU branch stores −X in face 0, so the WebGPU
   * rows compare fourJS face `f` against r187 face `1 − f` for the two X faces.
   * The PR maps only the face index; the within-face orientation differs too,
   * and this pins exactly which transform each backend needs so the mapping in
   * the test above cannot drift silently.
   */
  test("r187 cube faces map onto the CPU oracle per backend", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const { patterns } = await runProbe(page, gpu);
    const pattern = patterns["cube"];
    const size = pattern.size;
    // Each candidate transform maps a fourJS image texel onto the r187 dump's.
    const transforms = {
      same: [0, 1, 0, 1],
      flipV: [0, 1, 1, -1],
      flipU: [1, -1, 0, 1],
      rot180: [1, -1, 1, -1],
    } as const;
    for (let face = 0; face < 6; face++) {
      const matches: string[] = [];
      for (let refFace = 0; refFace < 6; refFace++)
        for (const [label, [sx, , sy]] of Object.entries(transforms)) {
          let worst = 0;
          for (let py = 0; py < size; py++)
            for (let px = 0; px < size; px++) {
              const tx = sx === 0 ? px : size - 1 - px;
              const ty = sy === 0 ? py : size - 1 - py;
              const reference = pattern.refFaces[refFace][ty * size + tx];
              const expected = expectedCubePatternColor(face, px, py, size);
              for (const [channel, value] of expected.entries())
                worst = Math.max(worst, Math.abs(reference[channel] - value));
            }
          if (worst <= halfFloatUnit(0.5) * 3)
            matches.push(`${refFace}/${label}`);
        }
      const expectedMatch = gpu
        ? `${face < 2 ? 1 - face : face}/rot180`
        : `${face}/same`;
      expect(
        matches,
        `r187 face mapping for fourJS face ${face} (${gpu ? "WebGPU" : "WebGL2"})`,
      ).toEqual([expectedMatch]);
    }
  });

  /**
   * The layout invariant a caller actually depends on. `CubeCamera` is the
   * established fourJS cube capture — its published layout is what the cube
   * samplers, the background pass and the #1394b cube tests are written
   * against — so re-capturing an authored cube through it returns that cube.
   * `CubeRenderTarget` publishes a cube too, and a caller may hand either to
   * `setCubeBackground`; if the two disagree per face, an environment captured
   * through the new class is rotated relative to one captured through the old
   * one, and nothing in a solid-face comparison can see it.
   */
  test("CubeRenderTarget publishes the same cube layout as fourJS CubeCamera", async ({
    page,
  }, testInfo) => {
    const gpu = testInfo.project.name === "webgpu";
    const { roundTrip } = await runProbe(page, gpu);
    const { size } = roundTrip;
    expect(roundTrip.authored, "authored cube byte count").toHaveLength(
      6 * size * size * 4,
    );
    expect(roundTrip.rig, "CubeCamera byte count").toHaveLength(
      6 * size * size * 4,
    );
    expect(roundTrip.target, "CubeRenderTarget byte count").toHaveLength(
      6 * size * size * 4,
    );
    // `CubeCamera` is the control: an authored environment captured through it
    // must come back unchanged, or this fixture — not the class under test —
    // is what a red row would be reporting.
    const controlDiffering = roundTrip.rig.filter(
      (value, index) => value !== roundTrip.authored[index],
    ).length;
    expect(
      controlDiffering,
      "the CubeCamera control must reproduce the authored cube exactly",
    ).toBe(0);
    let worst = 0;
    let worstAt = "";
    for (let face = 0; face < 6; face++)
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          for (let channel = 0; channel < 4; channel++) {
            const index = ((face * size + y) * size + x) * 4 + channel;
            const difference = Math.abs(
              roundTrip.target[index] - roundTrip.rig[index],
            );
            if (difference > worst) {
              worst = difference;
              worstAt = `face ${face} (${x},${y}) row ${y} channel ${channel}`;
            }
          }
    expect(
      worst,
      `CubeRenderTarget and CubeCamera must publish the same face layout; ` +
        `worst byte difference ${worst} at ${worstAt}`,
    ).toBe(0);
  });

  /**
   * The plan requires the chromium spec to *assert* what r187 does with
   * `QuadMesh` on its classic `WebGLRenderer`, rather than skip the spec or
   * quietly substitute the WebGPU-class renderer (`forceWebGL`) the rest of
   * this file uses. `QuadMesh` is documented "for `WebGPURenderer` only", so
   * either outcome is acceptable — but it has to be recorded, and a target
   * left at the clear colour must not be reported as a pass.
   */
  test("r187 QuadMesh on the classic WebGLRenderer is recorded, not assumed", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name === "webgpu",
      "the classic WebGLRenderer runs in the chromium project",
    );
    const { classic } = await runProbe(page, false);
    expect(
      classic.isWebGLRenderer,
      "the probe must construct r187's classic WebGLRenderer",
    ).toBe(true);
    expect(classic.texels, "the classic renderer must read back").toHaveLength(
      QUAD_SIZE * QUAD_SIZE,
    );
    const renderedToClear = classic.texels.every((value) =>
      [0, 1, 2].every(
        (channel) => Math.abs(value[channel] - CLEAR[channel]) < 0.02,
      ),
    );
    if (classic.threw) {
      expect(classic.message, "a throw must carry r187's own message").not.toBe(
        "",
      );
    } else {
      // If it did not throw it must have drawn the triangle. Staying at the
      // clear colour is the failure mode the plan calls out, and it is not a
      // pass.
      expect(
        renderedToClear,
        "r187 QuadMesh neither threw nor drew on the classic WebGLRenderer",
      ).toBe(false);
      const interior = classic.texels[1 * QUAD_SIZE + 1];
      const expected = expectedQuadColor(1, 1, QUAD_SIZE);
      for (const [channel, value] of expected.entries())
        expect(
          Math.abs(interior[channel] - value),
          `classic WebGLRenderer texel (1,1) channel ${channel}`,
        ).toBeLessThanOrEqual(halfFloatUnit(value) * 3);
    }
  });
}
