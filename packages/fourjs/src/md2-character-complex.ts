import { morphActions, advanceMorphActions } from "./morph-playback.js";
import { Md2Character, type Md2CharacterParts } from "./md2-character.js";

/** Input can be updated in place before each simulation step. */
export interface Md2Controls {
  moveForward?: boolean;
  moveBackward?: boolean;
  moveLeft?: boolean;
  moveRight?: boolean;
  crouch?: boolean;
  jump?: boolean;
  attack?: boolean;
}
/** Maps movement and action states to named MD2 frame sequences. */
export type Md2Behaviors = Partial<
  Record<
    | "move"
    | "idle"
    | "crouchMove"
    | "crouchIdle"
    | "jump"
    | "attack"
    | "crouchAttack",
    string
  >
>;
const clamp = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, n));

/** Quake-style movement, action priorities and frame-counted pose transitions on native scene meshes. */
export class Md2CharacterComplex extends Md2Character {
  controls: Md2Controls = {};
  animations: Md2Behaviors = {};
  walkSpeed = 275;
  crouchSpeed = 137.5;
  frontAcceleration = 600;
  backAcceleration = 600;
  frontDeceleration = 600;
  angularSpeed = 2.5;
  animationFPS = 6;
  transitionFrames = 15;
  speed = 0;
  bodyOrientation = 0;
  private previous?: string;
  private remaining = 0;
  private readonly layers;
  get activeAnimation() {
    return this.active;
  }
  constructor(source: Md2CharacterParts) {
    super(source);
    this.layers = new Map(
      [this.body, ...this.parts].map((part) => [
        part,
        morphActions(part.asset.frameNames),
      ]),
    );
    this.enableShadows(false);
  }
  /** Creates an independently posed character borrowing this one's decoded assets and skins. */
  shareParts() {
    const copy = new Md2CharacterComplex(this.source);
    copy.animations = this.animations;
    copy.walkSpeed = this.walkSpeed;
    copy.crouchSpeed = this.crouchSpeed;
    return copy;
  }
  enableShadows(enable: boolean) {
    for (const mesh of [this.meshBody, ...this.weapons])
      mesh.castShadow = mesh.receiveShadow = enable;
  }
  setVisible(enable: boolean) {
    this.root.visible = enable;
  }
  override setAnimation(name: string) {
    if (!name || name === this.active) return;
    this.previous = this.active;
    this.active = name;
    this.remaining = this.transitionFrames;
    for (const part of [this.body, this.weapon]) {
      const action = part && this.layers.get(part)?.get(name);
      if (action) {
        action.playing = true;
        action.time = 0;
        action.weight = 0;
      }
    }
  }
  override setWeapon(index: number) {
    for (const part of this.parts) part.mesh.visible = false;
    this.weapon = this.parts[index];
    if (!this.weapon) return;
    this.weapon.mesh.visible = true;
    if (this.active) {
      const source = this.layers.get(this.body)?.get(this.active),
        target = this.layers.get(this.weapon)?.get(this.active);
      if (source && target) {
        Object.assign(target, source);
      }
    }
  }
  override setPlaybackRate(rate: number) {
    this.rate = rate;
  }
  updateMovementModel(delta: number) {
    const c = this.controls,
      max = c.crouch ? this.crouchSpeed : this.walkSpeed;
    if (c.moveForward)
      this.speed = clamp(
        this.speed + delta * this.frontAcceleration,
        -max,
        max,
      );
    if (c.moveBackward)
      this.speed = clamp(this.speed - delta * this.backAcceleration, -max, max);
    for (const turn of [c.moveLeft ? 1 : 0, c.moveRight ? -1 : 0])
      if (turn) {
        this.bodyOrientation += turn * delta * this.angularSpeed;
        this.speed = clamp(
          this.speed + delta * this.frontAcceleration,
          -max,
          max,
        );
      }
    if (!c.moveForward && !c.moveBackward && max > 0) {
      const ratio = Math.abs(this.speed) / max;
      const ease = ratio === 1 ? 1 : 1 - 2 ** (-10 * ratio);
      this.speed =
        this.speed > 0
          ? clamp(this.speed - ease * delta * this.frontDeceleration, 0, max)
          : clamp(this.speed + ease * delta * this.backAcceleration, -max, 0);
    }
    this.root.position.x += Math.sin(this.bodyOrientation) * this.speed * delta;
    this.root.position.z += Math.cos(this.bodyOrientation) * this.speed * delta;
    this.root.rotation.set(
      0,
      Math.sin(this.bodyOrientation / 2),
      0,
      Math.cos(this.bodyOrientation / 2),
    );
  }
  /** Starts the clip that the controls and the speed select. */
  updateBehaviors() {
    const c = this.controls,
      moving = c.moveForward || c.moveBackward || c.moveLeft || c.moveRight;
    const max = c.crouch ? this.crouchSpeed : this.walkSpeed;
    if (moving || Math.abs(this.speed) < 0.2 * max) {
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
      const name = this.animations[key];
      if (name) this.setAnimation(name);
    }
  }
  /** Advances the clips and their transition without moving the character. */
  updateAnimations(delta: number) {
    const c = this.controls;
    const mix =
      this.remaining > 0 ? 1 - this.remaining-- / this.transitionFrames : 1;
    for (const part of [this.body, this.weapon]) {
      if (!part) continue;
      const clips = this.layers.get(part)!;
      const active = this.active ? clips.get(this.active) : undefined,
        old = this.previous ? clips.get(this.previous) : undefined;
      if (c.moveBackward || c.moveForward) {
        const direction = c.moveBackward ? -1 : 1;
        if (active) active.direction = direction;
        if (old) old.direction = direction;
      }
      advanceMorphActions(
        clips,
        part.weights,
        delta * this.rate,
        this.animationFPS,
      );
      part.applyPose();
      if (active) active.weight = mix;
      if (old) old.weight = 1 - mix;
    }
  }
  override update(delta: number) {
    this.updateMovementModel(delta);
    this.updateBehaviors();
    this.updateAnimations(delta);
  }
}
