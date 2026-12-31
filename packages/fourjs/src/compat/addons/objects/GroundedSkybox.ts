import { createGroundedSkybox } from "../../../grounded-skybox.js";
import { MeshBasicMaterial } from "../../basic.js";
import { BufferGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import type { Texture } from "../../texture.js";

/** Ground-projected equirectangular skybox dome backed by native {@link createGroundedSkybox}. */
export class GroundedSkybox extends Mesh<BufferGeometry, MeshBasicMaterial> {
  constructor(map: Texture, height: number, radius: number, resolution = 128) {
    const nativeMesh = createGroundedSkybox(
      map.native,
      height,
      radius,
      resolution,
    );
    const geometry = new BufferGeometry(nativeMesh.bindGeometry.clone());
    nativeMesh.bindGeometry.dispose();
    nativeMesh.material.dispose();
    nativeMesh.dispose();
    const material = new MeshBasicMaterial({
      map,
      depthWrite: false,
    });
    super(geometry, material);
    this.castShadow = false;
    this.receiveShadow = false;
  }
}
