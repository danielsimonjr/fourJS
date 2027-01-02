import { decodeGltfGaussianSplats } from "@fourjs/assets";
import { Group, type Object3D } from "../../object3d.js";
import { GaussianSplat } from "../objects/GaussianSplat.js";
import {
  createGaussianSplatGeometry,
  sh0ToLinear,
  writeColorBytes,
} from "../utils/GaussianSplatUtils.js";

const EXTENSION = "KHR_gaussian_splatting";

/** Accessor returned by a glTF parser. Normalized integers read as floats. */
export interface GLTFSplatAccessorLike {
  readonly count: number;
  readonly itemSize: number;
  getComponent(index: number, component: number): number;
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
  ): Promise<GLTFSplatAccessorLike>;
}

interface SplatExtensionDef {
  readonly kernel?: string;
  readonly colorSpace?: string;
  readonly projection?: string;
  readonly sortingMethod?: string;
}

function fail(message: string): never {
  throw new Error(`GLTFGaussianSplatLoaderExtension: ${message}`);
}

function isSplat(primitive: GLTFSplatPrimitiveDef): boolean {
  return primitive.extensions?.[EXTENSION] !== undefined;
}

/** Validates the extension object and returns the color space that it names. */
function readColorSpace(
  primitive: GLTFSplatPrimitiveDef,
): "lin_rec709_display" | "srgb_rec709_display" {
  const def = primitive.extensions?.[EXTENSION] as SplatExtensionDef;
  if (primitive.mode !== 0)
    fail("Gaussian splat primitives must use POINTS mode.");
  if (def.kernel !== "ellipse") fail("Unsupported kernel.");
  if ((def.projection ?? "perspective") !== "perspective")
    fail("Unsupported projection.");
  if ((def.sortingMethod ?? "cameraDistance") !== "cameraDistance")
    fail("Unsupported sortingMethod.");
  const { colorSpace } = def;
  if (
    colorSpace !== "lin_rec709_display" &&
    colorSpace !== "srgb_rec709_display"
  )
    fail("colorSpace must be lin_rec709_display or srgb_rec709_display.");
  return colorSpace;
}

/** The highest spherical harmonics degree that the attribute names contain. */
function harmonicsDegree(primitive: GLTFSplatPrimitiveDef): number {
  let degree = 0;
  for (const name of Object.keys(primitive.attributes)) {
    const match = /^KHR_gaussian_splatting:SH_DEGREE_([1-3])_COEF_/.exec(name);
    if (match) degree = Math.max(degree, Number(match[1]));
  }
  return degree;
}

/**
 * `GLTFLoader` plugin implementing `KHR_gaussian_splatting` over
 * {@link GaussianSplat}. It reads the attributes that the extension defines and
 * rejects an incomplete primitive. It does not decode SPZ-compressed splats.
 */
export class GLTFGaussianSplatLoaderExtension {
  readonly name = EXTENSION;
  readonly parser: GLTFSplatParserLike;

  constructor(parser: GLTFSplatParserLike) {
    this.parser = parser;
  }

  /** Supplies the native loader with a bounded decoder for this primitive. */
  decodePrimitive(...args: Parameters<typeof decodeGltfGaussianSplats>) {
    return decodeGltfGaussianSplats(...args);
  }

  /**
   * Decodes a glTF mesh whose primitives all use `KHR_gaussian_splatting`.
   * Returns one splat object, or a group when the mesh has several primitives.
   * Returns `null` for a mesh without splats.
   */
  async loadMesh(meshIndex: number): Promise<Object3D | null> {
    const mesh = this.parser.json.meshes?.[meshIndex];
    const primitives = mesh?.primitives ?? [];
    if (!primitives.some(isSplat)) return null;
    if (!primitives.every(isSplat))
      fail("A mesh cannot mix Gaussian splat and other primitives.");
    const name = mesh?.name || `mesh_${String(meshIndex)}`;
    const splats: GaussianSplat[] = [];
    try {
      for (const primitive of primitives) {
        const splat = await this.#loadPrimitive(primitive);
        splat.name = name;
        splats.push(splat);
      }
      if (splats.length === 1) return splats[0];
      const group = new Group();
      group.name = name;
      group.add(...splats);
      return group;
    } catch (error) {
      for (const splat of splats) {
        splat.removeFromParent();
        splat.native.dispose();
        splat.geometry.dispose();
      }
      throw error;
    }
  }

  async #loadPrimitive(
    primitive: GLTFSplatPrimitiveDef,
  ): Promise<GaussianSplat> {
    const colorSpace = readColorSpace(primitive);
    let count = -1;
    /** Reads one required attribute as a flat float array. */
    const read = async (
      semantic: string,
      itemSize: number,
    ): Promise<Float32Array> => {
      const index = primitive.attributes[semantic];
      if (index === undefined) fail(`${semantic} is required.`);
      const accessor = await this.parser.getDependency("accessor", index);
      if (count < 0) count = accessor.count;
      if (accessor.count !== count || accessor.itemSize !== itemSize)
        fail(`${semantic} does not match POSITION or has the wrong type.`);
      const values = new Float32Array(count * itemSize);
      for (let i = 0; i < values.length; i++)
        values[i] = accessor.getComponent(
          Math.floor(i / itemSize),
          i % itemSize,
        );
      return values;
    };

    const positions = await read("POSITION", 3);
    const scales = await read(`${EXTENSION}:SCALE`, 3);
    const rotations = await read(`${EXTENSION}:ROTATION`, 4);
    const opacity = await read(`${EXTENSION}:OPACITY`, 1);
    const degree = harmonicsDegree(primitive);
    const terms = (degree + 1) ** 2;
    const harmonics = new Float32Array(count * terms * 3);
    for (let l = 0; l <= degree; l++)
      for (let k = 0; k <= 2 * l; k++) {
        const semantic = `${EXTENSION}:SH_DEGREE_${String(l)}_COEF_${String(k)}`;
        const values = await read(semantic, 3);
        const term = l * l + k;
        for (let i = 0; i < count; i++)
          harmonics.set(
            values.subarray(i * 3, i * 3 + 3),
            (i * terms + term) * 3,
          );
      }

    const colors = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) {
      const base = i * terms * 3;
      writeColorBytes(
        colors,
        i,
        sh0ToLinear(harmonics[base]),
        sh0ToLinear(harmonics[base + 1]),
        sh0ToLinear(harmonics[base + 2]),
        opacity[i],
      );
    }
    const splat = new GaussianSplat(
      createGaussianSplatGeometry({
        positions,
        scales,
        rotations,
        colors,
        colorSpace,
        sphericalHarmonics: harmonics,
        sphericalHarmonicsDegree: degree,
      }),
    );
    splat.userData.gltfExtensions = {
      [EXTENSION]: {
        ...(primitive.extensions?.[EXTENSION] as SplatExtensionDef),
      },
    };
    return splat;
  }
}
