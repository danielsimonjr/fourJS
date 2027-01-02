import { InteractiveGroup as NativeInteractiveGroup } from "../../../interactive-group.js";
import type { WebXRController as NativeWebXRController } from "../../../webxr-input.js";
import type { Camera } from "../../cameras.js";
import { Group, Object3D } from "../../object3d.js";

interface PointerRendererHost {
  readonly domElement: Parameters<
    NativeInteractiveGroup["listenToPointerEvents"]
  >[0];
}

/** Pointer and WebXR interaction group backed by native {@link NativeInteractiveGroup}. */
class CompatInteractiveGroup extends Group {
  declare readonly native: NativeInteractiveGroup;
  override type = "InteractiveGroup";

  constructor() {
    super(new NativeInteractiveGroup());
    this.native.on("surfaceinteraction", ({ target, type, data }) => {
      this.children
        .find((child) => child.native === target)
        ?.dispatchEvent({
          type,
          data,
        });
    });
  }

  listenToPointerEvents(renderer: PointerRendererHost, camera: Camera): void {
    this.native.listenToPointerEvents(renderer.domElement, camera.native);
  }

  listenToXRControllerEvents(
    controller:
      | NativeWebXRController
      | { readonly native: NativeWebXRController }
      | Object3D,
  ): void {
    const target =
      controller instanceof Object3D
        ? { targetRay: controller.native }
        : "native" in controller
          ? controller.native
          : controller;
    this.native.listenToXRControllerEvents(target);
  }

  onPointerEvent(
    event: { readonly type: string } & Parameters<
      NativeInteractiveGroup["onPointerEvent"]
    >[1],
  ): void {
    this.native.onPointerEvent(event.type, event);
  }

  onXRControllerEvent(
    type: "move" | "select" | "selectstart" | "selectend",
    controller:
      Object3D | Parameters<NativeInteractiveGroup["onXRControllerEvent"]>[1],
  ): void {
    const ray = controller instanceof Object3D ? controller.native : controller;
    this.native.onXRControllerEvent(type, ray);
  }

  disconnectionPointerEvents(): void {
    this.native.disconnectPointerEvents();
  }

  disconnectXrControllerEvents(): void {
    this.native.disconnectXRControllerEvents();
  }

  disconnect(): void {
    this.native.disconnect();
  }

  override dispose(): void {
    this.disconnect();
    super.dispose();
  }
}

export { CompatInteractiveGroup as InteractiveGroup };
