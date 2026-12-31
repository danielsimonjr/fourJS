import { SelectiveOutlinePass } from "@fourjs/render";
import type { Scene as NativeScene } from "@fourjs/scene";
import { Color } from "../../basic.js";
import type { Camera } from "../../cameras.js";
import { Vector2 } from "../../math.js";
import type { Object3D } from "../../object3d.js";
import {
  Pass,
  checkBuffers,
  destination,
  type PassRenderer,
  type PassTarget,
} from "./Pass.js";

/** Screen-space object selection outline pass backed by native `@fourjs/render` `SelectiveOutlinePass`. */
export class OutlinePass extends Pass {
  resolution: Vector2;
  renderScene: Object3D;
  renderCamera: Camera;
  selectedObjects: Object3D[];
  visibleEdgeColor = new Color(1, 1, 1);
  hiddenEdgeColor = new Color(0.1, 0.04, 0.02);
  edgeGlow = 0;
  usePatternTexture = false;
  edgeThickness = 1;
  edgeStrength = 3;
  downSampleRatio = 2;
  pulsePeriod = 0;
  readonly #outline = new SelectiveOutlinePass();

  constructor(
    resolution: Vector2,
    scene: Object3D,
    camera: Camera,
    selectedObjects: Object3D[] = [],
  ) {
    super();
    this.resolution = resolution
      ? new Vector2(resolution.x, resolution.y)
      : new Vector2(256, 256);
    this.renderScene = scene;
    this.renderCamera = camera;
    this.selectedObjects = selectedObjects;
  }

  override setSize(width: number, height: number): void {
    this.assertLive();
    this.resolution.set(width, height);
  }

  override render(
    renderer: PassRenderer,
    writeBuffer: PassTarget,
    readBuffer: PassTarget,
    _deltaTime = 0,
    maskActive = false,
  ): void {
    this.assertLive(maskActive);
    const target = destination(this, writeBuffer);
    checkBuffers(renderer, readBuffer, target);
    this.#outline.visibleEdgeColor = [
      this.visibleEdgeColor.r,
      this.visibleEdgeColor.g,
      this.visibleEdgeColor.b,
    ];
    this.#outline.hiddenEdgeColor = [
      this.hiddenEdgeColor.r,
      this.hiddenEdgeColor.g,
      this.hiddenEdgeColor.b,
    ];
    this.#outline.edgeThickness = this.edgeThickness;
    this.#outline.edgeStrength = this.edgeStrength;
    this.#outline.downSampleRatio = this.downSampleRatio;
    this.#outline.render(
      renderer.native,
      this.renderScene.native as NativeScene,
      this.renderCamera.native,
      this.selectedObjects.map((object) => object.native),
      readBuffer.native,
      target?.native ?? null,
    );
  }

  override dispose(): void {
    if (this.disposed) return;
    this.#outline.dispose();
    super.dispose();
  }
}
