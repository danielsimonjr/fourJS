import { readBoundedBytes } from "./bounded-body.js";
import { isAbsoluteUri, resolveAssetUri as resolveUri } from "./asset-uri.js";
/**
 * The §78 glTF 2.0 loader — the **parse tier** (A-19's last half, 2026-08-29).
 *
 * ```ts
 * const gltfLoader = createGltfLoader({
 *   fetch,                          // the manager's own transport, for .bin
 *   decodeTexture: decodePng,       // the createTextureLoader seam, reused
 * });
 * const asset = await assets.load("/models/robot.glb", gltfLoader);
 * // …assembly into live nodes is `four`'s `instantiateGltf(asset)` (§3.1).
 * ```
 *
 * ## The tier, stated against §78's full promise
 *
 * §78 asks for geometry, materials, textures, skins, morph targets,
 * animations, cameras, lights extensions, compression extensions, and user
 * metadata. This module ships **glTF 2.0 core** at the tier the engine can
 * honestly carry today:
 *
 * - **Containers**: `.gltf` JSON and the GLB binary container; buffers from
 *   the GLB `BIN` chunk, base64 `data:` URIs, and external URIs through an
 *   {@link FetchLike} — the injected one, or `globalThis.fetch` when none is
 *   passed, the same default {@link AssetManager} makes (WP-11.2). A runtime
 *   with no transport at all still refuses loudly: presence is still the
 *   capability, the loader just looks for one before giving up.
 * - **Geometry**: every attribute the engine's geometry layer has — positions,
 *   normals, tangents, uvs, colors, joints, weights, and up to four morph targets (`targets[0]`
 *   stores absolute `positions1`, `normals1`, and `tangents1`, further
 *   targets as absolute `extraMorphTargets`) — plus
 *   indices, `points`, `lines`, and `triangles` modes, interleaved, strided and sparse accessors.
 * - **Materials**: §59's metallic-roughness tier — base colour factor and
 *   texture, metallic/roughness factors, packed `metallicRoughnessTexture`
 *   (linear), emissive factor, `OPAQUE`/`BLEND`. Packed MR and emissive
 *   textures are decoded and assigned; remaining unstaged slots
 *   (`normalTexture`, `occlusionTexture`) decode as linear data and carry
 *   their normal scale / occlusion strength through instantiation.
 *   WebGL samples the packed map (unit 2) and the emissive map (unit 3);
 *   WebGPU samples the packed map and still shades emissive from the factor
 *   alone (four-group budget when albedo and MR occupy groups 2 and 3).
 * - **Textures**: decoded through {@link createTextureLoader}'s injected
 *   seam with its §96 decompression bounds, tagged `srgb` for colour maps
 *   and `linear` for the packed metallic-roughness map, rows flipped to
 *   §7a's bottom-first order; uvs are converted (`v → 1 − v`) in the same
 *   pass, so a loaded model samples exactly what its author painted.
 * - **Skins**: joints, inverse bind matrices (glTF's +Y-bone authoring
 *   convention is absorbed by the inverse binds — RFC 0003 — so no axis
 *   conversion happens anywhere). The §62 48-joint ceiling is **not**
 *   re-declared here: `Mesh.skeleton`'s landed refusal fires at instantiation,
 *   where the constant lives.
 * - **Animations**: `translation`/`rotation`/`scale` channels with `LINEAR`
 *   and `STEP` samplers, parsed into per-channel keyframe arrays that
 *   `instantiateGltf` binds through RFC 0003's indexed-array forms
 *   (`nodes.<i>.transform.<channel>`), and `weights` channels (SCALAR output,
 *   N = values / times per key, bound at `morphWeights.<node>.<k>`).
 * - **Compression**: `KHR_draco_mesh_compression` primitives through
 *   {@link GltfLoaderOptions.dracoDecoder}; `KHR_texture_basisu` textures
 *   through {@link GltfLoaderOptions.basisTranscoder} into a compressed
 *   {@link GltfCompressedTexture} (`format` + `levels`), falling back to
 *   `textures[i].source` or an `ignoredTextures` record when absent.
 * - **Cameras**: orthographic and finite or infinite perspective projections.
 * - **Lights**: node attachments for the directional, point and spot lights in
 *   `KHR_lights_punctual`. Each instance inherits its glTF node transform.
 * - **User metadata**: `extras` on the document, scenes, nodes, meshes, and materials,
 *   detached via `cloneJsonValue`.
 *
 * **Refused, loudly and by name** (§85, §96 — retrying cannot fix a file):
 * any `extensionsRequired` entry other than `KHR_draco_mesh_compression`
 * (with `dracoDecoder`), `KHR_texture_basisu` (with `basisTranscoder`),
 * `EXT_texture_webp` and `EXT_texture_avif` (with their respective image decoders),
 * `KHR_texture_transform` (a shared selected coordinate set per primitive), `KHR_materials_ior`,
 * `KHR_materials_emissive_strength`, `KHR_materials_unlit`, and `KHR_lights_punctual`,
 * more than four morph targets (`primitive.targets.length`
 * or `meshes.weights`/`nodes.weights` outside 1..4, a target `TANGENT`
 * stream), texture slots using a UV set other than zero,
 * accessors without a buffer view (except sparse and Draco-backed ones), and non-base64
 * `data:` URIs.
 *
 * **Ignored with a record** (content whose absence cannot corrupt the
 * picture; each is pushed into {@link GltfAsset.ignored} and §85-warned
 * once): `extensionsUsed`-only extensions, unrecognized vertex
 * attributes such as unused texture-coordinate sets. Minification, magnification and both texture wrap axes are preserved.
 *
 * ## §96: a glTF file is exactly the untrusted input this section exists for
 *
 * Every byte offset is checked against the container it indexes before it is
 * read: GLB chunks against the declared and actual lengths, buffer views
 * against buffers, accessors against buffer views (stride included), indices
 * against vertex counts, joints against their skin's joint list, and every
 * cross-reference (node children, meshes, skins, materials, textures, images,
 * samplers, scenes, animation targets) against its array. Subresources —
 * external buffers, embedded base64, decoded images — are bounded by
 * {@link GltfLoaderOptions.maximumBytes} and the texture tier's §96
 * decompression bounds **before** allocation wherever a size is declared.
 * Every float that can reach a transform — node TRS and matrices, inverse
 * bind matrices, animation times and values, and every decoded vertex
 * attribute — is validated finite (§85: no NaN, no Infinity). The JSON body
 * goes through `parseUntrustedJson`'s depth and length guards before any
 * recursive consumer sees it.
 *
 * ## Determinism (§33)
 *
 * Parsing is a pure function of the input bytes: every walk follows the
 * file's own arrays by index, object-key scans follow JSON insertion order
 * (the document's own order), accessor reads are explicit little-endian
 * `DataView` arithmetic, and nothing consults a clock, a `Map` iteration, or
 * the platform's endianness. Same bytes, same asset — byte-identical typed
 * arrays included.
 *
 * ## Why this package cannot assemble a scene (§3.1)
 *
 * `@fourjs/assets` depends on `core` alone (the frozen matrix), so a `Mesh`, a
 * `Skeleton`, a `StandardMaterial`, and an `AnimationClip` are all names it
 * must not know. The parse tier therefore produces **plain validated data**
 * — typed arrays and records — and the umbrella package, which sees
 * everything, owns `instantiateGltf` (the `TextureAsset`/`TextureSource`
 * precedent, one level up: data below the seam, assembly above it).
 */

import {
  isMeshoptExtension,
  meshoptViews,
  type GltfMeshoptDecoder,
} from "./gltf-meshopt.js";
import type { GaussianSplatAsset } from "./gaussian-splat.js";
import type {
  DracoAttributeIds,
  DracoDecoder,
  DracoStreams,
} from "./bounded-draco.js";
import { assertImageDecoderMemory } from "./image-memory.js";
import { probeWebp, probeAvif } from "./image-probe.js";
import { parseKtx2 } from "./ktx2.js";

import {
  FourError,
  expandDrawIndices,
  cloneJsonValue,
  devWarnOnce,
  isFourError,
  parseUntrustedJson,
  type Disposable,
  type JsonValue,
} from "@fourjs/core";

import {
  DEFAULT_MAXIMUM_BYTES,
  resolveGlobalFetch,
  type AssetLoadContext,
  type AssetLoader,
  type FetchLike,
  type FetchResponse,
} from "./asset-manager.js";
import {
  resolveGlobalTextDecoder,
  type TextDecodeLike,
} from "./content-hash.js";
import type { BasisTextureSource, BasisTranscoder } from "./bounded-basis.js";
import {
  createTextureDecoder,
  DEFAULT_MAXIMUM_DECODED_BYTES,
  type TexelDecodeLike,
  type TexelProbeLike,
  type TextureAsset,
  type TextureFilterMode,
  type TextureMinFilterMode,
  type TextureWrapMode,
} from "./texture.js";

const INSTANCING_EXTENSION = "EXT_mesh_gpu_instancing";
const QUANTIZATION_EXTENSION = "KHR_mesh_quantization";
const UV_TRANSFORM_EXTENSION = "KHR_texture_transform";
const VARIANTS = "KHR_materials_variants";
const LIGHTS_EXTENSION = "KHR_lights_punctual";
const BUMP_EXTENSION = "EXT_materials_bump";
const DIFFUSE_TRANSMISSION_EXTENSION = "KHR_materials_diffuse_transmission";
const ANISOTROPY_EXTENSION = "KHR_materials_anisotropy";
const IRIDESCENCE_EXTENSION = "KHR_materials_iridescence";
const SHEEN_EXTENSION = "KHR_materials_sheen";
const SPECULAR_EXTENSION = "KHR_materials_specular";
const UNLIT_EXTENSION = "KHR_materials_unlit";
const DIFFUSE_ROUGHNESS_EXTENSION = "KHR_materials_diffuse_roughness";
const DISPERSION_EXTENSION = "KHR_materials_dispersion";
const VOLUME_EXTENSION = "KHR_materials_volume";
const TRANSMISSION_EXTENSION = "KHR_materials_transmission";
const CLEARCOAT_EXTENSION = "KHR_materials_clearcoat";
const IOR_EXTENSION = "KHR_materials_ior";
const EMISSION_EXTENSION = "KHR_materials_emissive_strength";
const WEBP_EXTENSION = "EXT_texture_webp";
const AVIF_EXTENSION = "EXT_texture_avif";
const BASISU_EXTENSION = "KHR_texture_basisu";

/**
 * A compressed (or transcoded) texture produced by a
 * {@link GltfLoaderOptions.basisTranscoder}: structurally a `@fourjs/render`
 * `TextureSource` (`format` + `levels`, or the RGBA8 fallback `data`), with
 * the glTF sampler's filter/wrap folded in. It is plain data (no `dispose`).
 */
export type GltfCompressedTexture = BasisTextureSource & {
  readonly filter?: TextureFilterMode;
  readonly minFilter?: TextureMinFilterMode;
  readonly wrap?: TextureWrapMode;
  /** Optional S-axis addressing override. */
  readonly wrapS?: TextureWrapMode;
  /** Optional T-axis addressing override. */
  readonly wrapT?: TextureWrapMode;
  /** Optional R-axis addressing override. */
  readonly wrapR?: TextureWrapMode;
};

/** One decoded glTF texture: RGBA8 {@link TextureAsset} or a transcoded KTX2 source. */
export type GltfTexture = TextureAsset | GltfCompressedTexture;

/** GLB header magic — `"glTF"` read as a little-endian `u32`. */
const GLB_MAGIC = 0x46546c67;

/** GLB chunk type `"JSON"`. */
const CHUNK_JSON = 0x4e4f534a;

/** GLB chunk type `"BIN\0"`. */
const CHUNK_BIN = 0x004e4942;

/** glTF component types, by their GL enum values. */
const COMPONENT_BYTES: Readonly<Record<number, number>> = {
  5120: 1, // BYTE
  5121: 1, // UNSIGNED_BYTE
  5122: 2, // SHORT
  5123: 2, // UNSIGNED_SHORT
  5125: 4, // UNSIGNED_INT
  5126: 4, // FLOAT
};

/** Components per accessor element, by glTF `type`. */
const TYPE_COMPONENTS: Readonly<Record<string, number>> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT2: 4,
  MAT3: 9,
  MAT4: 16,
};

/**
 * How a primitive's vertices assemble — the three list modes the geometry layer
 * draws (§53). Strips, loops and fans are assembled as indexed native line or triangle lists.
 */
export type GltfPrimitiveMode = "triangles" | "lines" | "points";

/** An animation channel's target transform channel (§17). */
export type GltfChannelPath = "translation" | "rotation" | "scale" | "weights";

/** Local-space Gaussian splats and the authored display encoding of their reconstructed colors. */
export interface GltfGaussianSplats extends GaussianSplatAsset {
  readonly sortingMethod: "cameraDistance";
  readonly colorSpace: "srgb_rec709_display" | "lin_rec709_display";
  readonly sphericalHarmonicsDegree: number;
  /** Per-splat, increasing real SH order, RGB triplets including unquantized DC. */
  readonly sphericalHarmonics: Float32Array;
}
/** Hook for an optional Gaussian ellipse primitive decoder. */
type GltfGaussianDecoder = (
  context: ParseContext,
  record: Record<string, unknown>,
  positions: Float32Array,
  indices: Uint16Array | Uint32Array | undefined,
  attributeIndex: (key: string) => number | null,
  where: string,
) => GltfGaussianSplats | undefined;

/** A glTF application-defined vertex stream with its original component storage and semantic. */
export interface GltfCustomAttribute {
  readonly semantic: string;
  readonly array:
    Int8Array | Uint8Array | Int16Array | Uint16Array | Float32Array;
  readonly itemSize: 1 | 2 | 3 | 4;
  readonly normalized: boolean;
}

/** One primitive's decoded vertex streams, in the geometry layer's layout. */
export interface GltfPrimitiveRecord {
  readonly customAttributes?: readonly GltfCustomAttribute[];
  /** Decoded ellipse splats when the Gaussian decoder is enabled. */
  readonly gaussianSplats?: GltfGaussianSplats;
  /** Vertex positions, xyz triplets — finite (§85, §96). */
  readonly positions: Float32Array;
  /** Optional normals, xyz triplets, index-aligned with positions. */
  readonly normals?: Float32Array;
  /**
   * Optional texture coordinates, uv pairs, **already converted to §7a's
   * bottom-up `v`** (`v → 1 − v`), matching the row flip the texture tier
   * performs — see the module header.
   */
  readonly uvs?: Float32Array;
  /** Secondary UV stream for mixed bindings or an additional authored set. */
  readonly uvs1?: Float32Array;
  /** Tangent frame in the native bottom-origin UV convention. */
  readonly tangents?: Float32Array;
  /** Optional straight RGBA colors, 4 floats per vertex (VEC3 gains alpha 1). */
  readonly colors?: Float32Array;
  /** Optional joint indices, 4 per vertex, validated against the skin. */
  readonly joints?: Uint16Array;
  /** Optional joint weights, 4 per vertex, index-parallel with `joints`. */
  readonly weights?: Float32Array;
  /** Optional first morph-target positions (`POSITION` of `targets[0]`). */
  readonly positions1?: Float32Array;
  /** Optional first morph-target normals (`NORMAL` of `targets[0]`). */
  readonly normals1?: Float32Array;
  /** Absolute target tangent xyz; base handedness is retained. */
  readonly tangents1?: Float32Array;
  /**
   * Optional morph targets 2..4 (`targets[1..]`), as absolute streams in
   * `BufferGeometry.extraMorphTargets`' shape. Only present with 2+ targets.
   */
  readonly extraMorphTargets?: readonly {
    readonly positions: Float32Array;
    readonly normals?: Float32Array;
    readonly tangents?: Float32Array;
  }[];
  /** Optional indices, each validated `< vertexCount` (§96). */
  readonly indices?: Uint16Array | Uint32Array;
  /** Primitive assembly. */
  readonly mode: GltfPrimitiveMode;
  /** Original LINE_LOOP (2) or LINE_STRIP (3) order before expansion into segment pairs.
   * Missing indices mean sequential vertices. The existing validated accessor is retained by reference. */
  readonly authoredLine?: {
    readonly mode: 2 | 3;
    readonly indices?: Uint16Array | Uint32Array;
  };
  /** Index into {@link GltfAsset.materials}, or `null` for the default. */
  readonly material: number | null;
  /** Variant name to replacement material index, scoped to this primitive. */
  readonly materialVariants?: ReadonlyMap<string, number>;
}

/** One glTF mesh: a name and its primitives. */
export interface GltfMeshRecord {
  /** The mesh's authored name, or `""`. */
  readonly name: string;
  /** The mesh's primitives, in file order; never empty. */
  readonly primitives: readonly GltfPrimitiveRecord[];
  /**
   * The uniform `targets.length` (1..4) every primitive of this mesh carries;
   * absent when the mesh has no morph targets.
   */
  readonly morphTargetCount?: number;
  /** Morph weights (1..4) from `meshes[i].weights`, when authored. */
  readonly morphWeights?: Float32Array;
  /** §78 user metadata (`extras`), detached from the parsed document. */
  readonly extras?: JsonValue;
}

/** Authored KHR_texture_transform parameters in glTF's top-left UV convention. */
export interface GltfTextureTransform {
  /** UV translation applied after rotation. */
  readonly offset: readonly [number, number];
  /** Independent scales applied before rotation. */
  readonly scale: readonly [number, number];
  /** Counterclockwise angle in the authored UV coordinate system, in radians. */
  readonly rotation: number;
}

/** Texture information records that may carry independent UV transforms. */
export type GltfTextureSlot =
  | "baseColorTexture"
  | "metallicRoughnessTexture"
  | "emissiveTexture"
  | "normalTexture"
  | "occlusionTexture"
  | "specularTexture"
  | "diffuseRoughnessTexture"
  | "diffuseTransmissionTexture"
  | "diffuseTransmissionColorTexture"
  | "anisotropyTexture"
  | "iridescenceTexture"
  | "iridescenceThicknessTexture"
  | "sheenColorTexture"
  | "sheenRoughnessTexture"
  | "specularColorTexture"
  | "thicknessTexture"
  | "transmissionTexture"
  | "clearcoatTexture"
  | "clearcoatRoughnessTexture"
  | "clearcoatNormalTexture";

/**
 * One glTF material at §59's metallic-roughness tier.
 *
 * Factors carry **glTF's own defaults** (`metalness` and `roughness` default
 * to `1`, unlike `StandardMaterial`'s constructor defaults) so the record
 * means what the file meant; instantiation passes every value explicitly.
 */
export interface GltfMaterialRecord {
  /** Bindings selecting the second native UV stream after primitive remapping. */
  readonly secondaryUvSlots?: readonly GltfTextureSlot[];
  /** Optional authored transforms, scoped to texture bindings rather than shared images. */
  readonly textureTransforms?: Readonly<
    Partial<Record<GltfTextureSlot, GltfTextureTransform>>
  >;

  /** The material's authored name, or `""`. */
  readonly name: string;
  /** Base colour factor, straight RGBA, finite. */
  readonly baseColor: readonly [number, number, number, number];
  /** Metallic factor; glTF's default is `1`. */
  readonly metalness: number;
  /** Authored dielectric index from KHR_materials_ior. Defaults to 1.5 when absent. */
  readonly ior?: number;
  /** Weight and linear tint from KHR_materials_specular. */
  readonly specularIntensity?: number;
  /** Directional microfacet stretch from KHR_materials_anisotropy. */
  readonly anisotropy?: number;
  /** Authored counterclockwise rotation in the glTF tangent frame, in radians. */
  readonly anisotropyRotation?: number;
  /** Linear RG tangent direction and blue strength texture index. */
  /** Diffuse BTDF weight, transmitted linear tint and their independent glTF texture slots. */
  readonly diffuseRoughness?: number;
  readonly diffuseRoughnessTexture?: number | null;
  readonly diffuseTransmission?: number;
  readonly diffuseTransmissionColor?: readonly [number, number, number];
  readonly diffuseTransmissionTexture?: number | null;
  readonly diffuseTransmissionColorTexture?: number | null;
  readonly anisotropyTexture?: number | null;
  /** Thin-film interference strength in [0, 1]. Zero disables the film. */
  readonly iridescence?: number;
  /** Refractive index of the thin film, at least one. */
  readonly iridescenceIOR?: number;
  /** Minimum and maximum film thickness in nanometres. */
  readonly iridescenceThicknessRange?: readonly [number, number];
  /** Linear red-channel strength texture. */
  readonly iridescenceTexture?: number | null;
  /** Linear green-channel thickness texture. */
  readonly iridescenceThicknessTexture?: number | null;
  readonly sheenColor?: readonly [number, number, number];
  readonly sheenRoughness?: number;
  readonly sheenColorTexture?: number | null;
  readonly sheenRoughnessTexture?: number | null;
  readonly specularColor?: readonly [number, number, number];
  /** Dielectric reflection weight uses alpha, and its color texture uses sRGB components. */
  readonly specularTexture?: number | null;
  /** Fraction of dielectric light transmitted and its linear red-channel texture. */
  readonly thickness?: number;
  readonly attenuationDistance?: number;
  readonly attenuationColor?: readonly [number, number, number];
  readonly thicknessTexture?: number | null;
  /** Nonnegative KHR_materials_dispersion coefficient. */
  readonly dispersion?: number;
  readonly transmission?: number;
  readonly transmissionTexture?: number | null;
  readonly clearcoatTexture?: number | null;
  readonly clearcoatRoughnessTexture?: number | null;
  readonly clearcoatNormalTexture?: number | null;
  readonly clearcoatNormalScale?: number;
  readonly specularColorTexture?: number | null;
  /** Dielectric clearcoat layer and its perceptual roughness. */
  readonly clearcoat?: number;
  readonly clearcoatRoughness?: number;
  /** Roughness factor; glTF's default is `1`. */
  readonly roughness: number;
  /** Emissive factor, RGB, finite. */
  readonly emissive: readonly [number, number, number];
  /** Index into {@link GltfAsset.textures}, or `null` for no base map. */
  readonly baseColorTexture: number | null;
  /** Packed metallic-roughness map index, or `null`. Decoded linear. */
  readonly metallicRoughnessTexture: number | null;
  /** Emissive map index, or `null`. Decoded sRGB. */
  readonly emissiveTexture: number | null;
  /** Linear normal map index. */
  readonly normalTexture: number | null;
  readonly normalScale: number;
  /** The active surface texture is a scalar height field. */
  readonly heightMapped?: boolean;
  /** Linear ambient occlusion map index. */
  readonly occlusionTexture: number | null;
  readonly occlusionStrength: number;
  /** Minimum surviving alpha for a MASK material; absent for OPAQUE and BLEND. */
  readonly alphaCutoff?: number;
  /** Surface uses only base RGBA and coverage (KHR_materials_unlit). */
  readonly unlit?: boolean;
  /** Whether `alphaMode` was `"BLEND"`. */
  readonly transparent: boolean;
  /**
   * Whether the file declared the material double-sided. Recorded only: the
   * WebGL tier draws with face culling disabled, so single-sided intent is a
   * documented divergence, not a switch.
   */
  readonly doubleSided: boolean;
  /**
   * Texture slots the file carries but this tier cannot sample
   * for future extensions. All five core metallic-roughness texture slots
   * are decoded; rendering support remains backend-dependent.
   */
  readonly ignoredTextures: readonly string[];
  /** §78 user metadata (`extras`). */
  readonly extras?: JsonValue;
}

/** A validated camera definition. Magnifications are half extents and angles are radians. */
export type GltfCameraRecord =
  | {
      readonly type: "perspective";
      readonly name: string;
      readonly yfov: number;
      readonly aspectRatio?: number;
      readonly znear: number;
      readonly zfar?: number;
    }
  | {
      readonly type: "orthographic";
      readonly name: string;
      readonly xmag: number;
      readonly ymag: number;
      readonly znear: number;
      readonly zfar: number;
    };
/** A KHR_lights_punctual definition. Each node reference creates a separate light. */
export interface GltfLightRecord {
  readonly type: "directional" | "point" | "spot";
  readonly name: string;
  readonly color: readonly [number, number, number];
  readonly intensity: number;
  /** Distance cutoff in metres; zero denotes unbounded range. */
  readonly range: number;
  readonly innerConeAngle: number;
  readonly outerConeAngle: number;
}

/** One glTF node — the transform either as TRS or as a raw matrix. */
export interface GltfNodeRecord {
  /** Opaque optional node extensions, excluding extensions modeled natively. */
  readonly customExtensions?: JsonValue;
  /** Per-instance attributes in accessor order, local to this node. */
  readonly instances?: {
    readonly count: number;
    readonly attributes: ReadonlyMap<string, Float32Array | Uint32Array>;
  };
  /** The node's authored name, or `""`. */
  readonly name: string;
  /** Child node indices, in file order; each child has exactly one parent. */
  readonly children: readonly number[];
  /** Translation, finite; `[0, 0, 0]` unless authored. */
  readonly translation: readonly [number, number, number];
  /** Rotation quaternion xyzw, finite; identity unless authored. */
  readonly rotation: readonly [number, number, number, number];
  /** Scale, finite; `[1, 1, 1]` unless authored. */
  readonly scale: readonly [number, number, number];
  /**
   * The node's column-major matrix, when the file used the matrix form —
   * mutually exclusive with authored TRS (refused otherwise). Decomposed at
   * instantiation, where `@fourjs/math` is visible.
   */
  readonly matrix: Float32Array | null;
  /** Index into {@link GltfAsset.meshes}, or `null`. */
  readonly mesh: number | null;
  /** Index into {@link GltfAsset.cameras} when the node instantiates a camera. */
  readonly camera?: number;
  /** Index of the punctual light attached to this node, when present. */
  readonly light?: number;
  /** Index into {@link GltfAsset.skins}, or `null`. */
  readonly skin: number | null;
  /** Morph weights (1..4) from `nodes[i].weights`, when authored. */
  readonly morphWeights?: Float32Array;
  /** §78 user metadata (`extras`). */
  readonly extras?: JsonValue;
}

/** One glTF scene: its root node indices. */
export interface GltfSceneRecord {
  /** Authored scene metadata, detached from the input document. */
  readonly extras?: JsonValue;
  /** Optional extensions with no native interpretation. */
  readonly customExtensions?: JsonValue;
  /** The scene's authored name, or `""`. */
  readonly name: string;
  /** Root node indices, in file order; each is validated parentless. */
  readonly nodes: readonly number[];
}

/** One glTF skin, as data — bones are assembled at instantiation. */
export interface GltfSkinRecord {
  /** The skin's authored name, or `""`. */
  readonly name: string;
  /** Joint node indices, in file order — the joint index is the position. */
  readonly joints: readonly number[];
  /**
   * One column-major inverse bind matrix per joint (16 floats each, finite),
   * or `null` for the identity default. glTF's bone-axis convention is
   * absorbed here (RFC 0003): no conversion is applied, none is needed.
   */
  readonly inverseBindMatrices: Float32Array | null;
}

/** Morph targets the GPU path supports (mirrors geometry's `MAX_MORPH_TARGETS`). */
const MAX_GLTF_MORPH_TARGETS = 4;

/** One animation channel: a keyframe run targeting one node's transform. */
export interface GltfChannelRecord {
  /** Target node index. */
  readonly node: number;
  /** Which transform channel the keyframes drive. */
  readonly path: GltfChannelPath;
  /** Sampler interpolation, in the engine's §17 spelling. */
  readonly interpolation: "linear" | "step" | "hermite";
  /** Keyframe times in seconds — finite, strictly increasing (§85). */
  readonly times: Float32Array;
  /**
   * Keyframe values, tightly packed — 3 floats per key for
   * `translation`/`scale`, 4 for `rotation`, N (the node's target count) for
   * `weights`. Hermite channels pack three consecutive groups of that width
   * per key: incoming derivative, value, outgoing derivative. Derivatives
   * are per second and all entries are finite (§96).
   */
  readonly values: Float32Array;
}

/** One glTF animation: a name and its channels. */
export interface GltfAnimationRecord {
  /** The animation's authored name, or `""`. */
  readonly name: string;
  /** The animation's channels, in file order; never empty. */
  readonly channels: readonly GltfChannelRecord[];
}

/** Construction options for {@link createGltfLoader}. */
export interface GltfLoaderOptions {
  /**
   * Keep TEXCOORD_0 and TEXCOORD_1 in their authored order when a material
   * samples only TEXCOORD_1. Use for editing or re-export. The document must
   * supply both consecutive attributes in this case. By default, the loader
   * promotes the sole sampled set to the primary stream.
   */
  readonly preserveUvSets?: boolean;
  /** Directory for external buffers and images. Defaults to the document's directory. */
  readonly resourcePath?: string;
  /** Upstream meshoptimizer decoder for KHR and EXT compressed buffer views. */
  readonly meshoptDecoder?: GltfMeshoptDecoder;
  /** Enable KHR_gaussian_splatting by passing decodeGltfGaussianSplats. */
  readonly gaussianSplats?: GltfGaussianDecoder;
  /**
   * Transport for **external** buffer and image URIs (`.bin` files, image
   * files), resolved against the asset's own URL — the same {@link FetchLike}
   * seam the `AssetManager` uses, and typically the very same function.
   *
   * **Presence is the capability**: without it, embedded content (GLB `BIN`
   * chunks, base64 `data:` URIs) loads exactly as with it, and a document
   * naming an external URI is refused loudly at the reference — a model with
   * a missing buffer is not a model with fewer vertices.
   */
  readonly fetch?: FetchLike<unknown>;
  /**
   * The image decoder for base-colour textures — {@link createTextureLoader}'s
   * own seam, injected for its reason (this package names no `Blob`, no
   * `ImageBitmap`, no canvas).
   *
   * **Presence is the capability, and the failure is a refusal**: a document
   * whose materials sample a base-colour texture cannot load without a
   * decoder — a silently untextured model is the wrong picture. Documents
   * that use no textures need none.
   */
  readonly decodeTexture?: TexelDecodeLike;
  /** WebP decoder enabling EXT_texture_webp, such as createBoundedWebpDecoder. */
  readonly decodeWebp?: TexelDecodeLike;
  /** AVIF decoder enabling EXT_texture_avif, such as createBoundedAvifDecoder. */
  readonly decodeAvif?: TexelDecodeLike;
  /** Optional header probe, forwarded to the texture tier (§96 pre-checks). */
  readonly probeTexture?: TexelProbeLike;
  /**
   * §96 size bound for each **subresource** this loader fetches or decodes
   * itself — an external buffer, a base64 payload. Defaults to
   * {@link DEFAULT_MAXIMUM_BYTES}. The glTF body itself is bounded by the
   * `AssetManager` that fetched it.
   */
  readonly maximumBytes?: number;
  /** Aggregate decoded bytes produced by sparse and implicit-zero accessor reads per document. Defaults to 64 MiB. */
  readonly maximumSparseBytes?: number;
  /**
   * Aggregate bytes of the typed arrays one document's accessor reads may
   * produce (§96). Every primitive, skin, instance set and animation channel
   * that names an accessor gets its own decoded copy, so a small file can ask
   * for many copies of one large accessor. Defaults to 16 times
   * `maximumBytes`; `Number.POSITIVE_INFINITY` disables the limit.
   */
  readonly maximumAccessorBytes?: number;
  /**
   * Aggregate decoded pixel bytes of one document's image textures (§96).
   * Every texture that names an image decodes it again, each up to
   * `maximumDecodedBytes`. Defaults to 32 times that per-image bound;
   * `Number.POSITIVE_INFINITY` disables the limit.
   */
  readonly maximumTextureBytes?: number;

  /**
   * Whether a document may name an **absolute** or root-relative subresource
   * URI (`https://…`, `//host/…`, `/path`, any `scheme:`). Defaults to
   * `false`: a glTF is untrusted content (§96), and a document that can pick
   * the origin its `.bin` comes from can direct the injected transport
   * anywhere. Relative URIs resolve lexically against the asset's own URL and
   * cannot climb above its root. Set `true` for a trusted CDN layout.
   */
  readonly allowAbsoluteUris?: boolean;
  /** §96 decoded-texture bound, forwarded to {@link createTextureLoader}. */
  readonly maximumDecodedBytes?: number;
  /** §96 expansion-ratio bound, forwarded to {@link createTextureLoader}. */
  readonly maximumExpansionRatio?: number;
  /** Require a bounded image decoder; forwarded to the texture tier (§96). */
  readonly maximumWorkingBytes?: number;
  /**
   * Draco mesh decoder for `KHR_draco_mesh_compression` primitives — the
   * product of {@link createBoundedDracoDecoder}. **Presence is the
   * capability**: without it a document listing the extension in
   * `extensionsRequired` is refused; an optional (used-only) extension falls
   * back to the primitive's uncompressed accessors when they exist.
   */
  readonly dracoDecoder?: DracoDecoder;
  /**
   * Basis Universal transcoder for `KHR_texture_basisu` textures — the product
   * of {@link createBoundedBasisTranscoder}. **Presence is the capability**: a
   * texture whose `extensions.KHR_texture_basisu.source` names a KTX2 image is
   * transcoded into a compressed {@link GltfCompressedTexture} (`format` +
   * `levels`) instead of going through `decodeTexture`. Without it the
   * texture's plain `source` (the extension's fallback) is used when present,
   * else the slot is dropped and recorded in the material's
   * `ignoredTextures`; a document listing the extension in
   * `extensionsRequired` is refused. The transcoder enforces the §96 budgets.
   */
  readonly basisTranscoder?: BasisTranscoder;
  /**
   * Orientation policy for transcoded `KHR_texture_basisu` images. The loader
   * flips every `TEXCOORD_0` (`v -> 1 - v`) because the image tier flips
   * rows; transcoded block data cannot be flipped in-block (BC7/ETC2/ASTC), so
   * a KTX2 is routed only when its `KTXorientation` is `"ru"` (rows
   * bottom-up; toktx `--lower_left_maps_to_s0t0` writes it). Any other
   * orientation (a missing key counts as `"rd"`) falls back to
   * `textures[i].source` or is recorded in `ignoredTextures`. Set `"trust"` only
   * when the application has pre-flipped its KTX2 rows: the check is skipped.
   */
  readonly basisOrientation?: "trust";
  /**
   * Compressed formats the device supports, forwarded to
   * {@link GltfLoaderOptions.basisTranscoder}. Empty or absent selects the
   * uncompressed `"rgba8unorm"` fallback.
   */
  readonly supportedFormats?: readonly string[];
  /**
   * UTF-8 decoder for `.gltf` bodies and GLB JSON chunks. Defaults to
   * `globalThis.TextDecoder`; refused loudly when neither exists.
   */
  readonly decodeText?: TextDecodeLike;
  /** Diagnostics label used in error `context.loader`. Defaults to `"gltf"`. */
  readonly name?: string;
}

/**
 * A parsed, validated glTF document — plain data plus decoded textures, with
 * an explicit lifetime (§83).
 *
 * Everything in it is a pure function of the input bytes (§33). Assembly
 * into scene nodes is `four`'s `instantiateGltf`; an assets-only consumer may
 * read the records directly.
 */
export class GltfAsset implements Disposable {
  /** The URL the asset was loaded from — diagnostics and warning keys. */
  readonly url: string;

  /** The meshes, in file order. */
  readonly meshes: readonly GltfMeshRecord[];

  /** Punctual light definitions, in file order. */
  readonly lights: readonly GltfLightRecord[];

  /** The materials, in file order. */
  readonly materials: readonly GltfMaterialRecord[];
  /** KHR_materials_variants names in document order. */
  readonly materialVariants: readonly string[];

  /**
   * Decoded base-colour textures, index-aligned with the file's `textures`
   * array; `null` for entries no supported material slot references (they are
   * validated, never decoded).
   */
  readonly textures: readonly (GltfTexture | null)[];

  /** The camera definitions, in file order. */
  readonly cameras: readonly GltfCameraRecord[];

  /** The nodes, in file order — the index is the animation-binding ABI. */
  readonly nodes: readonly GltfNodeRecord[];

  /** The scenes, in file order. */
  readonly scenes: readonly GltfSceneRecord[];

  /** Index of the file's default scene, or `null`. */
  readonly defaultScene: number | null;

  /** The skins, in file order. */
  readonly skins: readonly GltfSkinRecord[];

  /** The animations, in file order. */
  readonly animations: readonly GltfAnimationRecord[];

  /**
   * What the file carried that this tier deliberately does not: one entry per
   * ignored feature, in parse order (§85-warned once each at parse). Empty
   * for a file entirely inside the tier.
   */
  readonly ignored: readonly string[];

  /** §78 user metadata: the document's own `extras`, when present. */
  readonly extras?: JsonValue;

  #disposed = false;

  /** Built by the loader; applications never construct one. */
  constructor(fields: {
    url: string;
    lights?: readonly GltfLightRecord[];
    meshes: readonly GltfMeshRecord[];
    materials: readonly GltfMaterialRecord[];
    materialVariants?: readonly string[];
    textures: readonly (GltfTexture | null)[];
    cameras?: readonly GltfCameraRecord[];
    nodes: readonly GltfNodeRecord[];
    scenes: readonly GltfSceneRecord[];
    defaultScene: number | null;
    skins: readonly GltfSkinRecord[];
    animations: readonly GltfAnimationRecord[];
    ignored: readonly string[];
    extras?: JsonValue;
  }) {
    this.url = fields.url;
    this.lights = fields.lights ?? [];
    this.meshes = fields.meshes;
    this.materials = fields.materials;
    this.materialVariants = fields.materialVariants ?? [];
    this.textures = fields.textures;
    this.cameras = fields.cameras ?? [];
    this.nodes = fields.nodes;
    this.scenes = fields.scenes;
    this.defaultScene = fields.defaultScene;
    this.skins = fields.skins;
    this.animations = fields.animations;
    this.ignored = fields.ignored;
    if (fields.extras !== undefined) {
      this.extras = fields.extras;
    }
  }

  /** Whether {@link dispose} has run. */
  get isDisposed(): boolean {
    return this.#disposed;
  }

  /**
   * Disposes every decoded {@link TextureAsset} (§83). Idempotent. The plain
   * records stay readable — they are data, and dropping them would only turn
   * a use-after-dispose into a `TypeError` instead of a legible empty read.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const texture of this.textures) {
      if (texture !== null && "dispose" in texture) {
        texture.dispose();
      }
    }
  }
}

/** Reads one optional extension object, validating its container and payload. */
function punctualExtension(
  record: Record<string, unknown>,
  url: string,
  where: string,
): Record<string, unknown> | undefined {
  if (record["extensions"] === undefined) return undefined;
  const extensions = asObject(record["extensions"], url, where + ".extensions");
  const value = extensions[LIGHTS_EXTENSION];
  return value === undefined
    ? undefined
    : asObject(value, url, where + ".extensions." + LIGHTS_EXTENSION);
}

/** Decodes instanced node attributes while bounding the expanded scene. */
function nodeInstances(
  context: ParseContext,
  record: Record<string, unknown>,
  primitiveCount: number,
  where: string,
): GltfNodeRecord["instances"] {
  const extensions = record["extensions"];
  if (extensions === undefined) return undefined;
  const { url } = context;
  const extension = asObject(extensions, url, where)[INSTANCING_EXTENSION];
  if (extension === undefined) return undefined;
  where += ".extensions." + INSTANCING_EXTENSION;
  if (!primitiveCount) refuse(url, where, "Instancing requires a mesh.");
  const fields = asObject(
    asObject(extension, url, where)["attributes"],
    url,
    where + ".attributes",
  );
  const attributes = new Map<string, Float32Array | Uint32Array>();
  let count = 0;
  for (const [name, value] of Object.entries(fields)) {
    const path = where + ".attributes." + name;
    const index = requiredIndex(value, context.accessors.length, url, path);
    const accessor = context.accessors[index];
    if (attributes.size && accessor.count !== count)
      refuse(url, path, "Instance attribute counts differ.");
    count = accessor.count;
    const rotation = name === "ROTATION";
    const vector = name === "TRANSLATION" || name === "SCALE";
    if (!rotation && !vector && !name.startsWith("_"))
      refuse(url, path, "Unknown instance attribute.");
    const types = rotation
      ? ["VEC4"]
      : vector
        ? ["VEC3"]
        : name === "_COLOR_0"
          ? ["VEC3", "VEC4"]
          : ["SCALAR", "VEC2", "VEC3", "VEC4"];
    if (
      name.startsWith("_") &&
      name !== "_COLOR_0" &&
      accessor.componentType === 5125 &&
      types.includes(accessor.type)
    ) {
      const components = TYPE_COMPONENTS[accessor.type];
      const stride = components * 4;
      const visit = accessorElements(
        context,
        accessor,
        index,
        stride,
        stride,
        path,
      );
      const values = new Uint32Array(accessor.count * components);
      visit((element, reader, base) => {
        for (let c = 0; c < components; c++)
          values[element * components + c] = reader.getUint32(
            base + c * 4,
            true,
          );
      });
      attributes.set(name, values);
      continue;
    }
    attributes.set(
      name,
      readFloats(
        context,
        index,
        types,
        rotation ? "signed-normalized" : vector ? "none" : "quantized",
        path,
      ),
    );
  }
  if (!count) refuse(url, where, "Instancing requires a nonempty attribute.");
  const bytes = count * primitiveCount * 16 * Float32Array.BYTES_PER_ELEMENT;
  if (bytes > context.remainingAssemblyBytes)
    refuse(
      url,
      where,
      "Instance transforms exceed the document assembly byte budget.",
    );
  context.remainingAssemblyBytes -= bytes;
  return { count, attributes };
}

/** Reads the light definitions shared by node references. */
function punctualLights(
  document: Record<string, unknown>,
  url: string,
): GltfLightRecord[] {
  const extension = punctualExtension(document, url, "document");
  if (extension === undefined) return [];
  const path = "extensions." + LIGHTS_EXTENSION + ".lights";
  const records = asArray(extension["lights"], url, path);
  if (records.length === 0) refuse(url, path, "expected at least one light.");
  return records.map((value, i) => {
    const where = path + "[" + String(i) + "]";
    const record = asObject(value, url, where);
    const type = record["type"];
    if (type !== "directional" && type !== "point" && type !== "spot")
      refuse(url, where + ".type", "expected directional, point or spot.");
    const color = optionalTuple(record, "color", 3, [1, 1, 1], url, where);
    if (color.some((channel) => channel < 0 || channel > 1))
      refuse(url, where + ".color", "expected linear RGB in [0, 1].");
    const intensity = optionalNumber(record, "intensity", 1, url, where);
    if (intensity < 0)
      refuse(url, where + ".intensity", "expected nonnegative intensity.");
    const range = optionalNumber(record, "range", 0, url, where);
    if (record["range"] !== undefined && range <= 0)
      refuse(url, where + ".range", "expected positive range.");
    let innerConeAngle = 0;
    let outerConeAngle = Math.PI / 4;
    if (type === "spot" && record["spot"] !== undefined) {
      const spot = asObject(record["spot"], url, where + ".spot");
      innerConeAngle = optionalNumber(
        spot,
        "innerConeAngle",
        0,
        url,
        where + ".spot",
      );
      outerConeAngle = optionalNumber(
        spot,
        "outerConeAngle",
        Math.PI / 4,
        url,
        where + ".spot",
      );
      if (
        innerConeAngle < 0 ||
        outerConeAngle > Math.PI / 2 ||
        outerConeAngle <= innerConeAngle
      )
        refuse(
          url,
          where + ".spot",
          "expected 0 ≤ innerConeAngle < outerConeAngle ≤ π/2.",
        );
    }
    return {
      type,
      name: nameOf(record, url, where),
      color: [color[0], color[1], color[2]],
      intensity,
      range,
      innerConeAngle,
      outerConeAngle,
    };
  });
}

/** Throws this loader's §85-precise refusal (§96: never accept malformed data). */
export function refuse(
  url: string,
  where: string,
  message: string,
  context: Record<string, unknown> = {},
): never {
  throw new FourError(
    "ASSET_LOAD_FAILED",
    `Cannot load glTF "${url}": ${where}: ${message}`,
    { context: { url, where, ...context } },
  );
}

/** Narrows to a JSON object, refusing anything else. */
export function asObject(
  value: unknown,
  url: string,
  where: string,
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    refuse(url, where, "expected an object.");
  }
  return value as Record<string, unknown>;
}

/** `Array.isArray`, typed to `unknown[]` rather than `any[]`. */
const isUnknownArray = (value: unknown): value is readonly unknown[] =>
  Array.isArray(value);

/** Narrows to a JSON array, refusing anything else. */
function asArray(
  value: unknown,
  url: string,
  where: string,
): readonly unknown[] {
  if (!isUnknownArray(value)) {
    refuse(url, where, "expected an array.");
  }
  return value;
}

/** An optional top-level collection: absent means empty. */
function collection(
  document: Record<string, unknown>,
  key: string,
  url: string,
): readonly unknown[] {
  const value = document[key];
  return value === undefined ? [] : asArray(value, url, key);
}

/** Reads an optional string field, defaulting to `""`. */
function nameOf(
  record: Record<string, unknown>,
  url: string,
  where: string,
): string {
  const value = record["name"];
  if (value === undefined) {
    return "";
  }
  if (typeof value !== "string") {
    refuse(url, `${where}.name`, "expected a string.");
  }
  return value;
}

/** Reads a required non-negative integer index below `length`. */
function requiredIndex(
  value: unknown,
  length: number,
  url: string,
  where: string,
): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    refuse(url, where, "expected a non-negative integer index.", {
      found: value,
    });
  }
  if (value >= length) {
    refuse(
      url,
      where,
      `index ${String(value)} is out of range (the array has ${String(length)} entries; §96 bounds checking).`,
      { found: value, length },
    );
  }
  return value;
}

/** Reads an optional index field below `length`, or `null` when absent. */
function optionalIndex(
  record: Record<string, unknown>,
  key: string,
  length: number,
  url: string,
  where: string,
): number | null {
  const value = record[key];
  if (value === undefined) {
    return null;
  }
  return requiredIndex(value, length, url, `${where}.${key}`);
}

/** Reads an optional finite number, defaulting. */
function optionalNumber(
  record: Record<string, unknown>,
  key: string,
  fallback: number,
  url: string,
  where: string,
): number {
  const value = record[key];
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    refuse(url, `${where}.${key}`, "expected a finite number (§85).", {
      found: value,
    });
  }
  return value;
}

/** Reads one glTF camera, enforcing required parameters and their projection-specific ranges. */
function parseCamera(
  value: unknown,
  url: string,
  index: number,
): GltfCameraRecord {
  const where = `cameras[${index}]`;
  const record = asObject(value, url, where);
  const name = nameOf(record, url, where);
  const type = record["type"];
  if (type !== "orthographic" && type !== "perspective")
    refuse(url, `${where}.type`, "expected perspective or orthographic.");
  const location = `${where}.${type}`;
  const params = asObject(record[type], url, location);
  const read = (key: string): number => {
    if (params[key] === undefined)
      refuse(url, `${location}.${key}`, "missing camera parameter.");
    return optionalNumber(params, key, 0, url, location);
  };
  const znear = read("znear");
  const zfar =
    type === "perspective" && params["zfar"] === undefined
      ? undefined
      : read("zfar");
  if (znear < 0 || (type === "perspective" && znear === 0))
    refuse(
      url,
      `${location}.znear`,
      "near distance is outside the projection range.",
    );
  if (zfar !== undefined && zfar <= znear)
    refuse(url, `${location}.zfar`, "far distance must exceed near distance.");
  if (type === "orthographic") {
    const xmag = read("xmag"),
      ymag = read("ymag");
    if (xmag === 0 || ymag === 0)
      refuse(url, location, "orthographic magnifications must be nonzero.");
    return { type, name, xmag, ymag, znear, zfar: zfar! };
  }
  const yfov = read("yfov");
  if (yfov <= 0)
    refuse(url, `${location}.yfov`, "vertical field of view must be positive.");
  const aspectRatio =
    params["aspectRatio"] === undefined ? undefined : read("aspectRatio");
  if (aspectRatio !== undefined && aspectRatio <= 0)
    refuse(url, `${location}.aspectRatio`, "aspect ratio must be positive.");
  return {
    type,
    name,
    yfov,
    znear,
    ...(zfar === undefined ? {} : { zfar }),
    ...(aspectRatio === undefined ? {} : { aspectRatio }),
  };
}

/** Reads an optional fixed-length finite-number tuple, defaulting. */
function optionalTuple(
  record: Record<string, unknown>,
  key: string,
  length: number,
  fallback: readonly number[],
  url: string,
  where: string,
): readonly number[] {
  const value = record[key];
  if (value === undefined) {
    return fallback;
  }
  const array = asArray(value, url, `${where}.${key}`);
  if (array.length !== length) {
    refuse(
      url,
      `${where}.${key}`,
      `expected ${String(length)} numbers; got ${String(array.length)}.`,
    );
  }
  const numbers: number[] = [];
  for (let i = 0; i < array.length; i += 1) {
    const entry = array[i];
    if (typeof entry !== "number" || !Number.isFinite(entry)) {
      refuse(
        url,
        `${where}.${key}[${String(i)}]`,
        "expected a finite number (§85: NaN and infinite values).",
        { found: entry },
      );
    }
    numbers.push(entry);
  }
  return numbers;
}

/** Detaches an `extras` field as engine-owned JSON, when one exists (§78). */
function extrasOf(
  record: Record<string, unknown>,
  url: string,
  where: string,
): JsonValue | undefined {
  const value = record["extras"];
  if (value === undefined) {
    return undefined;
  }
  // The value came out of `JSON.parse`, so it is a `JsonValue` by
  // construction; the clone detaches it from the parse tree.
  return detach(value, url, where + ".extras");
}

/** Clones document JSON, turning the clone's refusals into this loader's. */
function detach(value: unknown, url: string, where: string): JsonValue {
  try {
    return cloneJsonValue(value);
  } catch (error) {
    if (isFourError(error)) throw error;
    throw new FourError(
      "ASSET_LOAD_FAILED",
      `Cannot load glTF "${url}": ${where}: ${error instanceof Error ? error.message : "the value cannot be copied."}`,
      { context: { url, where }, cause: error },
    );
  }
}

function customExtensionFields(
  record: Record<string, unknown>,
  url: string,
  where: string,
  known: (name: string) => boolean,
): { customExtensions?: JsonValue } {
  if (record["extensions"] === undefined) return {};
  const entries = Object.entries(
    asObject(record["extensions"], url, where + ".extensions"),
  ).filter(([name]) => !known(name));
  return entries.length
    ? {
        customExtensions: detach(
          Object.fromEntries(entries),
          url,
          where + ".extensions",
        ),
      }
    : {};
}

/** The base64 alphabet, decoded per character code; -1 marks a non-member. */
const BASE64_CODES: Int8Array = (() => {
  const codes = new Int8Array(128).fill(-1);
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < alphabet.length; i += 1) {
    codes[alphabet.charCodeAt(i)] = i;
  }
  return codes;
})();

const HOST_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

/**
 * Decodes standard base64 — hand-rolled because `atob` is a web global this
 * package must not name, and because the §96 bound must be checked against
 * the *declared* output size before the output is allocated.
 */
function decodeBase64(
  text: string,
  maximumBytes: number,
  url: string,
  where: string,
): Uint8Array {
  const len = text.length;
  if (len % 4 !== 0) {
    refuse(url, where, "base64 payload length is not a multiple of 4.", {
      length: len,
    });
  }
  let padding = 0;
  if (len >= 2 && text.charCodeAt(len - 1) === 61) {
    padding = text.charCodeAt(len - 2) === 61 ? 2 : 1;
  }
  const byteLength = (len >>> 2) * 3 - padding;
  if (byteLength > maximumBytes) {
    refuse(
      url,
      where,
      `base64 payload decodes to ${String(byteLength)} bytes, over the ${String(maximumBytes)}-byte limit (§96).`,
      { limitName: "maximumBytes", limit: maximumBytes, observed: byteLength },
    );
  }
  const bytes = new Uint8Array(byteLength);
  const fullQuartetEnd = padding > 0 ? len - 4 : len;
  let out = 0;
  for (let i = 0; i < fullQuartetEnd; i += 4) {
    const cc0 = text.charCodeAt(i);
    const cc1 = text.charCodeAt(i + 1);
    const cc2 = text.charCodeAt(i + 2);
    const cc3 = text.charCodeAt(i + 3);
    const c0 = cc0 < 128 ? BASE64_CODES[cc0] : -1;
    const c1 = cc1 < 128 ? BASE64_CODES[cc1] : -1;
    const c2 = cc2 < 128 ? BASE64_CODES[cc2] : -1;
    const c3 = cc3 < 128 ? BASE64_CODES[cc3] : -1;
    if ((c0 | c1 | c2 | c3) < 0) {
      const bad = c0 < 0 ? i : c1 < 0 ? i + 1 : c2 < 0 ? i + 2 : i + 3;
      refuse(url, where, "base64 payload carries an invalid character.", {
        index: bad,
      });
    }
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    bytes[out] = (triple >>> 16) & 0xff;
    bytes[out + 1] = (triple >>> 8) & 0xff;
    bytes[out + 2] = triple & 0xff;
    out += 3;
  }
  if (padding > 0) {
    const i = fullQuartetEnd;
    const cc0 = text.charCodeAt(i);
    const cc1 = text.charCodeAt(i + 1);
    const c0 = cc0 < 128 ? BASE64_CODES[cc0] : -1;
    const c1 = cc1 < 128 ? BASE64_CODES[cc1] : -1;
    if (c0 < 0 || c1 < 0) {
      refuse(url, where, "base64 payload carries an invalid character.", {
        index: c0 < 0 ? i : i + 1,
      });
    }
    if (padding === 2) {
      bytes[out] = ((c0 << 2) | (c1 >>> 4)) & 0xff;
    } else {
      const cc2 = text.charCodeAt(i + 2);
      const c2 = cc2 < 128 ? BASE64_CODES[cc2] : -1;
      if (c2 < 0) {
        refuse(url, where, "base64 payload carries an invalid character.", {
          index: i + 2,
        });
      }
      const pair = (c0 << 12) | (c1 << 6) | c2;
      bytes[out] = (pair >>> 10) & 0xff;
      bytes[out + 1] = (pair >>> 2) & 0xff;
    }
  }
  return bytes;
}

/** A parsed GLB container: the JSON chunk's bytes and the optional BIN chunk. */
interface GlbChunks {
  readonly json: Uint8Array;
  readonly binary: Uint8Array | null;
  readonly unknownChunks: number;
}

/** Parses the GLB container, refusing every malformed shape by name (§96). */
function parseGlbContainer(bytes: Uint8Array, url: string): GlbChunks {
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20) {
    refuse(
      url,
      "glb",
      "truncated: a GLB needs a 12-byte header and at least one chunk.",
      {
        byteLength: bytes.byteLength,
      },
    );
  }
  const version = header.getUint32(4, true);
  if (version !== 2) {
    refuse(url, "glb", `container version ${String(version)} is not 2.`, {
      version,
    });
  }
  const declaredLength = header.getUint32(8, true);
  if (declaredLength < 20 || declaredLength > bytes.byteLength) {
    refuse(
      url,
      "glb",
      `declared length ${String(declaredLength)} does not fit the ${String(bytes.byteLength)} bytes received (§96 bounds checking).`,
      { declaredLength, byteLength: bytes.byteLength },
    );
  }

  let json: Uint8Array | null = null;
  let binary: Uint8Array | null = null;
  let unknownChunks = 0;
  let offset = 12;
  while (offset < declaredLength) {
    if (offset + 8 > declaredLength) {
      refuse(url, "glb", "trailing bytes after the last chunk.", { offset });
    }
    const chunkLength = header.getUint32(offset, true);
    const chunkType = header.getUint32(offset + 4, true);
    if (chunkLength % 4 !== 0) {
      refuse(
        url,
        "glb",
        `chunk at offset ${String(offset)} has unaligned length ${String(chunkLength)} (GLB chunks are 4-byte aligned).`,
        { offset, chunkLength },
      );
    }
    if (offset + 8 + chunkLength > declaredLength) {
      refuse(
        url,
        "glb",
        `chunk at offset ${String(offset)} overruns the container (§96 bounds checking).`,
        { offset, chunkLength, declaredLength },
      );
    }
    const chunk = bytes.subarray(offset + 8, offset + 8 + chunkLength);
    if (chunkType === CHUNK_JSON) {
      if (json !== null) {
        refuse(url, "glb", "a second JSON chunk is not a GLB.", { offset });
      }
      json = chunk;
    } else if (chunkType === CHUNK_BIN) {
      if (json === null) {
        refuse(url, "glb", "the first chunk must be JSON.", { offset });
      }
      if (binary !== null) {
        refuse(url, "glb", "a second BIN chunk is not a GLB.", { offset });
      }
      binary = chunk;
    } else {
      // The GLB spec says readers should ignore unknown chunk types.
      unknownChunks += 1;
    }
    offset += 8 + chunkLength;
  }
  if (json === null) {
    refuse(url, "glb", "no JSON chunk.");
  }
  return { json, binary, unknownChunks };
}

/** A structural buffer-view record, bounds-checked against its buffer. */
interface ViewRecord {
  readonly hasTarget: boolean;
  readonly bytes: Uint8Array;
  readonly byteStride: number | null;
}

/** A structural accessor record, bounds-checked lazily per read. */
interface AccessorRecord {
  readonly sparse?: SparseOverlay;
  readonly view: number;
  readonly byteOffset: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: string;
  readonly normalized: boolean;
}

/** Which normalized integer component types a float read may accept. */
type NormalizedPolicy =
  | "none"
  | "unsigned"
  | "all"
  | "scale"
  | "quantized"
  | "signed"
  | "signed-normalized";

/**
 * Everything the per-document parse shares: the validated pools plus the
 * options, so helper signatures stay legible.
 */
export interface ParseContext {
  /** Source document and bounded accessor reads for optional primitive decoders. */
  readonly document: Readonly<Record<string, unknown>>;
  readFloatAccessor(index: number): { array: Float32Array; itemSize: number };
  readonly quantized: boolean;
  readonly gaussianSplats?: GltfGaussianDecoder;
  remainingSparseBytes: number;
  /** Remaining bytes for the typed arrays that accessor reads produce. */
  remainingAccessorBytes: number;
  /** Remaining bytes for indices generated from strip, loop and fan primitives. */
  remainingAssemblyBytes: number;
  readonly url: string;
  readonly views: readonly ViewRecord[];
  readonly accessors: readonly AccessorRecord[];
  readonly ignored: string[];
  readonly draco: DracoDecoder | undefined;
}

/** Records an ignored feature once, in parse order, and §85-warns once. */
function ignore(context: ParseContext, what: string): void {
  context.ignored.push(what);
  devWarnOnce(
    `gltf:${context.url}:${what}`,
    `glTF "${context.url}": ${what} — outside the §78 tier, ignored (§85).`,
  );
}

/** Bounds-checks an accessor span and accounts for its output and sparse budgets. */
function validateAccessorSpan(
  context: ParseContext,
  accessor: AccessorRecord,
  accessorIndex: number,
  elementBytes: number,
  outputBytes: number,
  where: string,
  indices = false,
): { view: ViewRecord | undefined; stride: number } {
  const { url } = context;
  const view = context.views[accessor.view];
  const stride = view?.byteStride ?? elementBytes;
  if (indices && view && view.byteStride !== null)
    refuse(url, where, "an index buffer view must not declare byteStride.", {
      accessor: accessorIndex,
    });
  if (stride < elementBytes)
    refuse(
      url,
      where,
      `accessor ${String(accessorIndex)}: byteStride ${String(stride)} is smaller than one ${String(elementBytes)}-byte element.`,
      { accessor: accessorIndex, stride, elementBytes },
    );
  const needed =
    accessor.byteOffset + stride * (accessor.count - 1) + elementBytes;
  if (view && needed > view.bytes.byteLength)
    refuse(
      url,
      where,
      `accessor ${String(accessorIndex)} reads ${String(needed)} bytes from a ${String(view.bytes.byteLength)}-byte buffer view (§96 bounds checking).`,
      {
        accessor: accessorIndex,
        needed,
        viewByteLength: view.bytes.byteLength,
      },
    );
  const output = outputBytes * accessor.count;
  if (!(output <= context.remainingAccessorBytes))
    refuse(
      url,
      where,
      `accessor ${String(accessorIndex)} decodes to ${String(output)} bytes, more than is left of the document's maximumAccessorBytes budget (§96).`,
      { accessor: accessorIndex, limitName: "maximumAccessorBytes" },
    );
  context.remainingAccessorBytes -= output;
  reserveSparseOutput(context, accessorIndex, outputBytes, where);
  return { view, stride };
}

/** Verifies every float in a decoded Float32Array is finite; reports exact failing element on failure. */
function assertFiniteFloats(
  out: Float32Array,
  components: number,
  url: string,
  where: string,
  accessorIndex: number,
): void {
  const len = out.length;
  let acc = 0;
  let i = 0;
  for (; i + 3 < len; i += 4) {
    acc += out[i] + out[i + 1] + out[i + 2] + out[i + 3];
  }
  for (; i < len; i += 1) {
    acc += out[i];
  }
  // Finite float32 sums cannot overflow float64; any NaN or +/-Infinity poisons acc.
  if (!Number.isFinite(acc)) {
    for (let j = 0; j < len; j += 1) {
      if (!Number.isFinite(out[j])) {
        const element = Math.floor(j / components);
        refuse(
          url,
          where,
          `accessor ${String(accessorIndex)} carries a non-finite float at element ${String(element)} (§85, §96: NaN and infinite values).`,
          { accessor: accessorIndex, element },
        );
      }
    }
  }
}

/**
 * Reads one accessor as converted floats — explicit little-endian
 * arithmetic (§33), every value validated finite (§85, §96).
 */
export function readFloats(
  context: ParseContext,
  accessorIndex: number,
  expectedTypes: readonly string[],
  normalizedPolicy: NormalizedPolicy,
  where: string,
): Float32Array {
  const { url } = context;
  const accessor = context.accessors[accessorIndex];
  if (!expectedTypes.includes(accessor.type)) {
    refuse(
      url,
      where,
      `accessor ${String(accessorIndex)} has type ${accessor.type}; expected ${expectedTypes.join(" or ")}.`,
      { accessor: accessorIndex, type: accessor.type },
    );
  }
  const componentType = accessor.componentType;
  let scale = 0;
  if (componentType !== 5126) {
    const unsigned = componentType === 5121 || componentType === 5123;
    const signed = componentType === 5120 || componentType === 5122;
    const allowed =
      (unsigned &&
        (normalizedPolicy === "quantized" ||
          normalizedPolicy === "scale" ||
          (accessor.normalized &&
            (normalizedPolicy === "unsigned" ||
              normalizedPolicy === "all")))) ||
      (signed &&
        (normalizedPolicy === "quantized" ||
          normalizedPolicy === "signed" ||
          (accessor.normalized &&
            (normalizedPolicy === "signed-normalized" ||
              normalizedPolicy === "all"))));
    if (!allowed) {
      refuse(
        url,
        where,
        `accessor ${String(accessorIndex)} has component type ${String(componentType)}` +
          `${accessor.normalized ? " (normalized)" : ""}; this use accepts FLOAT` +
          `${normalizedPolicy === "none" ? "" : " or normalized integers"}.`,
        { accessor: accessorIndex, componentType },
      );
    }
    scale = !accessor.normalized
      ? 1
      : componentType === 5121
        ? 1 / 255
        : componentType === 5123
          ? 1 / 65535
          : componentType === 5120
            ? 1 / 127
            : 1 / 32767;
  }

  const components = TYPE_COMPONENTS[accessor.type];
  const componentBytes = COMPONENT_BYTES[componentType];
  const elementBytes = components * componentBytes;
  const { view, stride } = validateAccessorSpan(
    context,
    accessor,
    accessorIndex,
    elementBytes,
    components * 4,
    where,
  );
  const count = accessor.count;
  const total = count * components;
  const out = new Float32Array(total);

  // Fast paths for non-sparse accessors backed by a buffer view.
  if (!accessor.sparse && view !== undefined) {
    const byteStart = view.bytes.byteOffset + accessor.byteOffset;
    if (componentType === 5126) {
      if (
        stride === elementBytes &&
        HOST_LITTLE_ENDIAN &&
        (byteStart & 3) === 0
      ) {
        out.set(new Float32Array(view.bytes.buffer, byteStart, total));
      } else {
        const reader = new DataView(
          view.bytes.buffer,
          view.bytes.byteOffset,
          view.bytes.byteLength,
        );
        let base = accessor.byteOffset;
        let dst = 0;
        for (let element = 0; element < count; element += 1, base += stride) {
          for (let c = 0; c < components; c += 1) {
            out[dst++] = reader.getFloat32(base + c * 4, true);
          }
        }
      }
      assertFiniteFloats(out, components, url, where, accessorIndex);
      return out;
    }
    if (stride === elementBytes) {
      if (componentType === 5121) {
        const src = view.bytes.subarray(
          accessor.byteOffset,
          accessor.byteOffset + total,
        );
        for (let i = 0; i < total; i += 1) out[i] = src[i] * scale;
        return out;
      }
      if (
        componentType === 5123 &&
        HOST_LITTLE_ENDIAN &&
        (byteStart & 1) === 0
      ) {
        const src = new Uint16Array(view.bytes.buffer, byteStart, total);
        for (let i = 0; i < total; i += 1) out[i] = src[i] * scale;
        return out;
      }
      if (componentType === 5120) {
        const src = new Int8Array(view.bytes.buffer, byteStart, total);
        if (accessor.normalized) {
          for (let i = 0; i < total; i += 1) {
            const v = src[i] * scale;
            out[i] = v < -1 ? -1 : v;
          }
        } else {
          for (let i = 0; i < total; i += 1) out[i] = src[i];
        }
        return out;
      }
      if (
        componentType === 5122 &&
        HOST_LITTLE_ENDIAN &&
        (byteStart & 1) === 0
      ) {
        const src = new Int16Array(view.bytes.buffer, byteStart, total);
        if (accessor.normalized) {
          for (let i = 0; i < total; i += 1) {
            const v = src[i] * scale;
            out[i] = v < -1 ? -1 : v;
          }
        } else {
          for (let i = 0; i < total; i += 1) out[i] = src[i];
        }
        return out;
      }
    }
  }

  const visit = createAccessorVisitor(accessor, view, stride, elementBytes);
  visit((element, reader, base) => {
    for (let component = 0; component < components; component += 1) {
      const offset = base + component * componentBytes;
      let value: number;
      if (componentType === 5126) {
        value = reader.getFloat32(offset, true);
        if (!Number.isFinite(value)) {
          refuse(
            url,
            where,
            `accessor ${String(accessorIndex)} carries a non-finite float at element ${String(element)} (§85, §96: NaN and infinite values).`,
            { accessor: accessorIndex, element },
          );
        }
      } else if (componentType === 5121) {
        value = reader.getUint8(offset) * scale;
      } else if (componentType === 5123) {
        value = reader.getUint16(offset, true) * scale;
      } else {
        const raw =
          componentType === 5120
            ? reader.getInt8(offset)
            : reader.getInt16(offset, true);
        value = accessor.normalized ? Math.max(raw * scale, -1) : raw;
      }
      out[element * components + component] = value;
    }
  });
  return out;
}

/** Reads a `JOINTS_0` accessor: VEC4 of unsigned bytes or shorts (§54). */
function readJoints(
  context: ParseContext,
  accessorIndex: number,
  where: string,
): Uint16Array {
  const { url } = context;
  const accessor = context.accessors[accessorIndex];
  if (accessor.type !== "VEC4") {
    refuse(url, where, `joints accessor must be VEC4; got ${accessor.type}.`, {
      accessor: accessorIndex,
    });
  }
  const componentType = accessor.componentType;
  if (componentType !== 5121 && componentType !== 5123) {
    refuse(
      url,
      where,
      `joints accessor must be UNSIGNED_BYTE or UNSIGNED_SHORT; got component type ${String(componentType)}.`,
      { accessor: accessorIndex, componentType },
    );
  }
  const componentBytes = COMPONENT_BYTES[componentType];
  const elementBytes = 4 * componentBytes;
  const { view, stride } = validateAccessorSpan(
    context,
    accessor,
    accessorIndex,
    elementBytes,
    8,
    where,
  );
  const total = accessor.count * 4;
  const out = new Uint16Array(total);
  if (!accessor.sparse && view !== undefined && stride === elementBytes) {
    const byteStart = view.bytes.byteOffset + accessor.byteOffset;
    if (componentType === 5123 && HOST_LITTLE_ENDIAN && (byteStart & 1) === 0) {
      out.set(new Uint16Array(view.bytes.buffer, byteStart, total));
      return out;
    }
    if (componentType === 5121) {
      out.set(
        view.bytes.subarray(accessor.byteOffset, accessor.byteOffset + total),
      );
      return out;
    }
  }
  const visit = createAccessorVisitor(accessor, view, stride, elementBytes);
  visit((element, reader, base) => {
    for (let component = 0; component < 4; component += 1) {
      const offset = base + component * componentBytes;
      out[element * 4 + component] =
        componentType === 5121
          ? reader.getUint8(offset)
          : reader.getUint16(offset, true);
    }
  });
  return out;
}

/** Verifies every index in a decoded index array is < vertexCount; reports exact first bad index. */
function assertIndicesInRange(
  out: Uint16Array | Uint32Array,
  vertexCount: number,
  url: string,
  where: string,
  accessorIndex: number,
): void {
  const len = out.length;
  let i = 0;
  for (; i + 3 < len; i += 4) {
    if (
      out[i] >= vertexCount ||
      out[i + 1] >= vertexCount ||
      out[i + 2] >= vertexCount ||
      out[i + 3] >= vertexCount
    ) {
      for (let k = i; k < i + 4; k += 1) {
        const value = out[k];
        if (value >= vertexCount) {
          refuse(
            url,
            where,
            `index ${String(k)} refers to vertex ${String(value)}, but the primitive has ${String(vertexCount)} vertices (§85, §96: invalid geometry indices).`,
            { accessor: accessorIndex, index: k, vertex: value, vertexCount },
          );
        }
      }
    }
  }
  for (; i < len; i += 1) {
    const value = out[i];
    if (value >= vertexCount) {
      refuse(
        url,
        where,
        `index ${String(i)} refers to vertex ${String(value)}, but the primitive has ${String(vertexCount)} vertices (§85, §96: invalid geometry indices).`,
        { accessor: accessorIndex, index: i, vertex: value, vertexCount },
      );
    }
  }
}

/** Reads an index accessor, range-checking every entry (§96, §85). */
function readIndices(
  context: ParseContext,
  accessorIndex: number,
  vertexCount: number,
  where: string,
): Uint16Array | Uint32Array {
  const { url } = context;
  const accessor = context.accessors[accessorIndex];
  if (accessor.type !== "SCALAR") {
    refuse(
      url,
      where,
      `indices accessor must be SCALAR; got ${accessor.type}.`,
      {
        accessor: accessorIndex,
      },
    );
  }
  const componentType = accessor.componentType;
  if (
    componentType !== 5121 &&
    componentType !== 5123 &&
    componentType !== 5125
  ) {
    refuse(
      url,
      where,
      `indices accessor must be UNSIGNED_BYTE, UNSIGNED_SHORT, or UNSIGNED_INT; got component type ${String(componentType)}.`,
      { accessor: accessorIndex, componentType },
    );
  }
  const componentBytes = COMPONENT_BYTES[componentType];
  const { view, stride } = validateAccessorSpan(
    context,
    accessor,
    accessorIndex,
    componentBytes,
    componentType === 5125 ? 4 : 2,
    where,
    true,
  );
  const count = accessor.count;
  const out =
    componentType === 5125 ? new Uint32Array(count) : new Uint16Array(count);

  if (!accessor.sparse && view !== undefined) {
    const byteStart = view.bytes.byteOffset + accessor.byteOffset;
    if (componentType === 5125 && HOST_LITTLE_ENDIAN && (byteStart & 3) === 0) {
      out.set(new Uint32Array(view.bytes.buffer, byteStart, count));
      assertIndicesInRange(out, vertexCount, url, where, accessorIndex);
      return out;
    }
    if (componentType === 5123 && HOST_LITTLE_ENDIAN && (byteStart & 1) === 0) {
      out.set(new Uint16Array(view.bytes.buffer, byteStart, count));
      if (vertexCount < 65536) {
        assertIndicesInRange(out, vertexCount, url, where, accessorIndex);
      }
      return out;
    }
    if (componentType === 5121) {
      out.set(
        view.bytes.subarray(accessor.byteOffset, accessor.byteOffset + count),
      );
      if (vertexCount < 256) {
        assertIndicesInRange(out, vertexCount, url, where, accessorIndex);
      }
      return out;
    }
  }

  const visit = createAccessorVisitor(accessor, view, stride, componentBytes);
  visit((i, reader, offset) => {
    const value =
      componentType === 5121
        ? reader.getUint8(offset)
        : componentType === 5123
          ? reader.getUint16(offset, true)
          : reader.getUint32(offset, true);
    if (value >= vertexCount) {
      refuse(
        url,
        where,
        `index ${String(i)} refers to vertex ${String(value)}, but the primitive has ${String(vertexCount)} vertices (§85, §96: invalid geometry indices).`,
        { accessor: accessorIndex, index: i, vertex: value, vertexCount },
      );
    }
    out[i] = value;
  });
  return out;
}

/** Sparse indices and replacements are read directly from the original file buffers. */
interface SparseOverlay {
  readonly indices: DataView;
  readonly indexBytes: number;
  readonly values: DataView;
  readonly count: number;
}

/** Reads a sparse destination index at the declared unsigned width. */
function sparseDestination(sparse: SparseOverlay, slot: number): number {
  const offset = slot * sparse.indexBytes;
  if (sparse.indexBytes === 1) return sparse.indices.getUint8(offset);
  return sparse.indexBytes === 2
    ? sparse.indices.getUint16(offset, true)
    : sparse.indices.getUint32(offset, true);
}

/** Validates one packed sparse indices or values span without copying it. */
function sparseSpan(
  context: ParseContext,
  record: Record<string, unknown>,
  bytes: number,
  alignment: number,
  where: string,
  absoluteAlignment = alignment,
): DataView {
  const { url, views } = context;
  const view =
    views[
      requiredIndex(
        record["bufferView"],
        views.length,
        url,
        where + ".bufferView",
      )
    ];
  if (view.byteStride !== null || view.hasTarget)
    refuse(
      url,
      where,
      "sparse buffer views must have no byteStride or target.",
    );
  const offset = optionalNumber(record, "byteOffset", 0, url, where);
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset % alignment ||
    (view.bytes.byteOffset + offset) % absoluteAlignment
  )
    refuse(url, where, "sparse byte offset must be aligned and non-negative.");
  if (bytes > view.bytes.byteLength - offset)
    refuse(url, where, "sparse span exceeds its buffer view.");
  return new DataView(view.bytes.buffer, view.bytes.byteOffset + offset, bytes);
}

/** Validates ordered indices and packed values, including glTF matrix column padding. */
function parseSparseOverlay(
  context: ParseContext,
  value: unknown,
  type: string,
  componentType: number,
  accessorCount: number,
  where: string,
): SparseOverlay {
  const { url } = context;
  const record = asObject(value, url, where);
  const count = record["count"];
  if (
    typeof count !== "number" ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > accessorCount
  )
    refuse(
      url,
      where + ".count",
      "expected a positive sparse count no greater than the accessor count.",
    );
  const indices = asObject(record["indices"], url, where + ".indices");
  const values = asObject(record["values"], url, where + ".values");
  const indexType = indices["componentType"];
  if (indexType !== 5121 && indexType !== 5123 && indexType !== 5125)
    refuse(
      url,
      where + ".indices.componentType",
      "expected unsigned byte, short or int.",
    );
  const indexBytes = COMPONENT_BYTES[indexType];
  const bytes = COMPONENT_BYTES[componentType];
  const dimension = type.startsWith("MAT") ? Number(type.slice(3)) : 0;
  const columnBytes = dimension * bytes;
  const columnStride = Math.ceil(columnBytes / 4) * 4;
  const stride = dimension
    ? columnStride * dimension
    : TYPE_COMPONENTS[type] * bytes;
  // Padding after the last matrix column of the last element may be omitted.
  const span = stride * count - (dimension ? columnStride - columnBytes : 0);
  const result = {
    count,
    indexBytes,
    indices: sparseSpan(
      context,
      indices,
      count * indexBytes,
      indexBytes,
      where + ".indices",
    ),
    values: sparseSpan(
      context,
      values,
      span,
      bytes,
      where + ".values",
      dimension ? Math.max(4, bytes) : bytes,
    ),
  };
  let previous = -1;
  for (let i = 0; i < count; i++) {
    const index = sparseDestination(result, i);
    if (index <= previous || index >= accessorCount)
      refuse(
        url,
        where + ".indices",
        "sparse indices must increase strictly within the accessor.",
      );
    previous = index;
  }
  return result;
}

/** Reserves expanded native attribute storage for sparse and implicit-zero accessors. */
function reserveSparseOutput(
  context: ParseContext,
  accessorIndex: number,
  bytesPerElement: number,
  where: string,
): void {
  const accessor = context.accessors[accessorIndex];
  if (!accessor.sparse && accessor.view >= 0) return;
  const bytes = bytesPerElement * accessor.count;
  if (!Number.isSafeInteger(bytes) || bytes > context.remainingSparseBytes)
    refuse(
      context.url,
      where,
      "expanded accessor streams exceed maximumSparseBytes.",
      { accessor: accessorIndex, limitName: "maximumSparseBytes" },
    );
  context.remainingSparseBytes -= bytes;
}

/** Builds an element-by-element DataView visitor for strided, sparse or implicit-zero accessors. */
function createAccessorVisitor(
  accessor: AccessorRecord,
  view: ViewRecord | undefined,
  stride: number,
  elementBytes: number,
) {
  const sparse = accessor.sparse;
  const base =
    view &&
    new DataView(
      view.bytes.buffer,
      view.bytes.byteOffset,
      view.bytes.byteLength,
    );
  return (
    visit: (element: number, reader: DataView, offset: number) => void,
  ): void => {
    if (!base && sparse) {
      // Typed output is initialized to zero. Visit only the actual overrides.
      for (let slot = 0; slot < sparse.count; slot++)
        visit(
          sparseDestination(sparse, slot),
          sparse.values,
          slot * elementBytes,
        );
      return;
    }
    if (!base) return;
    let slot = 0;
    let next = sparse ? sparseDestination(sparse, 0) : -1;
    for (let i = 0; i < accessor.count; i++) {
      if (sparse && i === next) {
        visit(i, sparse.values, slot * elementBytes);
        slot++;
        next = slot < sparse.count ? sparseDestination(sparse, slot) : -1;
      } else {
        visit(i, base, accessor.byteOffset + i * stride);
      }
    }
  };
}

/** Bounds-checks the base and reserves sparse output before a native attribute is allocated. */
function accessorElements(
  context: ParseContext,
  accessor: AccessorRecord,
  accessorIndex: number,
  elementBytes: number,
  outputBytes: number,
  where: string,
  indices = false,
) {
  const { view, stride } = validateAccessorSpan(
    context,
    accessor,
    accessorIndex,
    elementBytes,
    outputBytes,
    where,
    indices,
  );
  return createAccessorVisitor(accessor, view, stride, elementBytes);
}

/** Decodes a custom vertex accessor without converting normalized integers to floats. */
function readCustomVertex(
  context: ParseContext,
  semantic: string,
  index: number,
  where: string,
  decoded?: GltfCustomAttribute["array"],
): GltfCustomAttribute {
  const a = context.accessors[index],
    itemSize = TYPE_COMPONENTS[a.type];
  if (
    (itemSize !== 1 && itemSize !== 2 && itemSize !== 3 && itemSize !== 4) ||
    a.type.startsWith("MAT") ||
    a.componentType === 5125 ||
    (a.componentType === 5126 && a.normalized)
  )
    refuse(
      context.url,
      where,
      "Expected a scalar or vector vertex attribute with an allowed glTF component type and normalization.",
    );
  const Type =
    a.componentType === 5120
      ? Int8Array
      : a.componentType === 5121
        ? Uint8Array
        : a.componentType === 5122
          ? Int16Array
          : a.componentType === 5123
            ? Uint16Array
            : Float32Array;
  if (decoded) {
    if (
      !(decoded instanceof Type) ||
      decoded.length !== a.count * itemSize ||
      (decoded instanceof Float32Array && !decoded.every(Number.isFinite))
    )
      refuse(
        context.url,
        where,
        "Decoded Draco custom vertex stream differs from its accessor.",
      );
    return { semantic, array: decoded, itemSize, normalized: a.normalized };
  }
  const size = itemSize * Type.BYTES_PER_ELEMENT,
    visit = accessorElements(context, a, index, size, size, where);
  const array = new Type(a.count * itemSize);
  visit((element, view, offset) => {
    for (let i = 0; i < itemSize; i++) {
      const at = offset + i * Type.BYTES_PER_ELEMENT;
      const value =
        a.componentType === 5120
          ? view.getInt8(at)
          : a.componentType === 5121
            ? view.getUint8(at)
            : a.componentType === 5122
              ? view.getInt16(at, true)
              : a.componentType === 5123
                ? view.getUint16(at, true)
                : view.getFloat32(at, true);
      if (!Number.isFinite(value))
        refuse(context.url, where, "Non-finite custom vertex value.");
      array[element * itemSize + i] = value;
    }
  });
  return { semantic, array, itemSize, normalized: a.normalized };
}

/** Reads a strictly-increasing keyframe time accessor (§85, §17). */
function readTimes(
  context: ParseContext,
  accessorIndex: number,
  where: string,
): Float32Array {
  const times = readFloats(context, accessorIndex, ["SCALAR"], "none", where);
  for (let i = 1; i < times.length; i += 1) {
    if (!(times[i] > times[i - 1])) {
      refuse(
        context.url,
        where,
        `keyframe times must be strictly increasing; times[${String(i)}] = ${String(times[i])} does not follow ${String(times[i - 1])} (§17, §85).`,
        { accessor: accessorIndex, index: i },
      );
    }
  }
  return times;
}

/** glTF sampler enums mapped to the texture tier's vocabulary. */
function filterOf(
  value: number | null,
  url: string,
  where: string,
): TextureFilterMode {
  if (value === null || value === 9729) {
    return "linear";
  }
  if (value === 9728) {
    return "nearest";
  }
  refuse(url, where, `unknown magFilter ${String(value)}.`, { found: value });
}

/** glTF wrap enums mapped to the texture tier's vocabulary. */
function wrapOf(value: number, url: string, where: string): TextureWrapMode {
  if (value === 10497) {
    return "repeat";
  }
  if (value === 33071) {
    return "clamp-to-edge";
  }
  if (value === 33648) {
    return "mirrored-repeat";
  }
  refuse(url, where, `unknown wrap mode ${String(value)}.`, { found: value });
}

/** glTF uses the WebGL enum values for image minification. */
const MIN_FILTERS = new Map<number, TextureMinFilterMode>([
  [9728, "nearest"],
  [9729, "linear"],
  [9984, "nearest-mipmap-nearest"],
  [9985, "linear-mipmap-nearest"],
  [9986, "nearest-mipmap-linear"],
  [9987, "linear-mipmap-linear"],
]);

/**
 * Builds a §78 glTF 2.0 loader for the {@link AssetManager} (§96, §33).
 *
 * See the module header for the exact tier — what parses, what is refused by
 * name, and what is ignored with a record. The result of a load is a
 * {@link GltfAsset}; assembly into scene nodes is `four`'s
 * `instantiateGltf`, because this package may not name a node (§3.1).
 *
 * @param options - The IO and decode seams plus the §96 bounds; all optional.
 * @returns A loader producing {@link GltfAsset}s. Each call returns a
 *   distinct loader object, hence a distinct cache slot — hoist it to a
 *   module constant, exactly as with {@link createTextureLoader}.
 * @throws FourError `INVALID_APPLICATION_STATE` for a non-positive
 *   `maximumBytes`.
 */
export function createGltfLoader(
  options: GltfLoaderOptions = {},
): AssetLoader<GltfAsset> {
  options = { ...options };
  const name = options.name ?? "gltf";
  assertImageDecoderMemory(options.decodeTexture, options.maximumWorkingBytes, {
    loader: name,
  });
  const maximumBytes = options.maximumBytes ?? DEFAULT_MAXIMUM_BYTES;
  if (!(maximumBytes > 0)) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `GltfLoaderOptions.maximumBytes must be greater than zero (or ` +
        `Number.POSITIVE_INFINITY to disable the limit); got ${String(maximumBytes)}.`,
      { context: { limitName: "maximumBytes", found: maximumBytes } },
    );
  }
  const maximumSparseBytes =
    options.maximumSparseBytes ?? DEFAULT_MAXIMUM_BYTES;
  if (!Number.isSafeInteger(maximumSparseBytes) || maximumSparseBytes < 1) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      "maximumSparseBytes must be a positive safe integer.",
    );
  }
  const maximumAccessorBytes = aggregateLimit(
    options.maximumAccessorBytes,
    16 * maximumBytes,
    "maximumAccessorBytes",
  );
  const maximumTextureBytes = aggregateLimit(
    options.maximumTextureBytes,
    // An unusable per-image bound is refused where the image tier reads it.
    32 *
      (options.maximumDecodedBytes !== undefined &&
      options.maximumDecodedBytes > 0
        ? options.maximumDecodedBytes
        : DEFAULT_MAXIMUM_DECODED_BYTES),
    "maximumTextureBytes",
  );
  const decodeText = options.decodeText ?? resolveGlobalTextDecoder();

  return {
    name,
    async load(
      response: FetchResponse,
      url: string,
      context?: AssetLoadContext,
    ): Promise<GltfAsset> {
      const body = new Uint8Array(await response.arrayBuffer());
      return parseGltf(body, url, {
        // Default to the platform transport, exactly as `AssetManager` does
        // (WP-11.2). Without this the manager fetches the .gltf and the loader
        // cannot fetch the .bin beside it -- the commonest glTF shape failing on
        // a first attempt, found by building a consumer app on 2026-09-07.
        // Resolved per load rather than at construction so a stubbed or
        // late-installed global is still seen.
        fetch: options.fetch ?? resolveGlobalFetch<unknown>(),
        resourceBase: options.resourcePath
          ? options.resourcePath.replace(/\/?$/, "/")
          : url,
        preserveUvSets: options.preserveUvSets,
        decodeTexture: options.decodeTexture,
        decodeWebp: options.decodeWebp,
        decodeAvif: options.decodeAvif,
        probeTexture: options.probeTexture,
        maximumBytes,
        maximumSparseBytes,
        maximumAccessorBytes,
        maximumTextureBytes,
        maximumDecodedBytes: options.maximumDecodedBytes,
        maximumExpansionRatio: options.maximumExpansionRatio,
        maximumWorkingBytes: options.maximumWorkingBytes,
        decodeText,
        gaussianSplats: options.gaussianSplats,
        meshoptDecoder: options.meshoptDecoder,
        dracoDecoder: options.dracoDecoder,
        basisTranscoder: options.basisTranscoder,
        supportedFormats: options.supportedFormats,
        basisOrientation: options.basisOrientation,
        name,
        allowAbsoluteUris: options.allowAbsoluteUris ?? false,
        signal: context?.signal,
      });
    },
  };
}

/** Resolves a per-document aggregate byte limit: positive, and possibly infinite. */
function aggregateLimit(
  value: number | undefined,
  fallback: number,
  limitName: string,
): number {
  const limit = value ?? fallback;
  if (!(limit > 0)) {
    throw new FourError(
      "INVALID_APPLICATION_STATE",
      `GltfLoaderOptions.${limitName} must be greater than zero (or ` +
        `Number.POSITIVE_INFINITY to disable the limit); got ${String(limit)}.`,
      { context: { limitName, found: limit } },
    );
  }
  return limit;
}

/** The resolved options {@link parseGltf} runs with. */
interface ResolvedOptions {
  readonly preserveUvSets?: boolean;
  readonly resourceBase: string;
  readonly meshoptDecoder?: GltfMeshoptDecoder;
  readonly fetch: FetchLike<unknown> | undefined;
  readonly decodeTexture: TexelDecodeLike | undefined;
  readonly decodeWebp?: TexelDecodeLike;
  readonly decodeAvif?: TexelDecodeLike;
  readonly probeTexture: TexelProbeLike | undefined;
  readonly maximumBytes: number;
  readonly maximumSparseBytes: number;
  readonly maximumAccessorBytes: number;
  readonly maximumTextureBytes: number;
  readonly maximumDecodedBytes: number | undefined;
  readonly maximumExpansionRatio: number | undefined;
  readonly maximumWorkingBytes: number | undefined;
  readonly decodeText: TextDecodeLike | undefined;
  readonly gaussianSplats?: GltfGaussianDecoder;
  readonly dracoDecoder: DracoDecoder | undefined;
  readonly basisTranscoder: BasisTranscoder | undefined;
  readonly supportedFormats: readonly string[] | undefined;
  readonly basisOrientation: "trust" | undefined;
  readonly name: string;
  readonly allowAbsoluteUris: boolean;
  /** The erased abort signal of the parent request, forwarded to sub-resource fetches. */
  readonly signal: unknown;
}

/** Fetches one external subresource through the injected transport (§96). */
async function fetchSubresource(
  uri: string,
  baseUrl: string,
  kind: string,
  where: string,
  options: ResolvedOptions,
): Promise<Uint8Array> {
  if (options.fetch === undefined) {
    refuse(
      baseUrl,
      where,
      `the document names external ${kind} "${uri}" but this loader was built ` +
        `without a transport. Pass { fetch } to createGltfLoader.`,
      { uri },
    );
  }
  if (!options.allowAbsoluteUris && isAbsoluteUri(uri)) {
    refuse(
      baseUrl,
      where,
      `the document names ${kind} "${uri}" by an absolute or root-relative ` +
        `URI; only URIs relative to the asset are fetched unless the loader ` +
        `was built with { allowAbsoluteUris: true } (§96).`,
      { uri, limitName: "allowAbsoluteUris" },
    );
  }
  const resolved = resolveUri(options.resourceBase, uri);
  let response: FetchResponse;
  try {
    response = await options.fetch(
      resolved,
      options.signal === undefined ? undefined : { signal: options.signal },
    );
  } catch (error) {
    refuseFetch(baseUrl, where, resolved, error);
  }
  if (!response.ok) {
    refuse(
      baseUrl,
      where,
      `fetching "${resolved}" answered HTTP ${String(response.status)}.`,
      {
        uri: resolved,
        status: response.status,
      },
    );
  }
  return new Uint8Array(
    await readBoundedBytes(response, options.maximumBytes, (observed) => {
      refuse(
        baseUrl,
        where,
        `"${resolved}" is ${String(observed)} bytes, over the ${String(options.maximumBytes)}-byte subresource limit (§96).`,
        {
          uri: resolved,
          limitName: "maximumBytes",
          limit: options.maximumBytes,
          observed: observed,
        },
      );
    }),
  );
}

/** The transport-failure refusal, split out so the `catch` stays typed. */
function refuseFetch(
  baseUrl: string,
  where: string,
  resolved: string,
  error: unknown,
): never {
  throw new FourError(
    "ASSET_LOAD_FAILED",
    `Cannot load glTF "${baseUrl}": ${where}: fetching "${resolved}" failed.`,
    { context: { url: baseUrl, where, uri: resolved }, cause: error },
  );
}

/** Checks declared input bounds even for fallback buffers that need no allocation. */
function bufferLength(
  record: Record<string, unknown>,
  index: number,
  url: string,
): number {
  const where = `buffers[${index}]`;
  const declared = record["byteLength"];
  if (
    typeof declared !== "number" ||
    !Number.isSafeInteger(declared) ||
    declared < 1
  ) {
    refuse(url, `${where}.byteLength`, "expected a positive integer.", {
      found: declared,
    });
  }
  return declared;
}

/** Resolves one buffer's bytes from BIN chunk, data URI, or transport. */
async function resolveBuffer(
  record: Record<string, unknown>,
  index: number,
  binary: Uint8Array | null,
  url: string,
  options: ResolvedOptions,
  declared: number,
): Promise<Uint8Array> {
  const where = `buffers[${String(index)}]`;
  if (declared > options.maximumBytes) {
    refuse(
      url,
      `${where}.byteLength`,
      `declares ${String(declared)} bytes, over the ${String(options.maximumBytes)}-byte subresource limit (§96).`,
      {
        limitName: "maximumBytes",
        limit: options.maximumBytes,
        observed: declared,
      },
    );
  }
  const uri = record["uri"];
  if (uri === undefined) {
    if (binary === null || index !== 0) {
      refuse(url, where, "has no uri, but the container has no BIN chunk.");
    }
    if (declared > binary.byteLength) {
      refuse(
        url,
        where,
        `declares ${String(declared)} bytes, but the BIN chunk holds ${String(binary.byteLength)} (§96 bounds checking).`,
        { declared, binByteLength: binary.byteLength },
      );
    }
    return binary.subarray(0, declared);
  }
  if (typeof uri !== "string") {
    refuse(url, `${where}.uri`, "expected a string.");
  }
  let bytes: Uint8Array;
  if (uri.startsWith("data:")) {
    const comma = uri.indexOf(",");
    if (comma === -1 || !uri.slice(0, comma).endsWith(";base64")) {
      refuse(
        url,
        `${where}.uri`,
        "only base64 data: URIs are supported; a plain-text data URI is refused by name.",
      );
    }
    bytes = decodeBase64(
      uri.slice(comma + 1),
      options.maximumBytes,
      url,
      `${where}.uri`,
    );
  } else {
    bytes = await fetchSubresource(uri, url, "buffer", where, options);
  }
  if (bytes.byteLength < declared) {
    refuse(
      url,
      where,
      `declares ${String(declared)} bytes, but the uri yielded ${String(bytes.byteLength)} (§96 bounds checking).`,
      { declared, observed: bytes.byteLength },
    );
  }
  return bytes.subarray(0, declared);
}

/** The whole-document parse — see the module header for the tier. */
async function parseGltf(
  body: Uint8Array,
  url: string,
  options: ResolvedOptions,
): Promise<GltfAsset> {
  // --- container --------------------------------------------------------
  let jsonBytes = body;
  let binary: Uint8Array | null = null;
  const ignored: string[] = [];
  const isGlb =
    body.byteLength >= 4 &&
    new DataView(body.buffer, body.byteOffset, 4).getUint32(0, true) ===
      GLB_MAGIC;
  if (isGlb) {
    const chunks = parseGlbContainer(body, url);
    jsonBytes = chunks.json;
    binary = chunks.binary;
    if (chunks.unknownChunks > 0) {
      ignored.push(`${String(chunks.unknownChunks)} unknown GLB chunk(s)`);
    }
  }
  if (options.decodeText === undefined) {
    refuse(
      url,
      "json",
      "this runtime has no TextDecoder. Pass { decodeText } to createGltfLoader.",
    );
  }
  const text = options.decodeText(jsonBytes.slice().buffer);
  let parsed: unknown;
  try {
    // §96's depth and length guards run before any recursive consumer.
    parsed = parseUntrustedJson(text, `glTF document "${url}"`);
  } catch (error) {
    if (isFourError(error)) {
      throw error; // The §96 guard's own refusal, already precise.
    }
    throw new FourError(
      "ASSET_LOAD_FAILED",
      `Cannot load glTF "${url}": json: the body is not JSON.`,
      { context: { url, where: "json" }, cause: error },
    );
  }
  const document = asObject(parsed, url, "document");

  // --- asset + extensions ----------------------------------------------
  const asset = asObject(document["asset"], url, "asset");
  const version = asset["version"];
  if (typeof version !== "string" || !version.startsWith("2.")) {
    refuse(
      url,
      "asset.version",
      `expected a 2.x version; got ${String(version)}.`,
      {
        found: version,
      },
    );
  }
  const supportsExtension = (entry: unknown): boolean =>
    entry === INSTANCING_EXTENSION ||
    (isMeshoptExtension(entry) && Boolean(options.meshoptDecoder?.supported)) ||
    entry === QUANTIZATION_EXTENSION ||
    entry === UV_TRANSFORM_EXTENSION ||
    entry === VARIANTS ||
    entry === LIGHTS_EXTENSION ||
    entry === DIFFUSE_ROUGHNESS_EXTENSION ||
    entry === BUMP_EXTENSION ||
    entry === DIFFUSE_TRANSMISSION_EXTENSION ||
    entry === ANISOTROPY_EXTENSION ||
    entry === IRIDESCENCE_EXTENSION ||
    entry === SHEEN_EXTENSION ||
    entry === SPECULAR_EXTENSION ||
    entry === UNLIT_EXTENSION ||
    entry === DISPERSION_EXTENSION ||
    entry === VOLUME_EXTENSION ||
    entry === TRANSMISSION_EXTENSION ||
    entry === CLEARCOAT_EXTENSION ||
    entry === IOR_EXTENSION ||
    entry === EMISSION_EXTENSION ||
    (entry === "KHR_gaussian_splatting" &&
      options.gaussianSplats !== undefined) ||
    (entry === DRACO_EXTENSION && options.dracoDecoder !== undefined) ||
    (entry === WEBP_EXTENSION && options.decodeWebp !== undefined) ||
    (entry === AVIF_EXTENSION && options.decodeAvif !== undefined) ||
    (entry === BASISU_EXTENSION && options.basisTranscoder !== undefined);
  const required = document["extensionsRequired"];
  if (required !== undefined) {
    const list = asArray(required, url, "extensionsRequired");
    const unsupported = list.filter((entry) => !supportsExtension(entry));
    if (unsupported.length > 0) {
      refuse(
        url,
        "extensionsRequired",
        `the document requires extension(s) ${unsupported.map(String).join(", ")}; ` +
          "the enabled loader cannot decode those extensions" +
          (unsupported.includes(DRACO_EXTENSION)
            ? " (supply GltfLoaderOptions.dracoDecoder for Draco)."
            : unsupported.includes(BASISU_EXTENSION)
              ? " (supply GltfLoaderOptions.basisTranscoder for KHR_texture_basisu)."
              : "."),
        { extensions: unsupported.map(String) },
      );
    }
  }

  const used = document["extensionsUsed"];
  const variantPath = "extensions." + VARIANTS;
  const variantRoot =
    document["extensions"] === undefined
      ? undefined
      : asObject(document["extensions"], url, "extensions")[VARIANTS];
  const materialVariants: string[] = [];
  if (
    variantRoot !== undefined ||
    (Array.isArray(used) && used.includes(VARIANTS)) ||
    (Array.isArray(required) && required.includes(VARIANTS))
  ) {
    const variants = asArray(
      asObject(variantRoot, url, variantPath)["variants"],
      url,
      variantPath + ".variants",
    );
    if (!variants.length)
      refuse(url, variantPath, "Expected at least one material variant.");
    const seen = new Set<string>();
    for (const [i, value] of variants.entries()) {
      const path = variantPath + ".variants[" + String(i) + "]";
      const name = asObject(value, url, path)["name"];
      if (typeof name !== "string" || seen.has(name))
        refuse(url, path + ".name", "Expected a unique variant name.");
      seen.add(name);
      materialVariants.push(name);
    }
  }
  const context: ParseContext = {
    document,
    readFloatAccessor(index) {
      const accessor = context.accessors[index];
      if (!accessor)
        throw new RangeError(`Unknown glTF accessor ${String(index)}.`);
      return {
        array: readFloats(
          context,
          index,
          [accessor.type],
          "quantized",
          `accessors[${String(index)}]`,
        ),
        itemSize: TYPE_COMPONENTS[accessor.type],
      };
    },
    quantized:
      (Array.isArray(used) && used.includes(QUANTIZATION_EXTENSION)) ||
      (Array.isArray(required) && required.includes(QUANTIZATION_EXTENSION)),
    remainingSparseBytes: options.maximumSparseBytes,
    remainingAccessorBytes: options.maximumAccessorBytes,
    remainingAssemblyBytes: options.maximumBytes,
    url,
    views: [],
    accessors: [],
    ignored,
    gaussianSplats: options.gaussianSplats,
    draco: options.dracoDecoder,
  };

  if (used !== undefined) {
    const ignoredExtensions = asArray(used, url, "extensionsUsed").filter(
      (entry) => !supportsExtension(entry),
    );
    if (ignoredExtensions.length)
      ignore(
        context,
        `extensionsUsed (${ignoredExtensions.map(String).join(", ")})`,
      );
  }
  const cameras = collection(document, "cameras", url).map((value, i) =>
    parseCamera(value, url, i),
  );

  // --- buffers → views → accessors (structure first, reads later) ------
  const bufferRecords = collection(document, "buffers", url).map((value, i) =>
    asObject(value, url, `buffers[${i}]`),
  );
  const lengths = bufferRecords.map((record, i) =>
    bufferLength(record, i, url),
  );
  const buffers = new Map<number, Uint8Array>();
  async function loadBuffer(i: number) {
    let bytes = buffers.get(i);
    if (!bytes) {
      bytes = await resolveBuffer(
        bufferRecords[i],
        i,
        binary,
        url,
        options,
        lengths[i],
      );
      buffers.set(i, bytes);
    }
    return bytes;
  }
  const usesMeshopt =
    (Array.isArray(used) && used.some(isMeshoptExtension)) ||
    (Array.isArray(required) && required.some(isMeshoptExtension));
  if (!usesMeshopt)
    for (let i = 0; i < bufferRecords.length; i++) await loadBuffer(i);
  const viewRecords = collection(document, "bufferViews", url);
  const decoded =
    usesMeshopt && options.meshoptDecoder?.supported
      ? await meshoptViews(
          url,
          viewRecords,
          bufferRecords,
          loadBuffer,
          options.meshoptDecoder,
          options.maximumDecodedBytes ?? options.maximumBytes,
          required,
          binary !== null,
        )
      : undefined;
  const views = context.views as ViewRecord[];
  for (let i = 0; i < viewRecords.length; i += 1) {
    const where = `bufferViews[${String(i)}]`;
    const record = asObject(viewRecords[i], url, where);
    const buffer = requiredIndex(
      record["buffer"],
      lengths.length,
      url,
      `${where}.buffer`,
    );
    const byteOffset = optionalNumber(record, "byteOffset", 0, url, where);
    const byteLength = record["byteLength"];
    if (
      typeof byteLength !== "number" ||
      !Number.isInteger(byteLength) ||
      byteLength < 1
    ) {
      refuse(url, `${where}.byteLength`, "expected a positive integer.", {
        found: byteLength,
      });
    }
    if (
      !Number.isInteger(byteOffset) ||
      byteOffset < 0 ||
      byteOffset + byteLength > lengths[buffer]
    ) {
      refuse(
        url,
        where,
        `spans bytes ${String(byteOffset)}…${String(byteOffset + byteLength)} of a ${String(lengths[buffer])}-byte buffer (§96 bounds checking).`,
        {
          byteOffset,
          byteLength,
          bufferByteLength: lengths[buffer],
        },
      );
    }
    let byteStride: number | null = null;
    const strideValue = record["byteStride"];
    if (strideValue !== undefined) {
      if (
        typeof strideValue !== "number" ||
        !Number.isInteger(strideValue) ||
        strideValue < 4 ||
        strideValue > 252 ||
        strideValue % 4 !== 0
      ) {
        refuse(
          url,
          `${where}.byteStride`,
          "expected a multiple of 4 between 4 and 252.",
          { found: strideValue },
        );
      }
      byteStride = strideValue;
    }
    views.push({
      hasTarget: record["target"] !== undefined,
      bytes:
        decoded?.get(i) ??
        (await loadBuffer(buffer)).subarray(
          byteOffset,
          byteOffset + byteLength,
        ),
      byteStride,
    });
  }

  const accessorRecords = collection(document, "accessors", url);
  const accessors = context.accessors as AccessorRecord[];
  for (let i = 0; i < accessorRecords.length; i += 1) {
    const where = `accessors[${String(i)}]`;
    const record = asObject(accessorRecords[i], url, where);
    const viewValue = record["bufferView"];
    if (viewValue === undefined && record["byteOffset"] !== undefined)
      refuse(url, where, "accessor byteOffset requires a base bufferView.");
    const view =
      viewValue === undefined
        ? -1
        : requiredIndex(viewValue, views.length, url, `${where}.bufferView`);
    const byteOffset = optionalNumber(record, "byteOffset", 0, url, where);
    if (!Number.isInteger(byteOffset) || byteOffset < 0) {
      refuse(url, `${where}.byteOffset`, "expected a non-negative integer.", {
        found: byteOffset,
      });
    }
    const componentType = record["componentType"];
    if (
      typeof componentType !== "number" ||
      COMPONENT_BYTES[componentType] === undefined
    ) {
      refuse(
        url,
        `${where}.componentType`,
        `unknown component type ${String(componentType)}.`,
        {
          found: componentType,
        },
      );
    }
    const count = record["count"];
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1) {
      refuse(url, `${where}.count`, "expected a positive integer.", {
        found: count,
      });
    }
    const type = record["type"];
    if (typeof type !== "string" || !Object.hasOwn(TYPE_COMPONENTS, type)) {
      refuse(url, `${where}.type`, `unknown accessor type ${String(type)}.`, {
        found: type,
      });
    }
    let sparse: SparseOverlay | undefined;
    if (record["sparse"] !== undefined) {
      if (
        view >= 0 &&
        (byteOffset % COMPONENT_BYTES[componentType] !== 0 ||
          (views[view].bytes.byteOffset + byteOffset) %
            (type.startsWith("MAT") ? 4 : COMPONENT_BYTES[componentType]) !==
            0)
      )
        refuse(url, where, "sparse accessor base is misaligned.");
      sparse = parseSparseOverlay(
        context,
        record["sparse"],
        type,
        componentType,
        count,
        where + ".sparse",
      );
    }
    accessors.push({
      sparse,
      view,
      byteOffset,
      componentType,
      count,
      type,
      normalized: record["normalized"] === true,
    });
  }

  // --- samplers, images, textures, materials ---------------------------
  const samplerRecords = collection(document, "samplers", url);
  const samplers: {
    filter: TextureFilterMode;
    minFilter?: TextureMinFilterMode;
    wrap: TextureWrapMode;
    wrapT?: TextureWrapMode;
  }[] = [];
  for (let i = 0; i < samplerRecords.length; i += 1) {
    const where = `samplers[${String(i)}]`;
    const record = asObject(samplerRecords[i], url, where);
    const magValue = record["magFilter"];
    const filter = filterOf(
      typeof magValue === "number" ? magValue : null,
      url,
      `${where}.magFilter`,
    );
    const minValue = record["minFilter"];
    const minFilter =
      typeof minValue === "number" ? MIN_FILTERS.get(minValue) : undefined;
    if (minValue !== undefined && minFilter === undefined) {
      refuse(
        url,
        `${where}.minFilter`,
        "expected 9728, 9729, or a mip-selecting value.",
        { found: minValue },
      );
    }
    const wrapSValue = record["wrapS"];
    const wrapTValue = record["wrapT"];
    const wrapS = wrapOf(
      typeof wrapSValue === "number" ? wrapSValue : 10497,
      url,
      `${where}.wrapS`,
    );
    const wrapT = wrapOf(
      typeof wrapTValue === "number" ? wrapTValue : 10497,
      url,
      `${where}.wrapT`,
    );
    samplers.push({ filter, minFilter, wrap: wrapS, wrapT });
  }

  const imageRecords = collection(document, "images", url);
  const textureRecords = collection(document, "textures", url);
  interface TextureRef {
    /** Core image, used when no supported extension supplies an image. */
    readonly source: number | null;
    /** `KHR_texture_basisu` KTX2 image, kept only with a transcoder. */
    readonly basis: number | null;
    readonly sampler: number | null;
    readonly raster?: {
      image: number;
      decode: TexelDecodeLike;
      probe: TexelProbeLike;
    };
    readonly declared: string[];
  }
  const textureRefs: TextureRef[] = [];
  for (let i = 0; i < textureRecords.length; i += 1) {
    const where = `textures[${String(i)}]`;
    const record = asObject(textureRecords[i], url, where);
    const sourceValue = record["source"];
    let basis: number | null = null;
    let raster: TextureRef["raster"];
    const declared: string[] = [];
    const extensionsValue = record["extensions"];
    if (extensionsValue !== undefined) {
      const extensions = asObject(extensionsValue, url, `${where}.extensions`);
      for (const [extension, decode, probe] of [
        [WEBP_EXTENSION, options.decodeWebp, probeWebp],
        [AVIF_EXTENSION, options.decodeAvif, probeAvif],
      ] as const) {
        if (extensions[extension] === undefined) continue;
        declared.push(extension);
        const at = where + ".extensions." + extension;
        const entry = asObject(extensions[extension], url, at);
        const image = requiredIndex(
          entry["source"],
          imageRecords.length,
          url,
          at + ".source",
        );
        if (decode && !raster) raster = { image, decode, probe };
      }
      const basisValue = extensions[BASISU_EXTENSION];
      if (basisValue !== undefined) {
        declared.push(BASISU_EXTENSION);
        const basisWhere = `${where}.extensions.${BASISU_EXTENSION}`;
        const basisRecord = asObject(basisValue, url, basisWhere);
        basis = requiredIndex(
          basisRecord["source"],
          imageRecords.length,
          url,
          `${basisWhere}.source`,
        );
      }
    }
    if (sourceValue === undefined && !declared.length) {
      refuse(url, where, "a texture without an image source is refused.");
    }
    textureRefs.push({
      source:
        sourceValue === undefined
          ? null
          : requiredIndex(
              sourceValue,
              imageRecords.length,
              url,
              `${where}.source`,
            ),
      basis: options.basisTranscoder === undefined ? null : basis,
      sampler: optionalIndex(record, "sampler", samplers.length, url, where),
      raster,
      declared,
    });
  }

  /** Reads one textureInfo and records its effective coordinate set after any extension override. */
  const textureInfo = (
    value: unknown,
    where: string,
    slot: GltfTextureSlot,
    coordinates: Partial<Record<GltfTextureSlot, number>>,
    transforms: Partial<Record<GltfTextureSlot, GltfTextureTransform>>,
  ): number => {
    const record = asObject(value, url, where);
    const index = requiredIndex(
      record["index"],
      textureRefs.length,
      url,
      `${where}.index`,
    );
    let texCoord = optionalNumber(record, "texCoord", 0, url, where);
    if (record["extensions"] !== undefined) {
      const extensions = asObject(
        record["extensions"],
        url,
        where + ".extensions",
      );
      const extension = extensions[UV_TRANSFORM_EXTENSION];
      if (extension !== undefined) {
        const path = where + ".extensions." + UV_TRANSFORM_EXTENSION;
        const transform = asObject(extension, url, path);
        const offset = optionalTuple(transform, "offset", 2, [0, 0], url, path);
        const scale = optionalTuple(transform, "scale", 2, [1, 1], url, path);
        transforms[slot] = {
          offset: [offset[0], offset[1]],
          scale: [scale[0], scale[1]],
          rotation: optionalNumber(transform, "rotation", 0, url, path),
        };
        texCoord = optionalNumber(transform, "texCoord", texCoord, url, path);
      }
    }
    if (!Number.isSafeInteger(texCoord) || texCoord < 0)
      refuse(
        url,
        where + ".texCoord",
        "Expected a nonnegative integer texture coordinate set.",
      );
    coordinates[slot] = texCoord;
    return index;
  };

  const materialRecords = collection(document, "materials", url);
  const materialCoordinates: Partial<Record<GltfTextureSlot, number>>[] = [];
  const materials: GltfMaterialRecord[] = [];
  const referencedTextures = new Set<number>();
  const textureColorSpace = new Map<number, "srgb" | "linear">();
  const referenceTexture = (index: number, space: "srgb" | "linear"): void => {
    referencedTextures.add(index);
    if (space === "srgb" || !textureColorSpace.has(index)) {
      textureColorSpace.set(index, space);
    }
  };
  for (let i = 0; i < materialRecords.length; i += 1) {
    const where = `materials[${String(i)}]`;
    const record = asObject(materialRecords[i], url, where);
    const ignoredTextures: string[] = [];
    const coordinates: Partial<Record<GltfTextureSlot, number>> = {};
    materialCoordinates.push(coordinates);
    const transforms: Partial<Record<GltfTextureSlot, GltfTextureTransform>> =
      {};
    let baseColor: readonly number[] = [1, 1, 1, 1];
    let metalness = 1;
    let roughness = 1;
    let baseColorTexture: number | null = null;
    let metallicRoughnessTexture: number | null = null;
    let emissiveTexture: number | null = null;
    let normalTexture: number | null = null;
    let occlusionTexture: number | null = null;
    let normalScale = 1;
    let heightMapped = false;
    let occlusionStrength = 1;
    const pbrValue = record["pbrMetallicRoughness"];
    if (pbrValue !== undefined) {
      const pbr = asObject(pbrValue, url, `${where}.pbrMetallicRoughness`);
      const pbrWhere = `${where}.pbrMetallicRoughness`;
      baseColor = optionalTuple(
        pbr,
        "baseColorFactor",
        4,
        baseColor,
        url,
        pbrWhere,
      );
      metalness = optionalNumber(pbr, "metallicFactor", 1, url, pbrWhere);
      roughness = optionalNumber(pbr, "roughnessFactor", 1, url, pbrWhere);
      if (pbr["baseColorTexture"] !== undefined) {
        baseColorTexture = textureInfo(
          pbr["baseColorTexture"],
          `${pbrWhere}.baseColorTexture`,
          "baseColorTexture",
          coordinates,
          transforms,
        );
        referenceTexture(baseColorTexture, "srgb");
      }
      if (pbr["metallicRoughnessTexture"] !== undefined) {
        metallicRoughnessTexture = textureInfo(
          pbr["metallicRoughnessTexture"],
          `${pbrWhere}.metallicRoughnessTexture`,
          "metallicRoughnessTexture",
          coordinates,
          transforms,
        );
        referenceTexture(metallicRoughnessTexture, "linear");
      }
    }
    for (const slot of ["normalTexture", "occlusionTexture"] as const) {
      if (record[slot] !== undefined) {
        const index = textureInfo(
          record[slot],
          `${where}.${slot}`,
          slot,
          coordinates,
          transforms,
        );
        const info = asObject(record[slot], url, `${where}.${slot}`);
        const parameter = slot === "normalTexture" ? "scale" : "strength";
        const factor = optionalNumber(
          info,
          parameter,
          1,
          url,
          `${where}.${slot}`,
        );
        if (slot === "normalTexture") {
          normalTexture = index;
          normalScale = factor;
        } else {
          occlusionTexture = index;
          occlusionStrength = factor;
        }
        referenceTexture(index, "linear");
      }
    }
    if (record["emissiveTexture"] !== undefined) {
      emissiveTexture = textureInfo(
        record["emissiveTexture"],
        `${where}.emissiveTexture`,
        "emissiveTexture",
        coordinates,
        transforms,
      );
      referenceTexture(emissiveTexture, "srgb");
    }
    const emissive = optionalTuple(
      record,
      "emissiveFactor",
      3,
      [0, 0, 0],
      url,
      where,
    );
    let unlit = false;
    let ior: number | undefined;
    let specularIntensity: number | undefined,
      specularColor: readonly [number, number, number] | undefined;
    let specularTexture: number | null = null,
      specularColorTexture: number | null = null;
    let anisotropy: number | undefined,
      anisotropyRotation = 0,
      anisotropyTexture: number | null = null;
    let iridescence: number | undefined;
    let iridescenceIOR = 1.3;
    let iridescenceThicknessRange: readonly [number, number] = [100, 400];
    let iridescenceTexture: number | null = null,
      iridescenceThicknessTexture: number | null = null;
    let sheenColor: readonly [number, number, number] | undefined;
    let sheenRoughness = 0;
    let sheenColorTexture: number | null = null,
      sheenRoughnessTexture: number | null = null;
    let thickness: number | undefined;
    let attenuationDistance: number | undefined;
    let attenuationColor: readonly [number, number, number] | undefined;
    let thicknessTexture: number | null = null;
    let diffuseRoughness: number | undefined;
    let diffuseRoughnessTexture: number | null = null;
    let dispersion: number | undefined;
    let diffuseTransmission: number | undefined,
      diffuseTransmissionColor: [number, number, number] | undefined;
    let diffuseTransmissionTexture: number | null = null,
      diffuseTransmissionColorTexture: number | null = null;
    let transmission: number | undefined;
    let transmissionTexture: number | null = null;
    let clearcoat: number | undefined, clearcoatRoughness: number | undefined;
    const coatMaps: Partial<Record<GltfTextureSlot, number>> = {};
    let clearcoatNormalScale = 1;
    let emissiveStrength = 1;
    if (record["extensions"] !== undefined) {
      const extensions = asObject(
        record["extensions"],
        url,
        where + ".extensions",
      );
      if (extensions[BUMP_EXTENSION] !== undefined) {
        const at = where + ".extensions." + BUMP_EXTENSION;
        const ext = asObject(extensions[BUMP_EXTENSION], url, at);
        const factor = optionalNumber(ext, "bumpFactor", 1, url, at);
        if (normalTexture === null && ext["bumpTexture"] !== undefined) {
          normalTexture = textureInfo(
            ext["bumpTexture"],
            at + ".bumpTexture",
            "normalTexture",
            coordinates,
            transforms,
          );
          referenceTexture(normalTexture, "linear");
          heightMapped = true;
          normalScale = factor;
        }
      }
      if (extensions[DIFFUSE_TRANSMISSION_EXTENSION] !== undefined) {
        const at = where + ".extensions." + DIFFUSE_TRANSMISSION_EXTENSION;
        const ext = asObject(
          extensions[DIFFUSE_TRANSMISSION_EXTENSION],
          url,
          at,
        );
        diffuseTransmission = optionalNumber(
          ext,
          "diffuseTransmissionFactor",
          0,
          url,
          at,
        );
        const c = optionalTuple(
          ext,
          "diffuseTransmissionColorFactor",
          3,
          [1, 1, 1],
          url,
          at,
        );
        if ([diffuseTransmission, ...c].some((v) => v < 0 || v > 1))
          refuse(url, at, "Diffuse transmission factors must be in [0,1].");
        diffuseTransmissionColor = [c[0], c[1], c[2]];
        for (const slot of [
          "diffuseTransmissionTexture",
          "diffuseTransmissionColorTexture",
        ] as const) {
          if (ext[slot] === undefined) continue;
          const index = textureInfo(
            ext[slot],
            at + "." + slot,
            slot,
            coordinates,
            transforms,
          );
          if (slot === "diffuseTransmissionTexture") {
            diffuseTransmissionTexture = index;
            referenceTexture(index, "linear");
          } else {
            diffuseTransmissionColorTexture = index;
            referenceTexture(index, "srgb");
          }
        }
      }
      if (extensions[ANISOTROPY_EXTENSION] !== undefined) {
        const at = where + ".extensions." + ANISOTROPY_EXTENSION;
        const ext = asObject(extensions[ANISOTROPY_EXTENSION], url, at);
        anisotropy = optionalNumber(ext, "anisotropyStrength", 0, url, at);
        anisotropyRotation = optionalNumber(
          ext,
          "anisotropyRotation",
          0,
          url,
          at,
        );
        if (anisotropy < 0 || anisotropy > 1)
          refuse(url, at, "Anisotropy strength must be in [0,1].");
        if (ext["anisotropyTexture"] !== undefined) {
          anisotropyTexture = textureInfo(
            ext["anisotropyTexture"],
            at + ".anisotropyTexture",
            "anisotropyTexture",
            coordinates,
            transforms,
          );
          referenceTexture(anisotropyTexture, "linear");
        }
      }
      if (extensions[IRIDESCENCE_EXTENSION] !== undefined) {
        const at = where + ".extensions." + IRIDESCENCE_EXTENSION;
        const ext = asObject(extensions[IRIDESCENCE_EXTENSION], url, at);
        iridescence = optionalNumber(ext, "iridescenceFactor", 0, url, at);
        iridescenceIOR = optionalNumber(ext, "iridescenceIor", 1.3, url, at);
        const min = optionalNumber(
          ext,
          "iridescenceThicknessMinimum",
          100,
          url,
          at,
        );
        const max = optionalNumber(
          ext,
          "iridescenceThicknessMaximum",
          400,
          url,
          at,
        );
        if (
          iridescence < 0 ||
          iridescence > 1 ||
          iridescenceIOR < 1 ||
          min < 0 ||
          max < min
        )
          refuse(
            url,
            at,
            "Invalid iridescence factor, film IOR or film thickness range.",
          );
        iridescenceThicknessRange = [min, max];
        for (const slot of [
          "iridescenceTexture",
          "iridescenceThicknessTexture",
        ] as const) {
          if (ext[slot] === undefined) continue;
          const index = textureInfo(
            ext[slot],
            at + "." + slot,
            slot,
            coordinates,
            transforms,
          );
          referenceTexture(index, "linear");
          if (slot === "iridescenceTexture") iridescenceTexture = index;
          else iridescenceThicknessTexture = index;
        }
      }
      if (extensions[SHEEN_EXTENSION] !== undefined) {
        const at = where + ".extensions." + SHEEN_EXTENSION;
        const ext = asObject(extensions[SHEEN_EXTENSION], url, at);
        const rgb = optionalTuple(
          ext,
          "sheenColorFactor",
          3,
          [0, 0, 0],
          url,
          at,
        );
        sheenRoughness = optionalNumber(
          ext,
          "sheenRoughnessFactor",
          0,
          url,
          at,
        );
        if ([...rgb, sheenRoughness].some((v) => v < 0 || v > 1))
          refuse(url, at, "Sheen factors must be in [0,1].");
        sheenColor = [rgb[0], rgb[1], rgb[2]];
        for (const key of [
          "sheenColorTexture",
          "sheenRoughnessTexture",
        ] as const) {
          if (ext[key] === undefined) continue;
          const index = textureInfo(
            ext[key],
            at + "." + key,
            key,
            coordinates,
            transforms,
          );
          referenceTexture(
            index,
            key === "sheenColorTexture" ? "srgb" : "linear",
          );
          if (key === "sheenColorTexture") sheenColorTexture = index;
          else sheenRoughnessTexture = index;
        }
      }
      if (extensions[SPECULAR_EXTENSION] !== undefined) {
        const at = where + ".extensions." + SPECULAR_EXTENSION;
        const spec = asObject(extensions[SPECULAR_EXTENSION], url, at);
        specularIntensity = optionalNumber(spec, "specularFactor", 1, url, at);
        const tint = optionalTuple(
          spec,
          "specularColorFactor",
          3,
          [1, 1, 1],
          url,
          at,
        );
        if (
          specularIntensity < 0 ||
          specularIntensity > 1 ||
          tint.some((v) => v < 0)
        )
          refuse(
            url,
            at,
            "Specular strength must be in [0,1] and tint must be nonnegative.",
          );
        specularColor = [tint[0], tint[1], tint[2]];
        for (const slot of [
          "specularTexture",
          "specularColorTexture",
        ] as const) {
          if (spec[slot] === undefined) continue;
          const index = textureInfo(
            spec[slot],
            at + "." + slot,
            slot,
            coordinates,
            transforms,
          );
          referenceTexture(
            index,
            slot === "specularTexture" ? "linear" : "srgb",
          );
          if (slot === "specularTexture") specularTexture = index;
          else specularColorTexture = index;
        }
      }
      if (extensions[UNLIT_EXTENSION] !== undefined) {
        asObject(
          extensions[UNLIT_EXTENSION],
          url,
          where + ".extensions." + UNLIT_EXTENSION,
        );
        unlit = true;
      }
      if (extensions[DIFFUSE_ROUGHNESS_EXTENSION] !== undefined) {
        const at = where + ".extensions." + DIFFUSE_ROUGHNESS_EXTENSION;
        const ext = asObject(extensions[DIFFUSE_ROUGHNESS_EXTENSION], url, at);
        diffuseRoughness = optionalNumber(
          ext,
          "diffuseRoughnessFactor",
          0,
          url,
          at,
        );
        if (diffuseRoughness < 0 || diffuseRoughness > 1)
          refuse(url, at, "Diffuse roughness must be between zero and one.");
        const slot = "diffuseRoughnessTexture";
        if (ext[slot] !== undefined) {
          diffuseRoughnessTexture = textureInfo(
            ext[slot],
            at + "." + slot,
            slot,
            coordinates,
            transforms,
          );
          referenceTexture(diffuseRoughnessTexture, "linear");
        }
      }
      if (extensions[DISPERSION_EXTENSION] !== undefined) {
        const at = where + ".extensions." + DISPERSION_EXTENSION;
        const ext = asObject(extensions[DISPERSION_EXTENSION], url, at);
        dispersion = optionalNumber(ext, "dispersion", 0, url, at);
        if (dispersion < 0) refuse(url, at, "Dispersion must be nonnegative.");
      }
      if (extensions[VOLUME_EXTENSION] !== undefined) {
        const at = where + ".extensions." + VOLUME_EXTENSION;
        const ext = asObject(extensions[VOLUME_EXTENSION], url, at);
        thickness = optionalNumber(ext, "thicknessFactor", 0, url, at);
        attenuationDistance = optionalNumber(
          ext,
          "attenuationDistance",
          Infinity,
          url,
          at,
        );
        const tint = optionalTuple(
          ext,
          "attenuationColor",
          3,
          [1, 1, 1],
          url,
          at,
        );
        if (
          thickness < 0 ||
          attenuationDistance <= 0 ||
          tint.some((c) => c < 0 || c > 1)
        )
          refuse(
            url,
            at,
            "Invalid volume thickness, attenuation distance or color.",
          );
        attenuationColor = [tint[0], tint[1], tint[2]];
        if (ext.thicknessTexture !== undefined) {
          thicknessTexture = textureInfo(
            ext.thicknessTexture,
            at + ".thicknessTexture",
            "thicknessTexture",
            coordinates,
            transforms,
          );
          referenceTexture(thicknessTexture, "linear");
        }
      }
      if (extensions[TRANSMISSION_EXTENSION] !== undefined) {
        const at = where + ".extensions." + TRANSMISSION_EXTENSION;
        const ext = asObject(extensions[TRANSMISSION_EXTENSION], url, at);
        transmission = optionalNumber(ext, "transmissionFactor", 0, url, at);
        if (transmission < 0 || transmission > 1)
          refuse(url, at, "Transmission must be in [0,1].");
        if (ext.transmissionTexture !== undefined) {
          transmissionTexture = textureInfo(
            ext.transmissionTexture,
            at + ".transmissionTexture",
            "transmissionTexture",
            coordinates,
            transforms,
          );
          referenceTexture(transmissionTexture, "linear");
        }
      }
      if (extensions[CLEARCOAT_EXTENSION] !== undefined) {
        const at = where + ".extensions." + CLEARCOAT_EXTENSION;
        const coat = asObject(extensions[CLEARCOAT_EXTENSION], url, at);
        clearcoat = optionalNumber(coat, "clearcoatFactor", 0, url, at);
        clearcoatRoughness = optionalNumber(
          coat,
          "clearcoatRoughnessFactor",
          0,
          url,
          at,
        );
        if (
          clearcoat < 0 ||
          clearcoat > 1 ||
          clearcoatRoughness < 0 ||
          clearcoatRoughness > 1
        )
          refuse(url, at, "Clearcoat factors must be in [0,1].");
        for (const key of [
          "clearcoatTexture",
          "clearcoatRoughnessTexture",
          "clearcoatNormalTexture",
        ] as const) {
          if (coat[key] === undefined) continue;
          const path = at + "." + key;
          const index = textureInfo(
            coat[key],
            path,
            key,
            coordinates,
            transforms,
          );
          coatMaps[key] = index;
          referenceTexture(index, "linear");
          if (key === "clearcoatNormalTexture")
            clearcoatNormalScale = optionalNumber(
              asObject(coat[key], url, path),
              "scale",
              1,
              url,
              path,
            );
        }
      }
      if (extensions[IOR_EXTENSION] !== undefined) {
        const path = where + ".extensions." + IOR_EXTENSION;
        ior = optionalNumber(
          asObject(extensions[IOR_EXTENSION], url, path),
          "ior",
          1.5,
          url,
          path,
        );
        if (ior !== 0 && ior < 1)
          refuse(url, path, "ior must be zero or at least 1.");
      }
      if (extensions[EMISSION_EXTENSION] !== undefined) {
        const path = where + ".extensions." + EMISSION_EXTENSION;
        emissiveStrength = optionalNumber(
          asObject(extensions[EMISSION_EXTENSION], url, path),
          "emissiveStrength",
          1,
          url,
          path,
        );
        if (
          emissiveStrength < 0 ||
          emissive.some(
            (channel) => !Number.isFinite(channel * emissiveStrength),
          )
        ) {
          refuse(
            url,
            path,
            "emissiveStrength must produce finite emission and be nonnegative.",
          );
        }
      }
    }
    const alphaMode = record["alphaMode"] ?? "OPAQUE";
    if (
      alphaMode !== "OPAQUE" &&
      alphaMode !== "BLEND" &&
      alphaMode !== "MASK"
    ) {
      const label = typeof alphaMode === "string" ? alphaMode : "(non-string)";
      refuse(
        url,
        `${where}.alphaMode`,
        `alphaMode ${label} is refused by name — expected OPAQUE, MASK, or BLEND.`,
        { found: alphaMode },
      );
    }
    const alphaCutoff = optionalNumber(record, "alphaCutoff", 0.5, url, where);
    if (alphaCutoff < 0)
      refuse(url, `${where}.alphaCutoff`, "must be non-negative.");
    // An extension-only texture with no applicable decoder has no usable
    // image: drop the slot and record it, as the fallback-less spec demands.
    const usable = (slot: string, index: number | null): number | null => {
      if (index === null) {
        return null;
      }
      const ref = textureRefs[index];
      if (ref.source === null && ref.basis === null && !ref.raster) {
        referencedTextures.delete(index);
        ignoredTextures.push(
          `${slot} (textures[${String(index)}]: ${ref.declared.join(", ")} without a configured decoder)`,
        );
        return null;
      }
      return index;
    };
    baseColorTexture = usable("baseColorTexture", baseColorTexture);
    metallicRoughnessTexture = usable(
      "metallicRoughnessTexture",
      metallicRoughnessTexture,
    );
    emissiveTexture = usable("emissiveTexture", emissiveTexture);
    normalTexture = usable("normalTexture", normalTexture);
    occlusionTexture = usable("occlusionTexture", occlusionTexture);
    const material: GltfMaterialRecord = {
      ...(Object.keys(transforms).length > 0
        ? { textureTransforms: transforms }
        : {}),
      name: nameOf(record, url, where),
      baseColor: [baseColor[0], baseColor[1], baseColor[2], baseColor[3]],
      metalness,
      roughness,
      ...(ior === undefined ? {} : { ior }),
      ...(specularIntensity === undefined
        ? {}
        : {
            specularIntensity,
            specularColor,
            specularTexture: usable("specularTexture", specularTexture),
            specularColorTexture: usable(
              "specularColorTexture",
              specularColorTexture,
            ),
          }),
      ...(diffuseTransmission === undefined
        ? {}
        : {
            diffuseTransmission,
            diffuseTransmissionColor,
            diffuseTransmissionTexture: usable(
              "diffuseTransmissionTexture",
              diffuseTransmissionTexture,
            ),
            diffuseTransmissionColorTexture: usable(
              "diffuseTransmissionColorTexture",
              diffuseTransmissionColorTexture,
            ),
          }),
      ...(anisotropy === undefined
        ? {}
        : {
            anisotropy,
            anisotropyRotation,
            anisotropyTexture: usable("anisotropyTexture", anisotropyTexture),
          }),
      ...(iridescence === undefined
        ? {}
        : {
            iridescence,
            iridescenceIOR,
            iridescenceThicknessRange,
            iridescenceTexture: usable(
              "iridescenceTexture",
              iridescenceTexture,
            ),
            iridescenceThicknessTexture: usable(
              "iridescenceThicknessTexture",
              iridescenceThicknessTexture,
            ),
          }),
      ...(sheenColor === undefined
        ? {}
        : {
            sheenColor,
            sheenRoughness,
            sheenColorTexture: usable("sheenColorTexture", sheenColorTexture),
            sheenRoughnessTexture: usable(
              "sheenRoughnessTexture",
              sheenRoughnessTexture,
            ),
          }),
      ...(diffuseRoughness === undefined
        ? {}
        : {
            diffuseRoughness,
            diffuseRoughnessTexture: usable(
              "diffuseRoughnessTexture",
              diffuseRoughnessTexture,
            ),
          }),
      ...(dispersion === undefined ? {} : { dispersion }),
      ...(thickness === undefined
        ? {}
        : {
            thickness,
            attenuationColor,
            attenuationDistance,
            thicknessTexture: usable("thicknessTexture", thicknessTexture),
          }),
      ...(transmission === undefined
        ? {}
        : {
            transmission,
            transmissionTexture: usable(
              "transmissionTexture",
              transmissionTexture,
            ),
          }),
      ...(clearcoat === undefined
        ? {}
        : {
            clearcoat,
            clearcoatRoughness,
            clearcoatNormalScale,
            clearcoatTexture: usable(
              "clearcoatTexture",
              coatMaps.clearcoatTexture ?? null,
            ),
            clearcoatRoughnessTexture: usable(
              "clearcoatRoughnessTexture",
              coatMaps.clearcoatRoughnessTexture ?? null,
            ),
            clearcoatNormalTexture: usable(
              "clearcoatNormalTexture",
              coatMaps.clearcoatNormalTexture ?? null,
            ),
          }),
      emissive: [
        emissive[0] * emissiveStrength,
        emissive[1] * emissiveStrength,
        emissive[2] * emissiveStrength,
      ],
      baseColorTexture,
      metallicRoughnessTexture,
      emissiveTexture,
      normalTexture,
      occlusionTexture,
      normalScale,
      ...(heightMapped ? { heightMapped } : {}),
      occlusionStrength,
      ...(unlit ? { unlit } : {}),
      transparent: alphaMode === "BLEND",
      ...(alphaMode === "MASK" ? { alphaCutoff } : {}),
      doubleSided: record["doubleSided"] === true,
      ignoredTextures,
    };
    const extras = extrasOf(record, url, where);
    materials.push(extras === undefined ? material : { ...material, extras });
  }

  // --- decode the referenced textures, ascending index order (§33) -----
  const textures: (GltfTexture | null)[] = new Array<GltfTexture | null>(
    textureRefs.length,
  ).fill(null);
  const wanted = [...referencedTextures].sort((a, b) => a - b);
  /** Texture index -> why a basisu-only texture was dropped (orientation). */
  const basisRejected = new Map<number, string>();
  // §96 aggregate: transcoded bytes across one document may not exceed the
  // working-memory budget (default 128 MiB, the transcoder's own default).
  const transcodeBudget = options.maximumWorkingBytes ?? 134217728;
  let transcodedBytes = 0;
  let decodedTextureBytes = 0;
  const loadImage = async (
    imageIndex: number,
  ): Promise<{ encoded: Uint8Array; textureUrl: string }> => {
    const imageWhere = `images[${String(imageIndex)}]`;
    const image = asObject(imageRecords[imageIndex], url, imageWhere);
    const uri = image["uri"];
    const viewValue = image["bufferView"];
    if (uri !== undefined && viewValue !== undefined) {
      refuse(
        url,
        imageWhere,
        "an image must carry a uri or a bufferView, not both.",
      );
    } else if (typeof uri === "string") {
      if (uri.startsWith("data:")) {
        const comma = uri.indexOf(",");
        if (comma === -1 || !uri.slice(0, comma).endsWith(";base64")) {
          refuse(
            url,
            `${imageWhere}.uri`,
            "only base64 data: URIs are supported.",
          );
        }
        return {
          encoded: decodeBase64(
            uri.slice(comma + 1),
            options.maximumBytes,
            url,
            `${imageWhere}.uri`,
          ),
          textureUrl: `${url}#${imageWhere}`,
        };
      }
      return {
        encoded: await fetchSubresource(uri, url, "image", imageWhere, options),
        textureUrl: resolveUri(options.resourceBase, uri),
      };
    } else if (viewValue !== undefined) {
      const view = requiredIndex(
        viewValue,
        views.length,
        url,
        `${imageWhere}.bufferView`,
      );
      return { encoded: views[view].bytes, textureUrl: `${url}#${imageWhere}` };
    }
    refuse(url, imageWhere, "an image needs a uri or a bufferView.");
  };
  for (const index of wanted) {
    const where = `textures[${String(index)}]`;
    const ref = textureRefs[index];
    const sampler =
      ref.sampler === null
        ? { filter: "linear" as const, wrap: "repeat" as const }
        : samplers[ref.sampler];
    if (ref.basis !== null && options.basisTranscoder !== undefined) {
      const candidate = await loadImage(ref.basis);
      // The loader flips TEXCOORD_0 (v -> 1 - v) to match the image tier's row
      // flip; block data cannot be flipped, so only a bottom-up ("ru") KTX2
      // matches that convention. A missing key counts as the KTX2 default "rd".
      const orientation =
        options.basisOrientation === "trust"
          ? "ru"
          : parseKtx2(candidate.encoded.slice().buffer, {
              ...(options.maximumWorkingBytes === undefined
                ? {}
                : { maximumWorkingBytes: options.maximumWorkingBytes }),
            }).orientation;
      if (orientation === "ru") {
        const remaining = transcodeBudget - transcodedBytes;
        if (remaining < 1) {
          refuse(
            url,
            where,
            "the document's transcoded textures exceed the working-memory budget (maximumWorkingBytes).",
            { limit: transcodeBudget },
          );
        }
        const transcoded = options.basisTranscoder(
          candidate.encoded.slice().buffer,
          {
            ...(options.supportedFormats === undefined
              ? {}
              : { supportedFormats: options.supportedFormats }),
            maximumDecodedBytes:
              options.maximumDecodedBytes === undefined
                ? remaining
                : Math.min(options.maximumDecodedBytes, remaining),
          },
        );
        transcodedBytes +=
          transcoded.levels === undefined
            ? (transcoded.data?.byteLength ?? 0)
            : transcoded.levels.reduce((sum, one) => sum + one.byteLength, 0);
        if (transcodedBytes > transcodeBudget) {
          refuse(
            url,
            where,
            "the document's transcoded textures exceed the working-memory budget (maximumWorkingBytes).",
            { limit: transcodeBudget, found: transcodedBytes },
          );
        }
        const needsMips = sampler.minFilter?.includes("-mipmap-") === true;
        const missingMips =
          needsMips && !transcoded.data && (transcoded.levels?.length ?? 0) < 2;
        if (missingMips) {
          ignore(context, where + ".minFilter (no compressed mip chain)");
        }
        textures[index] = {
          ...transcoded,
          colorSpace: textureColorSpace.get(index) ?? transcoded.colorSpace,
          filter: sampler.filter,
          minFilter: missingMips ? sampler.filter : sampler.minFilter,
          mipmaps: transcoded.data && needsMips ? true : transcoded.mipmaps,
          wrap: sampler.wrap,
          wrapT: sampler.wrapT,
        };
        continue;
      }
      if (ref.source === null && !ref.raster) {
        basisRejected.set(
          index,
          `textures[${String(index)}]: ${BASISU_EXTENSION}: KTX2 orientation '${orientation ?? "rd"}' would sample mirrored; re-encode with rows bottom-up or set basisOrientation`,
        );
        continue;
      }
    }
    const decoder = ref.raster?.decode ?? options.decodeTexture;
    if (decoder === undefined) {
      refuse(
        url,
        where,
        "a material samples this texture but the loader was built without a " +
          "decoder. Pass { decodeTexture } to createGltfLoader.",
      );
    }
    if (decodedTextureBytes >= options.maximumTextureBytes) {
      refuse(
        url,
        where,
        `the document's decoded textures exceed the ${String(options.maximumTextureBytes)}-byte maximumTextureBytes budget (§96).`,
        {
          limitName: "maximumTextureBytes",
          limit: options.maximumTextureBytes,
          observed: decodedTextureBytes,
        },
      );
    }
    const loaded = await loadImage(ref.raster?.image ?? (ref.source as number));
    // The landed texture tier does the decoding, the §96 decompression
    // bounds, the §7a row flip, and the finite-dimension checks — reused
    // whole through its own decode seam rather than restated.
    const decodeTexture = createTextureDecoder({
      decode: decoder,
      probe: ref.raster?.probe ?? options.probeTexture,
      requireProbe: ref.raster !== undefined,
      name: `${options.name}-texture`,
      colorSpace: textureColorSpace.get(index) ?? "srgb",
      filter: sampler.filter,
      minFilter: sampler.minFilter,
      wrap: sampler.wrap,
      wrapT: sampler.wrapT,
      maximumDecodedBytes: options.maximumDecodedBytes,
      maximumExpansionRatio: options.maximumExpansionRatio,
      maximumWorkingBytes: options.maximumWorkingBytes,
    });
    const texture = await decodeTexture(
      loaded.encoded.slice().buffer,
      loaded.textureUrl,
    );
    decodedTextureBytes += texture.data.byteLength;
    textures[index] = texture;
  }
  if (basisRejected.size > 0) {
    // Drop every material slot that pointed at a rejected basisu-only texture.
    for (let m = 0; m < materials.length; m += 1) {
      const material = materials[m];
      const dropped: string[] = [];
      const drop = (slot: string, index: number | null): number | null => {
        if (index === null) {
          return null;
        }
        const reason = basisRejected.get(index);
        if (reason === undefined) {
          return index;
        }
        dropped.push(`${slot} (${reason})`);
        return null;
      };
      const next = {
        ...material,
        baseColorTexture: drop("baseColorTexture", material.baseColorTexture),
        metallicRoughnessTexture: drop(
          "metallicRoughnessTexture",
          material.metallicRoughnessTexture,
        ),
        emissiveTexture: drop("emissiveTexture", material.emissiveTexture),
        normalTexture: drop("normalTexture", material.normalTexture),
        occlusionTexture: drop("occlusionTexture", material.occlusionTexture),
        ...(material.diffuseRoughness === undefined
          ? {}
          : {
              diffuseRoughnessTexture: drop(
                "diffuseRoughnessTexture",
                material.diffuseRoughnessTexture ?? null,
              ),
            }),
        ...(material.diffuseTransmission === undefined
          ? {}
          : {
              diffuseTransmissionTexture: drop(
                "diffuseTransmissionTexture",
                material.diffuseTransmissionTexture ?? null,
              ),
              diffuseTransmissionColorTexture: drop(
                "diffuseTransmissionColorTexture",
                material.diffuseTransmissionColorTexture ?? null,
              ),
            }),
        ...(material.anisotropy === undefined
          ? {}
          : {
              anisotropyTexture: drop(
                "anisotropyTexture",
                material.anisotropyTexture ?? null,
              ),
            }),
        ...(material.iridescence === undefined
          ? {}
          : {
              iridescenceTexture: drop(
                "iridescenceTexture",
                material.iridescenceTexture ?? null,
              ),
              iridescenceThicknessTexture: drop(
                "iridescenceThicknessTexture",
                material.iridescenceThicknessTexture ?? null,
              ),
            }),
        ...(material.sheenColor === undefined
          ? {}
          : {
              sheenColorTexture: drop(
                "sheenColorTexture",
                material.sheenColorTexture ?? null,
              ),
              sheenRoughnessTexture: drop(
                "sheenRoughnessTexture",
                material.sheenRoughnessTexture ?? null,
              ),
            }),
        ...(material.thickness === undefined
          ? {}
          : {
              thicknessTexture: drop(
                "thicknessTexture",
                material.thicknessTexture ?? null,
              ),
            }),
        ...(material.transmission === undefined
          ? {}
          : {
              transmissionTexture: drop(
                "transmissionTexture",
                material.transmissionTexture ?? null,
              ),
            }),
        ...(material.clearcoat === undefined
          ? {}
          : {
              clearcoatTexture: drop(
                "clearcoatTexture",
                material.clearcoatTexture ?? null,
              ),
              clearcoatRoughnessTexture: drop(
                "clearcoatRoughnessTexture",
                material.clearcoatRoughnessTexture ?? null,
              ),
              clearcoatNormalTexture: drop(
                "clearcoatNormalTexture",
                material.clearcoatNormalTexture ?? null,
              ),
            }),
        ...(material.specularIntensity === undefined
          ? {}
          : {
              specularTexture: drop(
                "specularTexture",
                material.specularTexture ?? null,
              ),
              specularColorTexture: drop(
                "specularColorTexture",
                material.specularColorTexture ?? null,
              ),
            }),
      };
      if (dropped.length > 0) {
        materials[m] = {
          ...next,
          ignoredTextures: [...material.ignoredTextures, ...dropped],
        };
      }
    }
  }

  // --- meshes -----------------------------------------------------------
  const selectedUVs = materials.map((material, i) => {
    const slots = materialCoordinates[i];
    const keys = (Object.keys(slots) as GltfTextureSlot[]).filter(
      (key) => material[key] !== null,
    );
    const sets = [...new Set(keys.map((key) => slots[key]!))].sort(
      (a, b) => a - b,
    );
    if (sets.length > 2)
      refuse(
        url,
        "materials[" + String(i) + "]",
        "At most two simultaneous texture coordinate streams are supported.",
      );
    // Preserve authored attributes before Draco ID remapping and accessor
    // admission so both streams use the same validation and byte budgets.
    if (options.preserveUvSets && sets.length === 1 && sets[0] === 1)
      sets.unshift(0);
    if (sets.length === 2)
      materials[i] = {
        ...material,
        secondaryUvSlots: keys.filter((key) => slots[key] === sets[1]),
      };
    return sets.length ? sets : [0];
  });
  const meshRecords = collection(document, "meshes", url);
  const meshes: GltfMeshRecord[] = [];
  for (let i = 0; i < meshRecords.length; i += 1) {
    const where = `meshes[${String(i)}]`;
    const record = asObject(meshRecords[i], url, where);
    let morphWeights: Float32Array | undefined;
    if (record["weights"] !== undefined) {
      const list = asArray(record["weights"], url, `${where}.weights`);
      if (list.length < 1 || list.length > MAX_GLTF_MORPH_TARGETS) {
        refuse(
          url,
          `${where}.weights`,
          `this tier ships up to ${String(MAX_GLTF_MORPH_TARGETS)} GPU morph targets; meshes.weights must have length 1..${String(MAX_GLTF_MORPH_TARGETS)}.`,
          { count: list.length },
        );
      }
      morphWeights = new Float32Array(list.length);
      for (let w = 0; w < list.length; w += 1) {
        const value = list[w];
        if (typeof value !== "number" || !Number.isFinite(value)) {
          refuse(
            url,
            `${where}.weights[${String(w)}]`,
            "must be a finite number.",
          );
        }
        morphWeights[w] = value;
      }
    }
    const primitiveValues = asArray(
      record["primitives"],
      url,
      `${where}.primitives`,
    );
    if (primitiveValues.length === 0) {
      refuse(
        url,
        `${where}.primitives`,
        "a mesh needs at least one primitive.",
      );
    }
    const primitives: GltfPrimitiveRecord[] = [];
    let morphTargetCount = 0;
    for (let p = 0; p < primitiveValues.length; p += 1) {
      const primitiveWhere = `${where}.primitives[${String(p)}]`;
      const primitiveRecord = asObject(primitiveValues[p], url, primitiveWhere);
      primitives.push(
        parsePrimitive(
          context,
          primitiveRecord,
          selectedUVs,
          materialVariants,
          primitiveWhere,
        ),
      );
      // parsePrimitive has validated `targets` as an array of 1..4 entries.
      const count = Array.isArray(primitiveRecord["targets"])
        ? primitiveRecord["targets"].length
        : 0;
      if (p === 0) {
        morphTargetCount = count;
      } else if (count !== morphTargetCount) {
        refuse(
          url,
          `${primitiveWhere}.targets`,
          `has ${String(count)} morph targets; primitives[0] has ${String(morphTargetCount)} (glTF requires every primitive of a mesh to carry the same targets.length).`,
          { count, expected: morphTargetCount },
        );
      }
    }
    const mesh: GltfMeshRecord = {
      name: nameOf(record, url, where),
      primitives,
      ...(morphTargetCount === 0 ? {} : { morphTargetCount }),
      ...(morphWeights === undefined ? {} : { morphWeights }),
    };
    const extras = extrasOf(record, url, where);
    meshes.push(extras === undefined ? mesh : { ...mesh, extras });
  }

  // --- skins (structure; the IBM read needs accessors only) ------------
  const skinRecords = collection(document, "skins", url);

  // --- nodes ------------------------------------------------------------
  const nodeRecords = collection(document, "nodes", url);
  const lights = punctualLights(document, url);
  const nodes: GltfNodeRecord[] = [];
  for (let i = 0; i < nodeRecords.length; i += 1) {
    const where = `nodes[${String(i)}]`;
    const record = asObject(nodeRecords[i], url, where);
    let nodeMorphWeights: Float32Array | undefined;
    if (record["weights"] !== undefined) {
      const list = asArray(record["weights"], url, `${where}.weights`);
      if (list.length < 1 || list.length > MAX_GLTF_MORPH_TARGETS) {
        refuse(
          url,
          `${where}.weights`,
          `this tier ships up to ${String(MAX_GLTF_MORPH_TARGETS)} GPU morph targets; nodes.weights must have length 1..${String(MAX_GLTF_MORPH_TARGETS)}.`,
          { count: list.length },
        );
      }
      nodeMorphWeights = new Float32Array(list.length);
      for (let w = 0; w < list.length; w += 1) {
        const value = list[w];
        if (typeof value !== "number" || !Number.isFinite(value)) {
          refuse(
            url,
            `${where}.weights[${String(w)}]`,
            "must be a finite number.",
          );
        }
        nodeMorphWeights[w] = value;
      }
    }
    const childrenValue = record["children"];
    const children: number[] = [];
    if (childrenValue !== undefined) {
      const list = asArray(childrenValue, url, `${where}.children`);
      for (let c = 0; c < list.length; c += 1) {
        children.push(
          requiredIndex(
            list[c],
            nodeRecords.length,
            url,
            `${where}.children[${String(c)}]`,
          ),
        );
      }
    }
    const matrixValue = record["matrix"];
    let matrix: Float32Array | null = null;
    if (matrixValue !== undefined) {
      if (
        record["translation"] !== undefined ||
        record["rotation"] !== undefined ||
        record["scale"] !== undefined
      ) {
        refuse(url, where, "matrix and TRS are mutually exclusive on a node.");
      }
      matrix = new Float32Array(
        optionalTuple(record, "matrix", 16, [], url, where),
      );
    }
    const skin = optionalIndex(record, "skin", skinRecords.length, url, where);
    const mesh = optionalIndex(record, "mesh", meshes.length, url, where);
    if (skin !== null && mesh === null) {
      refuse(
        url,
        `${where}.skin`,
        "a node with a skin must also carry a mesh.",
      );
    }
    const camera = optionalIndex(record, "camera", cameras.length, url, where);
    const translation = optionalTuple(
      record,
      "translation",
      3,
      [0, 0, 0],
      url,
      where,
    );
    const rotation = optionalTuple(
      record,
      "rotation",
      4,
      [0, 0, 0, 1],
      url,
      where,
    );
    const scale = optionalTuple(record, "scale", 3, [1, 1, 1], url, where);
    const lightRef = punctualExtension(record, url, where);
    const light =
      lightRef === undefined
        ? undefined
        : requiredIndex(
            lightRef["light"],
            lights.length,
            url,
            where + ".extensions." + LIGHTS_EXTENSION + ".light",
          );
    const instances = nodeInstances(
      context,
      record,
      mesh === null ? 0 : meshes[mesh].primitives.length,
      where,
    );
    const node: GltfNodeRecord = {
      ...customExtensionFields(
        record,
        url,
        where,
        (name) => name === LIGHTS_EXTENSION || name === INSTANCING_EXTENSION,
      ),
      ...(instances ? { instances } : {}),
      ...(light === undefined ? {} : { light }),
      name: nameOf(record, url, where),
      children,
      translation: [translation[0], translation[1], translation[2]],
      rotation: [rotation[0], rotation[1], rotation[2], rotation[3]],
      scale: [scale[0], scale[1], scale[2]],
      matrix,
      ...(camera === null ? {} : { camera }),
      mesh,
      skin,
      ...(nodeMorphWeights === undefined
        ? {}
        : { morphWeights: nodeMorphWeights }),
    };
    const extras = extrasOf(record, url, where);
    nodes.push(extras === undefined ? node : { ...node, extras });
  }

  // --- hierarchy: one parent each, no cycles (§85, §96) ----------------
  const parents = new Array<number | null>(nodes.length).fill(null);
  for (let i = 0; i < nodes.length; i += 1) {
    for (const child of nodes[i].children) {
      if (parents[child] !== null || child === i) {
        refuse(
          url,
          `nodes[${String(i)}].children`,
          `node ${String(child)} would gain a second parent — a glTF node has at most one (§85: scene graph cycles).`,
          { child },
        );
      }
      parents[child] = i;
    }
  }
  // Each node is walked once: a walk stops at a node an earlier walk already
  // followed to a root, so a long chain costs its length, not its square.
  const walkOf = new Int32Array(nodes.length).fill(-1);
  for (let i = 0; i < nodes.length; i += 1) {
    let current: number | null = i;
    while (current !== null && walkOf[current] === -1) {
      walkOf[current] = i;
      current = parents[current];
    }
    if (current !== null && walkOf[current] === i) {
      refuse(
        url,
        `nodes[${String(i)}]`,
        "the node hierarchy contains a cycle (§85).",
      );
    }
  }

  // --- skins: joints + inverse binds ------------------------------------
  const skins: GltfSkinRecord[] = [];
  for (let i = 0; i < skinRecords.length; i += 1) {
    const where = `skins[${String(i)}]`;
    const record = asObject(skinRecords[i], url, where);
    const jointValues = asArray(record["joints"], url, `${where}.joints`);
    if (jointValues.length === 0) {
      refuse(url, `${where}.joints`, "a skin needs at least one joint.");
    }
    const joints: number[] = [];
    const seen = new Set<number>();
    for (let j = 0; j < jointValues.length; j += 1) {
      const joint = requiredIndex(
        jointValues[j],
        nodes.length,
        url,
        `${where}.joints[${String(j)}]`,
      );
      if (seen.has(joint)) {
        refuse(
          url,
          `${where}.joints[${String(j)}]`,
          `node ${String(joint)} appears twice; the joint index is the position in the list (§33, §85).`,
          { joint },
        );
      }
      seen.add(joint);
      joints.push(joint);
    }
    let inverseBindMatrices: Float32Array | null = null;
    const ibmValue = record["inverseBindMatrices"];
    if (ibmValue !== undefined) {
      const accessor = requiredIndex(
        ibmValue,
        accessors.length,
        url,
        `${where}.inverseBindMatrices`,
      );
      const floats = readFloats(
        context,
        accessor,
        ["MAT4"],
        "none",
        `${where}.inverseBindMatrices`,
      );
      if (floats.length < joints.length * 16) {
        refuse(
          url,
          `${where}.inverseBindMatrices`,
          `carries ${String(floats.length / 16)} matrices for ${String(joints.length)} joints.`,
          { matrices: floats.length / 16, joints: joints.length },
        );
      }
      inverseBindMatrices = floats.subarray(0, joints.length * 16);
    }
    // `skeleton` is a root hint the engine's own palette math (skin-root
    // relative, §54) does not need; validated implicitly by node indexing
    // rules and otherwise unused.
    skins.push({
      name: nameOf(record, url, where),
      joints,
      inverseBindMatrices,
    });
  }

  // --- cross-check: a skinned primitive's joints index its skin (§96) --
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node.skin === null || node.mesh === null) {
      continue;
    }
    const jointCount = skins[node.skin].joints.length;
    const primitives = meshes[node.mesh].primitives;
    for (let p = 0; p < primitives.length; p += 1) {
      const joints = primitives[p].joints;
      if (joints === undefined) {
        continue;
      }
      for (let j = 0; j < joints.length; j += 1) {
        if (joints[j] >= jointCount) {
          refuse(
            url,
            `nodes[${String(i)}]`,
            `meshes[${String(node.mesh)}].primitives[${String(p)}] indexes joint ${String(joints[j])}, but skins[${String(node.skin)}] has ${String(jointCount)} joints (§96 bounds checking).`,
            { joint: joints[j], jointCount },
          );
        }
      }
    }
  }

  // --- scenes -----------------------------------------------------------
  const sceneRecords = collection(document, "scenes", url);
  const scenes: GltfSceneRecord[] = [];
  for (let i = 0; i < sceneRecords.length; i += 1) {
    const where = `scenes[${String(i)}]`;
    const record = asObject(sceneRecords[i], url, where);
    const nodeValues =
      record["nodes"] === undefined
        ? []
        : asArray(record["nodes"], url, `${where}.nodes`);
    const roots: number[] = [];
    const seen = new Set<number>();
    for (let n = 0; n < nodeValues.length; n += 1) {
      const root = requiredIndex(
        nodeValues[n],
        nodes.length,
        url,
        `${where}.nodes[${String(n)}]`,
      );
      if (parents[root] !== null) {
        refuse(
          url,
          `${where}.nodes[${String(n)}]`,
          `node ${String(root)} is not a root — a scene lists root nodes only.`,
          { node: root },
        );
      }
      if (seen.has(root)) {
        refuse(
          url,
          `${where}.nodes[${String(n)}]`,
          `node ${String(root)} is listed twice.`,
          {
            node: root,
          },
        );
      }
      seen.add(root);
      roots.push(root);
    }
    const extras = extrasOf(record, url, where);
    scenes.push({
      name: nameOf(record, url, where),
      nodes: roots,
      ...(extras === undefined ? {} : { extras }),
      ...customExtensionFields(record, url, where, supportsExtension),
    });
  }
  const defaultScene = optionalIndex(
    document,
    "scene",
    scenes.length,
    url,
    "document",
  );

  // --- animations --------------------------------------------------------
  const animationRecords = collection(document, "animations", url);
  const animations: GltfAnimationRecord[] = [];
  for (let i = 0; i < animationRecords.length; i += 1) {
    const where = `animations[${String(i)}]`;
    const record = asObject(animationRecords[i], url, where);
    const samplerValues = asArray(record["samplers"], url, `${where}.samplers`);
    const channelValues = asArray(record["channels"], url, `${where}.channels`);
    if (channelValues.length === 0) {
      refuse(
        url,
        `${where}.channels`,
        "an animation needs at least one channel.",
      );
    }
    const channels: GltfChannelRecord[] = [];
    for (let c = 0; c < channelValues.length; c += 1) {
      const channelWhere = `${where}.channels[${String(c)}]`;
      const channel = asObject(channelValues[c], url, channelWhere);
      const samplerIndex = requiredIndex(
        channel["sampler"],
        samplerValues.length,
        url,
        `${channelWhere}.sampler`,
      );
      const target = asObject(channel["target"], url, `${channelWhere}.target`);
      const nodeValue = target["node"];
      if (nodeValue === undefined) {
        refuse(
          url,
          `${channelWhere}.target`,
          "a channel without a target node is refused (an extension shape).",
        );
      }
      const node = requiredIndex(
        nodeValue,
        nodes.length,
        url,
        `${channelWhere}.target.node`,
      );
      const path = target["path"];
      if (
        path !== "translation" &&
        path !== "rotation" &&
        path !== "scale" &&
        path !== "weights"
      ) {
        refuse(
          url,
          `${channelWhere}.target.path`,
          `unknown target path ${String(path)}.`,
          {
            found: path,
          },
        );
      }
      const sampler = asObject(
        samplerValues[samplerIndex],
        url,
        `${where}.samplers[${String(samplerIndex)}]`,
      );
      const samplerWhere = `${where}.samplers[${String(samplerIndex)}]`;
      const interpolationValue = sampler["interpolation"] ?? "LINEAR";
      const cubic = interpolationValue === "CUBICSPLINE";
      if (
        !cubic &&
        interpolationValue !== "LINEAR" &&
        interpolationValue !== "STEP"
      ) {
        const label =
          typeof interpolationValue === "string"
            ? interpolationValue
            : "(non-string)";
        refuse(
          url,
          `${samplerWhere}.interpolation`,
          `unknown interpolation ${label}.`,
          { found: interpolationValue },
        );
      }
      const inputIndex = requiredIndex(
        sampler["input"],
        accessors.length,
        url,
        `${samplerWhere}.input`,
      );
      const outputIndex = requiredIndex(
        sampler["output"],
        accessors.length,
        url,
        `${samplerWhere}.output`,
      );
      const times = readTimes(context, inputIndex, `${samplerWhere}.input`);
      if (cubic && times.length < 2) {
        refuse(
          url,
          `${samplerWhere}.input`,
          "CUBICSPLINE requires at least two keyframes.",
        );
      }
      const groups = times.length * (cubic ? 3 : 1);
      const values =
        path === "weights"
          ? readFloats(
              context,
              outputIndex,
              ["SCALAR"],
              "all",
              `${samplerWhere}.output`,
            )
          : path === "rotation"
            ? readFloats(
                context,
                outputIndex,
                ["VEC4"],
                "all",
                `${samplerWhere}.output`,
              )
            : readFloats(
                context,
                outputIndex,
                ["VEC3"],
                "none",
                `${samplerWhere}.output`,
              );
      const components =
        path === "rotation"
          ? 4
          : path === "weights"
            ? values.length / groups
            : 3;
      if (
        path === "weights" &&
        (!Number.isInteger(components) ||
          components < 1 ||
          components > MAX_GLTF_MORPH_TARGETS)
      ) {
        refuse(
          url,
          `${samplerWhere}.output`,
          `a weights channel carries ${String(components)} values per key; this tier ships 1..${String(MAX_GLTF_MORPH_TARGETS)} GPU morph targets, so it must be a whole number in that range.`,
          { found: components },
        );
      }
      if (values.length !== groups * components) {
        refuse(
          url,
          `${samplerWhere}.output`,
          cubic
            ? `CUBICSPLINE requires an incoming tangent, value and outgoing tangent for each of ${String(times.length)} times.`
            : `carries ${String(values.length / components)} keys for ${String(times.length)} times.`,
          { keys: values.length / components, times: times.length },
        );
      }
      channels.push({
        node,
        path,
        interpolation: cubic
          ? "hermite"
          : interpolationValue === "STEP"
            ? "step"
            : "linear",
        times,
        values,
      });
    }
    animations.push({ name: nameOf(record, url, where), channels });
  }

  const documentExtras = extrasOf(document, url, "document");
  return new GltfAsset({
    url,
    cameras,
    lights,
    meshes,
    materials,
    materialVariants,
    textures,
    nodes,
    scenes,
    defaultScene,
    skins,
    animations,
    ignored,
    ...(documentExtras === undefined ? {} : { extras: documentExtras }),
  });
}

/** The recognized attribute keys, in the layout's own order. */
const KNOWN_ATTRIBUTES = new Set([
  "POSITION",
  "NORMAL",
  "TANGENT",
  "TEXCOORD_0",
  "COLOR_0",
  "JOINTS_0",
  "WEIGHTS_0",
]);

/** The glTF extension name this tier decodes through an injected decoder. */
const DRACO_EXTENSION = "KHR_draco_mesh_compression";

/**
 * Decodes a primitive's `KHR_draco_mesh_compression` payload when the
 * extension is present and a decoder was supplied; `undefined` otherwise (the
 * uncompressed accessors then carry the primitive). Declared sizes are checked
 * against the primitive's accessors before the streams are trusted (§96).
 */
function decodeDraco(
  context: ParseContext,
  record: Record<string, unknown>,
  attributes: Record<string, unknown>,
  vertexCount: number,
  mode: GltfPrimitiveMode,
  uvKey: string,
  secondaryKey: string | undefined,
  where: string,
): DracoStreams | undefined {
  const { url } = context;
  const extensions = record["extensions"];
  if (extensions === undefined) {
    return undefined;
  }
  const extension = asObject(extensions, url, `${where}.extensions`)[
    DRACO_EXTENSION
  ];
  if (extension === undefined) {
    return undefined;
  }
  const at = `${where}.extensions.${DRACO_EXTENSION}`;
  if (context.draco === undefined) {
    // A compressed attribute accessor without backing data describes decoder
    // output. An optional Draco extension needs an actual uncompressed fallback.
    const ids = asObject(
      asObject(extension, url, at)["attributes"],
      url,
      at + ".attributes",
    );
    const fallback = Object.keys(ids).map((key) => attributes[key]);
    if (record["indices"] !== undefined) fallback.push(record["indices"]);
    for (const value of fallback) {
      const accessor =
        context.accessors[
          requiredIndex(value, context.accessors.length, url, at)
        ];
      if (accessor.view < 0 && !accessor.sparse)
        refuse(url, at, "Optional Draco accessor has no fallback bufferView.");
    }
    return undefined;
  }
  if ([2, 3, 5, 6].includes(record["mode"] as number)) {
    refuse(
      url,
      at,
      "The native Draco decoder produces primitive lists and cannot reconstruct a compressed strip, loop or fan.",
    );
  }
  const body = asObject(extension, url, at);
  const view = requiredIndex(
    body["bufferView"],
    context.views.length,
    url,
    `${at}.bufferView`,
  );
  const ids = asObject(body["attributes"], url, `${at}.attributes`);
  const mapped = Object.create(null) as Record<string, number>;
  const normalized = new Set<string>();
  for (const key of Object.keys(ids)) {
    const id = ids[key];
    if (typeof id !== "number" || !Number.isInteger(id) || id < 0) {
      refuse(
        url,
        `${at}.attributes.${key}`,
        "expected a non-negative integer.",
        {
          found: id,
        },
      );
    }
    if (
      key.startsWith("_") ||
      key === uvKey ||
      key === secondaryKey ||
      (key !== "TEXCOORD_0" && KNOWN_ATTRIBUTES.has(key))
    ) {
      if (attributes[key] === undefined) {
        refuse(
          url,
          `${at}.attributes.${key}`,
          "names an attribute the primitive does not declare.",
        );
      }
      const target =
        key === uvKey
          ? "TEXCOORD_0"
          : key === secondaryKey
            ? "TEXCOORD_1"
            : key;
      mapped[target] = id;
      // Quantized attributes can carry raw integers. Remap the accessor's
      // normalization flag along with the ID when a material selects UV sets.
      if (!key.startsWith("_")) {
        const index = requiredIndex(
          attributes[key],
          context.accessors.length,
          url,
          `${where}.attributes.${key}`,
        );
        if (context.accessors[index].normalized) normalized.add(target);
      }
    } else {
      ignore(context, `${at}.attributes.${key}`);
    }
  }
  if (mapped["POSITION"] === undefined) {
    refuse(url, `${at}.attributes`, "POSITION is required at this tier.");
  }
  // Every primitive naming a compressed view decodes it again, so the decoded
  // streams draw on the same budget as plain accessor reads.
  const overBudget = (): never =>
    refuse(
      url,
      at,
      "the decoded Draco streams exceed the document's maximumAccessorBytes budget (§96).",
      { limitName: "maximumAccessorBytes" },
    );
  if (!(context.remainingAccessorBytes > 0)) overBudget();
  const streams = context.draco(
    context.views[view].bytes,
    mapped as unknown as DracoAttributeIds,
    normalized,
  );
  let decodedBytes = 0;
  for (const stream of [
    streams.positions,
    streams.normals,
    streams.tangents,
    streams.uvs,
    streams.uvs1,
    streams.colors,
    streams.joints,
    streams.weights,
    streams.indices,
    ...(streams.customAttributes?.values() ?? []),
  ])
    decodedBytes += stream?.byteLength ?? 0;
  if (!(decodedBytes <= context.remainingAccessorBytes)) overBudget();
  context.remainingAccessorBytes -= decodedBytes;
  for (const key of Object.keys(mapped)) {
    if (key.startsWith("_") && !streams.customAttributes?.has(key))
      refuse(
        url,
        at,
        "The Draco decoder did not return custom vertex attribute " + key + ".",
      );
  }
  if (streams.vertexCount !== vertexCount) {
    refuse(
      url,
      at,
      `the Draco stream holds ${String(streams.vertexCount)} vertices; POSITION declares ${String(vertexCount)} (§85).`,
      { count: streams.vertexCount, vertexCount },
    );
  }
  // The Draco route has no accessor to prove the index count against: a
  // partial triangle or line is refused here.
  const step = mode === "points" ? 1 : mode === "triangles" ? 3 : 2;
  if (streams.indices !== undefined && streams.indices.length % step !== 0) {
    refuse(
      url,
      at,
      `the Draco stream holds ${String(streams.indices.length)} indices; ${mode} need a multiple of ${String(step)}.`,
      { count: streams.indices.length },
    );
  }
  // Skin weights are non-negative by the glTF spec (the plain path only ever
  // sees them as FLOAT or unsigned-normalized); Draco hands back raw floats.
  const draco = streams.weights;
  if (draco !== undefined) {
    for (let i = 0; i < draco.length; i += 1) {
      if (draco[i] < 0) {
        refuse(
          url,
          at,
          "the Draco WEIGHTS_0 stream carries a negative weight.",
          {
            element: i,
          },
        );
      }
    }
  }
  return streams;
}

/** Converts a primitive's draw order without duplicating any vertex or morph attributes. */
function assembleIndices(
  context: ParseContext,
  mode: 2 | 3 | 5 | 6,
  source: Uint16Array | Uint32Array | undefined,
  vertexCount: number,
  where: string,
): Uint16Array | Uint32Array {
  const count = source?.length ?? vertexCount;
  const lines = mode === 2 || mode === 3;
  if (count < (lines ? 2 : 3))
    refuse(context.url, where, "Too few entries for the primitive mode.");
  const outputCount = lines
    ? 2 * (mode === 2 ? count : count - 1)
    : 3 * (count - 2);
  const Index = vertexCount <= 65536 ? Uint16Array : Uint32Array;
  const bytes = outputCount * Index.BYTES_PER_ELEMENT;
  if (bytes > context.remainingAssemblyBytes)
    refuse(
      context.url,
      where,
      "Expanded primitive indices exceed the document assembly byte budget.",
    );
  context.remainingAssemblyBytes -= bytes;
  const topology = (
    {
      2: "line-loop",
      3: "line-strip",
      5: "triangle-strip",
      6: "triangle-fan",
    } as const
  )[mode];
  return expandDrawIndices(topology, vertexCount, source);
}

/** Parses one mesh primitive into the geometry layer's layout (§53, §96). */
function parsePrimitive(
  context: ParseContext,
  record: Record<string, unknown>,
  selectedUVs: readonly number[][],
  variantNames: readonly string[],
  where: string,
): GltfPrimitiveRecord {
  const { url } = context;
  const modeValue = record["mode"] ?? 4;
  let mode: GltfPrimitiveMode;
  if (modeValue === 4 || modeValue === 5 || modeValue === 6) {
    mode = "triangles";
  } else if (modeValue === 0) {
    mode = "points";
  } else if (modeValue === 1 || modeValue === 2 || modeValue === 3) {
    mode = "lines";
  } else {
    const label = typeof modeValue === "number" ? String(modeValue) : "?";
    refuse(
      url,
      `${where}.mode`,
      `primitive mode ${label} is refused by name — expected a glTF mode from 0 through 6.`,
      { found: modeValue },
    );
  }

  const material = optionalIndex(
    record,
    "material",
    selectedUVs.length,
    url,
    where,
  );
  const [uvSet, secondarySet] = material === null ? [0] : selectedUVs[material];
  const uvKey = "TEXCOORD_" + String(uvSet);
  const attributes = asObject(record["attributes"], url, `${where}.attributes`);
  // Preserve an otherwise unused authored second set for later material changes.
  const extra =
    secondarySet ??
    (uvSet === 0 &&
    attributes["TEXCOORD_0"] !== undefined &&
    attributes["TEXCOORD_1"] !== undefined
      ? 1
      : undefined);
  const secondaryKey =
    extra === undefined ? undefined : "TEXCOORD_" + String(extra);
  // JSON object keys enumerate in the document's own insertion order, so this
  // scan is deterministic per input bytes (§33).
  for (const key of Object.keys(attributes)) {
    if (
      !(context.gaussianSplats && key.startsWith("KHR_gaussian_splatting:")) &&
      !KNOWN_ATTRIBUTES.has(key) &&
      !key.startsWith("_") &&
      key !== uvKey &&
      key !== secondaryKey
    ) {
      ignore(context, `${where}.attributes.${key}`);
    }
  }
  const positionValue = attributes["POSITION"];
  if (positionValue === undefined) {
    refuse(url, `${where}.attributes`, "POSITION is required at this tier.");
  }
  const positionIndex = requiredIndex(
    positionValue,
    context.accessors.length,
    url,
    `${where}.attributes.POSITION`,
  );
  const vertexCount = context.accessors[positionIndex].count;
  const compressed = decodeDraco(
    context,
    record,
    attributes,
    vertexCount,
    mode,
    uvKey,
    secondaryKey,
    where,
  );
  const positions =
    compressed?.positions ??
    readFloats(
      context,
      positionIndex,
      ["VEC3"],
      context.quantized ? "quantized" : "none",
      `${where}.attributes.POSITION`,
    );

  /** Resolves one optional attribute accessor, enforcing the shared count. */
  const attributeIndex = (key: string): number | null => {
    const value = attributes[key];
    if (value === undefined) {
      return null;
    }
    const index = requiredIndex(
      value,
      context.accessors.length,
      url,
      `${where}.attributes.${key}`,
    );
    if (context.accessors[index].count !== vertexCount) {
      refuse(
        url,
        `${where}.attributes.${key}`,
        `has ${String(context.accessors[index].count)} elements; POSITION has ${String(vertexCount)} (§85).`,
        { count: context.accessors[index].count, vertexCount },
      );
    }
    return index;
  };

  const normalIndex = attributeIndex("NORMAL");
  const normals =
    normalIndex === null
      ? undefined
      : (compressed?.normals ??
        readFloats(
          context,
          normalIndex,
          ["VEC3"],
          context.quantized ? "signed-normalized" : "none",
          `${where}.attributes.NORMAL`,
        ));

  const tangentIndex = attributeIndex("TANGENT");
  let tangents: Float32Array | undefined;
  if (tangentIndex !== null) {
    if (!normals)
      refuse(url, where + ".attributes.TANGENT", "Tangents require NORMAL.");
    const accessor = context.accessors[tangentIndex];
    const quantizedTangent =
      context.quantized &&
      accessor.normalized &&
      (accessor.componentType === 5120 || accessor.componentType === 5122);
    if (
      accessor.type !== "VEC4" ||
      (!quantizedTangent &&
        (accessor.componentType !== 5126 || accessor.normalized))
    )
      refuse(
        url,
        where + ".attributes.TANGENT",
        "Tangents require a FLOAT VEC4 accessor.",
      );
    tangents =
      compressed?.tangents?.slice() ??
      readFloats(
        context,
        tangentIndex,
        ["VEC4"],
        context.quantized ? "signed-normalized" : "none",
        where + ".attributes.TANGENT",
      );
    if (tangents.length !== vertexCount * 4)
      refuse(
        url,
        where + ".attributes.TANGENT",
        "Tangent stream length differs from the vertex count.",
      );
    // Quantizing each unit component introduces at most half a quantization step.
    const tolerance = quantizedTangent
      ? 0.0005 +
        Math.sqrt(3) / (2 * (accessor.componentType === 5120 ? 127 : 32767))
      : 0.0005;
    for (let i = 0; i < tangents.length; i += 4) {
      const tx = tangents[i];
      const ty = tangents[i + 1];
      const tz = tangents[i + 2];
      const hand = tangents[i + 3];
      const length = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (
        Math.abs(length - 1) > tolerance ||
        !Number.isFinite(length) ||
        (hand !== 1 && hand !== -1)
      )
        refuse(
          url,
          where + ".attributes.TANGENT",
          "Tangents require unit XYZ and W of +1 or -1.",
        );
      if (quantizedTangent) {
        const invLength = 1 / length;
        tangents[i] = tx * invLength;
        tangents[i + 1] = ty * invLength;
        tangents[i + 2] = tz * invLength;
      }
      tangents[i + 3] = -hand;
    }
  }

  function textureCoordinates(
    key: string,
    decoded: Float32Array | undefined,
    required: boolean,
  ) {
    const index = attributeIndex(key);
    if (index === null) {
      if (required)
        refuse(
          url,
          where + ".attributes." + key,
          "Material-selected " + key + " is missing.",
        );
      return undefined;
    }
    const values =
      decoded?.slice() ??
      readFloats(
        context,
        index,
        ["VEC2"],
        context.quantized ? "quantized" : "unsigned",
        where + ".attributes." + key,
      );
    for (let i = 1; i < values.length; i += 2) values[i] = 1 - values[i];
    return values;
  }
  const uvs = textureCoordinates(
    uvKey,
    compressed?.uvs,
    uvSet !== 0 || secondaryKey !== undefined,
  );
  const uvs1 =
    secondaryKey === undefined
      ? undefined
      : textureCoordinates(secondaryKey, compressed?.uvs1, true);

  const colorIndex = attributeIndex("COLOR_0");
  let colors: Float32Array | undefined;
  if (colorIndex !== null && compressed?.colors !== undefined) {
    colors = compressed.colors;
  } else if (colorIndex !== null) {
    const raw = readFloats(
      context,
      colorIndex,
      ["VEC3", "VEC4"],
      "unsigned",
      `${where}.attributes.COLOR_0`,
    );
    if (context.accessors[colorIndex].type === "VEC3") {
      reserveSparseOutput(
        context,
        colorIndex,
        16,
        where + ".attributes.COLOR_0",
      );
      colors = new Float32Array(vertexCount * 4);
      for (let v = 0; v < vertexCount; v += 1) {
        colors[v * 4] = raw[v * 3];
        colors[v * 4 + 1] = raw[v * 3 + 1];
        colors[v * 4 + 2] = raw[v * 3 + 2];
        colors[v * 4 + 3] = 1;
      }
    } else {
      colors = raw;
    }
  }

  const jointsIndex = attributeIndex("JOINTS_0");
  const weightsIndex = attributeIndex("WEIGHTS_0");
  if ((jointsIndex === null) !== (weightsIndex === null)) {
    refuse(
      url,
      `${where}.attributes`,
      "JOINTS_0 and WEIGHTS_0 come as a pair (§54).",
    );
  }
  const joints =
    jointsIndex === null
      ? undefined
      : (compressed?.joints ??
        readJoints(context, jointsIndex, `${where}.attributes.JOINTS_0`));
  const weights =
    weightsIndex === null
      ? undefined
      : (compressed?.weights ??
        readFloats(
          context,
          weightsIndex,
          ["VEC4"],
          "unsigned",
          `${where}.attributes.WEIGHTS_0`,
        ));

  const indicesValue = record["indices"];
  let indices: Uint16Array | Uint32Array | undefined;
  if (indicesValue !== undefined) {
    const index = requiredIndex(
      indicesValue,
      context.accessors.length,
      url,
      `${where}.indices`,
    );
    if (compressed?.indices !== undefined) {
      if (context.accessors[index].count !== compressed.indices.length) {
        refuse(
          url,
          `${where}.indices`,
          `accessor declares ${String(context.accessors[index].count)} indices; the Draco stream holds ${String(compressed.indices.length)} (§85).`,
        );
      }
      indices = compressed.indices;
    } else {
      indices = readIndices(context, index, vertexCount, `${where}.indices`);
    }
  } else if (compressed?.indices !== undefined) {
    refuse(
      url,
      where,
      "a Draco primitive with indices needs primitive.indices.",
    );
  }

  const authoredLine: GltfPrimitiveRecord["authoredLine"] =
    modeValue === 2 || modeValue === 3
      ? { mode: modeValue, indices }
      : undefined;
  if (modeValue === 2 || modeValue === 3 || modeValue === 5 || modeValue === 6)
    indices = assembleIndices(context, modeValue, indices, vertexCount, where);

  const primitiveSize = mode === "points" ? 1 : mode === "triangles" ? 3 : 2;
  const drawCount = indices === undefined ? vertexCount : indices.length;
  if (drawCount % primitiveSize !== 0) {
    refuse(
      url,
      where,
      `a "${mode}" primitive needs a multiple of ${String(primitiveSize)} ${indices === undefined ? "vertices" : "indices"}; got ${String(drawCount)} (§85).`,
      { drawCount, primitiveSize },
    );
  }

  let positions1: Float32Array | undefined;
  let normals1: Float32Array | undefined;
  let tangents1: Float32Array | undefined;
  const extraMorphTargets: {
    positions: Float32Array;
    normals?: Float32Array;
    tangents?: Float32Array;
  }[] = [];
  if (record["targets"] !== undefined) {
    const targets = asArray(record["targets"], url, `${where}.targets`);
    if (targets.length < 1 || targets.length > MAX_GLTF_MORPH_TARGETS) {
      refuse(
        url,
        `${where}.targets`,
        `this tier ships up to ${String(MAX_GLTF_MORPH_TARGETS)} GPU morph targets; primitive.targets must have length 1..${String(MAX_GLTF_MORPH_TARGETS)}.`,
        { count: targets.length },
      );
    }
    for (let t = 0; t < targets.length; t += 1) {
      const targetWhere = `${where}.targets[${String(t)}]`;
      const target = asObject(targets[t], url, targetWhere);
      for (const key of Object.keys(target)) {
        if (key !== "POSITION" && key !== "NORMAL" && key !== "TANGENT") {
          ignore(context, `${targetWhere}.${key}`);
        }
      }
      const morphIndex = (key: string): number | null => {
        const value = target[key];
        if (value === undefined) {
          return null;
        }
        const index = requiredIndex(
          value,
          context.accessors.length,
          url,
          `${targetWhere}.${key}`,
        );
        if (context.accessors[index].count !== vertexCount) {
          refuse(
            url,
            `${targetWhere}.${key}`,
            `has ${String(context.accessors[index].count)} elements; POSITION has ${String(vertexCount)} (§85).`,
            { count: context.accessors[index].count, vertexCount },
          );
        }
        return index;
      };
      // glTF morph POSITION/NORMAL are displacements. The GPU morph shaders
      // take absolute target poses, so convert once here (hand-authored
      // geometry already stores absolute streams). A target with no POSITION
      // morphs from the base pose (displacement 0).
      let targetPositions: Float32Array = positions;
      const positionIndex = morphIndex("POSITION");
      if (positionIndex !== null) {
        const delta = readFloats(
          context,
          positionIndex,
          ["VEC3"],
          context.quantized ? "signed" : "none",
          `${targetWhere}.POSITION`,
        );
        targetPositions = delta;
        for (let i = 0; i < delta.length; i += 1) {
          targetPositions[i] = positions[i] + delta[i];
        }
      }
      let targetNormals: Float32Array | undefined;
      const normalIndex = morphIndex("NORMAL");
      if (normalIndex !== null) {
        if (normals === undefined) {
          refuse(
            url,
            `${targetWhere}.NORMAL`,
            "a morph NORMAL requires attributes.NORMAL on the primitive.",
          );
        }
        const delta = readFloats(
          context,
          normalIndex,
          ["VEC3"],
          context.quantized ? "signed-normalized" : "none",
          `${targetWhere}.NORMAL`,
        );
        targetNormals = delta;
        for (let i = 0; i < delta.length; i += 1) {
          targetNormals[i] = normals[i] + delta[i];
        }
      }
      let targetTangents: Float32Array | undefined;
      const tangentIndex = morphIndex("TANGENT");
      if (tangentIndex !== null) {
        if (!tangents)
          refuse(
            url,
            `${targetWhere}.TANGENT`,
            "a morph TANGENT requires attributes.TANGENT on the primitive.",
          );
        targetTangents = readFloats(
          context,
          tangentIndex,
          ["VEC3"],
          context.quantized ? "signed-normalized" : "none",
          `${targetWhere}.TANGENT`,
        );
        for (let i = 0; i < targetTangents.length; i++)
          targetTangents[i] += tangents[4 * Math.floor(i / 3) + (i % 3)];
      }
      if (t === 0) {
        // Target 0 keeps its one-target spelling: `positions1` only when the
        // target carries POSITION (byte-identical to the pre-residue loader).
        if (positionIndex !== null) {
          positions1 = targetPositions;
        }
        normals1 = targetNormals;
        tangents1 = targetTangents;
      } else {
        extraMorphTargets.push({
          positions: targetPositions,
          ...(targetNormals === undefined ? {} : { normals: targetNormals }),
          ...(targetTangents ? { tangents: targetTangents } : {}),
        });
      }
    }
  }
  const gaussianSplats = context.gaussianSplats?.(
    context,
    record,
    positions,
    indices,
    attributeIndex,
    where,
  );
  const customAttributes = Object.keys(attributes)
    .filter((key) => key.startsWith("_"))
    .map((semantic) => {
      const index = attributeIndex(semantic)!;
      return readCustomVertex(
        context,
        semantic,
        index,
        `${where}.attributes.${semantic}`,
        compressed?.customAttributes?.get(semantic),
      );
    });
  const extension =
    record["extensions"] === undefined
      ? undefined
      : asObject(record["extensions"], url, where + ".extensions")[VARIANTS];
  let materialVariants: Map<string, number> | undefined;
  if (extension !== undefined) {
    const path = where + ".extensions." + VARIANTS;
    if (gaussianSplats)
      refuse(url, path, "Splat primitives cannot switch standard materials.");
    const mappings = asArray(
      asObject(extension, url, path)["mappings"],
      url,
      path + ".mappings",
    );
    if (!mappings.length)
      refuse(url, path, "Expected at least one material mapping.");
    materialVariants = new Map();
    for (const [i, item] of mappings.entries()) {
      const at = path + ".mappings[" + String(i) + "]";
      const mapping = asObject(item, url, at);
      const index = requiredIndex(
        mapping["material"],
        selectedUVs.length,
        url,
        at + ".material",
      );
      const [first, second] = selectedUVs[index];
      if (first !== uvSet || (second !== undefined && second !== extra))
        refuse(
          url,
          at,
          "Variant requires different texture coordinate streams.",
        );
      const ids = asArray(mapping["variants"], url, at + ".variants");
      if (!ids.length) refuse(url, at, "Expected at least one variant index.");
      for (const [j, id] of ids.entries()) {
        const key = at + ".variants[" + String(j) + "]";
        const name =
          variantNames[requiredIndex(id, variantNames.length, url, key)];
        if (materialVariants.has(name))
          refuse(url, key, "Duplicate variant assignment.");
        materialVariants.set(name, index);
      }
    }
  }
  const result: GltfPrimitiveRecord = {
    ...(authoredLine && { authoredLine }),
    ...(materialVariants && { materialVariants }),
    ...(customAttributes.length && { customAttributes }),
    ...(gaussianSplats && { gaussianSplats }),
    positions,
    mode,
    material,
    ...(normals === undefined ? {} : { normals }),
    ...(uvs === undefined ? {} : { uvs }),
    ...(uvs1 === undefined ? {} : { uvs1 }),
    ...(tangents === undefined ? {} : { tangents }),
    ...(colors === undefined ? {} : { colors }),
    ...(joints === undefined ? {} : { joints }),
    ...(weights === undefined ? {} : { weights }),
    ...(positions1 === undefined ? {} : { positions1 }),
    ...(normals1 === undefined ? {} : { normals1 }),
    ...(tangents1 ? { tangents1 } : {}),
    ...(extraMorphTargets.length === 0 ? {} : { extraMorphTargets }),
    ...(indices === undefined ? {} : { indices }),
  };
  return result;
}
