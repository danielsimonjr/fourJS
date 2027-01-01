import { MeshBasicMaterial } from "../../basic.js";
import { BoxGeometry, CylinderGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { Group, Object3D } from "../../object3d.js";
import {
  xrModelLoader,
  xrModelUrl,
  type XRModelAsset,
} from "./xr-model-assets.js";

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
  readonly #unbind: () => void;

  constructor(unbind: () => void) {
    super();
    this.#unbind = unbind;
  }

  override updateWorldMatrix(
    updateParents: boolean,
    updateChildren: boolean,
    force = false,
  ): void {
    this.motionController?.updateFromGamepad();
    super.updateWorldMatrix(updateParents, updateChildren, force);
  }

  /** Detaches controller listeners and releases the active model. */
  dispose(): void {
    this.#unbind();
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

  /** Sets the base directory for `<profile>/<handedness>.glb` assets. */
  setPath(path: string): this {
    this.path = path;
    return this;
  }

  /** Creates a controller model container attached to `controller`'s lifecycle. */
  createControllerModel(controller: Object3D): XRControllerModel {
    let asset: XRModelAsset | undefined;
    const controllerModel = new XRControllerModelNode(() => {
      controller.removeEventListener("connected", connected);
      controller.removeEventListener("disconnected", disconnected);
      disconnected();
    });

    const disconnected = (): void => {
      controllerModel.motionController = null;
      controllerModel.visible = false;
      if (asset) {
        controllerModel.remove(asset.scene);
        asset.dispose();
        asset = undefined;
      }
    };
    const connected = (event: unknown): void => {
      const source = (event as { data?: XRControllerInputSourceLike }).data;
      if (!source) return;
      disconnected();
      const handedness = source.handedness ?? "none";
      const profiles = source.profiles ? [...source.profiles] : [];
      const values = {
        trigger: 0,
        squeeze: 0,
        thumbstickX: 0,
        thumbstickY: 0,
      };
      let trigger: Object3D | undefined;
      const motion: XRControllerMotionState = {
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
          if (trigger) trigger.rotation.x = -values.trigger * 0.5;
        },
      };
      controllerModel.motionController = motion;
      controllerModel.visible = true;

      const attach = (loaded: XRModelAsset): void => {
        if (controllerModel.motionController !== motion) {
          loaded.dispose();
          return;
        }
        asset = loaded;
        trigger = loaded.scene.getObjectByName("trigger");
        controllerModel.add(loaded.scene);
        motion.updateFromGamepad();
        this.onLoad?.(loaded.scene);
      };
      const profile = profiles.find((name) => /^[\w-]+$/.test(name));
      const loader = profile && xrModelLoader(this.gltfLoader, this.path);
      if (loader) {
        const side =
          handedness === "left" || handedness === "right" ? handedness : "none";
        void loader
          .loadAsync(xrModelUrl(this.path, `${profile}/${side}.glb`))
          .then(attach)
          .catch((error: unknown) => {
            if (controllerModel.motionController === motion)
              controllerModel.dispatchEvent({ type: "error", error });
          });
        return;
      }

      const body = new Group();
      body.name = `xr-controller-${handedness}`;
      const gripGeometry = new CylinderGeometry(0.018, 0.022, 0.11, 8);
      const gripMaterial = new MeshBasicMaterial({ color: 0x22262e });
      const triggerGeometry = new BoxGeometry(0.015, 0.025, 0.02);
      const triggerMaterial = new MeshBasicMaterial({ color: 0x5588ff });
      const grip = new Mesh(gripGeometry, gripMaterial);
      const triggerMesh = new Mesh(triggerGeometry, triggerMaterial);
      triggerMesh.name = "trigger";
      triggerMesh.position.set(0, 0.02, -0.02);
      body.add(grip, triggerMesh);
      attach({
        scene: body,
        dispose() {
          gripGeometry.dispose();
          gripMaterial.dispose();
          triggerGeometry.dispose();
          triggerMaterial.dispose();
        },
      });
    };
    controller.addEventListener("connected", connected);
    controller.addEventListener("disconnected", disconnected);

    return controllerModel;
  }
}
