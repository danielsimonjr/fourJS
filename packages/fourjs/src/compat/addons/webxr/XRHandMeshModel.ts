import { MeshBasicMaterial } from "../../basic.js";
import { BoxGeometry } from "../../geometry.js";
import { Quaternion, Vector3 } from "../../math.js";
import { Mesh } from "../../mesh.js";
import { Group, type Object3D } from "../../object3d.js";
import type { XRHandControllerLike } from "./XRHandPrimitiveModel.js";
import {
  xrModelLoader,
  xrModelUrl,
  type XRModelAsset,
} from "./xr-model-assets.js";

/**
 * Articulated WebXR hand mesh model that synchronizes named hand bone nodes
 * with tracked XR hand joints.
 */
export class XRHandMeshModel {
  readonly controller: XRHandControllerLike;
  readonly handModel: Object3D;
  readonly bones: Object3D[] = [];
  readonly #boneMap = new Map<string, Object3D>();
  readonly #position = new Vector3();
  readonly #rotation = new Quaternion();
  readonly #parentRotation = new Quaternion();
  #asset?: XRModelAsset;
  #disposed = false;

  constructor(
    handModel: Object3D,
    controller: XRHandControllerLike,
    path: string | null = null,
    handedness = "left",
    loader?: unknown,
    onLoad?: (object: Object3D) => void,
  ) {
    this.controller = controller;
    this.handModel = handModel;

    const assetLoader = xrModelLoader(loader, path);
    if (assetLoader) {
      const side = handedness === "right" ? "right" : "left";
      void assetLoader
        .loadAsync(xrModelUrl(path, `${side}.glb`))
        .then((asset) => {
          if (this.#disposed) {
            asset.dispose();
            return;
          }
          asset.scene.traverse((bone) => {
            if (this.controller.joints?.[bone.name]) this.#addBone(bone);
          });
          this.#attach(asset);
          onLoad?.(asset.scene);
        })
        .catch((error: unknown) => {
          if (!this.#disposed)
            this.handModel.dispatchEvent({ type: "error", error });
        });
      return;
    }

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
      this.#addBone(bone);
      root.add(bone);
    }
    this.#attach({
      scene: root,
      dispose() {
        geo.dispose();
        mat.dispose();
      },
    });
    onLoad?.(root);
  }

  #addBone(bone: Object3D): void {
    this.bones.push(bone);
    this.#boneMap.set(bone.name, bone);
  }

  #attach(asset: XRModelAsset): void {
    this.#asset = asset;
    this.handModel.add(asset.scene);
  }

  /** Copies tracked XR joint transforms onto the corresponding hand mesh bones. */
  updateMesh(): void {
    const joints = this.controller.joints;
    if (!joints) return;
    for (const [name, bone] of this.#boneMap) {
      const joint = joints[name];
      if (joint?.visible) {
        bone.visible = true;
        const parent = bone.parent;
        if (parent && parent !== this.handModel) {
          this.handModel.localToWorld(this.#position.copy(joint.position));
          bone.position.copy(parent.worldToLocal(this.#position));
          this.handModel
            .getWorldQuaternion(this.#rotation)
            .multiply(joint.quaternion);
          parent.getWorldQuaternion(this.#parentRotation).invert();
          bone.quaternion.multiplyQuaternions(
            this.#parentRotation,
            this.#rotation,
          );
        } else {
          bone.position.copy(joint.position);
          bone.quaternion.copy(joint.quaternion);
        }
      } else {
        bone.visible = false;
      }
    }
  }

  /** Detaches the hand scene and releases its owned resources. */
  dispose(): void {
    this.#disposed = true;
    const asset = this.#asset;
    this.#asset = undefined;
    if (asset) {
      this.handModel.remove(asset.scene);
      asset.dispose();
    }
    this.bones.length = 0;
    this.#boneMap.clear();
  }
}
