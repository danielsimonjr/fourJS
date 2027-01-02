import {
  Camera as NativeCamera,
  OrthographicCamera as NativeOrtho,
  PerspectiveCamera as NativePerspective,
  getCameraViewBounds,
  getCameraViewSize,
  type CameraViewOffset,
} from "@fourjs/scene";
import {
  Matrix4,
  Vector2,
  type Vector4,
  MathUtils,
  WebGLCoordinateSystem,
  WebGPUCoordinateSystem,
} from "./math.js";
import { Object3D } from "./object3d.js";

// The base Three camera leaves projection authoring to the application.
class ManualCamera extends NativeCamera {
  override updateProjectionMatrix(): void {
    this.inverseProjectionMatrix.copy(this.projectionMatrix).invert();
  }
}

/** Scene camera with linked view, projection and world transforms. */
export class Camera extends Object3D {
  readonly isCamera = true;
  /** Optional ArrayCamera rectangle in drawing-buffer pixels, measured from bottom left. */
  viewport?: Vector4;
  override type = "Camera";
  declare readonly native: NativeCamera;
  coordinateSystem: number = WebGLCoordinateSystem;
  constructor(native: NativeCamera = new ManualCamera()) {
    super(native);
    native.ignoreViewScale = true;
    this.layers.set(0);
  }
  get matrixWorldInverse() {
    return this.native.viewMatrix;
  }
  get projectionMatrix() {
    return this.native.projectionMatrix;
  }
  get projectionMatrixInverse() {
    return this.native.inverseProjectionMatrix;
  }
  get reversedDepth() {
    return this.native.projectionDepthRange === "reversed-zero-to-one";
  }
  override updateWorldMatrix(
    updateParents: boolean,
    updateChildren: boolean,
    force = false,
  ): void {
    super.updateWorldMatrix(updateParents, updateChildren, force);
    this.native.updateViewMatrix();
  }
  override copy(source: Camera, recursive = true): this {
    super.copy(source, recursive);
    this.matrixWorldInverse.copy(source.matrixWorldInverse);
    this.projectionMatrix.copy(source.projectionMatrix);
    this.projectionMatrixInverse.copy(source.projectionMatrixInverse);
    this.coordinateSystem = source.coordinateSystem;
    this.viewport = source.viewport?.clone();
    this.native.projectionDepthRange = source.native.projectionDepthRange;
    return this;
  }
}

abstract class TiledCamera extends Camera {
  declare readonly native: NativePerspective | NativeOrtho;
  get near() {
    return this.native.near;
  }
  set near(value: number) {
    this.native.near = value;
  }
  get far() {
    return this.native.far;
  }
  set far(value: number) {
    this.native.far = value;
  }
  get zoom() {
    return this.native.zoom;
  }
  set zoom(value: number) {
    this.native.zoom = value;
  }
  get view() {
    return this.native.view;
  }
  set view(value: CameraViewOffset | null) {
    this.native.view = value;
  }
  setViewOffset(
    fullWidth: number,
    fullHeight: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void {
    this.native.setViewOffset(fullWidth, fullHeight, x, y, width, height);
    this.updateProjectionMatrix();
  }
  clearViewOffset(): void {
    this.native.clearViewOffset();
    this.updateProjectionMatrix();
  }
  updateProjectionMatrix(): void {
    this.native.updateProjectionMatrix(
      this.reversedDepth
        ? "reversed-zero-to-one"
        : this.coordinateSystem === WebGPUCoordinateSystem
          ? "zero-to-one"
          : "negative-one-to-one",
    );
  }
  override copy(source: TiledCamera, recursive = true): this {
    super.copy(source, recursive);
    this.near = source.near;
    this.far = source.far;
    this.zoom = source.zoom;
    this.view = source.view && { ...source.view };
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    Object.assign(data.object, {
      near: this.near,
      far: this.far,
      zoom: this.zoom,
    });
    if (this.view) data.object.view = { ...this.view };
    return data;
  }
}

/** Three exposes degrees while native lens angles are radians. */
export class PerspectiveCamera extends TiledCamera {
  readonly isPerspectiveCamera = true;
  override type = "PerspectiveCamera";
  declare readonly native: NativePerspective;
  constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
    super(
      new NativePerspective({
        fieldOfView: MathUtils.degToRad(fov),
        aspect,
        near,
        far,
        autoAspect: false,
      }),
    );
  }
  get fov() {
    return MathUtils.radToDeg(this.native.fieldOfView);
  }
  set fov(value: number) {
    this.native.fieldOfView = MathUtils.degToRad(value);
  }
  get aspect() {
    return this.native.aspect;
  }
  set aspect(value: number) {
    this.native.aspect = value;
  }
  get focus() {
    return this.native.focus;
  }
  set focus(value: number) {
    this.native.focus = value;
  }
  get filmGauge() {
    return this.native.filmGauge;
  }
  set filmGauge(value: number) {
    this.native.filmGauge = value;
  }
  get filmOffset() {
    return this.native.filmOffset;
  }
  set filmOffset(value: number) {
    this.native.filmOffset = value;
  }
  getFilmWidth() {
    return this.native.getFilmWidth();
  }
  getFilmHeight() {
    return this.native.getFilmHeight();
  }
  getFocalLength() {
    return this.native.getFocalLength();
  }
  setFocalLength(value: number): void {
    this.native.setFocalLength(value);
    this.updateProjectionMatrix();
  }
  getEffectiveFOV() {
    return MathUtils.radToDeg(this.native.getEffectiveFOV());
  }
  getViewBounds(distance: number, min: Vector2, max: Vector2): void {
    getCameraViewBounds(this.native, distance, min, max);
  }
  getViewSize(distance: number, out: Vector2): Vector2 {
    getCameraViewSize(this.native, distance, out);
    return out;
  }
  override copy(source: PerspectiveCamera, recursive = true): this {
    super.copy(source, recursive);
    this.native.fieldOfView = source.native.fieldOfView;
    this.aspect = source.aspect;
    this.focus = source.focus;
    this.filmGauge = source.filmGauge;
    this.filmOffset = source.filmOffset;
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    Object.assign(data.object, {
      fov: this.fov,
      aspect: this.aspect,
      focus: this.focus,
      filmGauge: this.filmGauge,
      filmOffset: this.filmOffset,
    });
    return data;
  }
}

/** Parallel projection with an adjustable view rectangle and zoom. */
export class OrthographicCamera extends TiledCamera {
  readonly isOrthographicCamera = true;
  override type = "OrthographicCamera";
  declare readonly native: NativeOrtho;
  constructor(
    left = -1,
    right = 1,
    top = 1,
    bottom = -1,
    near = 0.1,
    far = 2000,
  ) {
    super(new NativeOrtho({ left, right, top, bottom, near, far }));
  }
  get left() {
    return this.native.left;
  }
  set left(value: number) {
    this.native.left = value;
  }
  get right() {
    return this.native.right;
  }
  set right(value: number) {
    this.native.right = value;
  }
  get top() {
    return this.native.top;
  }
  set top(value: number) {
    this.native.top = value;
  }
  get bottom() {
    return this.native.bottom;
  }
  set bottom(value: number) {
    this.native.bottom = value;
  }
  override copy(source: OrthographicCamera, recursive = true): this {
    super.copy(source, recursive);
    this.left = source.left;
    this.right = source.right;
    this.top = source.top;
    this.bottom = source.bottom;
    return this;
  }
  override toJSON(meta?: unknown) {
    const data = super.toJSON(meta);
    Object.assign(data.object, {
      left: this.left,
      right: this.right,
      top: this.top,
      bottom: this.bottom,
    });
    return data;
  }
}

/**
 * A render-time list of perspective views. The list does not imply parenting.
 * Cameras without an explicit viewport occupy the entire render target.
 */
export class ArrayCamera extends PerspectiveCamera {
  readonly isArrayCamera = true;
  constructor(public cameras: PerspectiveCamera[] = []) {
    super();
  }
  override copy(source: ArrayCamera, recursive = true): this {
    const offset = this.children.length;
    super.copy(source, recursive);
    const children = this.children;
    const originals = new Map(source.children.map((child, i) => [child, i]));
    this.cameras = source.cameras.map((camera) => {
      const index = recursive ? originals.get(camera) : undefined;
      return index === undefined
        ? camera
        : (children[offset + index] as PerspectiveCamera);
    });
    return this;
  }
}

/**
 * Parallel stereo eyes with off-axis frusta. Render each eye separately or
 * supply both to ArrayCamera. Keep the eyes unparented. The rig writes world
 * poses, including any transforms above the source camera.
 */
export class StereoCamera {
  readonly isStereoCamera = true;
  readonly type = "StereoCamera";
  /** Ratio of one eye's aspect to the source camera's aspect. */
  aspect = 1;
  /** Distance between the eyes, in scene units. */
  eyeSep = 0.064;
  readonly cameraL = new PerspectiveCamera();
  readonly cameraR = new PerspectiveCamera();
  readonly #world = new Matrix4();

  constructor() {
    this.cameraL.layers.enable(1);
    this.cameraR.layers.enable(2);
    this.cameraL.matrixAutoUpdate = this.cameraR.matrixAutoUpdate = false;
  }

  /** Refresh both lenses and world poses, preserving custom eye masks and viewports. */
  update(camera: PerspectiveCamera): void {
    if (!(
      camera.focus > 0 &&
      this.aspect > 0 &&
      Number.isFinite(this.aspect) &&
      this.eyeSep >= 0 &&
      Number.isFinite(this.eyeSep)
    ))
      throw new RangeError(
        "Stereo cameras need positive focus and aspect and finite nonnegative eye separation.",
      );
    camera.updateWorldMatrix(true, false);
    camera.native.getViewWorldMatrix(this.#world);
    this.#eye(camera, this.cameraL, -this.eyeSep / 2);
    this.#eye(camera, this.cameraR, this.eyeSep / 2);
  }

  #eye(source: PerspectiveCamera, eye: PerspectiveCamera, offset: number) {
    eye.native.fieldOfView = source.native.fieldOfView;
    eye.aspect = source.aspect * this.aspect;
    eye.near = source.near;
    eye.far = source.far;
    eye.zoom = source.zoom;
    eye.focus = source.focus;
    eye.view = source.view && { ...source.view };
    eye.filmGauge = source.filmGauge;
    // Express the near-plane shift as a lens setting, so changing the native
    // backend depth convention won't undo the off-axis stereo projection.
    eye.filmOffset =
      eye.getFilmWidth() *
      ((source.filmOffset / source.getFilmWidth()) * this.aspect -
        offset / source.focus);
    eye.coordinateSystem = source.coordinateSystem;
    eye.native.projectionDepthRange = source.native.projectionDepthRange;
    eye.updateProjectionMatrix();
    eye.matrix.makeTranslation(offset, 0, 0).premultiply(this.#world);
    eye.matrix.decompose(eye.position, eye.quaternion, eye.scale);
    eye.updateMatrixWorld(true);
  }
}
