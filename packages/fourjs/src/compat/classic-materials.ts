import {
  createClassicLightingMaterial,
  type ClassicLightingOptions,
} from "@fourjs/materials";
import { Matrix3, Matrix4 } from "@fourjs/math";
import { Color, MaterialColor, type ColorRepresentation } from "./basic.js";
import { bindHemispheres } from "./classic-lights.js";
import { MultiplyOperation } from "./constants.js";
import { Euler } from "./math.js";
import {
  NormalMappedMaterial,
  TextureBinding,
  flag,
  surfaceScalar,
  alphaThreshold,
  type MeshNormalMaterialParameters,
} from "./surface-materials.js";
import {
  CubeRefractionMapping,
  EquirectangularRefractionMapping,
  type Texture,
} from "./texture.js";

const combines = ["multiply", "mix", "add"] as const;

interface DiffuseParameters extends MeshNormalMaterialParameters {
  color?: ColorRepresentation;
  emissive?: ColorRepresentation;
  emissiveIntensity?: number;
  map?: Texture | null;
  alphaMap?: Texture | null;
  lightMap?: Texture | null;
  lightMapIntensity?: number;
  aoMap?: Texture | null;
  aoMapIntensity?: number;
  emissiveMap?: Texture | null;
  vertexColors?: boolean;
  alphaTest?: number;
  alphaHash?: boolean;
}

/** Linear Lambert diffuse lighting with independent surface, emission and environment textures. */
export interface MeshLambertMaterialParameters extends DiffuseParameters {
  specularMap?: Texture | null;
  envMap?: Texture | null;
  envMapRotation?: Euler;
  reflectivity?: number;
  refractionRatio?: number;
  combine?: number;
}

/** Banded scene lighting from a red-channel gradient or the default two-step response. */
export interface MeshToonMaterialParameters extends DiffuseParameters {
  gradientMap?: Texture | null;
}

/** The Blinn–Phong lobe adds a specular color and gloss exponent to classic illumination. */
export interface MeshPhongMaterialParameters extends MeshLambertMaterialParameters {
  specular?: ColorRepresentation;
  shininess?: number;
}

abstract class DiffuseMaterial extends NormalMappedMaterial {
  readonly #color = new MaterialColor(() =>
    this.nativeMaterial?.setUniform("color", this.#color.native),
  );
  readonly #emission: [number, number, number] = [0, 0, 0];
  readonly #emissive = new MaterialColor(() => this.updateEmission());
  readonly #map = new TextureBinding("map");
  readonly #alpha = new TextureBinding("alphaMap");
  readonly #light = new TextureBinding("lightMap");
  readonly #ao = new TextureBinding("aoMap");
  readonly #emit = new TextureBinding("emissiveMap");
  #intensity = 1;
  #irradiance = 1;
  #occlusion = 1;
  #vertex = false;
  #threshold = 0;
  #hash = false;

  protected constructor(
    private readonly model: ClassicLightingOptions["model"],
  ) {
    super();
    this.#emissive.setHex(0);
    this.maps.push(this.#map, this.#alpha, this.#light, this.#ao, this.#emit);
  }

  get color(): Color {
    return this.#color;
  }
  set color(value: Color) {
    this.#color.copy(value);
  }
  get emissive(): Color {
    return this.#emissive;
  }
  set emissive(value: Color) {
    this.#emissive.copy(value);
  }
  get emissiveIntensity() {
    return this.#intensity;
  }
  set emissiveIntensity(value: number) {
    this.#intensity = surfaceScalar(value);
    this.updateEmission();
  }
  get lightMapIntensity() {
    return this.#irradiance;
  }
  set lightMapIntensity(value: number) {
    this.#irradiance = surfaceScalar(value);
  }
  get aoMapIntensity() {
    return this.#occlusion;
  }
  set aoMapIntensity(value: number) {
    this.#occlusion = surfaceScalar(value);
  }
  get vertexColors() {
    return this.#vertex;
  }
  set vertexColors(value: boolean) {
    const next = flag(value);
    this.rebuild ||= this.#vertex !== next;
    this.#vertex = next;
  }
  get alphaHash() {
    return this.#hash;
  }
  set alphaHash(value: boolean) {
    const next = flag(value);
    this.rebuild ||= this.#hash !== next;
    this.#hash = next;
  }
  get alphaTest() {
    return this.#threshold;
  }
  set alphaTest(value: number) {
    alphaThreshold(value);
    this.rebuild ||= this.#threshold !== value;
    this.#threshold = value;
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
  get lightMap() {
    return this.#light.value;
  }
  set lightMap(value: Texture | null) {
    this.#light.value = value;
  }
  get aoMap() {
    return this.#ao.value;
  }
  set aoMap(value: Texture | null) {
    this.#ao.value = value;
  }
  get emissiveMap() {
    return this.#emit.value;
  }
  set emissiveMap(value: Texture | null) {
    this.#emit.value = value;
  }
  override setValues(options: DiffuseParameters) {
    super.setValues(options);
    if (options.color !== undefined) this.#color.set(options.color);
    if (options.emissive !== undefined) this.#emissive.set(options.emissive);
    for (const key of [
      "emissiveIntensity",
      "lightMapIntensity",
      "aoMapIntensity",
      "alphaTest",
    ] as const)
      if (options[key] !== undefined) this[key] = options[key];
    for (const key of ["vertexColors", "alphaHash"] as const)
      if (options[key] !== undefined) this[key] = options[key];
    for (const key of [
      "map",
      "alphaMap",
      "lightMap",
      "aoMap",
      "emissiveMap",
    ] as const)
      if (options[key] !== undefined) this[key] = options[key];
  }

  private updateEmission() {
    for (let i = 0; i < 3; i++)
      this.#emission[i] = surfaceScalar(
        this.#emissive.native[i] * this.#intensity,
      );
    this.nativeMaterial?.setUniform("emissive", this.#emission);
  }
  protected lighting(): ClassicLightingOptions {
    const normal = this.normalInputs();
    return {
      ...this.graphOptions(),
      ...normal,
      model: this.model,
      hemisphereLighting: true,
      color: this.#color.native,
      emissive: this.#emission,
      vertexColors: this.#vertex,
      alphaCutoff: this.#threshold,
      alphaHash: this.#hash,
      map: this.#map.native,
      alphaMap: this.#alpha.native,
      aoMap: this.#ao.native,
      aoMapIntensity: this.#occlusion,
      lightMap: this.#light.native,
      lightMapIntensity: this.#irradiance,
      emissiveMap: this.#emit.native,
      textureCoordinates: {
        map: this.#map.transform,
        alphaMap: this.#alpha.transform,
        lightMap: this.#light.transform,
        aoMap: this.#ao.transform,
        emissiveMap: this.#emit.transform,
        normalMap: normal.normalMapTransform,
        bumpMap: normal.bumpMapTransform,
      },
    };
  }
  protected override build() {
    // Opaque passes write coverage even for translucent texels. Explicit
    // cutoffs retain the classic strict less-than test.
    const graph = createClassicLightingMaterial(
      this.lighting(),
      this.alphaTest ? undefined : () => ({}),
    );
    bindHemispheres(graph);
    return graph;
  }
  override get native() {
    const graph = super.native;
    if (this.aoMap) graph.setUniform("aoMapIntensity", this.#occlusion);
    if (this.lightMap) graph.setUniform("lightMapIntensity", this.#irradiance);
    return graph;
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    return {
      ...super.toJSON(meta),
      color: this.color.getHex(),
      emissive: this.emissive.getHex(),
      emissiveIntensity: this.#intensity,
      alphaHash: this.#hash,
      alphaTest: this.#threshold,
      vertexColors: this.#vertex,
      ...((this.lightMap || this.#irradiance !== 1) && {
        lightMapIntensity: this.#irradiance,
      }),
      ...((this.aoMap || this.#occlusion !== 1) && {
        aoMapIntensity: this.#occlusion,
      }),
      wireframeLinecap: "round",
      wireframeLinejoin: "round",
      fog: true,
    };
  }
}

abstract class ClassicMaterial extends DiffuseMaterial {
  readonly #rotation = new Euler();
  readonly envMapRotation = new Euler();
  readonly #mask = new TextureBinding("specularMap");
  readonly #env = new TextureBinding("envMap");
  #reflectivity = 1;
  #ratio = 0.98;
  #combine = MultiplyOperation;

  protected constructor(model: "lambert" | "phong") {
    super(model);
    this.maps.push(this.#mask, this.#env);
  }
  get reflectivity() {
    return this.#reflectivity;
  }
  set reflectivity(value: number) {
    this.#reflectivity = surfaceScalar(value);
  }
  get refractionRatio() {
    return this.#ratio;
  }
  set refractionRatio(value: number) {
    this.#ratio = surfaceScalar(value);
  }
  get combine(): number {
    return this.#combine;
  }
  set combine(value: number) {
    if (!Number.isInteger(value) || !combines[value])
      throw new RangeError("Invalid environment combine operation.");
    this.rebuild ||= this.#combine !== value;
    this.#combine = value;
  }
  get specularMap() {
    return this.#mask.value;
  }
  set specularMap(value: Texture | null) {
    this.#mask.value = value;
  }
  get envMap() {
    return this.#env.value;
  }
  set envMap(value: Texture | null) {
    this.#env.value = value;
  }

  override setValues(options: MeshLambertMaterialParameters) {
    super.setValues(options);
    if (options.envMapRotation !== undefined)
      this.envMapRotation.copy(options.envMapRotation);

    for (const key of ["reflectivity", "refractionRatio", "combine"] as const)
      if (options[key] !== undefined) this[key] = options[key];
    if (options.specularMap !== undefined)
      this.specularMap = options.specularMap;
    if (options.envMap !== undefined) this.envMap = options.envMap;
  }
  private get refracting() {
    return (
      this.envMap?.mapping === CubeRefractionMapping ||
      this.envMap?.mapping === EquirectangularRefractionMapping
    );
  }

  protected override lighting(): ClassicLightingOptions {
    const options = super.lighting();
    return {
      ...options,
      specularMap:
        options.model === "phong" || this.envMap
          ? this.#mask.native
          : undefined,

      textureCoordinates: {
        ...options.textureCoordinates,
        specularMap: this.#mask.transform,
      },
      environmentMap: this.#env.native,
      environmentMode: this.refracting ? "refraction" : "reflection",
      environmentCombine: combines[this.#combine],
      environmentRotation: this.envMap
        ? new Matrix3()
            .setFromMatrix4(
              new Matrix4().makeRotationFromEuler(this.envMapRotation),
            )
            .transpose()
        : undefined,
      reflectivity: this.#reflectivity,
      refractionRatio: this.#ratio,
    };
  }
  protected override build() {
    const graph = super.build();
    this.#rotation.copy(this.envMapRotation);
    return graph;
  }
  override get native() {
    if (this.envMap && !this.#rotation.equals(this.envMapRotation))
      this.rebuild = true;

    const graph = super.native;
    if (this.envMap) {
      graph.setUniform("reflectivity", this.#reflectivity);
      if (this.refracting) graph.setUniform("refractionRatio", this.#ratio);
    }

    return graph;
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    return {
      ...super.toJSON(meta),
      ...((this.envMap || this.#combine !== MultiplyOperation) && {
        combine: this.#combine,
      }),
      envMapRotation: this.envMapRotation.toArray(),
      envMapIntensity: 1,
      reflectivity: this.#reflectivity,
      refractionRatio: this.#ratio,
    };
  }
}

/** Mesh shaded by Lambert diffuse reflectance with editable emission and environment maps. */
export class MeshLambertMaterial extends ClassicMaterial {
  override readonly type = "MeshLambertMaterial";
  readonly isMeshLambertMaterial = true;
  constructor(options: MeshLambertMaterialParameters = {}) {
    super("lambert");
    this.setValues(options);
  }
  override clone() {
    return new MeshLambertMaterial(this);
  }
}

/** Mesh shaded by the native normalized Blinn–Phong response. */
export class MeshPhongMaterial extends ClassicMaterial {
  override readonly type = "MeshPhongMaterial";
  readonly isMeshPhongMaterial = true;
  readonly #specular = new MaterialColor(() =>
    this.nativeMaterial?.setUniform("specular", this.#specular.native),
  ).setHex(0x111111);
  #gloss = 30;
  constructor(options: MeshPhongMaterialParameters = {}) {
    super("phong");
    this.setValues(options);
  }
  get specular(): Color {
    return this.#specular;
  }
  set specular(value: Color) {
    this.#specular.copy(value);
  }
  get shininess() {
    return this.#gloss;
  }
  set shininess(value: number) {
    this.#gloss = surfaceScalar(value);
    this.nativeMaterial?.setUniform("shininess", value);
  }
  override setValues(options: MeshPhongMaterialParameters) {
    super.setValues(options);
    if (options.specular !== undefined) this.#specular.set(options.specular);
    if (options.shininess !== undefined) this.shininess = options.shininess;
  }
  protected override lighting() {
    return {
      ...super.lighting(),
      specular: this.#specular.native,
      shininess: this.#gloss,
    };
  }
  override clone() {
    return new MeshPhongMaterial(this);
  }
  override toJSON(meta?: unknown) {
    return {
      ...super.toJSON(meta),
      specular: this.specular.getHex(),
      shininess: this.#gloss,
    };
  }
}

/** Samples a light-response ramp for each directional, point and spot light independently. */
export class MeshToonMaterial extends DiffuseMaterial {
  override readonly type = "MeshToonMaterial";
  readonly isMeshToonMaterial = true;
  readonly #gradient = new TextureBinding("gradientMap");
  constructor(options: MeshToonMaterialParameters = {}) {
    super("toon");
    this.maps.push(this.#gradient);
    this.setValues(options);
  }
  get gradientMap() {
    return this.#gradient.value;
  }
  set gradientMap(value: Texture | null) {
    this.#gradient.value = value;
  }
  override setValues(options: MeshToonMaterialParameters) {
    super.setValues(options);
    if (options.gradientMap !== undefined)
      this.gradientMap = options.gradientMap;
  }
  protected override lighting() {
    // The sampler coordinates are set by the signed light angle. Mesh UV
    // transforms apply to painted maps only.
    return { ...super.lighting(), gradientMap: this.#gradient.native };
  }
  override clone() {
    return new MeshToonMaterial(this);
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    // r187 omits flat shading from its standard toon documents.
    if (!this.flatShading) delete data.flatShading;
    return data;
  }
}
