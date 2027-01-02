import {
  createClassicLightingMaterial,
  shaderDGGX,
  shaderGetGeometryRoughness,
  shaderVGGXSmithCorrelated,
  shaderBrdfLambert,
  shaderFSchlick,
  type ClassicLightingInputs,
  type ClassicLightingOptions,
  type LightingSurface,
  type NodeMaterialBuilder,
  type ShaderExpression,
  type SurfaceLightingModel,
} from "@fourjs/materials";
import { Color, type ColorRepresentation } from "./basic.js";
import {
  NormalNodeSurface,
  type MeshNormalNodeMaterialParameters,
} from "./node-material.js";
import { TextureBinding } from "./surface-materials.js";
import type { Texture } from "./texture.js";
import { float, type TslNode } from "./tsl-core.js";
import { materialValue } from "./tsl-uniforms.js";

/** Common lit mesh inputs. An emissive node overrides both emission properties. */
export interface MeshLambertNodeMaterialParameters extends MeshNormalNodeMaterialParameters {
  emissive?: ColorRepresentation;
  emissiveIntensity?: number;
  emissiveNode?: TslNode | null;
}

abstract class LitNodeMaterial extends NormalNodeSurface {
  readonly emissive = new Color(0);
  emissiveIntensity = 1;
  emissiveNode: TslNode | null = null;

  override setValues(options: MeshLambertNodeMaterialParameters) {
    super.setValues(options);
    if (options.emissive !== undefined) this.emissive.set(options.emissive);
    if (options.emissiveIntensity !== undefined)
      this.emissiveIntensity = options.emissiveIntensity;
    if (options.emissiveNode !== undefined)
      this.emissiveNode = options.emissiveNode;
  }
  protected override signature() {
    return [...super.signature(), this.emissiveNode];
  }
  protected lighting(): ClassicLightingOptions {
    return {
      ...this.parameters(),
      model: "lambert",
      hemisphereLighting: true,
      textureCoordinates: { map: this.albedo.transform },
    };
  }
  protected response(b: NodeMaterialBuilder): ClassicLightingInputs {
    return {
      ...this.inputs(b),
      emissive:
        this.input(b, "emissiveNode", this.emissiveNode, "vec3") ??
        materialValue(b, () => this.emissive).multiply(
          materialValue(b, () => this.emissiveIntensity),
        ),
    };
  }
  protected override surface() {
    let builder!: NodeMaterialBuilder;
    const graph = createClassicLightingMaterial(this.lighting(), (b) => {
      builder = b;
      return this.response(b);
    });
    return { builder, graph, lit: true };
  }
}

/** Lambertian diffuse response with scene lighting and typed surface controls. */
export class MeshLambertNodeMaterial extends LitNodeMaterial {
  readonly isMeshLambertNodeMaterial = true;
  override readonly type = "MeshLambertNodeMaterial";
  constructor(options?: MeshLambertNodeMaterialParameters) {
    super();
    if (options) this.setValues(options);
  }
}

/** Normalized Blinn-Phong exponent and highlight color. */
export interface MeshPhongNodeMaterialParameters extends MeshLambertNodeMaterialParameters {
  specular?: ColorRepresentation;
  specularNode?: TslNode | null;
  shininess?: number;
  shininessNode?: TslNode | null;
}

/** Diffuse and specular Blinn-Phong lighting with independently authored lobes. */
export class MeshPhongNodeMaterial extends LitNodeMaterial {
  readonly isMeshPhongNodeMaterial = true;
  override readonly type = "MeshPhongNodeMaterial";
  readonly specular = new Color(0x111111);
  shininess = 30;
  specularNode: TslNode | null = null;
  shininessNode: TslNode | null = null;
  constructor(options?: MeshPhongNodeMaterialParameters) {
    super();
    if (options) this.setValues(options);
  }
  override setValues(options: MeshPhongNodeMaterialParameters) {
    super.setValues(options);
    if (options.specular !== undefined) this.specular.set(options.specular);
    if (options.shininess !== undefined) this.shininess = options.shininess;
    if (options.specularNode !== undefined)
      this.specularNode = options.specularNode;
    if (options.shininessNode !== undefined)
      this.shininessNode = options.shininessNode;
  }
  protected override signature() {
    return [...super.signature(), this.specularNode, this.shininessNode];
  }
  protected override lighting(): ClassicLightingOptions {
    return { ...super.lighting(), model: "phong" };
  }
  protected override response(b: NodeMaterialBuilder): ClassicLightingInputs {
    return {
      ...super.response(b),
      specular:
        this.input(b, "specularNode", this.specularNode, "vec3") ??
        materialValue(b, () => this.specular),
      shininess:
        this.input(b, "shininessNode", this.shininessNode, "float") ??
        materialValue(b, () => this.shininess),
    };
  }
}

/** Optional borrowed texture ramp for the signed light angle. */
export interface MeshToonNodeMaterialParameters extends MeshLambertNodeMaterialParameters {
  gradientMap?: Texture | null;
}

/** Banded diffuse lighting with procedural or texture-based transitions. */
export class MeshToonNodeMaterial extends LitNodeMaterial {
  readonly isMeshToonNodeMaterial = true;
  override readonly type = "MeshToonNodeMaterial";
  readonly #gradient = new TextureBinding("gradientMap");
  constructor(options?: MeshToonNodeMaterialParameters) {
    super();
    this.maps.push(this.#gradient);
    if (options) this.setValues(options);
  }
  get gradientMap() {
    return this.#gradient.value;
  }
  set gradientMap(value: Texture | null) {
    this.#gradient.value = value;
  }
  override setValues(options: MeshToonNodeMaterialParameters) {
    super.setValues(options);
    if (options.gradientMap !== undefined)
      this.gradientMap = options.gradientMap;
  }
  protected override lighting(): ClassicLightingOptions {
    return {
      ...super.lighting(),
      model: "toon",
      gradientMap: this.#gradient.native,
    };
  }
}

/** Per-fragment metallic and perceptual roughness factors for a GGX surface. */
export interface MeshStandardNodeMaterialParameters extends MeshLambertNodeMaterialParameters {
  metalness?: number;
  metalnessNode?: TslNode | null;
  roughness?: number;
  roughnessNode?: TslNode | null;
}

type Lobe = {
  f0: ShaderExpression;
  f90: ShaderExpression;
  coat?: { weight: ShaderExpression; roughness: ShaderExpression };
};

// Cache surface-dependent factors once. Each packed light supplies only its own
// direction, visibility and attenuated irradiance. Dot products are invariant to
// the shared rigid rotation from world space to view space.
function ggx(
  b: NodeMaterialBuilder,
  metalness: ShaderExpression,
  roughness: ShaderExpression,
  lobe: Lobe,
): SurfaceLightingModel {
  // Hoist the view and roughness terms out of the per-light loop. Both
  // lobes see the same half vector, Fresnel exponent and clamped dot products.
  function prepare({ color, normal, viewDirection }: LightingSurface) {
    const diffuse = shaderBrdfLambert(b, {
      diffuseColor: color.multiply(metalness.oneMinus()),
    });
    const f0 = lobe.f0.mix(color, metalness);
    const dotNV = normal.dot(viewDirection).saturate();
    const geometric = shaderGetGeometryRoughness(b, {
      normalViewGeometry: normal,
    });
    function alpha(value: ShaderExpression) {
      // Match the native BRDF's perceptual roughness floor before squaring.
      const adjusted = value.max(0.045).add(geometric).min(1);
      return adjusted.multiply(adjusted);
    }
    const coat = lobe.coat && {
      alpha: alpha(lobe.coat.roughness),
      weight: lobe.coat.weight,
      transmission: shaderFSchlick(b, { f0: 0.04, f90: 1, dotVH: dotNV })
        .multiply(lobe.coat.weight)
        .oneMinus(),
    };
    return { diffuse, f0, dotNV, alpha: alpha(roughness), coat };
  }
  let factors: ReturnType<typeof prepare> | undefined;
  return {
    direct(surface, lightDirection, incident) {
      const { diffuse, f0, dotNV, alpha, coat } = (factors ??=
        prepare(surface));
      const { normal, viewDirection } = surface;
      const dotNL = normal.dot(lightDirection).saturate();
      const sum = lightDirection.add(viewDirection);
      const half = sum.divide(sum.length().max(1e-8));
      const dotNH = normal.dot(half).saturate();
      const dotVH = viewDirection.dot(half).saturate();
      const fresnel = shaderFSchlick(b, { f0: 0, f90: 1, dotVH });
      function distribution(a: ShaderExpression) {
        return shaderVGGXSmithCorrelated(b, {
          alpha: a,
          dotNL,
          dotNV,
        }).multiply(shaderDGGX(b, { alpha: a, dotNH }));
      }
      const specular = f0
        .multiply(fresnel.oneMinus())
        .add(lobe.f90.multiply(fresnel));
      let reflected = diffuse.add(specular.multiply(distribution(alpha)));
      if (coat) {
        const highlight = fresnel
          .multiply(0.96)
          .add(0.04)
          .multiply(distribution(coat.alpha));
        reflected = reflected
          .multiply(coat.transmission)
          .add(highlight.multiply(coat.weight));
      }
      return reflected.multiply(dotNL).multiply(incident);
    },
    indirect(surface, irradiance) {
      const { diffuse, coat } = (factors ??= prepare(surface));
      const scattered = diffuse.multiply(irradiance);
      return coat ? scattered.multiply(coat.transmission) : scattered;
    },
  };
}

/** Metallic GGX under four directional and the first four positional lights. */
export class MeshStandardNodeMaterial extends LitNodeMaterial {
  readonly isMeshStandardNodeMaterial = true;
  override readonly type: string = "MeshStandardNodeMaterial";
  roughness = 1;
  metalness = 0;
  roughnessNode: TslNode | null = null;
  metalnessNode: TslNode | null = null;
  constructor(options?: MeshStandardNodeMaterialParameters) {
    super();
    if (options) this.setValues(options);
  }
  override setValues(options: MeshStandardNodeMaterialParameters) {
    super.setValues(options);
    for (const key of ["roughness", "metalness"] as const)
      if (options[key] !== undefined) this[key] = options[key];
    for (const key of ["roughnessNode", "metalnessNode"] as const)
      if (options[key] !== undefined) this[key] = options[key];
  }
  protected override signature() {
    return [...super.signature(), this.metalnessNode, this.roughnessNode];
  }
  protected override lighting() {
    return { ...super.lighting(), maxPositionalLights: 4 };
  }
  protected lobe(b: NodeMaterialBuilder, _metalness: ShaderExpression): Lobe {
    return { f0: b.constant([0.04, 0.04, 0.04]), f90: b.constant(1) };
  }
  protected override response(b: NodeMaterialBuilder): ClassicLightingInputs {
    const roughness = (
      this.input(b, "roughnessNode", this.roughnessNode, "float") ??
      materialValue(b, () => this.roughness)
    ).saturate();
    const metalness = (
      this.input(b, "metalnessNode", this.metalnessNode, "float") ??
      materialValue(b, () => this.metalness)
    ).saturate();
    return {
      ...super.response(b),
      lightingModel: ggx(b, metalness, roughness, this.lobe(b, metalness)),
    };
  }
}

/** Dielectric reflectance and an optional smooth clearcoat above the base GGX lobe. */
export interface MeshPhysicalNodeMaterialParameters extends MeshStandardNodeMaterialParameters {
  ior?: number;
  iorNode?: TslNode | null;
  specularIntensity?: number;
  specularIntensityNode?: TslNode | null;
  specularColor?: ColorRepresentation;
  specularColorNode?: TslNode | null;
  clearcoat?: number;
  clearcoatNode?: TslNode | null;
  clearcoatRoughness?: number;
  clearcoatRoughnessNode?: TslNode | null;
}

/** GGX with IOR, specular tint and a second clearcoat lobe for punctual lights. */
export class MeshPhysicalNodeMaterial extends MeshStandardNodeMaterial {
  readonly isMeshPhysicalNodeMaterial = true;
  override readonly type: string = "MeshPhysicalNodeMaterial";
  ior = 1.5;
  iorNode: TslNode | null = null;
  specularIntensity = 1;
  specularIntensityNode: TslNode | null = null;
  readonly specularColor = new Color();
  specularColorNode: TslNode | null = null;
  clearcoat = 0;
  clearcoatNode: TslNode | null = null;
  clearcoatRoughness = 0;
  clearcoatRoughnessNode: TslNode | null = null;
  constructor(options?: MeshPhysicalNodeMaterialParameters) {
    super();
    if (options) this.setValues(options);
  }
  override setValues(options: MeshPhysicalNodeMaterialParameters) {
    super.setValues(options);
    if (options.specularColor !== undefined)
      this.specularColor.set(options.specularColor);
    for (const key of [
      "ior",
      "specularIntensity",
      "clearcoat",
      "clearcoatRoughness",
    ] as const)
      if (options[key] !== undefined) this[key] = options[key];
    for (const key of [
      "iorNode",
      "specularColorNode",
      "specularIntensityNode",
      "clearcoatNode",
      "clearcoatRoughnessNode",
    ] as const)
      if (options[key] !== undefined) this[key] = options[key];
  }
  get useClearcoat() {
    return this.clearcoat > 0 || this.clearcoatNode !== null;
  }
  protected override signature() {
    return [
      ...super.signature(),
      this.iorNode,
      this.specularColorNode,
      this.specularIntensityNode,
      this.useClearcoat,
      this.clearcoatNode,
      this.clearcoatRoughnessNode,
    ];
  }
  protected override lighting() {
    const options = super.lighting();
    if (this.useClearcoat) options.maxPositionalLights = 2;
    return options;
  }
  protected override lobe(
    b: NodeMaterialBuilder,
    metalness: ShaderExpression,
  ): Lobe {
    const ior = (
      this.input(b, "iorNode", this.iorNode, "float") ??
      materialValue(b, () => this.ior)
    ).max(1);
    const intensity = (
      this.input(
        b,
        "specularIntensityNode",
        this.specularIntensityNode,
        "float",
      ) ?? materialValue(b, () => this.specularIntensity)
    ).saturate();
    const color =
      this.input(b, "specularColorNode", this.specularColorNode, "vec3") ??
      materialValue(b, () => this.specularColor);
    const reflectance = ior.subtract(1).divide(ior.add(1));
    return {
      f0: color
        .multiply(reflectance.multiply(reflectance))
        .saturate()
        .multiply(intensity),
      f90: intensity.mix(1, metalness),
      coat: this.useClearcoat
        ? {
            weight: (
              this.input(b, "clearcoatNode", this.clearcoatNode, "float") ??
              materialValue(b, () => this.clearcoat)
            ).saturate(),
            roughness: (
              this.input(
                b,
                "clearcoatRoughnessNode",
                this.clearcoatRoughnessNode,
                "float",
              ) ?? materialValue(b, () => this.clearcoatRoughness)
            ).saturate(),
          }
        : undefined,
    };
  }
}

/** Node inputs for directional subsurface backlighting on top of a physical surface. */
export interface MeshSSSNodeMaterialParameters extends MeshPhysicalNodeMaterialParameters {
  thicknessColorNode?: TslNode | null;
  thicknessDistortionNode?: TslNode;
  thicknessAmbientNode?: TslNode;
  thicknessAttenuationNode?: TslNode;
  thicknessPowerNode?: TslNode;
  thicknessScaleNode?: TslNode;
}

/** Illuminate thin surfaces with the native thickness approximation. Setting a color enables scattering. */
export class MeshSSSNodeMaterial extends MeshPhysicalNodeMaterial {
  readonly isMeshSSSNodeMaterial = true;
  override readonly type = "MeshSSSNodeMaterial";
  thicknessColorNode: TslNode | null = null;
  thicknessDistortionNode = float(0.1);
  thicknessAmbientNode = float(0);
  thicknessAttenuationNode = float(0.1);
  thicknessPowerNode = float(2);
  thicknessScaleNode = float(10);
  constructor(options?: MeshSSSNodeMaterialParameters) {
    super();
    if (options) this.setValues(options);
  }
  get useSSS() {
    return this.thicknessColorNode !== null;
  }
  override setValues(options: MeshSSSNodeMaterialParameters) {
    super.setValues(options);
    if (options.thicknessColorNode !== undefined)
      this.thicknessColorNode = options.thicknessColorNode;
    for (const key of [
      "thicknessDistortionNode",
      "thicknessAmbientNode",
      "thicknessAttenuationNode",
      "thicknessPowerNode",
      "thicknessScaleNode",
    ] as const)
      if (options[key] !== undefined) this[key] = options[key];
  }
  protected override signature() {
    return [
      ...super.signature(),
      this.thicknessColorNode,
      this.thicknessDistortionNode,
      this.thicknessAmbientNode,
      this.thicknessAttenuationNode,
      this.thicknessPowerNode,
      this.thicknessScaleNode,
    ];
  }
  protected override lighting() {
    const options = super.lighting();
    if (this.useSSS) options.maxPositionalLights--;
    return options;
  }
  protected override response(b: NodeMaterialBuilder): ClassicLightingInputs {
    const inputs = super.response(b);
    const color = this.input(
      b,
      "thicknessColorNode",
      this.thicknessColorNode,
      "vec3",
    );
    const model = inputs.lightingModel;
    if (!color || !model) return inputs;
    const scalar = (
      key:
        | "thicknessDistortionNode"
        | "thicknessAmbientNode"
        | "thicknessAttenuationNode"
        | "thicknessPowerNode"
        | "thicknessScaleNode",
    ) => {
      const value = this.input(b, key, this[key], "float");
      if (!value) throw new TypeError("Use float for " + key + ".");
      return value;
    };
    const distortion = scalar("thicknessDistortionNode");
    const attenuation = color.multiply(scalar("thicknessAttenuationNode"));
    const ambient = scalar("thicknessAmbientNode");
    const power = scalar("thicknessPowerNode");
    const scale = scalar("thicknessScaleNode");
    const epsilon = b.constant(1e-8);
    let offset: ShaderExpression | undefined;
    inputs.lightingModel = {
      ...model,
      direct(surface, direction, incident) {
        const reflected = model.direct(surface, direction, incident);
        const ray = direction.add(
          (offset ??= surface.normal.multiply(distortion)),
        );
        const backlight = surface.viewDirection
          .dot(ray.negate().divide(ray.length().max(epsilon)))
          .saturate()
          .pow(power)
          .multiply(scale)
          .add(ambient);
        return reflected.add(
          incident.multiply(attenuation).multiply(backlight),
        );
      },
    };
    return inputs;
  }
}
