import { MeshBasicMaterial } from "../../../basic.js";
import { BoxGeometry } from "../../../geometry.js";
import { Mesh } from "../../../mesh.js";
import { Group } from "../../../object3d.js";
import type { TileShadowNode } from "./TileShadowNode.js";

/** Wireframe helper visualizing every shadow tile managed by a {@link TileShadowNode}. */
export class TileShadowNodeHelper extends Group {
  readonly isTileShadowNodeHelper = true;
  readonly tileShadowNode: TileShadowNode;
  readonly #geometries: BoxGeometry[] = [];
  readonly #material = new MeshBasicMaterial({
    color: 0xffff00,
    wireframe: true,
  });

  constructor(tileShadowNode: TileShadowNode) {
    super();
    this.tileShadowNode = tileShadowNode;
  }

  /** Creates wireframe helper meshes for every shadow tile. */
  init(): void {
    this.#clearTiles();
    for (const tile of this.tileShadowNode.shadowNodes) {
      const geometry = new BoxGeometry(1, 1, 1);
      const mesh = new Mesh(geometry, this.#material);
      mesh.position.set(tile.tileX, 0, tile.tileY);
      this.#geometries.push(geometry);
      this.add(mesh);
    }
  }

  /** Synchronizes helper tile positions with the underlying {@link TileShadowNode}. */
  update(): void {
    if (this.children.length !== this.tileShadowNode.shadowNodes.length) {
      this.init();
    }
    for (let i = 0; i < this.tileShadowNode.shadowNodes.length; i++) {
      const tile = this.tileShadowNode.shadowNodes[i];
      const child = this.children[i];
      child.position.set(
        tile.light.position.x + tile.tileX,
        tile.light.position.y,
        tile.light.position.z + tile.tileY,
      );
    }
  }

  /** Releases all helper tile geometries, materials, and children. */
  override dispose(): void {
    this.#clearTiles();
    this.#material.dispose();
    super.dispose();
  }

  #clearTiles(): void {
    for (const child of [...this.children]) {
      this.remove(child);
    }
    for (const geom of this.#geometries) {
      geom.dispose();
    }
    this.#geometries.length = 0;
  }
}
