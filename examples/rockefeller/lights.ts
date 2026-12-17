import { SeededRandom } from "fourJS/core";
import {
  BufferAttribute,
  planeGeometry,
  setGeometryInstanceCount,
} from "fourJS/geometry";
import {
  NodeMaterialBuilder,
  shaderPointSpriteClipPosition,
} from "fourJS/materials";
import {
  Renderable,
  ShaderCameraBindings,
  bindShaderBufferAttribute,
  setShaderDrawHooks,
} from "fourJS/render";
import type { Group } from "fourJS/scene";

const palette = [
  [1, 0.035, 0.026],
  [1, 0.06, 0.023],
  [1, 0.48, 0.018],
  [1, 0.74, 0.16],
  [0.018, 0.88, 0.26],
  [0.018, 0.75, 0.1],
  [0.014, 0.42, 1],
  [0.12, 0.19, 1],
  [0.9, 0.024, 0.38],
  [0.72, 0.1, 1],
  [1, 0.76, 0.46],
  [0.41, 0.85, 1],
];

/** Project each light as a small lens flare. Positions and colors stay on the GPU. */
export function lights(
  parent: Group,
  points: Float32Array,
  kind: "tree" | "star" | "street" | "snow",
) {
  const random = new SeededRandom(500);
  const b = new NodeMaterialBuilder();
  const g = planeGeometry({ width: 1, height: 1 });
  const count = points.length / 3;
  const data = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    data.set(
      kind === "tree"
        ? palette[Math.floor(random.nextFloat01() * palette.length)]
        : kind === "street"
          ? [1, 0.64, 0.24]
          : [0.84, 0.91, 1],
      4 * i,
    );
    data[4 * i + 3] = random.nextFloat01();
  }
  const input = (name: string, values: Float32Array, n: 3 | 4) =>
    bindShaderBufferAttribute(
      b,
      g,
      name,
      new BufferAttribute(values, n, false, "instance"),
    );
  let center = input("bulbCenter", points, 3);
  const color = input("bulbTint", data, 4);
  const seed = color.swizzle("w");
  const t = b.uniform("clock", "float");
  const phase = seed.multiply(47);
  const pulse = t.multiply(seed.add(0.65)).add(phase).sin();
  const snow = kind === "snow",
    star = kind === "star";
  if (snow) {
    const y = center
      .swizzle("y")
      .subtract(t.multiply(seed.multiply(0.034).add(0.023)))
      .fract()
      .multiply(36);
    center = b.vec3(
      center.swizzle("x").add(pulse.multiply(0.62)),
      y,
      center.swizzle("z"),
    );
  }
  const camera = new ShaderCameraBindings(b);
  const screen = camera.read("viewport").swizzle("zw");
  const z = b
    .modelViewProjection()
    .multiply(b.vec4(center, 1))
    .swizzle("w")
    .max(0.01);
  const diameter = star ? 9 : snow ? 0.083 : kind === "tree" ? 0.67 : 0.48;
  // Project the bulb diameter with the active lens, including zoom and narrow screens.
  const lens = camera
    .read("projection")
    .multiply(b.vec4(0, 1, 0, 0))
    .swizzle("y")
    .multiply(0.5);
  const size = screen
    .swizzle("y")
    .multiply(diameter)
    .multiply(lens)
    .divide(z)
    .multiply(seed.multiply(0.52).add(star ? 1 : 0.83))
    .clamp(snow ? 1.4 : star ? 26 : 4, snow ? 13 : star ? 680 : 65);
  b.output.clipPosition = shaderPointSpriteClipPosition(
    b,
    center,
    size,
    screen,
  );
  const coord = b.uv().multiply(2).subtract([1, 1]);
  const d = coord.lengthSq();
  let alpha = d.oneMinus().clamp().square();
  if (snow) {
    alpha = alpha.multiply(seed.multiply(0.65).add(0.24));
  } else {
    const halo = d
      .multiply(star ? 15 : 23)
      .add(1)
      .reciprocal()
      .multiply(0.29);
    const core = d
      .multiply(star ? 400 : 27)
      .oneMinus()
      .clamp()
      .multiply(1.38);
    const glint = coord
      .swizzle("x")
      .multiply(coord.swizzle("y"))
      .abs()
      .multiply(star ? 160 : 92)
      .add(1)
      .reciprocal();
    const glow = core.add(halo).add(glint.multiply(star ? 0.38 : 0.12));
    alpha = alpha.multiply(glow).multiply(pulse.multiply(0.17).add(0.88));
  }
  b.output.color = b.vec4(color.swizzle("xyz"), alpha);
  const mat = b.build({
    transparent: true,
    depthWrite: false,
    blendMode: snow ? "source-over" : "additive",
  });

  mat.setUniform("clock", 0);
  setShaderDrawHooks(mat, { material: camera.update });
  setGeometryInstanceCount(g, count);
  const layer = new Renderable(g, mat);
  layer.frustumCulled = false;
  layer.castShadow = false;
  parent.add(layer);
  return { layer, update: (s: number) => mat.setUniform("clock", s) };
}
