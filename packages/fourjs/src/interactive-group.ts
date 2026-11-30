import {
  createMeshPickable,
  pick,
  pickFromNode,
  samplePickAttribute,
  TrianglePickPool,
  type PickHit,
  type SurfaceRect,
} from "@fourjs/input";
import { Vector2 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import type { WebXRController } from "./webxr-input.js";
import { Group, type Camera, type Node } from "@fourjs/scene";

const pointerTypes = [
  "pointerdown",
  "pointerup",
  "pointermove",
  "mousedown",
  "mouseup",
  "mousemove",
  "click",
] as const;
const controllerTypes = {
  move: "mousemove",
  select: "click",
  selectstart: "mousedown",
  selectend: "mouseup",
} as const;
/** A texture-relative input hit with its origin at the top left of the texture. */
export interface SurfaceInteraction {
  readonly type: (typeof pointerTypes)[number];
  readonly data: Vector2;
  readonly target: Node;
}
declare module "@fourjs/scene" {
  interface NodeEventMap {
    /** Pointer or XR hit on the textured surface. */ surfaceinteraction: SurfaceInteraction;
  }
}
interface ScreenEvent {
  clientX: number;
  clientY: number;
  stopPropagation(): void;
}
interface InteractionSurface {
  getBoundingClientRect(): SurfaceRect;
  addEventListener(type: string, listener: (event: ScreenEvent) => void): void;
  removeEventListener(
    type: string,
    listener: (event: ScreenEvent) => void,
  ): void;
}
/** Delivers nearest direct-child triangle hits to mesh surfaceinteraction listeners. */
export class InteractiveGroup extends Group {
  readonly #hits: PickHit[] = [];
  readonly #surfaces = new TrianglePickPool();
  #disconnect?: () => void;
  readonly #controllers = new Map<WebXRController, () => void>();
  #candidates() {
    return this.children.flatMap((node) =>
      node instanceof Mesh && node.geometry.mode === "triangles"
        ? [createMeshPickable(node)]
        : [],
    );
  }
  #emit(type: SurfaceInteraction["type"]) {
    const hit = this.#hits[0];
    if (!hit?.surface || !(hit.node instanceof Mesh) || !hit.node.geometry.uvs)
      return;
    const uv = [0, 0];
    samplePickAttribute(hit.surface, hit.node.geometry.uvs, 2, uv);
    hit.node.emit("surfaceinteraction", {
      type,
      target: hit.node,
      data: new Vector2(uv[0], 1 - uv[1]),
    });
  }
  /** Connects a canvas and routes pointer and compatibility mouse events until disconnection. */
  listenToPointerEvents(surface: InteractionSurface, camera: Camera) {
    this.disconnectPointerEvents();
    const remove = pointerTypes.map((type) => {
      const handle = (event: ScreenEvent) => {
        event.stopPropagation();
        const r = surface.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) return;
        pick(
          camera,
          (2 * (event.clientX - r.left)) / r.width - 1,
          1 - (2 * (event.clientY - r.top)) / r.height,
          this.#candidates(),
          this.#hits,
          camera.projectionDepthRange,
          this.#surfaces,
        );
        this.#emit(type);
      };
      surface.addEventListener(type, handle);
      return () => surface.removeEventListener(type, handle);
    });
    this.#disconnect = () => {
      for (const off of remove) off();
    };
  }
  /** Forwards a native XR controller target ray from an action callback or per-frame move. */
  onXRControllerEvent(type: keyof typeof controllerTypes, targetRay: Node) {
    pickFromNode(targetRay, this.#candidates(), this.#hits, this.#surfaces);
    this.#emit(controllerTypes[type]);
  }
  /** Listens to runtime motion and primary actions from one tracked XR source. */
  listenToXRControllerEvents(controller: WebXRController) {
    if (this.#controllers.has(controller)) return;
    const off = controller.targetRay.on("xrinteraction", (type) => {
      if (type === "disconnected") {
        off();
        this.#controllers.delete(controller);
      } else this.onXRControllerEvent(type, controller.targetRay);
    });
    this.#controllers.set(controller, off);
  }
  /** Removes controller listeners while keeping the pointer surface connected. */
  disconnectXRControllerEvents() {
    for (const off of this.#controllers.values()) off();
    this.#controllers.clear();
  }
  /** Removes pointer and mouse listeners while keeping tracked controllers connected. */
  disconnectPointerEvents() {
    this.#disconnect?.();
    this.#disconnect = undefined;
  }
  /** Releases all canvas and controller event registrations. */
  disconnect() {
    this.disconnectPointerEvents();
    this.disconnectXRControllerEvents();
  }
}
