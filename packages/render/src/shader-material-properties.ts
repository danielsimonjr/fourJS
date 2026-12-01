import { Euler, Matrix4 } from "@fourjs/math";
import {
  getEnvironmentIntensity,
  getEnvironmentLight,
} from "./environment-light.js";
import type { CubeBackgroundOptions } from "./cube-background.js";
import {
  PointMaterial,
  STANDARD_TEXTURE_SLOTS,
  shaderCotangentFrame,
  shaderBumpNormal,
  shaderMeshNormals,
  shaderMeshTangents,
  type ShaderExpression,
  type ShaderGraphBuilder,
  type ShaderFloatType,
  type StandardMaterial,
  type MaterialTexture,
  type StandardTextureSlot,
} from "@fourjs/materials";
import type { ShaderDrawContext } from "./shader-draw-hooks.js";
import { createShaderTransformReader } from "./shader-transform.js";
import { Texture } from "./texture.js";

/** Extra inputs for classic shading, wide-line geometry, sprites and independent opacity masks. */
export interface ShaderMaterialDetails {
  bumpMap?: MaterialTexture | null;
  bumpScale?: number;
  alphaMap?: MaterialTexture | null;
  specularMap?: MaterialTexture | null;
  specular?: readonly [number, number, number];
  shininess?: number;
  reflectivity?: number;
  refractionRatio?: number;
  /** A material-owned lighting map takes precedence over the scene environment for these shader reads. */
  environmentMap?: MaterialTexture | null;
  environmentIntensity?: number;
  environmentRotation?: CubeBackgroundOptions["rotation"];
  emissiveIntensity?: number;
  sheen?: number;
  rotation?: number;
  lineScale?: number;
  lineDashSize?: number;
  lineGapSize?: number;
  lineWidth?: number;
  lineDashOffset?: number;
  pointSize?: number;
  /** Override the texture coordinates for one slot. The default follows its native UV channel and live affine transform. */
  uv?: (
    slot:
      StandardTextureSlot | "lightMap" | "alphaMap" | "specularMap" | "bumpMap",
  ) => ShaderExpression;
  /** Set to false for geometry without a normal stream. Physical roughness then uses only the material factor. */
  hasNormals?: boolean;
  /** Authored view-space base and clearcoat normals, used when the corresponding map is absent. */
  normal?: ShaderExpression;
  /** Object-space normal maps transform directly with the per-draw normal matrix. */
  normalSpace?: "tangent" | "object";
  clearcoatNormal?: ShaderExpression;
}

/** Material factors multiplied by individual channels of their native texture slots. */
const mapped = {
  roughness: ["metalRoughnessMap", "y"],
  metalness: ["metalRoughnessMap", "z"],
  diffuseRoughness: ["diffuseRoughnessMap", "x"],
  clearcoat: ["clearcoatMap", "x"],
  clearcoatRoughness: ["clearcoatRoughnessMap", "y"],
  specularIntensity: ["specularIntensityMap", "w"],
  transmission: ["transmissionMap", "x"],
  thickness: ["thicknessMap", "y"],
  sheenRoughness: ["sheenRoughnessMap", "w"],
} as const;

/** Material values exposed to a surface graph. */
export type ShaderMaterialMember =
  | keyof typeof mapped
  | "color"
  | "refractionRatio"
  | "environmentIntensity"
  | "environmentRotation"
  | "colorChannels"
  | "emissiveChannels"
  | "opacityChannels"
  | "emissive"
  | "opacity"
  | "alphaTest"
  | "specular"
  | "specularColor"
  | "specularStrength"
  | "reflectivity"
  | "shininess"
  | "rotation"
  | "sheen"
  | "anisotropy"
  | "anisotropyVector"
  | "iridescence"
  | "iridescenceIOR"
  | "iridescenceThickness"
  | "ior"
  | "attenuationDistance"
  | "attenuationColor"
  | "dispersion"
  | "retroreflectivity"
  | "lightMap"
  | "ao"
  | "normal"
  | "clearcoatNormal"
  | "lineScale"
  | "lineDashSize"
  | "lineGapSize"
  | "lineWidth"
  | "lineDashOffset"
  | "pointSize";

/** Derived terms used by the physical lighting model after material factors and maps have been evaluated. */
export type ShaderPhysicalTerm =
  | "roughness"
  | "clearcoatRoughness"
  | "alphaT"
  | "anisotropyT"
  | "anisotropyB"
  | "anisotropy"
  | "diffuseContribution"
  | "diffuseRoughness"
  | "specularColor"
  | "specularColorBlended"
  | "specularF90";

type Slot =
  StandardTextureSlot | "lightMap" | "alphaMap" | "specularMap" | "bumpMap";
type Read = (draw: ShaderDrawContext) => number | ArrayLike<number>;

/** Build expressions for a live material's properties. Install update as an object draw hook and dispose the bindings with the graph. */
export class ShaderMaterialProperties {
  readonly #builder: ShaderGraphBuilder;
  readonly #source: StandardMaterial;
  readonly #details: ShaderMaterialDetails;
  readonly #uniforms = new Map<string, Read>();
  readonly #maps = new Map<string, Slot>();
  readonly #expressions = new Map<ShaderMaterialMember, ShaderExpression>();
  #white?: Texture;
  #geometry?: {
    mv: ShaderExpression;
    viewMatrix: ShaderExpression;
    viewPosition: ShaderExpression;
    normals: ReturnType<typeof shaderMeshNormals>;
  };

  constructor(
    builder: ShaderGraphBuilder,
    source: StandardMaterial,
    details: ShaderMaterialDetails = {},
  ) {
    this.#builder = builder;
    this.#source = source;
    this.#details = details;
  }

  /** Read a material factor or evaluated mapped property in the graph. */
  read(member: ShaderMaterialMember): ShaderExpression {
    let expression = this.#expressions.get(member);
    if (!expression) {
      expression = this.#build(member);
      this.#expressions.set(member, expression);
    }
    return expression;
  }
  /** Evaluate a derived physical shading term from the current material, textures and UV transforms. */
  readPhysical(term: ShaderPhysicalTerm): ShaderExpression {
    switch (term) {
      case "roughness":
      case "clearcoatRoughness":
        return this.#materialRoughness(term);
      case "anisotropy":
        return this.read("anisotropy").length().saturate();
      case "alphaT": {
        const strength = this.readPhysical("anisotropy"),
          roughness = this.readPhysical("roughness");
        return roughness
          .multiply(roughness)
          .mix(1, strength.multiply(strength));
      }
      case "anisotropyT":
      case "anisotropyB":
        return this.#anisotropyDirection(term === "anisotropyB");
      case "diffuseContribution":
        return this.read("color").multiply(this.read("metalness").oneMinus());
      case "diffuseRoughness":
        return this.read("diffuseRoughness").saturate();
      case "specularColor": {
        const ior = this.read("ior");
        const reflectance = ior.subtract(1).divide(ior.add(1)).pow(2);
        return this.read("specularColor")
          .multiply(reflectance)
          .min(1)
          .multiply(this.read("specularIntensity"));
      }
      case "specularColorBlended":
        return this.readPhysical("specularColor").mix(
          this.read("color"),
          this.read("metalness"),
        );
      case "specularF90":
        return this.read("specularIntensity").mix(1, this.read("metalness"));
      default:
        throw new RangeError("Unknown physical shading term: " + String(term));
    }
  }

  #surfaceGeometry() {
    if (this.#geometry) return this.#geometry;
    const b = this.#builder,
      s = this.#source;
    const modelView = createShaderTransformReader("modelView"),
      normalView = createShaderTransformReader("normalView");
    const mv = this.#uniform(
      "modelView",
      "mat4",
      (draw) => modelView(draw) as ArrayLike<number>,
    );
    const nm = this.#uniform(
      "modelViewNormal",
      "mat3",
      (draw) => normalView(draw) as ArrayLike<number>,
    );
    const viewMatrix = this.#uniform(
      "viewMatrix",
      "mat4",
      (draw) => draw.view.camera.viewMatrix.elements,
    );
    const viewPosition = b.interpolate(
      mv.multiply(b.vec4(b.attribute("position"), 1)).swizzle("xyz"),
    );
    const normals = shaderMeshNormals(b, {
      viewPosition,
      modelViewNormal: nm,
      viewMatrix,
      side: s.side,
      flatShading: s.flatShading,
      hasNormals: this.#details.hasNormals !== false,
    });
    this.#geometry = { mv, viewMatrix, viewPosition, normals };
    return this.#geometry;
  }

  #materialRoughness(member: "roughness" | "clearcoatRoughness") {
    const roughness = this.read(member).max(0.045);
    if (this.#details.hasNormals === false) return roughness.min(1);
    const normal = this.#surfaceGeometry().normals.viewGeometry;
    const change = normal.dFdx().abs().max(normal.dFdy().abs());
    return roughness
      .add(
        change.swizzle("x").max(change.swizzle("y")).max(change.swizzle("z")),
      )
      .min(1);
  }

  #anisotropyDirection(bitangent: boolean) {
    const b = this.#builder,
      source = this.#source;
    const amount = this.read("anisotropy"),
      length = amount.length();
    const direction = length
      .compare("==", 0)
      .choose(b.constant([1, 0]), amount.divide(length));
    const x = direction.swizzle("x"),
      y = direction.swizzle("y");
    const { mv, viewMatrix, viewPosition, normals } = this.#surfaceGeometry();
    const inputs = {
      modelView: mv,
      viewPosition,
      viewMatrix,
      normals: { ...normals, view: this.read("normal") },
      flatShading: source.flatShading || this.#details.hasNormals === false,
      side: source.side,
    };
    const oriented = (hasTangents: boolean) => {
      const axis = shaderMeshTangents(b, { ...inputs, hasTangents });
      return bitangent
        ? axis.bitangentView.multiply(x).subtract(axis.view.multiply(y))
        : axis.view.multiply(x).add(axis.bitangentView.multiply(y));
    };
    b.define("geometryTangents", false);
    return b.select("geometryTangents", oriented(true), oriented(false));
  }

  #uniform(key: string, type: ShaderFloatType, value: Read) {
    const name = "material_" + key;
    this.#uniforms.set(name, value);
    return this.#builder.uniform(name, type);
  }
  #texture(slot: Slot) {
    if (
      slot === "metalRoughnessMap" &&
      (this.#source.roughnessMap || this.#source.metalnessMap)
    )
      return this.#source.roughnessMap;
    return slot === "alphaMap" || slot === "specularMap" || slot === "bumpMap"
      ? this.#details[slot]
      : this.#source[slot];
  }
  #coordinates(slot: Slot) {
    const b = this.#builder,
      source = this.#source;
    const custom = this.#details.uv?.(slot);
    if (custom) return custom;
    if (slot === "lightMap")
      return source.lightMapChannel === 1 ? b.attribute("uv1") : b.uv();
    if (slot === "alphaMap" || slot === "specularMap" || slot === "bumpMap")
      return b.uv();
    const i = STANDARD_TEXTURE_SLOTS.indexOf(slot) * 8;
    const uv =
      source.textureTransformRows?.[i + 3] === 1 ? b.attribute("uv1") : b.uv();
    const rows = new Float32Array(9);
    rows[8] = 1;
    const matrix = this.#uniform(slot + "Uv", "mat3", () => {
      const t = source.textureTransformRows;
      rows[0] = 1 + (t?.[i] ?? 0);
      rows[1] = t?.[i + 4] ?? 0;
      rows[3] = t?.[i + 1] ?? 0;
      rows[4] = 1 + (t?.[i + 5] ?? 0);
      rows[6] = t?.[i + 2] ?? 0;
      rows[7] = t?.[i + 6] ?? 0;
      return rows;
    });
    return matrix.multiply(b.vec3(uv, 1)).swizzle("xy");
  }
  #sample(slot: Slot) {
    const name = "material_" + slot;
    this.#maps.set(name, slot);
    return this.#builder.sampler(name, this.#coordinates(slot));
  }
  #build(member: ShaderMaterialMember): ShaderExpression {
    const b = this.#builder,
      s = this.#source,
      d = this.#details;
    const scalar = (key: string, fn: Read) => this.#uniform(key, "float", fn);
    const color = (key: string, fn: Read) => this.#uniform(key, "vec3", fn);
    const presence = (slot: Slot) =>
      scalar(slot + "Present", () => Number(Boolean(this.#texture(slot))));
    if (Object.hasOwn(mapped, member)) {
      const key = member as keyof typeof mapped;
      const [packedSlot, channel] = mapped[key];
      const slot =
        key === "metalness" && (s.metalnessMap || s.roughnessMap)
          ? "metalnessMap"
          : packedSlot;
      const value = scalar(key, () => s[key]).multiply(
        this.#sample(slot).swizzle(channel),
      );
      return key === "sheenRoughness" ? value.clamp(0.0001, 1) : value;
    }
    switch (member) {
      case "refractionRatio":
        return scalar(member, () => d.refractionRatio ?? 0.98);
      case "environmentIntensity":
        return scalar(member, ({ scene }) =>
          d.environmentMap
            ? (d.environmentIntensity ?? 1)
            : getEnvironmentIntensity(scene),
        );
      case "environmentRotation": {
        const matrix = new Matrix4(),
          angles = new Euler();
        return this.#uniform(member, "mat4", ({ scene }) => {
          const environment = d.environmentMap
            ? undefined
            : getEnvironmentLight(scene);
          const rotation = environment
            ? environment.rotation
            : d.environmentRotation;
          if (!rotation) return matrix.identity().elements;
          angles.set(
            rotation.x,
            rotation.y,
            rotation.z,
            rotation.order ?? "XYZ",
          );
          return matrix.makeRotationFromEuler(angles).transpose().elements;
        });
      }
      case "color":
        return this.read("colorChannels").swizzle("xyz");
      case "colorChannels": {
        const rgb = this.#uniform("color", "vec4", () => s.baseColor).swizzle(
          "xyz",
        );
        return b.vec4(rgb, 1).multiply(this.#sample("map"));
      }
      case "opacity":
        return this.read("opacityChannels").swizzle("x");
      case "opacityChannels":
        return this.#sample("alphaMap").multiply(
          scalar("opacity", () => s.opacity),
        );
      case "alphaTest":
        return scalar(member, () => s.alphaCutoff ?? 0);
      case "emissive":
        return this.read("emissiveChannels").swizzle("xyz");
      case "emissiveChannels": {
        const rgb = color("emissive", () => s.emissive).multiply(
          scalar("emissiveIntensity", () => d.emissiveIntensity ?? 1),
        );
        return b.vec4(rgb, 1).multiply(this.#sample("emissiveMap"));
      }
      case "specularColor":
        return color(member, () => s.specularColor).multiply(
          this.#sample("specularColorMap").swizzle("xyz"),
        );
      case "specularStrength":
        return this.#sample("specularMap").swizzle("x");
      case "specular":
        return color(member, () => d.specular ?? s.specularColor);
      case "sheen":
        return color("sheenColor", () => s.sheenColor)
          .multiply(scalar(member, () => d.sheen ?? 1))
          .multiply(this.#sample("sheenColorMap").swizzle("xyz"));
      case "anisotropyVector":
        return this.#uniform(member, "vec2", () => [
          s.anisotropy * Math.cos(s.anisotropyRotation),
          s.anisotropy * Math.sin(s.anisotropyRotation),
        ]);
      case "anisotropy": {
        const base = this.read("anisotropyVector"),
          sample = this.#sample("anisotropyMap");
        const x = base.swizzle("x"),
          y = base.swizzle("y");
        const rotated = b.matrixFromColumns(
          b.vec2(x, y),
          b.vec2(y.negate(), x),
        );
        const direction = sample
          .swizzle("xy")
          .multiply(2)
          .subtract(1)
          .normalize()
          .multiply(sample.swizzle("z"));
        return presence("anisotropyMap").choose(
          rotated.multiply(direction),
          base,
        );
      }
      case "iridescenceThickness": {
        const low = scalar(
            "thicknessMinimum",
            () => s.iridescenceThicknessRange[0],
          ),
          high = scalar(
            "thicknessMaximum",
            () => s.iridescenceThicknessRange[1],
          );
        return low.add(
          high
            .subtract(low)
            .multiply(this.#sample("iridescenceThicknessMap").swizzle("y")),
        );
      }
      case "lightMap":
        return this.#sample("lightMap")
          .swizzle("xyz")
          .multiply(
            scalar("lightIntensity", () =>
              s.lightMap ? s.lightMapIntensity : 0,
            ),
          );
      case "ao":
        return this.#sample("occlusionMap")
          .swizzle("x")
          .subtract(1)
          .multiply(scalar("occlusionStrength", () => s.occlusionStrength))
          .add(1);
      case "attenuationColor":
        return color(member, () => s.attenuationColor);
      case "reflectivity":
        return scalar(
          member,
          () =>
            d.reflectivity ??
            Math.min(1, Math.max(0, (2.5 * (s.ior - 1)) / (s.ior + 1))),
        );
      case "iridescence":
      case "iridescenceIOR":
      case "ior":
      case "dispersion":
      case "retroreflectivity":
        return scalar(member, () => s[member]);
      case "attenuationDistance":
        return scalar(member, () =>
          Math.min(s.attenuationDistance, 3.4028234663852886e38),
        );
      case "lineScale":
      case "lineDashSize":
      case "lineGapSize":
      case "lineWidth":
        return scalar(member, () => d[member] ?? 1);
      case "rotation":
      case "lineDashOffset":
        return scalar(member, () => d[member] ?? 0);
      case "shininess":
        return scalar(member, () => d.shininess ?? 30);
      case "pointSize":
        return scalar(
          member,
          () => d.pointSize ?? (s instanceof PointMaterial ? s.size : 1),
        );
      case "normal":
      case "clearcoatNormal": {
        const { mv, viewMatrix, viewPosition, normals } =
          this.#surfaceGeometry();
        const slot = member === "normal" ? "normalMap" : "clearcoatNormalMap";
        const tex = this.#sample(slot).swizzle("xyz").multiply(2).subtract(1);
        const strengths = new Float32Array(2);
        const strength = this.#uniform(member + "Scale", "vec2", () => {
          const coat = member === "clearcoatNormal";
          strengths[0] = coat ? s.clearcoatNormalScale : s.normalScale;
          const y = coat ? s.clearcoatNormalScaleY : s.normalScaleY;
          strengths[1] = (coat ? s.clearcoatNormalMapFlipY : s.normalMapFlipY)
            ? -y
            : y;
          return strengths;
        });
        let xy = tex.swizzle("xy").multiply(strength);
        if (s.flatShading && s.side === "back") xy = xy.negate();
        if (s.flatShading && s.side === "double")
          xy = xy.multiply(b.faceDirection());
        const decoded = b.vec3(xy, tex.swizzle("z"));
        let mappedNormal: ShaderExpression;
        if (member === "normal" && d.normalSpace === "object") {
          mappedNormal = normals.toView(decoded);
        } else {
          const uv = this.#coordinates(slot);
          const derived = shaderCotangentFrame(
            b,
            viewPosition,
            normals.view,
            uv,
          );
          const axes = shaderMeshTangents(b, {
            normals,
            viewMatrix,
            modelView: mv,
            viewPosition,
            side: s.side,
            flatShading: s.flatShading,
          });
          const authored = b.matrixFromColumns(
            axes.view,
            axes.bitangentView,
            normals.view,
          );
          b.define("geometryTangents", false);
          mappedNormal = b
            .select("geometryTangents", authored, derived)
            .multiply(decoded)
            .normalize();
        }
        let base =
          (member === "normal" ? d.normal : d.clearcoatNormal) ?? normals.view;
        if (member === "normal") {
          const uv = this.#coordinates("bumpMap");
          this.#maps.set("material_bumpMap", "bumpMap");
          const bump = shaderBumpNormal(
            b,
            viewPosition,
            normals.view,
            uv,
            (coords) => b.sampler("material_bumpMap", coords).swizzle("x"),
            scalar("bumpScale", () => d.bumpScale ?? 1),
            s.side,
          );
          base = presence("bumpMap").choose(bump, base);
        }
        return presence(slot).choose(mappedNormal, base);
      }
    }
    throw new RangeError("Unknown shader material member: " + member);
  }

  /** Refresh only reachable bindings before the graph material is drawn. */
  readonly update = (draw: ShaderDrawContext): void => {
    const target = draw.item.material;
    for (const { name } of target.reflection.uniforms) {
      const read = this.#uniforms.get(name);
      if (read) target.setUniform(name, read(draw));
    }
    for (const { name } of target.reflection.textures) {
      const slot = this.#maps.get(name);
      if (!slot) continue;
      const texture =
        this.#texture(slot) ??
        (this.#white ??= new Texture({
          width: 1,
          height: 1,
          data: new Uint8Array([255, 255, 255, 255]),
          role: "data",
        }));
      target.setTexture(name, texture);
    }
  };

  /** Release the neutral texture used while optional maps are absent. The source owns its own textures. */
  dispose(): void {
    this.#white?.dispose();
    this.#white = undefined;
  }
}
