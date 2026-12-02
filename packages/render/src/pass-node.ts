/**
 * `PassNode` (§63, r187 `nodes/display/PassNode.js`) — a named scene render
 * pass. A pass owns one render target, draws its scene with its camera into it,
 * and hands the colour attachment to later draws as an ordinary texture. The
 * r187 graph reaches the same texture through `passTexture`; here the sampled
 * image is the pass target's colour attachment, bound by name on a graph
 * effect, and a `PassTexture` records the (pass, texture) pair the r187
 * constructor would wrap.
 *
 * Depth differs by backend shape, not by behaviour: r187 exposes the depth
 * attachment as a `DepthTexture` node input, while a fourJS render target keeps
 * its depth attachment behind the `sourceDepth` effect input (§70). A
 * `PassNode.DEPTH` pass therefore renders the scene into a target with a
 * samplable depth attachment, and the caller composes view-Z and linear depth
 * in the sampling graph — the same arithmetic r187 runs inside
 * `PassNode.getLinearDepthNode`.
 *
 * `ToonOutlinePassNode` (r187 `nodes/display/ToonOutlinePassNode.js`) renders
 * the pass scene and additionally draws an inverse-hull silhouette behind every
 * mesh shaded by a toon material — r187's back-face outline material is the
 * same technique fourJS ships as {@link MeshOutline} with a
 * `HullOutlineMaterial` ink. Thickness uses the r187 clip-space scale: an
 * offset of `thickness × clipW` along the view-mapped normal, so the r187
 * default `0.003` and a `HullOutlineMaterial` thickness of `0.003` expand the
 * same fraction of the viewport.
 */

import {
  HullOutlineMaterial,
  ToonMaterial,
  isToonShaderMaterial,
  type Material,
} from "@fourjs/materials";
import {
  createFullscreenViewport,
  type Camera,
  type Node,
} from "@fourjs/scene";

import { Mesh } from "./mesh.js";
import { MeshOutline } from "./mesh-outline.js";
import {
  RenderTarget,
  isRenderTargetTexture,
  type RenderTargetTexture,
} from "./render-target.js";
import type { Renderer } from "./renderer.js";

const DEFAULT_CLEAR_COLOR: readonly [number, number, number, number] = [
  0, 0, 0, 1,
];

/** Scope of a {@link PassNode}: the pass writes colour or is read for depth. */
export type PassNodeScope = "color" | "depth";

/** Options of a {@link PassNode}, mirroring the r187 render-target options. */
export interface PassNodeOptions {
  /** Pass target width in texels. Defaults to 1, as the r187 target does. */
  width?: number;
  /** Pass target height in texels. Defaults to 1, as the r187 target does. */
  height?: number;
  /** Whether the pass target carries a depth buffer. Defaults to `true`, as r187 does. */
  depthBuffer?: boolean;
  /**
   * Whether the depth attachment is samplable (§69) rather than a renderbuffer.
   * A `PassNode.DEPTH` pass always samples its depth, so it forces this on.
   */
  depthTexture?: boolean;
  /**
   * Colour the pass viewport clears to, as linear-light RGBA (§60a). r187 clears
   * with the renderer's clear colour; fourJS viewports carry their own, so the
   * pass states it explicitly. Defaults to opaque black like the r187 default.
   */
  clearColor?: readonly [number, number, number, number];
}

/**
 * Renders a scene with a camera into an owned render target (r187
 * `nodes/display/PassNode.js`, three@0.187.0). `PassNode.COLOR` passes are
 * sampled through their colour attachment; `PassNode.DEPTH` passes render into
 * a target whose depth attachment is samplable.
 *
 * ```ts
 * const scenePass = new PassNode(PassNode.COLOR, scene, camera, { width: 8, height: 8 });
 * scenePass.render(renderer);
 * effect.textures = { sceneColor: scenePass.getTexture() };
 * ```
 */
export class PassNode {
  /** Scope selecting the colour output, matching r187 `PassNode.COLOR`. */
  static readonly COLOR = "color" as const;

  /** Scope selecting the depth output, matching r187 `PassNode.DEPTH`. */
  static readonly DEPTH = "depth" as const;

  /** The pass scope: `"color"` or `"depth"`. */
  readonly scope: PassNodeScope;

  /** The scene the pass draws. */
  readonly scene: Node;

  /** The camera the pass draws with. */
  readonly camera: Camera;

  /** The options the pass was constructed with. */
  readonly options: PassNodeOptions;

  /** The pass's render target; the colour attachment is the pass output. */
  readonly renderTarget: RenderTarget;

  #disposed = false;

  constructor(
    scope: string,
    scene: Node,
    camera: Camera,
    options: PassNodeOptions = {},
  ) {
    if (scope !== PassNode.COLOR && scope !== PassNode.DEPTH)
      throw new RangeError(
        "PassNode scope must be PassNode.COLOR or PassNode.DEPTH.",
      );
    this.scope = scope;
    this.scene = scene;
    this.camera = camera;
    this.options = options;
    const depth = scope === PassNode.DEPTH || options.depthBuffer !== false;
    this.renderTarget = new RenderTarget({
      width: options.width ?? 1,
      height: options.height ?? 1,
      depth,
      depthTexture:
        depth && (scope === PassNode.DEPTH || options.depthTexture === true),
    });
  }

  /**
   * The pass output texture — the colour attachment for `"output"`, matching
   * the r187 default output name. fourJS consumes the depth attachment through
   * a `sourceDepth` effect input rather than a texture handle, so any other
   * name reports the same condition r187's missing-depth error covers.
   */
  getTexture(name = "output"): RenderTargetTexture {
    if (name !== "output")
      throw new RangeError(
        "PassNode: Depth texture is not available as a texture handle; sample the pass through a sourceDepth effect input.",
      );
    return this.renderTarget.colorTexture;
  }

  /** Resizes the pass target, as r187 `PassNode.setSize` does. */
  setSize(width: number, height: number): void {
    this.renderTarget.resize(width, height);
  }

  /**
   * Draws the pass scene once into the pass target with the pass camera,
   * clearing to the pass clear colour — the render r187 performs in
   * `PassNode.updateBefore`.
   */
  render(renderer: Pick<Renderer, "render">): void {
    if (this.#disposed || this.renderTarget.disposed)
      throw Error("A disposed pass cannot render.");
    const clear = this.options.clearColor ?? DEFAULT_CLEAR_COLOR;
    renderer.render(
      this.scene,
      [
        {
          ...createFullscreenViewport(this.camera),
          clearColor: [clear[0], clear[1], clear[2], clear[3]],
        },
      ],
      undefined,
      this.renderTarget,
    );
  }

  /** Releases the pass target; the scene and camera stay caller-owned. */
  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.renderTarget.dispose();
  }
}

/** The texture a {@link passTexture} call selects from a pass. */
export class PassTexture {
  /** The pass the texture belongs to. */
  readonly pass: PassNode;
  /** The selected texture — normally the pass output. */
  readonly texture: RenderTargetTexture;

  constructor(pass: PassNode, texture: RenderTargetTexture) {
    this.pass = pass;
    this.texture = texture;
  }
}

/**
 * Selects a texture of a pass for sampling (r187 `passTexture`). The argument
 * order is `(pass, texture)`, matching r187 `PassTextureNode(passNode, texture)`;
 * the reversed call throws instead of silently sampling the pass object.
 */
export function passTexture(
  pass: PassNode,
  texture: RenderTargetTexture,
): PassTexture {
  if (!(pass instanceof PassNode))
    throw new TypeError(
      "passTexture takes (pass, texture), not (texture, pass).",
    );
  if (!isRenderTargetTexture(texture))
    throw new TypeError("passTexture texture must be a render target texture.");
  return new PassTexture(pass, texture);
}

/** Creates a colour pass (r187 `pass`, scope `PassNode.COLOR`). */
export function pass(
  scene: Node,
  camera: Camera,
  options: PassNodeOptions = {},
): PassNode {
  return new PassNode(PassNode.COLOR, scene, camera, options);
}

/** Creates a depth pass (r187 `depthPass`, scope `PassNode.DEPTH`). */
export function depthPass(
  scene: Node,
  camera: Camera,
  options: PassNodeOptions = {},
): PassNode {
  return new PassNode(PassNode.DEPTH, scene, camera, options);
}

/** Outline settings of a {@link ToonOutlinePassNode}, mirroring the r187 factory arguments. */
export interface ToonOutlinePassOptions extends PassNodeOptions {
  /** Outline colour as linear-light RGB (§60a). Defaults to black, as r187 does. */
  color?: readonly [number, number, number];
  /** Clip-space silhouette thickness. Defaults to 0.003, as r187 does. */
  thickness?: number;
  /** Outline opacity in 0…1. Defaults to 1, as r187 does. */
  alpha?: number;
}

function isToonMaterial(material: Material | undefined): boolean {
  return material instanceof ToonMaterial || isToonShaderMaterial(material);
}

/** Whether any material of a mesh draw is toon-shaded. */
function hasToonMaterial(
  material: Material | readonly Material[] | undefined,
): boolean {
  if (material === undefined) return false;
  // `"length" in` splits the array from the single material without the
  // `Array.isArray` narrowing that leaves readonly arrays typed as any.
  if ("length" in material) {
    for (const entry of material) if (isToonMaterial(entry)) return true;
    return false;
  }
  return isToonMaterial(material);
}

/** Meshes of a subtree that a {@link ToonOutlinePassNode} outlines. */
export function toonOutlineMeshes(
  root: Node,
): readonly Mesh<Material | readonly Material[]>[] {
  const meshes: Mesh<Material | readonly Material[]>[] = [];
  const visit = (node: Node): void => {
    const mesh =
      node instanceof Mesh
        ? (node as Mesh<Material | readonly Material[]>)
        : null;
    if (
      mesh &&
      mesh.bindGeometry.mode === "triangles" &&
      mesh.bindGeometry.normals &&
      hasToonMaterial(mesh.material)
    )
      meshes.push(mesh);
    for (const child of node.children) visit(child);
  };
  visit(root);
  return meshes;
}

/**
 * Renders a scene and paints an inverse-hull silhouette behind every toon-shaded
 * mesh (r187 `nodes/display/ToonOutlinePassNode.js`, three@0.187.0). The outline
 * colour, clip-space thickness and opacity mirror the r187 factory arguments;
 * meshes shaded by a `ToonMaterial` or a `createToonShaderMaterial` material
 * receive the outline, as r187's toon materials do. A mixed material array
 * outlines only its toon groups; the other groups draw their expanded back
 * faces at zero opacity.
 */
export class ToonOutlinePassNode extends PassNode {
  /** Outline colour as linear-light RGB. */
  readonly colorNode: readonly [number, number, number];
  /** Clip-space silhouette thickness. */
  readonly thicknessNode: number;
  /** Outline opacity in 0…1. */
  readonly alphaNode: number;

  readonly #ink: HullOutlineMaterial;
  readonly #mutedInk: HullOutlineMaterial;
  readonly #outlines: MeshOutline[] = [];
  #outlineMaterialsDisposed = false;

  constructor(
    scene: Node,
    camera: Camera,
    colorNode: readonly [number, number, number] = [0, 0, 0],
    thicknessNode = 0.003,
    alphaNode = 1,
    options: ToonOutlinePassOptions = {},
  ) {
    super(PassNode.COLOR, scene, camera, options);
    if (!Number.isFinite(thicknessNode) || thicknessNode < 0)
      throw new RangeError("Outline thickness must be finite and nonnegative.");
    if (!Number.isFinite(alphaNode) || alphaNode < 0 || alphaNode > 1)
      throw new RangeError("Outline alpha must be a number in 0…1.");
    this.colorNode = colorNode;
    this.thicknessNode = thicknessNode;
    this.alphaNode = alphaNode;
    this.#ink = new HullOutlineMaterial({
      thickness: thicknessNode,
      color: colorNode,
      opacity: alphaNode,
    });
    this.#mutedInk = new HullOutlineMaterial({
      thickness: thicknessNode,
      color: colorNode,
      opacity: 0,
    });
  }

  override render(renderer: Pick<Renderer, "render">): void {
    if (this.#outlineMaterialsDisposed)
      throw Error("A disposed toon outline pass cannot render.");
    try {
      for (const mesh of toonOutlineMeshes(this.scene))
        this.#outlines.push(new MeshOutline(mesh, this.#outlineInks(mesh)));
      super.render(renderer);
    } finally {
      for (const outline of this.#outlines.splice(0))
        outline.parent?.remove(outline);
    }
  }

  override dispose(): void {
    super.dispose();
    if (this.#outlineMaterialsDisposed) return;
    this.#outlineMaterialsDisposed = true;
    this.#ink.dispose();
    this.#mutedInk.dispose();
  }

  #outlineInks(
    mesh: Mesh<Material | readonly Material[]>,
  ): HullOutlineMaterial | readonly HullOutlineMaterial[] {
    const materials = mesh.material;
    if (!("length" in materials)) return this.#ink;
    return materials.map((material) =>
      isToonMaterial(material) ? this.#ink : this.#mutedInk,
    );
  }
}

/** Creates a toon outline pass (r187 `toonOutlinePass`). */
export function toonOutlinePass(
  scene: Node,
  camera: Camera,
  color: readonly [number, number, number] = [0, 0, 0],
  thickness = 0.003,
  alpha = 1,
  options: ToonOutlinePassOptions = {},
): ToonOutlinePassNode {
  return new ToonOutlinePassNode(
    scene,
    camera,
    color,
    thickness,
    alpha,
    options,
  );
}
