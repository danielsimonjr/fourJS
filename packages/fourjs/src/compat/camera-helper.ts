import {
  CameraGuideProjection,
  cameraGuideCount,
  paintCameraGuide,
} from "../camera-helper.js";
import { Color, type ColorRepresentation } from "./basic.js";
import {
  type Camera,
  OrthographicCamera,
  PerspectiveCamera,
} from "./cameras.js";
import { BufferAttribute, BufferGeometry } from "./geometry.js";
import { copyPart, follow } from "./helper-parts.js";
import { LineBasicMaterial } from "./primitive-materials.js";
import { LineSegments } from "./primitives.js";

/** Frustum with a separately colored eye cone, up marker, target and crosshairs. */
export class CameraHelper extends LineSegments {
  override type = "CameraHelper";
  readonly #projection = new CameraGuideProjection();
  constructor(
    public camera: Camera,
    public farDistance?: number,
  ) {
    if (
      camera instanceof PerspectiveCamera ||
      camera instanceof OrthographicCamera
    )
      camera.updateProjectionMatrix();
    const colors = new Float32Array(3 * cameraGuideCount);
    paintCameraGuide(colors, 3);
    const geometry = new BufferGeometry()
      .setAttribute(
        "position",
        new BufferAttribute(new Float32Array(colors.length), 3),
      )
      .setAttribute("color", new BufferAttribute(colors, 3));
    super(geometry, new LineBasicMaterial({ vertexColors: true }));
    this.update();
  }
  /** Reproject after lens edits. Supply farDistance to visualize a camera with no finite far plane. */
  update(): void {
    const position = this.geometry.getAttribute("position");
    this.#projection.write(
      this.camera.native,
      position.array as Float32Array,
      this.farDistance,
    );
    position.needsUpdate = true;
    this.geometry.computeBoundingSphere();
    this.syncResources();
    follow(this, this.camera);
  }
  /** Set the five line palettes in the existing editable attribute. */
  setColors(
    frustum: ColorRepresentation,
    cone: ColorRepresentation,
    up: ColorRepresentation,
    target: ColorRepresentation,
    cross: ColorRepresentation,
  ): this {
    const color = this.geometry.getAttribute("color");
    paintCameraGuide(
      color.array as Float32Array,
      3,
      [frustum, cone, up, target, cross].map((c) => new Color(c).native),
    );
    color.needsUpdate = true;
    return this;
  }
  override updateWorldMatrix(
    parents: boolean,
    children: boolean,
    force = false,
  ): void {
    follow(this, this.camera);
    super.updateWorldMatrix(parents, children, force);
  }
  override copy(source: CameraHelper, recursive = true): this {
    this.camera = source.camera;
    this.farDistance = source.farDistance;
    copyPart(this, source, recursive);
    return this;
  }
  override clone(recursive = true): this {
    return new CameraHelper(this.camera, this.farDistance).copy(
      this,
      recursive,
    ) as this;
  }
  override dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
