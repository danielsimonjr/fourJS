import { SphericalHarmonics3, type Vector3 } from "@fourjs/math";
import { linked, LinkedColor } from "./fog.js";
export { Fog, FogExp2 } from "./fog.js";
import {
  DirectionalLight as Directional,
  HemisphereLight as Hemisphere,
  PointLight as Point,
  SpotLight as Spot,
  RectAreaLight as Area,
  LightProbe as Probe,
  getLightPower,
  setLightPower,
  type Node,
} from "@fourjs/scene";
import { threeObjectOptics } from "../three-object-optics.js";
import { Color, type ColorRepresentation } from "./basic.js";
import type { Texture } from "./texture.js";
import { createShadow, type LightShadow } from "./shadows.js";
import type { OrthographicCamera, PerspectiveCamera } from "./cameras.js";
export { LightShadow } from "./shadows.js";
import { Object3D } from "./object3d.js";

type Emitter = Directional | Hemisphere | Point | Spot | Area | Probe;
/** Scene emitter with live intensity and linear color. */
export class Light extends Object3D {
  /** Constructor consulted by host node builders. Native rendering uses the light's scene data. */
  declare readonly _lightNode?: new (light: Light) => object;
  /** Register a constructor on this class, including for existing instances. */
  static registerNode<L extends Light>(
    this: { prototype: L },
    node: new (light: L) => object,
  ): void {
    Object.assign(this.prototype, { _lightNode: node });
  }
  readonly isLight = true;
  override type = "Light";
  declare readonly native: Emitter;
  readonly color: Color;
  // Native diffuse light packets already include Lambert's 1/pi.
  constructor(
    color: ColorRepresentation = 0xffffff,
    intensity = 1,
    native: Emitter = new Probe(),
    private readonly divisor = 1,
  ) {
    super(native);
    this.color =
      "color" in native
        ? linked(color, native.color)
        : divisor === 1
          ? new Color(color)
          : new LinkedColor(color, (rgb) => {
              native.sh.coefficients[0]
                .set(...rgb)
                .multiplyScalar(Math.sqrt(4 * Math.PI));
            });
    this.intensity = intensity;
    if ("castShadow" in native)
      Object.defineProperty(this, "castShadow", {
        get: () => native.castShadow,
        set: (value: boolean) => {
          native.castShadow = value;
        },
      });
  }
  get intensity() {
    return this.native.intensity * this.divisor;
  }
  set intensity(value: number) {
    this.native.intensity = value / this.divisor;
  }
  override copy(source: Light, recursive = true): this {
    super.copy(source, recursive);
    this.color.copy(source.color);
    this.intensity = source.intensity;
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    data.object.color = this.color.getHex();
    data.object.intensity = this.intensity;
    return data;
  }
}

/** Direction-independent illumination for the entire scene. */
export class AmbientLight extends Light {
  readonly isAmbientLight = true;
  override type = "AmbientLight";
  declare readonly native: Probe;
  constructor(color?: ColorRepresentation, intensity = 1) {
    super(
      color,
      intensity,
      threeObjectOptics({ type: "AmbientLight" }, new Map()) as Probe,
      Math.PI,
    );
  }
}

abstract class ShadowLight extends Light {
  declare readonly native: Spot | Directional | Point;
  readonly shadow: LightShadow<OrthographicCamera | PerspectiveCamera>;
  constructor(
    color: ColorRepresentation | undefined,
    intensity: number,
    native: Spot | Directional | Point,
  ) {
    super(color, intensity, native, Math.PI);
    this.shadow = createShadow(native);
  }
  override copy(source: ShadowLight, recursive = true): this {
    super.copy(source, recursive);
    this.shadow.copy(source.shadow);
    return this;
  }
  override dispose() {
    super.dispose();
    this.shadow.dispose();
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    data.object.shadow = this.shadow.toJSON();
    return data;
  }
}

abstract class TargetLight extends ShadowLight {
  declare readonly native: Spot | Directional;
  private readonly nodes: Map<string, Node>;
  private aim = new Object3D();
  constructor(
    type: "SpotLight" | "DirectionalLight",
    color: ColorRepresentation | undefined,
    intensity: number,
  ) {
    const nodes = new Map<string, Node>();
    super(
      color,
      intensity,
      threeObjectOptics({ type, target: "aim" }, nodes) as Spot | Directional,
    );
    this.nodes = nodes;
    this.target = this.aim;
    this.position.copy(Object3D.DEFAULT_UP);
    this.updateMatrix();
  }
  get target() {
    return this.aim;
  }
  set target(value: Object3D) {
    this.aim = value;
    this.nodes.set("aim", value.native);
  }
  // The renderer aims at the target. Object3D queries still return the local Z axis.
  override getWorldDirection<T extends Vector3>(out: T): T {
    this.updateWorldMatrix(true, false);
    return out.setFromMatrixColumn(this.matrixWorld, 2).normalize();
  }
  override copy(source: TargetLight, recursive = true): this {
    super.copy(source, recursive);
    this.target = source.target.clone();
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    data.object.target = this.target.uuid;
    return data;
  }
}
/** Parallel rays oriented toward an editable target. */
export class DirectionalLight extends TargetLight {
  readonly isDirectionalLight = true;
  override type = "DirectionalLight";
  declare readonly native: Directional;
  declare readonly shadow: LightShadow<OrthographicCamera>;
  constructor(color?: ColorRepresentation, intensity = 1) {
    super("DirectionalLight", color, intensity);
  }
}

/** Ambient lighting interpolated between sky and ground colors. */
export class HemisphereLight extends Light {
  readonly isHemisphereLight = true;
  override type = "HemisphereLight";
  declare readonly native: Hemisphere;
  readonly groundColor: Color;
  constructor(
    sky?: ColorRepresentation,
    ground: ColorRepresentation = 0xffffff,
    intensity = 1,
  ) {
    super(
      sky,
      intensity,
      threeObjectOptics({ type: "HemisphereLight" }, new Map()) as Hemisphere,
      Math.PI,
    );
    this.position.copy(Object3D.DEFAULT_UP);
    this.updateMatrix();
    this.groundColor = linked(ground, this.native.groundColor);
  }
  override copy(source: HemisphereLight, recursive = true): this {
    super.copy(source, recursive);
    this.groundColor.copy(source.groundColor);
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    data.object.groundColor = this.groundColor.getHex();
    return data;
  }
}

/** Omnidirectional local emitter with distance attenuation. */
export class PointLight extends ShadowLight {
  readonly isPointLight = true;
  override type = "PointLight";
  declare readonly native: Point;
  declare readonly shadow: LightShadow<PerspectiveCamera>;
  constructor(
    color?: ColorRepresentation,
    intensity = 1,
    distance = 0,
    decay = 2,
  ) {
    super(color, intensity, new Point({ range: distance, decay }));
  }
  get distance() {
    return this.native.range;
  }
  set distance(value: number) {
    this.native.range = value;
  }
  get decay() {
    return this.native.decay ?? 2;
  }
  set decay(value: number) {
    this.native.decay = value;
  }
  get power() {
    return getLightPower(this.native);
  }
  set power(value: number) {
    setLightPower(this.native, value);
  }
  override copy(source: PointLight, recursive = true): this {
    super.copy(source, recursive);
    this.distance = source.distance;
    this.decay = source.decay;
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    data.object.distance = this.distance;
    data.object.decay = this.decay;
    return data;
  }
}

/** Targeted cone light with a configurable penumbra. */
export class SpotLight extends TargetLight {
  readonly isSpotLight = true;
  override type = "SpotLight";
  declare readonly native: Spot;
  declare readonly shadow: LightShadow<PerspectiveCamera>;
  private falloff = 0;
  #map: Texture | null = null;
  /** Borrow an image to project inside the light cone. */
  get map(): Texture | null {
    return this.#map;
  }
  set map(image: Texture | null) {
    this.native.projectorMap = image?.native ?? null;
    this.#map = image;
  }
  constructor(
    color?: ColorRepresentation,
    intensity = 1,
    distance = 0,
    angle = Math.PI / 3,
    penumbra = 0,
    decay = 2,
  ) {
    super("SpotLight", color, intensity);
    this.distance = distance;
    this.angle = angle;
    this.penumbra = penumbra;
    this.decay = decay;
  }
  get distance() {
    return this.native.range;
  }
  set distance(value: number) {
    this.native.range = value;
  }
  get decay() {
    return this.native.decay ?? 2;
  }
  set decay(value: number) {
    this.native.decay = value;
  }
  get power() {
    return getLightPower(this.native);
  }
  set power(value: number) {
    setLightPower(this.native, value);
  }
  get angle() {
    return this.native.outerConeAngle;
  }
  set angle(value: number) {
    this.native.outerConeAngle = value;
    this.native.innerConeAngle = value * (1 - this.penumbra);
  }
  get penumbra() {
    return this.falloff;
  }
  set penumbra(value: number) {
    this.falloff = value;
    this.native.innerConeAngle = this.angle * (1 - value);
  }
  override copy(source: SpotLight, recursive = true): this {
    super.copy(source, recursive);
    this.distance = source.distance;
    this.decay = source.decay;
    this.angle = source.angle;
    this.penumbra = source.penumbra;
    this.map = source.map;
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    Object.assign(data.object, {
      distance: this.distance,
      decay: this.decay,
      angle: this.angle,
      ...(this.map && { map: this.map.uuid }),
      penumbra: this.penumbra,
    });
    return data;
  }
}

/** Rectangular emitter with independent width and height. */
export class RectAreaLight extends Light {
  readonly isRectAreaLight = true;
  override type = "RectAreaLight";
  declare readonly native: Area;
  constructor(
    color?: ColorRepresentation,
    intensity = 1,
    width = 10,
    height = 10,
  ) {
    super(color, intensity, new Area({ width, height }));
  }
  get width() {
    return this.native.width;
  }
  set width(value: number) {
    this.native.width = value;
  }
  get height() {
    return this.native.height;
  }
  set height(value: number) {
    this.native.height = value;
  }
  get power() {
    return getLightPower(this.native);
  }
  set power(value: number) {
    setLightPower(this.native, value);
  }
  override copy(source: RectAreaLight, recursive = true): this {
    super.copy(source, recursive);
    this.width = source.width;
    this.height = source.height;
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    data.object.width = this.width;
    data.object.height = this.height;
    return data;
  }
}

/** Low-frequency indirect lighting represented by spherical harmonics. */
export class LightProbe extends Light {
  readonly isLightProbe = true;
  override type = "LightProbe";
  declare readonly native: Probe;
  constructor(sh = new SphericalHarmonics3(), intensity = 1) {
    super(undefined, intensity, new Probe(sh, intensity));
  }
  get sh() {
    return this.native.sh;
  }
  override copy(source: LightProbe, recursive = true): this {
    super.copy(source, recursive);
    this.sh.copy(source.sh);
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    data.object.sh = this.sh.toArray([]);
    return data;
  }
}
