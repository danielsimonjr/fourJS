import {
  createDepthMaterial,
  createDistanceMaterial,
  createNormalMaterial,
  type NodeMaterial,
} from "@fourjs/materials";
import { Matrix3 } from "@fourjs/math";
import {
  BasicDepthPacking,
  TangentSpaceNormalMap,
  ObjectSpaceNormalMap,
} from "./constants.js";
import { GraphMaterial } from "./graph-material.js";
import { libraries, resourceTables } from "./json-resources.js";
import type { MaterialParameters } from "./material.js";
import { Vector2, Vector3 } from "./math.js";
import {
  Texture,
  UVMapping,
  CubeTexture,
  CubeReflectionMapping,
  CubeRefractionMapping,
  EquirectangularReflectionMapping,
  EquirectangularRefractionMapping,
} from "./texture.js";

const packings = ["basic", "rgba", "rgb", "rg"] as const;

/** Reject values that cannot be uploaded as single precision uniforms. */
export function surfaceScalar(value: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)))
    throw new RangeError("Expected a finite material scalar.");
  return value;
}
/** Check boolean controls before switching graph variants. */
export function flag(value: boolean): boolean {
  if (typeof value !== "boolean")
    throw new TypeError("Expected a material boolean.");
  return value;
}
/** Validate a normalized alpha threshold before changing the pending graph. */
export function alphaThreshold(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1)
    throw new RangeError("Expected an alpha threshold in [0, 1].");
  return value;
}
function checkTexture(texture: Texture, slot: string) {
  if (slot === "envMap") {
    if (
      !(texture instanceof Texture) ||
      texture.disposed ||
      (texture instanceof CubeTexture
        ? texture.mapping !== CubeReflectionMapping &&
          texture.mapping !== CubeRefractionMapping
        : texture.mapping !== EquirectangularReflectionMapping &&
          texture.mapping !== EquirectangularRefractionMapping)
    )
      throw new TypeError(
        "Expected a live cube or equirectangular environment map.",
      );
    return;
  }
  if (
    !(texture instanceof Texture) ||
    texture.disposed ||
    texture.mapping !== UVMapping ||
    texture.channel !== 0
  )
    throw new TypeError("Expected a live texture on the primary UV channel.");
}

// The native graph captures UV transforms as constants. Track the matrix per
// binding and only commit it once a replacement graph has compiled successfully.
/** Stages a borrowed texture and its transform until graph creation succeeds. */
export class TextureBinding {
  #mapping?: number;
  #texture: Texture | null = null;
  #bound?: Texture["native"];
  #matrix?: Matrix3;
  native?: Texture["native"];

  constructor(readonly slot: string) {}
  get value() {
    return this.#texture;
  }
  set value(texture: Texture | null) {
    if (texture !== null) checkTexture(texture, this.slot);
    this.#texture = texture;
  }
  get transform() {
    return this.#texture ? { matrix: this.#texture.matrix } : undefined;
  }
  prepare() {
    const texture = this.#texture;
    if (texture) {
      checkTexture(texture, this.slot);
      if (this.slot !== "envMap") {
        if (texture.matrixAutoUpdate) texture.updateMatrix();
        const e = texture.matrix.elements;
        if (!e.every(Number.isFinite) || e[2] !== 0 || e[5] !== 0 || e[8] !== 1)
          throw new RangeError("Expected a finite affine texture UV matrix.");
      }
    }
    this.native = texture?.native;
    if (this.native?.disposed)
      throw new TypeError("Cannot bind a disposed texture.");
    return (
      this.#bound !== this.native ||
      this.#mapping !== texture?.mapping ||
      !!(texture && !this.#matrix?.equals(texture.matrix))
    );
  }
  release() {
    this.native = this.#bound = undefined;
  }
  commit() {
    this.#bound = this.native;
    this.#mapping = this.#texture?.mapping;
    if (this.#texture)
      (this.#matrix ??= new Matrix3()).copy(this.#texture.matrix);
  }
}

/** Vertex displacement shared by the depth and normal passes. */
export interface SurfaceParameters extends MaterialParameters {
  displacementMap?: Texture | null;
  displacementScale?: number;
  displacementBias?: number;
  /** Serialized for interchange. The native wireframe uses single-pixel lines. */
  wireframeLinewidth?: number;
}

/** Shared displacement and native graph replacement for textured mesh surfaces. */
export abstract class SurfaceMaterial extends GraphMaterial {
  readonly #displacement = new TextureBinding("displacementMap");
  protected readonly maps = [this.#displacement];
  protected rebuild = true;
  #scale = 1;
  #bias = 0;
  readonly #offset: [number, number] = [1, 0];
  wireframeLinewidth = 1;

  get displacementMap() {
    return this.#displacement.value;
  }
  set displacementMap(map: Texture | null) {
    this.#displacement.value = map;
  }
  get displacementScale() {
    return this.#scale;
  }
  set displacementScale(value: number) {
    this.#scale = surfaceScalar(value);
  }
  get displacementBias() {
    return this.#bias;
  }
  set displacementBias(value: number) {
    this.#bias = surfaceScalar(value);
  }

  override setValues(options: SurfaceParameters) {
    super.setValues(options);
    if (options.displacementMap !== undefined)
      this.displacementMap = options.displacementMap;
    if (options.displacementScale !== undefined)
      this.displacementScale = options.displacementScale;
    if (options.displacementBias !== undefined)
      this.displacementBias = options.displacementBias;
    if (options.wireframeLinewidth !== undefined)
      this.wireframeLinewidth = surfaceScalar(options.wireframeLinewidth);
  }
  protected graphOptions() {
    return {
      ...this.renderState,
      blendMode: "source-over" as const,
      displacementMap: this.#displacement.native,
      displacementMapTransform: this.#displacement.transform,
      displacementScale: this.#scale,
      displacementBias: this.#bias,
    };
  }
  protected abstract build(): NodeMaterial;

  protected surface(opacity: number) {
    let material = this.nativeMaterial;
    let changed = this.rebuild;
    for (const map of this.maps) if (map.prepare()) changed = true;
    if (
      !material ||
      changed ||
      material.side !== this.renderState.side ||
      material.transparent !== this.transparent ||
      material.alphaToCoverage !== this.alphaToCoverage
    ) {
      const next = this.build();
      for (const map of this.maps) map.commit();
      material?.dispose();
      this.nativeMaterial = material = next;
      this.rebuild = false;
    }
    if (this.displacementMap) {
      this.#offset[0] = this.#scale;
      this.#offset[1] = this.#bias;
      material.setUniform("displacement", this.#offset);
    }
    return this.syncGraph(material, opacity);
  }

  override dispose() {
    for (const map of this.maps) map.release();
    super.dispose();
  }

  override toJSON(meta?: unknown): Record<string, unknown> {
    const tables = resourceTables(meta);
    const fields = super.toJSON(meta);
    for (const map of this.maps)
      if (map.value) fields[map.slot] = map.value.toJSON(tables).uuid;
    if (this.displacementMap || this.#scale !== 1 || this.#bias !== 0) {
      fields.displacementScale = this.#scale;
      fields.displacementBias = this.#bias;
    }
    return {
      ...fields,
      wireframe: this.wireframe,
      wireframeLinewidth: this.wireframeLinewidth,
      ...(meta === undefined || typeof meta === "string"
        ? libraries(tables)
        : {}),
    };
  }
}

interface CoverageParameters extends SurfaceParameters {
  map?: Texture | null;
  alphaMap?: Texture | null;
  alphaTest?: number;
  alphaHash?: boolean;
}

abstract class CoverageSurface extends SurfaceMaterial {
  readonly #map = new TextureBinding("map");
  readonly #alpha = new TextureBinding("alphaMap");
  #test = 0;
  #hash = false;
  protected constructor() {
    super();
    this.maps.push(this.#map, this.#alpha);
  }
  get alphaTest() {
    return this.#test;
  }
  set alphaTest(value: number) {
    alphaThreshold(value);
    this.rebuild ||= value !== this.#test;
    this.#test = value;
  }
  get alphaHash() {
    return this.#hash;
  }
  set alphaHash(value: boolean) {
    const next = flag(value);
    this.rebuild ||= next !== this.#hash;
    this.#hash = next;
  }
  get map() {
    return this.#map.value;
  }
  set map(value: Texture | null) {
    this.#map.value = value;
  }
  get alphaMap() {
    return this.#alpha.value;
  }
  set alphaMap(value: Texture | null) {
    this.#alpha.value = value;
  }

  override setValues(options: CoverageParameters) {
    super.setValues(options);
    if (options.alphaTest !== undefined) this.alphaTest = options.alphaTest;
    if (options.alphaHash !== undefined) this.alphaHash = options.alphaHash;
    if (options.map !== undefined) this.map = options.map;
    if (options.alphaMap !== undefined) this.alphaMap = options.alphaMap;
  }

  protected coverageInputs() {
    return {
      ...this.graphOptions(),
      alphaCutoff: this.#test,
      alphaHash: this.#hash,
      map: this.#map.native,
      mapTransform: this.#map.transform,
      alphaMap: this.#alpha.native,
      alphaMapTransform: this.#alpha.transform,
    };
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    return {
      ...super.toJSON(meta),
      alphaTest: this.#test,
      alphaHash: this.#hash,
    };
  }
}

/** Projected depth visualization with alpha-tested coverage and optional displacement. */
export interface MeshDepthMaterialParameters extends CoverageParameters {
  depthPacking?: number;
}

/** Inverse grayscale depth or projected depth packed into RG, RGB or RGBA bytes. */
export class MeshDepthMaterial extends CoverageSurface {
  override readonly type = "MeshDepthMaterial";
  readonly isMeshDepthMaterial = true;
  #packing = BasicDepthPacking;
  constructor(options: MeshDepthMaterialParameters = {}) {
    super();
    this.setValues(options);
  }
  get depthPacking(): number {
    return this.#packing;
  }
  set depthPacking(value: number) {
    if (!Number.isInteger(value) || !packings[value - BasicDepthPacking])
      throw new RangeError("Invalid depth packing.");
    this.rebuild ||= value !== this.#packing;
    this.#packing = value;
  }
  override setValues(options: MeshDepthMaterialParameters) {
    super.setValues(options);
    if (options.depthPacking !== undefined)
      this.depthPacking = options.depthPacking;
  }
  protected override build() {
    return createDepthMaterial({
      ...this.coverageInputs(),
      packing: packings[this.#packing - BasicDepthPacking],
    });
  }
  override get native() {
    return this.surface(this.#packing === BasicDepthPacking ? this.opacity : 1);
  }
  override clone() {
    return new MeshDepthMaterial(this);
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    return { ...super.toJSON(meta), depthPacking: this.#packing };
  }
}

/** Alpha and displacement controls plus an optional world-space radial interval. */
export interface MeshDistanceMaterialParameters extends CoverageParameters {
  referencePosition?: Vector3;
  nearDistance?: number;
  farDistance?: number;
}

/** Encode normalized world-space distance to a reference point in the red channel. */
export class MeshDistanceMaterial extends CoverageSurface {
  override readonly type = "MeshDistanceMaterial";
  readonly isMeshDistanceMaterial = true;
  readonly referencePosition = new Vector3();
  nearDistance = 0.5;
  farDistance = 500;
  readonly #center: [number, number, number] = [0, 0, 0];
  readonly #range: [number, number] = [0.5, 500];
  constructor(options: MeshDistanceMaterialParameters = {}) {
    super();
    this.setValues(options);
  }
  override setValues(options: MeshDistanceMaterialParameters) {
    const near = options.nearDistance ?? this.nearDistance;
    const far = options.farDistance ?? this.farDistance;
    const point = options.referencePosition ?? this.referencePosition;
    this.#validate(near, far, point);
    super.setValues(options);
    this.referencePosition.copy(point);
    this.nearDistance = near;
    this.farDistance = far;
  }
  #validate(near: number, far: number, point: Vector3) {
    if (
      surfaceScalar(near) < 0 ||
      Math.fround(surfaceScalar(far)) <= Math.fround(near)
    )
      throw new RangeError(
        "Expected distinct increasing nonnegative float distances.",
      );
    surfaceScalar(point.x);
    surfaceScalar(point.y);
    surfaceScalar(point.z);
  }
  protected override build() {
    return createDistanceMaterial({
      ...this.coverageInputs(),
      referencePosition: this.#center,
      nearDistance: this.nearDistance,
      farDistance: this.farDistance,
    });
  }
  override get native() {
    this.#validate(this.nearDistance, this.farDistance, this.referencePosition);
    this.referencePosition.toArray(this.#center);
    this.#range[0] = this.nearDistance;
    this.#range[1] = this.farDistance;
    const graph = this.surface(1);
    graph.setUniform("referencePosition", this.#center);
    graph.setUniform("distanceRange", this.#range);
    return graph;
  }
  override clone() {
    return new MeshDistanceMaterial(this);
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    this.#validate(this.nearDistance, this.farDistance, this.referencePosition);
    return {
      ...super.toJSON(meta),
      referencePosition: this.referencePosition.toArray(),
      nearDistance: this.nearDistance,
      farDistance: this.farDistance,
    };
  }
}

/** Object- or tangent-space normals, height derivatives and flat shading controls. */
export interface MeshNormalMaterialParameters extends SurfaceParameters {
  flatShading?: boolean;
  normalMap?: Texture | null;
  normalMapType?: number;
  normalScale?: Vector2;
  bumpMap?: Texture | null;
  bumpScale?: number;
}

/** Editable normal, bump and displacement state shared by normal and lit surfaces. */
export abstract class NormalMappedMaterial extends SurfaceMaterial {
  readonly #normal = new TextureBinding("normalMap");
  readonly #bump = new TextureBinding("bumpMap");
  #space = TangentSpaceNormalMap;
  #flat = false;
  #height = 1;
  readonly #scale = new Vector2(1, 1);
  readonly #strength: [number, number] = [1, 1];

  protected constructor() {
    super();
    this.maps.push(this.#normal, this.#bump);
  }
  get flatShading() {
    return this.#flat;
  }
  set flatShading(value: boolean) {
    const next = flag(value);
    this.rebuild ||= next !== this.#flat;
    this.#flat = next;
  }
  get normalMapType(): number {
    return this.#space;
  }
  set normalMapType(value: number) {
    if (value !== TangentSpaceNormalMap && value !== ObjectSpaceNormalMap)
      throw new RangeError("Invalid normal map type.");
    this.rebuild ||= value !== this.#space;
    this.#space = value;
  }
  get normalMap() {
    return this.#normal.value;
  }
  set normalMap(value: Texture | null) {
    this.#normal.value = value;
  }
  get bumpMap() {
    return this.#bump.value;
  }
  set bumpMap(value: Texture | null) {
    this.#bump.value = value;
  }
  get bumpScale() {
    return this.#height;
  }
  set bumpScale(value: number) {
    this.#height = surfaceScalar(value);
  }
  get normalScale() {
    return this.#scale;
  }
  set normalScale(value: Vector2) {
    this.#scale.set(surfaceScalar(value.x), surfaceScalar(value.y));
  }

  override setValues(options: MeshNormalMaterialParameters) {
    super.setValues(options);
    if (options.flatShading !== undefined)
      this.flatShading = options.flatShading;
    if (options.normalMap !== undefined) this.normalMap = options.normalMap;
    if (options.normalMapType !== undefined)
      this.normalMapType = options.normalMapType;
    if (options.normalScale !== undefined)
      this.normalScale = options.normalScale;
    if (options.bumpMap !== undefined) this.bumpMap = options.bumpMap;
    if (options.bumpScale !== undefined) this.bumpScale = options.bumpScale;
  }
  protected normalInputs() {
    return {
      flatShading: this.#flat,
      normalSpace: this.#space === ObjectSpaceNormalMap ? "object" : "tangent",
      normalScale: this.#strength,
      normalMap: this.#normal.native,
      normalMapTransform: this.#normal.transform,
      bumpScale: this.#height,
      bumpMap: this.#bump.native,
      bumpMapTransform: this.#bump.transform,
    } as const;
  }
  override get native() {
    this.#strength[0] = surfaceScalar(this.#scale.x);
    this.#strength[1] = surfaceScalar(this.#scale.y);
    const graph = this.surface(this.opacity);
    if (this.normalMap) {
      if (this.#space === TangentSpaceNormalMap)
        graph.setUniform("normalScale", this.#strength);
    } else if (this.bumpMap) graph.setUniform("bumpScale", this.#height);
    return graph;
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    return {
      ...super.toJSON(meta),
      flatShading: this.#flat,
      ...((this.normalMap ||
        this.#space !== TangentSpaceNormalMap ||
        this.#scale.x !== 1 ||
        this.#scale.y !== 1) && {
        normalMapType: this.#space,
        normalScale: this.#scale.toArray(),
      }),
      ...((this.bumpMap || this.#height !== 1) && { bumpScale: this.#height }),
    };
  }
}

/** Encodes normalized camera-space directions in RGB after displacement and normal perturbation. */
export class MeshNormalMaterial extends NormalMappedMaterial {
  override readonly type = "MeshNormalMaterial";
  readonly isMeshNormalMaterial = true;
  constructor(options: MeshNormalMaterialParameters = {}) {
    super();
    this.setValues(options);
  }
  protected override build() {
    return createNormalMaterial({
      ...this.graphOptions(),
      ...this.normalInputs(),
    });
  }
  override clone() {
    return new MeshNormalMaterial(this);
  }
}
