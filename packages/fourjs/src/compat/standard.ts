import { Matrix3 } from "@fourjs/math";
import { isRenderTargetTexture, setMaterialEnvironment } from "@fourjs/render";
import { Euler } from "./math.js";
import { Texture, UVMapping } from "./texture.js";
import { resourceTables, libraries } from "./json-resources.js";
import { StandardMaterial } from "@fourjs/materials";
import {
  Color,
  MaterialColor,
  MeshMaterialView,
  type ColorRepresentation,
  type MeshBasicMaterialParameters,
} from "./basic.js";

/** Base color, surface, and draw options for metalness and roughness shading. */
export interface MeshStandardMaterialParameters extends MeshBasicMaterialParameters {
  envMap?: Texture | null;
  envMapIntensity?: number;
  envMapRotation?: Euler;
  emissive?: ColorRepresentation;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  flatShading?: boolean;
  alphaTest?: number;
}

/** The native standard material stores the product of emission and intensity. */
export class MeshStandardMaterial extends MeshMaterialView<StandardMaterial> {
  readonly isMeshStandardMaterial = true;
  override readonly type: string = "MeshStandardMaterial";
  #intensity = 1;
  readonly #emissive = new MaterialColor((r, g, b) =>
    this.native.setEmissive(
      r * this.#intensity,
      g * this.#intensity,
      b * this.#intensity,
    ),
  );

  /** `native` replaces the material that this view wraps and then owns. */
  constructor(
    options: MeshStandardMaterialParameters = {},
    native = new StandardMaterial({ blendMode: "source-over" }),
  ) {
    super(native);
    try {
      this.#emissive.setHex(0);
      this.#apply(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  // Mesh.syncResources reads native before each draw. Track the last uploaded
  // matrix per material since a texture can be shared by several surfaces.
  #uploadedMatrix?: Matrix3;
  protected override syncMapTransform(map: MeshStandardMaterial["map"]) {
    if (!map || isRenderTargetTexture(map)) {
      if (this.#uploadedMatrix) {
        super.native.setTextureTransform("map", null);
        this.#uploadedMatrix = undefined;
      }
      return;
    }
    if (map.matrixAutoUpdate) map.updateMatrix();
    if (this.#uploadedMatrix?.equals(map.matrix)) return;
    super.native.setTextureTransform("map", { matrix: map.matrix });
    (this.#uploadedMatrix ??= new Matrix3()).copy(map.matrix);
  }
  #envMap: Texture | null = null;
  #envMapIntensity = 1;
  envMapRotation = new Euler();

  /** The surface borrows this cube, PMREM target texture or panorama. */
  get envMap(): Texture | null {
    return this.#envMap;
  }
  set envMap(value: Texture | null) {
    if (value !== null) {
      if (!(value instanceof Texture) || value.mapping === UVMapping)
        throw new RangeError(
          "An environment requires cube or equirectangular mapping.",
        );
      if (value.disposed) throw new Error("Cannot bind a disposed texture.");
    }
    if (!super.native.disposed)
      setMaterialEnvironment(
        super.native,
        value?.nativeCube ?? null,
        this.#envMapIntensity,
        this.envMapRotation,
      );
    this.#envMap = value;
  }
  get envMapIntensity() {
    return this.#envMapIntensity;
  }
  set envMapIntensity(value: number) {
    if (!Number.isFinite(value) || value < 0)
      throw new RangeError(
        "Environment intensity must be finite and nonnegative.",
      );
    this.#envMapIntensity = value;
  }

  override get native() {
    this.syncMapTransform(super.map);
    // Resolve again on draw so in-place rotations, updated panoramas and
    // disposal of borrowed textures are visible without a material rebuild.
    if (this.#envMap && !super.native.disposed)
      setMaterialEnvironment(
        super.native,
        this.#envMap.nativeCube,
        this.#envMapIntensity,
        this.envMapRotation,
      );
    return super.native;
  }
  override dispose(): void {
    if (this.#envMap) setMaterialEnvironment(super.native, null);
    super.dispose();
  }

  get emissive(): Color {
    return this.#emissive;
  }
  set emissive(value: Color) {
    this.#emissive.copy(value);
  }
  get emissiveIntensity(): number {
    return this.#intensity;
  }
  set emissiveIntensity(value: number) {
    const { r, g, b } = this.#emissive;
    this.native.setEmissive(r * value, g * value, b * value);
    this.#intensity = value;
  }
  get metalness() {
    return this.native.metalness;
  }
  set metalness(value: number) {
    this.native.metalness = value;
  }
  get roughness() {
    return this.native.roughness;
  }
  set roughness(value: number) {
    this.native.roughness = value;
  }
  get flatShading() {
    return this.native.flatShading;
  }
  set flatShading(value: boolean) {
    this.native.flatShading = value;
  }
  get alphaTest() {
    return this.native.alphaCutoff ?? 0;
  }
  set alphaTest(value: number) {
    this.native.alphaCutoff = value === 0 ? null : value;
  }

  #apply(options: MeshStandardMaterialParameters, copyUserData = true): void {
    super.setValues(options, copyUserData);
    if (options.envMapRotation !== undefined)
      this.envMapRotation.copy(options.envMapRotation);
    if (options.envMapIntensity !== undefined)
      this.envMapIntensity = options.envMapIntensity;
    if (options.envMap !== undefined) this.envMap = options.envMap;
    if (options.emissive !== undefined) this.#emissive.set(options.emissive);
    if (options.flatShading !== undefined)
      this.flatShading = options.flatShading;
    for (const field of [
      "emissiveIntensity",
      "metalness",
      "roughness",
      "alphaTest",
    ] as const)
      if (options[field] !== undefined) this[field] = options[field];
  }
  override setValues(
    options: MeshStandardMaterialParameters,
    copyUserData = true,
  ): void {
    this.#apply(options, copyUserData);
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    const tables = resourceTables(meta);
    const base = super.toJSON(tables);
    const envMap = this.#envMap?.toJSON(tables);
    return {
      ...base,
      ...(meta === undefined || typeof meta === "string"
        ? libraries(tables)
        : {}),
      ...(envMap && { envMap: envMap.uuid }),
      envMapRotation: this.envMapRotation.toArray(),
      envMapIntensity: this.envMapIntensity,
      emissive: this.emissive.getHex(),
      emissiveIntensity: this.emissiveIntensity,
      metalness: this.metalness,
      roughness: this.roughness,
      flatShading: this.flatShading,
      alphaTest: this.alphaTest,
    };
  }
  override copy(source: MeshStandardMaterial): this {
    this.setValues(source);
    return this;
  }
  override clone(): MeshStandardMaterial {
    return new MeshStandardMaterial(this);
  }
}

const physicalScalars = [
  "clearcoat",
  "clearcoatRoughness",
  "transmission",
  "thickness",
  "attenuationDistance",
  "ior",
  "specularIntensity",
  "anisotropy",
  "anisotropyRotation",
  "iridescence",
  "iridescenceIOR",
  "sheenRoughness",
  "dispersion",
  "retroreflectivity",
  "diffuseRoughness",
] as const;
/** Additional surface layers and physical transmission options. */
export interface MeshPhysicalMaterialParameters
  extends
    MeshStandardMaterialParameters,
    Partial<Pick<StandardMaterial, (typeof physicalScalars)[number]>> {
  reflectivity?: number;
  specularColor?: ColorRepresentation;
  attenuationColor?: ColorRepresentation;
  sheenColor?: ColorRepresentation;
  sheen?: number;
}

/** Physical extensions of the standard surface, backed by the same native shader family. */
export class MeshPhysicalMaterial extends MeshStandardMaterial {
  readonly isMeshPhysicalMaterial = true;
  override readonly type = "MeshPhysicalMaterial";
  readonly #specular = new MaterialColor((r, g, b) =>
    this.native.setSpecularColor(r, g, b),
  );
  readonly #attenuation = new MaterialColor((r, g, b) =>
    this.native.setAttenuationColor(r, g, b),
  );
  #sheen = 0;
  readonly #sheenColor = new MaterialColor((r, g, b) =>
    this.native.setSheenColor(
      r * this.#sheen,
      g * this.#sheen,
      b * this.#sheen,
    ),
  );
  constructor(
    options: MeshPhysicalMaterialParameters = {},
    native?: StandardMaterial,
  ) {
    super(options, native);
    try {
      this.#sheenColor.setHex(0);
      this.sheenRoughness = 1;
      this.#applyPhysical(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  get specularColor(): Color {
    return this.#specular;
  }
  set specularColor(value: Color) {
    this.#specular.copy(value);
  }
  get attenuationColor(): Color {
    return this.#attenuation;
  }
  set attenuationColor(value: Color) {
    this.#attenuation.copy(value);
  }
  get sheenColor(): Color {
    return this.#sheenColor;
  }
  set sheenColor(value: Color) {
    this.#sheenColor.copy(value);
  }
  get sheen() {
    return this.#sheen;
  }
  set sheen(value: number) {
    const { r, g, b } = this.#sheenColor;
    this.native.setSheenColor(r * value, g * value, b * value);
    this.#sheen = value;
  }
  get reflectivity() {
    return Math.min(1, Math.max(0, (2.5 * (this.ior - 1)) / (this.ior + 1)));
  }
  set reflectivity(value: number) {
    this.ior = (1 + 0.4 * value) / (1 - 0.4 * value);
  }
  get clearcoat() {
    return this.native.clearcoat;
  }
  set clearcoat(value: number) {
    this.native.clearcoat = value;
  }
  get clearcoatRoughness() {
    return this.native.clearcoatRoughness;
  }
  set clearcoatRoughness(value: number) {
    this.native.clearcoatRoughness = value;
  }
  get transmission() {
    return this.native.transmission;
  }
  set transmission(value: number) {
    this.native.transmission = value;
  }
  get thickness() {
    return this.native.thickness;
  }
  set thickness(value: number) {
    this.native.thickness = value;
  }
  get attenuationDistance() {
    return this.native.attenuationDistance;
  }
  set attenuationDistance(value: number) {
    this.native.attenuationDistance = value;
  }
  get ior() {
    return this.native.ior;
  }
  set ior(value: number) {
    this.native.ior = value;
  }
  get specularIntensity() {
    return this.native.specularIntensity;
  }
  set specularIntensity(value: number) {
    this.native.specularIntensity = value;
  }
  get anisotropy() {
    return this.native.anisotropy;
  }
  set anisotropy(value: number) {
    this.native.anisotropy = value;
  }
  get anisotropyRotation() {
    return this.native.anisotropyRotation;
  }
  set anisotropyRotation(value: number) {
    this.native.anisotropyRotation = value;
  }
  get iridescence() {
    return this.native.iridescence;
  }
  set iridescence(value: number) {
    this.native.iridescence = value;
  }
  get iridescenceIOR() {
    return this.native.iridescenceIOR;
  }
  set iridescenceIOR(value: number) {
    this.native.iridescenceIOR = value;
  }
  get sheenRoughness() {
    return this.native.sheenRoughness;
  }
  set sheenRoughness(value: number) {
    this.native.sheenRoughness = value;
  }
  get dispersion() {
    return this.native.dispersion;
  }
  set dispersion(value: number) {
    this.native.dispersion = value;
  }
  get retroreflectivity() {
    return this.native.retroreflectivity;
  }
  set retroreflectivity(value: number) {
    this.native.retroreflectivity = value;
  }
  get diffuseRoughness() {
    return this.native.diffuseRoughness;
  }
  set diffuseRoughness(value: number) {
    this.native.diffuseRoughness = value;
  }
  #applyPhysical(options: MeshPhysicalMaterialParameters): void {
    if (options.specularColor !== undefined)
      this.#specular.set(options.specularColor);
    if (options.attenuationColor !== undefined)
      this.#attenuation.set(options.attenuationColor);
    if (options.sheenColor !== undefined)
      this.#sheenColor.set(options.sheenColor);
    if (options.sheen !== undefined) this.sheen = options.sheen;
    // An explicit optical index takes priority over its derived display value.
    if (options.reflectivity !== undefined && options.ior === undefined)
      this.reflectivity = options.reflectivity;
    for (const field of physicalScalars)
      if (options[field] !== undefined) this[field] = options[field];
  }
  override setValues(
    options: MeshPhysicalMaterialParameters,
    copyUserData = true,
  ): void {
    super.setValues(options, copyUserData);
    this.#applyPhysical(options);
  }
  override toJSON(meta?: unknown): Record<string, unknown> {
    const fields = super.toJSON(meta);
    for (const field of physicalScalars)
      if (field !== "ior") fields[field] = this[field];
    // Reflectivity only represents indices from 1 through 7/3.
    // Preserve out-of-range native values with the explicit optical index.
    if (this.ior === 0 || this.ior > 7 / 3) fields.ior = this.ior;
    return {
      ...fields,
      iridescenceThicknessMinimum: 100,
      iridescenceThicknessMaximum: 400,
      reflectivity: this.reflectivity,
      specularColor: this.specularColor.getHex(),
      attenuationColor: this.attenuationColor.getHex(),
      sheen: this.sheen,
      sheenColor: this.sheenColor.getHex(),
    };
  }
  override clone(): MeshPhysicalMaterial {
    return new MeshPhysicalMaterial(this);
  }
}
