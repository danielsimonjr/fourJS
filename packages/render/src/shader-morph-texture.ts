import { BufferAttribute, type BufferGeometry } from "@fourjs/geometry";
import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import { Texture } from "./texture.js";

type Stream = Float32Array | BufferAttribute;
interface Pose {
  readonly kind: "positions" | "normals" | "colors";
  readonly index: number;
  readonly width: number;
  readonly source: () => Stream | undefined;
  version: number;
}

interface CoordinateStream {
  readonly name: string;
  readonly field: BufferAttribute;
  uses: number;
}
const coordinateStreams = new WeakMap<BufferGeometry, CoordinateStream>();

function coordinates(
  geometry: BufferGeometry,
  columns: number,
): CoordinateStream {
  let stream = coordinateStreams.get(geometry);
  if (stream && geometry.getAttribute(stream.name) === stream.field) {
    stream.uses++;
    return stream;
  }
  const data = new Float32Array(geometry.vertexCount * 2);
  for (let i = 0; i < geometry.vertexCount; i++) {
    data[i * 2] = (i % columns) * 4;
    data[i * 2 + 1] = Math.floor(i / columns);
  }
  let name = "fourMorphTexel",
    suffix = 0;
  while (geometry.getAttribute(name)) name = "fourMorphTexel" + ++suffix;
  stream = { name, field: new BufferAttribute(data, 2), uses: 1 };
  geometry.setAttribute(name, stream.field);
  coordinateStreams.set(geometry, stream);
  return stream;
}

/** One layer per pose stream, one RGBA8 texel per IEEE-754 component. Both backends can load this format unconditionally. */
export class MorphPoseTexture {
  readonly texture?: Texture;
  readonly #geometry: BufferGeometry;
  readonly #poses: Pose[] = [];
  readonly #coord?: ShaderExpression;
  readonly #cache = new Map<Pose, ShaderExpression>();
  readonly #b: ShaderGraphBuilder;
  readonly #stream?: CoordinateStream;
  readonly #data?: DataView;
  #version = -1;
  constructor(b: ShaderGraphBuilder, geometry: BufferGeometry) {
    this.#geometry = geometry;
    this.#b = b;
    const columns = Math.min(1024, Math.max(geometry.vertexCount, 1));
    for (const kind of ["positions", "normals"] as const) {
      for (
        let index = 0;
        index <= (geometry.extraMorphTargets?.length ?? 0);
        index++
      ) {
        const source = () =>
          index === 0
            ? kind === "positions"
              ? geometry.positions1
              : geometry.normals1
            : geometry.extraMorphTargets?.[index - 1]?.[kind];
        if (source())
          this.#poses.push({ kind, index, width: 3, source, version: -1 });
      }
    }
    for (const [index, name] of geometry.morphColors?.names.entries() ?? []) {
      const source = () => geometry.getAttribute(name),
        width = source()?.itemSize;
      if (width !== 3 && width !== 4)
        throw new RangeError("Missing RGB or RGBA morph target " + name);
      this.#poses.push({ kind: "colors", index, width, source, version: -1 });
    }
    if (!this.#poses.length) return;
    const rows = Math.max(1, Math.ceil(geometry.vertexCount / columns));
    const width = 4 * columns,
      depth = this.#poses.length;
    this.texture = new Texture({
      width,
      height: rows,
      dimension: "array",
      depth,
      format: "rgba8unorm",
      data: new Uint8Array(width * rows * depth * 4),
    });
    const data = this.texture.source.data!;
    this.#data = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.#stream = coordinates(geometry, columns);
    this.#coord = b.customAttribute(this.#stream.name, "vec2");
    this.refresh();
  }
  /** Copy position and normal edits announced on the geometry and color edits announced on their typed streams. */
  refresh(): void {
    const texture = this.texture;
    if (!texture) return;
    const version = this.#geometry.version;
    let dirty = false;
    const view = this.#data!;
    for (const [layer, pose] of this.#poses.entries()) {
      const source = pose.source();
      if (!source)
        throw new RangeError(
          "Morph pose layout changed; rebuild its shader bindings.",
        );
      const revision = source instanceof BufferAttribute ? source.version : 0;
      if (version === this.#version && revision === pose.version) continue;
      if (source instanceof BufferAttribute && source.itemSize !== pose.width)
        throw new RangeError(
          "Morph color layout changed; rebuild its shader bindings.",
        );
      const floats =
        source instanceof BufferAttribute ? source.toFloat32() : source;
      const start = layer * texture.width * texture.height * 4;
      for (let i = 0; i < this.#geometry.vertexCount; i++)
        for (let c = 0; c < pose.width; c++)
          view.setFloat32(
            start + (i * 4 + c) * 4,
            floats[i * pose.width + c],
            true,
          );
      pose.version = revision;
      dirty = true;
    }
    if (dirty) texture.markDirty();
    this.#version = version;
  }
  blend(
    kind: Pose["kind"],
    base: ShaderExpression,
    weights: ShaderExpression,
    relative = false,
  ): ShaderExpression {
    const b = this.#b;
    let result = base;
    for (const [layer, pose] of this.#poses.entries()) {
      if (pose.kind !== kind) continue;
      let vector = this.#cache.get(pose);
      if (!vector) {
        const read = (c: number) => {
          const coord = b.vec3(this.#coord!.add([c, 0]), layer);
          return b.bitcast(
            b.packed(
              "packUnorm4x8",
              b.loadTexel("fourMorphPoses", coord, 0, "array"),
            ),
            "float",
          );
        };
        vector =
          pose.width === 4
            ? b.vec4(read(0), read(1), read(2), read(3))
            : b.vec3(read(0), read(1), read(2));
        this.#cache.set(pose, vector);
      }
      const weight = weights.swizzle(
        (["x", "y", "z", "w"] as const)[pose.index],
      );
      result = result.add(
        (relative ? vector : vector.subtract(base)).multiply(weight),
      );
    }
    return result;
  }
  dispose(): void {
    if (!this.texture || this.texture.disposed) return;
    this.texture.dispose();
    const stream = this.#stream!;
    if (
      --stream.uses === 0 &&
      this.#geometry.getAttribute(stream.name) === stream.field
    ) {
      this.#geometry.deleteAttribute(stream.name);
      coordinateStreams.delete(this.#geometry);
    }
  }
}
