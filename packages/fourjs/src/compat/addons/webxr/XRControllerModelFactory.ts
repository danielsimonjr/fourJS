import { MeshBasicMaterial } from "../../basic.js";
import { BoxGeometry, CylinderGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { Group, Object3D } from "../../object3d.js";

/** Gamepad button snapshot read from a WebXR input source. */
export interface XRGamepadButtonLike {
  readonly pressed?: boolean;
  readonly touched?: boolean;
  readonly value?: number;
}

/** Gamepad state exposed on a WebXR input source. */
export interface XRGamepadLike {
  readonly buttons?: readonly XRGamepadButtonLike[];
  readonly axes?: readonly number[];
}

/** Connected WebXR input source descriptor. */
export interface XRControllerInputSourceLike {
  readonly handedness?: string;
  readonly profiles?: readonly string[];
  readonly gamepad?: XRGamepadLike;
}

/** Runtime motion-controller state tracked by a controller model container. */
export interface XRControllerMotionState {
  readonly handedness: string;
  readonly profiles: readonly string[];
  readonly values: {
    trigger: number;
    squeeze: number;
    thumbstickX: number;
    thumbstickY: number;
  };
  updateFromGamepad(): void;
}

class XRControllerModelNode extends Object3D {
  motionController: XRControllerMotionState | null = null;
  envMap: unknown = null;

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    this.motionController?.updateFromGamepad();
  }
}

/** Compat Object3D container tracking an active WebXR controller model. */
export type XRControllerModel = XRControllerModelNode;

/**
 * Factory creating tracked WebXR controller models bound to controller
 * `connected` / `disconnected` events and live gamepad input.
 */
export class XRControllerModelFactory {
  path = "";
  readonly gltfLoader: unknown;
  readonly onLoad?: (scene: Object3D) => void;

  constructor(gltfLoader?: unknown, onLoad?: (scene: Object3D) => void) {
    this.gltfLoader = gltfLoader ?? null;
    this.onLoad = onLoad;
  }

  /** Sets the base asset URL path for WebXR input profile models. */
  setPath(path: string): this {
    this.path = path;
    return this;
  }

  /** Creates a controller model container attached to `controller`'s lifecycle. */
  createControllerModel(controller: Object3D): XRControllerModel {
    const controllerModel = new XRControllerModelNode();

    controller.addEventListener("connected", (event) => {
      const source = (event as { data?: XRControllerInputSourceLike }).data;
      if (!source) return;
      const handedness = source.handedness ?? "none";
      const profiles = source.profiles ? [...source.profiles] : [];
      const values = {
        trigger: 0,
        squeeze: 0,
        thumbstickX: 0,
        thumbstickY: 0,
      };
      const body = new Group();
      body.name = `xr-controller-${handedness}`;
      const grip = new Mesh(
        new CylinderGeometry(0.018, 0.022, 0.11, 8),
        new MeshBasicMaterial({ color: 0x22262e }),
      );
      const trigger = new Mesh(
        new BoxGeometry(0.015, 0.025, 0.02),
        new MeshBasicMaterial({ color: 0x5588ff }),
      );
      trigger.position.set(0, 0.02, -0.02);
      body.add(grip, trigger);
      controllerModel.clear();
      controllerModel.add(body);

      controllerModel.motionController = {
        handedness,
        profiles,
        values,
        updateFromGamepad() {
          const gp = source.gamepad;
          if (!gp) return;
          values.trigger = gp.buttons?.[0]?.value ?? 0;
          values.squeeze = gp.buttons?.[1]?.value ?? 0;
          values.thumbstickX = gp.axes?.[0] ?? 0;
          values.thumbstickY = gp.axes?.[1] ?? 0;
          trigger.rotation.x = -values.trigger * 0.5;
        },
      };
      controllerModel.visible = true;
      this.onLoad?.(body);
    });

    controller.addEventListener("disconnected", () => {
      controllerModel.motionController = null;
      controllerModel.clear();
      controllerModel.visible = false;
    });

    return controllerModel;
  }
}
