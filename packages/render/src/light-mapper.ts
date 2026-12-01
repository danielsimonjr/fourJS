import { encodeFloat16 } from "@fourjs/core";
import { geometryPrimitiveRange } from "@fourjs/geometry";
import type { Material } from "@fourjs/materials";
import { Matrix3, Vector3 } from "@fourjs/math";
import {
  DirectionalLight,
  PunctualLight,
  SpotLight,
  resolveWorldTransform,
} from "@fourjs/scene";
import type { Mesh } from "./mesh.js";
import { Texture } from "./texture.js";

type StaticMesh = Mesh<Material | readonly Material[]>;
type DirectLight = DirectionalLight | PunctualLight;
/** Writes linear RGB irradiance in lux. Vectors are scratch storage. The optional final coordinates locate the atlas texel center in pixels. */
export type IrradianceSampler = (
  position: Vector3,
  normal: Vector3,
  sample: number,
  out: Vector3,
  texelX?: number,
  texelY?: number,
) => void;
/** Direct emitters and shadow visibility used when baking irradiance. */
export interface LightMapperOptions {
  /** Optional direct emitters, in native intensity units. */
  lights?: readonly DirectLight[];
  /** Optional shadow visibility from zero to one, sampled for each contributing emitter. */
  visibility?: (
    light: DirectLight,
    position: Vector3,
    normal: Vector3,
    sample: number,
  ) => number;
}
interface BakeVertex {
  x: number;
  y: number;
  position: Vector3;
  normal: Vector3;
}
interface BakeFace {
  a: BakeVertex;
  b: BakeVertex;
  c: BakeVertex;
  area: number;
  sign: number;
}

function orientUv(a: BakeVertex, b: BakeVertex, x: number, y: number): number {
  return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
}
function insideUv(edge: number, a: BakeVertex, b: BakeVertex): boolean {
  return edge > 0 || (edge === 0 && (b.y > a.y || (b.y === a.y && b.x < a.x)));
}
function prepareBakeFaces(
  objects: readonly StaticMesh[],
  size: number,
): BakeFace[] {
  const faces: BakeFace[] = [];
  for (const mesh of objects) {
    const geometry = mesh.geometry,
      uv = geometry.uvs1;
    if (mesh.skeleton || geometry.mode !== "triangles" || !uv)
      throw new RangeError(
        "Light baking requires static triangles with UV1 coordinates.",
      );
    const world = resolveWorldTransform(mesh),
      normalMatrix = new Matrix3().setNormalFromMatrix4(world),
      indices = geometry.indices;
    const vertices = Array.from(
      { length: geometry.positions.length / 3 },
      (_, i) => ({
        x: uv[2 * i] * size,
        y: uv[2 * i + 1] * size,
        position: new Vector3()
          .fromArray(geometry.positions, 3 * i)
          .applyMatrix4(world),
        normal: geometry.normals
          ? new Vector3()
              .fromArray(geometry.normals, 3 * i)
              .applyMatrix3(normalMatrix)
          : new Vector3(),
      }),
    );
    const slots = Array.isArray(mesh.material)
      ? (mesh.material as Material[])
      : null;
    for (const group of slots ? geometry.groups : [undefined]) {
      const material = slots
        ? slots[group!.materialIndex]
        : (mesh.material as Material);
      if (!material || material.visible === false) continue;
      const range = geometryPrimitiveRange(geometry, group);
      for (let i = range.start; i < range.start + range.count; i += 3) {
        const a = vertices[indices?.[i] ?? i],
          b = vertices[indices?.[i + 1] ?? i + 1],
          c = vertices[indices?.[i + 2] ?? i + 2];
        const area = orientUv(a, b, c.x, c.y);
        if (area === 0) continue;
        const sign = material.side === "back" ? -1 : 1;
        if (geometry.normals)
          faces.push({
            a,
            b: area > 0 ? b : c,
            c: area > 0 ? c : b,
            area: Math.abs(area),
            sign,
          });
        else {
          const normal = new Vector3()
            .subVectors(b.position, a.position)
            .cross(new Vector3().subVectors(c.position, a.position))
            .normalize();
          faces.push({
            a: { ...a, normal },
            b: { ...(area > 0 ? b : c), normal },
            c: { ...(area > 0 ? c : b), normal },
            area: Math.abs(area),
            sign,
          });
        }
      }
    }
  }
  return faces;
}

function haltonOffset(index: number, base: number): number {
  let result = 0,
    scale = 1;
  while (index > 0) {
    scale /= base;
    result += scale * (index % base);
    index = Math.floor(index / base);
  }
  return result - 0.5;
}

function prepareEmitters(lights: readonly DirectLight[]) {
  return lights.map((light) => {
    const position =
      light instanceof PunctualLight
        ? light.getWorldPosition(new Vector3())
        : null;
    const axis = light.getWorldDirection(new Vector3());
    return { light, position, axis };
  });
}

function addDirectIrradiance(
  emitters: ReturnType<typeof prepareEmitters>,
  visibility: LightMapperOptions["visibility"],
  p: Vector3,
  n: Vector3,
  sample: number,
  out: Vector3,
  l: Vector3,
) {
  for (const { light, position, axis } of emitters) {
    let attenuation = 1;
    if (position && light instanceof PunctualLight) {
      l.subVectors(position, p);
      const d = Math.max(1e-4, l.length());
      l.divideScalar(d);
      const authored = light.decay !== undefined;
      attenuation = authored
        ? 1 / Math.max(d ** light.decay!, 0.01)
        : 1 / (d * d);
      if (light.range > 0) {
        const w = Math.max(0, 1 - (d / light.range) ** 4);
        attenuation *= authored ? w * w : w;
      }
      if (light instanceof SpotLight) {
        const outer = Math.cos(light.outerConeAngle),
          inner = Math.cos(light.innerConeAngle);
        const t = Math.min(
          1,
          Math.max(0, (-l.dot(axis) - outer) / Math.max(inner - outer, 1e-6)),
        );
        attenuation *= authored ? t * t * (3 - 2 * t) : t;
      }
    } else l.copy(axis).negate();
    let weight =
      Math.PI * light.intensity * attenuation * Math.max(0, n.dot(l));
    if (weight === 0) continue;
    if (visibility) weight *= visibility(light, p, n, sample);
    out.x += light.color[0] * weight;
    out.y += light.color[1] * weight;
    out.z += light.color[2] * weight;
  }
}

/** Progressively rasterizes static meshes into a linear RGBA16F UV1 irradiance atlas.
 * Keep lighting and transforms static between updates, or call reset to restart. */
export class LightMapper {
  readonly texture: Texture;
  readonly size: number;
  readonly #objects: StaticMesh[] = [];
  #sum: Float32Array;
  readonly #sampler: IrradianceSampler;
  readonly #options: LightMapperOptions;
  #samples = 0;
  #updating = false;
  constructor(
    size: number,
    sampler: IrradianceSampler,
    options: LightMapperOptions = {},
  ) {
    if (!Number.isSafeInteger(size) || size < 1 || size > 4096)
      throw new RangeError("Light map size must be between 1 and 4096 texels.");
    this.size = size;
    this.#sampler = sampler;
    this.#options = options;
    this.#sum = new Float32Array(size * size * 4);
    this.texture = new Texture({
      width: size,
      height: size,
      format: "rgba16float",
      colorSpace: "linear",
      filter: "linear",
      data: new Uint8Array(this.#sum.length * 2),
    });
  }
  /** Number of committed raster samples. */
  get samples(): number {
    return this.#samples;
  }
  /** Adds borrowers of a shared, nonoverlapping UV1 atlas. Geometry and materials stay caller-owned. */
  addObjects(objects: readonly StaticMesh[]): void {
    this.#available();
    for (const mesh of objects) this.#objects.push(mesh);
  }
  /** Restarts accumulation. The last resolved map remains visible until update completes. */
  reset(): void {
    this.#available();
    this.#samples = 0;
  }
  #available() {
    if (this.texture.disposed || this.#updating)
      throw new Error("Light mapper is disposed or already updating.");
  }
  /** Accumulates jittered samples, averages covered texels and resolves the two-texel chart padding. */
  update(count = 1): void {
    this.#available();
    if (!Number.isSafeInteger(count) || count < 0 || count + this.samples > 256)
      throw new RangeError("Light mapping supports up to 256 samples.");
    const size = this.size,
      faces = prepareBakeFaces(this.#objects, size),
      emitters = prepareEmitters(this.#options.lights ?? []);
    const next = this.samples
      ? this.#sum.slice()
      : new Float32Array(this.#sum.length);
    const p = new Vector3(),
      n = new Vector3(),
      color = new Vector3(),
      l = new Vector3();
    this.#updating = true;
    try {
      for (let sample = this.samples; sample < this.samples + count; sample++) {
        const dx = haltonOffset(sample + 1, 2),
          dy = -haltonOffset(sample + 1, 3);
        for (const { a, b, c, area, sign } of faces) {
          const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x) + dx - 0.5)),
            x1 = Math.min(
              size - 1,
              Math.floor(Math.max(a.x, b.x, c.x) + dx - 0.5),
            );
          const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y) + dy - 0.5)),
            y1 = Math.min(
              size - 1,
              Math.floor(Math.max(a.y, b.y, c.y) + dy - 0.5),
            );
          for (let y = y0; y <= y1; y++)
            for (let x = x0; x <= x1; x++) {
              const u = x + 0.5 - dx,
                v = y + 0.5 - dy;
              const ab = orientUv(a, b, u, v),
                bc = orientUv(b, c, u, v),
                ca = orientUv(c, a, u, v);
              if (
                !insideUv(ab, a, b) ||
                !insideUv(bc, b, c) ||
                !insideUv(ca, c, a)
              )
                continue;
              const w0 = bc / area,
                w1 = ca / area,
                w2 = ab / area;
              p.copy(a.position)
                .multiplyScalar(w0)
                .addScaledVector(b.position, w1)
                .addScaledVector(c.position, w2);
              n.copy(a.normal)
                .multiplyScalar(w0)
                .addScaledVector(b.normal, w1)
                .addScaledVector(c.normal, w2)
                .normalize()
                .multiplyScalar(sign);
              color.set(0, 0, 0);
              this.#sampler(p, n, sample, color, x + 0.5, y + 0.5);
              addDirectIrradiance(
                emitters,
                this.#options.visibility,
                p,
                n,
                sample,
                color,
                l,
              );
              if (
                !(
                  Math.max(
                    Math.abs(color.x),
                    Math.abs(color.y),
                    Math.abs(color.z),
                  ) <= 65504
                )
              )
                throw new RangeError(
                  "Light map irradiance must be finite and fit binary16.",
                );
              const offset = (x + y * size) * 4;
              next[offset] += color.x;
              next[offset + 1] += color.y;
              next[offset + 2] += color.z;
              next[offset + 3]++;
            }
        }
      }
      this.#resolve(next);
      this.#sum.set(next);
      this.#samples += count;
    } finally {
      this.#updating = false;
    }
  }
  #resolve(sum: Float32Array) {
    const size = this.size,
      words = new Uint16Array(this.texture.data!.buffer);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        let r = sum[i],
          g = sum[i + 1],
          b = sum[i + 2],
          weight = sum[i + 3];
        if (weight === 0) {
          for (let dy = -2; dy <= 2; dy++)
            for (let dx = -2; dx <= 2; dx++) {
              const px = Math.min(size - 1, Math.max(0, x + dx)),
                py = Math.min(size - 1, Math.max(0, y + dy)),
                j = (py * size + px) * 4;
              const w = sum[j + 3];
              if (!w) continue;
              r += sum[j] / w;
              g += sum[j + 1] / w;
              b += sum[j + 2] / w;
              weight++;
            }
        }
        const scale = 1 / Math.max(1, weight);
        words[i] = encodeFloat16(r * scale);
        words[i + 1] = encodeFloat16(g * scale);
        words[i + 2] = encodeFloat16(b * scale);
        words[i + 3] = 0x3c00;
      }
    this.texture.markDirty();
  }
  /** Releases the atlas and the references to borrowed meshes. */
  dispose(): void {
    if (this.#updating)
      throw new Error("Cannot dispose an active light mapper.");
    this.#objects.length = 0;
    this.#sum = new Float32Array(0);
    this.texture.dispose();
  }
}
