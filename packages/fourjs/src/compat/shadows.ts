import {
  DirectionalLight,
  SpotLight,
  type PointLight,
  setSpotShadowProjection,
  type OrthographicCamera as Lens,
} from "@fourjs/scene";
import { OrthographicCamera, PerspectiveCamera } from "./cameras.js";
import { Vector2 } from "./math.js";

type Source = DirectionalLight | SpotLight | PointLight;
type Resource = { dispose(): void };

// The native renderer owns its atlas. Explicitly assigned map handles belong
// to the application and follow Three's LightShadow disposal lifecycle.
/** Mutable shadow camera, filter, bias and resource settings. */
export class ShadowSettings {
  readonly mapSize = new Vector2(512, 512);
  readonly camera: OrthographicCamera | PerspectiveCamera;
  map: Resource | null = null;
  mapPass: Resource | null = null;
  private cone = 1;
  private ratio = 1;
  readonly isDirectionalLightShadow: boolean;
  readonly isPointLightShadow: boolean;
  readonly isSpotLightShadow: boolean;
  constructor(private readonly light: Source) {
    this.isDirectionalLightShadow = light instanceof DirectionalLight;
    this.isSpotLightShadow = light instanceof SpotLight;
    this.isPointLightShadow =
      !this.isSpotLightShadow && !this.isDirectionalLightShadow;
    this.camera =
      light instanceof DirectionalLight
        ? new OrthographicCamera(-5, 5, 5, -5, 0.5, 500)
        : new PerspectiveCamera(this.isPointLightShadow ? 90 : 50, 1, 0.5, 500);
    const shadow = light.shadow;
    shadow.mapSize = 512;
    shadow.bias = 0;
    shadow.near = 0.5;
    shadow.far = 500;
    shadow.blurSamples = 8;
    shadow.mapType = 1009;
    for (const key of ["x", "y"] as const) {
      let size = 512;
      Object.defineProperty(this.mapSize, key, {
        get: () => size,
        set: (value: number) => {
          if (!Number.isInteger(value) || value < 1)
            throw new RangeError(
              "Expected a positive integer shadow map dimension.",
            );
          size = value;
          shadow.mapSize = Math.max(this.mapSize.x, this.mapSize.y);
          this.project();
        },
      });
    }
    for (const key of ["near", "far"] as const)
      Object.defineProperty(this.camera, key, {
        get: () => shadow[key],
        set: (value: number) => {
          shadow[key] = value;
          this.camera.native[key] = value;
        },
      });
    // threeObjectOptics uses a native orthographic lens for asymmetric bounds.
    if (light instanceof DirectionalLight && "lens" in light) {
      const lens = light.lens as Lens;
      const camera = this.camera as OrthographicCamera;
      for (const key of ["left", "right", "top", "bottom", "zoom"] as const)
        Object.defineProperty(camera, key, {
          get: () => lens[key],
          set: (value: number) => {
            camera.native[key] = lens[key] = value;
            lens.updateProjectionMatrix();
          },
        });
    }
    this.project();
  }
  private project() {
    if (this.light instanceof SpotLight)
      setSpotShadowProjection(
        this.light,
        this.focus,
        (this.aspect * this.mapSize.width) / this.mapSize.height,
      );
  }
  get focus() {
    return this.cone;
  }
  set focus(value: number) {
    this.cone = value;
    this.project();
  }
  get aspect() {
    return this.ratio;
  }
  set aspect(value: number) {
    this.ratio = value;
    this.project();
  }
  get intensity() {
    return this.light.shadow.intensity;
  }
  set intensity(value: number) {
    this.light.shadow.intensity = value;
  }
  get bias() {
    return -this.light.shadow.bias;
  }
  set bias(value: number) {
    this.light.shadow.bias = -value;
  }
  get normalBias() {
    return this.light.shadow.normalBias;
  }
  set normalBias(value: number) {
    this.light.shadow.normalBias = value;
  }
  get radius() {
    return this.light.shadow.radius;
  }
  set radius(value: number) {
    this.light.shadow.radius = value;
  }
  get blurSamples() {
    return this.light.shadow.blurSamples;
  }
  set blurSamples(value: number) {
    this.light.shadow.blurSamples = value;
  }
  get mapType() {
    return this.light.shadow.mapType;
  }
  set mapType(value: number) {
    this.light.shadow.mapType = value;
  }
  dispose() {
    this.map?.dispose();
    this.mapPass?.dispose();
  }
  copy(source: ShadowSettings): this {
    if (
      this.camera instanceof OrthographicCamera &&
      source.camera instanceof OrthographicCamera
    )
      this.camera.copy(source.camera);
    else if (
      this.camera instanceof PerspectiveCamera &&
      source.camera instanceof PerspectiveCamera
    )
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
    return this;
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
