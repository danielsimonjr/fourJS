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
  #pointer?: {
    readonly surface: InteractionSurface;
    readonly camera: Camera;
    disconnect(): void;
  };
  readonly #controllers = new Map<Node, () => void>();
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
    const event = {
      type,
      target: hit.node,
      data: new Vector2(uv[0], 1 - uv[1]),
    };
    hit.node.emit("surfaceinteraction", event);
    this.emit("surfaceinteraction", event);
  }
  /** Connects a canvas and routes pointer and compatibility mouse events until disconnection. */
  listenToPointerEvents(surface: InteractionSurface, camera: Camera) {
    this.disconnectPointerEvents();
    const remove = pointerTypes.map((type) => {
      const handle = (event: ScreenEvent) => this.onPointerEvent(type, event);
      surface.addEventListener(type, handle);
      return () => surface.removeEventListener(type, handle);
    });
    this.#pointer = {
      surface,
      camera,
      disconnect() {
        for (const off of remove) off();
      },
    };
  }
  /** Picks a surface for a pointer event using the connected canvas and camera. */
  onPointerEvent(type: string, event: ScreenEvent) {
    const pointer = this.#pointer;
    const source = pointerTypes.find((candidate) => candidate === type);
    if (!pointer || !source) return;
    event.stopPropagation();
    const { surface, camera } = pointer;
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
    this.#emit(source);
  }
  /** Forwards a native XR controller target ray from an action callback or per-frame move. */
  onXRControllerEvent(type: keyof typeof controllerTypes, targetRay: Node) {
    pickFromNode(targetRay, this.#candidates(), this.#hits, this.#surfaces);
    this.#emit(controllerTypes[type]);
  }
  /** Listens to runtime motion and primary actions from one tracked XR source. */
  listenToXRControllerEvents({ targetRay }: { readonly targetRay: Node }) {
    if (this.#controllers.has(targetRay)) return;
    const off = targetRay.on("xrinteraction", (type) => {
      if (type === "disconnected") {
        off();
        this.#controllers.delete(targetRay);
      } else this.onXRControllerEvent(type, targetRay);
    });
    this.#controllers.set(targetRay, off);
  }
  /** Removes controller listeners while keeping the pointer surface connected. */
  disconnectXRControllerEvents() {
    for (const off of this.#controllers.values()) off();
    this.#controllers.clear();
  }
  /** Removes pointer and mouse listeners while keeping tracked controllers connected. */
  disconnectPointerEvents() {
    this.#pointer?.disconnect();
    this.#pointer = undefined;
  }
  /** Releases all canvas and controller event registrations. */
  disconnect() {
    this.disconnectPointerEvents();
    this.disconnectXRControllerEvents();
  }
}
