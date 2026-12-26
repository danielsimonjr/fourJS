/**
 * `PassNode` (§63, r187 `nodes/display/PassNode.js`) — a named scene render
 * pass. A pass owns a render target and an optional previous output, draws its scene,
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
import type { Vector4 } from "@fourjs/math";
import {
  assertLayerMask,
  createFullscreenViewport,
  type LayerMask,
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

  #target: RenderTarget;
  #previous?: RenderTarget;
  #outputNode?: PassTexture;
  #previousNode?: PassTexture;
  #resolutionScale = 1;
  #targetScale = 1;
  #viewport: readonly [number, number, number, number] | null = null;
  #layers: LayerMask | null = null;
  #disposed = false;

  /** Current target. Requesting history enables alternating targets on each render. */
  get renderTarget(): RenderTarget {
    return this.#target;
  }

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
    this.#target = new RenderTarget({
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

  /** Lazily allocates the previous colour output. Its contents are undefined before the first draw. */
  getPreviousTexture(name = "output"): RenderTargetTexture {
    this.getTexture(name);
    if (this.#disposed || this.#target.disposed)
      throw new Error("A disposed pass cannot allocate history.");
    const { width, height, depth, depthTexture } = this.#target;
    this.#previous ??= new RenderTarget({ width, height, depth, depthTexture });
    return this.#previous.colorTexture;
  }

  /** Swap active and previous outputs, leaving a pass without history untouched. */
  toggleTexture(name = "output"): void {
    this.getTexture(name);
    if (!this.#previous) return;
    const active = this.#target;
    this.#target = this.#previous;
    this.#previous = active;
  }

  /** A stable selector for the current output across swaps. */
  getTextureNode(name = "output"): PassTexture {
    this.getTexture(name);
    return (this.#outputNode ??= new PassTexture(this, "output"));
  }

  /** A stable selector for the prior output across swaps. */
  getPreviousTextureNode(name = "output"): PassTexture {
    this.getPreviousTexture(name);
    return (this.#previousNode ??= new PassTexture(this, "previous"));
  }

  /** Set the scale applied at the next setSize call. */
  setResolutionScale(scale: number): this {
    if (!Number.isFinite(scale) || scale <= 0)
      throw new RangeError(
        "Pass resolution scale must be finite and positive.",
      );
    this.#resolutionScale = scale;
    return this;
  }

  /** Resolution multiplier, initially one. */
  getResolutionScale(): number {
    return this.#resolutionScale;
  }

  /** Set the resolution multiplier on this pass.
   * @deprecated Use setResolutionScale.
   */
  setResolution(scale: number): this {
    return this.setResolutionScale(scale);
  }

  /** Read the current resolution multiplier.
   * @deprecated Use getResolutionScale.
   */
  getResolution(): number {
    return this.getResolutionScale();
  }

  /**
   * Restrict the next pass draw to an r187 target viewport in logical pixels.
   * The input is copied and scaled at draw time. Its top-left origin follows
   * the r187 common renderer. Pass null to restore the full target.
   */
  setViewport(rect: Pick<Vector4, "x" | "y" | "z" | "w"> | null): void;
  setViewport(x: number, y: number, width: number, height: number): void;
  setViewport(
    x: number | Pick<Vector4, "x" | "y" | "z" | "w"> | null,
    y?: number,
    width?: number,
    height?: number,
  ): void {
    if (x === null) {
      this.#viewport = null;
      return;
    }
    const rect =
      typeof x === "number"
        ? ([x, y, width, height] as const)
        : ([x.x, x.y, x.z, x.w] as const);
    const [left, top, w, h] = rect;
    if (
      top === undefined ||
      w === undefined ||
      h === undefined ||
      !rect.every(Number.isFinite) ||
      w <= 0 ||
      h <= 0
    )
      throw new RangeError(
        "Pass viewport requires finite coordinates and positive extents.",
      );
    this.#viewport = [left, top, w, h];
  }

  /** Override the camera's visibility mask for this pass only. Clear with null. */
  setLayers(layers: LayerMask | null): this {
    if (layers !== null) assertLayerMask(layers, "PassNode layers");
    this.#layers = layers;
    return this;
  }

  /** The explicit pass mask or null when the camera mask applies. */
  getLayers(): LayerMask | null {
    return this.#layers;
  }

  /** Scale and floor both target extents, retaining history when the size is unchanged. */
  setSize(width: number, height: number): void {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height))
      throw new RangeError("Pass dimensions must be integer pixels.");
    const w = Math.floor(width * this.#resolutionScale);
    const h = Math.floor(height * this.#resolutionScale);
    if (this.#target.disposed || this.#previous?.disposed)
      throw new Error("Cannot resize a disposed pass target.");
    if (this.#target.width !== w || this.#target.height !== h)
      this.#target.resize(w, h);
    if (
      this.#previous &&
      (this.#previous.width !== w || this.#previous.height !== h)
    )
      this.#previous.resize(w, h);
    this.#targetScale = this.#resolutionScale;
  }

  /**
   * Draws the pass scene once into the pass target with the pass camera,
   * clearing to the pass clear colour — the render r187 performs in
   * `PassNode.updateBefore`.
   */
  render(renderer: Pick<Renderer, "render">): void {
    if (
      this.#disposed ||
      this.renderTarget.disposed ||
      this.#previous?.disposed
    )
      throw Error("A disposed pass cannot render.");
    const clear = this.options.clearColor ?? DEFAULT_CLEAR_COLOR;
    const view = createFullscreenViewport(this.camera);
    if (this.#viewport) {
      const [left, top, width, height] = this.#viewport;
      const scale = this.#targetScale;
      view.normalized = false;
      view.x = Math.floor(left * scale);
      view.width = Math.floor(width * scale);
      view.height = Math.floor(height * scale);
      view.y = this.renderTarget.height - Math.floor(top * scale) - view.height;
      if (
        ![view.x, view.y, view.width, view.height].every(
          Number.isSafeInteger,
        ) ||
        view.width === 0 ||
        view.height === 0
      )
        throw new RangeError(
          "Scaled pass viewport must occupy at least one pixel.",
        );
    }
    if (this.#previous) this.toggleTexture();
    renderer.render(
      this.scene,
      [
        {
          ...view,
          ...(this.#layers === null ? {} : { layerMask: this.#layers }),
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
    this.#target.dispose();
    this.#previous?.dispose();
  }
}

/** The texture a {@link passTexture} call selects from a pass. */
export class PassTexture {
  /** The pass the texture belongs to. */
  readonly pass: PassNode;
  readonly #source: RenderTargetTexture | "output" | "previous";

  /** A concrete texture stays fixed. Output selectors track the pass as history swaps. */
  constructor(
    pass: PassNode,
    texture: RenderTargetTexture | "output" | "previous",
  ) {
    this.pass = pass;
    this.#source = texture;
  }

  /** Resolve the selected attachment for the current draw. */
  get texture(): RenderTargetTexture {
    if (this.#source === "output") return this.pass.getTexture();
    if (this.#source === "previous") return this.pass.getPreviousTexture();
    return this.#source;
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
    colorNode?: readonly [number, number, number],
    thicknessNode?: number,
    alphaNode?: number,
    options: ToonOutlinePassOptions = {},
  ) {
    super(PassNode.COLOR, scene, camera, options);
    colorNode ??= options.color ?? [0, 0, 0];
    thicknessNode ??= options.thickness ?? 0.003;
    alphaNode ??= options.alpha ?? 1;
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
  color?: readonly [number, number, number],
  thickness?: number,
  alpha?: number,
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
