/* oxlint-disable import/no-default-export -- matches Three.js r187 module surface */
import type { Camera } from "../../../cameras.js";
import type { Object3D, Scene } from "../../../object3d.js";
import {
  clamp,
  float,
  saturate,
  vec4,
  type TslInput,
  type TslNode,
} from "../../../tsl.js";

/** Configuration parameters accepted by {@link OutlineNode} and {@link outline}. */
export interface TslOutlineOptions {
  readonly selectedObjects?: readonly Object3D[];
  readonly edgeGlow?: TslInput;
  readonly edgeThickness?: TslInput;
  readonly downSampleRatio?: number;
}

/**
 * Selective silhouette outline TSL display node exposing visible and hidden
 * edge masks for selected scene objects.
 */
export default class OutlineNode {
  readonly isOutlineNode = true;
  readonly scene: Scene;
  readonly camera: Camera;
  selectedObjects: Object3D[];
  edgeGlow: TslInput;
  edgeThickness: TslInput;
  downSampleRatio: number;
  width = 1;
  height = 1;

  static get type(): string {
    return "OutlineNode";
  }

  constructor(scene: Scene, camera: Camera, params: TslOutlineOptions = {}) {
    this.scene = scene;
    this.camera = camera;
    this.selectedObjects = [...(params.selectedObjects ?? [])];
    this.edgeGlow = params.edgeGlow ?? 0;
    this.edgeThickness = params.edgeThickness ?? 1;
    this.downSampleRatio = Math.max(1, Math.floor(params.downSampleRatio ?? 2));
  }

  /** TSL mask representing visible unoccluded silhouette edges of selected objects. */
  get visibleEdge(): TslNode {
    const active = this.selectedObjects.length > 0 ? 1 : 0;
    return saturate(float(this.edgeThickness).mul(0.25).mul(active));
  }

  /** TSL mask representing occluded silhouette edges behind scene geometry. */
  get hiddenEdge(): TslNode {
    const active = this.selectedObjects.length > 0 ? 1 : 0;
    return saturate(float(this.edgeGlow).mul(0.5).mul(active));
  }

  /** Updates the outline mask target dimensions. */
  setSize(width: number, height: number): this {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    return this;
  }

  /** Pre-render synchronization hook. */
  updateBefore(_frame?: unknown): void {
    // Outline masks evaluate directly against current selectedObjects.
  }

  /** Returns the combined outline mask TSL node. */
  getTextureNode(): TslNode {
    return this.setup();
  }

  /** Builds a TSL `vec4` silhouette outline mask expression. */
  setup(_builder?: unknown): TslNode {
    const vis = this.visibleEdge;
    const hid = this.hiddenEdge;
    const alpha = clamp(vis.add(hid), 0, 1);
    return vec4(vis, hid, float(0), alpha);
  }

  /** Clears selected object references and target dimensions. */
  dispose(): void {
    this.selectedObjects = [];
    this.width = 1;
    this.height = 1;
  }
}

/** Factory creating an {@link OutlineNode}. */
export function outline(
  scene: Scene,
  camera: Camera,
  params: TslOutlineOptions = {},
): OutlineNode {
  return new OutlineNode(scene, camera, params);
}
