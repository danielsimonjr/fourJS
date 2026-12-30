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
  scalar,
  alphaThreshold,
  type MeshNormalMaterialParameters,
} from "./surface-materials.js";
import {
  CubeRefractionMapping,
  EquirectangularRefractionMapping,
  type Texture,
} from "./texture.js";

const combines = ["multiply", "mix", "add"] as const;

/** Linear Lambert diffuse lighting with independent surface, emission and environment textures. */
export interface MeshLambertMaterialParameters extends MeshNormalMaterialParameters {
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
  specularMap?: Texture | null;
  envMap?: Texture | null;
  envMapRotation?: Euler;
  reflectivity?: number;
  refractionRatio?: number;
  combine?: number;
  vertexColors?: boolean;
  alphaTest?: number;
  alphaHash?: boolean;
}

/** The Blinn–Phong lobe adds a specular color and gloss exponent to classic illumination. */
export interface MeshPhongMaterialParameters extends MeshLambertMaterialParameters {
  specular?: ColorRepresentation;
  shininess?: number;
}

abstract class ClassicMaterial extends NormalMappedMaterial {
  readonly #color = new MaterialColor(() =>
    this.nativeMaterial?.setUniform("color", this.#color.native),
  );
  readonly #emission: [number, number, number] = [0, 0, 0];
  readonly #emissive = new MaterialColor(() => this.updateEmission());
  readonly #rotation = new Euler();
  readonly envMapRotation = new Euler();
  readonly #map = new TextureBinding("map");
  readonly #alpha = new TextureBinding("alphaMap");
  readonly #light = new TextureBinding("lightMap");
  readonly #ao = new TextureBinding("aoMap");
  readonly #emit = new TextureBinding("emissiveMap");
  readonly #mask = new TextureBinding("specularMap");
  readonly #env = new TextureBinding("envMap");
  #intensity = 1;
  #irradiance = 1;
  #occlusion = 1;
  #reflectivity = 1;
  #ratio = 0.98;
  #combine = MultiplyOperation;
  #vertex = false;
  #threshold = 0;
  #hash = false;

  protected constructor(private readonly model: "lambert" | "phong") {
    super();
    this.#emissive.setHex(0);
    this.maps.push(
      this.#map,
      this.#alpha,
      this.#light,
      this.#ao,
      this.#emit,
      this.#mask,
      this.#env,
    );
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
    this.#intensity = scalar(value);
    this.updateEmission();
  }
  get lightMapIntensity() {
    return this.#irradiance;
  }
  set lightMapIntensity(value: number) {
    this.#irradiance = scalar(value);
  }
  get aoMapIntensity() {
    return this.#occlusion;
  }
  set aoMapIntensity(value: number) {
    this.#occlusion = scalar(value);
  }
  get reflectivity() {
    return this.#reflectivity;
  }
  set reflectivity(value: number) {
    this.#reflectivity = scalar(value);
  }
  get refractionRatio() {
    return this.#ratio;
  }
  set refractionRatio(value: number) {
    this.#ratio = scalar(value);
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
    if (options.color !== undefined) this.#color.set(options.color);
    if (options.emissive !== undefined) this.#emissive.set(options.emissive);
    if (options.envMapRotation !== undefined)
      this.envMapRotation.copy(options.envMapRotation);
    for (const key of [
      "emissiveIntensity",
      "lightMapIntensity",
      "aoMapIntensity",
      "reflectivity",
      "refractionRatio",
      "combine",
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
      "specularMap",
      "envMap",
    ] as const)
      if (options[key] !== undefined) this[key] = options[key];
  }

  private updateEmission() {
    for (let i = 0; i < 3; i++)
      this.#emission[i] = scalar(this.#emissive.native[i] * this.#intensity);
    this.nativeMaterial?.setUniform("emissive", this.#emission);
  }
  private get refracting() {
    return (
      this.envMap?.mapping === CubeRefractionMapping ||
      this.envMap?.mapping === EquirectangularRefractionMapping
    );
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
      specularMap:
        this.model === "phong" || this.envMap ? this.#mask.native : undefined,
      textureCoordinates: {
        map: this.#map.transform,
        alphaMap: this.#alpha.transform,
        lightMap: this.#light.transform,
        aoMap: this.#ao.transform,
        emissiveMap: this.#emit.transform,
        specularMap: this.#mask.transform,
        normalMap: normal.normalMapTransform,
        bumpMap: normal.bumpMapTransform,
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
    // Opaque passes write coverage even for translucent texels. Explicit
    // cutoffs retain the classic strict less-than test.
    const graph = createClassicLightingMaterial(
      this.lighting(),
      this.alphaTest ? undefined : () => ({}),
    );
    bindHemispheres(graph);
    this.#rotation.copy(this.envMapRotation);
    return graph;
  }
  override get native() {
    if (this.envMap && !this.#rotation.equals(this.envMapRotation))
      this.rebuild = true;
    const graph = super.native;
    if (this.aoMap) graph.setUniform("aoMapIntensity", this.#occlusion);
    if (this.lightMap) graph.setUniform("lightMapIntensity", this.#irradiance);
    if (this.envMap) {
      graph.setUniform("reflectivity", this.#reflectivity);
      if (this.refracting) graph.setUniform("refractionRatio", this.#ratio);
    }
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
      ...((this.envMap || this.#combine !== MultiplyOperation) && {
        combine: this.#combine,
      }),
      envMapRotation: this.envMapRotation.toArray(),
      envMapIntensity: 1,
      reflectivity: this.#reflectivity,
      refractionRatio: this.#ratio,
      wireframeLinecap: "round",
      wireframeLinejoin: "round",
      fog: true,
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
    this.#gloss = scalar(value);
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
