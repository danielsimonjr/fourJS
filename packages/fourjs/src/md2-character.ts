import { createMorphSequenceClip, AnimationMixer } from "@fourjs/animation";
import type { Md2Asset } from "@fourjs/assets";
import { BufferGeometry } from "@fourjs/geometry";
import { LitMaterial, type MaterialTexture } from "@fourjs/materials";
import { Mesh } from "@fourjs/render";
import { Group } from "@fourjs/scene";

/** Decoded MD2 parts and borrowed skin textures. Instances own their pose buffers. */
export interface Md2CharacterParts {
  readonly body: Md2Asset;
  readonly skins?: readonly MaterialTexture[];
  readonly weapons?: readonly {
    name: string;
    asset: Md2Asset;
    skin?: MaterialTexture;
  }[];
  readonly scale?: number;
  /** Frames per second of the clips. The default is 10. */
  readonly fps?: number;
}

class CharacterPart {
  readonly mesh: Mesh<LitMaterial>;
  readonly weights: Float32Array;
  readonly clips;
  mixer?: AnimationMixer;
  readonly textured;
  readonly triangles;
  private lines?: BufferGeometry;
  private wireMaterial?: LitMaterial;
  private readonly pose;
  private readonly directions;

  constructor(
    readonly asset: Md2Asset,
    map: MaterialTexture | undefined,
    scale: number,
    fps = 10,
  ) {
    this.weights = new Float32Array(asset.frameNames.length);
    const frames = new Map<string, number[]>();
    asset.frameNames.forEach((name, index) => {
      const prefix = /^([\w-]*?)(\d+)$/.exec(name)?.[1];
      if (prefix === undefined) return;
      const sequence = frames.get(prefix) ?? [];
      sequence.push(index);
      frames.set(prefix, sequence);
    });
    this.clips = new Map(
      Array.from(frames, ([name, indices]) => [
        name,
        createMorphSequenceClip(name, indices, { fps }),
      ]),
    );
    this.pose = new Float32Array(asset.positions.length);
    this.directions = new Float32Array(asset.normals.length);
    this.textured = new LitMaterial({ map });
    this.triangles = new BufferGeometry({
      positions: asset.positions.slice(),
      normals: asset.normals.slice(),
      indices: asset.indices,
      uvs: asset.uvs,
    });
    this.mesh = new Mesh(this.triangles, this.textured);
    this.mesh.rotation.set(0, -Math.SQRT1_2, 0, Math.SQRT1_2);
    this.mesh.scale.setScalar(scale);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
  }

  applyPose() {
    const { asset, weights, triangles } = this;
    const positions = triangles.positions,
      normals = triangles.normals!;
    positions.set(asset.positions);
    normals.set(asset.normals);
    for (let frame = 1; frame < weights.length; frame++) {
      const w = weights[frame];
      if (!w) continue;
      asset.sample(frame, frame, 0, this.pose, this.directions);
      for (let i = 0; i < positions.length; i++) {
        positions[i] += w * (this.pose[i] - asset.positions[i]);
        normals[i] += w * (this.directions[i] - asset.normals[i]);
      }
    }
    triangles.markDirty();
    this.lines?.markDirty();
  }

  play(name: string) {
    this.weights.fill(0);
    this.mixer?.stop();
    const clip = this.clips.get(name);
    this.mixer = clip
      ? new AnimationMixer({ weights: this.weights }).play(clip)
      : undefined;
  }

  wireframe(enable: boolean) {
    if (enable && !this.lines) {
      const indices = new Uint32Array(this.asset.indices.length * 2);
      for (let i = 0; i < this.asset.indices.length; i += 3) {
        const [a, b, c] = this.asset.indices.subarray(i, i + 3);
        indices.set([a, b, b, c, c, a], 2 * i);
      }
      this.lines = new BufferGeometry({
        positions: this.triangles.positions,
        normals: this.triangles.normals,
        indices,
        mode: "lines",
      });
      this.wireMaterial = new LitMaterial({
        color: [1, 0.4019777798321958, 0, 1],
      });
    }
    this.mesh.geometry = enable ? this.lines! : this.triangles;
    this.mesh.material = enable ? this.wireMaterial! : this.textured;
  }

  dispose() {
    this.mixer?.stop();
    this.mesh.parent?.remove(this.mesh);
    this.mesh.dispose();
    this.textured.dispose();
    this.triangles.dispose();
    this.lines?.dispose();
    this.wireMaterial?.dispose();
  }
}

/** A grounded, skinnable MD2 body with synchronized, selectable weapon meshes. */
export class Md2Character {
  readonly root = new Group();
  protected readonly body: CharacterPart;
  protected readonly parts: CharacterPart[];
  protected weapon?: CharacterPart;
  protected active?: string;
  protected time = 0;
  protected rate = 1;
  get meshBody() {
    return this.body.mesh;
  }
  get meshWeapon() {
    return this.weapon?.mesh;
  }
  readonly weapons;
  get animationNames() {
    return [...this.body.clips.keys()];
  }

  constructor(readonly source: Md2CharacterParts) {
    const scale = source.scale ?? 1;
    this.body = new CharacterPart(
      source.body,
      source.skins?.[0],
      scale,
      source.fps,
    );
    this.root.position.y = -scale * this.body.triangles.computeBounds().min.y;
    this.root.add(this.meshBody);
    this.parts = (source.weapons ?? []).map(({ name, asset, skin }) => {
      const part = new CharacterPart(asset, skin, scale, source.fps);
      part.mesh.name = name;
      part.mesh.visible = false;
      this.root.add(part.mesh);
      return part;
    });
    this.weapons = this.parts.map((part) => part.mesh);
  }

  setSkin(index: number) {
    if (this.body.mesh.material === this.body.textured)
      this.body.textured.map = this.source.skins?.[index] ?? null;
  }

  setWireframe(enable: boolean) {
    this.body.wireframe(enable);
    this.weapon?.wireframe(enable);
  }

  setWeapon(index: number) {
    for (const part of this.parts) part.mesh.visible = false;
    this.weapon = this.parts[index];
    if (this.weapon) {
      this.weapon.mesh.visible = true;
      this.syncWeapon();
    }
  }

  /** Plays the body clip on the weapon at the current time of the body. */
  syncWeapon() {
    if (!this.weapon || !this.active) return;
    this.weapon.play(this.active);
    this.samplePart(this.weapon);
  }

  setAnimation(name: string) {
    this.active = name;
    this.time = 0;
    this.body.play(name);
    this.weapon?.play(name);
  }

  /** r187's simple character expresses rate as seconds per playback second. Zero pauses. */
  setPlaybackRate(rate: number) {
    this.rate = rate === 0 ? 0 : 1 / rate;
  }

  private samplePart(part: CharacterPart) {
    const duration = this.active && part.clips.get(this.active)?.duration;
    if (duration)
      part.mixer?.seek(((this.time % duration) + duration) % duration);
    part.applyPose();
  }

  update(delta: number) {
    if (!this.active) return;
    this.time += delta * this.rate;
    this.samplePart(this.body);
    if (this.weapon) this.samplePart(this.weapon);
  }

  dispose() {
    this.body.dispose();
    for (const part of this.parts) part.dispose();
  }
}
