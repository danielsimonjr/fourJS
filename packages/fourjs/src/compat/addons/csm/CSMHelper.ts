import { BufferGeometry as NativeGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Mesh as NativeMesh } from "@fourjs/render";
import { Vector3 } from "../../math.js";
import { Group, Object3D } from "../../object3d.js";
import type { OrthographicCamera } from "../../cameras.js";
import type { CSM } from "./CSM.js";

const BOX_EDGES = [
  0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7,
];
const QUAD_EDGES = [0, 1, 1, 2, 2, 3, 3, 0];
const QUAD_TRIANGLES = [0, 1, 2, 0, 2, 3];

function createWireObject(
  vertexCount: number,
  indices: readonly number[],
  material: UnlitMaterial,
  mode: "lines" | "triangles",
): { object: Object3D; geometry: NativeGeometry } {
  const geometry = new NativeGeometry({
    positions: new Float32Array(vertexCount * 3),
    indices: new Uint16Array(indices),
    mode,
  });
  const nativeMesh = new NativeMesh(geometry, material);
  nativeMesh.castShadow = false;
  nativeMesh.receiveShadow = false;
  return { object: new Object3D(nativeMesh), geometry };
}

function writeQuad(
  positions: Float32Array,
  offset: number,
  corners: readonly [Vector3, Vector3, Vector3, Vector3],
): void {
  for (let i = 0; i < 4; i++) {
    positions[(offset + i) * 3] = corners[i].x;
    positions[(offset + i) * 3 + 1] = corners[i].y;
    positions[(offset + i) * 3 + 2] = corners[i].z;
  }
}

/** Visualizes {@link CSM} camera frustum slices, split planes, and shadow orthographic bounds. */
export class CSMHelper extends Group {
  readonly csm: CSM;
  displayFrustum = true;
  displayPlanes = true;
  displayShadowBounds = true;
  readonly frustumLines: Object3D;
  readonly cascadeLines: Object3D[] = [];
  readonly cascadePlanes: Object3D[] = [];
  readonly shadowLines: Object3D[] = [];

  readonly #frustumGeometry: NativeGeometry;
  readonly #cascadeLineGeometries: NativeGeometry[] = [];
  readonly #cascadePlaneGeometries: NativeGeometry[] = [];
  readonly #shadowLineGeometries: NativeGeometry[] = [];
  readonly #lineMaterial = new UnlitMaterial({ color: [1, 1, 1, 1] });
  readonly #planeMaterial = new UnlitMaterial({
    color: [1, 1, 1, 0.12],
    transparent: true,
    depthWrite: false,
    side: "double",
  });
  readonly #shadowMaterial = new UnlitMaterial({ color: [1, 1, 0, 1] });

  constructor(csm: CSM) {
    super();
    this.csm = csm;
    const frustum = createWireObject(8, BOX_EDGES, this.#lineMaterial, "lines");
    this.frustumLines = frustum.object;
    this.#frustumGeometry = frustum.geometry;
    this.add(this.frustumLines);

    for (let i = 0; i < csm.cascades; i++) {
      const line = createWireObject(4, QUAD_EDGES, this.#lineMaterial, "lines");
      const plane = createWireObject(
        4,
        QUAD_TRIANGLES,
        this.#planeMaterial,
        "triangles",
      );
      const shadow = createWireObject(
        8,
        BOX_EDGES,
        this.#shadowMaterial,
        "lines",
      );
      this.cascadeLines.push(line.object);
      this.cascadePlanes.push(plane.object);
      this.shadowLines.push(shadow.object);
      this.#cascadeLineGeometries.push(line.geometry);
      this.#cascadePlaneGeometries.push(plane.geometry);
      this.#shadowLineGeometries.push(shadow.geometry);
      this.add(line.object, plane.object, shadow.object);
    }

    this.update();
    this.updateVisibility();
  }

  /** Synchronizes visibility flags of frustum lines, split planes, and shadow bounds. */
  updateVisibility(): void {
    this.frustumLines.visible = this.displayFrustum;
    for (let i = 0; i < this.cascadeLines.length; i++) {
      this.cascadeLines[i].visible = this.displayFrustum;
      this.cascadePlanes[i].visible = this.displayFrustum && this.displayPlanes;
      this.shadowLines[i].visible = this.displayShadowBounds;
    }
  }

  /** Refreshes helper line and plane vertices from the current {@link CSM} state. */
  update(): void {
    const { csm } = this;
    const main = csm.mainFrustum.vertices;
    writeQuad(this.#frustumGeometry.positions, 0, main.near);
    writeQuad(this.#frustumGeometry.positions, 4, main.far);
    this.#frustumGeometry.markDirty();

    const count = Math.min(csm.frustums.length, this.cascadeLines.length);
    for (let i = 0; i < count; i++) {
      const far = csm.frustums[i].vertices.far;
      writeQuad(this.#cascadeLineGeometries[i].positions, 0, far);
      this.#cascadeLineGeometries[i].markDirty();
      this.#cascadePlaneGeometries[i].positions.set(
        this.#cascadeLineGeometries[i].positions,
      );
      this.#cascadePlaneGeometries[i].markDirty();

      const light = csm.lights[i];
      if (!light) continue;
      const cam = light.shadow.camera as OrthographicCamera;
      const pos = this.#shadowLineGeometries[i].positions;
      const corners: [Vector3, Vector3, Vector3, Vector3] = [
        new Vector3(cam.right, cam.top, -cam.near),
        new Vector3(cam.right, cam.bottom, -cam.near),
        new Vector3(cam.left, cam.bottom, -cam.near),
        new Vector3(cam.left, cam.top, -cam.near),
      ];
      const farCorners: [Vector3, Vector3, Vector3, Vector3] = [
        new Vector3(cam.right, cam.top, -cam.far),
        new Vector3(cam.right, cam.bottom, -cam.far),
        new Vector3(cam.left, cam.bottom, -cam.far),
        new Vector3(cam.left, cam.top, -cam.far),
      ];
      writeQuad(pos, 0, corners);
      writeQuad(pos, 4, farCorners);
      this.#shadowLineGeometries[i].markDirty();
    }
  }

  /** Releases helper geometries and materials. */
  override dispose(): void {
    this.#frustumGeometry.dispose();
    for (const g of this.#cascadeLineGeometries) g.dispose();
    for (const g of this.#cascadePlaneGeometries) g.dispose();
    for (const g of this.#shadowLineGeometries) g.dispose();
    this.#lineMaterial.dispose();
    this.#planeMaterial.dispose();
    this.#shadowMaterial.dispose();
    super.dispose();
  }
}
