import {
  Md2CharacterComplex as NativeMd2CharacterComplex,
  type Md2Behaviors,
  type Md2Controls,
} from "../../../md2-character-complex.js";
import type { Md2CharacterParts } from "../../../md2-character.js";
import { Group } from "../../object3d.js";

/**
 * Interactive Quake-style MD2 character controller with movement physics,
 * action priorities, and morph transitions backed by native fourJS
 * {@link NativeMd2CharacterComplex}.
 */
export class MD2CharacterComplex {
  readonly root = new Group();
  scale = 1;
  controls: Md2Controls = {};
  animations: Md2Behaviors = {};
  #native: NativeMd2CharacterComplex | null = null;

  onLoadComplete?: () => void;

  get speed(): number {
    return this.#native?.speed ?? 0;
  }
  get bodyOrientation(): number {
    return this.#native?.bodyOrientation ?? 0;
  }

  /** Initializes character meshes from decoded native MD2 part descriptors. */
  loadParts(config: Md2CharacterParts): void {
    this.dispose();
    const scale = config.scale ?? this.scale;
    this.scale = scale;
    const native = new NativeMd2CharacterComplex({ ...config, scale });
    native.controls = this.controls;
    native.animations = this.animations;
    this.#native = native;
    this.root.native.add(native.root);
    this.onLoadComplete?.();
  }

  /** Shares decoded MD2 assets and skins from an already-loaded character. */
  shareParts(original: MD2CharacterComplex): void {
    const source = original.#native;
    if (!source) return;
    this.dispose();
    const copy = source.shareParts();
    copy.controls = this.controls;
    this.animations = { ...copy.animations };
    this.#native = copy;
    this.root.native.add(copy.root);
    this.onLoadComplete?.();
  }

  enableShadows(enable: boolean): void {
    this.#native?.enableShadows(enable);
  }

  setVisible(enable: boolean): void {
    this.root.visible = enable;
    this.#native?.setVisible(enable);
  }

  setWireframe(wireframeMode: boolean): void {
    this.#native?.setWireframe(wireframeMode);
  }

  setWeapon(index: number): void {
    this.#native?.setWeapon(index);
  }

  setSkin(index: number): void {
    this.#native?.setSkin(index);
  }

  setAnimation(clipName: string): void {
    this.#native?.setAnimation(clipName);
  }

  setPlaybackRate(rate: number): void {
    this.#native?.setPlaybackRate(rate);
  }

  updateMovementModel(delta: number): void {
    if (!this.#native) return;
    this.#native.controls = this.controls;
    this.#native.updateMovementModel(delta);
  }

  updateBehaviors(): void {
    if (!this.#native) return;
    this.#native.controls = this.controls;
    this.#native.animations = this.animations;
    const c = this.controls;
    const moving = Boolean(
      c.moveForward || c.moveBackward || c.moveLeft || c.moveRight,
    );
    const key = c.attack
      ? c.crouch
        ? "crouchAttack"
        : "attack"
      : c.jump
        ? "jump"
        : moving
          ? c.crouch
            ? "crouchMove"
            : "move"
          : c.crouch
            ? "crouchIdle"
            : "idle";
    const clip = this.animations[key];
    if (clip) this.#native.setAnimation(clip);
  }

  updateAnimations(delta: number): void {
    if (!this.#native) return;
    this.#native.update(delta);
  }

  update(delta: number): void {
    if (!this.#native) return;
    this.#native.controls = this.controls;
    this.#native.animations = this.animations;
    this.#native.update(delta);
  }

  dispose(): void {
    if (this.#native) {
      this.root.native.remove(this.#native.root);
      this.#native.dispose();
      this.#native = null;
    }
  }
}
