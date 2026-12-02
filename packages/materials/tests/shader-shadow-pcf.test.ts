import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  interleavedGradientNoise,
  shaderPcfShadowFilter,
  shaderPointShadowFilter,
  vogelDiskSample,
} from "../src/index.js";
import type { ShaderExpression } from "../src/index.js";

/** Writes the filter result in red with the fixture's padding channels. */
function finish(b: ShaderGraphBuilder, filter: ShaderExpression): unknown {
  b.output.color = b.vec4(filter, 0.5, 0.25, 1);
  return b.graph();
}

/** The texture node names a finished graph samples. */
function textures(b: ShaderGraphBuilder): string[] {
  return b
    .graph()
    .nodes.filter((node) => node.kind === "texture")
    .map((node) => (node as { name: string }).name);
}

/**
 * The five tap compares r187's PCF filter sums, written by hand.
 *
 * `vogelDiskSample` and `interleavedGradientNoise` are the already-credited
 * primitives r187 builds the filter from (see `shader-uv.test.ts`); the mirror
 * spells out the texel scale, the summed compare and the mean, which is the
 * part this packet adds.
 */
function pcfMirror(b: ShaderGraphBuilder): ShaderExpression {
  const coord = b.uniform("shadowCoord", "vec3");
  const radius = b.uniform("radius", "float");
  const phi = interleavedGradientNoise(b.screenCoordinate()).multiply(
    2 * Math.PI,
  );
  const texel = radius.divide(4);
  let total: ShaderExpression | undefined;
  for (let index = 0; index < 5; index += 1) {
    const uv = coord
      .swizzle("xy")
      .add(vogelDiskSample(b, index, 5, phi).multiply(texel));
    const tap = b
      .sampler("shadowMap", uv, "2d")
      .swizzle("x")
      .compare(">=", coord.swizzle("z"));
    total = total === undefined ? tap : total.add(tap);
  }
  return total!.multiply(0.2);
}

it("mirrors the r187 PCF Vogel taps and their mean", () => {
  const b = new ShaderGraphBuilder("screen");
  const filter = shaderPcfShadowFilter(b, {
    depthTexture: "shadowMap",
    shadowCoord: b.uniform("shadowCoord", "vec3"),
    radius: b.uniform("radius", "float"),
    mapSize: 4,
  });
  const mirror = new ShaderGraphBuilder("screen");
  expect(finish(b, filter)).toEqual(finish(mirror, pcfMirror(mirror)));
});

it("samples the shadow map once per Vogel tap at five distinct coordinates", () => {
  const b = new ShaderGraphBuilder("screen");
  finish(
    b,
    shaderPcfShadowFilter(b, {
      depthTexture: "shadowMap",
      shadowCoord: b.uniform("shadowCoord", "vec3"),
      radius: 3,
      mapSize: 4,
    }),
  );
  expect(textures(b)).toEqual(Array<string>(5).fill("shadowMap"));
  const samples = b.graph().nodes.filter((node) => node.kind === "texture");
  // Unique uv chains: a filter that reused one coordinate would collapse the
  // five taps onto a single texel and still draw something.
  expect(new Set(samples.map((node) => (node as { uv: number }).uv)).size).toBe(
    5,
  );
});

it("defaults the disk rotation to the per-fragment gradient noise", () => {
  const pinned = new ShaderGraphBuilder("screen");
  const pinnedGraph = finish(
    pinned,
    shaderPcfShadowFilter(pinned, {
      depthTexture: "shadowMap",
      shadowCoord: pinned.uniform("shadowCoord", "vec3"),
      radius: 3,
      mapSize: 8,
      rotation: 0,
    }),
  );
  const rotating = new ShaderGraphBuilder("screen");
  const rotatingGraph = finish(
    rotating,
    shaderPcfShadowFilter(rotating, {
      depthTexture: "shadowMap",
      shadowCoord: rotating.uniform("shadowCoord", "vec3"),
      radius: 3,
      mapSize: 8,
    }),
  );
  expect(rotatingGraph).not.toEqual(pinnedGraph);
  // A zero rotation is the same graph as an explicit constant zero, so the
  // difference above is the noise chain and not some other node.
  const zero = new ShaderGraphBuilder("screen");
  const zeroGraph = finish(
    zero,
    shaderPcfShadowFilter(zero, {
      depthTexture: "shadowMap",
      shadowCoord: zero.uniform("shadowCoord", "vec3"),
      radius: 3,
      mapSize: 8,
      rotation: zero.constant(0),
    }),
  );
  expect(zeroGraph).toEqual(pinnedGraph);
});

it("flips the planar compare direction for a reversed shadow map", () => {
  const build = (reversedDepth: boolean) => {
    const b = new ShaderGraphBuilder("screen");
    return finish(
      b,
      shaderPcfShadowFilter(b, {
        depthTexture: "shadowMap",
        shadowCoord: b.uniform("shadowCoord", "vec3"),
        radius: 1,
        mapSize: 4,
        reversedDepth,
      }),
    );
  };
  expect(build(true)).not.toEqual(build(false));
});

it("layers array shadow maps through the depth layer", () => {
  const build = (depthLayer?: number) => {
    const b = new ShaderGraphBuilder("surface");
    finish(
      b,
      shaderPcfShadowFilter(b, {
        depthTexture: "shadowMap",
        shadowCoord: b.uniform("shadowCoord", "vec3"),
        radius: 1,
        mapSize: 4,
        rotation: 0,
        ...(depthLayer === undefined ? {} : { depthLayer }),
      }),
    );
    return b.graph();
  };
  const layered = build(1).nodes.filter((node) => node.kind === "texture");
  expect(layered).toHaveLength(5);
  for (const node of layered)
    expect(node).toMatchObject({ dimension: "array", name: "shadowMap" });
  for (const node of build().nodes.filter((n) => n.kind === "texture"))
    expect(node).not.toMatchObject({ dimension: "array" });
  expect(build(1)).not.toEqual(build());
});

it("mirrors the r187 point filter's tangent taps and maxAbs depth", () => {
  const b = new ShaderGraphBuilder("surface");
  const filter = shaderPointShadowFilter(b, {
    depthTexture: "shadowCube",
    bd3D: b.uniform("bd3D", "vec3"),
    distance: b.uniform("distance", "float"),
    radius: 3,
    mapSize: 4,
    near: 1,
    far: 5,
  });
  const m = new ShaderGraphBuilder("surface");
  const mDir = m.uniform("bd3D", "vec3");
  const mDistance = m.uniform("distance", "float");
  const texel = m.constant(3).divide(4);
  const abs = mDir.abs();
  const useY = abs.swizzle("x").compare(">", abs.swizzle("z"));
  const axis = m.vec3(useY.choose(0, 1), useY.choose(1, 0), 0);
  const tangent = mDir.cross(axis).normalize();
  const bitangent = mDir.cross(tangent);
  const phi = interleavedGradientNoise(m.fragmentPixel()).multiply(2 * Math.PI);
  const range = m.constant(5).subtract(m.constant(1));
  const nearFar = m.constant(1).multiply(5).divide(range.multiply(mDistance));
  const depthA = m.constant(5).divide(range);
  const depthB = nearFar.negate();
  let total: ShaderExpression | undefined;
  for (let index = 0; index < 5; index += 1) {
    const sample = vogelDiskSample(m, index, 5, phi);
    const tap = mDir.add(
      tangent
        .multiply(sample.swizzle("x"))
        .add(bitangent.multiply(sample.swizzle("y")))
        .multiply(texel),
    );
    const tapAbs = tap.abs();
    const maxAbs = tapAbs
      .swizzle("x")
      .max(tapAbs.swizzle("y"))
      .max(tapAbs.swizzle("z"));
    // The reference depth is built before the sample, as the helper's
    // argument order does.
    const reference = depthA.add(depthB.divide(maxAbs));
    const compare = m
      .sampler("shadowCube", tap, "cube")
      .swizzle("x")
      .compare(">=", reference);
    total = total === undefined ? compare : total.add(compare);
  }
  expect(finish(b, filter)).toEqual(finish(m, total!.multiply(0.2)));
  expect(textures(b)).toEqual(Array<string>(5).fill("shadowCube"));
});

it("applies the shadow bias to the point depth offset", () => {
  const build = (bias?: number) => {
    const b = new ShaderGraphBuilder("surface");
    finish(
      b,
      shaderPointShadowFilter(b, {
        depthTexture: "shadowCube",
        bd3D: b.uniform("bd3D", "vec3"),
        distance: 4,
        radius: 1,
        mapSize: 4,
        near: 1,
        far: 5,
        ...(bias === undefined ? {} : { bias }),
      }),
    );
    return b.graph();
  };
  expect(build(0.01)).not.toEqual(build());
});

it("flips the point compare for a reversed shadow cube", () => {
  const build = (reversedDepth: boolean) => {
    const b = new ShaderGraphBuilder("surface");
    finish(
      b,
      shaderPointShadowFilter(b, {
        depthTexture: "shadowCube",
        bd3D: b.uniform("bd3D", "vec3"),
        distance: 4,
        radius: 1,
        mapSize: 4,
        near: 1,
        far: 5,
        reversedDepth,
      }),
    );
    return b.graph();
  };
  expect(build(true)).not.toEqual(build(false));
});
