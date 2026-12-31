import {
  Md2Character as NativeMd2Character,
  type Md2CharacterParts,
} from "../../../md2-character.js";
import { Group } from "../../object3d.js";

/**
 * Animated MD2 character wrapper backed by native fourJS
 * {@link NativeMd2Character}.
 */
export class MD2Character {
  readonly root = new Group();
  scale = 1;
  animationFPS = 6;
  #native: NativeMd2Character | null = null;
  #playbackRate = 1;
  #activeAnimation = "";

  onLoadComplete?: () => void;

  /** Initializes character meshes from decoded native MD2 part descriptors. */
  loadParts(config: Md2CharacterParts): void {
    this.dispose();
    const scale = config.scale ?? this.scale;
    this.scale = scale;
    const native = new NativeMd2Character({ ...config, scale });
    this.#native = native;
    this.root.native.add(native.root);
    this.onLoadComplete?.();
  }

  /** Selects a skin texture index on the body mesh. */
  setSkin(index: number): void {
    this.#native?.setSkin(index);
  }

  /** Selects a weapon attachment index. */
  setWeapon(index: number): void {
    this.#native?.setWeapon(index);
  }

  /** Starts playing a named MD2 frame animation clip. */
  setAnimation(clipName: string): void {
    this.#activeAnimation = clipName;
    this.#native?.setAnimation(clipName);
  }

  /** Sets the animation playback speed multiplier. */
  setPlaybackRate(rate: number): void {
    this.#playbackRate = rate;
    this.#native?.setPlaybackRate(rate);
  }

  /** Toggles wireframe display mode on body and weapon meshes. */
  setWireframe(wireframeMode: boolean): void {
    this.#native?.setWireframe(wireframeMode);
  }

  /** Synchronizes weapon animation clip with the currently active body clip. */
  syncWeaponAnimation(): void {
    if (this.#activeAnimation && this.#native) {
      this.#native.setAnimation(this.#activeAnimation);
      this.#native.setPlaybackRate(this.#playbackRate);
    }
  }

  /** Advances MD2 morph animation playback by `delta` seconds. */
  update(delta: number): void {
    this.#native?.update(delta);
  }

  /** Releases owned native MD2 character resources. */
  dispose(): void {
    if (this.#native) {
      this.root.native.remove(this.#native.root);
      this.#native.dispose();
      this.#native = null;
    }
  }
}
