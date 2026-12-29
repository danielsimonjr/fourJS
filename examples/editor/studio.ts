import { BufferGeometry } from "fourJS/geometry";
import { NodeMaterialBuilder, UnlitMaterial } from "fourJS/materials";
import { Mesh, Texture } from "fourJS/render";
import type { Vec } from "./types.ts";

/** RGB clear color shared by the camera and the fading grid. */
export const background: Vec = [0.91, 0.915, 0.945];

/** Subdivide ground lines so the grid fades smoothly into the horizon. */
export function workspaceGrid() {
  const positions: number[] = [],
    colors: number[] = [];
  for (const alongX of [true, false]) {
    for (let i = -32; i <= 32; i++) {
      const rgb =
        i !== 0
          ? [0.706, 0.71, 0.771]
          : alongX
            ? [1, 0.27, 0.39]
            : [0.23, 0.34, 0.99];
      for (let step = -16; step < 16; step++) {
        for (const t of [step, step + 1]) {
          const offset = i * 0.5;
          const fraction = Math.max(
            0,
            Math.min(1, (Math.hypot(t, offset) - 3) / 11),
          );
          positions.push(alongX ? t : offset, 0, alongX ? offset : t);
          colors.push(
            ...rgb.map(
              (channel, n) => channel + (background[n] - channel) * fraction,
            ),
            1,
          );
        }
      }
    }
  }
  const geometry = new BufferGeometry({
    mode: "lines",
    positions: new Float32Array(positions),
    colors: new Float32Array(colors),
  });
  return new Mesh(geometry, new UnlitMaterial({ vertexColors: true }));
}

/** Build a shared Gaussian texture for soft contact shadows outside the exported scene. */
export function shadowTexture() {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = ((i % size) + 0.5) / size - 0.5,
      y = (Math.floor(i / size) + 0.5) / size - 0.5;
    data.set([255, 255, 255, 255 * Math.exp(-22 * (x * x + y * y))], 4 * i);
  }
  return new Texture({ width: size, height: size, data });
}

// One program for all finishes. The short lighting model keeps viewport
// interaction responsive on software WebGL, even with all assemblies visible.
// A grazing highlight defines rounded edges and a soft shoulder preserves detail
// on the ivory paint. The GLB retains the original PBR materials.
function studioLighting() {
  const b = new NodeMaterialBuilder();
  const model = b.modelMatrix();
  const n = b
    .interpolate(
      model
        .inverse()
        .transpose()
        .multiply(b.vec4(b.attribute("normal"), 0))
        .swizzle("xyz"),
    )
    .normalize();
  const world = b.interpolate(
    model.multiply(b.vec4(b.attribute("position"), 1)).swizzle("xyz"),
  );
  const view = b.light("cameraPosition").subtract(world).normalize();
  const light = b.light("directionalDirection").negate();
  const color = b.uniform("tint", "vec4").swizzle("xyz");
  const metal = b.uniform("metal", "float"),
    rough = b.uniform("rough", "float");
  const sky = n.swizzle("y").multiply(0.115).add(0.25);
  const key = n.dot(light).max(0);
  const ambient = b.light("ambient").add(sky);
  const diffuse = ambient
    .add(b.light("directionalColor").multiply(key))
    .multiply(color)
    .multiply(metal.multiply(-0.4).add(1));
  const gloss = rough.negate().add(1);
  const specular = n
    .dot(light.add(view).normalize())
    .max(0)
    .pow(gloss.multiply(82).add(14))
    .multiply(gloss.multiply(0.54).add(0.075));
  const edge = n
    .dot(view)
    .clamp()
    .negate()
    .add(1)
    .pow(3)
    .multiply(gloss.multiply(0.31).add(0.09));
  const reflection = b
    .vec3(1, 0.98, 1)
    .mix(color, metal)
    .multiply(specular.add(edge));
  const ao = world.swizzle("y").multiply(0.83).add(0.51).clamp(0.45, 1);
  const shaded = diffuse.add(reflection).multiply(ao);
  const high = shaded.subtract(0.85).max(0);
  b.output.color = b.vec4(
    shaded
      .min(0.85)
      .add(high.divide(high.multiply(4.6).add(1)))
      .add(b.uniform("glow", "vec3")),
    1,
  );
  return b.graph();
}

/** Lighting graph shared by all preview materials in the viewport. */
export const previewGraph = studioLighting();
