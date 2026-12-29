import { vector } from "./three-object-data.js";
import { readThreeColor } from "./three-color.js";
import { Matrix4, SphericalHarmonics3, Vector3 } from "@fourjs/math";
import {
  DirectionalLight,
  HemisphereLight,
  Group,
  LightProbe,
  MAXIMUM_SHADOW_MAP_SIZE,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  RectAreaLight,
  SpotLight,
  setSpotShadowProjection,
  resolveWorldTransform,
  type CameraViewOffset,
  type Node,
  type IesAngularTexture,
} from "@fourjs/scene";

type RecordData = Readonly<Record<string, unknown>>;
// Object3D.toJSON fields shared with ordinary scene containers. Unknown payload
// fields may require rendering, resource resolution or application behavior.
const containerFields = /* @__PURE__ */ new Set([
  "uuid",
  "type",
  "name",
  "children",
  "matrix",
  "position",
  "quaternion",
  "rotation",
  "scale",
  "pivot",
  "matrixAutoUpdate",
  "visible",
  "layers",
  "userData",
  "animations",
  "up",
  "static",
  "castShadow",
  "receiveShadow",
  "frustumCulled",
  "renderOrder",
]);
const origin = /* @__PURE__ */ new Vector3(),
  eye = /* @__PURE__ */ new Vector3(),
  targetPosition = /* @__PURE__ */ new Vector3(),
  view = /* @__PURE__ */ new Matrix4();
function value(data: RecordData, key: string, fallback: number): number {
  const v = data[key] ?? fallback;
  if (typeof v !== "number" || !Number.isFinite(v))
    throw new RangeError("Invalid Three optics field: " + key);
  return v;
}
function record(input: unknown): RecordData {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new TypeError("Expected Three optics record.");
  return input as RecordData;
}
function worldPosition(node: Node | undefined, out: Vector3) {
  return node
    ? out.setFromMatrixPosition(resolveWorldTransform(node))
    : out.copy(origin);
}
class Target {
  constructor(readonly resolve: () => Node | undefined) {}
  direction(light: Node, out: Vector3) {
    worldPosition(light, eye);
    return worldPosition(this.resolve(), out).sub(eye).normalize();
  }
}
class TargetDirectional extends DirectionalLight {
  target!: Target;
  readonly lens = new OrthographicCamera({
    left: -5,
    right: 5,
    bottom: -5,
    top: 5,
  });
  getWorldTargetPosition(out: Vector3) {
    return worldPosition(this.target.resolve(), out);
  }
  override getWorldDirection(out: Vector3) {
    return this.target.direction(this, out);
  }
  override computeShadowMatrix(out: Matrix4) {
    worldPosition(this, eye);
    worldPosition(this.target.resolve(), targetPosition);
    view
      .identity()
      .lookAt(eye, targetPosition, this.lens.up)
      .setPosition(eye)
      .invert();
    if (
      this.lens.near !== this.shadow.near ||
      this.lens.far !== this.shadow.far
    ) {
      this.lens.near = this.shadow.near;
      this.lens.far = this.shadow.far;
      this.lens.updateProjectionMatrix();
    }
    return out.multiplyMatrices(this.lens.projectionMatrix, view);
  }
}
class TargetSpot extends SpotLight {
  target!: Target;
  getWorldTargetPosition(out: Vector3) {
    return worldPosition(this.target.resolve(), out);
  }
  override getWorldDirection(out: Vector3) {
    return this.target.direction(this, out);
  }
}
class PositionHemisphere extends HemisphereLight {
  override getWorldUp(out: Vector3) {
    return worldPosition(this, out).normalize();
  }
}
function camera(data: RecordData) {
  const near = value(data, "near", 0.1),
    far = value(data, "far", 2000),
    zoom = value(data, "zoom", 1);
  const c =
    data.type === "PerspectiveCamera"
      ? new PerspectiveCamera({
          fieldOfView: (value(data, "fov", 50) * Math.PI) / 180,
          aspect: value(data, "aspect", 1),
          near,
          far,
          zoom,
          focus: value(data, "focus", 10),
          filmGauge: value(data, "filmGauge", 35),
          filmOffset: value(data, "filmOffset", 0),
          autoAspect: false,
        })
      : new OrthographicCamera({
          left: value(data, "left", -1),
          right: value(data, "right", 1),
          top: value(data, "top", 1),
          bottom: value(data, "bottom", -1),
          near,
          far,
          zoom,
        });
  c.ignoreViewScale = true;
  if (data.focus !== undefined)
    c.metadata.threeFocus = value(data, "focus", 10);
  applyViewOffset(c, data);
  return c;
}
function positiveViewDimension(n: unknown): n is number {
  return typeof n === "number" && n > 0 && Number.isFinite(n);
}
function validateEnabledViewTile(tile: RecordData): void {
  for (const key of [
    "fullWidth",
    "fullHeight",
    "offsetX",
    "offsetY",
    "width",
    "height",
  ] as const) {
    const v = tile[key];
    if (!(key in tile) || typeof v !== "number" || !Number.isFinite(v))
      throw new RangeError("Invalid Three optics field: " + key);
  }
  if (
    !positiveViewDimension(tile.fullWidth) ||
    !positiveViewDimension(tile.fullHeight) ||
    !positiveViewDimension(tile.width) ||
    !positiveViewDimension(tile.height)
  )
    throw new RangeError(
      "Camera view dimensions must be finite and positive, with finite offsets.",
    );
}
function applyViewOffset(
  c: OrthographicCamera | PerspectiveCamera,
  data: RecordData,
) {
  if (data.view) {
    const tile = record(data.view);
    // r187's ObjectLoader assigns the serialized tile verbatim instead of
    // calling setViewOffset, so the authored full-image aspect survives; only
    // the projection is recomputed from the recorded tile.
    // Copied as own data properties, so a "__proto__" member of the record
    // cannot supply inherited fields that skip the validation below.
    c.view = { ...tile } as unknown as CameraViewOffset;
    if (tile.enabled) validateEnabledViewTile(tile);
    c.updateProjectionMatrix();
  }
}
function shadow(
  light: DirectionalLight | PointLight | SpotLight,
  data: RecordData,
) {
  light.castShadow = data.castShadow === true;
  if (!data.shadow) return;
  const s = record(data.shadow),
    c = record(s.camera);
  if (c.up !== undefined) {
    const [x, y, z] = vector(c.up, 3);
    if (x !== 0 || y !== 1 || z !== 0) {
      if (light instanceof TargetDirectional) light.lens.up.set(x, y, z);
      else if (light instanceof PointLight || light instanceof SpotLight)
        light.shadow.cameraUp = new Vector3(x, y, z);
    }
  }
  const settings = light.shadow;
  settings.bias = -value(s, "bias", 0);
  settings.intensity = value(s, "intensity", 1);
  settings.normalBias = value(s, "normalBias", 0);
  if (s.radius !== undefined)
    settings.radius = value(s, "radius", settings.radius);
  if (s.blurSamples !== undefined)
    settings.blurSamples = value(s, "blurSamples", settings.blurSamples);
  if (s.mapType !== undefined)
    settings.mapType = value(s, "mapType", settings.mapType);
  const size = s.mapSize;
  if (Array.isArray(size) && size.length === 2)
    // Three sets no limit on the map; the scene's largest is used past it.
    settings.mapSize = Math.min(
      MAXIMUM_SHADOW_MAP_SIZE,
      Math.max(
        value({ w: size[0] }, "w", 512),
        value({ h: size[1] }, "h", 512),
      ),
    );
  if (light instanceof SpotLight) {
    const tileAspect =
      Array.isArray(size) && size.length === 2
        ? value({ w: size[0] }, "w", 512) / value({ h: size[1] }, "h", 512)
        : 1;
    setSpotShadowProjection(
      light,
      value(s, "focus", 1),
      value(s, "aspect", 1) * tileAspect,
    );
  }
  settings.near = value(c, "near", 0.5);
  settings.far = value(c, "far", 500);
  if (light instanceof TargetDirectional) {
    const lens = light.lens;
    lens.left = value(c, "left", -5);
    lens.right = value(c, "right", 5);
    lens.bottom = value(c, "bottom", -5);
    lens.top = value(c, "top", 5);
    lens.zoom = value(c, "zoom", 1);
    lens.near = settings.near;
    lens.far = settings.far;
    lens.updateProjectionMatrix();
    applyViewOffset(lens, c);
    light.shadow.extent = Math.max(
      Math.abs(lens.left),
      Math.abs(lens.right),
      Math.abs(lens.bottom),
      Math.abs(lens.top),
    );
  }
}
// Keep AmbientLight distinct from directional SH probes: surface shader graphs
// and lit materials both consume the scene ambient sum.
class AmbientProbe extends LightProbe {
  override addDiffuseCoefficients(
    coefficients: Float32Array,
    out?: number[],
  ): void {
    if (!out) return super.addDiffuseCoefficients(coefficients);
    const c = this.sh.coefficients[0];
    const scale = this.intensity / Math.sqrt(4 * Math.PI);
    out[0] += c.x * scale;
    out[1] += c.y * scale;
    out[2] += c.z * scale;
  }
}

/** Builds cameras and emitters using Three's serialized optics and live UUID target references. */
export function threeObjectOptics(
  data: RecordData,
  nodes: ReadonlyMap<string, Node>,
  resolveTexture?: (key: string) => IesAngularTexture | undefined,
): Node {
  if (data.type === "PerspectiveCamera" || data.type === "OrthographicCamera")
    return camera(data);
  return threeObjectLight(data, nodes, resolveTexture);
}

function threeObjectLight(
  data: RecordData,
  nodes: ReadonlyMap<string, Node>,
  resolveTexture?: (key: string) => IesAngularTexture | undefined,
): Node {
  const color = readThreeColor(data.color ?? 0xffffff, "light.color"),
    sourceIntensity = value(data, "intensity", 1),
    // Native punctual and ambient terms carry Lambert’s 1/π in the light packet.
    intensity = sourceIntensity / Math.PI;
  if (data.type === "AmbientLight") {
    const probe = new AmbientProbe(undefined, intensity);
    probe.sh.coefficients[0]
      .set(...color)
      .multiplyScalar(Math.sqrt(4 * Math.PI));
    return probe;
  }
  if (data.type === "LightProbe") {
    const sh = data.sh;
    if (
      !Array.isArray(sh) ||
      sh.length !== 27 ||
      sh.some((v) => typeof v !== "number" || !Number.isFinite(v))
    )
      throw new RangeError("Invalid Three light probe coefficients.");
    return new LightProbe(
      new SphericalHarmonics3().fromArray(sh),
      sourceIntensity,
    );
  }
  if (data.type === "HemisphereLight") {
    const hemisphere = new PositionHemisphere({
      color,
      groundColor: readThreeColor(
        data.groundColor ?? 0xffffff,
        "light.groundColor",
      ),
      intensity,
    });
    if (data.position === undefined) hemisphere.transform.position.set(0, 1, 0);
    return hemisphere;
  }
  if (data.type === "RectAreaLight")
    return new RectAreaLight({
      color,
      intensity: sourceIntensity,
      width: value(data, "width", 10),
      height: value(data, "height", 10),
    });
  let light: TargetDirectional | PointLight | TargetSpot;
  const range = value(data, "distance", 0);
  if (data.type === "DirectionalLight")
    light = new TargetDirectional({ color, intensity });
  else if (data.type === "PointLight")
    light = new PointLight({
      color,
      intensity,
      range,
      decay: value(data, "decay", 2),
    });
  else if (data.type === "SpotLight") {
    const outer = value(data, "angle", Math.PI / 3);
    light = new TargetSpot({
      color,
      intensity,
      range,
      decay: value(data, "decay", 2),
      outerConeAngle: outer,
      innerConeAngle: outer * (1 - value(data, "penumbra", 0)),
    });
  } else {
    if (
      typeof data.type === "string" &&
      data.type.length > 0 &&
      Object.keys(data).every((k) => containerFields.has(k))
    )
      return new Group();
    throw new RangeError("Unsupported Three Object node: " + String(data.type));
  }
  if (
    (light instanceof TargetDirectional || light instanceof TargetSpot) &&
    data.position === undefined
  )
    // r187's `DirectionalLight` and `SpotLight` constructors start at
    // `Object3D.DEFAULT_UP` — (0, 1, 0) — so an unpositioned record lights
    // downward, not along −Z. Assign only when the record is silent; an
    // authored position (or matrix) overrides it in the shared transform pass.
    light.transform.position.set(0, 1, 0);
  if (light instanceof TargetDirectional || light instanceof TargetSpot)
    light.target = new Target(() =>
      typeof data.target === "string" ? nodes.get(data.target) : undefined,
    );
  if (data.map !== undefined) {
    const texture =
      typeof data.map === "string" ? resolveTexture?.(data.map) : undefined;
    if (!(light instanceof SpotLight) || !texture)
      throw new RangeError("Unknown Three spotlight texture UUID");
    light.projectorMap = texture;
  }
  shadow(light, data);
  return light;
}

/** Gets the live target imported for an emitter, or null for the Three scene origin. */
export function threeLightTarget(light: DirectionalLight | SpotLight) {
  return light instanceof TargetDirectional || light instanceof TargetSpot
    ? (light.target.resolve() ?? null)
    : undefined;
}

/** Reads the authored orthographic lens of an imported directional shadow. */
export function threeDirectionalLens(light: DirectionalLight) {
  return light instanceof TargetDirectional ? light.lens : undefined;
}

/** Identifies the ambient-only and position-oriented native adapters used during ObjectLoader import. */
export function threeLightAdapter(node: Node) {
  return node instanceof AmbientProbe
    ? "ambient"
    : node instanceof PositionHemisphere
      ? "hemisphere"
      : undefined;
}
