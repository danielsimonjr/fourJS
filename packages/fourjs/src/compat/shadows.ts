import {
  DirectionalLight,
  MAXIMUM_SHADOW_MAP_SIZE,
  PointLight,
  PunctualLightShadow,
  SpotLight,
  setSpotShadowProjection,
} from "@fourjs/scene";
import {
  computeAtlasGrid,
  MAX_SPOT_SHADOW_FOV,
  SHADOW_CUBE_FACES,
} from "@fourjs/render";
import { threeDirectionalLens } from "../three-object-optics.js";
import {
  type Camera,
  OrthographicCamera,
  PerspectiveCamera,
} from "./cameras.js";
import type { ShadowLight } from "./shadow-map.js";
import {
  Frustum,
  Matrix4,
  Vector2,
  Vector3,
  Vector4,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "./math.js";

type Source = DirectionalLight | SpotLight | PointLight;
type Resource = { dispose(): void };
type Lens = OrthographicCamera | PerspectiveCamera;

function checkSize(value: number) {
  if (!Number.isInteger(value) || value < 1 || value > MAXIMUM_SHADOW_MAP_SIZE)
    throw new RangeError(
      "Expected a positive integer shadow map dimension up to " +
        String(MAXIMUM_SHADOW_MAP_SIZE) +
        ".",
    );
}

// Vector mutations use set(), but x and y also accept direct assignments.
// Check both axes before a multi-component edit publishes either one.
class MapSize extends Vector2 {
  override set(x: number, y: number): this {
    checkSize(x);
    checkSize(y);
    return super.set(x, y);
  }
}

/** A light's projection, receiver matrix and per-light atlas settings. */
export class LightShadow<C extends Camera = Camera> {
  readonly isLightShadow = true;
  readonly mapSize: Vector2 = new MapSize(512, 512);
  readonly matrix = new Matrix4();
  // The renderer owns its packed atlas. Explicitly assigned resources remain
  // under the application's control until this shadow is disposed.
  map: Resource | null = null;
  mapPass: Resource | null = null;
  private cone = 1;
  private ratio = 1;
  readonly #settings: Source["shadow"];
  readonly #projection = new Matrix4();
  readonly #frustum = new Frustum();
  readonly #target = new Vector3();
  readonly #extents = new Vector2(1, 1);
  readonly #viewports: Vector4[] = [];
  #kind: "directional" | "point" | "spot" | undefined;

  constructor(
    readonly camera: C,
    private readonly light?: Source,
  ) {
    const shadow = (this.#settings =
      light?.shadow ?? new PunctualLightShadow());
    shadow.mapSize = 512;
    this.bias = 0;
    shadow.normalBias = 0;
    shadow.near = 0.5;
    shadow.far = 500;
    shadow.blurSamples = 8;
    shadow.mapType = 1009;
    for (const key of ["x", "y"] as const) {
      let size = 512;
      Object.defineProperty(this.mapSize, key, {
        get: () => size,
        set: (value: number) => {
          checkSize(value);
          const x = key === "x" ? value : this.mapSize.x;
          const y = key === "y" ? value : this.mapSize.y;
          this.project(this.focus, this.aspect, x, y);
          shadow.mapSize = Math.max(x, y);
          size = value;
        },
      });
    }
    if (!light) return;
    this.#kind =
      light instanceof DirectionalLight
        ? "directional"
        : light instanceof PointLight
          ? "point"
          : "spot";
    for (const key of ["near", "far"] as const)
      Object.defineProperty(camera, key, {
        get: () => shadow[key],
        set: (value: number) => {
          shadow[key] = value;
          camera.native[key] = value;
        },
      });
    if (
      light instanceof DirectionalLight &&
      camera instanceof OrthographicCamera
    ) {
      const lens = threeDirectionalLens(light);
      if (lens) {
        for (const key of ["left", "right", "top", "bottom", "zoom"] as const)
          Object.defineProperty(camera, key, {
            get: () => lens[key],
            set: (value: number) => {
              camera.native[key] = lens[key] = value;
              lens.updateProjectionMatrix();
            },
          });
      }
    }
    if (light instanceof SpotLight) light.shadow.cameraUp = camera.up;
    this.project();
  }
  get isDirectionalLightShadow() {
    return this.#kind === "directional";
  }
  get isSpotLightShadow() {
    return this.#kind === "spot";
  }
  get isPointLightShadow() {
    return this.#kind === "point";
  }
  private project(
    focus = this.focus,
    aspect = this.aspect,
    width = this.mapSize.x,
    height = this.mapSize.y,
  ) {
    if (this.light instanceof SpotLight)
      setSpotShadowProjection(this.light, focus, (aspect * width) / height);
  }
  get focus() {
    return this.cone;
  }
  set focus(value: number) {
    this.project(value);
    this.cone = value;
  }
  get aspect() {
    return this.ratio;
  }
  set aspect(value: number) {
    this.project(this.focus, value);
    this.ratio = value;
  }
  get autoUpdate() {
    return this.#settings.autoUpdate;
  }
  set autoUpdate(value: boolean) {
    this.#settings.autoUpdate = value;
  }
  get needsUpdate() {
    return this.#settings.needsUpdate;
  }
  set needsUpdate(value: boolean) {
    this.#settings.needsUpdate = value;
  }
  get intensity() {
    return this.#settings.intensity;
  }
  set intensity(value: number) {
    this.#settings.intensity = value;
  }
  get bias() {
    return -this.#settings.bias;
  }
  set bias(value: number) {
    this.#settings.bias = -value;
  }
  get normalBias() {
    return this.#settings.normalBias;
  }
  set normalBias(value: number) {
    this.#settings.normalBias = value;
  }
  get radius() {
    return this.#settings.radius;
  }
  set radius(value: number) {
    this.#settings.radius = value;
  }
  get blurSamples() {
    return this.#settings.blurSamples;
  }
  set blurSamples(value: number) {
    this.#settings.blurSamples = value;
  }
  get mapType() {
    return this.#settings.mapType;
  }
  set mapType(value: number) {
    this.#settings.mapType = value;
  }
  /** A point light reuses this camera and frustum for the most recently selected face. */
  getCamera(_index = 0) {
    return this.camera;
  }
  getFrustum(_index = 0) {
    return this.#frustum;
  }
  getViewportCount() {
    return this.isPointLightShadow ? SHADOW_CUBE_FACES.length : 1;
  }
  /** Tile extents for this light in isolation, independent of other atlas residents. */
  getFrameExtents() {
    if (!this.#viewports.length) {
      const grid: number[] = [];
      computeAtlasGrid(this.getViewportCount(), 1, grid);
      const [columns, rows] = grid;
      this.#extents.set(columns, rows);
      for (let i = 0; i < this.getViewportCount(); i++)
        this.#viewports.push(
          new Vector4(i % columns, Math.floor(i / columns), 1, 1),
        );
    }
    return this.#extents;
  }
  private checkViewport(index: number) {
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= this.getViewportCount()
    )
      throw new RangeError("Invalid shadow viewport.");
  }
  getViewport(index = 0): Vector4 {
    this.checkViewport(index);
    this.getFrameExtents();
    return this.#viewports[index];
  }
  /** Refresh the camera and world-space caster bounds for a light or one cube face. */
  updateMatrices(light: ShadowLight, viewportIndex = 0): void {
    this.checkViewport(viewportIndex);
    const camera = this.camera;
    light.getWorldPosition(camera.position);
    if (
      (this.isSpotLightShadow || this.isPointLightShadow) &&
      camera instanceof PerspectiveCamera &&
      "distance" in light
    ) {
      if (light.distance > camera.near) camera.far = light.distance;
      // The atlas uses square 90° point faces. Spotlight focal angles
      // use the same bounds as the native perspective shadow writer.
      if (this.isPointLightShadow) {
        camera.fov = 90;
        camera.aspect = 1;
      } else if ("angle" in light) {
        const fov = Math.min(
          MAX_SPOT_SHADOW_FOV,
          Math.max(0.01, 2 * light.angle * this.focus),
        );
        camera.fov = (fov * 180) / Math.PI;
        camera.aspect = (this.aspect * this.mapSize.x) / this.mapSize.y;
      }
    }
    if (
      camera instanceof OrthographicCamera ||
      camera instanceof PerspectiveCamera
    )
      camera.updateProjectionMatrix();
    if (
      this.light instanceof DirectionalLight &&
      camera instanceof OrthographicCamera
    ) {
      const lens = threeDirectionalLens(this.light);
      if (lens) {
        lens.up.copy(camera.up);
        lens.view = camera.view;
        lens.updateProjectionMatrix();
      }
    }
    if ("target" in light) light.target.getWorldPosition(this.#target);
    else {
      const index =
        camera.coordinateSystem === WebGPUCoordinateSystem && viewportIndex < 2
          ? 1 - viewportIndex
          : viewportIndex;
      const face = SHADOW_CUBE_FACES[index];
      this.#target.set(...face.forward).add(camera.position);
      camera.up.set(...face.up);
    }
    if (this.isPointLightShadow) {
      // Receiver vectors are relative to the world-space light position,
      // before we transform a parented shadow camera into local space.
      const { x, y, z } = camera.position;
      this.matrix.makeTranslation(-x, -y, -z);
    }
    // Shadow cameras normally live outside the scene. Reuse our scratch
    // matrix when aiming them on every draw.
    if (camera.parent) {
      camera.parent.worldToLocal(camera.position);
      camera.lookAt(this.#target);
    } else
      camera.quaternion.setFromRotationMatrix(
        this.#projection
          .identity()
          .lookAt(camera.position, this.#target, camera.up),
      );
    camera.updateMatrixWorld(true);
    this.#projection.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    this.#frustum.setFromProjectionMatrix(
      this.#projection,
      camera.coordinateSystem,
      camera.reversedDepth,
    );
    if (!this.isPointLightShadow) {
      const gl =
        camera.coordinateSystem === WebGLCoordinateSystem &&
        !camera.reversedDepth;
      this.matrix
        .set(
          0.5,
          0,
          0,
          0.5,
          0,
          0.5,
          0,
          0.5,
          0,
          0,
          gl ? 0.5 : 1,
          gl ? 0.5 : 0,
          0,
          0,
          0,
          1,
        )
        .multiply(this.#projection);
    }
  }
  dispose() {
    this.map?.dispose();
    this.mapPass?.dispose();
  }
  copy(source: LightShadow<C>): this {
    if (source === this) return this;
    if (this.camera.type !== source.camera.type)
      throw new TypeError("Shadow camera types differ.");
    if (
      source.camera.native.far > this.camera.native.far &&
      (this.camera instanceof OrthographicCamera ||
        this.camera instanceof PerspectiveCamera)
    )
      this.camera.far = source.camera.native.far;
    this.camera.copy(source.camera);
    this.intensity = source.intensity;
    this.bias = source.bias;
    this.radius = source.radius;
    this.normalBias = source.normalBias;
    this.blurSamples = source.blurSamples;
    this.mapSize.copy(source.mapSize);
    this.mapType = source.mapType;
    this.focus = source.focus;
    this.aspect = source.aspect;
    this.autoUpdate = source.autoUpdate;
    this.needsUpdate = source.needsUpdate;
    this.matrix.copy(source.matrix);
    this.#frustum.copy(source.#frustum);
    return this;
  }
  /** Copy the camera and settings independently. Application render targets are not shared. */
  clone(): LightShadow<C> {
    const result = new LightShadow(this.camera.clone(false));
    result.#kind = this.#kind;
    return result.copy(this);
  }
  toJSON() {
    const camera = this.camera.toJSON(false).object;
    delete camera.matrix;
    return {
      intensity: this.intensity,
      bias: this.bias,
      normalBias: this.normalBias,
      radius: this.radius,
      blurSamples: this.blurSamples,
      mapSize: this.mapSize.toArray(),
      mapType: this.mapType,
      camera,
      ...(this.isSpotLightShadow
        ? { focus: this.focus, aspect: this.aspect }
        : {}),
    };
  }
}

/** Attach the matching editable camera to one renderer-owned native shadow record. */
export function createShadow(light: Source): LightShadow<Lens> {
  const camera =
    light instanceof DirectionalLight
      ? new OrthographicCamera(-5, 5, 5, -5, 0.5, 500)
      : new PerspectiveCamera(
          light instanceof PointLight ? 90 : 50,
          1,
          0.5,
          500,
        );
  return new LightShadow(camera, light);
}
