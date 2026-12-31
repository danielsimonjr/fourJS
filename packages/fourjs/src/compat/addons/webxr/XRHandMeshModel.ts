import { MeshBasicMaterial } from "../../basic.js";
import { BoxGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { Group, type Object3D } from "../../object3d.js";
import type { XRHandControllerLike } from "./XRHandPrimitiveModel.js";

/**
 * Articulated WebXR hand mesh model that synchronizes named hand bone nodes
 * with tracked XR hand joints.
 */
export class XRHandMeshModel {
  readonly controller: XRHandControllerLike;
  readonly handModel: Object3D;
  readonly bones: Object3D[] = [];
  readonly #boneMap = new Map<string, Object3D>();

  constructor(
    handModel: Object3D,
    controller: XRHandControllerLike,
    _path: string | null = null,
    handedness = "left",
    _loader?: unknown,
    onLoad?: (object: Object3D) => void,
  ) {
    this.controller = controller;
    this.handModel = handModel;

    const root = new Group();
    root.name = `xr-hand-mesh-${handedness}`;
    const geo = new BoxGeometry(0.014, 0.014, 0.022);
    const mat = new MeshBasicMaterial({ color: 0xe6d5c3 });

    const jointNames = controller.joints
      ? Object.keys(controller.joints)
      : ["wrist", "thumb-tip", "index-finger-tip"];
    for (const name of jointNames) {
      const bone = new Mesh(geo, mat);
      bone.name = name;
      bone.visible = false;
      this.bones.push(bone);
      this.#boneMap.set(name, bone);
      root.add(bone);
    }
    this.handModel.add(root);
    onLoad?.(root);
  }

  /** Copies tracked XR joint transforms onto the corresponding hand mesh bones. */
  updateMesh(): void {
    const joints = this.controller.joints;
    if (!joints) return;
    for (const [name, bone] of this.#boneMap) {
      const joint = joints[name];
      if (joint?.visible) {
        bone.visible = true;
        bone.position.copy(joint.position);
        bone.quaternion.copy(joint.quaternion);
      } else {
        bone.visible = false;
      }
    }
  }
}
