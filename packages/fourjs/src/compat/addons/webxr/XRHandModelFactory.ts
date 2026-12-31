import { Object3D } from "../../object3d.js";
import { XRHandMeshModel } from "./XRHandMeshModel.js";
import {
  XRHandPrimitiveModel,
  type XRHandControllerLike,
} from "./XRHandPrimitiveModel.js";

/** Supported WebXR hand visualization profiles. */
export type XRHandProfile = "spheres" | "boxes" | "mesh";

/** Motion controller handle attached to a compat XR hand model node. */
export interface XRHandMotionController {
  updateMesh(): void;
}

/** Compat Object3D container tracking an active WebXR hand motion model. */
class XRHandModelNode extends Object3D {
  readonly controller: XRHandControllerLike;
  motionController: XRHandMotionController | null = null;
  envMap: unknown = null;

  constructor(controller: XRHandControllerLike) {
    super();
    this.controller = controller;
  }

  /** Updates the attached hand motion model before computing world matrices. */
  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    this.motionController?.updateMesh();
  }
}

/** Compat Object3D container tracking an active WebXR hand motion model. */
export type XRHandModel = XRHandModelNode;

interface XRConnectedEvent {
  readonly data?: {
    readonly handedness?: string;
    readonly hand?: unknown;
  };
}

/**
 * Factory creating tracked WebXR hand models (`spheres`, `boxes`, or `mesh`)
 * bound to a compat XR controller lifecycle.
 */
export class XRHandModelFactory {
  path: string | null = null;
  readonly gltfLoader: unknown;
  readonly onLoad?: (object: Object3D) => void;

  constructor(gltfLoader?: unknown, onLoad?: (object: Object3D) => void) {
    this.gltfLoader = gltfLoader ?? null;
    this.onLoad = onLoad;
  }

  /** Sets the base asset URL path for custom hand GLB profiles. */
  setPath(path: string): this {
    this.path = path;
    return this;
  }

  /** Creates a hand model container bound to `controller`'s connect/disconnect events. */
  createHandModel(
    controller: XRHandControllerLike,
    profile: XRHandProfile = "spheres",
  ): XRHandModel {
    const handModel = new XRHandModelNode(controller);

    controller.addEventListener("connected", (event) => {
      const xrInputSource = (event as XRConnectedEvent).data;
      if (xrInputSource?.hand && !handModel.motionController) {
        const handedness = xrInputSource.handedness ?? "left";
        if (profile === "spheres") {
          handModel.motionController = new XRHandPrimitiveModel(
            handModel,
            controller,
            this.path,
            handedness,
            { primitive: "sphere" },
          );
        } else if (profile === "boxes") {
          handModel.motionController = new XRHandPrimitiveModel(
            handModel,
            controller,
            this.path,
            handedness,
            { primitive: "box" },
          );
        } else {
          handModel.motionController = new XRHandMeshModel(
            handModel,
            controller,
            this.path,
            handedness,
            this.gltfLoader,
            this.onLoad,
          );
        }
      }
      handModel.visible = true;
    });

    controller.addEventListener("disconnected", () => {
      handModel.motionController = null;
      handModel.clear();
      handModel.visible = false;
    });

    return handModel;
  }
}
