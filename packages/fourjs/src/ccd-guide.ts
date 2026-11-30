import { BufferGeometry, sphereGeometry } from "@fourjs/geometry";
import { UnlitMaterial } from "@fourjs/materials";
import { Matrix4, srgbToLinear, Vector3 } from "@fourjs/math";
import { Mesh } from "@fourjs/render";
import { Group, resolveWorldTransform, type Node } from "@fourjs/scene";

/** Displays the target, effector and tip-to-root links of a CCD chain. */
export class CCDGuide extends Group {
  readonly #nodes: readonly Node[];
  readonly #markers: Mesh<UnlitMaterial>[];
  readonly #line: Mesh<UnlitMaterial>;
  readonly #inverse = new Matrix4();
  readonly #point = new Vector3();

  constructor(
    target: Node,
    effector: Node,
    links: readonly Node[],
    radius = 0.25,
  ) {
    super();
    this.#nodes = [target, effector, ...links];
    const sphere = sphereGeometry({
      radius,
      widthSegments: 16,
      heightSegments: 8,
    });
    const muted = srgbToLinear(0x88 / 255);
    const material = (r: number, g: number, b: number) =>
      new UnlitMaterial({
        color: [r, g, b, 1],
        depthTest: false,
        depthWrite: false,
        transparent: true,
      });
    const linkMaterial = links.length ? material(muted, muted, 1) : undefined;
    this.#markers = this.#nodes.map(
      (_, i) =>
        new Mesh(
          sphere,
          i === 0
            ? material(1, muted, muted)
            : i === 1
              ? material(muted, 1, muted)
              : linkMaterial!,
        ),
    );
    const indices: number[] = [];
    for (let i = 1; i < this.#nodes.length; i++) indices.push(i - 1, i);
    this.#line = new Mesh(
      new BufferGeometry({
        mode: "lines",
        positions: new Float32Array(3 * this.#nodes.length),
        indices: Uint32Array.from(indices),
      }),
      material(1, 0, 0),
    );
    this.add(...this.#markers, this.#line);
    this.updatePose();
  }

  /** Refreshes all markers and segments after pose or guide transforms change. */
  updatePose(): this {
    const inverse = resolveWorldTransform(this, this.#inverse);
    if (inverse.determinantAffine() === 0)
      throw new RangeError("CCD guide transform must be invertible.");
    inverse.invert();
    const geometry = this.#line.geometry;
    this.#nodes.forEach((node, i) => {
      this.#point
        .setFromMatrixPosition(resolveWorldTransform(node))
        .applyMatrix4(inverse);
      this.#markers[i].position.copy(this.#point);
      this.#point.toArray(geometry.positions, i * 3);
    });
    geometry.markDirty();
    return this;
  }

  /** Releases the helper's shared geometry, marker materials and line resources. */
  dispose(): void {
    this.#markers[0].geometry.dispose();
    for (const material of new Set(
      this.#markers.map((marker) => marker.material),
    ))
      material.dispose();
    this.#line.geometry.dispose();
    this.#line.material.dispose();
    for (const child of [...this.#markers, this.#line]) {
      this.remove(child);
      child.dispose();
    }
  }
}
