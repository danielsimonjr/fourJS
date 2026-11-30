import { encodeFloat16 } from "@fourjs/core";
import { BufferAttribute, type BufferGeometry } from "@fourjs/geometry";
import {
  NodeMaterialBuilder,
  type NodeMaterial,
  type ShaderExpression,
} from "@fourjs/materials";
import { Rectangle2, Vector3 } from "@fourjs/math";
import { computePathFrames, type ArcLengthPath } from "@fourjs/motion";
import { Mesh, Texture } from "@fourjs/render";

const width = 1024,
  rows = 4;
type Path = Pick<ArcLengthPath, "length" | "getPointAt" | "getTangentAt">;
/** Shape placement and shading for one instanced curve draw. Offsets and segments are fractions of a path. */
export interface InstancedCurveFlowOptions {
  readonly spineOffset?: number;
  readonly pathSegment?: number;
  readonly bend?: boolean;
  readonly color?: readonly [number, number, number, number];
  readonly shade?: (
    shader: NodeMaterialBuilder,
    normal: ShaderExpression,
  ) => ShaderExpression;
}
function finite(value: number): number {
  if (!Number.isFinite(Math.fround(value)))
    throw RangeError("Curve flow parameters must fit finite float32 storage.");
  return value;
}
function indexOf(index: number, count: number): number {
  if (!Number.isSafeInteger(index) || index < 0 || index >= count)
    throw RangeError("Curve flow index out of bounds.");
  return index;
}
/** Bends instances of a rigid source mesh along independently selected curves in one GPU draw. */
export class InstancedCurveFlow {
  readonly object3D: Mesh<NodeMaterial>;
  readonly splineTexture: Texture;
  readonly #atlas: Uint16Array;
  readonly #records: Float32Array;
  readonly #attribute: BufferAttribute;
  readonly #lengths: Float64Array;
  #offset = 0;
  #disposed = false;
  constructor(
    readonly count: number,
    readonly curveCount: number,
    geometry: BufferGeometry,
    options: InstancedCurveFlowOptions = {},
  ) {
    if (
      !Number.isSafeInteger(count) ||
      count < 1 ||
      !Number.isSafeInteger(curveCount) ||
      curveCount < 1
    )
      throw RangeError("Instance and curve counts must be positive integers.");
    if (geometry.disposed) throw Error("A live source geometry is required.");
    const spineOffset = finite(options.spineOffset ?? 161),
      pathSegment = finite(options.pathSegment ?? 1);
    this.#records = new Float32Array(count * 3);
    this.#lengths = new Float64Array(curveCount);
    for (let i = 0; i < count; i++) this.#records[i * 3] = 1;
    this.#atlas = new Uint16Array(width * rows * curveCount * 4);
    this.splineTexture = new Texture({
      width,
      height: rows * curveCount,
      data: new Uint8Array(this.#atlas.buffer),
      format: "rgba16float",
      filter: "linear",
      wrapS: "repeat",
      wrapT: "clamp-to-edge",
      colorSpace: "linear",
    });
    let g: BufferGeometry | undefined;
    try {
      g = geometry.clone();
      let name = "curveInstance";
      while (g.getAttribute(name)) name += "_";
      this.#attribute = new BufferAttribute(
        this.#records,
        3,
        false,
        "instance",
      );
      this.#attribute.attach(g, name);
      const b = new NodeMaterialBuilder(),
        record = b.customAttribute(name, "vec3", "instance"),
        p = b.attribute("position"),
        normal = b.attribute("normal");
      const bend = b.uniform("bend", "float");
      const t = p
        .swizzle("x")
        .add(b.uniform("spineOffset", "float"))
        .divide(record.swizzle("x"))
        .multiply(b.uniform("pathSegment", "float"))
        .multiply(bend)
        .add(b.uniform("pathOffset", "float"))
        .add(record.swizzle("z"))
        .fract();
      const row = record.swizzle("y").multiply(rows);
      const read = (i: number) =>
        b
          .sampler(
            "curveAtlas",
            b.vec2(t, row.add(i + 0.5).divide(rows * curveCount)),
          )
          .level(0)
          .swizzle("xyz");
      const center = read(0),
        tangent = read(1),
        n = read(2),
        binormal = read(3);
      const pos = center
        .add(
          tangent
            .multiply(p.swizzle("x"))
            .multiply(b.constant(1).subtract(bend)),
        )
        .add(n.multiply(p.swizzle("y")))
        .add(binormal.multiply(p.swizzle("z")));
      b.output.positionOffset = pos.subtract(p);
      const transformed = tangent
        .multiply(normal.swizzle("x"))
        .add(n.multiply(normal.swizzle("y")))
        .add(binormal.multiply(normal.swizzle("z")));
      b.output.color =
        options.shade?.(b, transformed) ??
        b.constant(options.color ?? [1, 1, 1, 1]);
      this.object3D = new Mesh(
        g,
        b.build({
          textures: { curveAtlas: this.splineTexture },
          uniforms: {
            spineOffset,
            pathSegment,
            pathOffset: 0,
            bend: options.bend === false ? 0 : 1,
          },
        }),
      );
      this.object3D.frustumCulled = false;
    } catch (error) {
      g?.dispose();
      this.splineTexture.dispose();
      throw error;
    }
  }
  #live(): void {
    if (this.#disposed) throw Error("Curve flow is disposed.");
  }
  /** Replace one atlas slot and refresh the curve length of every instance already following it. */
  updateCurve(index: number, path: Path): void {
    this.#live();
    indexOf(index, this.curveCount);
    const length = finite(path.length);
    if (length <= 0 || Math.fround(length) === 0)
      throw RangeError("Curve length must be positive.");
    const frames = computePathFrames(path, width, true),
      packed = new Uint16Array(width * rows * 4),
      point = new Vector3();
    for (let i = 0; i < width; i++) {
      const vectors = [
        path.getPointAt(i / width, point),
        frames.tangents[i],
        frames.normals[i],
        frames.binormals[i],
      ];
      for (let row = 0; row < rows; row++) {
        const v = vectors[row],
          base = (row * width + i) * 4;
        for (const [j, key] of (["x", "y", "z"] as const).entries()) {
          if (!(Math.abs(v[key]) <= 65504))
            throw RangeError(
              "Curve atlas values must fit finite half-float storage.",
            );
          packed[base + j] = encodeFloat16(v[key]);
        }
        packed[base + 3] = 0x3c00;
      }
    }
    this.#atlas.set(packed, index * packed.length);
    this.splineTexture.markDirty(new Rectangle2(0, index * rows, width, rows));
    this.#lengths[index] = length;
    for (let i = 0; i < this.count; i++)
      if (this.#records[3 * i + 1] === index) this.#records[3 * i] = length;
    this.#attribute.markDirty();
  }
  /** Assign a populated curve to one instance without changing its phase. */
  setCurve(instance: number, curve: number): void {
    this.#live();
    const i = indexOf(instance, this.count) * 3;
    indexOf(curve, this.curveCount);
    const length = this.#lengths[curve];
    if (!length) throw Error("Curve slot is empty.");
    this.#records[i] = length;
    this.#records[i + 1] = curve;
    this.#attribute.markDirty();
  }
  /** Advance a single instance by a signed fraction of its selected path. */
  moveIndividualAlongCurve(instance: number, amount: number): void {
    this.#live();
    const i = indexOf(instance, this.count) * 3 + 2;
    this.#records[i] = finite(this.#records[i] + amount);
    this.#attribute.markDirty();
  }
  /** Advance every instance by a signed fraction of its path. */
  moveAlongCurve(amount: number): void {
    this.#live();
    this.#offset = finite(this.#offset + amount);
    this.object3D.material.setUniform("pathOffset", this.#offset);
  }
  /** Release the owned geometry snapshot, shader material and atlas texture. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.object3D.parent?.remove(this.object3D);
    this.object3D.material.dispose();
    this.object3D.geometry.dispose();
    this.splineTexture.dispose();
  }
}
