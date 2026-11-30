import { graphTextureUv } from "./graph-texture-uv.js";
import type { TextureUvTransform } from "./texture-uv-transform.js";
import type { MaterialOptions } from "./material.js";
import type { MaterialTexture } from "./texture.js";
import type {
  NodeMaterialBuilder,
  ShaderExpression,
} from "./node-material-builder.js";

/** Authored RGB tangent/object-space normals or red-channel bump heights. */
export interface SurfaceNormalMaps {
  normalMap?: MaterialTexture;
  normalMapTransform?: TextureUvTransform;
  bumpMapTransform?: TextureUvTransform;
  normalSpace?: "object" | "tangent";
  normalScale?: readonly [number, number];
  bumpMap?: MaterialTexture;
  bumpScale?: number;
}

/** Perturbs a world-space surface normal using r187 tangent or height derivatives. */
export function graphSurfaceNormal(
  g: NodeMaterialBuilder,
  options: SurfaceNormalMaps & Pick<MaterialOptions, "side">,
  position: ShaderExpression,
  normal: ShaderExpression,
  face: ShaderExpression,
  coordinates: (slot: "normalMap" | "bumpMap") => ShaderExpression,
  worldNormal: (n: ShaderExpression) => ShaderExpression,
): ShaderExpression {
  const one = g.constant(1),
    two = g.constant(2),
    epsilon = g.constant(1e-8);
  const unit = (v: ShaderExpression) => v.divide(v.length().max(epsilon));
  if (options.normalMap) {
    const uv = coordinates("normalMap");
    const sampled = g
      .sampler("normalMap", uv)
      .swizzle("xyz")
      .multiply(two)
      .subtract(one);
    if (options.normalSpace === "object") {
      normal = worldNormal(sampled).multiply(face);
    } else {
      const dx = position.dFdx(),
        dy = position.dFdy(),
        ds = uv.dFdx(),
        dt = uv.dFdy();
      const p = dy.cross(normal),
        q = normal.cross(dx);
      const tangent = p
        .multiply(ds.swizzle("x"))
        .add(q.multiply(dt.swizzle("x")));
      const bitangent = p
        .multiply(ds.swizzle("y"))
        .add(q.multiply(dt.swizzle("y")));
      const magnitude = tangent.length().max(bitangent.length()).max(epsilon);
      const scaled = sampled
        .swizzle("xy")
        .multiply(g.uniform("normalScale", "vec2"))
        .multiply(face)
        .divide(magnitude);
      const derived = unit(
        tangent
          .multiply(scaled.swizzle("x"))
          .add(bitangent.multiply(scaled.swizzle("y")))
          .add(normal.multiply(sampled.swizzle("z"))),
      );
      const x = unit(g.attribute("worldTangent")),
        y = unit(g.attribute("worldBitangent"));
      const strength = sampled
        .swizzle("xy")
        .multiply(g.uniform("normalScale", "vec2"));
      const authored = unit(
        x
          .multiply(strength.swizzle("x"))
          .add(y.multiply(strength.swizzle("y")))
          .multiply(face)
          .add(normal.multiply(sampled.swizzle("z"))),
      );
      g.define("geometryTangents", false);
      normal = g.select("geometryTangents", authored, derived);
    }
  } else if (options.bumpMap) {
    const uv = coordinates("bumpMap"),
      height = g.sampler("bumpMap", uv).swizzle("x");
    const scale = g.uniform("bumpScale", "float");
    const dx = g
      .sampler("bumpMap", uv.add(uv.dFdx()))
      .swizzle("x")
      .subtract(height)
      .multiply(scale);
    const dy = g
      .sampler("bumpMap", uv.add(uv.dFdy()))
      .swizzle("x")
      .subtract(height)
      .multiply(scale);
    const px = unit(position.dFdx()),
      py = unit(position.dFdy()),
      r1 = py.cross(normal),
      r2 = normal.cross(px);
    // r187 reverses the winding and bump scale for BackSide draws.
    const sign = options.side === "double" ? face : one;
    const det = px.dot(r1).multiply(sign);
    let gradient = r1
      .multiply(dx)
      .add(r2.multiply(dy))
      .multiply(g.unary("sign", det));
    if (options.side === "back") gradient = gradient.negate();
    normal = unit(normal.multiply(det.abs()).subtract(gradient));
  }
  return normal;
}

/** Builds the world-space shading normal shared by capture and normal visualization materials. */
export function graphWorldSurfaceNormal(
  b: NodeMaterialBuilder,
  position: ShaderExpression,
  options: SurfaceNormalMaps &
    Pick<MaterialOptions, "side"> & { flatShading?: boolean },
  textures: Record<string, MaterialTexture>,
  uniforms: Record<string, readonly number[]>,
): ShaderExpression {
  const {
    flatShading,
    normalMap,
    normalSpace,
    normalScale = [1, 1],
    normalMapTransform,
    bumpMap,
    bumpScale = 1,
    bumpMapTransform,
    side,
  } = options;
  const model = b.modelMatrix();
  const world = model.multiply(b.vec4(position, 1)).swizzle("xyz");
  const face =
    side === "back"
      ? b.constant(-1)
      : side === "double"
        ? b.faceDirection()
        : b.constant(1);
  function worldNormal(n: ShaderExpression) {
    const x = model.multiply([1, 0, 0, 0]).swizzle("xyz"),
      y = model.multiply([0, 1, 0, 0]).swizzle("xyz"),
      z = model.multiply([0, 0, 1, 0]).swizzle("xyz"),
      yz = y.cross(z);
    return yz
      .multiply(n.swizzle("x"))
      .add(z.cross(x).multiply(n.swizzle("y")))
      .add(x.cross(y).multiply(n.swizzle("z")))
      .normalize()
      .multiply(b.unary("sign", x.dot(yz)));
  }
  let normal = flatShading
    ? world.dFdx().cross(world.dFdy()).normalize()
    : b
        .interpolate(worldNormal(b.attribute("normal")))
        .normalize()
        .multiply(face);
  if (normalMap || bumpMap) {
    if (normalMap) {
      textures.normalMap = normalMap;
      if (normalSpace !== "object") uniforms.normalScale = normalScale;
    } else if (bumpMap) {
      textures.bumpMap = bumpMap;
      uniforms.bumpScale = [bumpScale];
    }
    normal = graphSurfaceNormal(
      b,
      { normalMap, normalSpace, bumpMap, side: side },
      world,
      normal,
      face,
      (slot) =>
        graphTextureUv(
          b,
          slot === "normalMap" ? normalMapTransform : bumpMapTransform,
        ),
      worldNormal,
    );
  }
  return normal;
}
