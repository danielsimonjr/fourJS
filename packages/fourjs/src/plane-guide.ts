import { BufferGeometry, expandDrawIndices } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, Vector3, type Plane } from "@fourjs/math";
import { Mesh } from "@fourjs/render";

const origin = /* @__PURE__ */ new Vector3();
const up = /* @__PURE__ */ new Vector3(0, 1, 0);

/** The native guide uses indexed corners. Compatibility outlines expose the draw order directly. */
export function planeGuideGeometry(part: "outline" | "face", editable = false) {
  const corners = Float32Array.of(1, -1, 0, -1, 1, 0, -1, -1, 0, 1, 1, 0);
  const indices =
    part === "outline"
      ? Uint16Array.of(0, 1, 2, 3, 1, 2, 0, 3)
      : Uint16Array.of(3, 1, 2, 3, 2, 0);
  const mode = part === "outline" ? "lines" : "triangles";
  if (!editable)
    return new BufferGeometry({
      mode,
      positions: corners,
      indices:
        part === "outline"
          ? expandDrawIndices("line-strip", 4, indices)
          : indices,
    });
  const positions = new Float32Array(indices.length * 3);
  for (const [i, vertex] of indices.entries())
    positions.set(corners.subarray(3 * vertex, 3 * vertex + 3), 3 * i);
  return new BufferGeometry({ mode, positions });
}

/** Set the local basis, size and closest point to the origin for either guide view. */
export function placePlaneGuide(
  node: Mesh,
  plane: Plane,
  size: number,
  basis: Matrix4,
): void {
  const { normal, constant } = plane;
  const length = normal.length();
  if (
    !(length > 0) ||
    !Number.isFinite(length) ||
    !Number.isFinite(constant) ||
    !Number.isFinite(size) ||
    size < 0
  )
    throw new RangeError(
      "Plane guide requires a finite nonzero normal, finite constant and nonnegative size.",
    );
  // A parallel up vector makes lookAt tilt its view axis to choose a roll.
  // Keep local X fixed instead, so even large horizontal squares stay level.
  if (normal.x === 0 && normal.z === 0)
    basis.makeRotationX(normal.y > 0 ? -Math.PI / 2 : Math.PI / 2);
  else basis.lookAt(normal, origin, up);
  node.rotation.setFromRotationMatrix(basis);
  node.position
    .copy(normal)
    .divideScalar(length)
    .multiplyScalar(-constant / length);
  node.scale.set(size / 2, size / 2, 1);
}

/** A square and translucent face visualizing a mutable plane in the guide parent's local coordinates. */
export class PlaneGuide extends Mesh<UnlitMaterial> {
  readonly face: Mesh<UnlitMaterial>;
  readonly #basis = new Matrix4();

  constructor(
    readonly plane: Plane,
    public size = 1,
    color: readonly [number, number, number] = [1, 1, 0],
  ) {
    super(
      planeGuideGeometry("outline"),
      new UnlitMaterial({ color: [...color, 1] }),
    );
    this.face = new Mesh(
      planeGuideGeometry("face"),
      new UnlitMaterial({
        color: [...color, 0.2],
        transparent: true,
        depthWrite: false,
      }),
    );
    this.castShadow = this.receiveShadow = false;
    this.face.castShadow = this.face.receiveShadow = false;
    this.add(this.face);
    this.update();
  }

  /** Refreshes placement and size after editing the plane. Accepts non-unit plane equations. */
  update(): this {
    placePlaneGuide(this, this.plane, this.size, this.#basis);
    return this;
  }

  /** Releases both meshes and their owned geometry and materials. */
  override dispose(): void {
    this.face.geometry.dispose();
    this.face.material.dispose();
    this.face.dispose();
    this.geometry.dispose();
    this.material.dispose();
    super.dispose();
  }
}
