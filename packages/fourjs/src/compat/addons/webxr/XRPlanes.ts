import { DoubleSide, MeshBasicMaterial } from "../../basic.js";
import { BufferAttribute, BufferGeometry } from "../../geometry.js";
import { Mesh } from "../../mesh.js";
import { Object3D } from "../../object3d.js";

/** Detected WebXR plane polygon reading compatible with `XRPlane`. */
export interface XRPlaneLike {
  readonly orientation?: string;
  readonly semanticLabel?: string;
  readonly polygon: readonly {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  }[];
}

function buildPlaneGeometry(plane: XRPlaneLike): BufferGeometry {
  const poly = plane.polygon;
  const positions = new Float32Array(poly.length * 3);
  for (let i = 0; i < poly.length; i++) {
    positions[i * 3] = poly[i].x;
    positions[i * 3 + 1] = poly[i].y;
    positions[i * 3 + 2] = poly[i].z;
  }
  const indices: number[] = [];
  for (let i = 1; i + 1 < poly.length; i++) {
    indices.push(0, i, i + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Tracks detected WebXR planar surfaces and maintains triangulated compat
 * meshes for each active `XRPlane`.
 */
export class XRPlanes extends Object3D {
  readonly renderer: unknown;
  readonly #meshes = new Map<XRPlaneLike, Mesh>();

  constructor(renderer: unknown) {
    super();
    this.renderer = renderer;
  }

  /** Synchronizes child plane meshes against the current set of detected XR planes. */
  updatePlanes(detectedPlanes: Iterable<XRPlaneLike>): void {
    const active = new Set<XRPlaneLike>();
    for (const plane of detectedPlanes) {
      if (plane.polygon.length < 3) continue;
      active.add(plane);
      const existing = this.#meshes.get(plane);
      const geometry = buildPlaneGeometry(plane);
      if (existing) {
        existing.geometry.dispose();
        existing.geometry = geometry;
      } else {
        const material = new MeshBasicMaterial({
          color: plane.orientation === "vertical" ? 0x33aa88 : 0x4488ff,
          opacity: 0.35,
          transparent: true,
          side: DoubleSide,
        });
        const mesh = new Mesh(geometry, material);
        mesh.name = plane.semanticLabel ?? "xr-plane";
        this.#meshes.set(plane, mesh);
        this.add(mesh);
      }
    }
    for (const [plane, mesh] of this.#meshes) {
      if (!active.has(plane)) {
        this.#removeMesh(mesh);
        this.#meshes.delete(plane);
      }
    }
  }

  #removeMesh(mesh: Mesh): void {
    mesh.geometry.dispose();
    const material = mesh.material;
    if (!Array.isArray(material)) material.dispose();
    this.remove(mesh);
  }

  /** Releases the plane geometries and materials and clears tracked meshes. */
  dispose(): void {
    for (const mesh of this.#meshes.values()) this.#removeMesh(mesh);
    this.#meshes.clear();
  }
}
