import { HullOutlineMaterial, type Material } from "@fourjs/materials";
import { Mesh as NativeMesh, MeshOutline } from "@fourjs/render";
import type { Camera } from "../../cameras.js";
import type { Object3D } from "../../object3d.js";

/** Configuration options for {@link OutlineEffect}. */
export interface OutlineEffectParameters {
  readonly defaultThickness?: number;
  readonly defaultColor?: readonly [number, number, number];
  readonly defaultAlpha?: number;
  readonly defaultKeepAlive?: boolean;
}

interface OutlineHostRenderer {
  render(scene: Object3D, camera: Camera): void;
  setSize?(width: number, height: number): void;
}

/** Inverse-hull cartoon outline effect backed by native {@link MeshOutline} and {@link HullOutlineMaterial}. */
export class OutlineEffect {
  enabled = true;
  readonly #renderer: OutlineHostRenderer;
  readonly #ink: HullOutlineMaterial;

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
  }

  setSize(width: number, height: number): void {
    this.#renderer.setSize?.(width, height);
  }

  render(scene: Object3D, camera: Camera): void {
    if (!this.enabled) {
      this.#renderer.render(scene, camera);
      return;
    }
    const outlines: MeshOutline[] = [];
    try {
      scene.native.traverse((node) => {
        if (
          node instanceof NativeMesh &&
          node.bindGeometry.mode === "triangles" &&
          node.bindGeometry.normals
        ) {
          outlines.push(
            new MeshOutline(node as NativeMesh<Material>, this.#ink),
          );
        }
      });
      this.#renderer.render(scene, camera);
    } finally {
      for (const outline of outlines) outline.parent?.remove(outline);
    }
  }

  dispose(): void {
    this.#ink.dispose();
  }
}
