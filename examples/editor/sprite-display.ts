import { customBlending, SpriteMaterial } from "fourJS/materials";
import { parseColor } from "fourJS/math";
import { CameraFacingSprite, Texture } from "fourJS/render";
import { Group, type Node } from "fourJS/scene";
import type { Item } from "./types.js";
import type { SurfaceOptions } from "./material-options.js";

// Three additive blending accumulates the source alpha without multiplying
// it by itself. FourJS also offers a simpler additive preset with different alpha.
const additive = customBlending({
  src: "src-alpha",
  dst: "one",
  srcAlpha: "one",
  dstAlpha: "one",
});
const multiply = customBlending({ src: "dst", dst: "zero" });
const screen = customBlending({ src: "one", dst: "one-minus-src" });

/** Check that the editor can read the sprite's authored material properties. */
export function assertEditorSpriteMaterial(
  node: Node,
): asserts node is CameraFacingSprite {
  if (
    !(node instanceof CameraFacingSprite) ||
    !(node.material instanceof SpriteMaterial)
  )
    throw new TypeError("Expected a sprite material for the editor.");
}

/** Decode exactly the blend equations we can edit and write back. */
export function spriteBlending(
  material: SpriteMaterial,
): SurfaceOptions["blending"] {
  const mode = material.blendMode;
  if (typeof mode === "string") {
    if (mode === "source-over" || mode === "normal") return "normal";
    if (mode !== "premultiplied") return mode;
  } else {
    if (mode.pipelineKey === additive.pipelineKey) return "additive";
    if (mode.pipelineKey === multiply.pipelineKey) return "multiply";
    if (mode.pipelineKey === screen.pipelineKey) return "screen";
  }
  throw new Error(
    "Unsupported sprite blending. Use normal or additive blending.",
  );
}

/** A draw shared by the editor, standalone player, picking and Object JSON.
 * Only the fallback texel is owned here. The map belongs to the texture cache. */
export class EditorSprite extends CameraFacingSprite {
  readonly #white: Texture;
  #color = 0xffffff;
  #mapped = false;
  constructor(item: Item) {
    const white = new Texture({
      width: 1,
      height: 1,
      data: Uint8Array.of(255, 255, 255, 255),
    });
    super(new SpriteMaterial({ texture: white }), {
      width: 1,
      height: 1,
      anchor: {
        x: Number(item.geometry?.centerX ?? 0.5),
        y: Number(item.geometry?.centerY ?? 0.5),
      },
    });
    this.#white = white;
    this.sync(item);
  }
  /** A missing authored image must remain absent in exported assets. */
  get colorMap() {
    return this.material.texture === this.#white
      ? undefined
      : this.material.texture;
  }
  /** Bind a borrowed image or reset the map after a removal. */
  setMap(texture?: Texture) {
    const next = texture ?? this.#white;
    if (next !== this.material.texture) this.material.texture = next;
  }
  /** Update appearance in place without recreating view-specific quad data. */
  sync(item: Item) {
    const options = item.surface ?? {};
    this.renderOrder = item.renderOrder ?? 0;
    this.castShadow = item.castShadow ?? false;
    this.receiveShadow = item.receiveShadow ?? false;
    this.screenRotation = ((options.spriteRotation ?? 0) * Math.PI) / 180;
    this.sizeAttenuation = options.sizeAttenuation ?? true;
    const material = this.material;
    this.#mapped = !!item.texture;
    this.#color = Number.parseInt(item.color.slice(1), 16);
    material.setTint(...parseColor(item.color));
    material.side = item.side ?? "front";
    material.opacity = item.opacity ?? 1;
    material.transparent = options.transparent ?? true;
    material.depthWrite = options.depthWrite ?? true;
    material.depthTest = options.depthTest ?? true;
    material.forceSinglePass = options.forceSinglePass ?? false;
    material.alphaCutoff = options.alphaTest || null;
    material.alphaHash = options.alphaHash ?? false;
    material.blendMode =
      options.blending === "additive"
        ? additive
        : options.blending === "multiply" || options.blending === "screen"
          ? options.blending
          : "source-over";
  }
  /** ObjectLoader stores a packed sRGB color and a screen angle in radians. */
  record() {
    const material = this.material;
    if (this.#mapped && !this.colorMap)
      throw new Error(
        "The sprite image did not load. Replace it before exporting.",
      );
    const blend = spriteBlending(material);
    return {
      type: "SpriteMaterial",
      color: this.#color,
      opacity: material.opacity,
      transparent: material.transparent,
      side: ["front", "back", "double"].indexOf(material.side),
      depthWrite: material.depthWrite,
      depthTest: material.depthTest,
      forceSinglePass: material.forceSinglePass,
      alphaTest: material.alphaCutoff ?? 0,
      alphaHash: material.alphaHash,
      rotation: this.screenRotation,
      sizeAttenuation: this.sizeAttenuation,
      ...(blend === "multiply"
        ? { blending: 5, blendSrc: 208, blendDst: 200 }
        : blend === "screen"
          ? { blending: 5, blendSrc: 201, blendDst: 203 }
          : { blending: blend === "additive" ? 2 : 1 }),
    };
  }
  /** Release the geometry, material and white texel, leaving shared maps intact. */
  override dispose() {
    super.dispose();
    this.material.dispose();
    this.#white.dispose();
  }
}

/** Object JSON sprites use unit dimensions. A separate local scale for
 * resized artwork preserves the parent's animation and child transforms. */
export function spriteNode(item: Item): Node {
  const sprite = new EditorSprite(item);
  const width = Number(item.geometry?.width ?? 1);
  const height = Number(item.geometry?.height ?? 1);
  if (width === 1 && height === 1) return sprite;
  sprite.scale.set(width, height, 1);
  sprite.name = item.name;
  const group = new Group();
  group.add(sprite);
  return group;
}

/** A view-facing image cannot be reduced to fixed triangles without a camera. */
export function requireMeshExport(node: Node) {
  if (!node.visible) return;
  if (node instanceof CameraFacingSprite)
    throw new Error(
      "Hide sprites before mesh export or use Object JSON to keep them.",
    );
  for (const child of node.children) requireMeshExport(child);
}
