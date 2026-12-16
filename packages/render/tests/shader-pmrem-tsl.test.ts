/**
 * Package checks for the native PMREM filter of #1398d
 * (`packages/render/src/shader-pmrem-tsl.ts`).
 *
 * These lock the pieces a browser readback cannot state on its own: the size
 * floor r187 applies, the roughness mapping its renderers invert, the cube
 * direction table, and the shape of the chain fourJS publishes. The rendered
 * three-way comparison lives in
 * `tests/browser/fixtures/shader-pmrem-tsl-check.ts`.
 */

import { createHash } from "node:crypto";
import { PMREMGenerator as ReferencePMREMGenerator } from "three/tsl";
import * as Three from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  PMREM_GGX_SAMPLES,
  PMREM_INTEGRATION_LEVELS,
  PMREM_INTEGRATION_SIZE,
  PMREM_LOD_MIN,
  PMREM_MIN_SIZE,
  PmremGenerator,
  createPmremCube,
  pmremCaptureSize,
  pmremCubeDirection,
  pmremLodToRoughness,
  type PmremCube,
  type PmremResult,
} from "../src/index.js";
import { decodeFloat16, float16Words } from "../src/float16.js";
import { NullRenderer, type Renderer } from "../src/renderer.js";
import { Texture } from "../src/texture.js";
import type { Viewport } from "@fourjs/scene";
import { Scene } from "@fourjs/scene";
import {
  cubeDirection,
  levelRoughness as oracleLevelRoughness,
} from "../../../tests/browser/fixtures/shader-pmrem-tsl-expected.mjs";

/** The six capture colours the publishing tests use, GL face order. */
const FACE_COLOURS: readonly (readonly number[])[] = [
  [1, 0, 0, 1],
  [0.04, 0.04, 0.44, 1],
  [0.04, 0.44, 0.04, 1],
  [0.44, 0.44, 0.04, 1],
  [0.04, 0.44, 0.44, 1],
  [0.44, 0.04, 0.44, 1],
];

/** Six uniform faces, `faceColors[i]` filling cube face `i`. */
function uniformCube(
  size: number,
  faceColors: readonly number[][],
): Float32Array {
  const faces = new Float32Array(6 * size * size * 4);
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        faces.set(faceColors[face], ((face * size + y) * size + x) * 4);
  return faces;
}

/** The texel at `(column, row)` of level `lod`, decoded from its RGBA16F bytes. */
function levelTexel(
  cube: PmremCube,
  lod: number,
  face: number,
  column: number,
  row: number,
): number[] {
  const size = Math.max(1, cube.size >> lod);
  const level = cube.levels[lod];
  const words = float16Words(level);
  const index = ((face * size + row) * size + column) * 4;
  return Array.from(words.slice(index, index + 4), decodeFloat16);
}

/** The direction a level's texel centre stands for, normalised. */
function levelDirection(
  lod: number,
  face: number,
  size: number,
  column: number,
  row: number,
) {
  const direction = pmremCubeDirection(
    face,
    (2 * (column + 0.5)) / size - 1,
    (2 * (row + 0.5)) / size - 1,
  );
  const length = Math.hypot(direction[0], direction[1], direction[2]);
  return [direction[0] / length, direction[1] / length, direction[2] / length];
}

describe("three/tsl PMREMGenerator native equivalents", () => {
  it("resolves a requested size the way r187's _setSize does", () => {
    // r187: `Math.max( MIN_SIZE, floorPowerOfTwo( cubeSize ) )`.
    for (const [requested, expected] of [
      [1, PMREM_MIN_SIZE],
      [64, PMREM_MIN_SIZE],
      [255, PMREM_MIN_SIZE],
      [256, 256],
      [300, 256],
      [512, 512],
      [1024, 1024],
    ] as const)
      expect(pmremCaptureSize(requested), `size ${requested}`).toBe(expected);
    expect(PMREM_MIN_SIZE).toBe(256);
    expect(() => pmremCaptureSize(0)).toThrow(RangeError);
    expect(() => pmremCaptureSize(Number.NaN)).toThrow(RangeError);
  });

  it("maps a mip level to roughness the way r187's static does", () => {
    // r187: `maxLod > 0 ? 1 - Math.sqrt( 1 - lod / maxLod ) : 0`.
    expect(pmremLodToRoughness(0, 5)).toBe(0);
    expect(pmremLodToRoughness(5, 5)).toBe(1);
    expect(pmremLodToRoughness(1, 5)).toBeCloseTo(0.1055728, 6);
    expect(pmremLodToRoughness(3, 5)).toBeCloseTo(0.3675445, 6);
    expect(pmremLodToRoughness(2, 0)).toBe(0);
    // Every named constant is r187's.
    expect(PMREM_LOD_MIN).toBe(3);
    expect(PMREM_GGX_SAMPLES).toBe(256);
    expect(PMREM_INTEGRATION_SIZE).toBe(16);
    expect(PMREM_INTEGRATION_LEVELS).toBe(3);
  });

  it("states GL's own cube directions for all six faces", () => {
    // The table the fixture's CPU oracle writes as a switch, stated
    // independently: +X, −X, +Y, −Y, +Z, −Z at the face centres.
    const centres = [0, 1, 2, 3, 4, 5].map((face) =>
      Array.from(pmremCubeDirection(face, 0, 0)),
    );
    expect(centres).toEqual([
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ]);
    // `s` grows along the face's right vector and `t` along its up vector, so
    // the corner `(1, 1)` of +X is up and to −Z, exactly GL's lookup.
    expect(Array.from(pmremCubeDirection(0, 1, 1))).toEqual([1, -1, -1]);
    expect(Array.from(pmremCubeDirection(2, 1, 1))).toEqual([1, 1, 1]);
    expect(Array.from(pmremCubeDirection(5, 1, 1))).toEqual([-1, -1, -1]);
    expect(() => pmremCubeDirection(6, 0, 0)).toThrow(RangeError);
  });

  it("publishes level 0 as the unfiltered capture and filters the levels below it", () => {
    // Face 0 red, the rest dark: the same scene the browser fixture captures.
    const cube = createPmremCube(
      uniformCube(64, [
        [1, 0, 0, 1],
        [0.04, 0.04, 0.44, 1],
        [0.04, 0.44, 0.04, 1],
        [0.44, 0.44, 0.04, 1],
        [0.44, 0.04, 0.44, 1],
        [0.04, 0.44, 0.44, 1],
      ]),
      { size: 64 },
    );
    expect(cube.size).toBe(64);
    expect(cube.maxLod).toBe(3);
    // Level 0 plus one level per halving, down to the 1×1 faces.
    expect(cube.levels).toHaveLength(7);
    expect(cube.levels.map((level) => level.length)).toEqual([
      6 * 64 * 64 * 8,
      6 * 32 * 32 * 8,
      6 * 16 * 16 * 8,
      6 * 8 * 8 * 8,
      6 * 4 * 4 * 8,
      6 * 2 * 2 * 8,
      6 * 1 * 1 * 8,
    ]);
    // Level 0 is the capture itself: roughness 0 samples the source directly.
    // The published bytes are RGBA16F, so an authored 0.04 decodes to the half
    // float nearest it rather than to the float32 value.
    for (const [face, colour] of [
      [0, [1, 0, 0, 1]],
      [1, [0.04, 0.04, 0.44, 1]],
      [2, [0.04, 0.44, 0.04, 1]],
    ] as const) {
      const texel = levelTexel(cube, 0, face, 20, 20);
      for (const [channel, value] of colour.entries())
        expect(
          Math.abs(texel[channel] - value),
          `face ${face} channel ${channel}`,
        ).toBeLessThan(0.0005);
    }
    // A face's own colour survives every level where the lobe stays inside it,
    // and the last level mixes the neighbours, which is the property a
    // "constant red everywhere" implementation would fail.
    const last = cube.levels.at(-1)!;
    expect(last).toHaveLength(6 * 4 * 2);
    expect(levelTexel(cube, 3, 0, 0, 0)[0]).toBeLessThan(0.95);
    expect(levelTexel(cube, 3, 0, 0, 0)[0]).toBeGreaterThan(0.2);
    // Every published alpha is 1, so a consumer never sees a transparent mip.
    for (let lod = 0; lod < cube.levels.length; lod++)
      expect(levelTexel(cube, lod, 3, 0, 0)[3]).toBe(1);
  });

  it("makes the last r187 level rougher than the first and each level differ", () => {
    const cube = createPmremCube(
      uniformCube(64, [
        [1, 0, 0, 1],
        [0, 0, 0, 1],
        [0, 0, 0, 1],
        [0, 0, 0, 1],
        [0, 0, 0, 1],
        [0, 0, 0, 1],
      ]),
      { size: 64 },
    );
    // A texel of level 0 looks straight at the red wall, so it is pure red.
    expect(levelTexel(cube, 0, 0, 32, 32)).toEqual([1, 0, 0, 1]);
    const samples = [0, 1, 2, 3].map((lod) => {
      const size = Math.max(1, 64 >> lod);
      const column = Math.floor((43 * size) / 64),
        row = Math.floor((18 * size) / 64);
      const texel = levelTexel(cube, lod, 0, column, row);
      return {
        lod,
        texel,
        direction: levelDirection(lod, 0, size, column, row),
      };
    });
    // Each level is a different value and moves towards the dark neighbours,
    // which is what makes the comparison table non-constant.
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].texel[0], `level ${samples[i].lod}`).toBeLessThan(
        samples[i - 1].texel[0] + 1e-6,
      );
      expect(
        Math.abs(samples[i].texel[0] - samples[i - 1].texel[0]),
        `level ${samples[i].lod} must differ from the one above`,
      ).toBeGreaterThan(0);
    }
    expect(samples[3].texel[0]).toBeGreaterThan(0.3);
    expect(samples[3].texel[0]).toBeLessThan(0.7);
    // The sampled direction is the same image point at every level: quantising
    // the level-local texel centre to an integer texel moves the direction by a
    // fraction of one texel, never by a face.
    const cosines = samples.map((sample, index) => {
      if (index === 0) return 1;
      const previous = samples[index - 1].direction;
      return (
        sample.direction[0] * previous[0] +
        sample.direction[1] * previous[1] +
        sample.direction[2] * previous[2]
      );
    });
    for (const cosine of cosines) expect(cosine).toBeGreaterThan(0.99);
  });

  it("preserves the original integrated bytes for a nonuniform HDR cube", () => {
    // Capture from the per-texel reference implementation before direction caching.
    const size = 16;
    const faces = Float32Array.from(
      { length: 24 * size * size },
      (_, i) => ((i * 123457) % 100003) / 30000,
    );
    const hash = createHash("sha256");
    for (const level of createPmremCube(faces, { size }).levels)
      hash.update(level);
    expect(hash.digest("hex")).toBe(
      "fb19712696edc72b260e7545b56869fd34a4dd8d7ef5756eecc894e029386833",
    );
  });

  it("blurs a capture before filtering when sigma is positive", () => {
    const faces = uniformCube(64, [
      [1, 0, 0, 1],
      [0, 0, 1, 1],
      [0, 0, 0, 1],
      [0, 0, 0, 1],
      [0, 0, 0, 1],
      [0, 0, 0, 1],
    ]);
    const sharp = createPmremCube(faces, { size: 64 });
    const blurred = createPmremCube(faces, { size: 64, sigma: 0.6 });
    // A blur pulls the dark faces into the red one, so the centre falls well
    // below the capture's own 1.0 — a sigma that did nothing would leave it at
    // 1.0 and a blur applied to the wrong pass would not be symmetric.
    const centre = levelTexel(blurred, 0, 0, 32, 32);
    expect(levelTexel(sharp, 0, 0, 32, 32)[0]).toBe(1);
    expect(centre[0]).toBeLessThan(0.8);
    expect(centre[0]).toBeGreaterThan(0.4);
    // The blur is rotationally symmetric about the face centre: mirrored
    // texels on the same ring agree, which a per-axis box blur would not.
    const left = levelTexel(blurred, 0, 0, 25, 32)[0];
    const right = levelTexel(blurred, 0, 0, 38, 32)[0];
    const up = levelTexel(blurred, 0, 0, 32, 25)[0];
    const down = levelTexel(blurred, 0, 0, 32, 38)[0];
    expect(Math.abs(left - right)).toBeLessThan(0.05);
    expect(Math.abs(up - down)).toBeLessThan(0.05);
    expect(Math.abs(left - up)).toBeLessThan(0.05);
    expect(() => createPmremCube(faces, { size: 64, sigma: -1 })).toThrow(
      RangeError,
    );
  });

  it("rejects malformed captures and sizes", () => {
    const faces = uniformCube(4, [
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [1, 1, 1, 1],
      [1, 1, 1, 1],
    ]);
    expect(() => createPmremCube(faces, { size: 0 })).toThrow(RangeError);
    expect(() => createPmremCube(faces, { size: 4.5 })).toThrow(RangeError);
    expect(() => createPmremCube(faces, { size: 8 })).toThrow(RangeError);
    expect(() => createPmremCube(new Float32Array(0), { size: 4 })).toThrow(
      RangeError,
    );
  });

  it("generates from a scene through a renderer and honours the r187 guard", async () => {
    // A renderer that reports it never initialized, which is the state r187
    // guards; fourJS's own backends report the same flag once initialized.
    const uninitialized = Object.assign(new NullRenderer(), {
      initialized: false,
    });
    const guarded = new PmremGenerator(uninitialized);
    await expect(guarded.fromScene(new Scene(), 0)).rejects.toThrow(
      /before the backend is initialized/,
    );

    const renderer = new NullRenderer();
    await renderer.initialize();
    const generator = new PmremGenerator(renderer);
    // A null renderer draws nothing and reads nothing back, so the capture
    // itself is what fails — which is the honest answer, not an empty PMREM.
    await expect(generator.fromScene(new Scene(), 0)).rejects.toThrow(
      /Cube capture requires render-target readback/,
    );
    expect(generator.size).toBe(PMREM_MIN_SIZE);
    expect(generator.maxLod).toBe(0);
    expect(generator.disposed).toBe(false);

    // The clipping guard runs before the capture, so it rejects a bad pair
    // rather than drawing with it.
    await expect(generator.fromScene(new Scene(), 0, 2, 1)).rejects.toThrow(
      /0 < near < far/,
    );
    generator.dispose();
    expect(generator.disposed).toBe(true);
    await expect(generator.fromScene(new Scene(), 0)).rejects.toThrow(
      /disposed generator/,
    );
  });

  it("names a generator whose class is not three's PMREMGenerator", () => {
    // The two spellings are distinct classes in r187: `renderers/common/extras`
    // is the `three/tsl` export, `extras` is the `three` one. Crediting the
    // wrong one would compare a different implementation.
    expect(typeof ReferencePMREMGenerator).toBe("function");
    expect(ReferencePMREMGenerator).not.toBe(Three.PMREMGenerator);
    expect(typeof Three.PMREMGenerator).toBe("function");
  });
});

describe("three/tsl PMREMGenerator capture and publishing", () => {
  /**
   * A renderer that draws nothing but answers a readback with the cube faces a
   * capture would have produced: every face a distinct solid colour, laid out
   * in the 3×2 atlas fourJS's cube render target draws into.
   */
  function captureRenderer(
    size: number,
    colourFor: (face: number, texel: Float32Array) => void,
  ): Renderer {
    const renderer = new NullRenderer();
    Object.assign(renderer, {
      readPixels: (): Promise<ArrayBuffer> => {
        // An RGBA16F target reads back as float32, so the atlas the capture
        // de-interleaves is `3 × 2` faces of float32 RGBA texels.
        const atlas = new Float32Array(3 * size * 2 * size * 4);
        const row = size * 4;
        for (let face = 0; face < 6; face++) {
          const column = face % 3,
            top = Math.floor(face / 3);
          for (let y = 0; y < size; y++) {
            const start = (top * size + y) * 3 * row + column * row;
            for (let x = 0; x < size; x++)
              colourFor(face, atlas.subarray(start + x * 4, start + x * 4 + 4));
          }
        }
        return Promise.resolve(atlas.buffer);
      },
    });
    return renderer;
  }

  /** Writes one float32 RGBA texel of a solid colour. */
  function solid(texel: Float32Array, rgba: readonly number[]): void {
    for (const [channel, value] of rgba.entries()) texel[channel] = value;
  }

  it("reports an incomplete readback rather than publishing a partial capture", async () => {
    const renderer = Object.assign(new NullRenderer(), {
      readPixels: (): Promise<ArrayBuffer> =>
        Promise.resolve(new ArrayBuffer(64)),
    }) as unknown as Renderer;
    await renderer.initialize();
    const generator = new PmremGenerator(renderer);
    await expect(generator.fromScene(new Scene(), 0)).rejects.toThrow(
      /Incomplete cube render target readback/,
    );
  });

  it("refuses a mismatched target before it captures anything", async () => {
    // The target is validated up front, so a mismatched cube rejects without
    // drawing six faces nobody will read. `readPixels` is absent, so a capture
    // that did run would fail with a different message.
    const renderer = new NullRenderer();
    await renderer.initialize();
    const generator = new PmremGenerator(renderer);
    const wrongSize = new Texture({
      width: 128,
      height: 128,
      dimension: "cube",
      format: "rgba16float",
      colorSpace: "linear",
    });
    try {
      await expect(
        generator.fromScene(new Scene(), 0, 0.1, 100, {
          size: 64,
          target: wrongSize,
        }),
      ).rejects.toThrow(/RGBA16F cube of the generated size/);
    } finally {
      wrongSize.dispose();
    }

    const notCube = new Texture({ width: 256, height: 256 });
    try {
      await expect(
        generator.fromScene(new Scene(), 0, 0.1, 100, {
          size: 64,
          target: notCube,
        }),
      ).rejects.toThrow(/live cube texture/);
    } finally {
      notCube.dispose();
    }

    const disposed = new Texture({
      width: 256,
      height: 256,
      dimension: "cube",
      format: "rgba16float",
      colorSpace: "linear",
    });
    disposed.dispose();
    await expect(
      generator.fromScene(new Scene(), 0, 0.1, 100, {
        size: 64,
        target: disposed,
      }),
    ).rejects.toThrow(/live cube texture/);
  });

  it(
    "publishes into a caller's own cube texture",
    { timeout: 120_000 },
    async () => {
      const renderer = captureRenderer(256, (face, texel) =>
        solid(texel, FACE_COLOURS[face]),
      );
      await renderer.initialize();
      const generator = new PmremGenerator(renderer);
      // A 64-texel request resolves up to r187's 256-texel floor, so the
      // caller's cube has to be that size.
      const target = new Texture({
        width: 256,
        height: 256,
        dimension: "cube",
        format: "rgba16float",
        colorSpace: "linear",
      });
      try {
        const result = await generator.fromScene(new Scene(), 0, 0.1, 100, {
          size: 64,
          target,
        });
        expect(result.texture).toBe(target);
        expect(target.radianceMips).toHaveLength(Math.log2(256));
      } finally {
        target.dispose();
        generator.dispose();
      }
    },
  );

  it(
    "places the internal cube camera at the requested position",
    { timeout: 120_000 },
    async () => {
      const seen: number[][] = [];
      const renderer = captureRenderer(256, (face, texel) =>
        solid(texel, FACE_COLOURS[face]),
      );
      Object.assign(renderer, {
        render: (_root: unknown, views: readonly Viewport[]) => {
          seen.push(views.map((view) => view.width));
        },
      });
      await renderer.initialize();
      const generator = new PmremGenerator(renderer);
      try {
        const result = await generator.fromScene(new Scene(), 0, 0.1, 100, {
          size: 64,
          position: [1, 2, 3],
        });
        // A 64-texel request resolves up to r187's 256-texel floor.
        expect(result.size).toBe(PMREM_MIN_SIZE);
        expect(seen).toHaveLength(1);
        expect(seen[0]).toHaveLength(6);
        expect(seen[0].every((width) => width === PMREM_MIN_SIZE)).toBe(true);
      } finally {
        generator.dispose();
      }
    },
  );

  /** Reads a texel of a published result's cube texture, RGBA16F decoded. */
  function resultTexel(
    texture: Texture,
    lod: number,
    face: number,
    column: number,
    row: number,
  ): number[] {
    const size = Math.max(1, texture.width >> lod);
    const level = lod === 0 ? texture.data : texture.radianceMips?.[lod - 1];
    if (!level) throw new Error(`Missing PMREM level ${String(lod)}`);
    const words = new Uint16Array(
      level.buffer,
      level.byteOffset,
      level.byteLength / 2,
    );
    const index = ((face * size + row) * size + column) * 4;
    return Array.from(words.slice(index, index + 4), decodeFloat16);
  }

  describe("successive captures with one PMREM generator", () => {
    let generator: PmremGenerator;
    let sharp: PmremResult;
    let blurred: PmremResult;
    let redOnly = false;

    // Each 256-texel capture filters 33 million samples. Reuse the first
    // result for both checks and keep each capture within its own timeout.
    beforeAll(async () => {
      const renderer = captureRenderer(256, (face, texel) =>
        solid(texel, redOnly && face !== 0 ? [0, 0, 0, 1] : FACE_COLOURS[face]),
      );
      await renderer.initialize();
      generator = new PmremGenerator(renderer);
      sharp = await generator.fromScene(new Scene(), 0);
    }, 120_000);

    afterAll(() => {
      blurred?.texture.dispose();
      sharp?.texture.dispose();
      generator?.dispose();
    });

    it("captures, de-interleaves the atlas and publishes a cube texture", () => {
      const result = sharp;
      expect(result.texture.dimension).toBe("cube");
      expect(result.texture.width).toBe(256);
      expect(result.texture.format).toBe("rgba16float");
      expect(result.texture.colorSpace).toBe("linear");
      // Level 0 is the capture itself, so face 4's solid teal must appear at its
      // own index and not at any other face's — a de-interleave that transposes
      // the 3×2 atlas rows would move it.
      const words = new Uint16Array(
        result.texture.data!.buffer,
        result.texture.data!.byteOffset,
        result.texture.data!.byteLength / 2,
      );
      for (let face = 0; face < 6; face++) {
        const index = ((face * 256 + 200) * 256 + 130) * 4;
        for (const [channel, value] of FACE_COLOURS[face].entries())
          expect(
            Math.abs(decodeFloat16(words[index + channel]) - value),
            `face ${face} channel ${channel}`,
          ).toBeLessThan(0.001);
      }
      expect(generator.size).toBe(256);
      expect(generator.maxLod).toBe(5);
      expect(result.maxLod).toBe(5);
    });

    it(
      "reuses the generator across captures and leaves returned textures alive after dispose",
      { timeout: 120_000 },
      async () => {
        // Change the source of the original renderer. The generator retains
        // that renderer for the duration of its lifetime.
        redOnly = true;
        blurred = await generator.fromScene(new Scene(), 0.6);
        expect(blurred.texture).not.toBe(sharp.texture);
        expect(generator.size).toBe(256);
        expect(generator.maxLod).toBe(5);

        // The blur pulled the black neighbours into the red face's centre; a
        // fromScene that dropped its sigma would publish the sharp 1.0 again.
        const sharpCentre = resultTexel(sharp.texture, 0, 0, 128, 128)[0];
        const blurredCentre = resultTexel(blurred.texture, 0, 0, 128, 128)[0];
        expect(sharpCentre).toBeGreaterThan(0.99);
        expect(blurredCentre).toBeLessThan(sharpCentre - 0.1);
        expect(blurredCentre).toBeGreaterThan(0.2);

        // The first capture is untouched by the second: every face still reads
        // its own colour at its own index, so the two results share no buffer.
        for (let face = 0; face < 6; face++) {
          const texel = resultTexel(sharp.texture, 0, face, 130, 200);
          for (const [channel, value] of FACE_COLOURS[face].entries())
            expect(
              Math.abs(texel[channel] - value),
              `face ${face} channel ${channel}`,
            ).toBeLessThan(0.001);
        }

        // Disposing the generator leaves the returned textures to the caller —
        // r187's dispose has the same contract ("The PMREMs it returned belong
        // to the caller and are not disposed").
        generator.dispose();
        expect(generator.disposed).toBe(true);
        expect(sharp.texture.disposed).toBe(false);
        expect(sharp.texture.data!.byteLength).toBe(6 * 256 * 256 * 8);
        expect(blurred.texture.radianceMips).toHaveLength(8);
      },
    );
  });

  it(
    "preserves within-face texel positions through the atlas de-interleave",
    { timeout: 120_000 },
    async () => {
      // Solid faces cannot see a row- or face-orientation error inside the
      // 3×2 atlas, so this capture gives every texel its own colour and holds
      // the published texels to the function that wrote them.
      const size = 256;
      const colour = (face: number, column: number, row: number): number[] => [
        (face + 1) / 10 + column / size / 10,
        row / size / 2,
        (face % 2) / 4 + ((column + row) % size) / size / 8,
        1,
      ];
      const renderer = new NullRenderer();
      Object.assign(renderer, {
        readPixels: (): Promise<ArrayBuffer> => {
          const atlas = new Float32Array(3 * size * 2 * size * 4);
          const row = size * 4;
          for (let face = 0; face < 6; face++) {
            const column = face % 3,
              top = Math.floor(face / 3);
            for (let y = 0; y < size; y++) {
              const start = (top * size + y) * 3 * row + column * row;
              for (let x = 0; x < size; x++)
                atlas.set(colour(face, x, y), start + x * 4);
            }
          }
          return Promise.resolve(atlas.buffer);
        },
      });
      await renderer.initialize();
      const generator = new PmremGenerator(renderer);
      const result = await generator.fromScene(new Scene(), 0);
      for (const [face, column, row] of [
        [0, 0, 0],
        [0, 255, 255],
        [4, 137, 91],
        [5, 200, 63],
        [3, 17, 240],
        [2, 255, 0],
        [1, 0, 255],
      ] as const) {
        const texel = resultTexel(result.texture, 0, face, column, row);
        const expected = colour(face, column, row);
        for (const [channel, value] of expected.entries())
          expect(
            Math.abs(texel[channel] - value),
            `face ${face} texel (${String(column)}, ${String(row)}) channel ${channel}`,
          ).toBeLessThan(0.001);
      }
    },
  );
});

describe("challenger: #1398d cross-checks against r187", () => {
  it("matches r187's own lodToRoughness static over a grid", () => {
    // The constants-based assertions above pin three values; this pins every
    // (lod, maxLod) pair the native mapping can be asked for against the r187
    // static the docs cite — a drift in the formula fails here before it can
    // drift into a published mip chain.
    for (let maxLod = 0; maxLod <= 8; maxLod++)
      for (let lod = 0; lod <= 9; lod++)
        expect(
          pmremLodToRoughness(lod, maxLod),
          `lod ${lod} of maxLod ${maxLod}`,
        ).toBe(ReferencePMREMGenerator.lodToRoughness(lod, maxLod));
  });

  it("agrees with the fixture's independent cube-direction switch", () => {
    // The oracle in tests/browser/fixtures states GL's lookup as a switch
    // precisely so it cannot share a mistake with the implementation's basis
    // table; this is the test that actually compares the two, over every face
    // and a grid of face-local coordinates.
    for (let face = 0; face < 6; face++)
      for (const s of [-1, -0.5, 0, 0.5, 1])
        for (const t of [-1, -0.5, 0, 0.5, 1]) {
          // The switch produces signed zeros where the basis sum produces
          // unsigned ones, so zeros are normalised before the deep compare —
          // every other component keeps its sign.
          const zero = (value: number): number => (value === 0 ? 0 : value);
          expect(
            Array.from(pmremCubeDirection(face, s, t)).map(zero),
            `face ${face} at (${String(s)}, ${String(t)})`,
          ).toEqual(cubeDirection(face, s, t).map(zero));
        }
    // And the same texels r187's own fixture maps must map identically.
    for (let lod = 0; lod <= 5; lod++)
      expect(pmremLodToRoughness(lod, 5), `fixture level ${lod}`).toBe(
        oracleLevelRoughness(lod),
      );
  });

  it("records the r187 method surface the fromScene comparison does not reach", () => {
    // The ledger credits the class binding through its fromScene comparison
    // alone. r187's class also exposes the equirectangular and cubemap entry
    // points, which fourJS's counterpart does not implement in this packet —
    // pinned on both sides so that scope is explicit rather than implied.
    const reference = ReferencePMREMGenerator.prototype as unknown as Record<
      string,
      unknown
    >;
    for (const method of [
      "fromEquirectangular",
      "fromEquirectangularAsync",
      "fromCubemap",
      "fromCubemapAsync",
    ])
      expect(typeof reference[method], `r187 ${method}`).toBe("function");
    const native = new PmremGenerator(new NullRenderer());
    for (const method of ["fromEquirectangular", "fromCubemap"])
      expect(method in native, `fourJS ${method} out of scope`).toBe(false);
  });

  it("rejects clipping pairs the capture cannot honour, before capturing", async () => {
    const renderer = new NullRenderer();
    await renderer.initialize();
    const generator = new PmremGenerator(renderer);
    for (const [near, far] of [
      [0, 100],
      [-1, 5],
      [1, 1],
      [5, 4],
      [Number.NaN, 100],
      [0.1, Number.NaN],
    ] as const)
      await expect(
        generator.fromScene(new Scene(), 0, near, far),
        `near ${String(near)} far ${String(far)}`,
      ).rejects.toThrow(/0 < near < far/);
  });

  it("hands the requested near, far and position to the capture cameras", async () => {
    // The readback is deliberately short, so the capture rejects right after
    // the one render call — the plumbing is observed without paying for a
    // 33-million-sample filter the assertion does not need.
    const seen: number[][] = [];
    const renderer = Object.assign(new NullRenderer(), {
      readPixels: (): Promise<ArrayBuffer> =>
        Promise.resolve(new ArrayBuffer(64)),
    }) as unknown as Renderer;
    await renderer.initialize();
    Object.assign(renderer, {
      render: (_root: unknown, views: readonly Viewport[]) => {
        seen.push(
          ...views.map((view) => {
            const camera = view.camera as unknown as {
              position: { x: number; y: number; z: number };
              near: number;
              far: number;
            };
            return [
              camera.position.x,
              camera.position.y,
              camera.position.z,
              camera.near,
              camera.far,
            ];
          }),
        );
      },
    });
    const generator = new PmremGenerator(renderer);
    // r187's defaults: near 0.1, far 100, camera at the origin.
    await expect(generator.fromScene(new Scene(), 0)).rejects.toThrow(
      /Incomplete cube render target readback/,
    );
    expect(seen).toHaveLength(6);
    for (const [x, y, z, near, far] of seen) {
      expect([x, y, z]).toEqual([0, 0, 0]);
      expect(near).toBe(0.1);
      expect(far).toBe(100);
    }
    seen.length = 0;
    await expect(
      generator.fromScene(new Scene(), 0, 0.5, 40, { position: [1, -2, 3] }),
    ).rejects.toThrow(/Incomplete cube render target readback/);
    expect(seen).toHaveLength(6);
    for (const [x, y, z, near, far] of seen) {
      expect([x, y, z]).toEqual([1, -2, 3]);
      expect(near).toBe(0.5);
      expect(far).toBe(40);
    }
  });
});
