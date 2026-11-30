import { encodeFloat16 } from "@fourjs/core";
import { Vector3 } from "@fourjs/math";
import {
  NodeMaterial,
  NodeMaterialBuilder,
  type ShaderExpression,
} from "@fourjs/materials";
import {
  SpotLight,
  PunctualLight,
  layersMatch,
  type Camera,
  type Node,
  type LayerMask,
} from "@fourjs/scene";
import { assignClusteredLights } from "./clustered-lights.js";
import { Texture, type TextureSource } from "./texture.js";

/** Grid dimensions in screen columns, top-down rows and logarithmic depth slices. */
export interface ClusteredLambertOptions {
  columns?: number;
  rows?: number;
  slices?: number;
  /** Up to eight contributors per cell (many more across the view). */
  capacity?: number;
  color?: readonly [number, number, number];
}

function clusteredGraph(
  columns: number,
  rows: number,
  slices: number,
  capacity: number,
) {
  const g = new NodeMaterialBuilder();
  const model = g.modelMatrix(),
    position = model.multiply(g.vec4(g.attribute("position"), 1));
  const clip = g.viewProjection().multiply(position);
  const ndc = clip.swizzle("xy").divide(clip.swizzle("w"));
  const tile = (v: ShaderExpression, n: number) =>
    v
      .multiply(n)
      .floor()
      .clamp(0, n - 1);
  const x = tile(ndc.swizzle("x").multiply(0.5).add(0.5), columns);
  const y = tile(ndc.swizzle("y").multiply(-0.5).add(0.5), rows);
  const depth = g.uniform("depthRow", "vec4").dot(position);
  const limits = g.uniform("depthScale", "vec2");
  const z = tile(
    g
      .unary("log", depth.multiply(limits.swizzle("x")).max(1))
      .multiply(limits.swizzle("y")),
    slices,
  );
  const row = z
    .multiply(rows)
    .add(y)
    .add(0.5)
    .divide(rows * slices);
  const axis = (a: number[]) => model.multiply(g.constant(a)).swizzle("xyz");
  const a = axis([1, 0, 0, 0]),
    b = axis([0, 1, 0, 0]),
    c = axis([0, 0, 1, 0]);
  const n = g.attribute("normal"),
    bc = b.cross(c);
  const normal = bc
    .multiply(n.swizzle("x"))
    .add(c.cross(a).multiply(n.swizzle("y")))
    .add(a.cross(b).multiply(n.swizzle("z")))
    .normalize()
    .multiply(g.unary("sign", a.dot(bc)));
  const height = g.uniform("inverseLightCount", "float");
  let sum = g.constant([0, 0, 0]);
  for (let i = 0; i < capacity; i++) {
    const slot = x
      .multiply(capacity)
      .add(i + 0.5)
      .divide(columns * capacity);
    const id = g
      .sampler("clusterIndices", g.vec2(slot, row))
      .level(0)
      .swizzle("x");
    const line = id.add(0.5).multiply(height);
    const read = (j: number) =>
      g.sampler("clusterLights", g.vec2((j + 0.5) / 4, line)).level(0);
    const point = read(0),
      color = read(1),
      direction = read(2),
      cone = read(3);
    const delta = point.swizzle("xyz").subtract(position.swizzle("xyz"));
    const ds = delta.dot(delta).max(1e-8),
      d = g.unary("sqrt", ds),
      l = delta.divide(d);
    const profile = color.swizzle("w"),
      authored = g.constant(0.5).step(profile);
    const attenuation = authored.choose(
      g.constant(1).divide(d.pow(profile.subtract(1)).max(0.01)),
      g.constant(1).divide(ds),
    );
    const range = point.swizzle("w"),
      linear = g
        .constant(1)
        .subtract(d.divide(range.max(1e-8)).pow(4))
        .clamp();
    const window = g
      .constant(1e-8)
      .step(range)
      .choose(authored.choose(linear.multiply(linear), linear), 1);
    const t = direction
      .swizzle("xyz")
      .dot(l.negate())
      .subtract(direction.swizzle("w"))
      .multiply(cone.swizzle("x"))
      .clamp();
    const angular = cone
      .swizzle("y")
      .choose(
        authored.choose(
          t.multiply(t).multiply(g.constant(3).subtract(t.multiply(2))),
          t,
        ),
        1,
      );
    sum = sum.add(
      color
        .swizzle("xyz")
        .multiply(
          normal
            .dot(l)
            .max(0)
            .multiply(attenuation)
            .multiply(window)
            .multiply(angular),
        ),
    );
  }
  g.output.color = g.vec4(sum.multiply(g.uniform("albedo", "vec3")), 1);
  return g.graph();
}

function source(
  width: number,
  height: number,
  words: Uint16Array,
): TextureSource {
  return {
    width,
    height,
    data: new Uint8Array(words.buffer),
    format: "rgba16float",
    role: "data",
    filter: "nearest",
  };
}

/** Opt-in per-fragment Forward+ Lambert material on the native node pipelines.
 * Update once per camera before rendering. The caller selects the light list;
 * shadowing, area lights and other scene lighting are outside this material. */
export class ClusteredLambertMaterial extends NodeMaterial {
  readonly #columns: number;
  readonly #rows: number;
  readonly #slices: number;
  readonly #capacity: number;
  readonly #indices: Texture;
  readonly #lights: Texture;

  constructor({
    columns = 8,
    rows = 4,
    slices = 8,
    capacity = 8,
    color = [1, 1, 1],
  }: ClusteredLambertOptions = {}) {
    if (
      ![columns, rows, slices, capacity].every(
        (n) => Number.isSafeInteger(n) && n > 0,
      ) ||
      capacity > 8 ||
      columns * capacity > 2048 ||
      rows * slices > 2048 ||
      columns * capacity * rows * slices > 1048576
    )
      throw new RangeError("Unsupported clustered material dimensions.");
    super(clusteredGraph(columns, rows, slices, capacity), {
      uniforms: { albedo: color },
    });
    this.#columns = columns;
    this.#rows = rows;
    this.#slices = slices;
    this.#capacity = capacity;
    this.#indices = new Texture(
      source(
        columns * capacity,
        rows * slices,
        new Uint16Array(columns * capacity * rows * slices * 4),
      ),
    );
    this.#lights = new Texture(source(4, 1, new Uint16Array(16)));
    this.setTexture("clusterIndices", this.#indices);
    this.setTexture("clusterLights", this.#lights);
  }

  /** Collects visible, enabled scene lights matching this view's layer mask. */
  updateFromScene(
    root: Node,
    camera: Camera,
    mask: LayerMask = camera.layers,
  ): void {
    const lights: PunctualLight[] = [];
    function collect(node: Node): void {
      if (!node.visible || !node.enabled) return;
      if (node instanceof PunctualLight && layersMatch(node.layers, mask))
        lights.push(node);
      for (const child of node.children) collect(child);
    }
    collect(root);
    this.update(lights, camera);
  }

  /** Refreshes the cluster lists and radiometry after camera or light changes. */
  update(lights: readonly PunctualLight[], camera: Camera): void {
    if (lights.length > 2047)
      throw new RangeError(
        "Clustered lighting supports up to 2047 punctual lights.",
      );
    const cells = assignClusteredLights(
      lights,
      camera,
      this.#columns,
      this.#rows,
      this.#slices,
      this.#capacity,
    );
    const words = new Uint16Array((1 + lights.length) * 16),
      v = new Vector3();
    for (const [i, light] of lights.entries()) {
      const p = light.getWorldPosition(v),
        at = (i + 1) * 16;
      const values = [
        p.x,
        p.y,
        p.z,
        light.range,
        ...light.color.map((c) => c * light.intensity),
        light.decay === undefined ? 0 : light.decay + 1,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
      ];
      if (light instanceof SpotLight) {
        light.getWorldDirection(v);
        const outer = Math.cos(light.outerConeAngle);
        values.splice(
          8,
          6,
          v.x,
          v.y,
          v.z,
          outer,
          Math.min(
            65504,
            1 / Math.max(Math.cos(light.innerConeAngle) - outer, 1e-6),
          ),
          1,
        );
      }
      if (
        values.some(
          (value) => !Number.isFinite(value) || Math.abs(value) > 65504,
        )
      )
        throw new RangeError("Clustered light exceeds binary16 texture range.");
      words.set(values.map(encodeFloat16), at);
    }
    const indices = new Uint16Array(this.#indices.data!.buffer);
    indices.fill(0);
    cells.forEach((cell, i) =>
      cell.forEach((light, j) => {
        indices[(i * this.#capacity + j) * 4] = encodeFloat16(light + 1);
      }),
    );
    this.#indices.markDirty();
    this.#lights.source = source(4, lights.length + 1, words);
    const m = camera.viewMatrix.elements;
    this.setUniform("depthRow", [-m[2], -m[6], -m[10], -m[14]]);
    this.setUniform("depthScale", [
      1 / camera.near,
      1 / Math.log(camera.far / camera.near),
    ]);
    this.setUniform("inverseLightCount", 1 / (lights.length + 1));
  }

  override dispose(): void {
    this.#indices.dispose();
    this.#lights.dispose();
    super.dispose();
  }
}
