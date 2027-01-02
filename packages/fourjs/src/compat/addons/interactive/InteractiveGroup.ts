import { InteractiveGroup as NativeInteractiveGroup } from "../../../interactive-group.js";
import type { WebXRController as NativeWebXRController } from "../../../webxr-input.js";
import type { Camera } from "../../cameras.js";
import { Group } from "../../object3d.js";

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
  }

  listenToPointerEvents(renderer: PointerRendererHost, camera: Camera): void {
    this.native.listenToPointerEvents(renderer.domElement, camera.native);
  }

  listenToXRControllerEvents(
    controller:
      NativeWebXRController | { readonly native: NativeWebXRController },
  ): void {
    const target = "native" in controller ? controller.native : controller;
    this.native.listenToXRControllerEvents(target);
  }

  onPointerEvent(event: { readonly type: string }): void {
    this.dispatchEvent(event);
  }

  onXRControllerEvent(
    type: "move" | "select" | "selectstart" | "selectend",
    controller: { readonly native?: NativeInteractiveGroup } & Parameters<
      NativeInteractiveGroup["onXRControllerEvent"]
    >[1],
  ): void {
    this.native.onXRControllerEvent(type, controller);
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
}

export { CompatInteractiveGroup as InteractiveGroup };
