import { Box3, Vector3 } from "../../math.js";
import { Object3D } from "../../object3d.js";
import { XRHandMeshModel } from "./XRHandMeshModel.js";
import type { XRHandControllerLike } from "./XRHandPrimitiveModel.js";

/** Interactive 3D button target probed by {@link OculusHandModel.checkButton}. */
export interface OculusHandButtonLike extends Object3D {
  action?: () => void;
  onPress?: () => void;
  onHover?: () => void;
  isPressed?: () => boolean;
}

const TOUCH_RADIUS = 0.01;
const POINTING_JOINT = "index-finger-tip";

/**
 * Oculus/Meta Quest WebXR hand model with index-fingertip pointer queries and
 * bounding-box button press detection.
 */
export class OculusHandModel extends Object3D {
  readonly controller: XRHandControllerLike;
  motionController: XRHandMeshModel | null = null;
  readonly path: string | null;
  readonly #pointerPos = new Vector3();
  readonly #box = new Box3();
  readonly #onConnected = (event: unknown) => {
    const data = (event as { data?: { handedness?: string; hand?: unknown } })
      .data;
    if (data?.hand && !this.motionController) {
      this.motionController = new XRHandMeshModel(
        this,
        this.controller,
        this.path,
        data.handedness ?? "left",
      );
    }
    this.visible = true;
  };
  readonly #onDisconnected = () => {
    this.motionController?.dispose();
    this.motionController = null;
    this.visible = false;
  };

  constructor(controller: XRHandControllerLike, path: string | null = null) {
    super();
    this.controller = controller;
    this.path = path;

    controller.addEventListener("connected", this.#onConnected);
    controller.addEventListener("disconnected", this.#onDisconnected);
  }

  /** Updates the hand mesh pose before propagating world transforms. */
  override updateWorldMatrix(
    updateParents: boolean,
    updateChildren: boolean,
    force = false,
  ): void {
    this.motionController?.updateMesh();
    super.updateWorldMatrix(updateParents, updateChildren, force);
  }

  /** Detaches controller listeners and releases the active hand mesh. */
  dispose(): void {
    this.controller.removeEventListener("connected", this.#onConnected);
    this.controller.removeEventListener("disconnected", this.#onDisconnected);
    this.#onDisconnected();
  }

  /** Returns the world-space position of the index fingertip, or null if untracked. */
  getPointerPosition(): Vector3 | null {
    const indexTip = this.controller.joints?.[POINTING_JOINT];
    if (!indexTip?.visible) return null;
    indexTip.updateMatrixWorld(true);
    return indexTip.getWorldPosition(this.#pointerPos).clone();
  }

  /** Tests whether the index fingertip intersects an object's world bounding box. */
  intersectBoxObject(boxObject: Object3D): boolean {
    const pointer = this.getPointerPosition();
    if (!pointer) return false;
    this.#box.setFromObject(boxObject);
    this.#box.expandByScalar(TOUCH_RADIUS);
    return this.#box.containsPoint(pointer);
  }

  /** Invokes button press/action callbacks when the index fingertip touches `button`. */
  checkButton(button: OculusHandButtonLike): void {
    if (this.intersectBoxObject(button)) {
      button.onHover?.();
      if (button.onPress) {
        button.onPress();
      } else {
        button.action?.();
      }
    }
  }
}
