import { Box3, Matrix4, Vector3 } from "../../math.js";
import type {
  Camera,
  OrthographicCamera,
  PerspectiveCamera,
} from "../../cameras.js";
import { DirectionalLight } from "../../lights.js";
import type { Object3D } from "../../object3d.js";
import { CSMFrustum } from "./CSMFrustum.js";

/** Split strategy supported by {@link CSM}. */
export type CSMSplitMode = "uniform" | "logarithmic" | "practical" | "custom";

/** Configuration for {@link CSM}. */
export interface CSMParameters {
  readonly camera: PerspectiveCamera | OrthographicCamera | Camera;
  readonly parent: Object3D;
  readonly cascades?: number;
  readonly maxFar?: number;
  readonly mode?: CSMSplitMode;
  readonly shadowMapSize?: number;
  readonly shadowBias?: number;
  readonly lightDirection?: Vector3;
  readonly lightIntensity?: number;
  readonly lightNear?: number;
  readonly lightFar?: number;
  readonly lightMargin?: number;
  readonly customSplitsCallback?: (
    cascades: number,
    near: number,
    far: number,
    breaks: number[],
  ) => void;
  readonly fade?: boolean;
  readonly noLastCascadeCutOff?: boolean;
}

const lightOrientationMatrix = new Matrix4();
const lightOrientationMatrixInverse = new Matrix4();
const cameraToLightMatrix = new Matrix4();
const lightSpaceFrustum = new CSMFrustum();
const center = new Vector3();
const bbox = new Box3();

function uniformSplit(
  amount: number,
  near: number,
  far: number,
  target: number[],
): void {
  for (let i = 1; i < amount; i++) {
    target.push((near + ((far - near) * i) / amount) / far);
  }
  target.push(1);
}

function logarithmicSplit(
  amount: number,
  near: number,
  far: number,
  target: number[],
): void {
  for (let i = 1; i < amount; i++) {
    target.push((near * (far / near) ** (i / amount)) / far);
  }
  target.push(1);
}

function practicalSplit(
  amount: number,
  near: number,
  far: number,
  lambda: number,
  target: number[],
): void {
  const uniform: number[] = [];
  const log: number[] = [];
  uniformSplit(amount, near, far, uniform);
  logarithmicSplit(amount, near, far, log);
  for (let i = 1; i < amount; i++) {
    target.push(uniform[i - 1] * (1 - lambda) + log[i - 1] * lambda);
  }
  target.push(1);
}

/** Cascaded Shadow Map manager driving a pool of fitted {@link DirectionalLight} cascades. */
export class CSM {
  camera: PerspectiveCamera | OrthographicCamera | Camera;
  parent: Object3D;
  cascades: number;
  maxFar: number;
  mode: CSMSplitMode;
  shadowMapSize: number;
  shadowBias: number;
  lightDirection: Vector3;
  lightIntensity: number;
  lightNear: number;
  lightFar: number;
  lightMargin: number;
  customSplitsCallback?: CSMParameters["customSplitsCallback"];
  fade: boolean;
  noLastCascadeCutOff: boolean;
  mainFrustum: CSMFrustum;
  frustums: CSMFrustum[] = [];
  breaks: number[] = [];
  lights: DirectionalLight[] = [];
  readonly shaders = new Map<object, { defines?: Record<string, unknown> }>();

  constructor(data: CSMParameters) {
    this.camera = data.camera;
    this.parent = data.parent;
    this.cascades = data.cascades ?? 3;
    this.maxFar = data.maxFar ?? 100000;
    this.mode = data.mode ?? "practical";
    this.shadowMapSize = data.shadowMapSize ?? 2048;
    this.shadowBias = data.shadowBias ?? -0.000001;
    this.lightDirection = (
      data.lightDirection ?? new Vector3(1, -1, 1).normalize()
    ).clone();
    this.lightIntensity = data.lightIntensity ?? 3;
    this.lightNear = data.lightNear ?? 1;
    this.lightFar = data.lightFar ?? 2000;
    this.lightMargin = data.lightMargin ?? 200;
    this.customSplitsCallback = data.customSplitsCallback;
    this.fade = data.fade ?? false;
    this.noLastCascadeCutOff = data.noLastCascadeCutOff ?? false;
    this.mainFrustum = new CSMFrustum({ webGL: true });

    this.#initCascades();
    this.#createLights();
    this.updateFrustums();
  }

  #createLights(): void {
    for (let i = 0; i < this.cascades; i++) {
      const light = new DirectionalLight(0xffffff, this.lightIntensity);
      light.castShadow = true;
      light.shadow.mapSize.width = this.shadowMapSize;
      light.shadow.mapSize.height = this.shadowMapSize;
      light.shadow.camera.near = this.lightNear;
      light.shadow.camera.far = this.lightFar;
      light.shadow.bias = this.shadowBias;
      this.parent.add(light);
      this.parent.add(light.target);
      this.lights.push(light);
    }
  }

  #initCascades(): void {
    const cam = this.camera as PerspectiveCamera | OrthographicCamera;
    const near = typeof cam.near === "number" ? cam.near : 0.1;
    const far = typeof cam.far === "number" ? cam.far : this.maxFar;
    const effectiveFar = Math.min(far, this.maxFar);
    this.breaks.length = 0;
    switch (this.mode) {
      case "uniform":
        uniformSplit(this.cascades, near, effectiveFar, this.breaks);
        break;
      case "logarithmic":
        logarithmicSplit(this.cascades, near, effectiveFar, this.breaks);
        break;
      case "practical":
        practicalSplit(this.cascades, near, effectiveFar, 0.5, this.breaks);
        break;
      case "custom":
        if (!this.customSplitsCallback) {
          throw new Error(
            "CSM: customSplitsCallback must be defined when mode is 'custom'.",
          );
        }
        this.customSplitsCallback(
          this.cascades,
          near,
          effectiveFar,
          this.breaks,
        );
        break;
    }
  }

  /** Recomputes cascade split distances and view-space cascade frusta from the active camera. */
  updateFrustums(): void {
    this.#initCascades();
    this.mainFrustum.setFromProjectionMatrix(
      this.camera.projectionMatrix,
      this.maxFar,
    );
    this.mainFrustum.split(this.breaks, this.frustums);
  }

  /** Fits every cascade's shadow orthographic box tightly around its camera sub-frustum. */
  update(): void {
    const camera = this.camera;
    const frustums = this.frustums;
    camera.updateMatrixWorld();

    for (let i = 0; i < frustums.length; i++) {
      const light = this.lights[i];
      const shadowCam = light.shadow.camera as OrthographicCamera;
      const texelWidth =
        (shadowCam.right - shadowCam.left) / this.shadowMapSize;
      const texelHeight =
        (shadowCam.top - shadowCam.bottom) / this.shadowMapSize;

      lightOrientationMatrix.lookAt(
        new Vector3(0, 0, 0),
        this.lightDirection,
        Object.assign(new Vector3(0, 1, 0)),
      );
      lightOrientationMatrixInverse.copy(lightOrientationMatrix).invert();
      cameraToLightMatrix.multiplyMatrices(
        lightOrientationMatrixInverse,
        camera.matrixWorld,
      );
      frustums[i].toSpace(cameraToLightMatrix, lightSpaceFrustum);

      const nearVerts = lightSpaceFrustum.vertices.near;
      const farVerts = lightSpaceFrustum.vertices.far;
      bbox.makeEmpty();
      for (let j = 0; j < 4; j++) {
        bbox.expandByPoint(nearVerts[j]);
        bbox.expandByPoint(farVerts[j]);
      }
      bbox.getCenter(center);
      center.z = bbox.max.z + this.lightMargin;

      if (texelWidth > 0 && texelHeight > 0) {
        center.x = Math.floor(center.x / texelWidth) * texelWidth;
        center.y = Math.floor(center.y / texelHeight) * texelHeight;
      }
      center.applyMatrix4(lightOrientationMatrix);

      const halfWidth = (bbox.max.x - bbox.min.x) * 0.5;
      const halfHeight = (bbox.max.y - bbox.min.y) * 0.5;
      shadowCam.left = -halfWidth;
      shadowCam.right = halfWidth;
      shadowCam.top = halfHeight;
      shadowCam.bottom = -halfHeight;
      shadowCam.near = this.lightNear;
      shadowCam.far = Math.max(
        this.lightFar,
        bbox.max.z - bbox.min.z + this.lightMargin,
      );
      shadowCam.updateProjectionMatrix();

      light.position.copy(center);
      light.target.position.copy(center).add(this.lightDirection);
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
    }
  }

  /** Registers a material for CSM shadow coordination (native fourJS handles cascade shading without GLSL chunk patching). */
  setupMaterial(material: {
    defines?: Record<string, unknown>;
    userData?: Record<string, unknown>;
  }): void {
    material.defines ??= {};
    material.defines.USE_CSM = 1;
    material.defines.CSM_CASCADES = this.cascades;
    if (this.fade) {
      material.defines.CSM_FADE = "";
    }
    this.shaders.set(material, material);
  }

  /** Removes all cascade directional lights and targets from {@link parent}. */
  remove(): void {
    for (const light of this.lights) {
      this.parent.remove(light.target);
      this.parent.remove(light);
    }
  }

  /** Disposes cascade light shadow resources and clears registered materials. */
  dispose(): void {
    this.remove();
    for (const light of this.lights) {
      light.dispose();
    }
    this.lights.length = 0;
    this.shaders.clear();
  }
}
