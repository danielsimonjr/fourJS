import { GaussianSplatMesh, type GaussianRasterSource } from "@fourjs/render";
import { Object3D } from "../../object3d.js";

/** Accessor-like numeric buffer returned by a glTF parser dependency lookup. */
export interface GLTFAccessorBufferLike {
  readonly array: ArrayLike<number>;
  readonly count: number;
}

/** glTF primitive definition inspected for `KHR_gaussian_splatting`. */
export interface GLTFSplatPrimitiveDef {
  readonly mode?: number;
  readonly attributes: Readonly<Record<string, number | undefined>>;
  readonly extensions?: Readonly<Record<string, unknown>>;
}

/** Minimal glTF parser interface accepted by {@link GLTFGaussianSplatLoaderExtension}. */
export interface GLTFSplatParserLike {
  readonly json: {
    readonly meshes?: readonly {
      readonly name?: string;
      readonly primitives?: readonly GLTFSplatPrimitiveDef[];
    }[];
  };
  getDependency(
    type: "accessor",
    index: number,
  ): Promise<GLTFAccessorBufferLike>;
}

function buildCovariance(
  qx: number,
  qy: number,
  qz: number,
  qw: number,
  sx: number,
  sy: number,
  sz: number,
  out: Float32Array,
  offset: number,
): void {
  const x2 = qx + qx;
  const y2 = qy + qy;
  const z2 = qz + qz;
  const xx = qx * x2;
  const xy = qx * y2;
  const xz = qx * z2;
  const yy = qy * y2;
  const yz = qy * z2;
  const zz = qz * z2;
  const wx = qw * x2;
  const wy = qw * y2;
  const wz = qw * z2;

  const r00 = (1 - (yy + zz)) * sx;
  const r01 = (xy - wz) * sy;
  const r02 = (xz + wy) * sz;
  const r10 = (xy + wz) * sx;
  const r11 = (1 - (xx + zz)) * sy;
  const r12 = (yz - wx) * sz;
  const r20 = (xz - wy) * sx;
  const r21 = (yz + wx) * sy;
  const r22 = (1 - (xx + yy)) * sz;

  out[offset] = r00 * r00 + r01 * r01 + r02 * r02;
  out[offset + 1] = r00 * r10 + r01 * r11 + r02 * r12;
  out[offset + 2] = r00 * r20 + r01 * r21 + r02 * r22;
  out[offset + 3] = r10 * r10 + r11 * r11 + r12 * r12;
  out[offset + 4] = r10 * r20 + r11 * r21 + r12 * r22;
  out[offset + 5] = r20 * r20 + r21 * r21 + r22 * r22;
}

/**
 * `GLTFLoader` plugin implementing `KHR_gaussian_splatting` over native
 * `@fourjs/render` {@link GaussianSplatMesh}.
 */
export class GLTFGaussianSplatLoaderExtension {
  readonly name = "KHR_gaussian_splatting";
  readonly parser: GLTFSplatParserLike;

  constructor(parser: GLTFSplatParserLike) {
    this.parser = parser;
  }

  /** Decodes a glTF mesh containing a `KHR_gaussian_splatting` primitive, or returns `null`. */
  async loadMesh(meshIndex: number): Promise<Object3D | null> {
    const meshDef = this.parser.json.meshes?.[meshIndex];
    const primitive = meshDef?.primitives?.find(
      (p) =>
        Boolean(p.extensions?.KHR_gaussian_splatting) ||
        Boolean(p.extensions?.KHR_spz_gaussian_splats_compression),
    );
    if (!primitive) return null;

    const posIndex = primitive.attributes.POSITION;
    if (posIndex === undefined) return null;
    const posAcc = await this.parser.getDependency("accessor", posIndex);
    const count = posAcc.count;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i++) positions[i] = posAcc.array[i] ?? 0;

    const rotAcc =
      primitive.attributes.ROTATION !== undefined
        ? await this.parser.getDependency(
            "accessor",
            primitive.attributes.ROTATION,
          )
        : null;
    const scaleAcc =
      primitive.attributes.SCALE !== undefined
        ? await this.parser.getDependency(
            "accessor",
            primitive.attributes.SCALE,
          )
        : null;
    const colorAcc =
      primitive.attributes.COLOR_0 !== undefined
        ? await this.parser.getDependency(
            "accessor",
            primitive.attributes.COLOR_0,
          )
        : null;
    const opacityAcc =
      primitive.attributes.OPACITY !== undefined
        ? await this.parser.getDependency(
            "accessor",
            primitive.attributes.OPACITY,
          )
        : null;

    const covariances = new Float32Array(count * 6);
    const colors = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      const qx = rotAcc ? (rotAcc.array[i * 4] ?? 0) : 0;
      const qy = rotAcc ? (rotAcc.array[i * 4 + 1] ?? 0) : 0;
      const qz = rotAcc ? (rotAcc.array[i * 4 + 2] ?? 0) : 0;
      const qw = rotAcc ? (rotAcc.array[i * 4 + 3] ?? 1) : 1;
      const sx = scaleAcc ? (scaleAcc.array[i * 3] ?? 0.05) : 0.05;
      const sy = scaleAcc ? (scaleAcc.array[i * 3 + 1] ?? 0.05) : 0.05;
      const sz = scaleAcc ? (scaleAcc.array[i * 3 + 2] ?? 0.05) : 0.05;
      buildCovariance(qx, qy, qz, qw, sx, sy, sz, covariances, i * 6);

      const r = colorAcc ? (colorAcc.array[i * 4] ?? 1) : 1;
      const g = colorAcc ? (colorAcc.array[i * 4 + 1] ?? 1) : 1;
      const b = colorAcc ? (colorAcc.array[i * 4 + 2] ?? 1) : 1;
      const a = opacityAcc
        ? (opacityAcc.array[i] ?? 1)
        : colorAcc
          ? (colorAcc.array[i * 4 + 3] ?? 1)
          : 1;
      colors[i * 4] = Math.max(0, Math.min(255, Math.round(r * 255)));
      colors[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      colors[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      colors[i * 4 + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }

    const source: GaussianRasterSource = {
      sortingMethod: "cameraDistance",
      positions,
      covariances,
      colors,
      colorSpace: "srgb_rec709_display",
    };
    const nativeMesh = new GaussianSplatMesh(source);
    const holder = new Object3D();
    holder.name = meshDef?.name ?? "GaussianSplat";
    holder.native.add(nativeMesh);
    holder.userData.gaussianSplatCount = count;
    holder.userData.gaussianSplatCloud = nativeMesh;
    return holder;
  }
}
