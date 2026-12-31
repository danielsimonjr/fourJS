import { SpriteMaterial as NativeMaterial } from "@fourjs/materials";
import type { SpriteNodeMaterial } from "./node-primitives.js";
import { Matrix3 } from "@fourjs/math";
import {
  CameraFacingSprite,
  Texture,
  isRenderTargetTexture,
} from "@fourjs/render";
import { MeshMaterialView, type MeshBasicMaterialParameters } from "./basic.js";
import { BufferGeometry } from "./geometry.js";
import { reference, type ResourceTables } from "./json-resources.js";
import { Vector2, Vector3, type Frustum } from "./math.js";
import { Object3D } from "./object3d.js";
import type { Intersection, Raycaster } from "./raycaster.js";

/** Texture tint, opacity and camera-plane sizing for a billboard. */
export interface SpriteMaterialParameters extends MeshBasicMaterialParameters {
  rotation?: number;
  sizeAttenuation?: boolean;
  alphaTest?: number;
  alphaHash?: boolean;
}

/** Sprite appearance. A private white texel supplies a solid tint when no map is bound. */
export class SpriteMaterial extends MeshMaterialView<NativeMaterial> {
  readonly isSpriteMaterial = true;
  override readonly type = "SpriteMaterial";
  readonly #white: Texture;
  #rotation = 0;
  sizeAttenuation = true;

  constructor(options: SpriteMaterialParameters = {}) {
    const white = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(255, 255, 255, 255),
    });
    super(
      new NativeMaterial({
        texture: white,
        transparent: true,
        blendMode: "source-over",
      }),
    );
    this.#white = white;
    try {
      this.setValues(options);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  protected override syncMapTransform(map: SpriteMaterial["map"]) {
    if (map && !isRenderTargetTexture(map) && map.channel !== 0)
      throw new RangeError("Sprites require the first UV channel.");
    this.native.texture = isRenderTargetTexture(map)
      ? map
      : (map?.native ?? this.#white);
  }
  /** Counterclockwise radians around the sprite's center. */
  get rotation() {
    return this.#rotation;
  }
  set rotation(value: number) {
    if (!Number.isFinite(value))
      throw new RangeError("Sprite rotation must be finite.");
    this.#rotation = value;
  }
  get alphaTest() {
    return this.native.alphaCutoff ?? 0;
  }
  set alphaTest(value: number) {
    this.native.alphaCutoff = value === 0 ? null : value;
  }
  get alphaHash() {
    return this.native.alphaHash;
  }
  set alphaHash(value: boolean) {
    this.native.alphaHash = value;
  }
  override setValues(options: SpriteMaterialParameters) {
    if ("alphaMap" in options && options.alphaMap != null)
      throw new TypeError("Sprites support alpha in the color map only.");
    if (options.wireframe)
      throw new TypeError("Sprites do not support wireframe.");
    super.setValues(options);
    if (options.rotation !== undefined) this.rotation = options.rotation;
    if (options.sizeAttenuation !== undefined)
      this.sizeAttenuation = options.sizeAttenuation;
    if (options.alphaTest !== undefined) this.alphaTest = options.alphaTest;
    if (options.alphaHash !== undefined) this.alphaHash = options.alphaHash;
  }
  override copy(source: SpriteMaterial): this {
    this.setValues(source);
    return this;
  }
  override clone(): SpriteMaterial {
    return new SpriteMaterial(this);
  }
  override toJSON(meta?: unknown) {
    const fields = super.toJSON(meta);
    for (const key of [
      "envMapRotation",
      "wireframe",
      "wireframeLinewidth",
      "wireframeLinecap",
      "wireframeLinejoin",
    ])
      delete fields[key];
    return {
      ...fields,
      rotation: this.rotation,
      sizeAttenuation: this.sizeAttenuation,
      alphaTest: this.alphaTest,
      alphaHash: this.alphaHash,
    };
  }
  override dispose() {
    this.#white.dispose();
    super.dispose();
  }
}

/** A native unit billboard. Scale sets its dimensions and center specifies the local anchor in UV coordinates. */
export class Sprite<
  M extends SpriteMaterial | SpriteNodeMaterial = SpriteMaterial,
> extends Object3D {
  declare readonly native: CameraFacingSprite<M["native"]>;
  readonly isSprite = true;
  override type = "Sprite";
  center = new Vector2(0.5, 0.5);
  #geometry?: BufferGeometry;
  #matrix?: Matrix3;
  #quadVersion = -1;

  constructor(public material: M = new SpriteMaterial() as M) {
    super(
      new CameraFacingSprite(material.native, {
        screenRotation: material.rotation,
        sizeAttenuation: material.sizeAttenuation,
      }),
    );
  }
  /** View of the sprite-owned quad. Edit the sprite's center and scale to resize or reposition it. */
  get geometry() {
    this.syncResources();
    const quad = this.native.geometry;
    return (this.#geometry ??= new BufferGeometry(quad));
  }
  /** Apply material and anchor edits before rendering or intersecting the native quad. */
  syncResources() {
    const draw = this.native;
    draw.renderOrder = this.renderOrder;
    draw.material = this.material.native;
    draw.screenRotation = this.material.rotation;
    draw.sizeAttenuation = this.material.sizeAttenuation;
    if (!draw.anchor.equals(this.center))
      draw.setAnchor(this.center.x, this.center.y);
    const map = this.material.map;
    // Node materials sample the authored UV transform inside the fragment graph.
    if (!map || draw.material.kind === "node" || isRenderTargetTexture(map)) {
      if (this.#matrix) {
        this.#matrix = undefined;
        draw.markDirty();
      }
      return;
    }
    if (map.channel !== 0)
      throw new RangeError("Sprites require the first UV channel.");
    if (map.matrixAutoUpdate) map.updateMatrix();
    const quad = draw.geometry;
    if (quad.version === this.#quadVersion && this.#matrix?.equals(map.matrix))
      return;
    // Anchor edits regenerate the native UV stream. Always start from the
    // four unit corners so successive offset and repeat edits never accumulate.
    const m = map.matrix.elements,
      uv = quad.uvs!;
    for (let i = 0; i < 4; i++) {
      const u = i === 1 || i === 2 ? 1 : 0;
      const v = i < 2 ? 0 : 1;
      uv[2 * i] = m[0] * u + m[3] * v + m[6];
      uv[2 * i + 1] = m[1] * u + m[4] * v + m[7];
    }
    quad.markDirty();
    this.#quadVersion = quad.version;
    (this.#matrix ??= new Matrix3()).copy(map.matrix);
  }
  override intersectsFrustum(frustum: Frustum): boolean {
    return frustum.intersectsSprite(this);
  }
  override raycast(raycaster: Raycaster, hits: Intersection[]) {
    this.syncResources();
    const picker = raycaster.native;
    picker.ray.copy(raycaster.ray);
    picker.near = raycaster.near;
    picker.far = raycaster.far;
    picker.layers = 0xffffffff;
    picker.camera = raycaster.camera?.native ?? null;
    for (const hit of picker.intersectObject(this.native, false))
      hits.push({
        object: this,
        point: new Vector3().copy(hit.point),
        distance: hit.distance,
        uv: new Vector2().copy(hit.uv!),
      });
  }
  protected override writeResources(
    object: Record<string, unknown>,
    tables: ResourceTables,
  ) {
    object.material = reference(tables, "materials", this.material);
    object.center = this.center.toArray();
  }
  override copy(source: Sprite<M>, recursive = true): this {
    super.copy(source, recursive);
    this.center.copy(source.center);
    this.material = source.material;
    this.syncResources();
    return this;
  }
  override clone(recursive = true): this {
    const Constructor = this.constructor as new (material: M) => this;
    return new Constructor(this.material).copy(this, recursive);
  }
  /** Release the generated quad. Its material and authored map may be shared. */
  dispose() {
    this.#geometry?.dispose();
    this.native.dispose();
  }
}
