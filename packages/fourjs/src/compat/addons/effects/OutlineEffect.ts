import { HullOutlineMaterial, Material } from "@fourjs/materials";
import { Mesh as NativeMesh, MeshOutline, Renderable } from "@fourjs/render";
import type { Camera } from "../../cameras.js";
import { Scene, type Object3D } from "../../object3d.js";

/** Configuration options for {@link OutlineEffect}. */
export interface OutlineEffectParameters {
  readonly defaultThickness?: number;
  readonly defaultColor?: readonly [number, number, number];
  readonly defaultAlpha?: number;
  /** Reuses detached outline hulls while their source meshes remain alive. */
  readonly defaultKeepAlive?: boolean;
}

interface OutlineHostRenderer {
  autoClear?: boolean;
  readonly shadowMap?: { enabled: boolean };
  render(scene: Object3D, camera: Camera): void;
  setSize?(width: number, height: number): void;
}

/** Inverse-hull cartoon outline effect backed by native {@link MeshOutline} and {@link HullOutlineMaterial}. */
export class OutlineEffect {
  enabled = true;
  readonly #renderer: OutlineHostRenderer;
  readonly #ink: HullOutlineMaterial;
  #cache?: WeakMap<NativeMesh<Material>, MeshOutline>;

  constructor(
    renderer: OutlineHostRenderer,
    parameters: OutlineEffectParameters = {},
  ) {
    this.#renderer = renderer;
    this.#ink = new HullOutlineMaterial({
      thickness: parameters.defaultThickness ?? 0.003,
      color: parameters.defaultColor ?? [0, 0, 0],
      opacity: parameters.defaultAlpha ?? 1,
    });
    if (parameters.defaultKeepAlive) this.#cache = new WeakMap();
  }

  setSize(width: number, height: number): void {
    this.#renderer.setSize?.(width, height);
  }

  render(scene: Object3D, camera: Camera): void {
    if (!this.enabled) {
      this.#renderer.render(scene, camera);
      return;
    }
    this.#draw(scene, camera, false);
  }

  /** Draws only the outline hulls over the current render destination. */
  renderOutline(scene: Object3D, camera: Camera): void {
    const renderer = this.#renderer;
    const { autoClear, shadowMap } = renderer;
    const shadows = shadowMap?.enabled;
    const root = scene instanceof Scene ? scene : undefined;
    const background = root?.background ?? null;
    try {
      if (autoClear !== undefined) renderer.autoClear = false;
      if (shadowMap) shadowMap.enabled = false;
      if (root) root.background = null;
      this.#draw(scene, camera, true);
    } finally {
      if (autoClear !== undefined) renderer.autoClear = autoClear;
      if (shadowMap && shadows !== undefined) shadowMap.enabled = shadows;
      if (root) root.background = background;
    }
  }

  #draw(scene: Object3D, camera: Camera, outlinesOnly: boolean): void {
    const meshes: NativeMesh<Material>[] = [];
    const outlines: MeshOutline[] = [];
    const occluders = new Set<Material>();
    scene.native.traverse((node) => {
      if (outlinesOnly && node instanceof Renderable) {
        const authored: unknown = node.material;
        const materials: readonly unknown[] = Array.isArray(authored)
          ? authored
          : [authored];
        for (const material of materials) {
          if (material instanceof Material && material.colorWrite)
            occluders.add(material);
        }
      }
      if (
        node instanceof NativeMesh &&
        node.bindGeometry.mode === "triangles" &&
        node.bindGeometry.normals
      )
        meshes.push(node as NativeMesh<Material>);
    });
    try {
      for (const mesh of meshes) {
        let outline = this.#cache?.get(mesh);
        if (outline) {
          outline.layers = mesh.layers;
          outline.renderOrder = mesh.renderOrder + 1;
          outline.depthMode = mesh.depthMode;
          outline.renderLayer = mesh.renderLayer;
          mesh.add(outline);
        } else {
          outline = new MeshOutline(mesh, this.#ink);
          this.#cache?.set(mesh, outline);
        }
        outlines.push(outline);
      }
      // The renderer clears depth for each draw. Rebuild source depth without repainting scene color.
      for (const material of occluders) material.colorWrite = false;
      this.#renderer.render(scene, camera);
    } finally {
      for (const material of occluders) material.colorWrite = true;
      for (const outline of outlines) outline.parent?.remove(outline);
    }
  }

  dispose(): void {
    this.#cache = undefined;
    this.#ink.dispose();
  }
}
