import type { SurfaceRect } from "@fourjs/input";
import { Mesh, Sprite } from "@fourjs/render";
import type { Camera, Node } from "@fourjs/scene";
import { BoxGuide } from "./box-guide.js";
import { SceneRaycaster, type SceneRayHit } from "./scene-raycaster.js";

interface PointerPosition {
  pointerId: number;
  clientX: number;
  clientY: number;
}

/** Pointer surface for selecting the active scene's editable material. */
export interface GraphPickingSurface {
  getBoundingClientRect(): SurfaceRect;
  addEventListener(
    type: "pointerdown" | "pointerup" | "pointercancel",
    callback: (event: PointerPosition) => void,
  ): void;
  removeEventListener(
    type: "pointerdown" | "pointerup" | "pointercancel",
    callback: (event: PointerPosition) => void,
  ): void;
}

/** Selects a registered shader graph from the frontmost mesh or sprite and displays its world bounds. */
export class ShaderGraphScenePicker {
  readonly #ray = new SceneRaycaster();
  readonly #pointers = new Map<number, [number, number]>();
  #guide?: BoxGuide;
  readonly #down = (e: PointerPosition) => {
    this.#pointers.set(e.pointerId, [e.clientX, e.clientY]);
  };
  readonly #cancel = (e: PointerPosition) => {
    this.#pointers.delete(e.pointerId);
  };
  readonly #up = (e: PointerPosition) => {
    const start = this.#pointers.get(e.pointerId);
    this.#cancel(e);
    if (!start || Math.hypot(start[0] - e.clientX, start[1] - e.clientY) > 2)
      return;
    const view = this.getView();
    const bounds = this.surface.getBoundingClientRect();
    if (!view || bounds.width <= 0 || bounds.height <= 0) return;
    const x = (2 * (e.clientX - bounds.left)) / bounds.width - 1;
    const y = 1 - (2 * (e.clientY - bounds.top)) / bounds.height;
    const hit = this.#ray
      .setFromCamera({ x, y }, view.camera)
      .intersectObject(view.scene)
      .find(
        ({ object }) =>
          !(object instanceof BoxGuide) &&
          (object instanceof Mesh || object instanceof Sprite),
      );
    const name = hit && this.graphForHit(hit);
    this.selectGraph(name);
    this.clearHighlight();
    if (hit && name) {
      this.#guide = new BoxGuide(hit.object);
      view.scene.add(this.#guide);
      this.refresh();
    }
  };
  constructor(
    private readonly selectGraph: (name?: string) => void,
    private readonly surface: GraphPickingSurface,
    private readonly getView: () => { scene: Node; camera: Camera } | null,
    private readonly graphForHit: (hit: SceneRayHit) => string | undefined,
  ) {
    surface.addEventListener("pointerdown", this.#down);
    surface.addEventListener("pointerup", this.#up);
    surface.addEventListener("pointercancel", this.#cancel);
  }
  /** Selected object or undefined after an empty or unregistered hit. */
  get object(): Node | undefined {
    return this.#guide?.target as Node | undefined;
  }
  /** Updates the bounds after moving or deforming the selected object. */
  refresh(): void {
    this.#guide?.update();
  }
  /** Removes the selection outline without disconnecting the input surface. */
  clearHighlight(): void {
    if (this.#guide) {
      this.#guide.parent?.remove(this.#guide);
      this.#guide.dispose();
      this.#guide = undefined;
    }
  }
  /** Removes pointer listeners, the scene guide and all owned guide resources. */
  dispose(): void {
    this.surface.removeEventListener("pointerdown", this.#down);
    this.surface.removeEventListener("pointerup", this.#up);
    this.surface.removeEventListener("pointercancel", this.#cancel);
    this.#pointers.clear();
    this.clearHighlight();
  }
}
