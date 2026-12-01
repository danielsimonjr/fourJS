import { BufferAttribute, type InterleavedStream } from "@fourjs/geometry";
import type { ShaderExpression, ShaderGraphBuilder } from "@fourjs/materials";
import type { Node } from "@fourjs/scene";
import { Texture } from "./texture.js";
import { setDerivedShaderAttribute } from "./shader-attribute-references.js";
import type {
  ShaderDrawContext,
  ShaderDrawHooks,
} from "./shader-draw-hooks.js";
import type { Renderer } from "./renderer.js";

/** Column-major instance matrices, optional RGB colors, and the active prefix of the streams. */
export interface ShaderInstanceSource {
  readonly matrices: InterleavedStream;
  readonly colors?: BufferAttribute;
  count?: number;
}
type InstanceInput =
  | ShaderInstanceSource
  | ((node: Node | undefined) => ShaderInstanceSource | null | undefined);

const scalarsPerInstance = 36; // 16 current matrix elements, 16 previous, 4 color components.
const recordsPerRow = Math.floor(2048 / scalarsPerInstance);
const slots = new WeakMap<ShaderGraphBuilder, number>();
const noInstances = new BufferAttribute(
  new Float32Array(0),
  3,
  false,
  "instance",
);

class InstanceTexture {
  readonly texture: Texture;
  readonly #coordinates: Float32Array;
  coordinates: BufferAttribute;
  readonly #texels: DataView;
  readonly matrices: InterleavedStream;
  readonly count: number;
  #matrixVersion = -1;
  #color?: BufferAttribute;
  #colorVersion = -2;
  #previousVersion = -1;
  #completedVersion = -1;
  #completed?: Float32Array;
  #frame = -1;
  constructor(matrices: InterleavedStream, count: number) {
    this.matrices = matrices;
    this.count = count;
    const columns = Math.min(count, recordsPerRow);
    const width = columns * scalarsPerInstance,
      totalRows = Math.ceil(count / columns),
      height = Math.min(1024, totalRows),
      depth = Math.ceil(totalRows / height);
    const data = new Uint8Array(width * height * depth * 4);
    this.texture = new Texture({
      width,
      height,
      depth,
      dimension: "array",
      data,
    });
    this.#texels = new DataView(data.buffer);
    const uv = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const row = Math.floor(i / columns);
      uv[i * 3] = (i % columns) * scalarsPerInstance;
      uv[i * 3 + 1] = row % height;
      uv[i * 3 + 2] = Math.floor(row / height);
    }
    this.#coordinates = uv;
    this.coordinates = new BufferAttribute(uv, 3, false, "instance");
  }
  setCount(count: number): void {
    if (this.coordinates.count !== count)
      this.coordinates = new BufferAttribute(
        this.#coordinates.subarray(0, 3 * count),
        3,
        false,
        "instance",
      );
  }
  #matrix(values: ArrayLike<number>, offset: number): void {
    for (let i = 0; i < this.count; i++)
      for (let c = 0; c < 16; c++)
        this.#write(
          i * scalarsPerInstance + offset + c,
          values[Math.floor(i / this.matrices.instancesPerRecord) * 16 + c],
        );
  }
  #write(index: number, value: number): void {
    if (!Number.isFinite(value))
      throw new RangeError("Instance transforms and colors must be finite.");
    this.#texels.setFloat32(index * 4, value, true);
  }
  update(
    frame: number,
    colors: BufferAttribute | undefined,
    history: boolean,
  ): void {
    let dirty = false;
    const current = this.matrices;
    if (this.#matrixVersion !== current.version) {
      this.#matrix(current.array, 0);
      this.#matrixVersion = current.version;
      dirty = true;
    }
    if (history && frame !== this.#frame) {
      const previousVersion = this.#completed
        ? this.#completedVersion
        : current.version;
      if (previousVersion !== this.#previousVersion) {
        this.#matrix(this.#completed ?? current.array, 16);
        this.#previousVersion = previousVersion;
        dirty = true;
      }
    }
    this.#frame = frame;
    const version = colors?.version ?? -1;
    if (colors !== this.#color || version !== this.#colorVersion) {
      for (let i = 0; i < this.count; i++)
        for (let c = 0; c < 3; c++)
          this.#write(
            i * scalarsPerInstance + 32 + c,
            colors && i < colors.count ? colors.getComponent(i, c) : 1,
          );
      this.#color = colors;
      this.#colorVersion = version;
      dirty = true;
    }
    if (dirty) this.texture.markDirty();
  }
  commit(): void {
    if (this.#completedVersion === this.#matrixVersion) return;
    const copy = (this.#completed ??= new Float32Array(
      this.matrices.array.length,
    ));
    copy.set(this.matrices.array.subarray(0, copy.length));
    this.#completedVersion = this.#matrixVersion;
  }
}

/** Apply instanced transforms, normal matrices, colors and preceding local positions in a surface graph. */
export class ShaderInstanceBindings {
  readonly #builder: ShaderGraphBuilder;
  readonly #source: InstanceInput;
  readonly #sampler: string;
  readonly #coordinateName: string;
  readonly #coordinate: ShaderExpression;
  readonly #expressions = new Map<number, ShaderExpression>();
  readonly #rows = new Map<number, ShaderExpression[]>();
  readonly #history = new WeakMap<
    Renderer,
    WeakMap<Node | ShaderInstanceSource, InstanceTexture>
  >();
  readonly #active = new WeakMap<Node, InstanceTexture>();
  readonly #textures = new Set<Texture>();
  readonly #read = (node?: Node) =>
    node && (this.#active.get(node)?.coordinates ?? noInstances);
  #usesPrevious = false;
  #disposed = false;
  constructor(builder: ShaderGraphBuilder, source: InstanceInput) {
    if (builder.domain !== "surface")
      throw new RangeError("Instance inputs require a surface graph.");
    this.#builder = builder;
    this.#source = source;
    const slot = slots.get(builder) ?? 0;
    slots.set(builder, slot + 1);
    this.#sampler = "fourInstanceData" + slot;
    this.#coordinateName = "fourInstanceRecord" + slot;
    this.#coordinate = builder.customAttribute(
      this.#coordinateName,
      "vec3",
      "instance",
    );
  }
  #readFloat(offset: number): ShaderExpression {
    let value = this.#expressions.get(offset);
    if (!value) {
      const b = this.#builder;
      value = b.bitcast(
        b.packed(
          "packUnorm4x8",
          b.loadTexel(
            this.#sampler,
            this.#coordinate.add([offset + 0.5, 0.5, 0.5]),
            0,
            "array",
          ),
        ),
        "float",
      );
      this.#expressions.set(offset, value);
    }
    return value;
  }
  #matrixRows(base: number): ShaderExpression[] {
    let rows = this.#rows.get(base);
    if (!rows) {
      rows = Array.from({ length: 3 }, (_, i) =>
        this.#builder.vec4(
          this.#readFloat(base + i),
          this.#readFloat(base + i + 4),
          this.#readFloat(base + i + 8),
          this.#readFloat(base + i + 12),
        ),
      );
      this.#rows.set(base, rows);
    }
    return rows;
  }
  #position(local: ShaderExpression, offset: number): ShaderExpression {
    const p = this.#builder.vec4(local, 1),
      r = this.#matrixRows(offset);
    return this.#builder.vec3(r[0].dot(p), r[1].dot(p), r[2].dot(p));
  }
  /** Transform a local position by the active instance matrix. */
  position(local = this.#builder.attribute("position")): ShaderExpression {
    return this.#position(local, 0);
  }
  /** Transform a local position by this instance's last completed draw matrix. */
  previousPosition(
    local = this.#builder.attribute("position"),
  ): ShaderExpression {
    this.#usesPrevious = true;
    return this.#position(local, 16);
  }
  /** Apply the inverse transpose of the instance's linear transform and normalize the result. */
  normal(local = this.#builder.attribute("normal")): ShaderExpression {
    const rows = this.#matrixRows(0);
    return this.#builder
      .matrixFromColumns(...rows.map((r) => r.swizzle("xyz")))
      .inverse()
      .multiply(local)
      .normalize();
  }
  /** Per-instance linear RGB color. Missing colors default to white. */
  color(): ShaderExpression {
    return this.#builder.vec3(
      this.#readFloat(32),
      this.#readFloat(33),
      this.#readFloat(34),
    );
  }
  /** Install on the material to bind the object's active instance streams and retain completed matrices. */
  readonly hooks: ShaderDrawHooks = {
    object: ({ renderer, object, item, frameId }: ShaderDrawContext) => {
      if (this.#disposed) throw new Error("Disposed instance shader bindings.");
      if (
        !object ||
        !item.material.reflection.textures.some((t) => t.name === this.#sampler)
      )
        return;
      setDerivedShaderAttribute(
        item.material,
        this.#coordinateName,
        this.#read,
      );
      const source =
        typeof this.#source === "function"
          ? this.#source(object)
          : this.#source;
      if (!source) {
        this.#active.delete(object);
        return;
      }
      const { matrices, colors } = source,
        capacity = matrices.count * matrices.instancesPerRecord,
        count = source.count ?? capacity;
      if (
        matrices.rate !== "instance" ||
        matrices.stride !== 16 ||
        !(matrices.array instanceof Float32Array) ||
        !Number.isSafeInteger(count) ||
        count < 0 ||
        count > capacity ||
        (colors &&
          (colors.rate !== "instance" ||
            colors.itemSize < 3 ||
            count > colors.count))
      )
        throw new RangeError(
          "Instance data requires complete mat4 and RGB instance records covering the active count.",
        );
      if (!capacity) {
        this.#active.delete(object);
        return;
      }
      let objects = this.#history.get(renderer);
      if (!objects) this.#history.set(renderer, (objects = new WeakMap()));
      const owner =
        this.#usesPrevious || typeof this.#source === "function"
          ? object
          : source;
      let pose = objects.get(owner);
      if (!pose || pose.matrices !== matrices) {
        const next = new InstanceTexture(matrices, capacity);
        if (pose) {
          this.#textures.delete(pose.texture);
          pose.texture.dispose();
        }
        objects.set(owner, (pose = next));
        this.#textures.add(pose.texture);
      }
      pose.setCount(count);
      pose.update(frameId, colors, this.#usesPrevious);
      // A submitted zero-count object still advances its authored matrices for the next frame.
      if (count === 0 && this.#usesPrevious) pose.commit();
      this.#active.set(object, pose);
      item.material.setTexture(this.#sampler, pose.texture);
    },
    afterObject: ({ object }) => {
      if (object && this.#usesPrevious) this.#active.get(object)?.commit();
    },
  };
  /** Release the owned instance textures. User-authored streams stay live. */
  dispose(): void {
    this.#disposed = true;
    for (const texture of this.#textures) texture.dispose();
    this.#textures.clear();
  }
}
