import { DebugDrawBuffer, debugDrawStreams } from "@fourjs/diagnostics";
import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh as NativeMesh } from "@fourjs/render";
import type { Node } from "@fourjs/scene";
import { collectColliderShapes } from "../../../collider-debug.js";
import { Object3D } from "../../object3d.js";
import type { RapierPhysicsController } from "../physics/RapierPhysics.js";

/** World or scene root accepted by {@link RapierHelper}. */
export type RapierHelperTarget =
  | RapierPhysicsController
  | Object3D
  | Node
  | { readonly bodies: ReadonlySet<Node> };

/** Renders live collider wireframes for a {@link RapierPhysics} simulation using native debug draw. */
export class RapierHelper extends Object3D {
  readonly isRapierHelper = true;
  override type = "RapierHelper";
  declare readonly native: NativeMesh<UnlitMaterial>;
  readonly #target: RapierHelperTarget;
  readonly #buffer = new DebugDrawBuffer();

  constructor(target: RapierHelperTarget) {
    const geometry = new NativeGeometry({
      positions: new Float32Array(0),
      colors: new Float32Array(0),
      mode: "lines",
    });
    const material = new UnlitMaterial({ vertexColors: true });
    super(new NativeMesh(geometry, material));
    this.#target = target;
    this.update();
  }

  /** Rebuilds wireframe line positions and colors from current collider shapes. */
  update(): this {
    this.#buffer.clear();
    if ("bodies" in this.#target) {
      for (const node of this.#target.bodies) {
        collectColliderShapes(node, this.#buffer, {
          dimension: "3d",
          includeHidden: true,
        });
      }
    } else {
      const root =
        "native" in this.#target ? this.#target.native : this.#target;
      collectColliderShapes(root, this.#buffer, {
        dimension: "3d",
        includeHidden: true,
      });
    }
    const { positions, colors } = debugDrawStreams(this.#buffer);
    const next = new NativeGeometry({
      positions: positions.slice(),
      colors: colors.slice(),
      mode: "lines",
    });
    const previous = this.native.geometry;
    this.native.geometry = next;
    previous.dispose();
    return this;
  }

  /** Releases helper geometry, material, and scene node resources. */
  override dispose(): void {
    this.native.geometry.dispose();
    this.native.material.dispose();
    super.dispose();
  }
}
