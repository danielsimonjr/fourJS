import { expect, it } from "vitest";
import {
  ShaderGraphBuilder,
  shaderBasicPointShadowFilter,
  shaderBasicShadowFilter,
  shaderVSMShadowFilter,
} from "../src/index.js";

type Filter = ReturnType<typeof shaderBasicShadowFilter>;

function finish(b: ShaderGraphBuilder, filter: Filter): unknown {
  b.output.color = b.vec4(filter, 0.5, 0.25, 1);
  return b.graph();
}

it("mirrors the r187 basic planar compare against the explicit texel step", () => {
  const b = new ShaderGraphBuilder("screen");
  const coord = b.uniform("shadowCoord", "vec3");
  const filter = shaderBasicShadowFilter(b, "shadowMap", coord);
  const mirror = new ShaderGraphBuilder("screen");
  const mCoord = mirror.uniform("shadowCoord", "vec3");
  const mInline = mirror
    .sampler("shadowMap", mCoord.swizzle("xy"), "2d")
    .swizzle("x")
    .compare(">=", mCoord.swizzle("z"));
  expect(finish(b, filter)).toEqual(finish(mirror, mInline));
});

it("flips the compare direction for a reversed shadow map", () => {
  const b = new ShaderGraphBuilder("screen");
  const coord = b.uniform("shadowCoord", "vec3");
  const forward = finish(b, shaderBasicShadowFilter(b, "shadowMap", coord));
  const r = new ShaderGraphBuilder("screen");
  const rCoord = r.uniform("shadowCoord", "vec3");
  const reversed = finish(
    r,
    shaderBasicShadowFilter(r, "shadowMap", rCoord, { reversedDepth: true }),
  );
  expect(reversed).not.toEqual(forward);
});

it("layers array shadow maps through the depth layer", () => {
  const b = new ShaderGraphBuilder();
  const coord = b.uniform("shadowCoord", "vec3");
  const filter = shaderBasicShadowFilter(b, "shadowMap", coord, {
    depthLayer: 1,
  });
  const graph = finish(b, filter);
  const texture = b.graph().nodes.find((node) => node.kind === "texture");
  expect(texture).toMatchObject({ dimension: "array" });
  const plain = new ShaderGraphBuilder();
  const pCoord = plain.uniform("shadowCoord", "vec3");
  expect(graph).not.toEqual(
    finish(plain, shaderBasicShadowFilter(plain, "shadowMap", pCoord)),
  );
});

it("mirrors the r187 basic point compare against the explicit cube texel step", () => {
  const b = new ShaderGraphBuilder();
  const direction = b.uniform("bd3D", "vec3"),
    dp = b.uniform("dp", "float");
  const filter = shaderBasicPointShadowFilter(b, "shadowCube", direction, dp);
  const mirror = new ShaderGraphBuilder();
  const mDirection = mirror.uniform("bd3D", "vec3"),
    mDp = mirror.uniform("dp", "float");
  const mInline = mirror
    .sampler("shadowCube", mDirection, "cube")
    .swizzle("x")
    .compare(">=", mDp);
  expect(finish(b, filter)).toEqual(finish(mirror, mInline));
  const r = new ShaderGraphBuilder();
  const rDirection = r.uniform("bd3D", "vec3"),
    rDp = r.uniform("dp", "float");
  const reversed = finish(
    r,
    shaderBasicPointShadowFilter(r, "shadowCube", rDirection, rDp, {
      reversedDepth: true,
    }),
  );
  expect(reversed).not.toEqual(finish(b, filter));
});

it("mirrors the r187 VSM moments, Chebyshev remap and hard-shadow step", () => {
  const b = new ShaderGraphBuilder("screen");
  const coord = b.uniform("shadowCoord", "vec3");
  const filter = shaderVSMShadowFilter(b, "vsmMoments", coord);
  const mirror = new ShaderGraphBuilder("screen");
  const mCoord = mirror.uniform("shadowCoord", "vec3");
  const mMoments = mirror
    .sampler("vsmMoments", mCoord.swizzle("xy"), "2d")
    .swizzle("xy");
  const mMean = mMoments.swizzle("x");
  const mVariance = mirror
    .constant(0.0000001)
    .max(mMoments.swizzle("y").square());
  const mZ = mCoord.swizzle("z");
  const mHard = mZ.step(mMean);
  const mD = mZ.subtract(mMean);
  const mBound = mVariance
    .divide(mVariance.add(mD.square()))
    .subtract(0.3)
    .divide(0.65)
    .clamp();
  expect(finish(b, filter)).toEqual(finish(mirror, mHard.max(mBound)));
  expect(b.graph().nodes.some((node) => node.kind === "texture")).toBe(true);
  const r = new ShaderGraphBuilder("screen");
  const rCoord = r.uniform("shadowCoord", "vec3");
  const reversed = finish(
    r,
    shaderVSMShadowFilter(r, "vsmMoments", rCoord, { reversedDepth: true }),
  );
  expect(reversed).not.toEqual(finish(b, filter));
});
