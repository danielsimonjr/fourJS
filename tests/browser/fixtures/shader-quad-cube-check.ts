import { expect, test, type Page } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  CLEAR,
  expectedCubeFaceColor,
  expectedQuadColor,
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
      // r187's WebGPU cube layout stores the two X hemispheres under swapped
      // face indices (its CubeCamera's WebGPU coordinate-system branch); its
      // WebGL layout is the GL order fourJS captures on both backends.
      const refFace = gpu && face < 2 ? 1 - face : face;
      const refTy = gpu ? CUBE_SIZE - 1 - CUBE_TEXEL[1] : CUBE_TEXEL[1];
      const reference =
        cube.refFaces[refFace][refTy * CUBE_SIZE + CUBE_TEXEL[0]];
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
}
